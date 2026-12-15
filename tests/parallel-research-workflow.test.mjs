import assert from 'node:assert/strict';
import test from 'node:test';
import { BaseLlm, InMemorySessionService, JoinNode, Runner, Workflow } from '@google/adk';
import { mockActivities } from '../dist/src/data/activities.js';
import { mockFlights } from '../dist/src/data/flights.js';
import { mockHotels } from '../dist/src/data/hotels.js';
import { createTravelResearchWorkflow } from '../dist/src/workflows/travel-research.workflow.js';
import { prepareResearchInputs } from '../dist/src/workflows/research-preparation.nodes.js';
import { toActivityResearchResult, toFlightResearchResult, toHotelResearchResult } from '../dist/src/services/research-result.js';

const appName = 'parallel-research-workflow-test';
const complete = (overrides = {}) => ({ departure: 'Kochi', destination: 'Goa', totalBudget: 25000, travellers: 2, durationDays: 3, ...overrides });
const noFlight = () => toFlightResearchResult({ source: 'mock_dataset', count: 0, flights: [] });
const noHotel = () => toHotelResearchResult({ source: 'mock_dataset', count: 0, hotels: [] });
const noActivity = () => toActivityResearchResult({ source: 'mock_dataset', count: 0, activities: [] });

async function setup(t, workflow) {
  assert.ok(workflow instanceof Workflow);
  const sessionService = new InMemorySessionService();
  const runner = new Runner({ appName, agent: workflow, sessionService });
  t.after(() => runner.close());
  return { runner, sessionService };
}

async function consume(runner, userId, sessionId, requirements) {
  const events = [];
  for await (const event of runner.runAsync({
    userId, sessionId,
    newMessage: { role: 'user', parts: [{ text: JSON.stringify(requirements) }] },
  })) events.push(event);
  return events;
}

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

function deadline(promise, label, ms = 3000) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`Timed out waiting for ${label}`)), ms); }),
  ]).finally(() => clearTimeout(timer));
}

function eventFeed(runner, userId, sessionId, requirements) {
  const events = [];
  const waiters = new Map();
  const done = (async () => {
    for await (const event of runner.runAsync({
      userId, sessionId,
      newMessage: { role: 'user', parts: [{ text: JSON.stringify(requirements) }] },
    })) {
      events.push(event);
      for (const waiter of waiters.get(event.author) ?? []) waiter(event);
      waiters.delete(event.author);
    }
    return events;
  })();
  return {
    events,
    done,
    waitFor(author) {
      const found = events.find((event) => event.author === author);
      if (found) return Promise.resolve(found);
      return new Promise((resolve) => {
        const list = waiters.get(author) ?? [];
        list.push(resolve);
        waiters.set(author, list);
      });
    },
  };
}

