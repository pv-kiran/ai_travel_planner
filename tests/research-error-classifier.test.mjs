import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiError } from '@google/genai';
import { classifiedErrorSchema } from '../dist/src/schemas/classified-error.schema.js';
import {
  classifyAdkErrorEvent,
  classifyApplicationFailure,
  classifyException,
} from '../dist/src/services/research-error-classifier.js';

test('HTTP status policy is deterministic for every approved status', () => {
  const cases = [
    [400, 'PROVIDER', 'non_retryable'],
    [401, 'AUTHENTICATION', 'non_retryable'],
    [403, 'AUTHORIZATION', 'non_retryable'],
    [404, 'PROVIDER', 'non_retryable'],
    [408, 'TIMEOUT', 'conditional'],
    [429, 'RATE_LIMIT', 'conditional'],
    [500, 'PROVIDER', 'conditional'],
    [502, 'PROVIDER', 'retryable'],
    [503, 'PROVIDER', 'retryable'],
    [504, 'PROVIDER', 'conditional'],
  ];
  for (const [status, category, retryability] of cases) {
    const classified = classifyException(new ApiError({ status, message: 'private provider message' }));
    assert.equal(classified.httpStatus, status);
    assert.equal(classified.category, category);
    assert.equal(classified.retryability, retryability);
    assert.doesNotMatch(classified.message, /private/);
  }
});

test('offline ApiError uses its actual status/message shape and ignores untyped body details', () => {
  const apiError = new ApiError({
    status: 429,
    message: JSON.stringify({ error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'quota text' } }),
  });
  assert.equal(apiError.name, 'ApiError');
  assert.equal(apiError.status, 429);
  assert.equal('code' in apiError, false);
  assert.equal('headers' in apiError, false);
  assert.equal(classifyException(apiError).category, 'RATE_LIMIT');
  assert.equal(classifyException(apiError).retryability, 'conditional');
});

test('only explicit validated provider disposition refines an otherwise generic 429', () => {
  const error = new ApiError({ status: 429, message: 'RESOURCE_EXHAUSTED' });
  const throttled = classifyException(error, { verifiedProviderDisposition: 'temporary_throttling' });
  assert.deepEqual([throttled.category, throttled.code, throttled.retryability], ['RATE_LIMIT', 'PROVIDER_RATE_LIMITED', 'retryable']);
  const quota = classifyException(error, { verifiedProviderDisposition: 'quota_exhausted' });
  assert.deepEqual([quota.category, quota.code, quota.retryability], ['QUOTA', 'PROVIDER_QUOTA_EXHAUSTED', 'non_retryable']);
  assert.equal(classifyException(error, { verifiedProviderDisposition: 'temporary_throttling' }).httpStatus, 429);

  const ambiguous = classifyAdkErrorEvent({ errorCode: 'RESOURCE_EXHAUSTED', errorMessage: 'try again' });
  assert.deepEqual([ambiguous.category, ambiguous.retryability], ['UNKNOWN', 'non_retryable']);
});

test('recognized network reset is retryable and explicit timeouts are conditional', () => {
  const reset = Object.assign(new Error('socket reset'), { code: 'ECONNRESET' });
  assert.deepEqual([classifyException(reset).category, classifyException(reset).retryability], ['NETWORK', 'retryable']);
  const timeout = Object.assign(new Error('not used as evidence'), { name: 'APIConnectionTimeoutError' });
  assert.deepEqual([classifyException(timeout).category, classifyException(timeout).retryability], ['TIMEOUT', 'conditional']);
  const timedOutCode = Object.assign(new Error('message ignored'), { code: 'ETIMEDOUT' });
  assert.deepEqual([classifyException(timedOutCode).category, classifyException(timedOutCode).retryability], ['TIMEOUT', 'conditional']);
});

test('cancellation and arbitrary thrown values do not become timeout or retryable failures', () => {
  for (const value of [new Error('caller stopped'), Object.assign(new Error('cancel'), { name: 'AbortError' }), 'HTTP 503', { status: 503 }]) {
    const classified = classifyException(value);
    assert.equal(classified.category, 'UNKNOWN');
    assert.equal(classified.retryability, 'non_retryable');
  }
});

