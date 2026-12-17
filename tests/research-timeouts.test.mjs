import assert from 'node:assert/strict';
import test from 'node:test';
import { BaseLlm, Context, InMemorySessionService, InvocationContext, PluginManager, Runner } from '@google/adk';
import { mockActivities } from '../dist/src/data/activities.js';
import { mockFlights } from '../dist/src/data/flights.js';
import { mockHotels } from '../dist/src/data/hotels.js';
import { DEFAULT_TIMEOUT_POLICY } from '../dist/src/constants/timeout-policy.js';
import { timeoutPolicySchema } from '../dist/src/schemas/timeout-policy.schema.js';
import {
  createBranchCancellationScope,
  ExecutionCancellationError,
} from '../dist/src/services/execution-cancellation.js';
import { executeWithRetry } from '../dist/src/services/retry-executor.js';
import { runFlightResearchWithRetryDetailed, runHotelResearchWithRetryDetailed } from '../dist/src/services/research-retry.js';
import { DEFAULT_RETRY_POLICY } from '../dist/src/constants/retry-policy.js';
import { classifyException } from '../dist/src/services/research-error-classifier.js';
import { planCompleteTravel } from '../dist/src/services/travel-planning.js';
import { planItinerary } from '../dist/src/services/itinerary-planning.js';
import { toActivityResearchResult, toFlightResearchResult, toHotelResearchResult } from '../dist/src/services/research-result.js';
import { createTravelResearchWorkflow } from '../dist/src/workflows/travel-research.workflow.js';
import { createPlanTripTool } from '../dist/src/tools/plan-trip.tool.js';
import { TRAVEL_REQUIREMENTS_STATE_KEY } from '../dist/src/constants/travel-requirements.js';

function fakeTime() {
  let now = 0;
  let nextId = 0;
  const jobs = new Map();
  return {
    clock: { now: () => now },
    timers: {
      setTimeout(callback, delay) { const id = ++nextId; jobs.set(id, { at: now + delay, callback }); return id; },
      clearTimeout(id) { jobs.delete(id); },
    },
    advance(ms) {
      const target = now + ms;
      while (true) {
        const next = [...jobs.entries()].sort((a, b) => a[1].at - b[1].at)[0];
        if (!next || next[1].at > target) break;
        jobs.delete(next[0]); now = next[1].at; next[1].callback();
      }
      now = target;
    },
    pending: () => jobs.size,
  };
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

async function bounded(promise, label) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`Timed out waiting for ${label}`)), 3000); }),
  ]).finally(() => clearTimeout(timer));
}

function instrumentAbortListeners(signal) {
  const listeners = new Set();
  const add = signal.addEventListener.bind(signal);
  const remove = signal.removeEventListener.bind(signal);
  signal.addEventListener = (type, listener, options) => {
    if (type === 'abort' && listener) listeners.add(listener);
    return add(type, listener, options);
  };
  signal.removeEventListener = (type, listener, options) => {
    if (type === 'abort' && listener) listeners.delete(listener);
    return remove(type, listener, options);
  };
  return listeners;
}

function completeResearchRecords() {
  const flight = mockFlights.find((record) => record.from === 'Kochi' && record.to === 'Goa');
  const hotel = mockHotels.find((record) => record.city === 'Goa');
  const activity = mockActivities.find((record) => record.city === 'Goa');
  return {
    flight: toFlightResearchResult({ source: 'mock_dataset', count: 1, flights: [flight] }),
    hotel: toHotelResearchResult({ source: 'mock_dataset', count: 1, hotels: [hotel] }),
    activity: toActivityResearchResult({ source: 'mock_dataset', count: 1, activities: [activity] }),
  };
}

test('timeout policy defaults are strict, bounded, and immutable', () => {
  assert.deepEqual(timeoutPolicySchema.parse(DEFAULT_TIMEOUT_POLICY), { attemptTimeoutMs: 20_000, branchDeadlineMs: 45_000 });
  for (const bad of [0, -1, 1.5, NaN, Infinity, '20000', Number.MAX_SAFE_INTEGER + 1, 120_001]) {
    assert.equal(timeoutPolicySchema.safeParse({ attemptTimeoutMs: bad, branchDeadlineMs: 45_000 }).success, false);
  }
  assert.equal(timeoutPolicySchema.safeParse({ attemptTimeoutMs: 20_000, branchDeadlineMs: 45_000, extra: true }).success, false);
  assert.equal(timeoutPolicySchema.safeParse({ attemptTimeoutMs: 20_000, branchDeadlineMs: 100 }).success, true);
  assert.equal(Object.isFrozen(DEFAULT_TIMEOUT_POLICY), true);
});

