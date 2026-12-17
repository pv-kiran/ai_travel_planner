import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiError } from '@google/genai';
import { DEFAULT_RETRY_POLICY } from '../dist/src/constants/retry-policy.js';
import { classifyApplicationFailure, classifyException } from '../dist/src/services/research-error-classifier.js';
import { executeWithRetry } from '../dist/src/services/retry-executor.js';

const outcome = (status, classification) => ({ result: { status }, ...(classification === undefined ? {} : { classification }) });
const retryable = classifyException(new ApiError({ status: 503, message: 'not retained' }));
const conditional = classifyException(new ApiError({ status: 429, message: 'not retained' }));
const terminal = classifyApplicationFailure('TOOL_EXECUTION_FAILED');
const policy = (patch = {}) => ({ ...DEFAULT_RETRY_POLICY, ...patch });

function sequence(values, settings = {}) {
  const calls = { execute: 0, sleep: [], random: 0 };
  return {
    calls,
    run: () => executeWithRetry(async () => { calls.execute += 1; return values.shift(); }, policy(settings.policy), {
      sleep: async (ms) => { calls.sleep.push(ms); await settings.sleep?.(ms); },
      random: () => { calls.random += 1; return settings.random?.() ?? 0.5; },
      onEvent: settings.onEvent,
    }),
  };
}

test('success and no_results return immediately without delay', async () => {
  for (const status of ['success', 'no_results']) {
    const harness = sequence([outcome(status)]);
    const result = await harness.run();
    assert.equal(result.terminationReason, status);
    assert.deepEqual([result.attempts, result.retries, result.totalBackoffMs], [1, 0, 0]);
    assert.deepEqual(harness.calls.sleep, []);
  }
});

test('retryable failure followed by success uses full-jitter requested delay', async () => {
  const harness = sequence([outcome('error', retryable), outcome('success')], { random: () => 0.25 });
  const result = await harness.run();
  assert.equal(result.outcome.result.status, 'success');
  assert.deepEqual([result.attempts, result.retries, result.totalBackoffMs, result.terminationReason], [2, 1, 250, 'success']);
  assert.deepEqual(harness.calls.sleep, [250]);
});

test('two retryable failures use successive exponential backoffs', async () => {
  const harness = sequence([outcome('error', retryable), outcome('error', retryable), outcome('success')], { random: () => 0.5 });
  const result = await harness.run();
  assert.deepEqual(harness.calls.sleep, [500, 1000]);
  assert.deepEqual([result.attempts, result.retries, result.totalBackoffMs], [3, 2, 1500]);
  assert.equal(result.terminationReason, 'success');
});

test('retryable failure followed by no_results stops without another sleep', async () => {
  const harness = sequence([outcome('error', retryable), outcome('no_results')]);
  const result = await harness.run();
  assert.equal(result.terminationReason, 'no_results');
  assert.deepEqual([result.attempts, result.retries], [2, 1]);
  assert.deepEqual(harness.calls.sleep, [500]);
});

test('retry exhaustion preserves the latest outcome and classification', async () => {
  const latest = classifyException(new ApiError({ status: 502, message: 'second' }));
  const harness = sequence([outcome('error', retryable), outcome('error', latest), outcome('success')], { policy: { maxAttempts: 2 } });
  const result = await harness.run({});
  assert.equal(result.terminationReason, 'attempts_exhausted');
  assert.equal(result.outcome.classification.httpStatus, 502);
  assert.deepEqual([result.attempts, result.retries, result.totalBackoffMs], [2, 1, 500]);
  assert.deepEqual(harness.calls.sleep, [500]);
  assert.equal(harness.calls.execute, 2);
});

test('latest non-retryable or conditional failure stops after an earlier retryable failure', async () => {
  for (const [classification, reason] of [[terminal, 'non_retryable_failure'], [conditional, 'conditional_failure']]) {
    const harness = sequence([outcome('error', retryable), outcome('error', classification)]);
    const result = await harness.run();
    assert.equal(result.terminationReason, reason);
    assert.equal(result.outcome.classification.code, classification.code);
    assert.deepEqual(harness.calls.sleep, [500]);
  }
});

