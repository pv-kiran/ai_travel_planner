import type { RetryPolicy } from '../schemas/retry-policy.schema.js';

/** Three total attempts with capped exponential backoff and full jitter. */
export const DEFAULT_RETRY_POLICY: Readonly<RetryPolicy> = Object.freeze({
  maxAttempts: 3,
  initialDelayMs: 1_000,
  maxDelayMs: 10_000,
  multiplier: 2,
  jitter: 'full',
});
