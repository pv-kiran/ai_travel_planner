import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiError } from '@google/genai';
import { BaseLlm, InMemorySessionService, Runner } from '@google/adk';
import { mockActivities } from '../dist/src/data/activities.js';
import { mockFlights } from '../dist/src/data/flights.js';
import { mockHotels } from '../dist/src/data/hotels.js';
import { DEFAULT_RETRY_POLICY } from '../dist/src/constants/retry-policy.js';
import { runFlightResearch, runFlightResearchDetailed } from '../dist/src/services/structured-research.js';
import { runActivityResearchWithRetryDetailed, runFlightResearchWithRetryDetailed, runHotelResearchWithRetry } from '../dist/src/services/research-retry.js';
import { toActivityResearchResult, toFlightResearchResult } from '../dist/src/services/research-result.js';
import { planItinerary } from '../dist/src/services/itinerary-planning.js';
import { createTravelResearchWorkflow } from '../dist/src/workflows/travel-research.workflow.js';

const flightInput = { from: 'Kochi', to: 'Goa', maxStops: 0 };
const call = (name, args) => ({ functionCall: { name, args } });
const requirements = { departure: 'Kochi', destination: 'Goa', totalBudget: 25000, travellers: 2, durationDays: 3 };

class ScriptedModel extends BaseLlm {
  constructor(responses) { super({ model: 'scripted-retry-test' }); this.responses = [...responses]; this.requests = []; }
  async *generateContentAsync(request) {
    this.requests.push(structuredClone(request.contents ?? []));
    const response = this.responses.shift();
    assert.ok(response, 'script has the requested model response');
    if (response instanceof Error) throw response;
    yield { content: { role: 'model', parts: [response] }, turnComplete: true };
  }
  async connect() { throw new Error('This offline test must not connect to a model API.'); }
}

async function runWorkflow(workflow, userId = 'retry-graph-user') {
  const appName = 'retry-graph-test';
  const sessionService = new InMemorySessionService();
  const runner = new Runner({ appName, agent: workflow, sessionService });
  try {
    const session = await sessionService.createSession({ appName, userId });
    const events = [];
    for await (const event of runner.runAsync({
      userId, sessionId: session.id,
      newMessage: { role: 'user', parts: [{ text: JSON.stringify(requirements) }] },
    })) events.push(event);
    return events;
  } finally {
    await runner.close();
  }
}

const goodFlightIds = mockFlights.filter((record) => record.from === 'Kochi' && record.to === 'Goa' && record.stops === 0).map((record) => record.id);
const allGoaHotelIds = mockHotels.filter((record) => record.city === 'Goa').map((record) => record.id);
const affordableWiFiHotelIds = mockHotels.filter((record) => record.city === 'Goa' && record.pricePerNight <= 3000 && record.amenities.includes('Wi-Fi')).map((record) => record.id);

test('retrying a retryable model failure uses fresh Runner resources and returns only the successful attempt records', async () => {
  const model = new ScriptedModel([
    new ApiError({ status: 503, message: 'secret provider detail' }),
    call('search_flights', flightInput),
    call('set_model_response', { recordIds: goodFlightIds }),
  ]);
  const observedRunners = [];
  const originalRunAsync = Runner.prototype.runAsync;
  Runner.prototype.runAsync = async function* (params) {
    observedRunners.push({ agent: this.agent, sessionService: this.sessionService, pluginManager: this.pluginManager, sessionId: params.sessionId, plugins: [...this.pluginManager.plugins] });
    yield* originalRunAsync.call(this, params);
  };
  try {
    const result = await runFlightResearchWithRetryDetailed(flightInput, {
      model,
      retryPolicy: { ...DEFAULT_RETRY_POLICY, maxAttempts: 2, initialDelayMs: 5, maxDelayMs: 5, jitter: 'none' },
      retryDependencies: { sleep: async () => {}, random: () => { throw new Error('no-jitter must not use random'); } },
    });
    assert.equal(result.outcome.result.status, 'success');
    assert.deepEqual(result.outcome.result.results.map((row) => row.id), goodFlightIds);
    assert.deepEqual([result.attempts, result.retries, result.totalBackoffMs, result.terminationReason], [2, 1, 5, 'success']);
    assert.equal(observedRunners.length, 2);
    for (const key of ['agent', 'sessionService', 'pluginManager', 'sessionId']) {
      assert.equal(new Set(observedRunners.map((run) => run[key])).size, 2, `${key} should be fresh for each attempt`);
    }
    assert.equal(new Set(observedRunners.flatMap((run) => run.plugins)).size, 2, 'each attempt receives a distinct error-capture plugin');
    assert.equal(model.responses.length, 0);
    assert.doesNotMatch(JSON.stringify(model.requests[1]), /functionResponse/, 'the second attempt does not receive a previous attempt tool response');
    assert.doesNotMatch(JSON.stringify(result), /secret provider detail/);
  } finally {
    Runner.prototype.runAsync = originalRunAsync;
  }
});

