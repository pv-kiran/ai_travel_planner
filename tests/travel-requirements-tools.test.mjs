import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  Context,
  createEvent,
  FunctionTool,
  InMemorySessionService,
  InvocationContext,
  PluginManager,
} from '@google/adk';
import { TRAVEL_REQUIREMENTS_STATE_KEY } from '../dist/src/constants/travel-requirements.js';
import { getTravelRequirementsTool } from '../dist/src/tools/get-travel-requirements.tool.js';
import { updateTravelRequirementsTool } from '../dist/src/tools/update-travel-requirements.tool.js';

let invocationNumber = 0;

async function createFixture({ appName = 'travel-requirements-test', userId = 'user-a', sessionId = 'session-a', state } = {}) {
  const sessionService = new InMemorySessionService();
  const session = await sessionService.createSession({ appName, userId, sessionId, state });
  return { sessionService, appName, userId, sessionId: session.id };
}

async function createToolContext(fixture) {
  const session = await fixture.sessionService.getSession({
    appName: fixture.appName,
    userId: fixture.userId,
    sessionId: fixture.sessionId,
  });
  assert.ok(session);
  const invocationId = `test-invocation-${++invocationNumber}`;
  const invocationContext = new InvocationContext({
    sessionService: fixture.sessionService,
    session,
    invocationId,
    pluginManager: new PluginManager(),
  });
  const toolContext = new Context({ invocationContext });
  return { session, invocationContext, toolContext };
}

async function persistToolContext(fixture, session, invocationContext, toolContext) {
  const event = createEvent({
    author: 'requirements_test_agent',
    invocationId: invocationContext.invocationId,
    actions: toolContext.eventActions,
  });
  await fixture.sessionService.appendEvent({ session, event });
}

async function executeUpdate(fixture, args, { persist = true } = {}) {
  const { session, invocationContext, toolContext } = await createToolContext(fixture);
  const result = await updateTravelRequirementsTool.runAsync({ args, toolContext });
  if (persist) {
    await persistToolContext(fixture, session, invocationContext, toolContext);
  }
  return { result, session, invocationContext, toolContext };
}

async function executeGet(fixture, args = {}) {
  const { session, invocationContext, toolContext } = await createToolContext(fixture);
  const result = await getTravelRequirementsTool.runAsync({ args, toolContext });
  return { result, session, invocationContext, toolContext };
}

async function readStoredState(fixture) {
  const session = await fixture.sessionService.getSession({
    appName: fixture.appName,
    userId: fixture.userId,
    sessionId: fixture.sessionId,
  });
  assert.ok(session);
  return session.state;
}

async function captureError(promise) {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  assert.fail('Expected the operation to reject.');
}

test('tools have the required names, strict declarations, descriptions, and no context argument', () => {
  assert.equal(updateTravelRequirementsTool.name, 'update_travel_requirements');
  assert.equal(getTravelRequirementsTool.name, 'get_travel_requirements');
  assert.match(updateTravelRequirementsTool.description, /partial|only values the user supplied/i);
  assert.match(updateTravelRequirementsTool.description, /null/i);
  assert.match(updateTravelRequirementsTool.description, /INR/i);
  assert.match(getTravelRequirementsTool.description, /does not change session state/i);

  const updateDeclaration = updateTravelRequirementsTool._getDeclaration();
  const getDeclaration = getTravelRequirementsTool._getDeclaration();
  assert.ok(updateDeclaration.parameters.properties);
  assert.ok(!Object.hasOwn(updateDeclaration.parameters.properties, 'toolContext'));
  assert.deepEqual(getDeclaration.parameters, { type: 'OBJECT', properties: {} });
  assert.ok(getTravelRequirementsTool instanceof FunctionTool);
});

test('generated update declaration represents nullable nested preferences and optional fields without exclusiveMinimum', () => {
  const declaration = updateTravelRequirementsTool._getDeclaration();
  const serialized = JSON.stringify(declaration);
  const properties = declaration.parameters.properties;
  const nestedPreferences = properties.preferences;

  assert.doesNotMatch(serialized, /exclusiveMinimum/);
  assert.equal(declaration.parameters.required, undefined);
  assert.equal(nestedPreferences.type, 'OBJECT');
  assert.equal(nestedPreferences.required, undefined);
  assert.deepEqual(Object.keys(properties).sort(), [
    'departure',
    'destination',
    'durationDays',
    'preferences',
    'totalBudget',
    'travellers',
  ]);
  assert.deepEqual(Object.keys(nestedPreferences.properties).sort(), [
    'activityCategory',
    'hotelAmenities',
    'maxActivityDurationHours',
    'maxActivityPricePerPerson',
    'maxFlightPrice',
    'maxFlightStops',
    'maxHotelPricePerNight',
    'minHotelRating',
  ]);
  for (const preference of Object.values(nestedPreferences.properties)) {
    assert.equal(preference.nullable, true);
  }
  assert.match(nestedPreferences.properties.maxFlightStops.description, /null to clear/i);
  assert.match(nestedPreferences.properties.hotelAmenities.description, /replacing/i);
  assert.match(properties.totalBudget.description, /all travellers in INR/i);
});

