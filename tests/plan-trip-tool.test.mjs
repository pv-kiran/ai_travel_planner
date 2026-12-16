import assert from 'node:assert/strict';
import test from 'node:test';
import { AgentTool, BaseLlm, Context, FunctionTool, InMemorySessionService, InvocationContext, LlmAgent, PluginManager, Runner } from '@google/adk';
import { rootAgent } from '../dist/agent.js';
import { createTravelIntakeAgent } from '../dist/src/agents/travel-intake.agent.js';
import { TRAVEL_REQUIREMENTS_STATE_KEY } from '../dist/src/constants/travel-requirements.js';
import { itineraryPlanningResultSchema } from '../dist/src/schemas/itinerary-planning.schema.js';
import { travelPlanResultSchema } from '../dist/src/schemas/travel-plan.schema.js';
import { calculateTravelBudget } from '../dist/src/services/budget-calculator.js';
import { toActivityResearchResult, toFlightResearchResult, toHotelResearchResult } from '../dist/src/services/research-result.js';
import { createPlanTripTool, planTripTool } from '../dist/src/tools/plan-trip.tool.js';
import { createTravelResearchWorkflow } from '../dist/src/workflows/travel-research.workflow.js';
import { mockActivities } from '../dist/src/data/activities.js';
import { mockFlights } from '../dist/src/data/flights.js';
import { mockHotels } from '../dist/src/data/hotels.js';

const complete = { departure: 'Kochi', destination: 'Goa', totalBudget: 25000, travellers: 2, durationDays: 3 };
const selectedFlight = mockFlights.find((row) => row.id === 'FL-KOC-GOA-001');
const selectedHotel = mockHotels.find((row) => row.id === 'HT-GOA-001');
const selectedActivity = mockActivities.find((row) => row.id === 'AC-GOA-001');
const functionCall = (name, args) => ({ functionCall: { name, args } });
const text = (value) => ({ text: value });

class ScriptedLlm extends BaseLlm {
  constructor(responses) { super({ model: 'scripted-root' }); this.responses = [...responses]; this.requests = []; }
  async *generateContentAsync(request) {
    this.requests.push({ contents: structuredClone(request.contents), tools: Object.keys(request.toolsDict), config: structuredClone(request.config ?? {}) });
    const response = this.responses.shift();
    if (response instanceof Error) throw response;
    assert.ok(response, 'A scripted response is available for every root model request.');
    yield { content: { role: 'model', parts: [response] }, turnComplete: true };
  }
  async connect() { throw new Error('Scripted root model does not connect to external services.'); }
}

function successfulResearchExecutors() {
  return {
    flight: async (input) => {
      const rows = mockFlights.filter((row) => row.from === input.from && row.to === input.to && (input.maxStops === undefined || row.stops <= input.maxStops));
      return toFlightResearchResult({ source: 'mock_dataset', count: rows.length, flights: rows });
    },
    hotel: async (input) => {
      const rows = mockHotels.filter((row) => row.city === input.city && (input.maxPricePerNight === undefined || row.pricePerNight <= input.maxPricePerNight));
      return toHotelResearchResult({ source: 'mock_dataset', count: rows.length, hotels: rows });
    },
    activity: async (input) => {
      const rows = mockActivities.filter((row) => row.city === input.city && (input.maxPricePerPerson === undefined || row.pricePerPerson <= input.maxPricePerPerson));
      return toActivityResearchResult({ source: 'mock_dataset', count: rows.length, activities: rows });
    },
  };
}

function fixedItineraryPlanner(status = 'success') {
  return async () => itineraryPlanningResultSchema.parse({
    status,
    selection: { flightId: selectedFlight.id, hotelId: selectedHotel.id, activityIds: [selectedActivity.id] },
    budget: { currency: 'INR', quantities: { travellers: 2, rooms: 1, nights: 2 }, totalBudget: status === 'over_budget' ? 1000 : 25000,
      breakdown: { flights: 8400, accommodation: 3600, activities: 0 }, totalCost: 12000,
      remainingBudget: status === 'over_budget' ? -11000 : 13000, isWithinBudget: status !== 'over_budget' },
  });
}

