import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AgentTool,
  BaseLlm,
  FunctionTool,
  InMemorySessionService,
  LlmAgent,
  Runner,
} from '@google/adk';
import { rootAgent } from '../dist/agent.js';
import { createActivityAgent } from '../dist/src/agents/activity.agent.js';
import { createFlightAgent } from '../dist/src/agents/flight.agent.js';
import { createHotelAgent } from '../dist/src/agents/hotel.agent.js';
import { TRAVEL_REQUIREMENTS_STATE_KEY } from '../dist/src/constants/travel-requirements.js';
import { activitySearchTool } from '../dist/src/tools/activity-search.tool.js';
import { flightSearchTool } from '../dist/src/tools/flight-search.tool.js';
import { hotelSearchTool } from '../dist/src/tools/hotel-search.tool.js';

class ScriptedLlm extends BaseLlm {
  constructor(responses) {
    super({ model: 'scripted-specialist-test-model' });
    this.responses = [...responses];
  }

  async *generateContentAsync() {
    const response = this.responses.shift();
    assert.ok(response, 'Scripted model has a response for every request.');
    yield { content: { role: 'model', parts: [response] }, turnComplete: true };
  }

  async connect() {
    throw new Error('Scripted model does not support live connections.');
  }
}

const toolCall = (name, args) => ({ functionCall: { name, args } });
const finalText = (text) => ({ text });
const factories = [createFlightAgent, createHotelAgent, createActivityAgent];

function findStructuredResult(value) {
  if (!value || typeof value !== 'object') return undefined;
  if (
    value.source === 'mock_dataset' &&
    Number.isInteger(value.count) &&
    ['flights', 'hotels', 'activities'].some((key) => Array.isArray(value[key]))
  ) {
    return value;
  }
  for (const nested of Object.values(value)) {
    const found = findStructuredResult(nested);
    if (found) return found;
  }
  return undefined;
}

test('specialist factories create distinct LlmAgents with one correctly scoped tool each', () => {
  const expected = [
    ['flight_agent', 'search_flights', /one-way fare in INR per person/i, /departure|route/i],
    ['hotel_agent', 'search_hotels', /nightly rate in INR per room/i, /city/i],
    ['activity_agent', 'search_activities', /price in INR per person/i, /city/i],
  ];
  const agents = factories.map((factory) => factory());

  for (const [index, agent] of agents.entries()) {
    const [name, toolName, descriptionPattern, instructionPattern] = expected[index];
    assert.ok(agent instanceof LlmAgent);
    assert.equal(agent.name, name);
    assert.equal(agent.model, 'gemini-3.5-flash-lite');
    assert.match(agent.description, descriptionPattern);
    assert.match(agent.instruction, instructionPattern);
    assert.equal(agent.tools.length, 1);
    assert.equal(agent.tools[0].name, toolName);
    assert.doesNotMatch(agent.instruction, /update_travel_requirements|get_travel_requirements/);
  }

  for (const [index, factory] of factories.entries()) {
    assert.notEqual(factory(), agents[index]);
    assert.notEqual(factory(), factory());
  }
  assert.notEqual(agents[0], agents[1]);
  assert.ok(agents.every((agent) => agent.parentAgent === undefined));
});

test('production root preserves identity and registers two state tools, plan_trip, and three AgentTools', () => {
  assert.equal(rootAgent.name, 'travel_assistant');
  assert.equal(rootAgent.model, 'gemini-3.5-flash-lite');
  assert.deepEqual(rootAgent.tools.map(({ name }) => name), [
    'update_travel_requirements',
    'get_travel_requirements',
    'plan_trip',
    'flight_agent',
    'hotel_agent',
    'activity_agent',
  ]);
  assert.ok(rootAgent.tools[2] instanceof FunctionTool);
  assert.ok(rootAgent.tools.slice(3).every((tool) => tool instanceof AgentTool));
  assert.ok(rootAgent.tools.every((tool) => !tool.name.startsWith('search_')));
  for (const agentTool of rootAgent.tools.slice(3)) {
    assert.deepEqual(agentTool._getDeclaration().parameters.required, ['request']);
    assert.equal(agentTool._getDeclaration().parameters.properties.request.type, 'STRING');
  }
});

