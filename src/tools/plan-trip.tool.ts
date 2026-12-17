import { FunctionTool, type Context } from '@google/adk';
import { z } from 'zod';
import { TRAVEL_REQUIREMENTS_STATE_KEY } from '../constants/travel-requirements.js';
import { partialTravelRequirementsSchema, travelRequirementsSchema } from '../schemas/travel-requirements.schema.js';
import { travelPlanResultSchema } from '../schemas/travel-plan.schema.js';
import type { TravelPlanResult } from '../schemas/travel-plan.schema.js';
import { getTravelRequirementsSummary } from '../services/travel-requirements.js';
import { planCompleteTravel } from '../services/travel-planning.js';
import type { TravelPlanningOptions } from '../services/travel-planning.js';
import { ExecutionCancellationError } from '../services/execution-cancellation.js';

const emptyParametersSchema = z.object({}).strict();

export function createPlanTripTool(options: TravelPlanningOptions = {}): FunctionTool<typeof emptyParametersSchema> {
  return new FunctionTool({
    name: 'plan_trip',
    description: 'Plan a complete trip using the latest validated travelRequirements saved in this session. Takes no arguments. Requires departure, destination, total budget in INR for all travellers, traveller count, and duration in days. Runs fictional travel research, asks a planning agent to select available records, and calculates a deterministic modelled expense subtotal. Does not book travel or guarantee real-world affordability or optimality.',
    parameters: emptyParametersSchema,
    execute: async (_args, context) => executePlan(context, options),
  });
}

export const planTripTool = createPlanTripTool();

async function executePlan(context: Context | undefined, options: TravelPlanningOptions): Promise<TravelPlanResult> {
  if (!context) return error('INVALID_TOOL_CONTEXT', 'Planning could not access the current session.');
  if (!context.state.has(TRAVEL_REQUIREMENTS_STATE_KEY)) {
    return incomplete({});
  }

  const partial = partialTravelRequirementsSchema.safeParse(context.state.get<unknown>(TRAVEL_REQUIREMENTS_STATE_KEY));
  if (!partial.success) return error('INVALID_SESSION_STATE', 'Saved travel requirements are invalid. Please update them before planning.');

  const summary = getTravelRequirementsSummary(partial.data);
  if (!summary.isComplete) {
    return travelPlanResultSchema.parse({
      status: 'incomplete_requirements',
      requirements: summary.requirements,
      missingFields: summary.missingFields,
    });
  }

  const complete = travelRequirementsSchema.safeParse(summary.requirements);
  if (!complete.success) return error('INVALID_SESSION_STATE', 'Saved travel requirements are invalid. Please update them before planning.');
  // Zod parsing creates the isolated snapshot; this tool never writes to session state.
  if (context.abortSignal?.aborted) throw new ExecutionCancellationError('PARENT_CANCELLED');
  return planCompleteTravel(complete.data, { ...options, parentSignal: context.abortSignal });
}

function incomplete(requirements: unknown): TravelPlanResult {
  const summary = getTravelRequirementsSummary(partialTravelRequirementsSchema.parse(requirements));
  return travelPlanResultSchema.parse({
    status: 'incomplete_requirements',
    requirements: summary.requirements,
    missingFields: summary.missingFields,
  });
}

function error(code: 'INVALID_TOOL_CONTEXT' | 'INVALID_SESSION_STATE', message: string): TravelPlanResult {
  return travelPlanResultSchema.parse({ status: 'error', code, message });
}
