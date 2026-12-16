import test from 'node:test';
import assert from 'node:assert/strict';
import { mockActivities } from '../dist/src/data/activities.js';
import { mockFlights } from '../dist/src/data/flights.js';
import { mockHotels } from '../dist/src/data/hotels.js';
import { budgetCalculationResultSchema } from '../dist/src/schemas/budget-calculation.schema.js';
import { itinerarySelectionSchema } from '../dist/src/schemas/itinerary-selection.schema.js';
import { calculateTravelBudget, BudgetCalculationError } from '../dist/src/services/budget-calculator.js';
import { travelResearchResultSchema } from '../dist/src/schemas/travel-research.schema.js';
import { toActivityResearchResult, toFlightResearchResult, toHotelResearchResult } from '../dist/src/services/research-result.js';

const requirements = {
  departure: 'Kochi', destination: 'Goa', totalBudget: 25000, travellers: 2, durationDays: 3,
};

function research(overrides = {}) {
  const result = {
    status: 'success', requirements,
    flights: toFlightResearchResult({ source: 'mock_dataset', count: 1, flights: [mockFlights[0]] }),
    hotels: toHotelResearchResult({ source: 'mock_dataset', count: 1, hotels: [mockHotels[0]] }),
    activities: toActivityResearchResult({ source: 'mock_dataset', count: 1, activities: [mockActivities[0]] }),
    ...overrides,
  };
  if (overrides.status === undefined) {
    const errors = [result.flights, result.hotels, result.activities].filter((branch) => branch.status === 'error').length;
    result.status = errors === 0 ? 'success' : errors === 3 ? 'error' : 'partial_failure';
  }
  return travelResearchResultSchema.parse(result);
}

const selection = { flightId: 'FL-KOC-GOA-001', hotelId: 'HT-GOA-001', activityIds: ['AC-GOA-001'] };

function expectCode(code) {
  return (error) => error instanceof BudgetCalculationError && error.code === code;
}

test('reference trip calculates the documented INR breakdown', () => {
  assert.deepEqual(calculateTravelBudget(research(), selection), {
    currency: 'INR',
    quantities: { travellers: 2, rooms: 1, nights: 2 },
    totalBudget: 25000,
    breakdown: { flights: 8400, accommodation: 3600, activities: 0 },
    totalCost: 12000,
    remainingBudget: 13000,
    isWithinBudget: true,
  });
});

test('charges flights and activities per traveller and rooms at two travellers each', () => {
  const trip = research({
    requirements: { ...requirements, travellers: 3, durationDays: 4 },
    activities: toActivityResearchResult({ source: 'mock_dataset', count: 2, activities: [mockActivities[1], mockActivities[3]] }),
  });
  const result = calculateTravelBudget(trip, {
    flightId: 'FL-KOC-GOA-001', hotelId: 'HT-GOA-001', activityIds: ['AC-GOA-002', 'AC-GOA-004'],
  });
  assert.deepEqual(result.quantities, { travellers: 3, rooms: 2, nights: 3 });
  assert.equal(result.breakdown.flights, 12600);
  assert.equal(result.breakdown.accommodation, 10800);
  assert.equal(result.breakdown.activities, 4350);
});

test('charges a one-traveller flight and selected activity once', () => {
  const trip = research({
    requirements: { ...requirements, travellers: 1, durationDays: 1 },
    activities: toActivityResearchResult({ source: 'mock_dataset', count: 1, activities: [mockActivities[1]] }),
  });
  const result = calculateTravelBudget(trip, {
    flightId: selection.flightId, hotelId: null, activityIds: ['AC-GOA-002'],
  });
  assert.equal(result.breakdown.flights, 4200);
  assert.equal(result.breakdown.activities, 350);
});

test('supports empty activity selection and one-day trips without a hotel', () => {
  const trip = research({ requirements: { ...requirements, durationDays: 1 } });
  const result = calculateTravelBudget(trip, { flightId: selection.flightId, hotelId: null, activityIds: [] });
  assert.deepEqual(result.quantities, { travellers: 2, rooms: 0, nights: 0 });
  assert.equal(result.breakdown.accommodation, 0);
  assert.equal(result.breakdown.activities, 0);
});