async function runSpecialist(t, factory, tool, args) {
  const productionAgent = factory();
  const scriptedModel = new ScriptedLlm([
    toolCall(tool.name, args),
    finalText('Search completed.'),
  ]);
  // clone() creates an isolated test agent while leaving production model config intact.
  const testAgent = productionAgent.clone({ model: scriptedModel });
  const sessionService = new InMemorySessionService();
  const appName = `specialist-${productionAgent.name}`;
  const originalRequirements = {
    departure: 'Kochi',
    destination: 'Goa',
    totalBudget: 25000,
    travellers: 2,
    durationDays: 3,
    preferences: { maxFlightStops: 0 },
  };
  const session = await sessionService.createSession({
    appName,
    userId: 'specialist-user',
    state: { [TRAVEL_REQUIREMENTS_STATE_KEY]: originalRequirements },
  });
  const runner = new Runner({ appName, agent: testAgent, sessionService });
  t.after(() => runner.close());
  const events = [];
  for await (const event of runner.runAsync({
    userId: session.userId,
    sessionId: session.id,
    newMessage: { role: 'user', parts: [{ text: 'Search using these criteria.' }] },
  })) {
    events.push(event);
  }

  const callPart = events
    .flatMap((event) => event.content?.parts ?? [])
    .find((part) => part.functionCall?.name === tool.name);
  assert.ok(callPart, 'Runner emits the intended tool call.');
  assert.deepEqual(callPart.functionCall.args, args);
  const responsePart = events
    .flatMap((event) => event.content?.parts ?? [])
    .find((part) => part.functionResponse?.name === tool.name);
  assert.ok(responsePart, 'Runner emits the specialist FunctionTool response.');
  const structuredResult = findStructuredResult(responsePart.functionResponse.response);
  assert.ok(structuredResult, 'Tool response contains the documented structured result.');
  assert.deepEqual(structuredResult, await tool.runAsync({ args }));
  assert.ok(events.some((event) => event.content?.parts?.some((part) => part.text === 'Search completed.')));
  if (args.from && args.to) assert.ok(structuredResult.count > 0);
  if (args.city === 'Goa' && args.maxPricePerNight !== undefined) assert.ok(structuredResult.count > 0);
  if (args.city === 'Goa' && args.maxPricePerPerson !== undefined) assert.ok(structuredResult.count > 0);
  if (args.maxStops === 0) {
    assert.ok(structuredResult.flights.every((flight) => flight.stops === 0));
  }
  if (args.maxPricePerNight === 0) {
    assert.equal(structuredResult.count, 0);
    assert.deepEqual(structuredResult.hotels, []);
  }
  if (args.city === 'London') {
    assert.equal(structuredResult.count, 0);
    assert.deepEqual(structuredResult.hotels ?? structuredResult.activities, []);
  }
  if (args.maxPricePerPerson === 0) {
    assert.ok(structuredResult.activities.length > 0);
    assert.ok(structuredResult.activities.every((activity) => activity.pricePerPerson === 0));
  }
  assert.ok(events.every((event) => !event.actions?.stateDelta?.[TRAVEL_REQUIREMENTS_STATE_KEY]));

  const stored = await sessionService.getSession({
    appName,
    userId: session.userId,
    sessionId: session.id,
  });
  assert.deepEqual(stored.state[TRAVEL_REQUIREMENTS_STATE_KEY], originalRequirements);
}

test('flight specialist executes its flight tool through Runner and preserves saved requirements', async (t) => {
  await runSpecialist(
    t,
    createFlightAgent,
    flightSearchTool,
    { from: 'Kochi', to: 'Goa', maxStops: 0 },
  );
});

test('hotel specialist executes its hotel tool through Runner and preserves saved requirements', async (t) => {
  await runSpecialist(
    t,
    createHotelAgent,
    hotelSearchTool,
    { city: 'Goa', maxPricePerNight: 1800 },
  );
});

test('specialist Runner preserves an empty result for an unsupported dataset city', async (t) => {
  await runSpecialist(t, createHotelAgent, hotelSearchTool, { city: 'London' });
});

test('activity specialist executes its activity tool through Runner and preserves zero-price filter', async (t) => {
  await runSpecialist(
    t,
    createActivityAgent,
    activitySearchTool,
    { city: 'Goa', maxPricePerPerson: 0 },
  );
});

test('specialist FunctionTools retain strict runtime argument validation', async () => {
  await assert.rejects(
    flightSearchTool.runAsync({ args: { from: 'Kochi', to: 'Goa', maxStops: 0.5 } }),
    /Error in tool 'search_flights'/,
  );
  await assert.rejects(
    hotelSearchTool.runAsync({ args: { city: 'Goa', maxPricePerNight: -1 } }),
    /Error in tool 'search_hotels'/,
  );
  await assert.rejects(
    activitySearchTool.runAsync({ args: { city: 'Goa', maxPricePerPerson: '0' } }),
    /Error in tool 'search_activities'/,
  );
});
