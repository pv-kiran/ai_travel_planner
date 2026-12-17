import { z } from 'zod';

/** Limits protect application timers and bound total model execution attempts. */
export const MAX_RETRY_ATTEMPTS = 10;
export const MAX_RETRY_TIMER_MS = 120_000;

export const retryPolicySchema = z.object({
  maxAttempts: z.number().finite().int().positive().max(MAX_RETRY_ATTEMPTS),
  initialDelayMs: z.number().finite().int().nonnegative().safe().max(MAX_RETRY_TIMER_MS),
  maxDelayMs: z.number().finite().int().nonnegative().safe().max(MAX_RETRY_TIMER_MS),
  multiplier: z.number().finite().min(1),
  jitter: z.enum(['none', 'full']),
}).strict().superRefine((policy, context) => {
  if (policy.maxDelayMs < policy.initialDelayMs) {
    context.addIssue({ code: 'custom', path: ['maxDelayMs'], message: 'Maximum delay must be at least the initial delay.' });
  }
});

export type RetryPolicy = z.infer<typeof retryPolicySchema>;
