import { setTimeout as timerSleep } from 'node:timers/promises';
import { classifiedErrorSchema, type ClassifiedError } from '../schemas/classified-error.schema.js';
import { retryPolicySchema, type RetryPolicy } from '../schemas/retry-policy.schema.js';
import type { CancellationReason } from './execution-cancellation.js';
import { ExecutionCancellationError, cancellationReasonFromSignal } from './execution-cancellation.js';
import type { ExecutionOutcome, RetryExecutionEvent, RetryExecutionResult, TerminationReason } from '../types/retry-policy.js';
import { calculateBackoffDelay } from './retry-backoff.js';

export interface RetryDependencies {
  sleep(ms: number, signal?: AbortSignal): Promise<void>;
  random(): number;
  onEvent?(event: RetryExecutionEvent): void;
}

export interface RetryExecutionControls<TOutcome> {
  signal?: AbortSignal;
  remainingMs?: () => number;
  now?: () => number;
  attemptTimeoutMs?: number;
  /** Let the operation mark the point where its attempt-level resources are ready. */
  deferAttemptStart?: boolean;
  onDeadline?: () => TOutcome;
}

const productionDependencies: RetryDependencies = {
  sleep: async (ms, signal) => { await timerSleep(ms, undefined, signal ? { signal } : {}); },
  random: Math.random,
};

function isAbortRejection(error: unknown): boolean {
  if (error instanceof ExecutionCancellationError) return true;
  if (!(error instanceof Error)) return false;
  const code = (error as Error & { code?: unknown }).code;
  return error.name === 'AbortError' || code === 'ABORT_ERR';
}