async function invoke(t, { responses, state = {}, planningOptions = {} }) {
  const model = new ScriptedLlm(responses);
  const appName = 'plan-trip-tool-test';
  const sessionService = new InMemorySessionService();
  const agent = createTravelIntakeAgent({ root: model }, planningOptions);
  const runner = new Runner({ appName, agent, sessionService });
  t.after(() => runner.close());
  const session = await sessionService.createSession({ appName, userId: 'user-plan', state });
  const events = [];
  for await (const event of runner.runAsync({ userId: session.userId, sessionId: session.id,
    newMessage: { role: 'user', parts: [{ text: 'Plan my current trip.' }] } })) events.push(event);
  const stored = await sessionService.getSession({ appName, userId: session.userId, sessionId: session.id });
  return { agent, events, model, stored };
}

async function directToolContext(state) {
  const appName = 'plan-trip-direct-context';
  const userId = 'direct-user';
  const sessionService = new InMemorySessionService();
  const session = await sessionService.createSession({ appName, userId, state });
  const invocationContext = new InvocationContext({ sessionService, session, invocationId: crypto.randomUUID(), pluginManager: new PluginManager() });
  return { context: new Context({ invocationContext }), session };
}

function planResponse(events) {
  const part = events.flatMap((event) => event.content?.parts ?? []).find((item) => item.functionResponse?.name === 'plan_trip');
  return part?.functionResponse?.response?.result ?? part?.functionResponse?.response;
}

test('root registers six intended tools while retaining its production identity and model', () => {
  assert.ok(rootAgent instanceof LlmAgent);
  assert.equal(rootAgent.name, 'travel_assistant');
  assert.equal(rootAgent.model, 'gemini-3.5-flash-lite');
  assert.deepEqual(rootAgent.tools.map(({ name }) => name), [
    'update_travel_requirements', 'get_travel_requirements', 'plan_trip', 'flight_agent', 'hotel_agent', 'activity_agent',
  ]);
  assert.ok(rootAgent.tools[2] instanceof FunctionTool);
  assert.ok(rootAgent.tools.slice(3).every((tool) => tool instanceof AgentTool));
  assert.deepEqual(rootAgent.tools.slice(3).map((tool) => tool._getDeclaration().name), ['flight_agent', 'hotel_agent', 'activity_agent']);
  assert.equal(planTripTool._getDeclaration().name, 'plan_trip');
  assert.deepEqual(planTripTool._getDeclaration().parameters, { type: 'OBJECT', properties: {} });
});

test('general question is answered without planning or research tool calls', async (t) => {
  const result = await invoke(t, {
    responses: [text('A direct flight has no intermediate stops; a connecting flight changes planes at an intermediate airport.')],
    planningOptions: { workflowFactory: () => { throw new Error('General questions should not start planning.'); } },
  });
  assert.equal(result.events.some((event) => event.content?.parts?.some((part) => part.functionCall)), false);
  assert.equal(result.model.requests.length, 1);
});

test('plan_trip requires strict empty arguments and returns a safe error without injected Context', async () => {
  assert.ok(planTripTool instanceof FunctionTool);
  await assert.rejects(planTripTool.runAsync({ args: { destination: 'Goa' } }), /Error in tool 'plan_trip'/);
  const response = await planTripTool.runAsync({ args: {}, toolContext: undefined });
  assert.equal(response.status, 'error');
  if (response.status === 'error') assert.equal(response.code, 'INVALID_TOOL_CONTEXT');
});

test('missing session requirements return all missing fields without starting research', async (t) => {
  let workflowCalls = 0;
  const result = await invoke(t, {
    responses: [functionCall('plan_trip', {}), text('Please provide the required trip details.')],
    planningOptions: { workflowFactory: () => { workflowCalls++; throw new Error('Must not start.'); } },
  });
  assert.deepEqual(planResponse(result.events), {
    status: 'incomplete_requirements', requirements: {},
    missingFields: ['departure', 'destination', 'totalBudget', 'travellers', 'durationDays'],
  });
  assert.equal(workflowCalls, 0);
  assert.deepEqual(result.stored.state, {});
});

test('malformed stored requirements return an error without starting research or changing state', async (t) => {
  const malformed = { destination: '', travelers: 2 };
  const { context, session } = await directToolContext({ [TRAVEL_REQUIREMENTS_STATE_KEY]: malformed });
  let calls = 0;
  const tool = createPlanTripTool({ workflowFactory: () => { calls++; throw new Error('Must not start.'); } });
  const result = await tool.runAsync({ args: {}, toolContext: context });
  assert.equal(result.code, 'INVALID_SESSION_STATE');
  assert.equal(calls, 0);
  assert.deepEqual(session.state[TRAVEL_REQUIREMENTS_STATE_KEY], malformed);
  assert.deepEqual(context.eventActions.stateDelta, {});
});

