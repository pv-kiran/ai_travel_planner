import type { z } from 'zod';
import type { activitySearchSchema } from '../schemas/activity-search.schema.js';
import type { flightSearchSchema } from '../schemas/flight-search.schema.js';
import type { hotelSearchSchema } from '../schemas/hotel-search.schema.js';

/** Input type inferred from the runtime flight search schema. */
export type FlightSearchInput = z.infer<typeof flightSearchSchema>;

/** Input type inferred from the runtime hotel search schema. */
export type HotelSearchInput = z.infer<typeof hotelSearchSchema>;

/** Input type inferred from the runtime activity search schema. */
export type ActivitySearchInput = z.infer<typeof activitySearchSchema>;
