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
import { ExecutionCancellationError } from './execution-cancellation.js';

export interface TravelPlanningOptions {
  /** Test seam; the default executes the existing production research graph unchanged. */
  workflowFactory?: (options?: TravelResearchWorkflowOptions) => Workflow;
  workflowOptions?: TravelResearchWorkflowOptions;
  /** Test seam; production delegates to the existing Phase 5F planning service. */
  itineraryPlanner?: (research: unknown, options?: { model?: BaseLlm; abortSignal?: AbortSignal }) => Promise<ItineraryPlanningResult>;
  itineraryModel?: BaseLlm;
  parentSignal?: AbortSignal;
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
  throwIfCancelled(options.parentSignal);

  const activeBranches = new Set<Promise<void>>();
  const trackBranch = (execution: Promise<unknown>) => {
    const settled = execution.then(() => undefined, () => undefined);
    activeBranches.add(settled);
    void settled.then(() => activeBranches.delete(settled));
  };

  let workflow: Workflow;
  try {
    workflow = (options.workflowFactory ?? createTravelResearchWorkflow)({
      ...options.workflowOptions,
      trackBranchExecution: trackBranch,
    });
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
    throwIfCancelled(options.parentSignal);
    for await (const event of runner.runAsync({
      userId,
      sessionId: session.id,
      newMessage: { role: 'user', parts: [{ text: JSON.stringify(requirements) }] },
      ...(options.parentSignal ? { abortSignal: options.parentSignal } : {}),
    })) {
      const workflowEvent = event as WorkflowEvent;
      if (workflowEvent.errorCode || workflowEvent.errorMessage) workflowFailed = true;
      if (workflowEvent.author === 'aggregate_travel_research') researchOutput = workflowEvent.output;
    }
  } catch (caught) {
    if (caught instanceof ExecutionCancellationError || options.parentSignal?.aborted) {
      throw new ExecutionCancellationError('PARENT_CANCELLED');
    }
    workflowFailed = true;
  } finally {
    // ADK may stop consuming a node iterator before its cooperative child operation settles.
    while (activeBranches.size > 0) await Promise.all([...activeBranches]);
    await runner.close();
  }

  throwIfCancelled(options.parentSignal);

  if (workflowFailed || researchOutput === undefined) {
    return error('RESEARCH_EXECUTION_FAILED', 'Travel research could not be completed.');
  }
  const parsedResearch = travelResearchResultSchema.safeParse(researchOutput);
  if (!parsedResearch.success || !isDeepStrictEqual(parsedResearch.data.requirements, requirements)) {
    return error('INVALID_RESEARCH_RESULT', 'Travel research returned an invalid or mismatched result.');
  }

  throwIfCancelled(options.parentSignal);
  const itinerary = await (options.itineraryPlanner ?? planItinerary)(parsedResearch.data, {
    model: options.itineraryModel,
    abortSignal: options.parentSignal,
  });
  throwIfCancelled(options.parentSignal);
  return enrichTravelPlan(requirements, parsedResearch.data, itinerary);
}

function throwIfCancelled(signal?: AbortSignal): void {
  if (signal?.aborted) throw new ExecutionCancellationError('PARENT_CANCELLED');
}

function error(code: 'INVALID_REQUIREMENTS' | 'RESEARCH_EXECUTION_FAILED' | 'INVALID_RESEARCH_RESULT', message: string): TravelPlanResult {
  return travelPlanResultSchema.parse({ status: 'error', code, message });
}
