import { classifiedErrorSchema, type ClassifiedError } from '../schemas/classified-error.schema.js';
import { retryPolicySchema, type RetryPolicy } from '../schemas/retry-policy.schema.js';
import type { ExecutionOutcome, RetryExecutionEvent, RetryExecutionResult, TerminationReason } from '../types/retry-policy.js';
import { calculateBackoffDelay } from './retry-backoff.js';

export interface RetryDependencies {
  sleep(ms: number): Promise<void>;
  random(): number;
  onEvent?(event: RetryExecutionEvent): void;
}

const productionDependencies: RetryDependencies = {
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  random: Math.random,
};

/** Re-execute only controlled error outcomes classified as retryable. */
export async function executeWithRetry<TOutcome extends ExecutionOutcome<{ status: string }>>(
  execute: () => Promise<TOutcome>,
  policyInput: RetryPolicy,
  dependencies: Partial<RetryDependencies> = {},
): Promise<RetryExecutionResult<TOutcome>> {
  // Parse creates a validated snapshot and rejects bad configuration before operation execution.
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
  const emit = (event: RetryExecutionEvent) => {
    try { dependencies.onEvent?.(event); } catch { /* Observability cannot alter retry behavior. */ }
  };

  while (true) {
    attempts += 1;
    emit({ type: 'attempt_started', attempt: attempts, maxAttempts: policy.maxAttempts });
    const outcome = await execute();
    const observedStatus = outcome && typeof outcome === 'object'
      && outcome.result && typeof outcome.result === 'object'
      && typeof outcome.result.status === 'string'
      ? outcome.result.status
      : 'unknown';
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
      const result: RetryExecutionResult<TOutcome> = {
        outcome, attempts, retries, totalBackoffMs, terminationReason,
      };
      emit({
        type: 'terminated', attempts, retries, maxAttempts: policy.maxAttempts,
        totalBackoffMs, terminationReason,
        ...(classification ? { classification } : {}),
      });
      return result;
    }

    const { backoffMs, delayMs } = calculateBackoffDelay(retries + 1, policy, random);
    emit({ type: 'retry_scheduled', attempt: attempts, maxAttempts: policy.maxAttempts, classification: classification!, backoffMs, delayMs, totalBackoffMs: totalBackoffMs + delayMs });
    await sleep(delayMs);
    totalBackoffMs += delayMs;
    retries += 1;
  }
}