test('retry exhaustion preserves the existing public model error and latest classification', async () => {
  const model = new ScriptedModel([
    new ApiError({ status: 503, message: 'first' }),
    new ApiError({ status: 502, message: 'second' }),
  ]);
  const result = await runFlightResearchWithRetryDetailed(flightInput, {
    model,
    retryPolicy: { ...DEFAULT_RETRY_POLICY, maxAttempts: 2, initialDelayMs: 0, maxDelayMs: 0, jitter: 'full' },
    retryDependencies: { sleep: async (ms) => assert.equal(ms, 0), random: () => 0.8 },
  });
  assert.deepEqual(result.outcome.result, { status: 'error', code: 'MODEL_EXECUTION_FAILED', message: 'Flight research could not be completed.' });
  assert.equal(result.outcome.classification.httpStatus, 502);
  assert.deepEqual([result.attempts, result.retries, result.terminationReason], [2, 1, 'attempts_exhausted']);
  assert.equal(model.requests.length, 2);
});

test('generic HTTP 429 and conditional outcomes are not automatically retried', async () => {
  const model = new ScriptedModel([new ApiError({ status: 429, message: 'RESOURCE_EXHAUSTED' })]);
  let sleeps = 0;
  const result = await runFlightResearchWithRetryDetailed(flightInput, {
    model,
    retryDependencies: { sleep: async () => { sleeps += 1; }, random: () => 0.5 },
  });
  assert.deepEqual([result.attempts, result.retries, result.terminationReason], [1, 0, 'conditional_failure']);
  assert.equal(result.outcome.classification.retryability, 'conditional');
  assert.equal(sleeps, 0);
  assert.equal(model.requests.length, 1);
});

test('existing single-attempt research API still performs exactly one Runner execution', async () => {
  const model = new ScriptedModel([
    new ApiError({ status: 503, message: 'first fails' }),
    call('search_flights', flightInput),
    call('set_model_response', { recordIds: goodFlightIds }),
  ]);
  const result = await runFlightResearch(flightInput, { model });
  assert.equal(result.status, 'error');
  assert.equal(result.code, 'MODEL_EXECUTION_FAILED');
  assert.equal(model.requests.length, 1);
  assert.equal(model.responses.length, 2);
});

test('Runner cleanup rejection propagates and is never retried', async () => {
  const originalClose = Runner.prototype.close;
  const closeError = new Error('cleanup failure');
  Runner.prototype.close = async function close() { throw closeError; };
  try {
    const model = new ScriptedModel([
      call('search_flights', flightInput),
      call('set_model_response', { recordIds: goodFlightIds }),
    ]);
    await assert.rejects(
      runFlightResearchWithRetryDetailed(flightInput, {
        model,
        retryPolicy: { ...DEFAULT_RETRY_POLICY, maxAttempts: 3, initialDelayMs: 0, maxDelayMs: 0, jitter: 'none' },
        retryDependencies: { sleep: async () => {}, random: () => 0.5 },
      }),
      (error) => error === closeError,
    );
    assert.equal(model.requests.length, 2, 'the successful model/tool execution was not repeated after cleanup rejected');
  } finally {
    Runner.prototype.close = originalClose;
  }
});

test('activity retry wrapper preserves free-price searches and leaves no_results terminal', async () => {
  const input = { city: 'Goa', maxPricePerPerson: 0 };
  const activityIds = mockActivities.filter((record) => record.city === 'Goa' && record.pricePerPerson === 0).map((record) => record.id);
  const model = new ScriptedModel([
    call('search_activities', input),
    call('set_model_response', { recordIds: activityIds }),
  ]);
  const outcome = await runActivityResearchWithRetryDetailed(input, { model });
  assert.equal(outcome.outcome.result.status, 'success');
  assert.ok(outcome.outcome.result.results.every((record) => record.pricePerPerson === 0));
  assert.deepEqual([outcome.attempts, outcome.retries, outcome.terminationReason], [1, 0, 'success']);
  assert.equal(model.requests.length, 2);

  const emptyModel = new ScriptedModel([
    call('search_activities', { city: 'London' }),
    call('set_model_response', { recordIds: [] }),
  ]);
  const empty = await runActivityResearchWithRetryDetailed({ city: 'London' }, { model: emptyModel });
  assert.equal(empty.outcome.result.status, 'no_results');
  assert.deepEqual([empty.attempts, empty.retries, empty.terminationReason], [1, 0, 'no_results']);
});

