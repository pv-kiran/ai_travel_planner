import assert from 'node:assert/strict';
import test from 'node:test';
import { InMemorySessionService, Runner } from '@google/adk';
import { mockActivities } from '../dist/src/data/activities.js';
import { mockFlights } from '../dist/src/data/flights.js';
import { mockHotels } from '../dist/src/data/hotels.js';
import { itineraryPlanningResultSchema } from '../dist/src/schemas/itinerary-planning.schema.js';
import { enrichTravelPlan, travelPlanResultSchema } from '../dist/src/schemas/travel-plan.schema.js';
import { aggregateTravelResearch } from '../dist/src/services/research-aggregation.js';
import { planCompleteTravel } from '../dist/src/services/travel-planning.js';
import { planItinerary } from '../dist/src/services/itinerary-planning.js';
import { calculateTravelBudget } from '../dist/src/services/budget-calculator.js';
import { searchFlights } from '../dist/src/services/flight-search.js';
import { searchHotels } from '../dist/src/services/hotel-search.js';
import { searchActivities } from '../dist/src/services/activity-search.js';
import { toActivityResearchResult, toFlightResearchResult, toHotelResearchResult } from '../dist/src/services/research-result.js';
import { createTravelResearchWorkflow } from '../dist/src/workflows/travel-research.workflow.js';

const requirements = { departure: 'Kochi', destination: 'Goa', totalBudget: 25000, travellers: 2, durationDays: 3,
  preferences: { maxFlightStops: 0, maxHotelPricePerNight: 3000, maxActivityPricePerPerson: 0 } };
const flights = mockFlights.filter((x) => x.from === 'Kochi' && x.to === 'Goa' && x.stops === 0);
const hotels = [mockHotels.find((x) => x.id === 'HT-GOA-001')];
const activities = [mockActivities.find((x) => x.id === 'AC-GOA-001')];

const flightSuccess = (rows = flights) => toFlightResearchResult({ source: 'mock_dataset', count: rows.length, flights: rows });
const hotelSuccess = (rows = hotels) => toHotelResearchResult({ source: 'mock_dataset', count: rows.length, hotels: rows });
const activitySuccess = (rows = activities) => toActivityResearchResult({ source: 'mock_dataset', count: rows.length, activities: rows });
const flightNone = () => toFlightResearchResult({ source: 'mock_dataset', count: 0, flights: [] });
const hotelNone = () => toHotelResearchResult({ source: 'mock_dataset', count: 0, hotels: [] });
const activityNone = () => toActivityResearchResult({ source: 'mock_dataset', count: 0, activities: [] });

function itineraryResult(research, options = {}) {
  return itineraryPlanningResultSchema.parse({
    status: options.status ?? 'success',
    selection: options.selection ?? { flightId: flights[0].id, hotelId: hotels[0].id, activityIds: [activities[0].id] },
    budget: options.budget ?? { currency: 'INR', quantities: { travellers: 2, rooms: 1, nights: 2 }, totalBudget: 25000,
      breakdown: { flights: 8400, accommodation: 3600, activities: 0 }, totalCost: 12000, remainingBudget: 13000, isWithinBudget: true },
  });
}

function executorSet(overrides = {}) {
  return {
    flight: async () => flightSuccess(),
    hotel: async () => hotelSuccess(),
    activity: async () => activitySuccess(),
    ...overrides,
  };
}

function createResearch(req = requirements, branches = {}) {
  const prepared = { requirements: req, flightInput: { from: req.departure, to: req.destination }, hotelInput: { city: req.destination }, activityInput: { city: req.destination } };
  return aggregateTravelResearch({ prepare_research_inputs: prepared,
    research_flights: branches.flights ?? flightSuccess(), research_hotels: branches.hotels ?? hotelSuccess(),
    research_activities: branches.activities ?? activitySuccess() });
}

async function runWorkflow(t, workflow, input) {
  const appName = `travel-planning-test-${crypto.randomUUID()}`;
  const sessionService = new InMemorySessionService();
  const runner = new Runner({ appName, agent: workflow, sessionService });
  t.after(() => runner.close());
  const session = await sessionService.createSession({ appName, userId: 'planning-test-user' });
  const events = [];
  for await (const event of runner.runAsync({ userId: session.userId, sessionId: session.id,
    newMessage: { role: 'user', parts: [{ text: JSON.stringify(input) }] } })) events.push(event);
  return events;
}

test('complete planning runs the existing ADK research workflow once and enriches selected IDs', async (t) => {
  let workflowCreations = 0;
  let itineraryCalls = 0;
  let observedRequirements;
  const result = await planCompleteTravel(requirements, {
    workflowFactory: (options) => { workflowCreations++; return createTravelResearchWorkflow(options); },
    workflowOptions: { executors: executorSet() },
    itineraryPlanner: async (research) => { itineraryCalls++; observedRequirements = research.requirements; return itineraryResult(research); },
  });
  assert.equal(result.status, 'success');
  assert.equal(workflowCreations, 1);
  assert.equal(itineraryCalls, 1);
  assert.deepEqual(observedRequirements, requirements);
  assert.equal(result.flight.id, 'FL-KOC-GOA-001');
  assert.equal(result.hotel.id, 'HT-GOA-001');
  assert.deepEqual(result.activities.map((x) => x.id), ['AC-GOA-001']);
  assert.equal(result.budget.totalCost, 12000);
  assert.equal(result.research.activities.status, 'success');
});

