import assert from 'node:assert/strict';
import test from 'node:test';
import { AgentTool, BaseLlm, FunctionTool, InMemorySessionService, LlmAgent, Runner } from '@google/adk';
import { z } from 'zod';
import { createTravelIntakeAgent } from '../dist/src/agents/travel-intake.agent.js';
import { createActivityAgent } from '../dist/src/agents/activity.agent.js';
import { createFlightAgent } from '../dist/src/agents/flight.agent.js';
import { createHotelAgent } from '../dist/src/agents/hotel.agent.js';
import { TRAVEL_REQUIREMENTS_STATE_KEY } from '../dist/src/constants/travel-requirements.js';
import { activitySearchTool } from '../dist/src/tools/activity-search.tool.js';
import { flightSearchTool } from '../dist/src/tools/flight-search.tool.js';
import { hotelSearchTool } from '../dist/src/tools/hotel-search.tool.js';

class ScriptedLlm extends BaseLlm {
  constructor(name, responses, onRequest = () => {}) {
    super({ model: `scripted-${name}` });
    this.responses = [...responses];
    this.requests = [];
    this.onRequest = onRequest;
  }

  async *generateContentAsync(request) {
    const captured = {
      systemInstruction: JSON.stringify(request.config?.systemInstruction ?? ''),
      toolNames: Object.keys(request.toolsDict).sort(),
      contents: structuredClone(request.contents),
    };
    this.requests.push(captured);
    this.onRequest(captured);
    const next = this.responses.shift();
    if (next instanceof Error) throw next;
    assert.ok(next, 'Every scripted model request has a response.');
    yield { content: { role: 'model', parts: [next] }, turnComplete: true };
  }

  async connect() {
    throw new Error('Scripted model does not support live connections.');
  }
}

const functionCall = (name, args) => ({ functionCall: { name, args } });
const text = (value) => ({ text: value });

async function runIntake(t, { root, flight, hotel, activity }, initialState = {}) {
  const agent = createTravelIntakeAgent({ root, flight, hotel, activity });
  const appName = 'agent-tool-integration-test';
  const sessionService = new InMemorySessionService();
  const session = await sessionService.createSession({ appName, userId: 'user-a', state: initialState });
  const runner = new Runner({ appName, agent, sessionService });
  t.after(() => runner.close());
  const events = [];
  for await (const event of runner.runAsync({
    userId: session.userId,
    sessionId: session.id,
    newMessage: { role: 'user', parts: [{ text: 'Please research this request.' }] },
  })) events.push(event);
  const stored = await sessionService.getSession({ appName, userId: session.userId, sessionId: session.id });
  return { agent, events, session, sessionService, stored, runner };
}

function getPart(events, key, value) {
  return events.flatMap((event) => event.content?.parts ?? []).find((part) => part[key]?.name === value);
}

test('AgentTool declarations derive names, descriptions, and request inputs from specialists', () => {
  const root = createTravelIntakeAgent();
  assert.ok(root instanceof LlmAgent);
  const wrappers = root.tools.filter((tool) => tool instanceof AgentTool);
  assert.deepEqual(wrappers.map((tool) => tool.name), ['flight_agent', 'hotel_agent', 'activity_agent']);
  for (const wrapper of wrappers) {
    const declaration = wrapper._getDeclaration();
    assert.equal(declaration.name, wrapper.name);
    assert.equal(declaration.description, wrapper.description);
    assert.deepEqual(declaration.parameters.required, ['request']);
    assert.equal(declaration.parameters.properties.request.type, 'STRING');
  }
  assert.ok(wrappers.every((tool) => tool.propagateGroundingMetadata === false));
});

test('intake root retains managed requirement updates, retrieval, and refreshed dynamic instructions', async (t) => {
  const rootModel = new ScriptedLlm('intake-state', [
    functionCall('update_travel_requirements', { destination: 'Goa' }),
    text('Goa has been saved; please provide the remaining trip details.'),
    functionCall('get_travel_requirements', {}),
    text('Your saved requirements include Goa and are still incomplete.'),
  ]);
  const appName = 'agent-tool-state-regression';
  const sessionService = new InMemorySessionService();
  const agent = createTravelIntakeAgent({ root: rootModel });
  const runner = new Runner({ appName, agent, sessionService });
  const session = await sessionService.createSession({ appName, userId: 'user-a' });
  t.after(() => runner.close());

  const firstEvents = [];
  for await (const event of runner.runAsync({
    userId: session.userId,
    sessionId: session.id,
    newMessage: { role: 'user', parts: [{ text: 'I want to plan a trip to Goa.' }] },
  })) firstEvents.push(event);
  const afterUpdate = await sessionService.getSession({ appName, userId: session.userId, sessionId: session.id });
  assert.equal(afterUpdate.state[TRAVEL_REQUIREMENTS_STATE_KEY].destination, 'Goa');
  assert.ok(firstEvents.some((event) => event.actions?.stateDelta?.[TRAVEL_REQUIREMENTS_STATE_KEY]));
  assert.match(rootModel.requests[1].systemInstruction, /Current travel requirements snapshot/);
  assert.ok(rootModel.requests[1].systemInstruction.includes('Goa'));

  const getEvents = [];
  for await (const event of runner.runAsync({
    userId: session.userId,
    sessionId: session.id,
    newMessage: { role: 'user', parts: [{ text: 'What are my current requirements?' }] },
  })) getEvents.push(event);
  assert.ok(getEvents.some((event) => event.content?.parts?.some((part) => part.functionResponse?.name === 'get_travel_requirements')));
  assert.match(JSON.stringify(getEvents), /Goa/);
});