test('each attempt receives a clone of the original validated input snapshot', async () => {
  const input = { city: 'Goa', maxPricePerNight: 3000, amenities: ['Wi-Fi'] };
  const model = new ScriptedModel([
    new ApiError({ status: 503, message: 'first' }),
    call('search_hotels', input),
    call('set_model_response', { recordIds: affordableWiFiHotelIds }),
  ]);
  const hotelInput = { city: 'Goa', maxPricePerNight: 3000, amenities: ['Wi-Fi'] };
  const { runHotelResearchWithRetryDetailed } = await import('../dist/src/services/research-retry.js');
  const result = await runHotelResearchWithRetryDetailed(hotelInput, {
    model,
    retryPolicy: { ...DEFAULT_RETRY_POLICY, maxAttempts: 2, initialDelayMs: 2, maxDelayMs: 2, jitter: 'none' },
    retryDependencies: { sleep: async () => { hotelInput.amenities.push('Pool'); }, random: () => 0 },
  });
  assert.equal(result.outcome.result.status, 'success');
  assert.deepEqual(hotelInput.amenities, ['Wi-Fi', 'Pool']);
  assert.equal(JSON.stringify(model.requests).includes('Pool'), false);
});

test('retry diagnostics correlate attempts and exclude raw provider details', async () => {
  const previous = process.env.TRAVEL_RESEARCH_DEBUG;
  const originalError = console.error;
  const logs = [];
  process.env.TRAVEL_RESEARCH_DEBUG = 'true';
  console.error = (...args) => logs.push(args.join(' '));
  try {
    const model = new ScriptedModel([
      new ApiError({ status: 503, message: 'Bearer raw_secret_should_not_escape' }),
      call('search_flights', flightInput),
      call('set_model_response', { recordIds: goodFlightIds }),
    ]);
    const result = await runFlightResearchWithRetryDetailed(flightInput, {
      model,
      retryPolicy: { ...DEFAULT_RETRY_POLICY, maxAttempts: 2, initialDelayMs: 5, maxDelayMs: 5, jitter: 'none' },
      retryDependencies: { sleep: async () => {}, random: () => 0.4 },
    });
    const diagnostics = logs.filter((line) => line.startsWith('[travel-research-retry]')).map((line) => JSON.parse(line.slice(line.indexOf('{'))));
    const starts = diagnostics.filter((entry) => entry.event === 'attempt_started');
    assert.equal(new Set(starts.map((entry) => entry.retryCorrelationId)).size, 1);
    assert.equal(new Set(starts.map((entry) => entry.attemptExecutionId)).size, 2);
    assert.ok(diagnostics.some((entry) => entry.requestedDelayMs === 5));
    assert.ok(diagnostics.some((entry) => entry.terminationReason === 'success' && entry.attempts === 2));
    assert.doesNotMatch(logs.join('\n'), /raw_secret_should_not_escape/);
    assert.equal(result.attempts, 2);
  } finally {
    console.error = originalError;
    if (previous === undefined) delete process.env.TRAVEL_RESEARCH_DEBUG;
    else process.env.TRAVEL_RESEARCH_DEBUG = previous;
  }
});

test('retry diagnostic failure cannot alter the research result', async () => {
  const previous = process.env.TRAVEL_RESEARCH_DEBUG;
  const originalError = console.error;
  process.env.TRAVEL_RESEARCH_DEBUG = 'true';
  console.error = () => { throw new Error('terminal unavailable'); };
  try {
    const model = new ScriptedModel([
      call('search_flights', flightInput),
      call('set_model_response', { recordIds: goodFlightIds }),
    ]);
    const result = await runFlightResearchWithRetryDetailed(flightInput, { model });
    assert.equal(result.outcome.result.status, 'success');
  } finally {
    console.error = originalError;
    if (previous === undefined) delete process.env.TRAVEL_RESEARCH_DEBUG;
    else process.env.TRAVEL_RESEARCH_DEBUG = previous;
  }
});

