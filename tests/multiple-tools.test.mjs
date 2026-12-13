import assert from 'node:assert/strict';
import test from 'node:test';
import { activitySearchTool } from '../dist/src/tools/activity-search.tool.js';
import { flightSearchTool } from '../dist/src/tools/flight-search.tool.js';
import { hotelSearchTool } from '../dist/src/tools/hotel-search.tool.js';
import { searchActivities } from '../dist/src/services/activity-search.js';
import { searchHotels } from '../dist/src/services/hotel-search.js';

const runHotelTool = (args) => hotelSearchTool.runAsync({ args });
const runActivityTool = (args) => activitySearchTool.runAsync({ args });
const ids = (records) => records.map(({ id }) => id);

test('hotel tool returns a structured response consistent with hotel search', async () => {
  const result = await runHotelTool({ city: 'Goa' });

  assert.equal(result.source, 'mock_dataset');
  assert.equal(result.count, result.hotels.length);
  assert.deepEqual(ids(result.hotels), ids(searchHotels({ city: 'Goa' })));
});

test('hotel tool filters by nightly price, rating, and all requested amenities', async () => {
  const affordable = await runHotelTool({ city: 'Goa', maxPricePerNight: 3000 });
  const rated = await runHotelTool({
    city: 'Goa',
    minRating: 4,
    amenities: ['Wi-Fi'],
  });
  const combined = await runHotelTool({
    city: 'Goa',
    maxPricePerNight: 6500,
    minRating: 4,
    amenities: ['Wi-Fi', 'Pool'],
  });

  assert.deepEqual(ids(affordable.hotels), ['HT-GOA-001']);
  assert.deepEqual(ids(rated.hotels), ['HT-GOA-003', 'HT-GOA-004']);
  assert.deepEqual(ids(combined.hotels), ['HT-GOA-003']);
});

test('hotel tool returns an empty structured response for unknown cities', async () => {
  assert.deepEqual(await runHotelTool({ city: 'London' }), {
    source: 'mock_dataset',
    count: 0,
    hotels: [],
  });
});

test('hotel tool rejects invalid arguments at the ADK execution boundary', async () => {
  for (const args of [
    { city: 'Goa', maxPricePerNight: -1 },
    { city: 'Goa', minRating: 5.1 },
    { city: 'Goa', amenities: 'Wi-Fi' },
    { city: 'Goa', maxPricePerNight: '3000' },
    { city: 'Goa', unexpected: true },
  ]) {
    await assert.rejects(
      runHotelTool(args),
      /Error in tool 'search_hotels'/,
    );
  }
});

test('activity tool returns a structured response consistent with activity search', async () => {
  const result = await runActivityTool({ city: 'Goa' });

  assert.equal(result.source, 'mock_dataset');
  assert.equal(result.count, result.activities.length);
  assert.deepEqual(ids(result.activities), ids(searchActivities({ city: 'Goa' })));
});

test('activity tool applies price, category, and duration filters', async () => {
  const free = await runActivityTool({ city: 'Goa', maxPricePerPerson: 0 });
  const filtered = await runActivityTool({
    city: 'Goa',
    maxPricePerPerson: 1500,
    category: 'Adventure',
    maxDurationHours: 2,
  });
  const combined = await runActivityTool({
    city: 'Goa',
    maxPricePerPerson: 1500,
    maxDurationHours: 2,
  });

  assert.deepEqual(ids(free.activities), ['AC-GOA-001']);
  assert.deepEqual(ids(filtered.activities), ['AC-GOA-004']);
  assert.ok(
    combined.activities.every(
      (activity) => activity.pricePerPerson <= 1500 && activity.durationHours <= 2,
    ),
  );
});

test('activity duration refinement accepts positive decimals and rejects invalid values', async () => {
  const decimal = await runActivityTool({ city: 'Goa', maxDurationHours: 2.5 });
  const omitted = await runActivityTool({ city: 'Goa' });

  assert.ok(decimal.activities.length > 0);
  assert.ok(decimal.activities.every((activity) => activity.durationHours <= 2.5));
  assert.equal(omitted.count, omitted.activities.length);

  for (const maxDurationHours of [0, -1, '2']) {
    await assert.rejects(
      runActivityTool({ city: 'Goa', maxDurationHours }),
      /Error in tool 'search_activities'/,
    );
  }
});

test('activity tool returns an empty structured response for unmatched searches', async () => {
  assert.deepEqual(await runActivityTool({ city: 'Goa', category: 'Space Travel' }), {
    source: 'mock_dataset',
    count: 0,
    activities: [],
  });
});

test('activity tool rejects invalid arguments at the ADK execution boundary', async () => {
  for (const args of [
    { city: ' ', maxPricePerPerson: 0 },
    { city: 'Goa', maxPricePerPerson: '0' },
    { city: 'Goa', maxDurationHours: 0 },
    { city: 'Goa', category: ' ' },
    { city: 'Goa', surprise: true },
  ]) {
    await assert.rejects(
      runActivityTool(args),
      /Error in tool 'search_activities'/,
    );
  }
});

test('all three ADK-generated declarations omit unsupported exclusiveMinimum', () => {
  const declarations = [
    flightSearchTool._getDeclaration(),
    hotelSearchTool._getDeclaration(),
    activitySearchTool._getDeclaration(),
  ];

  assert.deepEqual(declarations.map(({ name }) => name), [
    'search_flights',
    'search_hotels',
    'search_activities',
  ]);
  for (const declaration of declarations) {
    assert.doesNotMatch(JSON.stringify(declaration), /exclusiveMinimum/);
  }
});

test('hotel and activity declarations include useful unit and filter descriptions', () => {
  const hotelDeclaration = hotelSearchTool._getDeclaration();
  const activityDeclaration = activitySearchTool._getDeclaration();

  assert.match(hotelDeclaration.description, /INR per room per night/i);
  assert.match(hotelDeclaration.parameters.properties.amenities.description, /every listed amenity/i);
  assert.match(activityDeclaration.description, /INR per person/i);
  assert.match(activityDeclaration.parameters.properties.maxPricePerPerson.description, /0 to find free/i);
  assert.match(activityDeclaration.parameters.properties.maxDurationHours.description, /hours/i);
});
