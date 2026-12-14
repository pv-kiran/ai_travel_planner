import { z } from 'zod';
import { activitySearchSchema } from './activity-search.schema.js';
import { flightSearchSchema } from './flight-search.schema.js';
import { hotelSearchSchema } from './hotel-search.schema.js';
import { travelRequirementsSchema } from './travel-requirements.schema.js';

/** Structured output of the deterministic research-preparation workflow. */
export const researchPreparationOutputSchema = z
  .object({
    requirements: travelRequirementsSchema,
    flightInput: flightSearchSchema,
    hotelInput: hotelSearchSchema,
    activityInput: activitySearchSchema,
  })
  .strict();

export type ResearchPreparationOutput = z.infer<typeof researchPreparationOutputSchema>;
