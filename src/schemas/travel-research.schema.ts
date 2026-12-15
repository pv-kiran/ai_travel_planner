import { z } from 'zod';
import { researchPreparationOutputSchema } from './research-preparation.schema.js';
import {
  activityResearchResultSchema,
  flightResearchResultSchema,
  hotelResearchResultSchema,
} from './research-result.schema.js';
import { travelRequirementsSchema } from './travel-requirements.schema.js';

/** Values arriving at the native ADK JoinNode, keyed by predecessor node name. */
export const joinedTravelResearchSchema = z.object({
  prepare_research_inputs: researchPreparationOutputSchema,
  research_flights: flightResearchResultSchema,
  research_hotels: hotelResearchResultSchema,
  research_activities: activityResearchResultSchema,
}).strict();

export type JoinedTravelResearch = z.infer<typeof joinedTravelResearchSchema>;

/** Full, execution-specific result. Overall status describes execution, not trip feasibility. */
export const travelResearchResultSchema = z.object({
  status: z.enum(['success', 'partial_failure', 'error']),
  requirements: travelRequirementsSchema,
  flights: flightResearchResultSchema,
  hotels: hotelResearchResultSchema,
  activities: activityResearchResultSchema,
}).strict().superRefine((result, context) => {
  const failures = [result.flights, result.hotels, result.activities]
    .filter((branch) => branch.status === 'error').length;
  const expected = failures === 0 ? 'success' : failures === 3 ? 'error' : 'partial_failure';
  if (result.status !== expected) {
    context.addIssue({ code: 'custom', path: ['status'], message: `Status must be ${expected} for ${failures} failed branches.` });
  }
});

export type TravelResearchResult = z.infer<typeof travelResearchResultSchema>;