test('workflow outcome with no required flights skips the itinerary model', async () => {
  let itineraryCalls = 0;
  const result = await planCompleteTravel(requirements, {
    workflowOptions: { executors: executorSet({ flight: async () => flightNone() }) },
    itineraryPlanner: async (...args) => { itineraryCalls++; return planItinerary(...args); },
  });
  assert.equal(result.status, 'insufficient_research');
  if (result.status === 'insufficient_research') {
    assert.deepEqual(result.unavailableRequiredDomains, [{ domain: 'flights', status: 'no_results' }]);
    assert.deepEqual(result.requirements, requirements);
  }
  assert.equal(itineraryCalls, 1, 'Readiness returns before an itinerary model is invoked.');
});

test('partial research with available required records remains plannable and diagnostics preserve branch errors', async () => {
  const result = await planCompleteTravel(requirements, {
    workflowOptions: { executors: executorSet({ activity: async () => ({ status: 'error', code: 'TOOL_EXECUTION_FAILED', message: 'safe' }) }) },
    itineraryPlanner: async (research) => itineraryResult(research, { selection: { flightId: flights[0].id, hotelId: hotels[0].id, activityIds: [] } }),
  });
  assert.equal(result.status, 'success');
  assert.deepEqual(result.research.activities, { status: 'error', code: 'TOOL_EXECUTION_FAILED' });
  assert.deepEqual(result.activities, []);
});

test('one-day plan permits failed hotel research, a null hotel, and no activities', async () => {
  const oneDay = { ...requirements, durationDays: 1 };
  const result = await planCompleteTravel(oneDay, {
    workflowOptions: { executors: executorSet({
      hotel: async () => ({ status: 'error', code: 'TOOL_EXECUTION_FAILED', message: 'safe' }),
      activity: async () => activityNone(),
    }) },
    itineraryPlanner: async (research) => {
      const budget = {
        currency: 'INR', quantities: { travellers: 2, rooms: 0, nights: 0 }, totalBudget: 25000,
        breakdown: { flights: 8400, accommodation: 0, activities: 0 }, totalCost: 8400, remainingBudget: 16600, isWithinBudget: true,
      };
      return itineraryResult(research, { selection: { flightId: flights[0].id, hotelId: null, activityIds: [] }, budget });
    },
  });
  assert.equal(result.status, 'success');
  if (result.status === 'success') {
    assert.equal(result.hotel, null);
    assert.deepEqual(result.activities, []);
    assert.deepEqual(result.budget.quantities, { travellers: 2, rooms: 0, nights: 0 });
    assert.deepEqual(result.research.hotels, { status: 'error', code: 'TOOL_EXECUTION_FAILED' });
  }
});

test('itinerary execution failures remain explicit application errors', async () => {
  const result = await planCompleteTravel(requirements, {
    workflowOptions: { executors: executorSet() },
    itineraryPlanner: async () => itineraryPlanningResultSchema.parse({
      status: 'error', code: 'MODEL_EXECUTION_FAILED', message: 'Itinerary planning could not be completed.',
    }),
  });
  assert.deepEqual(result, {
    status: 'error', code: 'ITINERARY_MODEL_FAILED', message: 'Itinerary planning could not be completed.',
  });
});

test('over-budget candidates retain the existing calculator result without recalculation', async () => {
  const budget = { currency: 'INR', quantities: { travellers: 2, rooms: 1, nights: 2 }, totalBudget: 1000,
    breakdown: { flights: 8400, accommodation: 3600, activities: 0 }, totalCost: 12000, remainingBudget: -11000, isWithinBudget: false };
  const result = await planCompleteTravel({ ...requirements, totalBudget: 1000 }, {
    workflowOptions: { executors: executorSet() },
    itineraryPlanner: async (research) => itineraryResult(research, { status: 'over_budget', budget }),
  });
  assert.equal(result.status, 'over_budget');
  assert.deepEqual(result.budget, budget);
});

