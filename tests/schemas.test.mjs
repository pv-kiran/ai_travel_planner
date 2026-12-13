import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activitySearchSchema } from '../dist/src/schemas/activity-search.schema.js';
import { flightSearchSchema } from '../dist/src/schemas/flight-search.schema.js';
import { hotelSearchSchema } from '../dist/src/schemas/hotel-search.schema.js';
import { searchActivities } from '../dist/src/services/activity-search.js';
import { searchFlights } from '../dist/src/services/flight-search.js';
import { searchHotels } from '../dist/src/services/hotel-search.js';

const ids = (records) => records.map((record) => record.id);

test('flight schema accepts valid required and optional values and trims strings', () => {
  assert.deepEqual(
    flightSearchSchema.parse({
      from: ' Kochi ',
      to: ' Atlantis ',
      maxPrice: 0,
      maxStops: 0,
    }),
    { from: 'Kochi', to: 'Atlantis', maxPrice: 0, maxStops: 0 },
  );
});

test('hotel schema accepts boundary ratings and trims city and amenities', () => {
  assert.deepEqual(
    hotelSearchSchema.parse({
      city: ' Goa ',
      maxPricePerNight: 0,
      minRating: 0,
      amenities: [' Wi-Fi ', ' Pool '],
    }),
    { city: 'Goa', maxPricePerNight: 0, minRating: 0, amenities: ['Wi-Fi', 'Pool'] },
  );
  assert.equal(hotelSearchSchema.parse({ city: 'Goa', minRating: 5 }).minRating, 5);
});

test('activity schema accepts valid optional filters and trims text', () => {
  assert.deepEqual(
    activitySearchSchema.parse({
      city: ' Bengaluru ',
      maxPricePerPerson: 0,
      category: ' Food ',
      maxDurationHours: 0.5,
    }),
    { city: 'Bengaluru', maxPricePerPerson: 0, category: 'Food', maxDurationHours: 0.5 },
  );
});

test('all schemas require their required fields', () => {
  assert.equal(flightSearchSchema.safeParse({}).success, false);
  assert.equal(hotelSearchSchema.safeParse({}).success, false);
  assert.equal(activitySearchSchema.safeParse({}).success, false);
  assert.equal(flightSearchSchema.safeParse({ from: 'Kochi' }).success, false);
});

test('schemas accept unknown destination names for the search layer to resolve', () => {
  assert.equal(flightSearchSchema.parse({ from: 'Kochi', to: 'Atlantis' }).to, 'Atlantis');
  assert.equal(hotelSearchSchema.parse({ city: 'Atlantis' }).city, 'Atlantis');
  assert.equal(activitySearchSchema.parse({ city: 'Atlantis' }).city, 'Atlantis');
});

test('required and optional strings reject empty or whitespace-only values', () => {
  assert.equal(flightSearchSchema.safeParse({ from: '  ', to: 'Goa' }).success, false);
  assert.equal(flightSearchSchema.safeParse({ from: 'Kochi', to: '' }).success, false);
  assert.equal(hotelSearchSchema.safeParse({ city: '   ' }).success, false);
  assert.equal(activitySearchSchema.safeParse({ city: 'Goa', category: '  ' }).success, false);
});

test('schemas reject incorrect argument types and numeric strings without coercion', () => {
  assert.equal(flightSearchSchema.safeParse({ from: 5, to: 'Goa' }).success, false);
  assert.equal(flightSearchSchema.safeParse({ from: 'Kochi', to: 'Goa', maxPrice: '10' }).success, false);
  assert.equal(flightSearchSchema.safeParse({ from: 'Kochi', to: 'Goa', maxStops: '0' }).success, false);
  assert.equal(hotelSearchSchema.safeParse({ city: 'Goa', minRating: '4' }).success, false);
  assert.equal(hotelSearchSchema.safeParse({ city: 'Goa', amenities: 'Pool' }).success, false);
  assert.equal(activitySearchSchema.safeParse({ city: 'Goa', maxDurationHours: '2' }).success, false);
});

test('schemas reject negative prices and fractional or negative stop counts', () => {
  assert.equal(flightSearchSchema.safeParse({ from: 'Kochi', to: 'Goa', maxPrice: -1 }).success, false);
  assert.equal(flightSearchSchema.safeParse({ from: 'Kochi', to: 'Goa', maxStops: -1 }).success, false);
  assert.equal(flightSearchSchema.safeParse({ from: 'Kochi', to: 'Goa', maxStops: 0.5 }).success, false);
  assert.equal(hotelSearchSchema.safeParse({ city: 'Goa', maxPricePerNight: -1 }).success, false);
  assert.equal(activitySearchSchema.safeParse({ city: 'Goa', maxPricePerPerson: -1 }).success, false);
});

