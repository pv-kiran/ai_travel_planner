import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  partialTravelRequirementsSchema,
  travelPreferencesSchema,
  travelPreferencesUpdateSchema,
  travelRequirementsSchema,
  travelRequirementsUpdateSchema,
} from '../dist/src/schemas/travel-requirements.schema.js';
import {
  getMissingFields,
  getTravelRequirementsSummary,
  isTravelRequirementsComplete,
  mergeTravelRequirements,
} from '../dist/src/services/travel-requirements.js';

const complete = {
  departure: 'Kochi',
  destination: 'Goa',
  totalBudget: 25000,
  travellers: 2,
  durationDays: 4,
};

test('partial schema accepts an empty starting point and valid incomplete requirements', () => {
  assert.deepEqual(partialTravelRequirementsSchema.parse({}), {});
  assert.deepEqual(partialTravelRequirementsSchema.parse({ destination: ' London ' }), {
    destination: 'London',
  });
  assert.deepEqual(travelRequirementsSchema.parse({ ...complete, destination: 'London' }), {
    ...complete,
    destination: 'London',
  });
});

test('complete schema requires all five mandatory fields', () => {
  assert.deepEqual(travelRequirementsSchema.parse(complete), complete);
  assert.equal(travelRequirementsSchema.safeParse({}).success, false);
  assert.equal(travelRequirementsSchema.safeParse({ departure: 'Kochi' }).success, false);
});

test('schemas trim city names and reject empty or whitespace-only strings', () => {
  assert.deepEqual(
    travelRequirementsSchema.parse({ ...complete, departure: ' Kochi ', destination: ' Goa ' }),
    complete,
  );
  for (const field of ['departure', 'destination']) {
    assert.equal(partialTravelRequirementsSchema.safeParse({ [field]: '' }).success, false);
    assert.equal(partialTravelRequirementsSchema.safeParse({ [field]: '  ' }).success, false);
  }
  assert.equal(travelPreferencesSchema.safeParse({ activityCategory: '  ' }).success, false);
});

test('strict schemas reject unknown top-level and nested properties', () => {
  assert.equal(partialTravelRequirementsSchema.safeParse({ unexpected: true }).success, false);
  assert.equal(
    partialTravelRequirementsSchema.safeParse({ preferences: { maxBudget: 50 } }).success,
    false,
  );
  assert.equal(
    travelRequirementsUpdateSchema.safeParse({ destination: 'Goa', extra: 1 }).success,
    false,
  );
});

test('mandatory numeric fields require finite positive values and integers where specified', () => {
  for (const value of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, '1']) {
    assert.equal(travelRequirementsSchema.safeParse({ ...complete, totalBudget: value }).success, false);
  }
  for (const value of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '2']) {
    assert.equal(travelRequirementsSchema.safeParse({ ...complete, travellers: value }).success, false);
    assert.equal(travelRequirementsSchema.safeParse({ ...complete, durationDays: value }).success, false);
  }
  assert.equal(travelRequirementsSchema.safeParse({ ...complete, totalBudget: 0.01 }).success, true);
});

test('optional preferences preserve zero and validate the Phase 2 filter constraints', () => {
  const preferences = {
    maxFlightPrice: 0,
    maxFlightStops: 0,
    maxHotelPricePerNight: 0,
    minHotelRating: 0,
    hotelAmenities: [' Wi-Fi '],
    maxActivityPricePerPerson: 0,
    activityCategory: ' Food ',
    maxActivityDurationHours: 0.25,
  };
  assert.deepEqual(travelPreferencesSchema.parse(preferences), {
    ...preferences,
    hotelAmenities: ['Wi-Fi'],
    activityCategory: 'Food',
  });
  assert.equal(travelPreferencesSchema.safeParse({ maxHotelPricePerNight: -1 }).success, false);
  assert.equal(travelPreferencesSchema.safeParse({ maxFlightStops: 0.5 }).success, false);
  assert.equal(travelPreferencesSchema.safeParse({ minHotelRating: 5.1 }).success, false);
  assert.equal(travelPreferencesSchema.safeParse({ minHotelRating: -0.1 }).success, false);
  assert.equal(travelPreferencesSchema.safeParse({ maxActivityDurationHours: 0 }).success, false);
  assert.equal(travelPreferencesSchema.safeParse({ maxActivityDurationHours: -1 }).success, false);
  assert.equal(travelPreferencesSchema.safeParse({ maxFlightPrice: '100' }).success, false);
  for (const [field, value] of [
    ['maxFlightPrice', Infinity],
    ['maxFlightStops', Infinity],
    ['maxHotelPricePerNight', Infinity],
    ['minHotelRating', NaN],
    ['maxActivityPricePerPerson', Infinity],
    ['maxActivityDurationHours', Infinity],
  ]) {
    assert.equal(travelPreferencesSchema.safeParse({ [field]: value }).success, false);
  }
  assert.equal(travelPreferencesSchema.safeParse({ maxFlightPrice: NaN }).success, false);
});

