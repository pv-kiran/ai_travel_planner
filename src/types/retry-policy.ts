import type { ClassifiedError } from '../schemas/classified-error.schema.js';
import type { RetryPolicy } from '../schemas/retry-policy.schema.js';

export type { RetryPolicy };

export type TerminationReason =
  | 'success'
  | 'no_results'
  | 'non_retryable_failure'
  | 'conditional_failure'
  | 'unclassified_failure'
  | 'attempts_exhausted';

export interface ExecutionOutcome<T> {
  result: T;
  classification?: unknown;
}

export interface RetryExecutionResult<T> {
  outcome: T;
  attempts: number;
  retries: number;
  totalBackoffMs: number;
  terminationReason: TerminationReason;
}

export type RetryExecutionEvent =
  | { type: 'attempt_started'; attempt: number; maxAttempts: number }
  | { type: 'attempt_completed'; attempt: number; maxAttempts: number; resultStatus: string; classification?: ClassifiedError }
  | { type: 'retry_scheduled'; attempt: number; maxAttempts: number; classification: ClassifiedError; backoffMs: number; delayMs: number; totalBackoffMs: number }
  | { type: 'terminated'; attempts: number; retries: number; maxAttempts: number; totalBackoffMs: number; terminationReason: TerminationReason; classification?: ClassifiedError };
