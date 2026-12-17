import { randomUUID } from 'node:crypto';
import type { ClassifiedError } from '../schemas/classified-error.schema.js';
import { classifyApplicationFailure } from './research-error-classifier.js';
import { DEFAULT_RETRY_POLICY } from '../constants/retry-policy.js';
import { activitySearchSchema } from '../schemas/activity-search.schema.js';
import { flightSearchSchema } from '../schemas/flight-search.schema.js';
import { hotelSearchSchema } from '../schemas/hotel-search.schema.js';
import { activityResearchResultSchema, flightResearchResultSchema, hotelResearchResultSchema } from '../schemas/research-result.schema.js';
import type { RetryPolicy } from '../schemas/retry-policy.schema.js';
import type { ActivityResearchResult, FlightResearchResult, HotelResearchResult } from '../types/research-result.js';
import type { RetryExecutionEvent, RetryExecutionResult } from '../types/retry-policy.js';
import {
  runActivityResearchDetailed,
  runFlightResearchDetailed,
  runHotelResearchDetailed,
  type StructuredResearchOptions,
} from './structured-research.js';
import { executeWithRetry, type RetryDependencies } from './retry-executor.js';
import { DEFAULT_TIMEOUT_POLICY } from '../constants/timeout-policy.js';
import { timeoutPolicySchema, type TimeoutPolicy } from '../schemas/timeout-policy.schema.js';
import { createBranchCancellationScope, ExecutionCancellationError, systemExecutionClock, type ExecutionClock, type ExecutionTimers } from './execution-cancellation.js';

export interface ResearchRetryOptions extends StructuredResearchOptions {
  retryPolicy?: RetryPolicy;
  retryDependencies?: Pick<Partial<RetryDependencies>, 'sleep' | 'random'>;
  timeoutPolicy?: TimeoutPolicy;
  parentSignal?: AbortSignal;
  executionClock?: ExecutionClock;
  executionTimers?: ExecutionTimers;
}

export type ResearchRetryExecution<T> = RetryExecutionResult<{
  result: T;
  classification?: ClassifiedError;
}>;

function debugEnabled(): boolean { return process.env.TRAVEL_RESEARCH_DEBUG === 'true'; }

function writeRetryDiagnostic(domain: 'flight' | 'hotel' | 'activity', retryCorrelationId: string, attemptIds: Map<number, string>, event: RetryExecutionEvent, timeoutPolicy: TimeoutPolicy, clock: ExecutionClock, startedAt: number): void {
  try {
    if (!debugEnabled()) return;
    const common = { domain, retryCorrelationId, configuredAttemptTimeoutMs: timeoutPolicy.attemptTimeoutMs,
      branchDeadlineMs: timeoutPolicy.branchDeadlineMs, elapsedMs: Math.max(0, clock.now() - startedAt) };
    let record: Record<string, unknown>;
    if (event.type === 'attempt_started') {
      record = { ...common, event: event.type, attempt: event.attempt, maxAttempts: event.maxAttempts,
        attemptExecutionId: attemptIds.get(event.attempt), effectiveAttemptTimeoutMs: event.effectiveAttemptTimeoutMs,
        remainingBranchMs: event.remainingMs };
    } else if (event.type === 'attempt_completed') {
      record = {
        ...common, event: event.type, attempt: event.attempt, maxAttempts: event.maxAttempts,
        attemptExecutionId: attemptIds.get(event.attempt), resultStatus: event.resultStatus,
        ...(event.classification ? classificationFields(event.classification) : {}),
      };
    } else if (event.type === 'retry_scheduled') {
      record = {
        ...common, event: event.type, attempt: event.attempt, maxAttempts: event.maxAttempts,
        attemptExecutionId: attemptIds.get(event.attempt), ...classificationFields(event.classification),
        calculatedBackoffMs: event.backoffMs, requestedDelayMs: event.delayMs,
        totalRequestedBackoffMs: event.totalBackoffMs,
      };
    } else {
      record = {
        ...common, event: event.type, attempts: event.attempts, retries: event.retries,
        maxAttempts: event.maxAttempts, totalRequestedBackoffMs: event.totalBackoffMs,
        terminationReason: event.terminationReason,
        cancellationReason: event.cancellationReason,
        interruptedBackoffMs: event.interruptedBackoffMs,
        ...(event.classification ? classificationFields(event.classification) : {}),
      };
    }
    console.error(`[travel-research-retry] ${JSON.stringify(record)}`);
  } catch {
    // Retry diagnostics are best-effort and cannot alter research execution.
  }
}

function classificationFields(classification: ClassifiedError): Record<string, unknown> {
  return {
    category: classification.category,
    classificationCode: classification.code,
    retryability: classification.retryability,
    ...(classification.httpStatus === undefined ? {} : { httpStatus: classification.httpStatus }),
  };
}

