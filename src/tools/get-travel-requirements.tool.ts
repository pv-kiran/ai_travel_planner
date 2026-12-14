import { FunctionTool, type Context } from '@google/adk';
import { z } from 'zod';
import { TRAVEL_REQUIREMENTS_STATE_KEY } from '../constants/travel-requirements.js';
import { getTravelRequirementsSummary } from '../services/travel-requirements.js';
import type { PartialTravelRequirements } from '../types/travel-requirements.js';

function requireToolContext(toolContext: Context | undefined): Context {
  if (!toolContext) {
    throw new Error('ADK runtime context is unavailable.');
  }
  return toolContext;
}

export const getTravelRequirementsTool = new FunctionTool({
  name: 'get_travel_requirements',
  description:
    'Read the current session travel requirements and report which mandatory fields are missing. This tool does not change session state.',
  parameters: z.object({}).strict(),
  execute: (_input, runtimeContext) => {
    const context = requireToolContext(runtimeContext);
    const hasRequirements = context.state.has(TRAVEL_REQUIREMENTS_STATE_KEY);
    const existing = hasRequirements
      ? context.state.get<unknown>(TRAVEL_REQUIREMENTS_STATE_KEY)
      : {};

    try {
      return getTravelRequirementsSummary(existing as PartialTravelRequirements);
    } catch {
      throw new Error('Stored travel requirements are invalid and cannot be read.');
    }
  },
});