test('workflow fans out to three branches, joins named outputs, and aggregates exactly once', async (t) => {
  const starts = { flight: deferred(), hotel: deferred(), activity: deferred() };
  const releases = { flight: deferred(), hotel: deferred(), activity: deferred() };
  const observations = [];
  const workflow = createTravelResearchWorkflow({ executors: {
    flight: async () => { starts.flight.resolve(); await releases.flight.promise; return toFlightResearchResult({ source: 'mock_dataset', count: 1, flights: [mockFlights[0]] }); },
    hotel: async () => { starts.hotel.resolve(); await releases.hotel.promise; return noHotel(); },
    activity: async () => { starts.activity.resolve(); await releases.activity.promise; return toActivityResearchResult({ source: 'mock_dataset', count: 1, activities: [mockActivities[0]] }); },
  }, onBranchEvent: (event) => observations.push(event) });
  const originalAggregate = workflow.graph.nodes.find((item) => item.name === 'aggregate_travel_research');
  assert.ok(originalAggregate);
  assert.ok(workflow.graph.nodes.some((item) => item instanceof JoinNode));
  assert.equal(workflow.maxConcurrency, 3);
  const { runner, sessionService } = await setup(t, workflow);
  const session = await sessionService.createSession({ appName, userId: 'parallel-user' });
  const feed = eventFeed(runner, session.userId, session.id, complete());
  try {
    await deadline(Promise.all(Object.values(starts).map((gate) => gate.promise)), 'all three research branches to start');
    assert.deepEqual(new Set(observations.filter((event) => event.phase === 'started').map((event) => event.domain)), new Set(['flight', 'hotel', 'activity']));
    assert.equal(feed.events.some((event) => event.author === 'aggregate_travel_research'), false);
    releases.activity.resolve();
    await deadline(feed.waitFor('research_activities'), 'activity branch completion');
    releases.flight.resolve();
    await deadline(feed.waitFor('research_flights'), 'flight branch completion');
    assert.equal(feed.events.some((event) => event.author === 'aggregate_travel_research'), false, 'join must wait for the outstanding hotel branch');
    releases.hotel.resolve();
    const events = await deadline(feed.done, 'workflow aggregate completion');
    const aggregateEvent = events.find((event) => event.author === 'aggregate_travel_research');
    assert.ok(aggregateEvent);
    assert.equal(events.filter((event) => event.author === 'aggregate_travel_research').length, 1);
    assert.equal(aggregateEvent.output.status, 'success');
    assert.deepEqual(aggregateEvent.output.flights.results.map((flight) => flight.id), [mockFlights[0].id]);
    assert.equal(aggregateEvent.output.hotels.status, 'no_results');
    assert.deepEqual(aggregateEvent.output.activities.results.map((activity) => activity.id), [mockActivities[0].id]);
    assert.deepEqual(observations.filter((event) => event.phase === 'completed').map((event) => event.domain), ['activity', 'flight', 'hotel']);
    assert.ok(observations.every((event) => event.invocationId));
    assert.deepEqual(prepareResearchInputs(complete()), {
      requirements: complete(), flightInput: { from: 'Kochi', to: 'Goa' },
      hotelInput: { city: 'Goa' }, activityInput: { city: 'Goa' },
    });
  } finally {
    Object.values(releases).forEach((gate) => gate.resolve());
  }
});

test('research branches receive correctly mapped filters and preserve zero values', async (t) => {
  const inputs = {};
  const workflow = createTravelResearchWorkflow({ executors: {
    flight: async (input) => { inputs.flight = input; return noFlight(); },
    hotel: async (input) => { inputs.hotel = input; return noHotel(); },
    activity: async (input) => { inputs.activity = input; return noActivity(); },
  } });
  const { runner, sessionService } = await setup(t, workflow);
  const session = await sessionService.createSession({ appName, userId: 'filter-user' });
  const requirements = complete({ preferences: {
    maxFlightStops: 0, maxFlightPrice: 0, maxHotelPricePerNight: 0, minHotelRating: 0,
    hotelAmenities: ['Wi-Fi'], maxActivityPricePerPerson: 0, activityCategory: 'Beach', maxActivityDurationHours: 1.5,
  } });
  const events = await consume(runner, session.userId, session.id, requirements);
  const output = events.find((event) => event.author === 'aggregate_travel_research').output;
  assert.deepEqual(inputs.flight, { from: 'Kochi', to: 'Goa', maxPrice: 0, maxStops: 0 });
  assert.deepEqual(inputs.hotel, { city: 'Goa', maxPricePerNight: 0, minRating: 0, amenities: ['Wi-Fi'] });
  assert.deepEqual(inputs.activity, { city: 'Goa', maxPricePerPerson: 0, category: 'Beach', maxDurationHours: 1.5 });
  assert.equal(output.requirements.totalBudget, 25000);
  assert.equal(output.status, 'success');
});

test('incomplete and invalid requirements fail before any research branch starts', async (t) => {
  let calls = 0;
  const executors = {
    flight: async () => { calls++; return noFlight(); },
    hotel: async () => { calls++; return noHotel(); },
    activity: async () => { calls++; return noActivity(); },
  };
  const { runner, sessionService } = await setup(t, createTravelResearchWorkflow({ executors }));
  const session = await sessionService.createSession({ appName, userId: 'invalid-user' });
  await assert.rejects(consume(runner, session.userId, session.id, { departure: 'Kochi' }));
  await assert.rejects(consume(runner, session.userId, session.id, complete({ destination: ' kochi ' })));
  assert.equal(calls, 0);
});