async function runWithRetry<T extends { status: string }>(
  domain: 'flight' | 'hotel' | 'activity',
  input: unknown,
  schema: { safeParse(value: unknown): { success: true; data: unknown } | { success: false } },
  resultSchema: { parse(value: unknown): T },
  run: (attemptInput: unknown, options: StructuredResearchOptions) => Promise<{ result: T; classification?: ClassifiedError }>,
  options: ResearchRetryOptions = {},
): Promise<ResearchRetryExecution<T>> {
  const policy = options.retryPolicy ?? DEFAULT_RETRY_POLICY;
  // Take one validated snapshot; each attempt gets its own clone.
  const parsed = schema.safeParse(input);
  const snapshot = parsed.success ? structuredClone(parsed.data) : undefined;
  const retryCorrelationId = randomUUID();
  const attemptIds = new Map<number, string>();
  let attemptNumber = 0;
  const timeoutPolicy = timeoutPolicySchema.parse(options.timeoutPolicy ?? DEFAULT_TIMEOUT_POLICY);
  const clock = options.executionClock ?? systemExecutionClock;
  const startedAt = clock.now();
  const branch = createBranchCancellationScope({
    branchDeadlineMs: timeoutPolicy.branchDeadlineMs,
    parentSignal: options.parentSignal,
    clock,
    timers: options.executionTimers,
    onCancellation: (reason, scope) => {
      try {
        if (debugEnabled()) console.error(`[travel-research-timeout] ${JSON.stringify({
          domain, retryCorrelationId, scope, event: 'cancellation_requested', reason,
          ...(scope === 'attempt' ? { attempt: attemptNumber, attemptExecutionId: attemptIds.get(attemptNumber) } : {}),
          configuredAttemptTimeoutMs: timeoutPolicy.attemptTimeoutMs,
          branchDeadlineMs: timeoutPolicy.branchDeadlineMs,
          elapsedMs: Math.max(0, clock.now() - startedAt),
        })}`);
      } catch { /* Diagnostics cannot alter cancellation. */ }
    },
  });
  const onEvent = (event: RetryExecutionEvent) => {
    if (event.type === 'attempt_started') {
      attemptNumber = event.attempt;
      attemptIds.set(event.attempt, randomUUID());
    }
    writeRetryDiagnostic(domain, retryCorrelationId, attemptIds, event, timeoutPolicy, clock, startedAt);
  };
  try {
    const outcome = await executeWithRetry(
      async ({ attempt, markStarted }) => {
        attemptNumber = attempt;
        const attemptCancellation = branch.createAttempt(timeoutPolicy.attemptTimeoutMs);
        markStarted();
        const executionId = attemptIds.get(attemptNumber) ?? randomUUID();
        const attemptInput = parsed.success ? structuredClone(snapshot) : input;
        try {
          const result = await run(attemptInput, {
            ...(options.model ? { model: options.model } : {}),
            executionId,
            abortSignal: attemptCancellation.signal,
          });
          if (attemptCancellation.reason) {
            if (attemptCancellation.reason === 'PARENT_CANCELLED') return timeoutOutcome(domain, resultSchema, 'PARENT_CANCELLED');
            writeSettlementDiagnostic(domain, retryCorrelationId, attemptIds.get(attemptNumber), attemptCancellation.reason, timeoutPolicy, clock, startedAt);
            return timeoutOutcome(domain, resultSchema, attemptCancellation.reason);
          }
          return result;
        } catch (error) {
          if (error instanceof ExecutionCancellationError) {
            if (attemptCancellation.reason === 'PARENT_CANCELLED') return timeoutOutcome(domain, resultSchema, 'PARENT_CANCELLED');
            if (attemptCancellation.reason) {
              writeSettlementDiagnostic(domain, retryCorrelationId, attemptIds.get(attemptNumber), attemptCancellation.reason, timeoutPolicy, clock, startedAt);
              return timeoutOutcome(domain, resultSchema, attemptCancellation.reason);
            }
          }
          // In particular, a Runner.close() rejection remains an unexpected exception.
          throw error;
        } finally {
          attemptCancellation.dispose();
        }
      },
      policy,
      { ...options.retryDependencies, onEvent },
      {
        signal: branch.signal,
        remainingMs: branch.remainingMs,
        now: clock.now,
        attemptTimeoutMs: timeoutPolicy.attemptTimeoutMs,
        deferAttemptStart: true,
        onDeadline: () => timeoutOutcome(domain, resultSchema, 'BRANCH_DEADLINE_EXCEEDED'),
      },
    );
    return {
      ...outcome,
      configuredAttemptTimeoutMs: timeoutPolicy.attemptTimeoutMs,
      configuredBranchDeadlineMs: timeoutPolicy.branchDeadlineMs,
      elapsedMs: Math.max(0, clock.now() - startedAt),
    };
  } catch (error) {
    if (error instanceof ExecutionCancellationError && error.reason === 'PARENT_CANCELLED') {
      try {
        if (debugEnabled()) console.error(`[travel-research-timeout] ${JSON.stringify({
          domain, retryCorrelationId, event: 'parent_cancellation_settled', reason: 'PARENT_CANCELLED',
          attempts: error.metadata?.attempts ?? 0,
          retries: error.metadata?.retries ?? 0,
          totalRequestedBackoffMs: error.metadata?.totalBackoffMs ?? 0,
          interruptedBackoffMs: error.metadata?.interruptedBackoffMs ?? 0,
          localSettlementObserved: (error.metadata?.attempts ?? 0) > 0,
          cleanupCompleted: (error.metadata?.attempts ?? 0) > 0,
          configuredAttemptTimeoutMs: timeoutPolicy.attemptTimeoutMs,
          branchDeadlineMs: timeoutPolicy.branchDeadlineMs,
          elapsedMs: Math.max(0, clock.now() - startedAt),
        })}`);
      } catch { /* Diagnostics cannot replace cancellation. */ }
      throw error.withMetadata({
        domain, retryCorrelationId,
        configuredAttemptTimeoutMs: timeoutPolicy.attemptTimeoutMs,
        configuredBranchDeadlineMs: timeoutPolicy.branchDeadlineMs,
        elapsedMs: Math.max(0, clock.now() - startedAt),
      });
    }
    throw error;
  } finally {
    branch.dispose();
  }
}