test('cause traversal is bounded, cycle-safe, and prefers typed HTTP evidence', () => {
  const wrapped = new Error('outer', { cause: new ApiError({ status: 503, message: 'inner' }) });
  assert.equal(classifyException(wrapped).httpStatus, 503);

  let deep = new ApiError({ status: 503, message: 'deep' });
  for (let i = 0; i < 7; i += 1) deep = new Error(`wrapper-${i}`, { cause: deep });
  assert.equal(classifyException(deep).category, 'UNKNOWN');

  const cyclic = new Error('cycle');
  Object.defineProperty(cyclic, 'cause', { value: cyclic });
  assert.equal(classifyException(cyclic).retryability, 'non_retryable');
});

test('status and structured event codes outrank message text', () => {
  const conflicting = Object.assign(new Error('HTTP 503 temporary throttle'), { name: 'ApiError', status: 401 });
  assert.deepEqual([classifyException(conflicting).category, classifyException(conflicting).retryability], ['AUTHENTICATION', 'non_retryable']);
  assert.equal(classifyAdkErrorEvent({ errorCode: '429', errorMessage: 'HTTP 401 private body' }).httpStatus, 429);
  assert.equal(classifyAdkErrorEvent({ errorCode: 'SAFETY', errorMessage: 'HTTP 503' }).category, 'UNKNOWN');
  assert.deepEqual([classifyAdkErrorEvent({ errorCode: 'DEADLINE_EXCEEDED' }).category, classifyAdkErrorEvent({ errorCode: 'DEADLINE_EXCEEDED' }).retryability], ['TIMEOUT', 'conditional']);
});

test('recognized programming errors, tool failures, and application outcomes map to fixed safe contracts', () => {
  assert.deepEqual([classifyException(new TypeError('raw internal detail')).category, classifyException(new TypeError()).code], ['INTERNAL', 'INTERNAL_ERROR']);
  assert.deepEqual([classifyApplicationFailure('TOOL_EXECUTION_FAILED').category, classifyApplicationFailure('TOOL_EXECUTION_FAILED').retryability], ['TOOL_EXECUTION', 'non_retryable']);
  assert.deepEqual([classifyApplicationFailure('INVALID_STRUCTURED_OUTPUT').category, classifyApplicationFailure('INVALID_STRUCTURED_OUTPUT').retryability], ['STRUCTURED_OUTPUT', 'conditional']);
  assert.deepEqual([classifyApplicationFailure('SOURCE_DATA_MISMATCH').category, classifyApplicationFailure('MISSING_AUTHORITATIVE_TOOL_RESULTS').category], ['INTERNAL', 'INTERNAL']);
  assert.equal(classifyApplicationFailure('unrecognized').code, 'UNKNOWN_ERROR');
});

test('ADK error events use code fields only and sensitive messages never enter the normalized contract', () => {
  const raw = 'secret_sentinel_value';
  const event = classifyAdkErrorEvent({ errorCode: '503', errorMessage: `Bearer ${raw}` });
  assert.equal(event.httpStatus, 503);
  assert.equal(JSON.stringify(event).includes(raw), false);
  assert.equal(JSON.stringify(classifyAdkErrorEvent({ errorCode: 'UNKNOWN_ERROR', errorMessage: raw })).includes(raw), false);
});

test('classified error schema is strict, validates status, combinations, and fixed messages', () => {
  const valid = classifyException(new ApiError({ status: 429, message: 'x' }));
  assert.equal(classifiedErrorSchema.safeParse({ ...valid, extra: true }).success, false);
  assert.equal(classifiedErrorSchema.safeParse({ ...valid, httpStatus: 99 }).success, false);
  assert.equal(classifiedErrorSchema.safeParse({ ...valid, category: 'PROVIDER' }).success, false);
  assert.equal(classifiedErrorSchema.safeParse({ ...valid, message: 'raw secret' }).success, false);
  assert.equal(classifiedErrorSchema.safeParse({
    category: 'QUOTA', code: 'PROVIDER_QUOTA_EXHAUSTED', retryability: 'retryable',
    message: 'The available provider quota is exhausted.',
  }).success, false);
});