test('unsupported destinations complete as no-results outcomes, not execution errors', async (t) => {
  const { runner, sessionService } = await setup(t, createTravelResearchWorkflow({ executors: {
    flight: async () => noFlight(), hotel: async () => noHotel(), activity: async () => noActivity(),
  } }));
  const session = await sessionService.createSession({ appName, userId: 'unknown-city' });
  const events = await consume(runner, session.userId, session.id, complete({ destination: 'London' }));
  const result = events.find((event) => event.author === 'aggregate_travel_research').output;
  assert.equal(result.status, 'success');
  assert.equal(result.requirements.destination, 'London');
  assert.deepEqual([result.flights.status, result.hotels.status, result.activities.status], ['no_results', 'no_results', 'no_results']);
});

test('expected branch errors preserve successful results; unexpected node failures propagate', async (t) => {
  const successfulFlight = toFlightResearchResult({ source: 'mock_dataset', count: 1, flights: [mockFlights[0]] });
  const toolError = { status: 'error', code: 'TOOL_EXECUTION_FAILED', message: 'Hotel research could not be completed.' };
  const { runner, sessionService } = await setup(t, createTravelResearchWorkflow({ executors: {
    flight: async () => successfulFlight, hotel: async () => toolError, activity: async () => noActivity(),
  } }));
  const session = await sessionService.createSession({ appName, userId: 'partial-user' });
  const events = await consume(runner, session.userId, session.id, complete());
  const result = events.find((event) => event.author === 'aggregate_travel_research').output;
  assert.equal(result.status, 'partial_failure');
  assert.deepEqual(result.flights.results, [mockFlights[0]]);
  assert.equal(result.hotels.code, 'TOOL_EXECUTION_FAILED');
  assert.equal(result.activities.status, 'no_results');

  const failing = createTravelResearchWorkflow({ executors: {
    flight: async () => { throw new Error('unexpected infrastructure failure'); },
    hotel: async () => noHotel(), activity: async () => noActivity(),
  } });
  const second = await setup(t, failing);
  const session2 = await second.sessionService.createSession({ appName, userId: 'infra-user' });
  await assert.rejects(consume(second.runner, session2.userId, session2.id, complete()));
});

function datasetIds(toolName, input) {
  const data = toolName === 'search_flights' ? mockFlights : toolName === 'search_hotels' ? mockHotels : mockActivities;
  return data.filter((row) => {
    if (toolName === 'search_flights') return row.from.toLowerCase() === input.from.toLowerCase()
      && row.to.toLowerCase() === input.to.toLowerCase()
      && (input.maxStops === undefined || row.stops <= input.maxStops)
      && (input.maxPrice === undefined || row.price <= input.maxPrice);
    if (toolName === 'search_hotels') return row.city.toLowerCase() === input.city.toLowerCase()
      && (input.maxPricePerNight === undefined || row.pricePerNight <= input.maxPricePerNight)
      && (input.minRating === undefined || row.rating >= input.minRating)
      && (input.amenities === undefined || input.amenities.every((item) => row.amenities.includes(item)));
    return row.city.toLowerCase() === input.city.toLowerCase()
      && (input.maxPricePerPerson === undefined || row.pricePerPerson <= input.maxPricePerPerson)
      && (input.category === undefined || row.category.toLowerCase() === input.category.toLowerCase())
      && (input.maxDurationHours === undefined || row.durationHours <= input.maxDurationHours);
  }).map((row) => row.id);
}