test('treats exact budget and over-budget totals as valid outcomes', () => {
  const exact = research({ requirements: { ...requirements, totalBudget: 12000 } });
  assert.equal(calculateTravelBudget(exact, selection).isWithinBudget, true);
  const over = calculateTravelBudget(research({ requirements: { ...requirements, totalBudget: 10000 } }), selection);
  assert.equal(over.remainingBudget, -2000);
  assert.equal(over.isWithinBudget, false);
});

test('validates strict selection and output contracts', () => {
  assert.equal(itinerarySelectionSchema.safeParse({ ...selection, price: 1 }).success, false);
  assert.equal(itinerarySelectionSchema.safeParse({ ...selection, activityIds: [...selection.activityIds, ...selection.activityIds] }).success, false);
  assert.equal(budgetCalculationResultSchema.safeParse({ currency: 'INR' }).success, false);
  assert.equal(itinerarySelectionSchema.safeParse({ flightId: '', hotelId: null, activityIds: [] }).success, false);
  assert.throws(() => calculateTravelBudget(research(), { ...selection, totalCost: 12 }), expectCode('INVALID_SELECTION'));
});

test('output schema rejects inconsistent room, total, balance, and budget fields', () => {
  const valid = calculateTravelBudget(research(), selection);
  assert.equal(budgetCalculationResultSchema.safeParse(valid).success, true);
  assert.equal(budgetCalculationResultSchema.safeParse({ ...valid, quantities: { ...valid.quantities, rooms: 2 } }).success, false);
  assert.equal(budgetCalculationResultSchema.safeParse({ ...valid, totalCost: 1 }).success, false);
  assert.equal(budgetCalculationResultSchema.safeParse({ ...valid, remainingBudget: 1 }).success, false);
  assert.equal(budgetCalculationResultSchema.safeParse({ ...valid, isWithinBudget: false }).success, false);
});

test('resolves selections only from current successful research branches', () => {
  assert.throws(() => calculateTravelBudget(research({ flights: { status: 'no_results', source: 'mock_dataset', count: 0, results: [] } }), selection), expectCode('RESEARCH_DATA_UNAVAILABLE'));
  assert.throws(() => calculateTravelBudget(research({ hotels: { status: 'error', code: 'TOOL_EXECUTION_FAILED', message: 'Hotel research failed.' } }), selection), expectCode('RESEARCH_DATA_UNAVAILABLE'));
  assert.throws(() => calculateTravelBudget(research({ activities: { status: 'error', code: 'TOOL_EXECUTION_FAILED', message: 'Activity research failed.' } }), selection), expectCode('RESEARCH_DATA_UNAVAILABLE'));
});

test('one-day trip does not need hotel research and rejects a selected hotel', () => {
  const trip = research({
    requirements: { ...requirements, durationDays: 1 },
    hotels: { status: 'error', code: 'TOOL_EXECUTION_FAILED', message: 'Unavailable.' },
  });
  assert.equal(calculateTravelBudget(trip, { ...selection, hotelId: null, activityIds: [] }).breakdown.accommodation, 0);
  assert.throws(() => calculateTravelBudget(trip, selection), expectCode('INVALID_SELECTION'));
});

test('unknown IDs, original-dataset-only IDs, and cross-domain IDs are rejected', () => {
  assert.throws(() => calculateTravelBudget(research(), { ...selection, flightId: 'missing' }), expectCode('INVALID_SELECTION'));
  assert.throws(() => calculateTravelBudget(research(), { ...selection, hotelId: 'HT-GOA-002' }), expectCode('INVALID_SELECTION'));
  assert.throws(() => calculateTravelBudget(research(), { ...selection, activityIds: ['HT-GOA-001'] }), expectCode('INVALID_SELECTION'));
});

test('rejects malformed research contracts instead of calculating zero expenses', () => {
  assert.throws(() => calculateTravelBudget({ status: 'success' }, selection), expectCode('INVALID_RESEARCH_RESULT'));
  assert.throws(() => calculateTravelBudget(research(), { flightId: selection.flightId }), expectCode('INVALID_SELECTION'));
});

