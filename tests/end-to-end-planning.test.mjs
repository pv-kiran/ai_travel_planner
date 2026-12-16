import assert from 'node:assert/strict';
import test from 'node:test';
import { BaseLlm, InMemorySessionService, Runner } from '@google/adk';
import { createTravelIntakeAgent } from '../dist/src/agents/travel-intake.agent.js';
import { TRAVEL_REQUIREMENTS_STATE_KEY } from '../dist/src/constants/travel-requirements.js';
import { travelPlanResultSchema } from '../dist/src/schemas/travel-plan.schema.js';

const requirements = {
  departure: 'Kochi', destination: 'Goa', totalBudget: 25000, travellers: 2, durationDays: 3,
  preferences: { maxFlightStops: 0, maxHotelPricePerNight: 3000, maxActivityPricePerPerson: 0 },
};
const call = (name, args) => ({ functionCall: { name, args } });
const text = (value) => ({ text: value });

function requestTexts(request) {
  return request.contents.flatMap((content) => content.parts ?? []).map((part) => part.text).filter((value) => typeof value === 'string');
}

function parsedRequestObject(request) {
  for (const value of requestTexts(request).reverse()) {
    try {
      const parsed = JSON.parse(value);
      if (parsed && typeof parsed === 'object') return parsed;
    } catch { /* Other prompt sections are not JSON payloads. */ }
  }
  throw new Error('No structured input found in scripted model request.');
}

function findSearchPayload(value, resultKey) {
  if (value && typeof value === 'object') {
    if (value.source === 'mock_dataset' && typeof value.count === 'number' && Array.isArray(value[resultKey])) return value;
    for (const nested of Object.values(value)) {
      const found = findSearchPayload(nested, resultKey);
      if (found) return found;
    }
  }
  return undefined;
}

class StructuredResearchModel extends BaseLlm {
  constructor() { super({ model: 'scripted-research-workflow' }); this.requests = []; this.searchCalls = []; }
  async *generateContentAsync(request) {
    const toolNames = Object.keys(request.toolsDict);
    this.requests.push({ contents: structuredClone(request.contents), toolNames });
    const toolName = toolNames.find((name) => ['search_flights', 'search_hotels', 'search_activities'].includes(name));
    assert.ok(toolName, 'A specialist exposes its existing search FunctionTool.');
    const resultKey = { search_flights: 'flights', search_hotels: 'hotels', search_activities: 'activities' }[toolName];
    const response = request.contents.flatMap((content) => content.parts ?? [])
      .find((part) => part.functionResponse?.name === toolName);
    if (!response) {
      const args = parsedRequestObject(request);
      this.searchCalls.push({ toolName, args });
      yield { content: { role: 'model', parts: [call(toolName, args)] }, turnComplete: true };
      return;
    }
    const payload = findSearchPayload(response.functionResponse.response, resultKey);
    assert.ok(payload, `The actual ${toolName} FunctionTool response is present in the Runner request.`);
    yield { content: { role: 'model', parts: [call('set_model_response', { recordIds: payload[resultKey].map(({ id }) => id) })] }, turnComplete: true };
  }
  async connect() { throw new Error('No external model connection in deterministic tests.'); }
}

class ItineraryModel extends BaseLlm {
  constructor() { super({ model: 'scripted-itinerary' }); this.requests = []; }
  async *generateContentAsync(request) {
    this.requests.push({ contents: structuredClone(request.contents), config: structuredClone(request.config ?? {}) });
    const context = parsedRequestObject(request);
    const selection = {
      flightId: context.research.flights.records[0]?.id,
      hotelId: context.requirements.durationDays === 1 ? null : context.research.hotels.records[0]?.id,
      activityIds: context.research.activities.records.slice(0, 1).map(({ id }) => id),
    };
    yield { content: { role: 'model', parts: [text(JSON.stringify(selection))] }, turnComplete: true };
  }
  async connect() { throw new Error('No external model connection in deterministic tests.'); }
}

