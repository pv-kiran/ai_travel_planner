import assert from 'node:assert/strict';
import test from 'node:test';
import { InMemorySessionService, Runner, Workflow } from '@google/adk';
import { createResearchPreparationWorkflow } from '../dist/src/workflows/research-preparation.workflow.js';
import { prepareResearchInputs } from '../dist/src/workflows/research-preparation.nodes.js';

const appName = 'research-preparation-workflow-test';

async function setup(t, workflow = createResearchPreparationWorkflow()) {
  assert.ok(workflow instanceof Workflow);
  const sessionService = new InMemorySessionService();
  const runner = new Runner({ appName, agent: workflow, sessionService });
  t.after(() => runner.close());
  const session = await sessionService.createSession({ appName, userId: 'workflow-user' });
  return { runner, session };
}

async function invoke(runner, session, requirements) {
  const events = [];
  for await (const event of runner.runAsync({
    userId: session.userId,
    sessionId: session.id,
    newMessage: {
      role: 'user',
      parts: [{ text: JSON.stringify(requirements) }],
    },
  })) events.push(event);
  return events;
}

const completeRequirements = (overrides = {}) => ({
  departure: 'Kochi',
  destination: 'Goa',
  totalBudget: 25000,
  travellers: 2,
  durationDays: 3,
  ...overrides,
});

function finalOutput(events) {
  return [...events].reverse().find((event) => event.author === 'return_research_preparation')?.output;
}

test('actual ADK Workflow validates requirements, schedules three nodes in order, and returns structured output', async (t) => {
  const { runner, session } = await setup(t);
  const events = await invoke(runner, session, completeRequirements({
    preferences: {
      maxFlightPrice: 5000,
      maxFlightStops: 0,
      maxHotelPricePerNight: 3000,
      minHotelRating: 0,
      hotelAmenities: [' Wi-Fi '],
      maxActivityPricePerPerson: 0,
      activityCategory: ' Beach ',
      maxActivityDurationHours: 2.5,
    },
  }));

  const nodeEvents = events.filter((event) => [
    'validate_travel_requirements', 'prepare_research_inputs', 'return_research_preparation',
  ].includes(event.author));
  assert.deepEqual(nodeEvents.map((event) => event.author), [
    'validate_travel_requirements', 'prepare_research_inputs', 'return_research_preparation',
  ]);
  assert.deepEqual(finalOutput(events), {
    requirements: {
      ...completeRequirements(),
      preferences: {
        maxFlightPrice: 5000,
        maxFlightStops: 0,
        maxHotelPricePerNight: 3000,
        minHotelRating: 0,
        hotelAmenities: ['Wi-Fi'],
        maxActivityPricePerPerson: 0,
        activityCategory: 'Beach',
        maxActivityDurationHours: 2.5,
      },
    },
    flightInput: { from: 'Kochi', to: 'Goa', maxPrice: 5000, maxStops: 0 },
    hotelInput: {
      city: 'Goa', maxPricePerNight: 3000, minRating: 0, amenities: ['Wi-Fi'],
    },
    activityInput: {
      city: 'Goa', maxPricePerPerson: 0, category: 'Beach', maxDurationHours: 2.5,
    },
  });
});

test('workflow omits preferences not supplied and never maps total trip budget to search limits', async (t) => {
  const { runner, session } = await setup(t);
  const events = await invoke(runner, session, completeRequirements());
  const output = finalOutput(events);

  assert.deepEqual(output.flightInput, { from: 'Kochi', to: 'Goa' });
  assert.deepEqual(output.hotelInput, { city: 'Goa' });
  assert.deepEqual(output.activityInput, { city: 'Goa' });
  assert.equal(output.requirements.totalBudget, 25000);
  assert.ok(!('maxPrice' in output.flightInput));
  assert.ok(!('maxPricePerNight' in output.hotelInput));
  assert.ok(!('maxPricePerPerson' in output.activityInput));
});

test('workflow preserves zero-valued prices, rating, and stop filters', async (t) => {
  const { runner, session } = await setup(t);
  const events = await invoke(runner, session, completeRequirements({
    preferences: {
      maxFlightStops: 0,
      maxHotelPricePerNight: 0,
      minHotelRating: 0,
      maxActivityPricePerPerson: 0,
    },
  }));
  const output = finalOutput(events);

  assert.equal(output.flightInput.maxStops, 0);
  assert.equal(output.hotelInput.maxPricePerNight, 0);
  assert.equal(output.hotelInput.minRating, 0);
  assert.equal(output.activityInput.maxPricePerPerson, 0);
});