test('production root can return the plan tool malformed-state outcome without exposing stored values', async (t) => {
  const malformed = { destination: '', secretLikeField: 'not for the model' };
  const result = await invoke(t, {
    state: { [TRAVEL_REQUIREMENTS_STATE_KEY]: malformed },
    responses: [functionCall('plan_trip', {}), text('The saved requirements are invalid and need correction.')],
    planningOptions: { workflowFactory: () => { throw new Error('Research must not start.'); } },
  });
  const plan = planResponse(result.events);
  assert.equal(plan.code, 'INVALID_SESSION_STATE');
  assert.equal(JSON.stringify(result.model.requests[0]).includes('not for the model'), false);
  assert.deepEqual(result.stored.state[TRAVEL_REQUIREMENTS_STATE_KEY], malformed);
});

test('incomplete state returns stable missing fields and avoids itinerary execution', async (t) => {
  let plannerCalls = 0;
  const partial = { destination: 'Goa', travellers: 2 };
  const result = await invoke(t, {
    state: { [TRAVEL_REQUIREMENTS_STATE_KEY]: partial },
    responses: [functionCall('plan_trip', {}), text('Please provide the departure, budget and duration.')],
    planningOptions: { itineraryPlanner: async () => { plannerCalls++; throw new Error('Must not run.'); } },
  });
  assert.deepEqual(planResponse(result.events).missingFields, ['departure', 'totalBudget', 'durationDays']);
  assert.equal(plannerCalls, 0);
  assert.deepEqual(result.stored.state[TRAVEL_REQUIREMENTS_STATE_KEY], partial);
});

test('complete session planning returns structured enriched records and does not mutate saved state', async (t) => {
  const initial = structuredClone(complete);
  const result = await invoke(t, {
    state: { [TRAVEL_REQUIREMENTS_STATE_KEY]: initial },
    responses: [functionCall('plan_trip', {}), text('Here is the plan based on the supplied fictional records.')],
    planningOptions: { workflowOptions: { executors: successfulResearchExecutors() }, itineraryPlanner: fixedItineraryPlanner() },
  });
  const plan = travelPlanResultSchema.parse(planResponse(result.events));
  assert.equal(plan.status, 'success');
  assert.equal(plan.flight.id, selectedFlight.id);
  assert.equal(plan.hotel.id, selectedHotel.id);
  assert.deepEqual(plan.activities.map((row) => row.id), [selectedActivity.id]);
  assert.equal(plan.budget.totalCost, 12000);
  assert.deepEqual(result.stored.state[TRAVEL_REQUIREMENTS_STATE_KEY], initial);
  assert.ok(result.events.some((event) => event.content?.parts?.some((part) => part.text?.includes('fictional records'))));
  assert.ok(result.events.every((event) => !event.actions?.stateDelta?.[TRAVEL_REQUIREMENTS_STATE_KEY]));
});

test('running plan uses its original requirements snapshot and a later tool call reads updated state', async () => {
  const delhi = { ...complete, destination: 'Delhi' };
  const { context } = await directToolContext({ [TRAVEL_REQUIREMENTS_STATE_KEY]: complete });
  let flightCalls = 0;
  let startedResolve;
  let releaseResolve;
  const started = new Promise((resolve) => { startedResolve = resolve; });
  const gate = new Promise((resolve) => { releaseResolve = resolve; });
  const seen = [];
  const tool = createPlanTripTool({
    workflowOptions: { executors: {
      flight: async (input) => { if (flightCalls++ === 0) { startedResolve(); await gate; }
        const rows = mockFlights.filter((row) => row.from === input.from && row.to === input.to && (input.maxStops === undefined || row.stops <= input.maxStops));
        return toFlightResearchResult({ source: 'mock_dataset', count: rows.length, flights: rows }); },
      hotel: async (input) => { const rows = mockHotels.filter((row) => row.city === input.city);
        return toHotelResearchResult({ source: 'mock_dataset', count: rows.length, hotels: rows }); },
      activity: async (input) => { const rows = mockActivities.filter((row) => row.city === input.city);
        return toActivityResearchResult({ source: 'mock_dataset', count: rows.length, activities: rows }); },
    } },
    itineraryPlanner: async (research) => {
      seen.push(research.requirements.destination);
      const selection = { flightId: research.flights.results[0].id, hotelId: research.hotels.results[0].id, activityIds: [] };
      const budget = calculateTravelBudget(research, selection);
      return itineraryPlanningResultSchema.parse({ status: budget.isWithinBudget ? 'success' : 'over_budget', selection, budget });
    },
  });
  const firstPromise = tool.runAsync({ args: {}, toolContext: context });
  await started;
  context.state.set(TRAVEL_REQUIREMENTS_STATE_KEY, delhi);
  releaseResolve();
  const firstResult = await firstPromise;
  const secondResult = await tool.runAsync({ args: {}, toolContext: context });
  assert.equal(firstResult.requirements.destination, 'Goa');
  assert.equal(secondResult.requirements.destination, 'Delhi');
  assert.deepEqual(seen, ['Goa', 'Delhi']);
});

