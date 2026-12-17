import type { TimeoutPolicy } from '../schemas/timeout-policy.schema.js';

export const DEFAULT_TIMEOUT_POLICY: Readonly<TimeoutPolicy> = Object.freeze({
  attemptTimeoutMs: 20_000,
  branchDeadlineMs: 45_000,
});