test('workflow accepts an unsupported dataset destination as a valid requirement', async (t) => {
  const { runner, session } = await setup(t);
  const events = await invoke(runner, session, completeRequirements({ destination: ' London ' }));
  const output = finalOutput(events);

  assert.equal(output.requirements.destination, 'London');
  assert.equal(output.flightInput.to, 'London');
  assert.equal(output.hotelInput.city, 'London');
  assert.equal(output.activityInput.city, 'London');
});

test('input, requirements arrays, and returned arrays are not mutated or aliased', () => {
  const amenities = Object.freeze(['Wi-Fi', 'Pool']);
  const preferences = Object.freeze({ hotelAmenities: amenities, maxFlightStops: 0 });
  const input = Object.freeze(completeRequirements({ preferences }));
  const before = structuredClone(input);
  const output = prepareResearchInputs(input);

  assert.deepEqual(input, before);
  assert.deepEqual(output.requirements.preferences.hotelAmenities, ['Wi-Fi', 'Pool']);
  assert.notStrictEqual(output.requirements.preferences.hotelAmenities, amenities);
  assert.notStrictEqual(output.hotelInput.amenities, amenities);
  assert.notStrictEqual(output.requirements.preferences, preferences);
});

test('workflow rejects incomplete requirements at the ADK node schema boundary', async (t) => {
  const { runner, session } = await setup(t);
  await assert.rejects(async () => {
    for await (const _event of runner.runAsync({
      userId: session.userId,
      sessionId: session.id,
      newMessage: { role: 'user', parts: [{ text: '   ' }] },
    })) {}
  }, (error) => error.name === 'NodeSchemaValidationError'
    && error.nodeName === 'validate_travel_requirements'
    && error.direction === 'input');

  await assert.rejects(
    invoke(runner, session, { departure: 'Kochi', destination: 'Goa' }),
    (error) => error.name === 'NodeSchemaValidationError'
      && error.nodeName === 'validate_travel_requirements'
      && error.direction === 'output',
  );
});

test('workflow rejects invalid numeric fields, unknown fields, and malformed JSON without a final success event', async (t) => {
  const { runner, session } = await setup(t);
  for (const invalid of [
    completeRequirements({ totalBudget: 0 }),
    completeRequirements({ travellers: 1.5 }),
    completeRequirements({ preferences: { minHotelRating: 6 } }),
    { ...completeRequirements(), unexpected: true },
    completeRequirements({ preferences: { unexpected: true } }),
  ]) {
    await assert.rejects(invoke(runner, session, invalid), { name: 'NodeSchemaValidationError' });
  }

  const malformedEvents = [];
  await assert.rejects(async () => {
    for await (const event of runner.runAsync({
      userId: session.userId,
      sessionId: session.id,
      newMessage: { role: 'user', parts: [{ text: '{not-json' }] },
    })) malformedEvents.push(event);
  });
  assert.ok(!malformedEvents.some((event) => event.author === 'return_research_preparation'));
});

test('workflow rejects routes whose departure and destination are the same city', async (t) => {
  const { runner, session } = await setup(t);
  await assert.rejects(
    invoke(runner, session, completeRequirements({ departure: ' kochi ', destination: 'Kochi' })),
    { name: 'NodeSchemaValidationError' },
  );
});

test('separate workflow invocations do not reuse stale outputs', async (t) => {
  const { runner, session } = await setup(t);
  const first = finalOutput(await invoke(runner, session, completeRequirements()));
  const second = finalOutput(await invoke(runner, session, completeRequirements({
    departure: 'Delhi', destination: 'Bengaluru', totalBudget: 9000,
  })));

  assert.equal(first.flightInput.from, 'Kochi');
  assert.equal(first.flightInput.to, 'Goa');
  assert.equal(second.flightInput.from, 'Delhi');
  assert.equal(second.flightInput.to, 'Bengaluru');
  assert.equal(second.requirements.totalBudget, 9000);
});

test('graph consists only of deterministic function nodes and performs no model calls', async (t) => {
  const workflow = createResearchPreparationWorkflow();
  const { runner, session } = await setup(t, workflow);
  assert.ok(workflow.graph.nodes.every((graphNode) =>
    graphNode.name === '__START__' || graphNode.constructor.name === 'FunctionNode',
  ));
  const events = await invoke(runner, session, completeRequirements());
  assert.ok(events.some((event) => event.author === 'return_research_preparation'));
  assert.equal(workflow.graph.nodes.some((graphNode) => graphNode.name.includes('agent')), false);
});
