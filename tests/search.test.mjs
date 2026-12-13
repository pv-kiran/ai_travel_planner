import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mockActivities } from '../dist/src/data/activities.js';
import { mockFlights } from '../dist/src/data/flights.js';
import { mockHotels } from '../dist/src/data/hotels.js';
import { searchActivities } from '../dist/src/services/activity-search.js';
import { searchFlights } from '../dist/src/services/flight-search.js';
import { searchHotels } from '../dist/src/services/hotel-search.js';

const ids = (records) => records.map((record) => record.id);

function assertSorted(records, priceField) {
  for (let index = 1; index < records.length; index += 1) {
    const previous = records[index - 1];
    const current = records[index];
    assert.ok(previous[priceField] <= current[priceField]);
    if (previous[priceField] === current[priceField]) {
      assert.ok(previous.id <= current.id);
    }
  }
}

test('searchFlights matches route case-insensitively and trims input', () => {
  const result = searchFlights({ from: '  kOcHi ', to: ' gOa  ' });
  assert.equal(result.length, 5);
  assertSorted(result, 'price');
});

test('searchFlights applies price and direct-flight filters, including inclusive and zero boundaries', () => {
  assert.deepEqual(ids(searchFlights({ from: 'Kochi', to: 'Goa', maxPrice: 4200 })), [
    'FL-KOC-GOA-004',
    'FL-KOC-GOA-003',
    'FL-KOC-GOA-001',
  ]);
  assert.deepEqual(ids(searchFlights({ from: 'Kochi', to: 'Goa', maxStops: 0 })), [
    'FL-KOC-GOA-001',
    'FL-KOC-GOA-002',
    'FL-KOC-GOA-005',
  ]);
  assert.deepEqual(
    ids(searchFlights({ from: 'Kochi', to: 'Goa', maxPrice: 4200, maxStops: 0 })),
    ['FL-KOC-GOA-001'],
  );
});

test('searchFlights returns empty results for unknown routes', () => {
  assert.deepEqual(searchFlights({ from: 'Kochi', to: 'Atlantis' }), []);
});

test('searchHotels matches city case-insensitively and trims input when filters are omitted', () => {
  const result = searchHotels({ city: '  gOA ' });
  assert.equal(result.length, 4);
  assertSorted(result, 'pricePerNight');
});

test('searchHotels applies inclusive price, minimum rating, and all requested amenities', () => {
  assert.deepEqual(
    ids(searchHotels({ city: 'Goa', maxPricePerNight: 3200 })),
    ['HT-GOA-001', 'HT-GOA-002'],
  );
  assert.deepEqual(
    ids(searchHotels({ city: 'Goa', minRating: 4.4 })),
    ['HT-GOA-003', 'HT-GOA-004'],
  );
  assert.deepEqual(
    ids(
      searchHotels({
        city: 'goa',
        maxPricePerNight: 5900,
        minRating: 4.4,
        amenities: [' wi-fi ', 'POOL'],
      }),
    ),
    ['HT-GOA-003'],
  );
  assert.deepEqual(searchHotels({ city: 'Goa', amenities: ['Wi-Fi', 'Yoga studio'] }), []);
});

test('searchHotels returns empty results for an unknown city', () => {
  assert.deepEqual(searchHotels({ city: 'Atlantis' }), []);
});

test('searchActivities matches city and category case-insensitively and trims input', () => {
  assert.deepEqual(
    ids(searchActivities({ city: '  bENGALURU ', category: ' food ' })),
    ['AC-BLR-003'],
  );
});

test('searchActivities supports a zero budget and inclusive price and duration boundaries', () => {
  assert.deepEqual(
    ids(searchActivities({ city: 'Delhi', maxPricePerPerson: 0 })),
    ['AC-DEL-001'],
  );
  assert.deepEqual(
    ids(searchActivities({ city: 'Goa', maxPricePerPerson: 1400 })),
    ['AC-GOA-001', 'AC-GOA-002', 'AC-GOA-004', 'AC-GOA-003'],
  );
  assert.deepEqual(
    ids(searchActivities({ city: 'Goa', maxDurationHours: 2 })),
    ['AC-GOA-001', 'AC-GOA-004'],
  );
});

test('searchActivities combines optional filters and returns empty results for unknown locations', () => {
  assert.deepEqual(
    ids(
      searchActivities({
        city: 'Goa',
        maxPricePerPerson: 1400,
        category: 'Nature',
        maxDurationHours: 4,
      }),
    ),
    ['AC-GOA-003'],
  );
  assert.deepEqual(searchActivities({ city: 'Atlantis' }), []);
});

test('repeated searches return identical sorted results without mutating the datasets', () => {
  const before = structuredClone({ mockFlights, mockHotels, mockActivities });
  const flightSearch = { from: 'Kochi', to: 'Delhi', maxStops: 1 };
  const hotelSearch = { city: 'Delhi', minRating: 4 };
  const activitySearch = { city: 'Bengaluru', maxPricePerPerson: 1000 };

  const first = {
    flights: searchFlights(flightSearch),
    hotels: searchHotels(hotelSearch),
    activities: searchActivities(activitySearch),
  };
  const second = {
    flights: searchFlights(flightSearch),
    hotels: searchHotels(hotelSearch),
    activities: searchActivities(activitySearch),
  };

  assert.deepEqual(second, first);
  assert.deepEqual({ mockFlights, mockHotels, mockActivities }, before);
});
