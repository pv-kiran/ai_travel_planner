import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_RETRY_POLICY } from '../dist/src/constants/retry-policy.js';
import { MAX_RETRY_ATTEMPTS, MAX_RETRY_TIMER_MS, retryPolicySchema } from '../dist/src/schemas/retry-policy.schema.js';

test('default retry policy is exact, valid, and immutable', () => {
  assert.deepEqual(DEFAULT_RETRY_POLICY, { maxAttempts: 3, initialDelayMs: 1000, maxDelayMs: 10000, multiplier: 2, jitter: 'full' });
  assert.equal(Object.isFrozen(DEFAULT_RETRY_POLICY), true);
  assert.equal(retryPolicySchema.safeParse(DEFAULT_RETRY_POLICY).success, true);
});

test('one attempt is valid and disables additional retries', () => {
  assert.equal(retryPolicySchema.safeParse({ ...DEFAULT_RETRY_POLICY, maxAttempts: 1 }).success, true);
});

test('attempts, delays, and multiplier are bounded and validated', () => {
  const invalid = [
    { maxAttempts: 0 }, { maxAttempts: 1.5 }, { maxAttempts: MAX_RETRY_ATTEMPTS + 1 },
    { initialDelayMs: -1 }, { initialDelayMs: 1.2 }, { initialDelayMs: Infinity },
    { initialDelayMs: MAX_RETRY_TIMER_MS + 1 }, { maxDelayMs: -1 },
    { maxDelayMs: MAX_RETRY_TIMER_MS + 1 }, { multiplier: 0.99 }, { multiplier: Infinity },
    { jitter: 'equal' }, { unknown: true },
  ];
  for (const patch of invalid) assert.equal(retryPolicySchema.safeParse({ ...DEFAULT_RETRY_POLICY, ...patch }).success, false, JSON.stringify(patch));
});

test('maximum delay cannot be less than initial delay', () => {
  assert.equal(retryPolicySchema.safeParse({ ...DEFAULT_RETRY_POLICY, initialDelayMs: 3000, maxDelayMs: 2000 }).success, false);
});

test('schema parsing returns an independent policy snapshot', () => {
  const input = { ...DEFAULT_RETRY_POLICY };
  const parsed = retryPolicySchema.parse(input);
  assert.notEqual(parsed, input);
  parsed.maxAttempts = 1;
  assert.equal(input.maxAttempts, 3);
  assert.equal(DEFAULT_RETRY_POLICY.maxAttempts, 3);
});
