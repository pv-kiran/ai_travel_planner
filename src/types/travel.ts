import type { z } from 'zod';
import type {
  activityRecordSchema,
  flightRecordSchema,
  hotelRecordSchema,
  travelCitySchema,
} from '../schemas/travel-record.schema.js';

/** City type inferred from the fictional dataset's runtime vocabulary. */
export type TravelCity = z.infer<typeof travelCitySchema>;

/** Fictional one-way fare per person; times use local 24-hour format. */
export type Flight = z.infer<typeof flightRecordSchema>;

/** Fictional hotel room rate in INR per night. */
export type Hotel = z.infer<typeof hotelRecordSchema>;

/** Fictional activity price in INR per person. */
export type Activity = z.infer<typeof activityRecordSchema>;