test('hotel ratings must be within the inclusive 0 to 5 range', () => {
  assert.equal(hotelSearchSchema.safeParse({ city: 'Goa', minRating: 0 }).success, true);
  assert.equal(hotelSearchSchema.safeParse({ city: 'Goa', minRating: 5 }).success, true);
  assert.equal(hotelSearchSchema.safeParse({ city: 'Goa', minRating: -0.1 }).success, false);
  assert.equal(hotelSearchSchema.safeParse({ city: 'Goa', minRating: 5.1 }).success, false);
});

test('activity maximum duration must be positive', () => {
  assert.equal(activitySearchSchema.safeParse({ city: 'Goa', maxDurationHours: 0 }).success, false);
  assert.equal(activitySearchSchema.safeParse({ city: 'Goa', maxDurationHours: -1 }).success, false);
  assert.equal(activitySearchSchema.safeParse({ city: 'Goa', maxDurationHours: 1 }).success, true);
});

test('optional filters may be omitted without adding defaults', () => {
  assert.deepEqual(flightSearchSchema.parse({ from: 'Kochi', to: 'Goa' }), {
    from: 'Kochi',
    to: 'Goa',
  });
  assert.deepEqual(hotelSearchSchema.parse({ city: 'Goa' }), { city: 'Goa' });
  assert.deepEqual(activitySearchSchema.parse({ city: 'Goa' }), { city: 'Goa' });
});

test('hotel amenities must be an array of non-empty trimmed strings', () => {
  assert.equal(hotelSearchSchema.safeParse({ city: 'Goa', amenities: [1] }).success, false);
  assert.equal(hotelSearchSchema.safeParse({ city: 'Goa', amenities: [''] }).success, false);
  assert.equal(hotelSearchSchema.safeParse({ city: 'Goa', amenities: ['   '] }).success, false);
  assert.deepEqual(hotelSearchSchema.parse({ city: 'Goa', amenities: [] }).amenities, []);
});

test('strict schemas reject unknown object properties', () => {
  assert.equal(flightSearchSchema.safeParse({ from: 'Kochi', to: 'Goa', airline: 'Coastal Air' }).success, false);
  assert.equal(hotelSearchSchema.safeParse({ city: 'Goa', maxRating: 5 }).success, false);
  assert.equal(activitySearchSchema.safeParse({ city: 'Goa', minDurationHours: 1 }).success, false);
});

test('parse throws while safeParse returns a failure result', () => {
  assert.throws(() => flightSearchSchema.parse({ from: ' ', to: 'Goa' }), { name: 'ZodError' });
  const result = flightSearchSchema.safeParse({ from: ' ', to: 'Goa' });
  assert.equal(result.success, false);
  if (!result.success) assert.ok(result.error.issues.length > 0);
});

test('validated schema outputs can be passed to the existing search functions', () => {
  const flights = flightSearchSchema.parse({ from: 'Kochi', to: 'Goa', maxStops: 0 });
  const hotels = hotelSearchSchema.parse({ city: 'Goa', amenities: ['Pool'] });
  const activities = activitySearchSchema.parse({ city: 'Delhi', maxPricePerPerson: 0 });

  assert.deepEqual(ids(searchFlights(flights)), [
    'FL-KOC-GOA-001',
    'FL-KOC-GOA-002',
    'FL-KOC-GOA-005',
  ]);
  assert.deepEqual(ids(searchHotels(hotels)), ['HT-GOA-002', 'HT-GOA-003', 'HT-GOA-004']);
  assert.deepEqual(ids(searchActivities(activities)), ['AC-DEL-001']);
});

test('a validation boundary does not pass invalid input to the search function', () => {
  let searchWasCalled = false;
  const observedSearch = (input) => {
    searchWasCalled = true;
    return searchFlights(input);
  };
  const parsed = flightSearchSchema.safeParse({ from: ' ', to: 'Goa' });

  const results = parsed.success ? observedSearch(parsed.data) : parsed;

  assert.equal(results.success, false);
  assert.equal(searchWasCalled, false);
});
