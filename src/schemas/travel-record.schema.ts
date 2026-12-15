import { z } from 'zod';

const nonEmptyString = z.string().refine((value) => value.trim().length > 0, 'Must not be empty.');
const nonNegative = z.number().finite().nonnegative();
const positive = z.number().finite().refine((value) => value > 0, 'Must be greater than zero.');
const localTime = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, 'Expected local 24-hour HH:mm time.');

/** City vocabulary used by the fictional travel datasets. */
export const travelCitySchema = z.enum(['Kochi', 'Goa', 'Delhi', 'Bengaluru']);

/** Runtime contract for complete fictional flight records. */
export const flightRecordSchema = z.object({
  id: nonEmptyString,
  airline: nonEmptyString,
  flightNumber: nonEmptyString,
  from: travelCitySchema,
  to: travelCitySchema,
  departureTime: localTime,
  arrivalTime: localTime,
  durationMinutes: positive,
  price: nonNegative,
  stops: z.number().finite().int().nonnegative(),
}).strict();

/** Runtime contract for complete fictional hotel records. */
export const hotelRecordSchema = z.object({
  id: nonEmptyString,
  name: nonEmptyString,
  city: travelCitySchema,
  pricePerNight: nonNegative,
  rating: z.number().finite().min(0).max(5),
  amenities: z.array(nonEmptyString),
}).strict();

/** Runtime contract for complete fictional activity records. */
export const activityRecordSchema = z.object({
  id: nonEmptyString,
  name: nonEmptyString,
  city: travelCitySchema,
  category: nonEmptyString,
  description: nonEmptyString,
  pricePerPerson: nonNegative,
  durationHours: positive,
}).strict();
