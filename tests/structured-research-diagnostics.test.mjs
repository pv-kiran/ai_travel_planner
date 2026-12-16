import assert from 'node:assert/strict';
import test from 'node:test';
import { BaseLlm, Runner } from '@google/adk';
import { mockHotels } from '../dist/src/data/hotels.js';
import { runActivityResearch, runFlightResearch, runHotelResearch } from '../dist/src/services/structured-research.js';

const call = (name, args) => ({ functionCall: { name, args } });
const text = (value) => ({ text: value });
const hotelInput = { city: 'Goa' };
const hotelRows = mockHotels.filter((hotel) => hotel.city === 'Goa');
const diagnosticPrefix = '[travel-research-debug] ';

class ScriptedModel extends BaseLlm {
  constructor(responses) { super({ model: 'scripted-hotel-diagnostics' }); this.responses = [...responses]; }
  async *generateContentAsync() {
    const response = this.responses.shift();
    assert.ok(response, 'Scripted model response is available.');
    if (response instanceof Error) throw response;
    yield { content: { role: 'model', parts: [response] }, turnComplete: true };
  }
  async connect() { throw new Error('No live model connection in diagnostic tests.'); }
}

async function withDiagnostics(value, execute) {
  const previous = process.env.TRAVEL_RESEARCH_DEBUG;
  const originalError = console.error;
  const lines = [];
  if (value === undefined) delete process.env.TRAVEL_RESEARCH_DEBUG;
  else process.env.TRAVEL_RESEARCH_DEBUG = value;
  console.error = (...args) => lines.push(args.join(' '));
  try {
    return { result: await execute(), lines };
  } finally {
    console.error = originalError;
    if (previous === undefined) delete process.env.TRAVEL_RESEARCH_DEBUG;
    else process.env.TRAVEL_RESEARCH_DEBUG = previous;
  }
}

function diagnostics(lines) {
  return lines.filter((line) => line.startsWith(diagnosticPrefix))
    .map((line) => JSON.parse(line.slice(diagnosticPrefix.length)));
}

function successfulModel() {
  return new ScriptedModel([
    call('search_hotels', hotelInput),
    call('set_model_response', { recordIds: hotelRows.map(({ id }) => id) }),
  ]);
}

test('diagnostics are disabled by default and public Hotel error remains unchanged', async () => {
  const { result, lines } = await withDiagnostics(undefined, () =>
    runHotelResearch(hotelInput, { model: new ScriptedModel([new Error('temporary model failure')]) }));
  assert.deepEqual(result, {
    status: 'error', code: 'MODEL_EXECUTION_FAILED', message: 'Hotel research could not be completed.',
  });
  assert.deepEqual(lines, []);
});

test('explicit diagnostics record ADK error event fields without sensitive error text', async () => {
  const rawSecret = 'SENSITIVE_SENTINEL_FOR_TEST';
  const error = new Error(JSON.stringify({
    error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: `Bearer ${rawSecret}` },
  }));
  const { result, lines } = await withDiagnostics('true', () => runHotelResearch(hotelInput, { model: new ScriptedModel([error]) }));
  assert.equal(result.status, 'error');
  if (result.status === 'error') assert.equal(result.code, 'MODEL_EXECUTION_FAILED');
  const [diagnostic] = diagnostics(lines);
  assert.equal(diagnostic.domain, 'hotel');
  assert.equal(diagnostic.stage, 'adk_error_event');
  assert.equal(diagnostic.providerHttpStatus, 429);
  assert.equal(diagnostic.searchCallObserved, false);
  assert.equal(diagnostic.toolResponseObserved, false);
  assert.equal(diagnostic.structuredOutputObserved, false);
  assert.equal(typeof diagnostic.invocationId, 'string');
  assert.equal(JSON.stringify(diagnostic).includes(rawSecret), false);
  assert.equal(lines.join('\n').includes(rawSecret), false);
});

test('provider error codes are reported only when surfaced and absent status remains omitted', async () => {
  const { lines } = await withDiagnostics('true', () => runHotelResearch(hotelInput, {
    model: new ScriptedModel([new Error(JSON.stringify({
      error: { code: 'RESOURCE_EXHAUSTED', message: 'The service is overloaded.' },
    }))]),
  }));
  const [diagnostic] = diagnostics(lines);
  assert.equal(diagnostic.providerErrorCode, 'RESOURCE_EXHAUSTED');
  assert.equal(diagnostic.providerHttpStatus, undefined);
  assert.equal(diagnostic.safeMessage, 'Provider reported a capacity or quota error');

  const unknown = await withDiagnostics('true', () => runHotelResearch(hotelInput, {
    model: new ScriptedModel([new Error('unclassified internal model text')]),
  }));
  const [unknownDiagnostic] = diagnostics(unknown.lines);
  assert.equal(unknownDiagnostic.providerHttpStatus, undefined);
  assert.equal(unknownDiagnostic.providerErrorCode, undefined);
  assert.equal(unknownDiagnostic.safeMessage, undefined);
});

