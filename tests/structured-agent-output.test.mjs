import assert from 'node:assert/strict';
import test from 'node:test';
import { BaseLlm, LlmAgent } from '@google/adk';
import { createStructuredActivityAgent, createStructuredFlightAgent, createStructuredHotelAgent } from '../dist/src/agents/structured-research.agent.js';
import { mockActivities } from '../dist/src/data/activities.js';
import { mockFlights } from '../dist/src/data/flights.js';
import { mockHotels } from '../dist/src/data/hotels.js';
import { runActivityResearch, runFlightResearch, runHotelResearch } from '../dist/src/services/structured-research.js';

const call = (name, args) => ({ functionCall: { name, args } });
const toolNames = { flight: 'search_flights', hotel: 'search_hotels', activity: 'search_activities' };

class ScriptedLlm extends BaseLlm {
  constructor(responses) {
    super({ model: 'scripted-structured-research' });
    this.responses = [...responses];
    this.requests = [];
  }
  async *generateContentAsync(request) {
    this.requests.push({
      contents: structuredClone(request.contents),
      tools: Object.fromEntries(Object.entries(request.toolsDict).map(([name, tool]) => [name, tool._getDeclaration?.()])),
      config: structuredClone(request.config ?? {}),
    });
    const response = this.responses.shift();
    if (response instanceof Error) throw response;
    assert.ok(response, 'Scripted model has a response for each model request.');
    yield { content: { role: 'model', parts: [response] }, turnComplete: true };
  }
  async connect() { throw new Error('Scripted model does not support live connections.'); }
}

async function scriptedRun(run, input, toolName, toolArgs, ids) {
  const model = new ScriptedLlm([
    call(toolName, toolArgs),
    call('set_model_response', { recordIds: ids }),
  ]);
  const result = await run(input, { model });
  return { result, model };
}

test('structured specialist factories retain one search tool and add a compact output schema without outputKey', () => {
  const configs = [
    [createStructuredFlightAgent(), 'flight_agent', 'search_flights'],
    [createStructuredHotelAgent(), 'hotel_agent', 'search_hotels'],
    [createStructuredActivityAgent(), 'activity_agent', 'search_activities'],
  ];
  for (const [agent, name, toolName] of configs) {
    assert.ok(agent instanceof LlmAgent);
    assert.equal(agent.name, name);
    assert.equal(agent.model, 'gemini-3.5-flash-lite');
    assert.deepEqual(agent.tools.map((tool) => tool.name), [toolName]);
    assert.ok(agent.outputSchema);
    assert.match(agent.instruction, /Use actual returned records as the only source/);
    assert.match(agent.instruction, /structured response contract overrides/i);
    assert.equal(agent.outputKey, undefined);
    assert.equal(agent.includeContents, 'none');
  }
});

test('flight Runner execution uses its FunctionTool, structured ID response, and complete authoritative records', async () => {
  const input = { from: 'Kochi', to: 'Goa', maxStops: 0 };
  const expected = mockFlights.filter((f) => f.from === 'Kochi' && f.to === 'Goa' && f.stops === 0);
  const { result, model } = await scriptedRun(runFlightResearch, input, toolNames.flight, input, expected.map((f) => f.id));
  assert.equal(result.status, 'success');
  assert.deepEqual(result.results, expected);
  assert.equal(result.count, expected.length);
  assert.deepEqual(Object.keys(model.requests[0].tools).sort(), ['search_flights', 'set_model_response']);
  assert.match(JSON.stringify(model.requests[0]), /Kochi.*Goa/);
  assert.doesNotMatch(JSON.stringify(model.requests[0]), /exclusiveMinimum/);
  assert.equal(model.requests[0].tools.set_model_response.parameters.properties.recordIds.type, 'ARRAY');
  assert.equal(model.requests[0].tools.search_flights.parameters.properties.from.type, 'STRING');
  assert.equal(model.requests[0].config.responseSchema, undefined, 'This scripted non-Vertex model uses ADK set_model_response fallback.');
});

