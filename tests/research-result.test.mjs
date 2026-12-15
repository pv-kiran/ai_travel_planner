import assert from 'node:assert/strict';
import test from 'node:test';
import {
  activityResearchResultSchema,
  flightResearchResultSchema,
  hotelResearchResultSchema,
} from '../dist/src/schemas/research-result.schema.js';
import { activityRecordSchema, flightRecordSchema, hotelRecordSchema } from '../dist/src/schemas/travel-record.schema.js';
import { mockActivities } from '../dist/src/data/activities.js';
import { mockFlights } from '../dist/src/data/flights.js';
import { mockHotels } from '../dist/src/data/hotels.js';
import {
  toActivityResearchResult,
  toFlightResearchResult,
  toHotelResearchResult,
} from '../dist/src/services/research-result.js';

const flight = structuredClone(mockFlights[0]);
const hotel = structuredClone(mockHotels[0]);
const activity = structuredClone(mockActivities[0]);

test('record schemas accept complete records, zero values, and reject unknown or invalid fields', () => {
  assert.equal(flightRecordSchema.parse({ ...flight, price: 0, stops: 0 }).price, 0);
  assert.equal(hotelRecordSchema.parse({ ...hotel, pricePerNight: 0, rating: 0 }).rating, 0);
  assert.equal(activityRecordSchema.parse({ ...activity, pricePerPerson: 0 }).pricePerPerson, 0);
  assert.equal(flightRecordSchema.safeParse({ ...flight, extra: true }).success, false);
  assert.equal(hotelRecordSchema.safeParse({ ...hotel, rating: 5.1 }).success, false);
  assert.equal(hotelRecordSchema.safeParse({ ...hotel, amenities: ['  '] }).success, false);
  assert.equal(activityRecordSchema.safeParse({ ...activity, durationHours: 0 }).success, false);
  assert.equal(flightRecordSchema.safeParse({ ...flight, price: Infinity }).success, false);
  assert.equal(flightRecordSchema.safeParse({ ...flight, stops: 0.5 }).success, false);
  assert.equal(flightRecordSchema.safeParse({ ...flight, departureTime: '25:61' }).success, false);
});

test('domain result schemas accept success, no-results, and controlled error variants', () => {
  assert.equal(flightResearchResultSchema.parse({ status: 'success', source: 'mock_dataset', count: 1, results: [flight] }).count, 1);
  assert.deepEqual(hotelResearchResultSchema.parse({ status: 'no_results', source: 'mock_dataset', count: 0, results: [] }).results, []);
  assert.equal(activityResearchResultSchema.parse({ status: 'error', code: 'MODEL_EXECUTION_FAILED', message: 'Activity research could not be completed.' }).status, 'error');
});

test('result schemas reject inconsistent counts, duplicate IDs, invalid records, and unknown fields', () => {
  assert.equal(flightResearchResultSchema.safeParse({ status: 'success', source: 'mock_dataset', count: 2, results: [flight] }).success, false);
  assert.equal(flightResearchResultSchema.safeParse({ status: 'success', source: 'mock_dataset', count: 2, results: [flight, flight] }).success, false);
  assert.equal(flightResearchResultSchema.safeParse({ status: 'success', source: 'mock_dataset', count: 0, results: [] }).success, false);
  assert.equal(hotelResearchResultSchema.safeParse({ status: 'no_results', source: 'mock_dataset', count: 1, results: [hotel] }).success, false);
  assert.equal(activityResearchResultSchema.safeParse({ status: 'success', source: 'mock_dataset', count: 1, results: [{ ...activity, bad: true }] }).success, false);
  assert.equal(activityResearchResultSchema.safeParse({ status: 'error', code: 'UNKNOWN', message: 'x', results: [] }).success, false);
});

test('flight, hotel, and activity adapters preserve complete records and zero values independently', () => {
  const flightResult = toFlightResearchResult({ source: 'mock_dataset', count: 1, flights: [{ ...flight, price: 0, stops: 0 }] });
  const hotelResult = toHotelResearchResult({ source: 'mock_dataset', count: 1, hotels: [{ ...hotel, pricePerNight: 0, rating: 0 }] });
  const activityResult = toActivityResearchResult({ source: 'mock_dataset', count: 1, activities: [{ ...activity, pricePerPerson: 0 }] });
  assert.equal(flightResult.results[0].price, 0);
  assert.equal(hotelResult.results[0].pricePerNight, 0);
  assert.equal(activityResult.results[0].pricePerPerson, 0);
  assert.notStrictEqual(hotelResult.results[0].amenities, hotel.amenities);
});

test('adapters classify only successful empty tool responses as no_results and validate tool responses', () => {
  assert.deepEqual(toFlightResearchResult({ source: 'mock_dataset', count: 0, flights: [] }), {
    status: 'no_results', source: 'mock_dataset', count: 0, results: [],
  });
  assert.throws(() => toHotelResearchResult({ source: 'mock_dataset', count: 2, hotels: [hotel] }));
  assert.throws(() => toActivityResearchResult({ source: 'mock_dataset', count: 1, activities: [{ ...activity, id: '' }] }));
  assert.throws(() => toFlightResearchResult({ source: 'mock_dataset', count: 1, flights: [flight, flight] }));
});

test('adapters do not mutate or share record arrays with tool responses', () => {
  const source = { source: 'mock_dataset', count: 1, hotels: [hotel] };
  const before = structuredClone(source);
  const result = toHotelResearchResult(source);
  assert.deepEqual(source, before);
  assert.notStrictEqual(result.results, source.hotels);
  assert.notStrictEqual(result.results[0], source.hotels[0]);
  result.results[0].amenities.push('local mutation');
  assert.ok(!source.hotels[0].amenities.includes('local mutation'));
});
