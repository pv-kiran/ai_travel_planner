import { InMemorySessionService, Runner } from '@google/adk';
import type { BaseLlm, Workflow } from '@google/adk';
import { isDeepStrictEqual } from 'node:util';
import { createTravelResearchWorkflow } from '../workflows/travel-research.workflow.js';
import type { TravelResearchWorkflowOptions } from '../workflows/travel-research.workflow.js';
import { travelRequirementsSchema } from '../schemas/travel-requirements.schema.js';
import { travelResearchResultSchema } from '../schemas/travel-research.schema.js';
import type { TravelRequirements } from '../types/travel-requirements.js';
import { itineraryPlanningResultSchema } from '../schemas/itinerary-planning.schema.js';
import type { ItineraryPlanningResult } from '../schemas/itinerary-planning.schema.js';
import { enrichTravelPlan, travelPlanResultSchema } from '../schemas/travel-plan.schema.js';
import type { TravelPlanResult } from '../schemas/travel-plan.schema.js';
import { planItinerary } from './itinerary-planning.js';

export interface TravelPlanningOptions {
  /** Test seam; the default executes the existing production research graph unchanged. */
  workflowFactory?: (options?: TravelResearchWorkflowOptions) => Workflow;
  workflowOptions?: TravelResearchWorkflowOptions;
  /** Test seam; production delegates to the existing Phase 5F planning service. */
  itineraryPlanner?: (research: unknown, options?: { model?: BaseLlm }) => Promise<ItineraryPlanningResult>;
  itineraryModel?: BaseLlm;
}

interface WorkflowEvent {
  author?: string;
  output?: unknown;
  errorCode?: string;
  errorMessage?: string;
}

/** Execute the existing research graph, then the existing itinerary and budget path on one snapshot. */
export async function planCompleteTravel(
  requirementsInput: unknown,
  options: TravelPlanningOptions = {},
): Promise<TravelPlanResult> {
  const parsedRequirements = travelRequirementsSchema.safeParse(requirementsInput);
  if (!parsedRequirements.success) return error('INVALID_REQUIREMENTS', 'Complete travel requirements are invalid.');
  const requirements: TravelRequirements = parsedRequirements.data;

  let workflow: Workflow;
  try {
    workflow = (options.workflowFactory ?? createTravelResearchWorkflow)(options.workflowOptions);
  } catch {
    return error('RESEARCH_EXECUTION_FAILED', 'Travel research could not be started.');
  }
  const appName = 'complete-travel-planning';
  const userId = `planning-${crypto.randomUUID()}`;
  const sessionService = new InMemorySessionService();
  const runner = new Runner({ appName, agent: workflow, sessionService });
  let researchOutput: unknown;
  let workflowFailed = false;
  try {
    const session = await sessionService.createSession({ appName, userId });
    for await (const event of runner.runAsync({
      userId,
      sessionId: session.id,
      newMessage: { role: 'user', parts: [{ text: JSON.stringify(requirements) }] },
    })) {
      const workflowEvent = event as WorkflowEvent;
      if (workflowEvent.errorCode || workflowEvent.errorMessage) workflowFailed = true;
      if (workflowEvent.author === 'aggregate_travel_research') researchOutput = workflowEvent.output;
    }
  } catch {
    workflowFailed = true;
  } finally {
    await runner.close();
  }

  if (workflowFailed || researchOutput === undefined) {
    return error('RESEARCH_EXECUTION_FAILED', 'Travel research could not be completed.');
  }
  const parsedResearch = travelResearchResultSchema.safeParse(researchOutput);
  if (!parsedResearch.success || !isDeepStrictEqual(parsedResearch.data.requirements, requirements)) {
    return error('INVALID_RESEARCH_RESULT', 'Travel research returned an invalid or mismatched result.');
  }

  const itinerary = await (options.itineraryPlanner ?? planItinerary)(parsedResearch.data, {
    model: options.itineraryModel,
  });
  return enrichTravelPlan(requirements, parsedResearch.data, itinerary);
}

function error(code: 'INVALID_REQUIREMENTS' | 'RESEARCH_EXECUTION_FAILED' | 'INVALID_RESEARCH_RESULT', message: string): TravelPlanResult {
  return travelPlanResultSchema.parse({ status: 'error', code, message });
}