test('hotel and activity structured executions preserve actual tool records and zero filters', async () => {
  const hotelInput = { city: 'Goa', maxPricePerNight: 0, minRating: 0 };
  const hotelRows = mockHotels.filter((h) => h.city === 'Goa' && h.pricePerNight <= 0 && h.rating >= 0);
  const hotel = await scriptedRun(runHotelResearch, hotelInput, toolNames.hotel, hotelInput, hotelRows.map((h) => h.id));
  assert.equal(hotel.result.status, 'no_results');
  assert.deepEqual(Object.keys(hotel.model.requests[0].tools).sort(), ['search_hotels', 'set_model_response']);
  assert.doesNotMatch(JSON.stringify(hotel.model.requests[0]), /exclusiveMinimum/);
  assert.equal(hotel.model.requests[0].tools.set_model_response.parameters.properties.recordIds.type, 'ARRAY');

  const activityInput = { city: 'Goa', maxPricePerPerson: 0 };
  const activityRows = mockActivities.filter((a) => a.city === 'Goa' && a.pricePerPerson <= 0);
  const activity = await scriptedRun(runActivityResearch, activityInput, toolNames.activity, activityInput, activityRows.map((a) => a.id));
  assert.equal(activity.result.status, 'success');
  assert.ok(activity.result.results.every((row) => row.pricePerPerson === 0));
  assert.deepEqual(activity.result.results, activityRows);
  assert.doesNotMatch(JSON.stringify(activity.model.requests[0]), /exclusiveMinimum/);
  assert.equal(activity.model.requests[0].tools.set_model_response.parameters.properties.recordIds.type, 'ARRAY');
});

test('hotel and activity execution forwards their supplied filter arguments to their own tools', async () => {
  const h = { city: 'Goa', maxPricePerNight: 6000, minRating: 4, amenities: ['Wi-Fi'] };
  const hotelRows = mockHotels.filter((x) => x.city === 'Goa' && x.pricePerNight <= 6000 && x.rating >= 4 && x.amenities.includes('Wi-Fi'));
  const hotel = await scriptedRun(runHotelResearch, h, toolNames.hotel, h, hotelRows.map((x) => x.id));
  assert.equal(hotel.result.status, 'success');
  assert.deepEqual(hotel.result.results, hotelRows);

  const a = { city: 'Goa', category: 'Beach', maxDurationHours: 2 };
  const activityRows = mockActivities.filter((x) => x.city === 'Goa' && x.category.toLowerCase() === 'beach' && x.durationHours <= 2);
  const activity = await scriptedRun(runActivityResearch, a, toolNames.activity, a, activityRows.map((x) => x.id));
  assert.deepEqual(activity.result.results, activityRows);
});

test('an invalid input is classified without invoking a model or tool', async () => {
  const model = new ScriptedLlm([]);
  const result = await runFlightResearch({ from: '', to: 'Goa' }, { model });
  assert.deepEqual(result, { status: 'error', code: 'INVALID_RESEARCH_INPUT', message: 'Flight research could not be completed.' });
  assert.equal(model.requests.length, 0);
});

test('a structurally valid tool call with the wrong route cannot produce success', async () => {
  const input = { from: 'Kochi', to: 'Goa' };
  const wrong = { from: 'Delhi', to: 'Goa' };
  const rows = mockFlights.filter((f) => f.from === 'Delhi' && f.to === 'Goa');
  const run = await scriptedRun(runFlightResearch, input, toolNames.flight, wrong, rows.map((f) => f.id));
  assert.equal(run.result.status, 'error');
  assert.equal(run.result.code, 'SOURCE_DATA_MISMATCH');
});

test('a correct route with an altered optional filter is rejected as source mismatch', async () => {
  const input = { from: 'Kochi', to: 'Goa', maxStops: 0 };
  const altered = { from: 'Kochi', to: 'Goa', maxStops: 1 };
  const rows = mockFlights.filter((f) => f.from === 'Kochi' && f.to === 'Goa' && f.stops <= 1);
  const run = await scriptedRun(runFlightResearch, input, toolNames.flight, altered, rows.map((f) => f.id));
  assert.equal(run.result.code, 'SOURCE_DATA_MISMATCH');
});