/** Re-execute only controlled retryable outcomes; cancellation never creates a detached attempt. */
export async function executeWithRetry<TOutcome extends ExecutionOutcome<{ status: string }>>(
  execute: (context: { attempt: number; effectiveAttemptTimeoutMs?: number; markStarted(): void }) => Promise<TOutcome>,
  policyInput: RetryPolicy,
  dependencies: Partial<RetryDependencies> = {},
  controls: RetryExecutionControls<TOutcome> = {},
): Promise<RetryExecutionResult<TOutcome>> {
  const policy = retryPolicySchema.parse(policyInput);
  const sleep = dependencies.sleep ?? productionDependencies.sleep;
  const random = dependencies.random ?? productionDependencies.random;
  if (typeof sleep !== 'function' || typeof random !== 'function'
      || (dependencies.onEvent !== undefined && typeof dependencies.onEvent !== 'function')) {
    throw new TypeError('Retry dependencies must provide callable sleep and random functions.');
  }

  let attempts = 0;
  let retries = 0;
  let totalBackoffMs = 0;
  let interruptedBackoffMs = 0;
  let effectiveAttemptTimeoutMs: number | undefined;
  const emit = (event: RetryExecutionEvent) => {
    try { dependencies.onEvent?.(event); } catch { /* Diagnostics cannot alter execution. */ }
  };
  const throwParentCancellation = (): never => {
    throw new ExecutionCancellationError('PARENT_CANCELLED', {
      attempts, retries, totalBackoffMs, interruptedBackoffMs, effectiveAttemptTimeoutMs,
    });
  };
  const deadlineOutcome = (): RetryExecutionResult<TOutcome> => {
    if (!controls.onDeadline) throw new ExecutionCancellationError('BRANCH_DEADLINE_EXCEEDED');
    const outcome = controls.onDeadline();
    const result: RetryExecutionResult<TOutcome> = {
      outcome, attempts, retries, totalBackoffMs,
      terminationReason: 'branch_deadline_exceeded', interruptedBackoffMs,
      cancellationReason: 'BRANCH_DEADLINE_EXCEEDED',
      ...(effectiveAttemptTimeoutMs === undefined ? {} : { effectiveAttemptTimeoutMs }),
    };
    emit({ type: 'terminated', attempts, retries, maxAttempts: policy.maxAttempts,
      totalBackoffMs, terminationReason: 'branch_deadline_exceeded',
      cancellationReason: 'BRANCH_DEADLINE_EXCEEDED', interruptedBackoffMs });
    return result;
  };
  const checkControl = () => {
    const reason = cancellationReasonFromSignal(controls.signal);
    if (reason === 'PARENT_CANCELLED') throwParentCancellation();
    if (controls.signal?.aborted && reason === undefined) throwParentCancellation();
    if (reason === 'BRANCH_DEADLINE_EXCEEDED') return 'deadline' as const;
    if (controls.remainingMs && controls.remainingMs() <= 0) return 'deadline' as const;
    return undefined;
  };

  while (true) {
    if (checkControl() === 'deadline') return deadlineOutcome();
    const remainingAtStart = controls.remainingMs?.();
    effectiveAttemptTimeoutMs = controls.attemptTimeoutMs === undefined
      ? undefined
      : Math.min(controls.attemptTimeoutMs, remainingAtStart ?? controls.attemptTimeoutMs);
    const candidateAttempt = attempts + 1;
    let started = false;
    const markStarted = () => {
      if (started) return;
      started = true;
      attempts += 1;
      emit({ type: 'attempt_started', attempt: attempts, maxAttempts: policy.maxAttempts,
        ...(controls.remainingMs ? { remainingMs: controls.remainingMs() } : {}),
        ...(effectiveAttemptTimeoutMs === undefined ? {} : { effectiveAttemptTimeoutMs }),
      });
    };
    if (!controls.deferAttemptStart) markStarted();
    let outcome: TOutcome;
    try {
      outcome = await execute({ attempt: candidateAttempt, effectiveAttemptTimeoutMs, markStarted });
    } catch (error) {
      if (error instanceof ExecutionCancellationError && error.reason === 'PARENT_CANCELLED') throwParentCancellation();
      if (error instanceof ExecutionCancellationError && error.reason === 'BRANCH_DEADLINE_EXCEEDED') return deadlineOutcome();
      throw error;
    }
    if (!started) throw new Error('A controlled research attempt returned without starting execution.');
    const controlledReason = outcome?.cancellationReason;
    if (controlledReason === 'PARENT_CANCELLED') throwParentCancellation();
    if (controlledReason === 'BRANCH_DEADLINE_EXCEEDED') return deadlineOutcome();
    if (controlledReason === 'ATTEMPT_TIMEOUT') {
      const result: RetryExecutionResult<TOutcome> = {
        outcome, attempts, retries, totalBackoffMs,
        terminationReason: 'attempt_timeout', cancellationReason: controlledReason,
        interruptedBackoffMs,
        ...(effectiveAttemptTimeoutMs === undefined ? {} : { effectiveAttemptTimeoutMs }),
      };
      emit({ type: 'terminated', attempts, retries, maxAttempts: policy.maxAttempts,
        totalBackoffMs, terminationReason: result.terminationReason, cancellationReason: controlledReason,
        interruptedBackoffMs });
      return result;
    }
    if (checkControl() === 'deadline') return deadlineOutcome();
    const observedStatus = outcome && typeof outcome === 'object' && outcome.result && typeof outcome.result === 'object'
      && typeof outcome.result.status === 'string' ? outcome.result.status : 'unknown';
    const resultStatus = ['success', 'no_results', 'error'].includes(observedStatus) ? observedStatus : 'unknown';
    const parsedClassification = classifiedErrorSchema.safeParse(outcome?.classification);
    const classification: ClassifiedError | undefined = parsedClassification.success ? parsedClassification.data : undefined;
    emit({ type: 'attempt_completed', attempt: attempts, maxAttempts: policy.maxAttempts, resultStatus, ...(classification ? { classification } : {}) });

    let terminationReason: TerminationReason | undefined;
    if (resultStatus === 'success') terminationReason = 'success';
    else if (resultStatus === 'no_results') terminationReason = 'no_results';
    else if (resultStatus !== 'error' || !classification) terminationReason = 'unclassified_failure';
    else if (classification.retryability === 'non_retryable') terminationReason = 'non_retryable_failure';
    else if (classification.retryability === 'conditional') terminationReason = 'conditional_failure';
    else if (attempts >= policy.maxAttempts) terminationReason = 'attempts_exhausted';
    if (terminationReason) {
      const result: RetryExecutionResult<TOutcome> = { outcome, attempts, retries, totalBackoffMs, terminationReason, interruptedBackoffMs,
        ...(effectiveAttemptTimeoutMs === undefined ? {} : { effectiveAttemptTimeoutMs }) };
      emit({ type: 'terminated', attempts, retries, maxAttempts: policy.maxAttempts, totalBackoffMs, terminationReason, ...(classification ? { classification } : {}) });
      return result;
    }

    const { backoffMs, delayMs } = calculateBackoffDelay(retries + 1, policy, random);
    const remaining = controls.remainingMs?.();
    if (remaining !== undefined && delayMs >= remaining) return deadlineOutcome();
    emit({ type: 'retry_scheduled', attempt: attempts, maxAttempts: policy.maxAttempts, classification: classification!, backoffMs, delayMs, totalBackoffMs: totalBackoffMs + delayMs });
    const sleepStartedAt = controls.now?.();
    try {
      await sleep(delayMs, controls.signal);
    } catch (error) {
      if (!controls.signal?.aborted || !isAbortRejection(error)) throw error;
      const reason = cancellationReasonFromSignal(controls.signal);
      if (reason === 'PARENT_CANCELLED' || (controls.signal?.aborted && reason === undefined)) {
        if (sleepStartedAt !== undefined && controls.now) {
          interruptedBackoffMs += Math.max(0, Math.min(delayMs, controls.now() - sleepStartedAt));
        }
        throwParentCancellation();
      }
      if (reason === 'BRANCH_DEADLINE_EXCEEDED' || (controls.remainingMs && controls.remainingMs() <= 0)) {
        if (sleepStartedAt !== undefined && controls.now) {
          interruptedBackoffMs += Math.max(0, Math.min(delayMs, controls.now() - sleepStartedAt));
        }
        return deadlineOutcome();
      }
      throw error;
    }
    totalBackoffMs += delayMs;
    retries += 1;
    if (checkControl() === 'deadline') return deadlineOutcome();
  }
}
