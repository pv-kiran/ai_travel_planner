import { LlmAgent } from '@google/adk';
import { FLIGHT_AGENT_INSTRUCTIONS } from '../instructions/flight-agent.js';
import { flightSearchTool } from '../tools/flight-search.tool.js';
import { SPECIALIST_MODEL } from './specialist-model.js';

/** Create a standalone specialist for fictional flight searches. */
export function createFlightAgent(): LlmAgent {
  return new LlmAgent({
    name: 'flight_agent',
    description:
      'Finds fictional flights by route, maximum stops, and one-way fare in INR per person using the local travel dataset.',
    model: SPECIALIST_MODEL,
    instruction: FLIGHT_AGENT_INSTRUCTIONS,
    tools: [flightSearchTool],
  });
}
