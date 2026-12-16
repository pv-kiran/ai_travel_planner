import assert from 'node:assert/strict';
import test from 'node:test';
import { AgentTool, FunctionTool } from '@google/adk';
import { rootAgent } from '../dist/agent.js';
import { flightSearchTool } from '../dist/src/tools/flight-search.tool.js';
import { flightSearchSchema } from '../dist/src/schemas/flight-search.schema.js';
import { searchFlights } from '../dist/src/services/flight-search.js';

const runTool = (args) => flightSearchTool.runAsync({ args });
const ids = (records) => records.map(({ id }) => id);

test('root agent registers two state tools, plan_trip, and three specialist AgentTools', () => {
  assert.deepEqual(rootAgent.tools.map(({ name }) => name), [
    'update_travel_requirements',
    'get_travel_requirements',
    'plan_trip',
    'flight_agent',
    'hotel_agent',
    'activity_agent',
  ]);
  assert.ok(rootAgent.tools[0] instanceof FunctionTool);
  assert.ok(rootAgent.tools[1] instanceof FunctionTool);
  assert.ok(rootAgent.tools[2] instanceof FunctionTool);
  assert.ok(rootAgent.tools.slice(3).every((tool) => tool instanceof AgentTool));
  assert.ok(!rootAgent.tools.some(({ name }) => name.startsWith('search_')));
});

test('ADK tool returns the documented structured response and matching count', async () => {
  const result = await runTool({ from: 'Kochi', to: 'Goa' });

  assert.equal(result.source, 'mock_dataset');
  assert.equal(result.count, result.flights.length);
  assert.ok(result.count > 0);
  assert.deepEqual(ids(result.flights), ids(searchFlights({ from: 'Kochi', to: 'Goa' })));
});

test('ADK tool applies direct, combined and optional filters', async () => {
  const direct = await runTool({ from: 'Kochi', to: 'Goa', maxStops: 0 });
  const filtered = await runTool({ from: 'Kochi', to: 'Goa', maxStops: 0, maxPrice: 7000 });
  const omitted = await runTool({ from: 'Kochi', to: 'Goa' });

  assert.ok(direct.flights.every((flight) => flight.stops === 0));
  assert.ok(filtered.flights.every((flight) => flight.stops === 0 && flight.price <= 7000));
  assert.ok(omitted.count >= direct.count);
});

test('ADK tool returns a successful empty response for unmatched routes', async () => {
  for (const args of [
    { from: 'Kochi', to: 'Atlantis' },
    { from: 'Nowhere', to: 'Atlantis' },
    { from: 'Kochi', to: 'Goa', maxPrice: 0 },
  ]) {
    assert.deepEqual(await runTool(args), {
      source: 'mock_dataset',
      count: 0,
      flights: [],
    });
  }
});

test('ADK execution boundary rejects invalid arguments before tool execution', async () => {
  for (const args of [
    { from: ' ', to: 'Goa' },
    { from: 'Kochi', to: 'Goa', maxPrice: -1 },
    { from: 'Kochi', to: 'Goa', maxStops: 1.5 },
    { from: 'Kochi', to: 'Goa', surprise: true },
    { from: 'Kochi', to: 'Goa', maxPrice: '1000' },
    { from: 'Kochi', to: 'Goa', maxStops: '0' },
  ]) {
    await assert.rejects(runTool(args), /Error in tool 'search_flights'/);
  }
});

test('ADK schema validation prevents invalid input from reaching flight search', async () => {
  let searchWasCalled = false;
  const guardedSearch = new FunctionTool({
    name: 'guarded_search',
    description: 'Test the ADK validation boundary around flight search.',
    parameters: flightSearchSchema,
    execute: (input) => {
      searchWasCalled = true;
      return searchFlights(input);
    },
  });

  await assert.rejects(
    guardedSearch.runAsync({ args: { from: 'Kochi', to: 'Goa', maxStops: 0.5 } }),
    /Error in tool 'guarded_search'/,
  );
  assert.equal(searchWasCalled, false);
});

test('ADK tool declaration contains the model-facing name and field descriptions', () => {
  const declaration = flightSearchTool._getDeclaration();

  assert.equal(declaration.name, 'search_flights');
  assert.match(declaration.description, /fictional flight records/i);
  assert.match(declaration.parameters.properties.maxStops.description, /direct flight/i);
  assert.match(declaration.parameters.properties.maxPrice.description, /INR/i);
});