test('the same opt-in ADK error diagnostics apply to flight, hotel, and activity research', async () => {
  const cases = [
    { domain: 'flight', run: runFlightResearch, input: { from: 'Kochi', to: 'Goa' } },
    { domain: 'hotel', run: runHotelResearch, input: hotelInput },
    { domain: 'activity', run: runActivityResearch, input: { city: 'Goa' } },
  ];
  const { lines } = await withDiagnostics('true', async () => {
    const outcomes = [];
    for (const item of cases) {
      outcomes.push(await item.run(item.input, { model: new ScriptedModel([new Error('network error')]) }));
    }
    assert.ok(outcomes.every((outcome) => outcome.status === 'error' && outcome.code === 'MODEL_EXECUTION_FAILED'));
    return outcomes;
  });
  const records = diagnostics(lines);
  assert.deepEqual(records.map(({ domain }) => domain), ['flight', 'hotel', 'activity']);
  assert.ok(records.every(({ stage }) => stage === 'adk_error_event'));
});

test('Hotel-specific Runner exception diagnostics include available safe status and code', async () => {
  const originalRunAsync = Runner.prototype.runAsync;
  Runner.prototype.runAsync = async function* () {
    throw Object.assign(new Error('fetch failed'), { name: 'ApiError', status: 503, code: 'UNAVAILABLE' });
  };
  try {
    const { result, lines } = await withDiagnostics('true', () => runHotelResearch(hotelInput, { model: successfulModel() }));
    assert.deepEqual(result, {
      status: 'error', code: 'MODEL_EXECUTION_FAILED', message: 'Hotel research could not be completed.',
    });
    const [diagnostic] = diagnostics(lines);
    assert.equal(diagnostic.domain, 'hotel');
    assert.equal(diagnostic.stage, 'runner_execution');
    assert.equal(diagnostic.exceptionClass, 'ApiError');
    assert.equal(diagnostic.providerHttpStatus, 503);
    assert.equal(diagnostic.providerErrorCode, 'UNAVAILABLE');
    assert.equal(diagnostic.safeMessage, 'Network request failed');
  } finally {
    Runner.prototype.runAsync = originalRunAsync;
  }
});

test('structured output processing failures record observed call and response without exposing payloads', async () => {
  const { result, lines } = await withDiagnostics('true', () => runHotelResearch(hotelInput, {
    model: new ScriptedModel([
      call('search_hotels', hotelInput),
      call('set_model_response', { recordIds: [], extraSensitiveField: 'do-not-log' }),
    ]),
  }));
  assert.equal(result.status, 'error');
  if (result.status === 'error') assert.equal(result.code, 'INVALID_STRUCTURED_OUTPUT');
  const outputFailure = diagnostics(lines).find((entry) => entry.stage === 'structured_output_processing');
  assert.ok(outputFailure);
  assert.equal(outputFailure.searchCallObserved, true);
  assert.equal(outputFailure.toolResponseObserved, true);
  assert.equal(JSON.stringify(outputFailure).includes('do-not-log'), false);
});

test('diagnostic output failures do not alter the controlled public error', async () => {
  const originalError = console.error;
  const previous = process.env.TRAVEL_RESEARCH_DEBUG;
  process.env.TRAVEL_RESEARCH_DEBUG = 'true';
  console.error = () => { throw new Error('diagnostic sink failed'); };
  try {
    const result = await runHotelResearch(hotelInput, { model: new ScriptedModel([new Error('model failed')]) });
    assert.deepEqual(result, {
      status: 'error', code: 'MODEL_EXECUTION_FAILED', message: 'Hotel research could not be completed.',
    });
  } finally {
    console.error = originalError;
    if (previous === undefined) delete process.env.TRAVEL_RESEARCH_DEBUG;
    else process.env.TRAVEL_RESEARCH_DEBUG = previous;
  }
});

test('successful Hotel research remains unchanged when diagnostics are enabled', async () => {
  const { result, lines } = await withDiagnostics('true', () => runHotelResearch(hotelInput, { model: successfulModel() }));
  assert.equal(result.status, 'success');
  if (result.status === 'success') {
    assert.equal(result.count, hotelRows.length);
    assert.deepEqual(result.results, hotelRows);
  }
  assert.deepEqual(diagnostics(lines), []);
});
