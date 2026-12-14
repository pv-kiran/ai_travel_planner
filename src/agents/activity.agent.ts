import { LlmAgent } from '@google/adk';
import { ACTIVITY_AGENT_INSTRUCTIONS } from '../instructions/activity-agent.js';
import { activitySearchTool } from '../tools/activity-search.tool.js';
import { SPECIALIST_MODEL } from './specialist-model.js';

/** Create a standalone specialist for fictional activity searches. */
export function createActivityAgent(): LlmAgent {
  return new LlmAgent({
    name: 'activity_agent',
    description:
      'Finds fictional activities by city, category, duration, and price in INR per person using the local travel dataset.',
    model: SPECIALIST_MODEL,
    instruction: ACTIVITY_AGENT_INSTRUCTIONS,
    tools: [activitySearchTool],
  });
}