test('flight AgentTool runs the real specialist and FunctionTool and returns its final output to root', async (t) => {
  const rootModel = new ScriptedLlm('root-flight', [
    functionCall('flight_agent', { request: 'Find flights from Kochi to Goa with no stops.' }),
    text('The specialist found fictional direct flights from Kochi to Goa.'),
  ]);
  const flightModel = new ScriptedLlm('flight', [
    functionCall('search_flights', { from: 'Kochi', to: 'Goa', maxStops: 0 }),
    text('Flight specialist result: FL-KOC-GOA-001 is a fictional direct flight, INR 4,200 one-way per person.'),
  ]);
  const { events, stored } = await runIntake(t, { root: rootModel, flight: flightModel }, {
    [TRAVEL_REQUIREMENTS_STATE_KEY]: { destination: 'Goa' },
  });

  assert.deepEqual(rootModel.requests[0].toolNames, [
    'activity_agent', 'flight_agent', 'get_travel_requirements', 'hotel_agent', 'plan_trip', 'update_travel_requirements',
  ]);
  assert.deepEqual(flightModel.requests[0].toolNames, ['search_flights']);
  assert.deepEqual(flightModel.requests[0].contents, [
    { role: 'user', parts: [{ text: 'Find flights from Kochi to Goa with no stops.' }] },
  ]);
  assert.match(JSON.stringify(flightModel.requests[1].contents), /mock_dataset/);
  assert.match(JSON.stringify(flightModel.requests[1].contents), /FL-KOC-GOA-001/);
  const response = getPart(events, 'functionResponse', 'flight_agent');
  assert.ok(response);
  assert.match(JSON.stringify(response.functionResponse.response), /Flight specialist result/);
  assert.ok(events.some((event) => event.content?.parts?.some((part) => part.text?.includes('The specialist found fictional direct flights'))));
  assert.deepEqual(stored.state[TRAVEL_REQUIREMENTS_STATE_KEY], { destination: 'Goa' });
  assert.ok(events.every((event) => !event.actions?.stateDelta?.[TRAVEL_REQUIREMENTS_STATE_KEY]));
});

test('hotel and activity AgentTools execute their matching search tools with preserved filters', async (t) => {
  const rootModel = new ScriptedLlm('root-hotel-activity', [
    functionCall('hotel_agent', { request: 'Find Goa hotels at or below INR 1,800 per room per night.' }),
    functionCall('activity_agent', { request: 'Find free activities in Goa.' }),
    text('The specialists returned fictional hotel and free activity results.'),
  ]);
  const hotelModel = new ScriptedLlm('hotel', [
    functionCall('search_hotels', { city: 'Goa', maxPricePerNight: 1800 }),
    text('Hotel specialist result: Palm Route Guesthouse, INR 1,800 per room per night.'),
  ]);
  const activityModel = new ScriptedLlm('activity', [
    functionCall('search_activities', { city: 'Goa', maxPricePerPerson: 0 }),
    text('Activity specialist result: North Shore Beach Walk, free per person.'),
  ]);
  const { events, stored } = await runIntake(t, {
    root: rootModel,
    hotel: hotelModel,
    activity: activityModel,
  }, {
    [TRAVEL_REQUIREMENTS_STATE_KEY]: { destination: 'Goa', preferences: { minHotelRating: 4 } },
  });

  assert.deepEqual(hotelModel.requests[0].toolNames, ['search_hotels']);
  assert.deepEqual(activityModel.requests[0].toolNames, ['search_activities']);
  assert.deepEqual(getPart(events, 'functionCall', 'hotel_agent').functionCall.args, {
    request: 'Find Goa hotels at or below INR 1,800 per room per night.',
  });
  assert.match(JSON.stringify(getPart(events, 'functionResponse', 'hotel_agent').functionResponse.response), /Hotel specialist result/);
  assert.match(JSON.stringify(getPart(events, 'functionResponse', 'activity_agent').functionResponse.response), /Activity specialist result/);
  assert.deepEqual(stored.state[TRAVEL_REQUIREMENTS_STATE_KEY], {
    destination: 'Goa', preferences: { minHotelRating: 4 },
  });
});

