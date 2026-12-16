import { AgentTool, LlmAgent, type BaseLlm } from '@google/adk';
import { travelAssistantInstructionProvider } from '../instructions/travel-assistant.js';
import { getTravelRequirementsTool } from '../tools/get-travel-requirements.tool.js';
import { createPlanTripTool, planTripTool } from '../tools/plan-trip.tool.js';
import { updateTravelRequirementsTool } from '../tools/update-travel-requirements.tool.js';
import type { TravelPlanningOptions } from '../services/travel-planning.js';
import { createActivityAgent } from './activity.agent.js';
import { createFlightAgent } from './flight.agent.js';
import { createHotelAgent } from './hotel.agent.js';
import { SPECIALIST_MODEL } from './specialist-model.js';

/** Model injection keeps Runner tests deterministic; production defaults use Gemini for every agent. */
export interface TravelIntakeModelOverrides {
  root?: string | BaseLlm;
  flight?: string | BaseLlm;
  hotel?: string | BaseLlm;
  activity?: string | BaseLlm;
}

/** Create the production intake agent with fresh AgentTool-wrapped specialists. */
export function createTravelIntakeAgent(
  modelOverrides: TravelIntakeModelOverrides = {},
  planningOptions?: TravelPlanningOptions,
): LlmAgent {
  const flightAgent = createFlightAgent();
  const hotelAgent = createHotelAgent();
  const activityAgent = createActivityAgent();

  const flight = modelOverrides.flight
    ? flightAgent.clone({ model: modelOverrides.flight })
    : flightAgent;
  const hotel = modelOverrides.hotel
    ? hotelAgent.clone({ model: modelOverrides.hotel })
    : hotelAgent;
  const activity = modelOverrides.activity
    ? activityAgent.clone({ model: modelOverrides.activity })
    : activityAgent;

  return new LlmAgent({
    name: 'travel_assistant',
    description:
      'Collects travel requirements, plans complete fictional trips, answers travel questions, and delegates independent research to focused specialists.',
    model: modelOverrides.root ?? SPECIALIST_MODEL,
    instruction: travelAssistantInstructionProvider,
    tools: [
      updateTravelRequirementsTool,
      getTravelRequirementsTool,
      planningOptions ? createPlanTripTool(planningOptions) : planTripTool,
      new AgentTool({ agent: flight }),
      new AgentTool({ agent: hotel }),
      new AgentTool({ agent: activity }),
    ],
  });
}