test('attempt timeout and branch deadline preserve their distinct application reasons', () => {
  const time = fakeTime();
  const branch = createBranchCancellationScope({ branchDeadlineMs: 100, clock: time.clock, timers: time.timers });
  const attempt = branch.createAttempt(20);
  time.advance(20);
  assert.equal(attempt.reason, 'ATTEMPT_TIMEOUT');
  assert.equal(branch.reason, undefined);
  attempt.dispose(); branch.dispose();

  const deadlineTime = fakeTime();
  const deadlineBranch = createBranchCancellationScope({ branchDeadlineMs: 20, clock: deadlineTime.clock, timers: deadlineTime.timers });
  const deadlineAttempt = deadlineBranch.createAttempt(100);
  deadlineTime.advance(20);
  assert.equal(deadlineBranch.reason, 'BRANCH_DEADLINE_EXCEEDED');
  assert.equal(deadlineAttempt.reason, 'BRANCH_DEADLINE_EXCEEDED');
  deadlineAttempt.dispose(); deadlineBranch.dispose();
  assert.equal(time.pending() + deadlineTime.pending(), 0);
});

test('an already-aborted parent prevents an attempt and preserves a safe parent cancellation reason', async () => {
  const controller = new AbortController();
  controller.abort('do not expose raw reason');
  let calls = 0;
  await assert.rejects(executeWithRetry(async () => { calls++; return { result: { status: 'success' } }; }, DEFAULT_RETRY_POLICY, {}, {
    signal: controller.signal,
  }), (error) => error instanceof ExecutionCancellationError && error.reason === 'PARENT_CANCELLED' && error.metadata?.attempts === 0);
  assert.equal(calls, 0);

  const racedParent = new AbortController();
  await assert.rejects(executeWithRetry(async () => {
    racedParent.abort('private reason');
    throw new ExecutionCancellationError('PARENT_CANCELLED');
  }, DEFAULT_RETRY_POLICY, {}, { signal: racedParent.signal, deferAttemptStart: true }),
  (error) => error instanceof ExecutionCancellationError && error.metadata?.attempts === 0);
});

test('branch deadline before an attempt returns a controlled outcome without counting an attempt', async () => {
  const time = fakeTime();
  const branch = createBranchCancellationScope({ branchDeadlineMs: 10, clock: time.clock, timers: time.timers });
  time.advance(10);
  let calls = 0;
  const outcome = { result: { status: 'error' } };
  const result = await executeWithRetry(async () => { calls++; return outcome; }, DEFAULT_RETRY_POLICY, {}, {
    signal: branch.signal, remainingMs: branch.remainingMs, onDeadline: () => outcome,
  });
  assert.deepEqual([calls, result.attempts, result.retries, result.terminationReason, result.cancellationReason],
    [0, 0, 0, 'branch_deadline_exceeded', 'BRANCH_DEADLINE_EXCEEDED']);
  branch.dispose();
});

test('backoff that would consume the remaining branch budget starts no replacement attempt', async () => {
  const time = fakeTime();
  const branch = createBranchCancellationScope({ branchDeadlineMs: 5, clock: time.clock, timers: time.timers });
  let attempts = 0;
  let sleeps = 0;
  const error = Object.assign(new Error('private'), { name: 'ApiError', status: 503 });
  const retryable = classifyException(error);
  const result = await executeWithRetry(async () => {
    attempts++;
    return { result: { status: 'error' }, classification: retryable };
  }, { ...DEFAULT_RETRY_POLICY, maxAttempts: 2, initialDelayMs: 10, maxDelayMs: 10, jitter: 'none' }, {
    sleep: async () => { sleeps++; }, random: () => 0.5,
  }, {
    signal: branch.signal, remainingMs: branch.remainingMs, now: time.clock.now,
    onDeadline: () => ({ result: { status: 'error' }, cancellationReason: 'BRANCH_DEADLINE_EXCEEDED' }),
  });
  assert.deepEqual([attempts, sleeps, result.attempts, result.retries, result.totalBackoffMs], [1, 0, 1, 0, 0]);
  assert.equal(result.terminationReason, 'branch_deadline_exceeded');
  branch.dispose();
});

test('cancellation during backoff prevents the next attempt and propagates parent cancellation', async () => {
  const parent = new AbortController();
  let attempts = 0;
  await assert.rejects(executeWithRetry(async () => {
    attempts++;
    return { result: { status: 'error' }, classification: classifyException(Object.assign(new Error(), { status: 503, name: 'ApiError' })) };
  }, { ...DEFAULT_RETRY_POLICY, maxAttempts: 2, initialDelayMs: 10, maxDelayMs: 10, jitter: 'none' }, {
    sleep: async (_ms, signal) => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(new DOMException('Aborted by the signal.', 'AbortError')), { once: true });
      parent.abort('private cancellation detail');
    }), random: () => 0.5,
  }, { signal: parent.signal }), (error) => error instanceof ExecutionCancellationError && error.reason === 'PARENT_CANCELLED');
  assert.equal(attempts, 1);

  const failingParent = new AbortController();
  const sleepError = new Error('unexpected scheduler failure');
  await assert.rejects(executeWithRetry(async () => ({
    result: { status: 'error' },
    classification: classifyException(Object.assign(new Error(), { status: 503, name: 'ApiError' })),
  }), { ...DEFAULT_RETRY_POLICY, maxAttempts: 2, initialDelayMs: 10, maxDelayMs: 10, jitter: 'none' }, {
    sleep: async () => { failingParent.abort(); throw sleepError; }, random: () => 0.5,
  }, { signal: failingParent.signal }), (error) => error === sleepError);
});