test('an explicit Delhi hotel request overrides saved Goa only in delegated task input', async (t) => {
  const rootModel = new ScriptedLlm('root-explicit-overrides', [
    functionCall('hotel_agent', { request: 'Search hotels in Delhi under INR 2,100 per room per night.' }),
    text('The Delhi hotel search completed.'),
  ]);
  const hotelModel = new ScriptedLlm('hotel-explicit-overrides', [
    functionCall('search_hotels', { city: 'Delhi', maxPricePerNight: 2100 }),
    text('Delhi hotel results returned.'),
  ]);
  const { events, stored } = await runIntake(t, { root: rootModel, hotel: hotelModel }, {
    [TRAVEL_REQUIREMENTS_STATE_KEY]: { destination: 'Goa' },
    unrelatedSentinel: 'parent-only-history-sentinel',
  });

  assert.deepEqual(hotelModel.requests[0].contents, [
    { role: 'user', parts: [{ text: 'Search hotels in Delhi under INR 2,100 per room per night.' }] },
  ]);
  assert.doesNotMatch(JSON.stringify(hotelModel.requests[0]), /parent-only-history-sentinel|Goa/);
  assert.deepEqual(stored.state[TRAVEL_REQUIREMENTS_STATE_KEY], { destination: 'Goa' });
  assert.ok(events.every((event) => !event.actions?.stateDelta?.[TRAVEL_REQUIREMENTS_STATE_KEY]));
});

test('current-trip delegation passes only relevant saved values and preserves zero filters', async (t) => {
  const rootModel = new ScriptedLlm('root-current-trip', [
    functionCall('activity_agent', {
      request: 'Search activities in Goa with maximum price INR 0 per person.',
    }),
    text('The specialist returned free activities for your Goa trip.'),
  ]);
  const activityModel = new ScriptedLlm('activity-current-trip', [
    functionCall('search_activities', { city: 'Goa', maxPricePerPerson: 0 }),
    text('Free fictional activities were found in Goa.'),
  ]);
  const requirements = {
    departure: 'Kochi',
    destination: 'Goa',
    totalBudget: 25000,
    travellers: 2,
    durationDays: 3,
    preferences: { maxActivityPricePerPerson: 0, minHotelRating: 4 },
  };
  const { events, stored } = await runIntake(t, {
    root: rootModel,
    activity: activityModel,
  }, { [TRAVEL_REQUIREMENTS_STATE_KEY]: requirements });

  assert.ok(rootModel.requests[0].systemInstruction.includes('Goa'));
  assert.ok(rootModel.requests[0].systemInstruction.includes('maxActivityPricePerPerson'));
  assert.deepEqual(activityModel.requests[0].contents, [
    { role: 'user', parts: [{ text: 'Search activities in Goa with maximum price INR 0 per person.' }] },
  ]);
  assert.deepEqual(stored.state[TRAVEL_REQUIREMENTS_STATE_KEY], requirements);
  assert.ok(events.every((event) => !event.actions?.stateDelta?.[TRAVEL_REQUIREMENTS_STATE_KEY]));
});

test('an empty delegated search result is returned as no matches, not an execution error', async (t) => {
  const rootModel = new ScriptedLlm('root-empty-hotel', [
    functionCall('hotel_agent', { request: 'Search for fictional hotels in London.' }),
    text('No matching fictional hotel records were found for London.'),
  ]);
  const hotelModel = new ScriptedLlm('hotel-empty', [
    functionCall('search_hotels', { city: 'London' }),
    text('No hotels matched the search in the mock dataset.'),
  ]);
  const { events } = await runIntake(t, { root: rootModel, hotel: hotelModel });

  assert.match(JSON.stringify(hotelModel.requests[1].contents), /"count":\s*0/);
  assert.match(JSON.stringify(getPart(events, 'functionResponse', 'hotel_agent').functionResponse.response), /No hotels matched/);
  assert.ok(!JSON.stringify(events).toLowerCase().includes('execution error'));
});