function writeSettlementDiagnostic(
  domain: 'flight' | 'hotel' | 'activity',
  retryCorrelationId: string,
  attemptExecutionId: string | undefined,
  reason: 'ATTEMPT_TIMEOUT' | 'BRANCH_DEADLINE_EXCEEDED',
  policy: TimeoutPolicy,
  clock: ExecutionClock,
  startedAt: number,
): void {
  try {
    if (!debugEnabled()) return;
    console.error(`[travel-research-timeout] ${JSON.stringify({
      domain, retryCorrelationId, attemptExecutionId, event: 'local_settlement_observed',
      cleanupCompleted: true, reason, attemptTimeoutMs: policy.attemptTimeoutMs,
      branchDeadlineMs: policy.branchDeadlineMs, elapsedMs: Math.max(0, clock.now() - startedAt),
    })}`);
  } catch { /* Diagnostics cannot alter controlled failure handling. */ }
}

function timeoutOutcome<T extends { status: string }>(
  domain: 'flight' | 'hotel' | 'activity',
  schema: { parse(value: unknown): T },
  reason: 'ATTEMPT_TIMEOUT' | 'BRANCH_DEADLINE_EXCEEDED' | 'PARENT_CANCELLED',
): { result: T; classification: ClassifiedError; cancellationReason: typeof reason } {
  const label = `${domain[0].toUpperCase()}${domain.slice(1)}`;
  return {
    result: schema.parse({ status: 'error', code: 'MODEL_EXECUTION_FAILED', message: `${label} research could not be completed.` }),
    classification: classifyApplicationFailure('MODEL_EXECUTION_FAILED'),
    cancellationReason: reason,
  };
}

export function runFlightResearchWithRetryDetailed(input: unknown, options: ResearchRetryOptions = {}): Promise<ResearchRetryExecution<FlightResearchResult>> {
  return runWithRetry('flight', input, flightSearchSchema, flightResearchResultSchema, (attemptInput, attemptOptions) => runFlightResearchDetailed(attemptInput, attemptOptions), options);
}

export async function runFlightResearchWithRetry(input: unknown, options: ResearchRetryOptions = {}): Promise<FlightResearchResult> {
  return (await runFlightResearchWithRetryDetailed(input, options)).outcome.result;
}

export function runHotelResearchWithRetryDetailed(input: unknown, options: ResearchRetryOptions = {}): Promise<ResearchRetryExecution<HotelResearchResult>> {
  return runWithRetry('hotel', input, hotelSearchSchema, hotelResearchResultSchema, (attemptInput, attemptOptions) => runHotelResearchDetailed(attemptInput, attemptOptions), options);
}

export async function runHotelResearchWithRetry(input: unknown, options: ResearchRetryOptions = {}): Promise<HotelResearchResult> {
  return (await runHotelResearchWithRetryDetailed(input, options)).outcome.result;
}

export function runActivityResearchWithRetryDetailed(input: unknown, options: ResearchRetryOptions = {}): Promise<ResearchRetryExecution<ActivityResearchResult>> {
  return runWithRetry('activity', input, activitySearchSchema, activityResearchResultSchema, (attemptInput, attemptOptions) => runActivityResearchDetailed(attemptInput, attemptOptions), options);
}

export async function runActivityResearchWithRetry(input: unknown, options: ResearchRetryOptions = {}): Promise<ActivityResearchResult> {
  return (await runActivityResearchWithRetryDetailed(input, options)).outcome.result;
}
