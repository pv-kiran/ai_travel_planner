import { FunctionTool, type Context } from '@google/adk';
import { TRAVEL_REQUIREMENTS_STATE_KEY } from '../constants/travel-requirements.js';
import { travelRequirementsUpdateSchema } from '../schemas/travel-requirements.schema.js';
import {
  getTravelRequirementsSummary,
  mergeTravelRequirements,
} from '../services/travel-requirements.js';
import type { PartialTravelRequirements } from '../types/travel-requirements.js';

function requireToolContext(toolContext: Context | undefined): Context {
  if (!toolContext) {
    throw new Error('ADK runtime context is unavailable.');
  }
  return toolContext;
}

export const updateTravelRequirementsTool = new FunctionTool({
  name: 'update_travel_requirements',
  description:
    'Validate and merge user-provided partial trip requirements into the current session. Send only values the user supplied. The five mandatory trip fields are departure, destination, total budget for all travellers, traveller count, and duration in days. The total budget and activity duration must be greater than zero; travellers and duration are positive integers; departure and destination must differ. Optional prices and flight stops are non-negative, hotel rating is from 0 to 5, and all money is INR. The total budget covers the whole trip and group; optional filters keep their existing meanings: one-way flight fare per person, hotel room price per night, and activity price per person. Set an individual preference to null to clear it; omitted fields remain unchanged. Unsupported city names are accepted. Invalid requirements are rejected.',
  parameters: travelRequirementsUpdateSchema,
  execute: (update, runtimeContext) => {
    const context = requireToolContext(runtimeContext);
    const hasRequirements = context.state.has(TRAVEL_REQUIREMENTS_STATE_KEY);
    const existing = hasRequirements
      ? context.state.get<unknown>(TRAVEL_REQUIREMENTS_STATE_KEY)
      : {};

    let merged: PartialTravelRequirements;
    let summary: ReturnType<typeof getTravelRequirementsSummary>;
    try {
      merged = mergeTravelRequirements(
        existing as PartialTravelRequirements,
        update,
      );
      summary = getTravelRequirementsSummary(merged);
    } catch {
      throw new Error('Travel requirements update was rejected because the current or updated requirements are invalid.');
    }

    try {
      context.state.set(TRAVEL_REQUIREMENTS_STATE_KEY, merged);
    } catch {
      throw new Error('Travel requirements could not be saved to session state.');
    }

    return summary;
  },
});