test('research retry wrapper removes its parent listener when cancellation interrupts backoff', async () => {
  const parent = new AbortController();
  const parentListeners = instrumentAbortListeners(parent.signal);
  const time = fakeTime();
  let modelCalls = 0;
  const model = new class extends BaseLlm {
    constructor() { super({ model: 'scripted-retryable-before-backoff' }); }
    async *generateContentAsync() {
      modelCalls++;
      throw Object.assign(new Error('synthetic 503'), { name: 'ApiError', status: 503 });
    }
    async connect() { throw new Error('Offline interrupted-backoff test.'); }
  }();
  await assert.rejects(runFlightResearchWithRetryDetailed({ from: 'Kochi', to: 'Goa' }, {
    model, parentSignal: parent.signal,
    timeoutPolicy: { attemptTimeoutMs: 20, branchDeadlineMs: 100 },
    retryPolicy: { ...DEFAULT_RETRY_POLICY, maxAttempts: 2, initialDelayMs: 10, maxDelayMs: 10, jitter: 'none' },
    executionClock: time.clock, executionTimers: time.timers,
    retryDependencies: {
      random: () => 0.5,
      sleep: async (_ms, signal) => new Promise((resolve, reject) => {
        signal.addEventListener('abort', () => reject(new DOMException('cancelled', 'AbortError')), { once: true });
        parent.abort('private parent reason');
      }),
    },
  }), (error) => error instanceof ExecutionCancellationError && error.reason === 'PARENT_CANCELLED');
  assert.equal(modelCalls, 1, 'interrupted backoff does not launch another research execution');
  assert.equal(parentListeners.size, 0, 'the research wrapper removes its parent cancellation listener');
  assert.equal(time.pending(), 0, 'branch deadline timer is cleared after interrupted backoff');
});

