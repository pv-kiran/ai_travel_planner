import { LlmAgent } from '@google/adk';
import { HOTEL_AGENT_INSTRUCTIONS } from '../instructions/hotel-agent.js';
import { hotelSearchTool } from '../tools/hotel-search.tool.js';
import { SPECIALIST_MODEL } from './specialist-model.js';

/** Create a standalone specialist for fictional hotel searches. */
export function createHotelAgent(): LlmAgent {
  return new LlmAgent({
    name: 'hotel_agent',
    description:
      'Finds fictional hotels by city, rating, amenities, and nightly rate in INR per room using the local travel dataset.',
    model: SPECIALIST_MODEL,
    instruction: HOTEL_AGENT_INSTRUCTIONS,
    tools: [hotelSearchTool],
  });
}