test('amenities reject empty items and non-string arrays', () => {
  assert.equal(travelPreferencesSchema.safeParse({ hotelAmenities: [''] }).success, false);
  assert.equal(travelPreferencesSchema.safeParse({ hotelAmenities: ['  '] }).success, false);
  assert.equal(travelPreferencesSchema.safeParse({ hotelAmenities: [2] }).success, false);
});

test('any non-empty departure and destination are accepted independently of the datasets', () => {
  assert.equal(
    travelRequirementsSchema.safeParse({ ...complete, destination: 'London' }).success,
    true,
  );
});

test('route validation rejects same city after trimming and ignoring case', () => {
  assert.equal(partialTravelRequirementsSchema.safeParse({ departure: 'Kochi', destination: 'Goa' }).success, true);
  assert.equal(partialTravelRequirementsSchema.safeParse({ departure: 'Kochi', destination: 'Kochi' }).success, false);
  assert.equal(partialTravelRequirementsSchema.safeParse({ departure: ' KOCHI ', destination: 'kochi ' }).success, false);
  assert.equal(travelRequirementsSchema.safeParse({ ...complete, destination: ' kochi ' }).success, false);
  assert.equal(
    travelRequirementsUpdateSchema.safeParse({ departure: 'Kochi', destination: ' kochi ' }).success,
    false,
  );
});

test('updates reject null mandatory values, null preferences, and empty updates', () => {
  assert.equal(travelRequirementsUpdateSchema.safeParse({}).success, false);
  assert.equal(travelRequirementsUpdateSchema.safeParse({ destination: undefined }).success, false);
  assert.equal(travelRequirementsUpdateSchema.safeParse({ departure: null }).success, false);
  assert.equal(travelRequirementsUpdateSchema.safeParse({ preferences: null }).success, false);
  assert.equal(travelPreferencesUpdateSchema.safeParse({}).success, false);
  assert.equal(travelPreferencesUpdateSchema.safeParse({ maxFlightStops: undefined }).success, false);
  assert.equal(travelRequirementsUpdateSchema.safeParse({ preferences: {} }).success, false);
  assert.equal(
    travelRequirementsUpdateSchema.safeParse({ totalBudget: 30000, preferences: {} }).success,
    false,
  );
});

test('preference update schema permits explicit null only for clearing optional values', () => {
  assert.deepEqual(travelPreferencesUpdateSchema.parse({ maxFlightStops: null }), {
    maxFlightStops: null,
  });
  assert.equal(travelPreferencesUpdateSchema.safeParse({ maxFlightStops: -1 }).success, false);
  assert.equal(travelPreferencesUpdateSchema.safeParse({ maxActivityDurationHours: 0 }).success, false);
});

test('merge builds requirements from an empty state and collects sequential updates', () => {
  const first = mergeTravelRequirements({}, { departure: 'Kochi', destination: 'Goa' });
  const second = mergeTravelRequirements(first, { totalBudget: 30000, travellers: 2 });
  const third = mergeTravelRequirements(second, { durationDays: 5 });
  assert.deepEqual(third, { ...complete, totalBudget: 30000, durationDays: 5 });
});

test('merge updates one field while preserving other mandatory values and replaces destination', () => {
  assert.deepEqual(mergeTravelRequirements(complete, { travellers: 3 }), {
    ...complete,
    travellers: 3,
  });
  assert.deepEqual(mergeTravelRequirements(complete, { destination: 'Delhi' }), {
    ...complete,
    destination: 'Delhi',
  });
});

test('merge combines preferences, replaces arrays, and preserves zero values', () => {
  const existing = {
    ...complete,
    preferences: { maxFlightStops: 0, minHotelRating: 4, hotelAmenities: ['Wi-Fi'] },
  };
  const merged = mergeTravelRequirements(existing, {
    preferences: { hotelAmenities: ['Pool'], maxActivityPricePerPerson: 0 },
  });
  assert.deepEqual(merged.preferences, {
    maxFlightStops: 0,
    minHotelRating: 4,
    hotelAmenities: ['Pool'],
    maxActivityPricePerPerson: 0,
  });
});

