import type { ClassifiedError } from '../schemas/classified-error.schema.js';
import type { RetryPolicy } from '../schemas/retry-policy.schema.js';
import type { CancellationReason } from '../services/execution-cancellation.js';

export type { RetryPolicy };

export type TerminationReason =
  | 'success'
  | 'no_results'
  | 'non_retryable_failure'
  | 'conditional_failure'
  | 'unclassified_failure'
  | 'attempts_exhausted'
  | 'attempt_timeout'
  | 'branch_deadline_exceeded'
  | 'parent_cancelled';

export interface ExecutionOutcome<T> {
  result: T;
  classification?: unknown;
  /** Internal execution control metadata; never part of public research results. */
  cancellationReason?: CancellationReason;
}

export interface RetryExecutionResult<T> {
  outcome: T;
  attempts: number;
  retries: number;
  totalBackoffMs: number;
  terminationReason: TerminationReason;
  interruptedBackoffMs?: number;
  configuredAttemptTimeoutMs?: number;
  configuredBranchDeadlineMs?: number;
  effectiveAttemptTimeoutMs?: number;
  cancellationReason?: CancellationReason;
  elapsedMs?: number;
}

export type RetryExecutionEvent =
  | { type: 'attempt_started'; attempt: number; maxAttempts: number; effectiveAttemptTimeoutMs?: number; remainingMs?: number }
  | { type: 'attempt_completed'; attempt: number; maxAttempts: number; resultStatus: string; classification?: ClassifiedError }
  | { type: 'retry_scheduled'; attempt: number; maxAttempts: number; classification: ClassifiedError; backoffMs: number; delayMs: number; totalBackoffMs: number }
  | { type: 'terminated'; attempts: number; retries: number; maxAttempts: number; totalBackoffMs: number; terminationReason: TerminationReason; classification?: ClassifiedError; cancellationReason?: CancellationReason; interruptedBackoffMs?: number };