test('retry metadata is available with diagnostics disabled by default', async () => {
  const previous = process.env.TRAVEL_RESEARCH_DEBUG;
  const originalError = console.error;
  const logs = [];
  delete process.env.TRAVEL_RESEARCH_DEBUG;
  console.error = (...args) => logs.push(args.join(' '));
  try {
    const model = new ScriptedModel([
      new ApiError({ status: 503, message: 'private' }),
      call('search_flights', flightInput),
      call('set_model_response', { recordIds: goodFlightIds }),
    ]);
    const result = await runFlightResearchWithRetryDetailed(flightInput, {
      model,
      retryPolicy: { ...DEFAULT_RETRY_POLICY, maxAttempts: 2, initialDelayMs: 0, maxDelayMs: 0, jitter: 'none' },
      retryDependencies: { sleep: async () => {}, random: () => 0.4 },
    });
    assert.equal(result.attempts, 2);
    assert.equal(result.retries, 1);
    assert.deepEqual(logs, []);
  } finally {
    console.error = originalError;
    if (previous === undefined) delete process.env.TRAVEL_RESEARCH_DEBUG;
    else process.env.TRAVEL_RESEARCH_DEBUG = previous;
  }
});

test('research graph retries only the failed hotel branch and aggregates after its final outcome', async () => {
  const hotelModel = new ScriptedModel([
    new ApiError({ status: 503, message: 'temporary model failure' }),
    call('search_hotels', { city: 'Goa' }),
    call('set_model_response', { recordIds: allGoaHotelIds }),
  ]);
  let flightCalls = 0;
  let hotelCalls = 0;
  let activityCalls = 0;
  const flightResult = toFlightResearchResult({ source: 'mock_dataset', count: 1, flights: [mockFlights[0]] });
  const activityResult = toActivityResearchResult({ source: 'mock_dataset', count: 1, activities: [mockActivities[0]] });
  const hotel = (input) => {
    hotelCalls += 1;
    return runHotelResearchWithRetry(input, {
      model: hotelModel,
      retryPolicy: { ...DEFAULT_RETRY_POLICY, maxAttempts: 2, initialDelayMs: 1, maxDelayMs: 1, jitter: 'none' },
      retryDependencies: { sleep: async () => {}, random: () => 0.5 },
    });
  };
  const workflow = createTravelResearchWorkflow({ executors: {
    flight: async () => { flightCalls += 1; return flightResult; },
    hotel,
    activity: async () => { activityCalls += 1; return activityResult; },
  } });
  const events = await runWorkflow(workflow);
  const aggregate = events.find((event) => event.author === 'aggregate_travel_research');
  assert.ok(aggregate);
  assert.equal(aggregate.output.status, 'success', JSON.stringify(aggregate.output));
  assert.deepEqual(aggregate.output.hotels.results.map((row) => row.id), allGoaHotelIds);
  assert.deepEqual([flightCalls, hotelCalls, activityCalls], [1, 1, 1], 'graph branch executor runs once; hotel retry stays inside its branch');
  assert.equal(hotelModel.requests.length, 3, 'hotel uses one failed model call and two calls on its fresh successful Runner');
  assert.ok(events.findIndex((event) => event.author === 'research_hotels') < events.findIndex((event) => event.author === 'aggregate_travel_research'));
});

test('hotel retry exhaustion preserves successful sibling results and existing partial failure semantics', async () => {
  const hotelModel = new ScriptedModel([
    new ApiError({ status: 503, message: 'first failure' }),
    new ApiError({ status: 503, message: 'second failure' }),
  ]);
  const flightResult = toFlightResearchResult({ source: 'mock_dataset', count: 1, flights: [mockFlights[0]] });
  const activityResult = toActivityResearchResult({ source: 'mock_dataset', count: 1, activities: [mockActivities[0]] });
  const workflow = createTravelResearchWorkflow({ executors: {
    flight: async () => flightResult,
    hotel: (input) => runHotelResearchWithRetry(input, {
      model: hotelModel,
      retryPolicy: { ...DEFAULT_RETRY_POLICY, maxAttempts: 2, initialDelayMs: 0, maxDelayMs: 0, jitter: 'none' },
      retryDependencies: { sleep: async () => {}, random: () => 0.5 },
    }),
    activity: async () => activityResult,
  } });
  const events = await runWorkflow(workflow, 'retry-exhaustion-user');
  const aggregate = events.find((event) => event.author === 'aggregate_travel_research')?.output;
  assert.equal(aggregate.status, 'partial_failure');
  assert.equal(aggregate.hotels.code, 'MODEL_EXECUTION_FAILED');
  assert.deepEqual(aggregate.flights.results.map((row) => row.id), [mockFlights[0].id]);
  assert.deepEqual(aggregate.activities.results.map((row) => row.id), [mockActivities[0].id]);
  assert.equal(hotelModel.requests.length, 2);
  const planningModel = new ScriptedModel([]);
  const planning = await planItinerary(aggregate, { model: planningModel });
  assert.equal(planning.status, 'insufficient_research');
  assert.deepEqual(planning.unavailableRequiredDomains.map((item) => item.domain), ['hotels']);
  assert.equal(planningModel.requests.length, 0, 'existing readiness guard still skips the model after exhausted required research');
});