test('merge clears one or many preferences and removes an empty preferences object', () => {
  const existing = {
    ...complete,
    preferences: { maxFlightStops: 0, minHotelRating: 4, hotelAmenities: ['Wi-Fi'] },
  };
  assert.deepEqual(
    mergeTravelRequirements(existing, { preferences: { minHotelRating: null } }).preferences,
    { maxFlightStops: 0, hotelAmenities: ['Wi-Fi'] },
  );
  assert.deepEqual(
    mergeTravelRequirements(existing, {
      preferences: { maxFlightStops: null, minHotelRating: null, hotelAmenities: null },
    }),
    complete,
  );
  assert.deepEqual(
    mergeTravelRequirements(complete, { preferences: { activityCategory: null } }),
    complete,
  );
});

test('omitted preference fields are preserved while explicit null clears only that field', () => {
  const existing = {
    ...complete,
    preferences: { maxFlightPrice: 5000, maxFlightStops: 0 },
  };
  assert.deepEqual(
    mergeTravelRequirements(existing, { preferences: { maxFlightPrice: null } }).preferences,
    { maxFlightStops: 0 },
  );
  assert.deepEqual(
    mergeTravelRequirements(existing, {
      preferences: { maxFlightPrice: undefined, maxFlightStops: 1 },
    }).preferences,
    { maxFlightPrice: 5000, maxFlightStops: 1 },
  );
});

test('merge rejects invalid existing state, invalid updates, and routes invalidated by a merge', () => {
  assert.throws(() => mergeTravelRequirements({ departure: 'Kochi', destination: 'Kochi' }, { totalBudget: 1 }), {
    name: 'ZodError',
  });
  assert.throws(() => mergeTravelRequirements(complete, { travellers: 0 }), { name: 'ZodError' });
  assert.throws(() => mergeTravelRequirements(complete, { destination: ' kochi ' }), {
    name: 'ZodError',
  });
});

test('failed merge leaves existing and update objects and nested arrays untouched', () => {
  const existing = {
    ...complete,
    preferences: { hotelAmenities: ['Wi-Fi'], maxFlightStops: 0 },
  };
  const update = { preferences: { hotelAmenities: ['Pool'] }, travellers: 0 };
  const existingBefore = structuredClone(existing);
  const updateBefore = structuredClone(update);
  assert.throws(() => mergeTravelRequirements(existing, update), { name: 'ZodError' });
  assert.deepEqual(existing, existingBefore);
  assert.deepEqual(update, updateBefore);
});

test('successful merge returns independent objects and nested arrays', () => {
  const existing = { ...complete, preferences: { hotelAmenities: ['Wi-Fi'] } };
  const update = { preferences: { hotelAmenities: ['Pool'] } };
  const merged = mergeTravelRequirements(existing, update);
  assert.notStrictEqual(merged, existing);
  assert.notStrictEqual(merged.preferences, existing.preferences);
  assert.notStrictEqual(merged.preferences.hotelAmenities, existing.preferences.hotelAmenities);
  assert.notStrictEqual(merged.preferences.hotelAmenities, update.preferences.hotelAmenities);
  merged.preferences.hotelAmenities.push('Parking');
  assert.deepEqual(existing.preferences.hotelAmenities, ['Wi-Fi']);
  assert.deepEqual(update.preferences.hotelAmenities, ['Pool']);
});

test('missing fields are returned in stable mandatory order and ignore preferences', () => {
  assert.deepEqual(getMissingFields({}), [
    'departure',
    'destination',
    'totalBudget',
    'travellers',
    'durationDays',
  ]);
  assert.deepEqual(getMissingFields({ destination: 'Goa', travellers: 2, preferences: { maxFlightStops: 0 } }), [
    'departure',
    'totalBudget',
    'durationDays',
  ]);
  assert.deepEqual(getMissingFields(complete), []);
});

test('completeness uses schema validation rather than truthiness', () => {
  assert.equal(isTravelRequirementsComplete({ ...complete, preferences: { maxFlightStops: 0 } }), true);
  assert.equal(isTravelRequirementsComplete({ ...complete, totalBudget: 0 }), false);
  assert.equal(isTravelRequirementsComplete({ ...complete, destination: 'Kochi' }), false);
  assert.equal(isTravelRequirementsComplete({ ...complete, extra: true }), false);
  assert.equal(isTravelRequirementsComplete({}), false);
});

test('summary reports a validated snapshot, stable missing fields, and derived completeness', () => {
  assert.deepEqual(getTravelRequirementsSummary({ destination: ' Goa ', travellers: 2 }), {
    requirements: { destination: 'Goa', travellers: 2 },
    missingFields: ['departure', 'totalBudget', 'durationDays'],
    isComplete: false,
  });
  assert.deepEqual(getTravelRequirementsSummary(complete), {
    requirements: complete,
    missingFields: [],
    isComplete: true,
  });
  assert.throws(() => getTravelRequirementsSummary({ departure: 'Kochi', destination: 'kochi' }), {
    name: 'ZodError',
  });
});
