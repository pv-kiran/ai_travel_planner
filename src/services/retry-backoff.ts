import { retryPolicySchema, type RetryPolicy } from '../schemas/retry-policy.schema.js';

/** Calculate one whole-millisecond delay; no timer or operation is executed here. */
export function calculateBackoffDelay(
  retryNumber: number,
  policyInput: RetryPolicy,
  random: () => number = Math.random,
): { backoffMs: number; delayMs: number } {
  const policy = retryPolicySchema.parse(policyInput);
  if (!Number.isSafeInteger(retryNumber) || retryNumber < 1) {
    throw new RangeError('Retry number must be a positive safe integer.');
  }

  const backoffMs = cappedExponentialBackoff(retryNumber, policy);
  if (policy.jitter === 'none') return { backoffMs, delayMs: Math.floor(backoffMs) };

  const randomValue = random();
  if (typeof randomValue !== 'number' || !Number.isFinite(randomValue) || randomValue < 0 || randomValue >= 1) {
    throw new RangeError('Random value must be finite and in the range [0, 1).');
  }
  return { backoffMs, delayMs: Math.floor(backoffMs * randomValue) };
}

function cappedExponentialBackoff(retryNumber: number, policy: RetryPolicy): number {
  if (policy.initialDelayMs === 0 || policy.maxDelayMs === 0) return 0;
  if (policy.multiplier === 1) return Math.min(policy.initialDelayMs, policy.maxDelayMs);

  const candidateLog = Math.log(policy.initialDelayMs) + (retryNumber - 1) * Math.log(policy.multiplier);
  const maximumLog = Math.log(policy.maxDelayMs);
  if (!Number.isFinite(candidateLog) || candidateLog >= maximumLog) return policy.maxDelayMs;
  const exponent = retryNumber - 1;
  const factor = policy.multiplier ** exponent;
  const candidate = policy.initialDelayMs * factor;
  if (!Number.isFinite(factor) || !Number.isFinite(candidate)) return policy.maxDelayMs;
  return Math.min(policy.maxDelayMs, candidate);
}
