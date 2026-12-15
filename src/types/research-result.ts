import type { z } from 'zod';
import type {
  activityResearchResultSchema,
  flightResearchResultSchema,
  hotelResearchResultSchema,
} from '../schemas/research-result.schema.js';

export type FlightResearchResult = z.infer<typeof flightResearchResultSchema>;
export type HotelResearchResult = z.infer<typeof hotelResearchResultSchema>;
export type ActivityResearchResult = z.infer<typeof activityResearchResultSchema>;
