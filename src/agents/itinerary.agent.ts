import { LlmAgent, type BaseLlm } from '@google/adk';
import { ITINERARY_AGENT_INSTRUCTIONS } from '../instructions/itinerary.js';
import { itinerarySelectionSchema } from '../schemas/itinerary-selection.schema.js';
import { SPECIALIST_MODEL } from './specialist-model.js';

/** Create a fresh, tool-free agent that returns an ID-only itinerary selection. */
export function createItineraryAgent(model: string | BaseLlm = SPECIALIST_MODEL): LlmAgent {
  return new LlmAgent({
    name: 'itinerary_agent',
    description: 'Selects a fictional flight, hotel, and activities from supplied research records.',
    model,
    instruction: ITINERARY_AGENT_INSTRUCTIONS,
    outputSchema: itinerarySelectionSchema,
    includeContents: 'none',
  });
}
