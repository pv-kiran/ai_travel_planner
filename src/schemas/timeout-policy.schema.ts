import { z } from 'zod';

/** Keep timeout values within Node's supported timer range and project timer policy. */
export const MAX_TIMEOUT_MS = 120_000;

export const timeoutPolicySchema = z.object({
  attemptTimeoutMs: z.number().finite().int().positive().safe().max(MAX_TIMEOUT_MS),
  branchDeadlineMs: z.number().finite().int().positive().safe().max(MAX_TIMEOUT_MS),
}).strict();

export type TimeoutPolicy = z.infer<typeof timeoutPolicySchema>;
