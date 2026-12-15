import { joinedTravelResearchSchema, travelResearchResultSchema } from '../schemas/travel-research.schema.js';
import type { JoinedTravelResearch, TravelResearchResult } from '../schemas/travel-research.schema.js';

/** Validate fan-in data and derive the overall status from completed branch outcomes. */
export function aggregateTravelResearch(input: unknown): TravelResearchResult {
  const joined: JoinedTravelResearch = joinedTravelResearchSchema.parse(input);
  const branches = [joined.research_flights, joined.research_hotels, joined.research_activities];
  const failures = branches.filter((branch) => branch.status === 'error').length;
  const status = failures === 0 ? 'success' : failures === 3 ? 'error' : 'partial_failure';

  return travelResearchResultSchema.parse({
    status,
    requirements: joined.prepare_research_inputs.requirements,
    flights: joined.research_flights,
    hotels: joined.research_hotels,
    activities: joined.research_activities,
  });
}