test('AgentTool child receives parent state in a fresh session but only the delegated request as history', async (t) => {
  let childRuntime = {};
  const probeTool = new FunctionTool({
    name: 'write_probe',
    description: 'Write a test-only state probe.',
    parameters: z.object({}).strict(),
    execute: (_args, context) => {
      context.state.set('agentToolProbe', 'child-write');
      return { ok: true };
    },
  });
  const childModel = new ScriptedLlm('state-child', [
    functionCall('write_probe', {}),
    text('Child task complete.'),
  ]);
  const child = new LlmAgent({
    name: 'state_probe_agent',
    description: 'Test-only state propagation specialist.',
    model: childModel,
    instruction: (context) => {
      childRuntime = {
        sessionId: context.sessionId,
        userId: context.userId,
        appName: context.session.appName,
        requirements: context.state.get(TRAVEL_REQUIREMENTS_STATE_KEY),
      };
      return `State snapshot: ${JSON.stringify(childRuntime.requirements)}`;
    },
    tools: [probeTool],
  });
  const rootModel = new ScriptedLlm('state-root', [
    functionCall('state_probe_agent', { request: 'Inspect this test task.' }),
    text('The child completed the task.'),
  ]);
  const root = new LlmAgent({
    name: 'state_test_root',
    model: rootModel,
    instruction: 'Test parent for AgentTool context propagation.',
    tools: [new AgentTool({ agent: child })],
  });
  const appName = 'agent-tool-state-test';
  const sessionService = new InMemorySessionService();
  const requirements = { destination: 'Goa', travellers: 2 };
  const session = await sessionService.createSession({
    appName,
    userId: 'state-user',
    state: { [TRAVEL_REQUIREMENTS_STATE_KEY]: requirements },
  });
  await sessionService.appendEvent({
    session,
    event: { author: 'user', content: { role: 'user', parts: [{ text: 'prior-conversation-sentinel' }] } },
  });
  const runner = new Runner({ appName, agent: root, sessionService });
  t.after(() => runner.close());
  const events = [];
  for await (const event of runner.runAsync({
    userId: session.userId,
    sessionId: session.id,
    newMessage: { role: 'user', parts: [{ text: 'Run the test task.' }] },
  })) events.push(event);

  assert.deepEqual(childRuntime.requirements, requirements);
  assert.equal(childRuntime.userId, session.userId);
  assert.equal(childRuntime.appName, appName);
  assert.notEqual(childRuntime.sessionId, session.id);
  assert.match(childModel.requests[0].systemInstruction, /Goa/);
  assert.deepEqual(childModel.requests[0].contents, [
    { role: 'user', parts: [{ text: 'Inspect this test task.' }] },
  ]);
  assert.doesNotMatch(JSON.stringify(childModel.requests[0].contents), /prior-conversation-sentinel/);

  const stored = await sessionService.getSession({ appName, userId: session.userId, sessionId: session.id });
  assert.equal(stored.state.agentToolProbe, 'child-write');
  assert.ok(events.some((event) => event.actions?.stateDelta?.agentToolProbe === 'child-write'));
  assert.ok(!events.some((event) => event.content?.parts?.some((part) => part.functionResponse?.name === 'write_probe')));
  assert.ok(events.some((event) => event.content?.parts?.some((part) => part.functionResponse?.name === 'state_probe_agent')));
});

test('invalid nested FunctionTool arguments are shown to the specialist and can produce a handled result', async (t) => {
  const rootModel = new ScriptedLlm('root-invalid-child', [
    functionCall('flight_agent', { request: 'Search Kochi to Goa using a fractional stop filter.' }),
    text('The flight search could not be completed because its filter was invalid.'),
  ]);
  const flightModel = new ScriptedLlm('flight-invalid-child', [
    functionCall('search_flights', { from: 'Kochi', to: 'Goa', maxStops: 1.5 }),
    text('The search input was rejected; no flight results were produced.'),
  ]);
  const { events } = await runIntake(t, { root: rootModel, flight: flightModel });

  assert.match(JSON.stringify(flightModel.requests[1].contents), /error|invalid/i);
  assert.match(JSON.stringify(getPart(events, 'functionResponse', 'flight_agent').functionResponse.response), /rejected|no flight results/i);
  assert.ok(events.some((event) => event.content?.parts?.some((part) => part.text?.includes('could not be completed'))));
});

test('a nested specialist model failure returns an empty AgentTool result to the root model', async (t) => {
  const rootModel = new ScriptedLlm('root-child-failure', [
    functionCall('flight_agent', { request: 'Search Kochi to Goa.' }),
    text('The flight specialist failed, so no search result is available.'),
  ]);
  const childModel = new ScriptedLlm('flight-child-failure', [
    new Error('scripted nested model failure'),
  ]);
  const { events } = await runIntake(t, { root: rootModel, flight: childModel });

  const failureResponse = getPart(events, 'functionResponse', 'flight_agent');
  assert.ok(failureResponse);
  assert.deepEqual(failureResponse.functionResponse.response, { result: '' });
  assert.ok(events.some((event) => event.content?.parts?.some((part) => part.text?.includes('no search result'))));
});