class PendingModel extends BaseLlm {
  constructor() { super({ model: 'scripted-timeout-test' }); this.calls = 0; this.started = new Promise((resolve) => { this.startedResolve = resolve; }); }
  async *generateContentAsync(_request, _stream, signal) {
    this.calls++;
    this.startedResolve(signal);
    await new Promise((resolve, reject) => {
      if (signal?.aborted) reject(signal.reason);
      else signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
    yield { content: { role: 'model', parts: [{ text: '{}' }] }, turnComplete: true };
  }
  async connect() { throw new Error('Offline cancellation test must not connect.'); }
}

class NonCooperativeModel extends BaseLlm {
  constructor() {
    super({ model: 'scripted-non-cooperative-test' });
    this.started = new Promise((resolve) => { this.startedResolve = resolve; });
    this.releasePromise = new Promise((resolve) => { this.release = resolve; });
  }
  async *generateContentAsync(_request, _stream, signal) {
    this.startedResolve(signal);
    await this.releasePromise;
    yield { content: { role: 'model', parts: [{ functionCall: { name: 'search_flights', args: { from: 'Kochi', to: 'Goa' } } }] }, turnComplete: false };
  }
  async connect() { throw new Error('Offline cancellation test must not connect.'); }
}

test('actual structured research Runner receives timeout signal and maps local timeout to existing public error', async () => {
  const time = fakeTime();
  const model = new PendingModel();
  const previousDebug = process.env.TRAVEL_RESEARCH_DEBUG;
  const originalError = console.error;
  const logs = [];
  process.env.TRAVEL_RESEARCH_DEBUG = 'true';
  console.error = (...args) => logs.push(args.join(' '));
  try {
    const resultPromise = runFlightResearchWithRetryDetailed({ from: 'Kochi', to: 'Goa' }, {
      model,
      timeoutPolicy: { attemptTimeoutMs: 20, branchDeadlineMs: 100 },
      retryPolicy: { ...DEFAULT_RETRY_POLICY, maxAttempts: 3, initialDelayMs: 0, maxDelayMs: 0, jitter: 'none' },
      executionClock: time.clock,
      executionTimers: time.timers,
      retryDependencies: { sleep: async () => {}, random: () => 0.5 },
    });
    const signal = await model.started;
    assert.equal(signal instanceof AbortSignal, true);
    time.advance(20);
    const result = await resultPromise;
    assert.equal(signal.aborted, true);
    assert.equal(result.outcome.result.status, 'error');
    assert.equal(result.outcome.result.code, 'MODEL_EXECUTION_FAILED');
    assert.equal(result.attempts, 1);
    assert.equal(result.retries, 0);
    assert.equal(result.terminationReason, 'attempt_timeout');
    assert.equal(result.cancellationReason, 'ATTEMPT_TIMEOUT');
    assert.equal(result.configuredAttemptTimeoutMs, 20);
    assert.equal(result.effectiveAttemptTimeoutMs, 20);
    assert.match(logs.join('\n'), /cancellation_requested/);
    assert.match(logs.join('\n'), /local_settlement_observed/);
    assert.doesNotMatch(logs.join('\n'), /private|prompt|tool arguments/i);
    assert.equal(time.pending(), 0);
  } finally {
    console.error = originalError;
    if (previousDebug === undefined) delete process.env.TRAVEL_RESEARCH_DEBUG;
    else process.env.TRAVEL_RESEARCH_DEBUG = previousDebug;
  }
});

test('non-cooperative ADK model is awaited after timeout and its late response cannot become success', async () => {
  const time = fakeTime();
  const model = new NonCooperativeModel();
  const execution = runFlightResearchWithRetryDetailed({ from: 'Kochi', to: 'Goa' }, {
    model,
    timeoutPolicy: { attemptTimeoutMs: 25, branchDeadlineMs: 100 },
    retryPolicy: { ...DEFAULT_RETRY_POLICY, maxAttempts: 3, initialDelayMs: 0, maxDelayMs: 0, jitter: 'none' },
    executionClock: time.clock,
    executionTimers: time.timers,
    retryDependencies: { sleep: async () => {}, random: () => 0.5 },
  });
  const signal = await model.started;
  time.advance(25);
  let settled = false;
  void execution.then(() => { settled = true; });
  await Promise.resolve();
  assert.equal(signal.aborted, true);
  assert.equal(settled, false, 'timeout requests cancellation but does not detach the pending model operation');
  model.release();
  const result = await execution;
  assert.equal(result.outcome.result.status, 'error');
  assert.equal(result.terminationReason, 'attempt_timeout');
  assert.equal(result.attempts, 1);
  assert.equal(time.pending(), 0);
});

test('a non-cooperative operation is awaited and never replaced by a second attempt', async () => {
  const time = fakeTime();
  let release;
  let started;
  const began = new Promise((resolve) => { started = resolve; });
  let attempts = 0;
  const branch = createBranchCancellationScope({ branchDeadlineMs: 100, clock: time.clock, timers: time.timers });
  const execution = executeWithRetry(async () => {
    attempts++;
    return new Promise((resolve) => { release = resolve; started(); });
  }, DEFAULT_RETRY_POLICY, {}, {
    signal: branch.signal,
    remainingMs: branch.remainingMs,
    onDeadline: () => ({ result: { status: 'error' }, cancellationReason: 'BRANCH_DEADLINE_EXCEEDED' }),
  });
  await began;
  time.advance(100);
  let settled = false;
  void execution.then(() => { settled = true; });
  await Promise.resolve();
  assert.equal(settled, false);
  assert.equal(attempts, 1);
  release({ result: { status: 'success' } });
  const result = await execution;
  assert.equal(result.terminationReason, 'branch_deadline_exceeded');
  assert.equal(attempts, 1);
  branch.dispose();
});

test('parent cancellation reaches every started parallel research branch and awaits their settlement', async () => {
  const parent = new AbortController();
  const started = [];
  let resolveStarted;
  const allStarted = new Promise((resolve) => { resolveStarted = resolve; });
  const executor = async (_input, signal) => {
    started.push(signal);
    if (started.length === 3) resolveStarted();
    return new Promise((resolve) => signal.addEventListener('abort', () => resolve({
      status: 'error', code: 'MODEL_EXECUTION_FAILED', message: 'Research could not be completed.',
    }), { once: true }));
  };
  const requirements = { departure: 'Kochi', destination: 'Goa', totalBudget: 25000, travellers: 2, durationDays: 3 };
  let itineraryCalls = 0;
  const planning = planCompleteTravel(requirements, {
    parentSignal: parent.signal,
    workflowOptions: { executors: { flight: executor, hotel: executor, activity: executor } },
    itineraryPlanner: async () => { itineraryCalls++; throw new Error('Itinerary must not start after cancellation.'); },
  });
  await allStarted;
  parent.abort('sensitive caller reason');
  await assert.rejects(planning, (error) => error instanceof ExecutionCancellationError && error.reason === 'PARENT_CANCELLED');
  assert.equal(started.length, 3);
  assert.ok(started.every((signal) => signal.aborted));
  assert.equal(itineraryCalls, 0, 'downstream itinerary generation must not start after cancellation');
});

test('plan_trip FunctionTool Context signal reaches the nested research branches', async () => {
  const parent = new AbortController();
  const appName = `cancelled-plan-${crypto.randomUUID()}`;
  const userId = 'cancelled-plan-user';
  const sessionService = new InMemorySessionService();
  const session = await sessionService.createSession({
    appName, userId,
    state: { [TRAVEL_REQUIREMENTS_STATE_KEY]: { departure: 'Kochi', destination: 'Goa', totalBudget: 25_000, travellers: 2, durationDays: 3 } },
  });
  const invocationContext = new InvocationContext({ sessionService, session, invocationId: crypto.randomUUID(),
    pluginManager: new PluginManager(), abortSignal: parent.signal });
  const context = new Context({ invocationContext });
  const observedSignals = [];
  let resolveStarted;
  const started = new Promise((resolve) => { resolveStarted = resolve; });
  const executor = async (_input, signal) => {
    observedSignals.push(signal);
    if (observedSignals.length === 3) resolveStarted();
    return new Promise((resolve) => signal.addEventListener('abort', () => resolve({
      status: 'error', code: 'MODEL_EXECUTION_FAILED', message: 'Research could not be completed.',
    }), { once: true }));
  };
  const tool = createPlanTripTool({ workflowOptions: { executors: { flight: executor, hotel: executor, activity: executor } } });
  const operation = tool.runAsync({ args: {}, toolContext: context });
  await started;
  parent.abort('private reason');
  let response;
  let thrown;
  try { response = await operation; } catch (error) { thrown = error; }
  assert.ok(thrown || response?.status !== 'success');
  assert.equal(observedSignals.length, 3);
  assert.ok(observedSignals.every((signal) => signal.aborted));
});

test('local hotel timeout is isolated in the actual graph, fan-in preserves successful siblings, and itinerary readiness blocks the model', async () => {
  const time = fakeTime();
  const siblingsCompleted = deferred();
  const hotelStarted = deferred();
  const observations = [];
  const records = completeResearchRecords();
  const hotelModel = new class extends BaseLlm {
    constructor() { super({ model: 'scripted-hotel-timeout' }); this.calls = 0; this.cancelled = false; }
    async *generateContentAsync(request, _stream, signal) {
      this.calls++;
      assert.ok(Object.keys(request.toolsDict).includes('search_hotels'));
      hotelStarted.resolve(signal);
      await new Promise((resolve, reject) => {
        if (signal.aborted) { this.cancelled = true; resolve(); return; }
        signal.addEventListener('abort', () => { this.cancelled = true; resolve(); }, { once: true });
      });
      throw signal.reason;
    }
    async connect() { throw new Error('Offline timeout test must not connect.'); }
  }();
  const itineraryModel = new class extends BaseLlm {
    constructor() { super({ model: 'must-not-run-itinerary' }); this.calls = 0; }
    async *generateContentAsync() { this.calls++; throw new Error('Readiness guard failed to stop itinerary model.'); }
    async connect() { throw new Error('Offline timeout test must not connect.'); }
  }();
  let flightCalls = 0;
  let activityCalls = 0;
  const siblingSignals = [];
  let siblingCount = 0;
  const completedSibling = (domain, signal, result) => {
    siblingSignals.push(signal);
    siblingCount++;
    if (siblingCount === 2) siblingsCompleted.resolve();
    return result;
  };
  const flight = async (_input, signal) => { flightCalls++; return completedSibling('flight', signal, records.flight); };
  const activity = async (_input, signal) => { activityCalls++; return completedSibling('activity', signal, records.activity); };
  const hotel = async (input, signal) => {
    const execution = await runHotelResearchWithRetryDetailed(input, {
      model: hotelModel,
      parentSignal: signal,
      timeoutPolicy: { attemptTimeoutMs: 15, branchDeadlineMs: 100 },
      retryPolicy: { ...DEFAULT_RETRY_POLICY, maxAttempts: 3, initialDelayMs: 0, maxDelayMs: 0, jitter: 'none' },
      executionClock: time.clock,
      executionTimers: time.timers,
      retryDependencies: { sleep: async () => {}, random: () => 0.5 },
    });
    observations.push({ hotelExecution: execution });
    return execution.outcome.result;
  };
  const workflow = createTravelResearchWorkflow({
    executors: { flight, hotel, activity },
    onBranchEvent: (event) => observations.push(event),
  });
  const sessionService = new InMemorySessionService();
  const runner = new Runner({ appName: 'timeout-sibling-isolation', agent: workflow, sessionService });
  const session = await sessionService.createSession({ appName: 'timeout-sibling-isolation', userId: 'timeout-user' });
  const events = [];
  const execution = (async () => {
    for await (const event of runner.runAsync({ userId: session.userId, sessionId: session.id,
      newMessage: { role: 'user', parts: [{ text: JSON.stringify({ departure: 'Kochi', destination: 'Goa', totalBudget: 25000, travellers: 2, durationDays: 3 }) }] } })) events.push(event);
  })();
  try {
    const hotelSignal = await bounded(hotelStarted.promise, 'hotel model start');
    await bounded(siblingsCompleted.promise, 'flight and activity completion');
    assert.equal(events.some((event) => event.author === 'aggregate_travel_research'), false, 'fan-in waits for hotel settlement');
    time.advance(15);
    await bounded(execution, 'aggregate completion after hotel cancellation');
    const aggregate = events.find((event) => event.author === 'aggregate_travel_research')?.output;
    assert.ok(aggregate);
    assert.equal(hotelSignal.aborted, true);
    assert.equal(hotelModel.cancelled, true, 'hotel model observes its local cancellation');
    assert.equal(hotelModel.calls, 1, 'local timeout is terminal and not retried');
    const hotelExecution = observations.find((item) => item.hotelExecution)?.hotelExecution;
    assert.equal(hotelExecution.attempts, 1);
    assert.equal(hotelExecution.retries, 0);
    assert.equal(hotelExecution.terminationReason, 'attempt_timeout');
    assert.deepEqual([flightCalls, activityCalls], [1, 1]);
    assert.ok(siblingSignals.every((signal) => !signal.aborted), 'local hotel timeout does not cancel sibling branches');
    assert.equal(aggregate.status, 'partial_failure');
    assert.equal(aggregate.hotels.status, 'error');
    assert.equal(aggregate.hotels.code, 'MODEL_EXECUTION_FAILED');
    assert.deepEqual(aggregate.flights.results, records.flight.results);
    assert.deepEqual(aggregate.activities.results, records.activity.results);
    assert.equal(observations.filter((event) => event.domain === 'hotel' && event.phase === 'completed').length, 1);
    const planning = await planItinerary(aggregate, { model: itineraryModel });
    assert.equal(planning.status, 'insufficient_research');
    assert.equal(itineraryModel.calls, 0, 'overnight hotel readiness blocks itinerary model execution');
  } finally {
    if (!hotelSignalAborted(hotelModel)) time.advance(15);
    await execution.catch(() => {});
    await runner.close();
  }
});

function hotelSignalAborted(model) { return model.cancelled; }

test('timeout followed by Runner.close rejection propagates cleanup failure and releases timeout resources', async () => {
  const time = fakeTime();
  const parent = new AbortController();
  let parentAdds = 0;
  let parentRemoves = 0;
  const add = parent.signal.addEventListener.bind(parent.signal);
  const remove = parent.signal.removeEventListener.bind(parent.signal);
  parent.signal.addEventListener = (...args) => { parentAdds++; return add(...args); };
  parent.signal.removeEventListener = (...args) => { parentRemoves++; return remove(...args); };
  const model = new PendingModel();
  const originalClose = Runner.prototype.close;
  const cleanupFailure = new Error('timeout cleanup rejection');
  let closeCalls = 0;
  Runner.prototype.close = async function close() { closeCalls++; throw cleanupFailure; };
  try {
    const execution = runFlightResearchWithRetryDetailed({ from: 'Kochi', to: 'Goa' }, {
      model, parentSignal: parent.signal,
      timeoutPolicy: { attemptTimeoutMs: 12, branchDeadlineMs: 100 },
      retryPolicy: { ...DEFAULT_RETRY_POLICY, maxAttempts: 3, initialDelayMs: 0, maxDelayMs: 0, jitter: 'none' },
      executionClock: time.clock, executionTimers: time.timers,
      retryDependencies: { sleep: async () => {}, random: () => 0.5 },
    });
    const signal = await bounded(model.started, 'structured Runner start');
    time.advance(12);
    await assert.rejects(execution, (error) => error === cleanupFailure);
    assert.equal(signal.aborted, true);
    assert.ok(closeCalls >= 1, 'Runner cleanup was attempted');
    assert.equal(model.calls, 1, 'cleanup rejection did not start a replacement attempt');
    assert.equal(time.pending(), 0);
    assert.equal(parentAdds, parentRemoves, 'the branch removed its parent abort listener');
  } finally {
    Runner.prototype.close = originalClose;
  }
});

function planningFixture(model, parentSignal) {
  const records = completeResearchRecords();
  return planCompleteTravel({ departure: 'Kochi', destination: 'Goa', totalBudget: 25000, travellers: 2, durationDays: 3 }, {
    parentSignal,
    itineraryModel: model,
    workflowOptions: { executors: {
      flight: async () => records.flight,
      hotel: async () => records.hotel,
      activity: async () => records.activity,
    } },
  });
}

test('parent cancellation during active itinerary Runner is observed, settled, cleaned up, and remains control flow', async () => {
  const parent = new AbortController();
  const started = deferred();
  let cancellationObserved = false;
  let modelCalls = 0;
  const model = new class extends BaseLlm {
    constructor() { super({ model: 'scripted-active-itinerary' }); }
    async *generateContentAsync(_request, _stream, signal) {
      modelCalls++;
      started.resolve(signal);
      await new Promise((resolve, reject) => {
        if (signal.aborted) { cancellationObserved = true; reject(signal.reason); return; }
        signal.addEventListener('abort', () => { cancellationObserved = true; reject(signal.reason); }, { once: true });
      });
    }
    async connect() { throw new Error('Offline itinerary cancellation test.'); }
  }();
  const originalClose = Runner.prototype.close;
  const closedAgents = [];
  Runner.prototype.close = async function close() { closedAgents.push(this.agent?.name); return originalClose.call(this); };
  try {
    const planning = planningFixture(model, parent.signal);
    const itinerarySignal = await bounded(started.promise, 'itinerary model start');
    parent.abort('caller detail is private');
    await assert.rejects(planning, (error) => error instanceof ExecutionCancellationError && error.reason === 'PARENT_CANCELLED');
    assert.equal(itinerarySignal.aborted, true);
    assert.equal(cancellationObserved, true);
    assert.ok(closedAgents.includes('itinerary_agent'), 'active itinerary Runner completes cleanup');
    assert.ok(closedAgents.length >= 2, 'research and itinerary execution resources complete cleanup');
    assert.equal(modelCalls, 1);
  } finally {
    Runner.prototype.close = originalClose;
  }
});

test('non-cooperative active itinerary remains pending until released and late output cannot become a plan', async () => {
  const parent = new AbortController();
  const started = deferred();
  const release = deferred();
  let modelCalls = 0;
  let cleanupCalls = 0;
  const model = new class extends BaseLlm {
    constructor() { super({ model: 'scripted-non-cooperative-itinerary' }); }
    async *generateContentAsync(_request, _stream, signal) {
      modelCalls++;
      started.resolve(signal);
      await release.promise;
      yield { content: { role: 'model', parts: [{ text: JSON.stringify({ flightId: mockFlights.find((row) => row.from === 'Kochi' && row.to === 'Goa').id, hotelId: mockHotels.find((row) => row.city === 'Goa').id, activityIds: [] }) }] }, turnComplete: true };
    }
    async connect() { throw new Error('Offline non-cooperative itinerary test.'); }
  }();
  const originalClose = Runner.prototype.close;
  Runner.prototype.close = async function close() {
    if (this.agent?.name === 'itinerary_agent') cleanupCalls++;
    return originalClose.call(this);
  };
  let planning;
  try {
    planning = planningFixture(model, parent.signal);
    const signal = await bounded(started.promise, 'non-cooperative itinerary model start');
    parent.abort('ignored by the controlled model');
    assert.equal(signal.aborted, true, 'cancellation was requested');
    let settled = false;
    void planning.then(() => { settled = true; }, () => { settled = true; });
    await Promise.resolve();
    assert.equal(settled, false, 'planning does not claim local settlement while model work remains pending');
    assert.equal(cleanupCalls, 0, 'itinerary Runner remains open while its model operation is pending');
    release.resolve();
    await assert.rejects(planning, (error) => error instanceof ExecutionCancellationError && error.reason === 'PARENT_CANCELLED');
    assert.equal(modelCalls, 1, 'late successful model output is not accepted or retried');
    assert.equal(cleanupCalls, 2, 'itinerary Runner cleanup follows local settlement');
  } finally {
    release.resolve();
    await planning?.catch(() => {});
    Runner.prototype.close = originalClose;
  }
});

test('cancellation precedence is deterministic and preserves the first reason in each scope', () => {
  const make = (parentSignal, timeoutMs = 10, deadlineMs = 100) => {
    const time = fakeTime();
    const reasons = [];
    const branch = createBranchCancellationScope({ branchDeadlineMs: deadlineMs, parentSignal, clock: time.clock, timers: time.timers,
      onCancellation: (reason, scope) => reasons.push([scope, reason]) });
    const branchListeners = instrumentAbortListeners(branch.signal);
    const attempt = branch.createAttempt(timeoutMs);
    return { time, branch, attempt, reasons, branchListeners };
  };

  const parentFirst = new AbortController();
  const parentCase = make(parentFirst.signal);
  parentFirst.abort('raw parent reason');
  parentCase.time.advance(10);
  assert.deepEqual([parentCase.branch.reason, parentCase.attempt.reason], ['PARENT_CANCELLED', 'PARENT_CANCELLED']);
  parentCase.attempt.dispose(); parentCase.branch.dispose();

  const attemptFirstParentLater = new AbortController();
  const attemptCase = make(attemptFirstParentLater.signal);
  attemptCase.time.advance(10);
  attemptFirstParentLater.abort('later parent reason');
  assert.deepEqual([attemptCase.attempt.reason, attemptCase.branch.reason], ['ATTEMPT_TIMEOUT', 'PARENT_CANCELLED']);
  attemptCase.attempt.dispose(); attemptCase.branch.dispose();

  const attemptBeforeDeadline = make(undefined, 10, 20);
  attemptBeforeDeadline.time.advance(10);
  assert.equal(attemptBeforeDeadline.attempt.reason, 'ATTEMPT_TIMEOUT');
  attemptBeforeDeadline.time.advance(10);
  assert.deepEqual([attemptBeforeDeadline.branch.reason, attemptBeforeDeadline.attempt.reason], [
    'BRANCH_DEADLINE_EXCEEDED', 'ATTEMPT_TIMEOUT',
  ], 'later branch expiry cannot overwrite the attempt scope first accepted cause');
  attemptBeforeDeadline.attempt.dispose(); attemptBeforeDeadline.branch.dispose();

  const parentBeforeDeadline = new AbortController();
  const parentDeadline = make(parentBeforeDeadline.signal, 100, 10);
  parentBeforeDeadline.abort();
  parentDeadline.time.advance(10);
  assert.equal(parentDeadline.branch.reason, 'PARENT_CANCELLED');
  assert.equal(parentDeadline.attempt.reason, 'PARENT_CANCELLED');
  parentDeadline.attempt.dispose(); parentDeadline.branch.dispose();

  const deadlineBeforeParent = new AbortController();
  const deadlineParent = make(deadlineBeforeParent.signal, 100, 10);
  deadlineParent.time.advance(10);
  deadlineBeforeParent.abort();
  assert.equal(deadlineParent.branch.reason, 'BRANCH_DEADLINE_EXCEEDED');
  assert.equal(deadlineParent.attempt.reason, 'BRANCH_DEADLINE_EXCEEDED');
  deadlineParent.attempt.dispose(); deadlineParent.branch.dispose();

  const constrained = make(undefined, 100, 10);
  constrained.time.advance(10);
  assert.equal(constrained.attempt.reason, 'BRANCH_DEADLINE_EXCEEDED', 'remaining branch budget owns a constrained attempt expiration');
  constrained.time.advance(20);
  assert.equal(constrained.attempt.reason, 'BRANCH_DEADLINE_EXCEEDED', 'later timeout observations cannot overwrite the first accepted reason');
  assert.deepEqual(constrained.reasons.filter(([, reason]) => reason === 'BRANCH_DEADLINE_EXCEEDED').sort((a, b) => a[0].localeCompare(b[0])), [
    ['attempt', 'BRANCH_DEADLINE_EXCEEDED'], ['branch', 'BRANCH_DEADLINE_EXCEEDED'],
  ], 'one terminal callback per affected scope is emitted; repeats do not duplicate either callback');
  constrained.attempt.dispose(); constrained.branch.dispose();
  assert.equal(constrained.branchListeners.size, 0, 'attempt listener is removed from the branch signal');
});

test('application-owned abort listeners and timers are cleaned after success, timeout, parent cancel, and deadline', () => {
  const runCase = ({ cancel, advanceAttempt = false, deadlineMs = 100 } = {}) => {
    const time = fakeTime();
    const parent = new AbortController();
    const parentListeners = instrumentAbortListeners(parent.signal);
    const branch = createBranchCancellationScope({ branchDeadlineMs: deadlineMs, parentSignal: parent.signal, clock: time.clock, timers: time.timers });
    const attemptListeners = instrumentAbortListeners(branch.signal);
    const attempt = branch.createAttempt(10);
    if (cancel === 'parent') parent.abort();
    else if (advanceAttempt) time.advance(10);
    else if (cancel === 'deadline') time.advance(deadlineMs);
    attempt.dispose(); branch.dispose();
    return { time, parentListeners, attemptListeners };
  };
  for (const options of [{}, { advanceAttempt: true }, { cancel: 'parent' }, { cancel: 'deadline', deadlineMs: 10 }]) {
    const result = runCase(options);
    assert.equal(result.parentListeners.size, 0);
    assert.equal(result.attemptListeners.size, 0);
    assert.equal(result.time.pending(), 0);
  }

  const sharedParent = new AbortController();
  const sharedParentListeners = instrumentAbortListeners(sharedParent.signal);
  for (let execution = 0; execution < 5; execution++) {
    const time = fakeTime();
    const branch = createBranchCancellationScope({ branchDeadlineMs: 50, parentSignal: sharedParent.signal, clock: time.clock, timers: time.timers });
    const branchListeners = instrumentAbortListeners(branch.signal);
    const attempt = branch.createAttempt(10);
    attempt.dispose(); branch.dispose();
    assert.equal(branchListeners.size, 0, `execution ${execution + 1} removes its attempt listener`);
    assert.equal(sharedParentListeners.size, 0, `execution ${execution + 1} does not accumulate parent listeners`);
    assert.equal(time.pending(), 0);
  }
});