test('conditional, non-retryable, and unclassified failures do not retry', async () => {
  const cases = [
    [outcome('error', conditional), 'conditional_failure'],
    [outcome('error', terminal), 'non_retryable_failure'],
    [outcome('error'), 'unclassified_failure'],
    [outcome('error', { category: 'PROVIDER', code: 'BOGUS' }), 'unclassified_failure'],
    [outcome('unexpected'), 'unclassified_failure'],
  ];
  for (const [value, reason] of cases) {
    const harness = sequence([value]);
    const result = await harness.run();
    assert.equal(result.terminationReason, reason);
    assert.deepEqual(harness.calls.sleep, []);
  }
});

test('maxAttempts one disables retries and never sleeps', async () => {
  const harness = sequence([outcome('error', retryable)], { policy: { maxAttempts: 1 } });
  const result = await harness.run();
  assert.equal(result.terminationReason, 'attempts_exhausted');
  assert.deepEqual([result.attempts, result.retries], [1, 0]);
  assert.deepEqual(harness.calls.sleep, []);
});

test('invalid policy is rejected before execute is invoked', async () => {
  let executed = false;
  await assert.rejects(executeWithRetry(async () => { executed = true; return outcome('success'); }, { ...DEFAULT_RETRY_POLICY, maxAttempts: 0 }), /maxAttempts/);
  assert.equal(executed, false);
});

test('unexpected operation, sleep, and random failures propagate unchanged', async () => {
  const operationError = new Error('operation failure');
  await assert.rejects(executeWithRetry(async () => { throw operationError; }, DEFAULT_RETRY_POLICY), (error) => error === operationError);
  const sleepError = new Error('sleep failure');
  await assert.rejects(executeWithRetry(async () => outcome('error', retryable), DEFAULT_RETRY_POLICY, {
    sleep: async () => { throw sleepError; }, random: () => 0,
  }), (error) => error === sleepError);
  const randomError = new Error('random failure');
  await assert.rejects(executeWithRetry(async () => outcome('error', retryable), DEFAULT_RETRY_POLICY, {
    sleep: async () => {}, random: () => { throw randomError; },
  }), (error) => error === randomError);
});

test('metadata records requested delays and termination events without retaining prior outcomes', async () => {
  const events = [];
  const first = outcome('error', retryable);
  const second = outcome('success');
  const harness = sequence([first, second], { random: () => 0.2, onEvent: (event) => events.push(event) });
  const result = await harness.run();
  assert.deepEqual(harness.calls.sleep, [200]);
  assert.equal(result.totalBackoffMs, 200);
  assert.equal(events.find((event) => event.type === 'retry_scheduled').delayMs, 200);
  assert.equal(events.at(-1).terminationReason, 'success');
  assert.equal(result.outcome.result.status, 'success');
});

test('observer failures do not affect the retry outcome', async () => {
  const harness = sequence([outcome('success')], { onEvent: () => { throw new Error('diagnostic failed'); } });
  assert.equal((await harness.run()).terminationReason, 'success');
});

test('concurrent executions keep attempt counters and backoff metadata isolated', async () => {
  const delaysA = [];
  const delaysB = [];
  const run = (delays, count) => {
    let attempts = 0;
    return executeWithRetry(async () => {
      attempts += 1;
      return attempts < count ? outcome('error', retryable) : outcome('success');
    }, policy({ maxAttempts: 4 }), { sleep: async (ms) => delays.push(ms), random: () => 0.5 });
  };
  const [a, b] = await Promise.all([run(delaysA, 2), run(delaysB, 3)]);
  assert.deepEqual([a.attempts, a.retries, a.totalBackoffMs], [2, 1, 500]);
  assert.deepEqual([b.attempts, b.retries, b.totalBackoffMs], [3, 2, 1500]);
  assert.deepEqual(delaysA, [500]);
  assert.deepEqual(delaysB, [500, 1000]);
});
