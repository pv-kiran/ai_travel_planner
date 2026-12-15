import assert from 'node:assert/strict';
import test from 'node:test';
import { mockActivities } from '../dist/src/data/activities.js';
import { mockFlights } from '../dist/src/data/flights.js';
import { mockHotels } from '../dist/src/data/hotels.js';
import { toActivityResearchResult, toFlightResearchResult, toHotelResearchResult } from '../dist/src/services/research-result.js';
import { aggregateTravelResearch } from '../dist/src/services/research-aggregation.js';
import { travelResearchResultSchema } from '../dist/src/schemas/travel-research.schema.js';
import { prepareResearchInputs } from '../dist/src/workflows/research-preparation.nodes.js';

const requirements = {
  departure: 'Kochi', destination: 'Goa', totalBudget: 25000, travellers: 2, durationDays: 3,
};
const prep = prepareResearchInputs(requirements);
const flights = toFlightResearchResult({ source: 'mock_dataset', count: 1, flights: [mockFlights[0]] });
const hotels = toHotelResearchResult({ source: 'mock_dataset', count: 1, hotels: [mockHotels[0]] });
const activities = toActivityResearchResult({ source: 'mock_dataset', count: 1, activities: [mockActivities[0]] });
const emptyFlight = toFlightResearchResult({ source: 'mock_dataset', count: 0, flights: [] });
const error = (domain) => ({
  status: 'error', code: 'TOOL_EXECUTION_FAILED', message: `${domain} research could not be completed.`,
});
const joined = (overrides = {}) => ({
  prepare_research_inputs: prep,
  research_flights: flights,
  research_hotels: hotels,
  research_activities: activities,
  ...overrides,
});

test('aggregation derives success when all searches complete, including no-results outcomes', () => {
  const result = aggregateTravelResearch(joined({
    research_flights: emptyFlight,
    research_hotels: toHotelResearchResult({ source: 'mock_dataset', count: 0, hotels: [] }),
    research_activities: toActivityResearchResult({ source: 'mock_dataset', count: 0, activities: [] }),
  }));
  assert.equal(result.status, 'success');
  assert.equal(result.flights.status, 'no_results');
  assert.equal(result.hotels.status, 'no_results');
  assert.equal(result.activities.status, 'no_results');
});

test('aggregation derives partial_failure or error from failed branch count and preserves other outcomes', () => {
  const cases = [
    [[error('flight'), hotels, activities], 'partial_failure'],
    [[error('flight'), error('hotel'), activities], 'partial_failure'],
    [[error('flight'), error('hotel'), error('activity')], 'error'],
    [[emptyFlight, error('hotel'), activities], 'partial_failure'],
  ];
  for (const [[flight, hotel, activity], status] of cases) {
    const output = aggregateTravelResearch(joined({
      research_flights: flight, research_hotels: hotel, research_activities: activity,
    }));
    assert.equal(output.status, status);
    assert.deepEqual([output.flights, output.hotels, output.activities], [flight, hotel, activity]);
  }
});

test('aggregation rejects missing, malformed, and inconsistent branch contracts', () => {
  const missing = joined();
  delete missing.research_hotels;
  assert.throws(() => aggregateTravelResearch(missing));
  assert.throws(() => aggregateTravelResearch(joined({ research_flights: { status: 'no_results', source: 'mock_dataset', count: 1, results: [] } })));
  assert.equal(travelResearchResultSchema.safeParse({
    status: 'success', requirements: prep.requirements, flights: error('flight'), hotels, activities,
  }).success, false);
});

test('aggregation preserves full authoritative records and does not mutate branch data', () => {
  const before = structuredClone(joined());
  const result = aggregateTravelResearch(joined());
  assert.deepEqual(result.flights.results, [mockFlights[0]]);
  assert.deepEqual(result.hotels.results, [mockHotels[0]]);
  assert.deepEqual(result.activities.results, [mockActivities[0]]);
  assert.deepEqual(joined(), before);
  assert.notStrictEqual(result.flights.results, flights.results);
  assert.notStrictEqual(result.flights.results[0], flights.results[0]);
});