test('get declaration is an empty strict schema and has no generated business parameters', async () => {
  const fixture = await createFixture();
  const context = await createToolContext(fixture);
  assert.deepEqual(await getTravelRequirementsTool.runAsync({ args: {}, toolContext: context.toolContext }), {
    requirements: {},
    missingFields: ['departure', 'destination', 'totalBudget', 'travellers', 'durationDays'],
    isComplete: false,
  });
  assert.deepEqual(context.toolContext.eventActions.stateDelta, {});
  await assert.rejects(
    getTravelRequirementsTool.runAsync({ args: { unexpected: true }, toolContext: context.toolContext }),
    /Error in tool 'get_travel_requirements'/,
  );
});

test('update tool accepts an initial partial update and records only travelRequirements in the delta', async () => {
  const fixture = await createFixture();
  const before = await readStoredState(fixture);
  const { result, session, invocationContext, toolContext } = await executeUpdate(
    fixture,
    { destination: ' Goa ', travellers: 2 },
    { persist: false },
  );

  assert.deepEqual(result, {
    requirements: { destination: 'Goa', travellers: 2 },
    missingFields: ['departure', 'totalBudget', 'durationDays'],
    isComplete: false,
  });
  assert.deepEqual(Object.keys(toolContext.eventActions.stateDelta), [TRAVEL_REQUIREMENTS_STATE_KEY]);
  assert.deepEqual(toolContext.eventActions.stateDelta[TRAVEL_REQUIREMENTS_STATE_KEY], result.requirements);
  assert.equal(Object.hasOwn(toolContext.eventActions.stateDelta, 'missingFields'), false);
  assert.deepEqual(await readStoredState(fixture), before, 'state service is updated only when its event is appended');

  await persistToolContext(fixture, session, invocationContext, toolContext);
  assert.deepEqual(await readStoredState(fixture), { travelRequirements: result.requirements });
});

test('requirements accumulate through multiple invocations and become complete', async () => {
  const fixture = await createFixture();
  await executeUpdate(fixture, { departure: 'Kochi', destination: 'Goa' });
  await executeUpdate(fixture, { totalBudget: 25000, travellers: 2 });
  const finalUpdate = await executeUpdate(fixture, { durationDays: 3 });

  assert.deepEqual(finalUpdate.result, {
    requirements: {
      departure: 'Kochi',
      destination: 'Goa',
      totalBudget: 25000,
      travellers: 2,
      durationDays: 3,
    },
    missingFields: [],
    isComplete: true,
  });
  const read = await executeGet(fixture);
  assert.deepEqual(read.result, finalUpdate.result);
  assert.deepEqual(read.toolContext.eventActions.stateDelta, {});
});

test('update preserves unrelated values, merges preferences, replaces arrays, and preserves zero', async () => {
  const fixture = await createFixture();
  await executeUpdate(fixture, {
    departure: 'Kochi',
    destination: 'Goa',
    preferences: { maxFlightStops: 0, minHotelRating: 4, hotelAmenities: ['Wi-Fi'] },
  });
  const update = await executeUpdate(fixture, {
    totalBudget: 25000,
    preferences: { hotelAmenities: ['Pool'], maxActivityPricePerPerson: 0 },
  });

  assert.deepEqual(update.result.requirements, {
    departure: 'Kochi',
    destination: 'Goa',
    totalBudget: 25000,
    preferences: {
      maxFlightStops: 0,
      minHotelRating: 4,
      hotelAmenities: ['Pool'],
      maxActivityPricePerPerson: 0,
    },
  });
  assert.deepEqual(await readStoredState(fixture), { travelRequirements: update.result.requirements });
});

test('update tool clears individual preferences and removes an empty preferences object', async () => {
  const fixture = await createFixture();
  await executeUpdate(fixture, {
    departure: 'Kochi',
    destination: 'Goa',
    preferences: { maxFlightStops: 0, minHotelRating: 4 },
  });
  const firstClear = await executeUpdate(fixture, { preferences: { minHotelRating: null } });
  assert.deepEqual(firstClear.result.requirements.preferences, { maxFlightStops: 0 });

  const finalClear = await executeUpdate(fixture, { preferences: { maxFlightStops: null } });
  assert.equal(Object.hasOwn(finalClear.result.requirements, 'preferences'), false);
  assert.deepEqual(await readStoredState(fixture), { travelRequirements: finalClear.result.requirements });
});

test('update rejects invalid arguments and unknown properties without changing stored state', async () => {
  const fixture = await createFixture();
  await executeUpdate(fixture, { departure: 'Kochi', destination: 'Goa' });
  const before = structuredClone(await readStoredState(fixture));

  for (const args of [
    {},
    { travellers: '2' },
    { preferences: { maxFlightStops: 0.5 } },
    { unexpected: true },
    { preferences: { maxFlightStops: 0, surprise: true } },
  ]) {
    const { toolContext } = await createToolContext(fixture);
    await assert.rejects(
      updateTravelRequirementsTool.runAsync({ args, toolContext }),
      /Error in tool 'update_travel_requirements'/,
    );
    assert.deepEqual(toolContext.eventActions.stateDelta, {});
    assert.deepEqual(await readStoredState(fixture), before);
  }
});

