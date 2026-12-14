import { LlmAgent } from '@google/adk';
import { flightSearchTool } from './src/tools/flight-search.tool.js';
import { hotelSearchTool } from './src/tools/hotel-search.tool.js';
import { activitySearchTool } from './src/tools/activity-search.tool.js';
import { getTravelRequirementsTool } from './src/tools/get-travel-requirements.tool.js';
import { updateTravelRequirementsTool } from './src/tools/update-travel-requirements.tool.js';
import { travelAssistantInstructionProvider } from './src/instructions/travel-assistant.js';

export const rootAgent = new LlmAgent({
  name: 'travel_assistant',
  description: 'A conversational assistant that helps users discuss trip requirements.',
  model: 'gemini-3.5-flash-lite',
  instruction: travelAssistantInstructionProvider,
  tools: [
    flightSearchTool,
    hotelSearchTool,
    activitySearchTool,
    updateTravelRequirementsTool,
    getTravelRequirementsTool,
  ],
});