test('multi-turn planning continuation updates requirements before the planning tool runs', async (t) => {
  const result = await invoke(t, {
    state: { [TRAVEL_REQUIREMENTS_STATE_KEY]: { destination: 'Goa' } },
    responses: [
      functionCall('update_travel_requirements', { departure: 'Kochi', totalBudget: 25000, travellers: 2, durationDays: 3 }),
      functionCall('plan_trip', {}),
      text('The trip has been planned from the saved requirements.'),
    ],
    planningOptions: { workflowOptions: { executors: successfulResearchExecutors() }, itineraryPlanner: fixedItineraryPlanner() },
  });
  const calls = result.events.flatMap((event) => event.content?.parts ?? []).filter((part) => part.functionCall);
  assert.deepEqual(calls.map((part) => part.functionCall.name), ['update_travel_requirements', 'plan_trip']);
  assert.equal(planResponse(result.events).status, 'success');
  assert.deepEqual(result.stored.state[TRAVEL_REQUIREMENTS_STATE_KEY], { ...complete });
});

test('standalone requirement update does not automatically start complete planning', async (t) => {
  let workflowCalls = 0;
  const result = await invoke(t, {
    responses: [functionCall('update_travel_requirements', { destination: 'Goa' }), text('Goa was saved.')],
    planningOptions: { workflowFactory: () => { workflowCalls++; throw new Error('Must not run.'); } },
  });
  assert.equal(workflowCalls, 0);
  assert.equal(result.events.some((event) => event.content?.parts?.some((part) => part.functionCall?.name === 'plan_trip')), false);
  assert.deepEqual(result.stored.state[TRAVEL_REQUIREMENTS_STATE_KEY], { destination: 'Goa' });
});

test('root receives over-budget outcomes unchanged and does not automatically replan', async (t) => {
  let plannerCalls = 0;
  const result = await invoke(t, {
    state: { [TRAVEL_REQUIREMENTS_STATE_KEY]: { ...complete, totalBudget: 1000 } },
    responses: [functionCall('plan_trip', {}), text('The selected plan exceeds the stated budget.')],
    planningOptions: { workflowOptions: { executors: successfulResearchExecutors() },
      itineraryPlanner: async (...args) => { plannerCalls++; return fixedItineraryPlanner('over_budget')(...args); } },
  });
  assert.equal(planResponse(result.events).status, 'over_budget');
  assert.equal(plannerCalls, 1);
  assert.equal(result.model.requests.length, 2);
});

test('root receives insufficient research distinctly and does not invent replacement records', async (t) => {
  const result = await invoke(t, {
    state: { [TRAVEL_REQUIREMENTS_STATE_KEY]: complete },
    responses: [functionCall('plan_trip', {}), text('The flight search returned no matching records.')],
    planningOptions: { workflowOptions: { executors: {
      flight: async () => toFlightResearchResult({ source: 'mock_dataset', count: 0, flights: [] }),
      hotel: async () => toHotelResearchResult({ source: 'mock_dataset', count: 0, hotels: [] }),
      activity: async () => toActivityResearchResult({ source: 'mock_dataset', count: 0, activities: [] }),
    } } },
  });
  const plan = travelPlanResultSchema.parse(planResponse(result.events));
  assert.equal(plan.status, 'insufficient_research');
  if (plan.status === 'insufficient_research') assert.deepEqual(plan.unavailableRequiredDomains, [
    { domain: 'flights', status: 'no_results' },
    { domain: 'hotels', status: 'no_results' },
  ]);
  assert.equal(result.model.requests.length, 2);
});