test('fabricated IDs and incomplete ID sets cannot alter authoritative record output', async () => {
  const input = { from: 'Kochi', to: 'Goa', maxStops: 0 };
  const rows = mockFlights.filter((f) => f.from === input.from && f.to === input.to && f.stops === 0);
  const fabricated = await scriptedRun(runFlightResearch, input, toolNames.flight, input, ['fabricated-id']);
  assert.equal(fabricated.result.code, 'SOURCE_DATA_MISMATCH');
  const omitted = await scriptedRun(runFlightResearch, input, toolNames.flight, input, [rows[0].id]);
  assert.equal(omitted.result.code, 'SOURCE_DATA_MISMATCH');
  const duplicated = await scriptedRun(runFlightResearch, input, toolNames.flight, input, [rows[0].id, rows[0].id]);
  assert.equal(duplicated.result.code, 'SOURCE_DATA_MISMATCH');
  const modified = new ScriptedLlm([
    call(toolNames.flight, input),
    call('set_model_response', { recordIds: rows.map((f) => f.id), price: 1 }),
  ]);
  const modifiedOutput = await runFlightResearch(input, { model: modified });
  assert.equal(modifiedOutput.code, 'INVALID_STRUCTURED_OUTPUT');
});

test('empty successful search is distinct from missing tool results', async () => {
  const hotelInput = { city: 'London' };
  const noRows = await scriptedRun(runHotelResearch, hotelInput, toolNames.hotel, hotelInput, []);
  assert.deepEqual(noRows.result, { status: 'no_results', source: 'mock_dataset', count: 0, results: [] });

  const model = new ScriptedLlm([call('set_model_response', { recordIds: [] })]);
  const missing = await runHotelResearch(hotelInput, { model });
  assert.equal(missing.status, 'error');
  assert.equal(missing.code, 'MISSING_AUTHORITATIVE_TOOL_RESULTS');
});

test('tool validation failure and model failure are errors, never no_results', async () => {
  const input = { from: 'Kochi', to: 'Goa' };
  const invalidToolArgs = { from: '', to: 'Goa' };
  const toolFailure = await scriptedRun(runFlightResearch, input, toolNames.flight, invalidToolArgs, []);
  assert.equal(toolFailure.result.status, 'error');
  assert.equal(toolFailure.result.code, 'TOOL_EXECUTION_FAILED');

  const model = new ScriptedLlm([new Error('private model details')]);
  const modelFailure = await runFlightResearch(input, { model });
  assert.equal(modelFailure.status, 'error');
  assert.equal(modelFailure.code, 'MODEL_EXECUTION_FAILED');
  assert.doesNotMatch(modelFailure.message, /private/);
});

test('malformed structured response and repeated tool calls are rejected', async () => {
  const input = { from: 'Kochi', to: 'Goa' };
  const rows = mockFlights.filter((f) => f.from === input.from && f.to === input.to);
  const malformedModel = new ScriptedLlm([call(toolNames.flight, input), { text: 'not json' }]);
  const malformed = await runFlightResearch(input, { model: malformedModel });
  assert.equal(malformed.code, 'INVALID_STRUCTURED_OUTPUT');

  const twice = new ScriptedLlm([
    call(toolNames.flight, input),
    call(toolNames.flight, input),
    call('set_model_response', { recordIds: rows.map((f) => f.id) }),
  ]);
  const duplicateExecution = await runFlightResearch(input, { model: twice });
  assert.equal(duplicateExecution.code, 'SOURCE_DATA_MISMATCH');
});

test('independent executions use separate model sessions and do not reuse previous tool results', async () => {
  const inputA = { from: 'Kochi', to: 'Goa', maxStops: 0 };
  const rowsA = mockFlights.filter((f) => f.from === 'Kochi' && f.to === 'Goa' && f.stops === 0);
  const first = await scriptedRun(runFlightResearch, inputA, toolNames.flight, inputA, rowsA.map((f) => f.id));
  const inputB = { from: 'Kochi', to: 'Delhi', maxStops: 0 };
  const rowsB = mockFlights.filter((f) => f.from === 'Kochi' && f.to === 'Delhi' && f.stops === 0);
  const second = await scriptedRun(runFlightResearch, inputB, toolNames.flight, inputB, rowsB.map((f) => f.id));
  assert.ok(first.result.results.every((f) => f.to === 'Goa'));
  assert.ok(second.result.results.every((f) => f.to === 'Delhi'));
  assert.equal(first.model.requests[0].contents.at(-1).parts[0].text, JSON.stringify(inputA));
  assert.equal(second.model.requests[0].contents.at(-1).parts[0].text, JSON.stringify(inputB));
});