test('ADK wraps invalid tool arguments and retains the ZodError as the cause', async () => {
  const fixture = await createFixture();
  const { toolContext } = await createToolContext(fixture);
  const error = await captureError(
    updateTravelRequirementsTool.runAsync({ args: { travellers: '2' }, toolContext }),
  );
  assert.match(error.message, /Error in tool 'update_travel_requirements'/);
  assert.equal(error.cause?.name, 'ZodError');
  assert.deepEqual(toolContext.eventActions.stateDelta, {});
});

test('update rejects an invalid route created by merging and leaves prior session state unchanged', async () => {
  const fixture = await createFixture({ state: { [TRAVEL_REQUIREMENTS_STATE_KEY]: { departure: 'Kochi' } } });
  const before = structuredClone(await readStoredState(fixture));
  const { toolContext } = await createToolContext(fixture);
  const error = await captureError(
    updateTravelRequirementsTool.runAsync({ args: { destination: ' kochi ' }, toolContext }),
  );
  assert.match(error.message, /update was rejected/i);
  assert.match(error.cause?.message, /invalid/i);
  assert.deepEqual(toolContext.eventActions.stateDelta, {});
  assert.deepEqual(await readStoredState(fixture), before);
});

test('malformed existing state is rejected instead of treated as empty', async () => {
  const fixture = await createFixture({ state: { [TRAVEL_REQUIREMENTS_STATE_KEY]: null } });
  const before = structuredClone(await readStoredState(fixture));
  const { toolContext } = await createToolContext(fixture);
  const error = await captureError(
    updateTravelRequirementsTool.runAsync({ args: { destination: 'Goa' }, toolContext }),
  );
  assert.match(error.message, /update was rejected/i);
  assert.match(error.cause?.message, /invalid/i);
  assert.deepEqual(toolContext.eventActions.stateDelta, {});
  assert.deepEqual(await readStoredState(fixture), before);
});

test('get tool returns partial and complete summaries and rejects malformed stored state', async () => {
  const partialFixture = await createFixture({
    state: { [TRAVEL_REQUIREMENTS_STATE_KEY]: { destination: 'Goa', travellers: 2 } },
  });
  assert.deepEqual((await executeGet(partialFixture)).result, {
    requirements: { destination: 'Goa', travellers: 2 },
    missingFields: ['departure', 'totalBudget', 'durationDays'],
    isComplete: false,
  });

  const completeFixture = await createFixture({
    state: {
      [TRAVEL_REQUIREMENTS_STATE_KEY]: {
        departure: 'Kochi',
        destination: 'Goa',
        totalBudget: 25000,
        travellers: 2,
        durationDays: 3,
      },
    },
  });
  assert.equal((await executeGet(completeFixture)).result.isComplete, true);

  const malformedFixture = await createFixture({ state: { [TRAVEL_REQUIREMENTS_STATE_KEY]: { destination: '' } } });
  const malformedContext = await createToolContext(malformedFixture);
  await assert.rejects(
    getTravelRequirementsTool.runAsync({ args: {}, toolContext: malformedContext.toolContext }),
    /stored travel requirements are invalid/i,
  );
  assert.deepEqual(malformedContext.toolContext.eventActions.stateDelta, {});
});

test('get is read-only and produces no state delta', async () => {
  const fixture = await createFixture({ state: { [TRAVEL_REQUIREMENTS_STATE_KEY]: { destination: 'Goa' } } });
  const before = structuredClone(await readStoredState(fixture));
  const { toolContext } = await executeGet(fixture);
  assert.deepEqual(toolContext.eventActions.stateDelta, {});
  assert.deepEqual(await readStoredState(fixture), before);
});

test('independent sessions and users do not share session-scoped travel requirements', async () => {
  const sessionService = new InMemorySessionService();
  async function fixture(userId, sessionId) {
    await sessionService.createSession({ appName: 'isolation-test', userId, sessionId });
    return { sessionService, appName: 'isolation-test', userId, sessionId };
  }

  const sessionA = await fixture('user-a', 'session-a');
  const sessionB = await fixture('user-a', 'session-b');
  const otherUser = await fixture('user-b', 'session-a');
  await executeUpdate(sessionA, { destination: 'Goa' });

  assert.deepEqual((await executeGet(sessionA)).result.requirements, { destination: 'Goa' });
  assert.deepEqual((await executeGet(sessionB)).result.requirements, {});
  assert.deepEqual((await executeGet(otherUser)).result.requirements, {});
});

test('tools report unavailable runtime Context without recording a successful result', async () => {
  await assert.rejects(
    updateTravelRequirementsTool.runAsync({ args: { destination: 'Goa' }, toolContext: undefined }),
    /runtime context is unavailable/i,
  );
  await assert.rejects(
    getTravelRequirementsTool.runAsync({ args: {}, toolContext: undefined }),
    /runtime context is unavailable/i,
  );
});
