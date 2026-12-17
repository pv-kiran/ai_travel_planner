import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_RETRY_POLICY } from '../dist/src/constants/retry-policy.js';
import { calculateBackoffDelay } from '../dist/src/services/retry-backoff.js';

const policy = (patch = {}) => ({ ...DEFAULT_RETRY_POLICY, ...patch });

test('capped exponential backoff grows from the initial delay', () => {
  assert.deepEqual(calculateBackoffDelay(1, policy(), () => 0), { backoffMs: 1000, delayMs: 0 });
  assert.deepEqual(calculateBackoffDelay(2, policy(), () => 0), { backoffMs: 2000, delayMs: 0 });
  assert.deepEqual(calculateBackoffDelay(3, policy(), () => 0), { backoffMs: 4000, delayMs: 0 });
});

test('backoff is capped and huge retry numbers do not overflow', () => {
  assert.equal(calculateBackoffDelay(5, policy(), () => 0).backoffMs, 10000);
  const huge = calculateBackoffDelay(Number.MAX_SAFE_INTEGER, policy(), () => 0);
  assert.deepEqual(huge, { backoffMs: 10000, delayMs: 0 });
});

test('zero initial delay and multiplier one are handled', () => {
  assert.deepEqual(calculateBackoffDelay(7, policy({ initialDelayMs: 0, maxDelayMs: 0 }), () => 0.9), { backoffMs: 0, delayMs: 0 });
  assert.deepEqual(calculateBackoffDelay(9, policy({ multiplier: 1, initialDelayMs: 2500 }), () => 0), { backoffMs: 2500, delayMs: 0 });
});

test('fractional multipliers preserve backoff precision and floor requested delays', () => {
  const fractional = policy({ initialDelayMs: 7, maxDelayMs: 100, multiplier: 1.5, jitter: 'none' });
  assert.deepEqual(calculateBackoffDelay(2, fractional), { backoffMs: 10.5, delayMs: 10 });
  assert.deepEqual(calculateBackoffDelay(2, { ...fractional, jitter: 'full' }, () => 0.5), { backoffMs: 10.5, delayMs: 5 });
});

test('full jitter floors the random fraction and respects both endpoints', () => {
  assert.deepEqual(calculateBackoffDelay(1, policy(), () => 0), { backoffMs: 1000, delayMs: 0 });
  assert.deepEqual(calculateBackoffDelay(1, policy(), () => 0.5), { backoffMs: 1000, delayMs: 500 });
  assert.deepEqual(calculateBackoffDelay(1, policy(), () => 0.999999), { backoffMs: 1000, delayMs: 999 });
});

test('no jitter never invokes randomness', () => {
  assert.deepEqual(calculateBackoffDelay(2, policy({ jitter: 'none' }), () => { throw new Error('must not run'); }), { backoffMs: 2000, delayMs: 2000 });
});

test('retry number and injected random values are validated', () => {
  for (const retryNumber of [0, -1, 1.5, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => calculateBackoffDelay(retryNumber, policy()), RangeError);
  }
  for (const value of [-0.1, 1, NaN, Infinity, '0.5']) {
    assert.throws(() => calculateBackoffDelay(1, policy(), () => value), RangeError);
  }
});

test('delays stay whole, nonnegative, and no greater than the cap', () => {
  for (const random of [0, 0.1, 0.5, 0.999999]) {
    const { backoffMs, delayMs } = calculateBackoffDelay(40, policy(), () => random);
    assert.equal(Number.isInteger(delayMs), true);
    assert.ok(delayMs >= 0 && delayMs <= 10000);
    assert.ok(backoffMs <= 10000);
  }
});