test('invalid requirements and failed workflow execution return explicit errors', async () => {
  let workflowCalls = 0;
  const invalid = await planCompleteTravel({ ...requirements, travellers: 0 }, {
    workflowFactory: () => { workflowCalls++; throw new Error('Should not construct workflow.'); },
  });
  assert.equal(invalid.status, 'error');
  if (invalid.status === 'error') assert.equal(invalid.code, 'INVALID_REQUIREMENTS');
  assert.equal(workflowCalls, 0);

  const failed = await planCompleteTravel(requirements, {
    workflowFactory: () => { throw new Error('internal runtime details'); },
  });
  assert.equal(failed.status, 'error');
  if (failed.status === 'error') {
    assert.equal(failed.code, 'RESEARCH_EXECUTION_FAILED');
    assert.doesNotMatch(failed.message, /internal runtime/);
  }

  const failedBranch = await planCompleteTravel(requirements, {
    workflowOptions: { executors: executorSet({ flight: async () => { throw new Error('private graph failure'); } }) },
  });
  assert.equal(failedBranch.status, 'error');
  if (failedBranch.status === 'error') {
    assert.equal(failedBranch.code, 'RESEARCH_EXECUTION_FAILED');
    assert.doesNotMatch(failedBranch.message, /private graph/);
  }
});

test('enrichment rejects selected records missing from current research and never falls back to datasets', () => {
  const research = createResearch(requirements, { flights: flightSuccess([mockFlights[1]]) });
  const result = enrichTravelPlan(requirements, research, itineraryResult(research));
  assert.equal(result.status, 'error');
  if (result.status === 'error') assert.equal(result.code, 'RESULT_ENRICHMENT_FAILED');
});

test('research output is tied to the validated input snapshot', async () => {
  let release;
  let started;
  const start = new Promise((resolve) => { started = resolve; });
  const gate = new Promise((resolve) => { release = resolve; });
  let plannerRequirements;
  const input = structuredClone(requirements);
  const promise = planCompleteTravel(input, {
    workflowOptions: { executors: executorSet({ flight: async () => { started(); await gate; return flightSuccess(); } }) },
    itineraryPlanner: async (research) => { plannerRequirements = research.requirements; return itineraryResult(research); },
  });
  await start;
  input.destination = 'Delhi';
  release();
  const result = await promise;
  assert.equal(result.status, 'success');
  assert.equal(plannerRequirements.destination, 'Goa');
  assert.equal(result.requirements.destination, 'Goa');
});

test('overlapping complete plans retain isolated requirements and branch records', async () => {
  const { preferences: _unusedPreferences, ...coreRequirements } = requirements;
  const delhi = { ...coreRequirements, destination: 'Delhi' };
  const seen = [];
  const run = (snapshot) => planCompleteTravel(snapshot, {
    workflowOptions: { executors: {
      flight: async (input) => { const rows = searchFlights(input); return toFlightResearchResult({ source: 'mock_dataset', flights: rows, count: rows.length }); },
      hotel: async (input) => { const rows = searchHotels(input); return toHotelResearchResult({ source: 'mock_dataset', hotels: rows, count: rows.length }); },
      activity: async (input) => { const rows = searchActivities(input); return toActivityResearchResult({ source: 'mock_dataset', activities: rows, count: rows.length }); },
    } },
    itineraryPlanner: async (research) => {
      seen.push(research.requirements.destination);
      const selection = {
        flightId: research.flights.results[0].id,
        hotelId: research.requirements.durationDays === 1 ? null : research.hotels.results[0].id,
        activityIds: research.activities.status === 'success' ? [research.activities.results[0].id] : [],
      };
      const budget = calculateTravelBudget(research, selection);
      return itineraryPlanningResultSchema.parse({ status: budget.isWithinBudget ? 'success' : 'over_budget', selection, budget });
    },
  });
  const [goaPlan, delhiPlan, repeatedGoaPlan] = await Promise.all([run(requirements), run(delhi), run(requirements)]);
  assert.deepEqual(seen.sort(), ['Delhi', 'Goa', 'Goa']);
  assert.equal(goaPlan.status, 'success');
  assert.equal(delhiPlan.status, 'success');
  assert.equal(repeatedGoaPlan.status, 'success');
  if (goaPlan.status === 'success' && delhiPlan.status === 'success') {
    assert.ok(goaPlan.flight.id.startsWith('FL-KOC-GOA-'));
    assert.ok(delhiPlan.flight.id.startsWith('FL-KOC-DEL-'));
    assert.ok(goaPlan.hotel.id.startsWith('HT-GOA-'));
    assert.ok(delhiPlan.hotel.id.startsWith('HT-DEL-'));
  }
});

test('travel plan contracts enforce selected ID and budget consistency', () => {
  const valid = {
    status: 'success', requirements,
    selection: { flightId: flights[0].id, hotelId: hotels[0].id, activityIds: [activities[0].id] },
    flight: flights[0], hotel: hotels[0], activities,
    budget: itineraryResult(createResearch()).budget,
    research: { flights: { status: 'success', count: 3 }, hotels: { status: 'success', count: 1 }, activities: { status: 'success', count: 1 } },
  };
  assert.equal(travelPlanResultSchema.safeParse(valid).success, true);
  assert.equal(travelPlanResultSchema.safeParse({ ...valid, flight: mockFlights[1] }).success, false);
  assert.equal(travelPlanResultSchema.safeParse({ ...valid, budget: { ...valid.budget, isWithinBudget: false } }).success, false);
});