test('rejects decimal, negative, unsafe, and overflowing monetary values', () => {
  const fractional = structuredClone(mockFlights[0]); fractional.price = 1.5;
  const fractionalTrip = research({ flights: toFlightResearchResult({ source: 'mock_dataset', count: 1, flights: [fractional] }) });
  assert.throws(() => calculateTravelBudget(fractionalTrip, selection), expectCode('UNSUPPORTED_AMOUNT'));

  const negative = structuredClone(mockFlights[0]); negative.price = -1;
  const negativeTrip = research();
  negativeTrip.flights.results[0] = negative;
  assert.throws(() => calculateTravelBudget(negativeTrip, selection), expectCode('INVALID_RESEARCH_RESULT'));

  const unsafeBudgetTrip = research({ requirements: { ...requirements, totalBudget: Number.MAX_SAFE_INTEGER + 1 } });
  assert.throws(() => calculateTravelBudget(unsafeBudgetTrip, selection), expectCode('UNSAFE_CALCULATION'));

  const largeFlight = structuredClone(mockFlights[0]); largeFlight.price = Number.MAX_SAFE_INTEGER;
  const overflowTrip = research({ flights: toFlightResearchResult({ source: 'mock_dataset', count: 1, flights: [largeFlight] }) });
  assert.throws(() => calculateTravelBudget(overflowTrip, selection), expectCode('UNSAFE_CALCULATION'));
});

test('rejects unsafe addition across individually valid expense categories', () => {
  const flight = structuredClone(mockFlights[0]); flight.price = 4_600_000_000_000_000;
  const hotel = structuredClone(mockHotels[0]); hotel.pricePerNight = 4_600_000_000_000_000;
  const trip = research({
    requirements: { ...requirements, travellers: 1, durationDays: 2, totalBudget: Number.MAX_SAFE_INTEGER },
    flights: toFlightResearchResult({ source: 'mock_dataset', count: 1, flights: [flight] }),
    hotels: toHotelResearchResult({ source: 'mock_dataset', count: 1, hotels: [hotel] }),
    activities: { status: 'no_results', source: 'mock_dataset', count: 0, results: [] },
  });
  assert.throws(() => calculateTravelBudget(trip, { flightId: flight.id, hotelId: hotel.id, activityIds: [] }), expectCode('UNSAFE_CALCULATION'));
});

test('rejects unsafe quantities and fractional trip budgets', () => {
  const unsafeQuantity = research();
  unsafeQuantity.requirements.travellers = Number.MAX_SAFE_INTEGER + 1;
  assert.throws(() => calculateTravelBudget(unsafeQuantity, selection), expectCode('UNSAFE_CALCULATION'));
  assert.throws(() => calculateTravelBudget(research({ requirements: { ...requirements, totalBudget: 10.25 } }), selection), expectCode('UNSUPPORTED_AMOUNT'));
});

test('does not mutate inputs, returns independent output, and is deterministic', () => {
  const trip = research();
  const chosen = structuredClone(selection);
  const tripBefore = structuredClone(trip);
  const selectionBefore = structuredClone(chosen);
  const first = calculateTravelBudget(trip, chosen);
  const second = calculateTravelBudget(trip, chosen);
  assert.deepEqual(first, second);
  assert.deepEqual(trip, tripBefore);
  assert.deepEqual(chosen, selectionBefore);
  assert.notStrictEqual(first, second);
  assert.notStrictEqual(first.breakdown, second.breakdown);
});

test('allows empty activity selection when activity research has no results or failed', () => {
  const noResults = research({ activities: { status: 'no_results', source: 'mock_dataset', count: 0, results: [] } });
  assert.equal(calculateTravelBudget(noResults, { ...selection, activityIds: [] }).breakdown.activities, 0);
  const failed = research({ activities: { status: 'error', code: 'TOOL_EXECUTION_FAILED', message: 'Unavailable.' } });
  assert.equal(calculateTravelBudget(failed, { ...selection, activityIds: [] }).breakdown.activities, 0);
});

test('allows a partial aggregate when every selected required record is available', () => {
  const partial = research({
    status: 'partial_failure',
    activities: { status: 'error', code: 'TOOL_EXECUTION_FAILED', message: 'Activity research failed.' },
  });
  const result = calculateTravelBudget(partial, { ...selection, activityIds: [] });
  assert.equal(result.totalCost, 12000);
});
