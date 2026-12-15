import type { BaseLlm, LlmAgent } from '@google/adk';
import { createActivityAgent } from './activity.agent.js';
import { createFlightAgent } from './flight.agent.js';
import { createHotelAgent } from './hotel.agent.js';
import { selectedRecordIdsSchema } from '../schemas/research-result.schema.js';

type ResearchDomain = 'flight' | 'hotel' | 'activity';

const toolNames = {
  flight: 'search_flights',
  hotel: 'search_hotels',
  activity: 'search_activities',
} as const;

function createStructuredSpecialist(
  domain: ResearchDomain,
  factory: () => LlmAgent,
  model?: BaseLlm,
): LlmAgent {
  const baseAgent = factory();
  if (typeof baseAgent.instruction !== 'string') {
    throw new Error(`The ${domain} specialist factory must provide static instructions.`);
  }
  return baseAgent.clone({
    instruction: [
      baseAgent.instruction,
      `Structured execution: use only ${toolNames[domain]} with the supplied validated JSON input.`,
      'Call the search tool exactly once with arguments matching the supplied JSON input. Do not alter or invent filters.',
      'The structured response contract overrides conversational prose: after the tool returns, provide every returned record ID in the same order as {"recordIds":["..."]}.',
      'For an empty result, return {"recordIds":[]}. Never invent records or IDs.',
    ].join(' '),
    outputSchema: selectedRecordIdsSchema,
    includeContents: 'none',
    ...(model ? { model } : {}),
  });
}

/** Create an isolated flight specialist configured for ID-only structured output. */
export function createStructuredFlightAgent(model?: BaseLlm): LlmAgent {
  return createStructuredSpecialist('flight', createFlightAgent, model);
}

/** Create an isolated hotel specialist configured for ID-only structured output. */
export function createStructuredHotelAgent(model?: BaseLlm): LlmAgent {
  return createStructuredSpecialist('hotel', createHotelAgent, model);
}

/** Create an isolated activity specialist configured for ID-only structured output. */
export function createStructuredActivityAgent(model?: BaseLlm): LlmAgent {
  return createStructuredSpecialist('activity', createActivityAgent, model);
}
