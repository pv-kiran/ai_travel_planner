import { performance } from 'node:perf_hooks';

export type CancellationReason = 'ATTEMPT_TIMEOUT' | 'BRANCH_DEADLINE_EXCEEDED' | 'PARENT_CANCELLED';

export interface CancellationMetadata {
  attempts?: number;
  retries?: number;
  totalBackoffMs?: number;
  interruptedBackoffMs?: number;
  configuredAttemptTimeoutMs?: number;
  configuredBranchDeadlineMs?: number;
  effectiveAttemptTimeoutMs?: number;
  elapsedMs?: number;
  domain?: 'flight' | 'hotel' | 'activity';
  retryCorrelationId?: string;
}

export class ExecutionCancellationError extends Error {
  readonly reason: CancellationReason;
  metadata?: Readonly<CancellationMetadata>;
  constructor(reason: CancellationReason, metadata?: CancellationMetadata) {
    super(reason === 'PARENT_CANCELLED' ? 'Research execution was cancelled.' : 'Research execution time budget expired.');
    this.name = 'ExecutionCancellationError';
    this.reason = reason;
    this.metadata = metadata === undefined ? undefined : Object.freeze({ ...metadata });
  }

  withMetadata(metadata: CancellationMetadata): ExecutionCancellationError {
    return new ExecutionCancellationError(this.reason, { ...this.metadata, ...metadata });
  }
}

export interface ExecutionClock { now(): number }
export interface ExecutionTimers {
  setTimeout(callback: () => void, delayMs: number): ReturnType<typeof setTimeout>;
  clearTimeout(handle: ReturnType<typeof setTimeout>): void;
}

export const systemExecutionClock: ExecutionClock = { now: () => performance.now() };
export const systemExecutionTimers: ExecutionTimers = {
  setTimeout: (callback, delayMs) => setTimeout(callback, delayMs),
  clearTimeout: (handle) => clearTimeout(handle),
};

function readClock(clock: ExecutionClock): number {
  const value = clock.now();
  if (!Number.isFinite(value)) throw new RangeError('The monotonic execution clock must return a finite value.');
  return value;
}

export interface BranchCancellationScope {
  readonly signal: AbortSignal;
  readonly deadlineAt: number;
  readonly reason: CancellationReason | undefined;
  remainingMs(): number;
  throwIfParentCancelled(): void;
  throwIfDeadlineExceeded(): void;
  createAttempt(timeoutMs: number): AttemptCancellationScope;
  dispose(): void;
}

export interface AttemptCancellationScope {
  readonly signal: AbortSignal;
  readonly reason: CancellationReason | undefined;
  readonly effectiveTimeoutMs: number;
  dispose(): void;
}

export function createBranchCancellationScope(options: {
  branchDeadlineMs: number;
  parentSignal?: AbortSignal;
  clock?: ExecutionClock;
  timers?: ExecutionTimers;
  onCancellation?: (reason: CancellationReason, scope: 'branch' | 'attempt') => void;
}): BranchCancellationScope {
  const clock = options.clock ?? systemExecutionClock;
  const timers = options.timers ?? systemExecutionTimers;
  const deadlineAt = readClock(clock) + options.branchDeadlineMs;
  if (!Number.isFinite(deadlineAt)) throw new RangeError('The calculated execution deadline is not finite.');
  const controller = new AbortController();
  let reason: CancellationReason | undefined;
  let deadlineTimer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;
  let parentListener: (() => void) | undefined;

  const cancel = (next: CancellationReason) => {
    if (reason !== undefined || disposed) return;
    reason = next;
    controller.abort(new ExecutionCancellationError(next));
    try { options.onCancellation?.(next, 'branch'); } catch { /* Diagnostics are best-effort. */ }
    if (deadlineTimer !== undefined) timers.clearTimeout(deadlineTimer);
    deadlineTimer = undefined;
  };
  const scheduleDeadline = () => {
    const remaining = deadlineAt - readClock(clock);
    if (remaining <= 0) { cancel('BRANCH_DEADLINE_EXCEEDED'); return; }
    // Round upward so fractional monotonic values do not expire a deadline early.
    deadlineTimer = timers.setTimeout(scheduleDeadline, Math.max(1, Math.ceil(remaining)));
  };

  if (options.parentSignal?.aborted) cancel('PARENT_CANCELLED');
  else if (options.parentSignal) {
    parentListener = () => cancel('PARENT_CANCELLED');
    options.parentSignal.addEventListener('abort', parentListener, { once: true });
  }
  if (!reason) scheduleDeadline();

  const scope: BranchCancellationScope = {
    signal: controller.signal,
    deadlineAt,
    get reason() { return reason; },
    remainingMs: () => Math.max(0, deadlineAt - readClock(clock)),
    throwIfParentCancelled: () => {
      if (reason === 'PARENT_CANCELLED' || options.parentSignal?.aborted) throw new ExecutionCancellationError('PARENT_CANCELLED');
    },
    throwIfDeadlineExceeded: () => {
      if (reason === 'BRANCH_DEADLINE_EXCEEDED' || deadlineAt - readClock(clock) <= 0) {
        cancel('BRANCH_DEADLINE_EXCEEDED');
        throw new ExecutionCancellationError('BRANCH_DEADLINE_EXCEEDED');
      }
    },
    createAttempt: (timeoutMs) => {
      scope.throwIfParentCancelled();
      scope.throwIfDeadlineExceeded();
      const remaining = scope.remainingMs();
      const effectiveTimeoutMs = Math.min(timeoutMs, remaining);
      const attemptController = new AbortController();
      let attemptReason: CancellationReason | undefined;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const accept = (next: CancellationReason) => {
        if (attemptReason !== undefined) return;
        attemptReason = next;
        attemptController.abort(new ExecutionCancellationError(next));
        try { options.onCancellation?.(next, 'attempt'); } catch { /* Diagnostics are best-effort. */ }
        if (timer !== undefined) timers.clearTimeout(timer);
        timer = undefined;
      };
      const branchAbort = () => accept(reason ?? 'BRANCH_DEADLINE_EXCEEDED');
      controller.signal.addEventListener('abort', branchAbort, { once: true });
      if (controller.signal.aborted) branchAbort();
      else {
        const expiresAtDeadline = remaining <= timeoutMs;
        timer = timers.setTimeout(() => {
          if (expiresAtDeadline) {
            cancel('BRANCH_DEADLINE_EXCEEDED');
            accept('BRANCH_DEADLINE_EXCEEDED');
          } else accept('ATTEMPT_TIMEOUT');
        }, Math.max(1, Math.ceil(effectiveTimeoutMs)));
      }
      return {
        signal: attemptController.signal,
        get reason() { return attemptReason; },
        effectiveTimeoutMs,
        dispose: () => {
          if (timer !== undefined) timers.clearTimeout(timer);
          timer = undefined;
          controller.signal.removeEventListener('abort', branchAbort);
        },
      };
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      if (deadlineTimer !== undefined) timers.clearTimeout(deadlineTimer);
      deadlineTimer = undefined;
      if (parentListener && options.parentSignal) options.parentSignal.removeEventListener('abort', parentListener);
    },
  };
  return scope;
}

export function cancellationReasonFromSignal(signal?: AbortSignal): CancellationReason | undefined {
  const reason = signal?.reason;
  return reason instanceof ExecutionCancellationError ? reason.reason : undefined;
}