class RootModel extends BaseLlm {
  constructor() { super({ model: 'scripted-travel-intake' }); this.requests = []; this.responses = [call('plan_trip', {}), text('The plan is based on the returned fictional records and calculated expenses.')]; }
  async *generateContentAsync(request) {
    this.requests.push({ contents: structuredClone(request.contents), tools: Object.keys(request.toolsDict) });
    const response = this.responses.shift();
    assert.ok(response, 'No retry or additional planning turn was expected.');
    yield { content: { role: 'model', parts: [response] }, turnComplete: true };
  }
  async connect() { throw new Error('No external model connection in deterministic tests.'); }
}

test('actual root Runner completes plan_trip through graph, research FunctionTools, itinerary model, calculator, and enrichment', async (t) => {
  const rootModel = new RootModel();
  const researchModel = new StructuredResearchModel();
  const itineraryModel = new ItineraryModel();
  const appName = 'end-to-end-planning-test';
  const sessionService = new InMemorySessionService();
  const agent = createTravelIntakeAgent({ root: rootModel }, { workflowOptions: { model: researchModel }, itineraryModel });
  const runner = new Runner({ appName, agent, sessionService });
  t.after(() => runner.close());
  const savedRequirements = structuredClone(requirements);
  const session = await sessionService.createSession({ appName, userId: 'e2e-user', state: { [TRAVEL_REQUIREMENTS_STATE_KEY]: savedRequirements } });
  const events = [];
  for await (const event of runner.runAsync({ userId: session.userId, sessionId: session.id,
    newMessage: { role: 'user', parts: [{ text: 'Plan my current trip.' }] } })) events.push(event);

  const response = events.flatMap((event) => event.content?.parts ?? [])
    .find((part) => part.functionResponse?.name === 'plan_trip')?.functionResponse?.response;
  const plan = travelPlanResultSchema.parse(response);
  assert.equal(plan.status, 'success');
  assert.deepEqual(plan.requirements, savedRequirements);
  assert.deepEqual(researchModel.searchCalls.map(({ toolName }) => toolName).sort(), ['search_activities', 'search_flights', 'search_hotels']);
  assert.deepEqual(researchModel.searchCalls.find(({ toolName }) => toolName === 'search_flights').args, { from: 'Kochi', to: 'Goa', maxStops: 0 });
  assert.deepEqual(researchModel.searchCalls.find(({ toolName }) => toolName === 'search_hotels').args, { city: 'Goa', maxPricePerNight: 3000 });
  assert.deepEqual(researchModel.searchCalls.find(({ toolName }) => toolName === 'search_activities').args, { city: 'Goa', maxPricePerPerson: 0 });
  assert.deepEqual(plan.selection, { flightId: 'FL-KOC-GOA-001', hotelId: 'HT-GOA-001', activityIds: ['AC-GOA-001'] });
  assert.equal(plan.flight.price, 4200);
  assert.equal(plan.hotel.pricePerNight, 1800);
  assert.equal(plan.activities[0].pricePerPerson, 0);
  assert.deepEqual(plan.budget.breakdown, { flights: 8400, accommodation: 3600, activities: 0 });
  assert.equal(plan.budget.totalCost, 12000);
  assert.equal(plan.budget.remainingBudget, 13000);
  assert.equal(itineraryModel.requests.length, 1);
  assert.ok(rootModel.requests[1].contents.flatMap((content) => content.parts ?? [])
    .some((part) => part.functionResponse?.name === 'plan_trip' && part.functionResponse.response?.status === 'success'),
  'Root follow-up receives the structured planning result in the tool response.');
  const updated = await sessionService.getSession({ appName, userId: session.userId, sessionId: session.id });
  assert.deepEqual(updated.state[TRAVEL_REQUIREMENTS_STATE_KEY], savedRequirements);
  assert.ok(events.some((event) => event.content?.parts?.some((part) => part.text?.includes('fictional records'))));
  assert.equal(rootModel.requests.length, 2, 'One tool execution and one final response; no planning retry.');
});