class ParallelScriptedLlm extends BaseLlm {
  constructor() { super({ model: 'scripted-parallel-research' }); this.requests = []; }
  async *generateContentAsync(request) {
    const names = Object.keys(request.toolsDict);
    const searchTool = names.find((name) => name.startsWith('search_'));
    assert.ok(searchTool, 'each child request exposes its domain search tool');
    this.requests.push({ searchTool, contents: structuredClone(request.contents) });
    const contents = request.contents ?? [];
    const allParts = contents.flatMap((content) => content.parts ?? []);
    const response = allParts.find((part) => part.functionResponse?.name === searchTool)?.functionResponse;
    if (!response) {
      const userText = contents.flatMap((content) => content.parts ?? []).map((part) => part.text).find((text) => typeof text === 'string' && text.trim().startsWith('{'));
      const input = JSON.parse(userText);
      yield { content: { role: 'model', parts: [{ functionCall: { name: searchTool, args: input } }] }, turnComplete: true };
      return;
    }
    yield { content: { role: 'model', parts: [{ functionCall: {
      name: 'set_model_response', args: { recordIds: datasetIds(searchTool, JSON.parse(contents.flatMap((content) => content.parts ?? []).map((part) => part.text).find((text) => typeof text === 'string' && text.trim().startsWith('{')))) },
    } }] }, turnComplete: true };
  }
  async connect() { throw new Error('Scripted model does not support live connections.'); }
}

test('actual ADK graph runs all structured specialists and aggregates their Runner results', async (t) => {
  const model = new ParallelScriptedLlm();
  const workflow = createTravelResearchWorkflow({ model });
  const { runner, sessionService } = await setup(t, workflow);
  const session = await sessionService.createSession({ appName, userId: 'runner-integration-user' });
  const events = await consume(runner, session.userId, session.id, complete({ preferences: {
    maxFlightStops: 0, maxHotelPricePerNight: 3000, maxActivityPricePerPerson: 0,
  } }));
  const output = events.find((event) => event.author === 'aggregate_travel_research')?.output;
  assert.ok(output);
  assert.equal(output.status, 'success');
  assert.equal(output.flights.status, 'success');
  assert.ok(output.flights.results.every((flight) => flight.stops === 0));
  assert.equal(output.hotels.status, 'success');
  assert.equal(output.activities.status, 'success');
  assert.ok(output.activities.results.every((activity) => activity.pricePerPerson === 0));
  assert.deepEqual(new Set(model.requests.map((item) => item.searchTool)), new Set(['search_flights', 'search_hotels', 'search_activities']));
  for (const name of ['research_flights', 'research_hotels', 'research_activities']) {
    assert.ok(events.some((event) => event.author === name));
  }
});

test('one workflow definition safely serves overlapping sessions and repeated invocations without sharing data', async (t) => {
  const seen = [];
  const workflow = createTravelResearchWorkflow({ executors: {
    flight: async (input) => { seen.push(['flight', input]); return noFlight(); },
    hotel: async (input) => { seen.push(['hotel', input]); return noHotel(); },
    activity: async (input) => { seen.push(['activity', input]); return noActivity(); },
  } });
  const { runner, sessionService } = await setup(t, workflow);
  const goa = await sessionService.createSession({ appName, userId: 'user-a' });
  const delhi = await sessionService.createSession({ appName, userId: 'user-b' });
  const [goaEvents, delhiEvents] = await Promise.all([
    consume(runner, goa.userId, goa.id, complete()),
    consume(runner, delhi.userId, delhi.id, complete({ departure: 'Bengaluru', destination: 'Delhi', totalBudget: 12000 })),
  ]);
  const result = (events) => events.find((event) => event.author === 'aggregate_travel_research').output;
  assert.equal(result(goaEvents).requirements.destination, 'Goa');
  assert.equal(result(delhiEvents).requirements.destination, 'Delhi');
  assert.ok(seen.some(([kind, input]) => kind === 'flight' && input.from === 'Bengaluru' && input.to === 'Delhi'));
  assert.ok(seen.some(([kind, input]) => kind === 'hotel' && input.city === 'Delhi'));
  const repeated = await consume(runner, goa.userId, goa.id, complete({ destination: 'Bengaluru', totalBudget: 8000 }));
  assert.equal(result(repeated).requirements.destination, 'Bengaluru');
  assert.equal(result(repeated).requirements.totalBudget, 8000);
  assert.deepEqual((await sessionService.getSession({ appName, userId: goa.userId, sessionId: goa.id })).state, {});
  assert.deepEqual((await sessionService.getSession({ appName, userId: delhi.userId, sessionId: delhi.id })).state, {});
});
