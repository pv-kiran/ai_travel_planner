import { InMemorySessionService, Runner } from '@google/adk';
import type { BaseLlm } from '@google/adk';
import { isDeepStrictEqual } from 'node:util';
import { createStructuredActivityAgent, createStructuredFlightAgent, createStructuredHotelAgent } from '../agents/structured-research.agent.js';
import { activitySearchSchema } from '../schemas/activity-search.schema.js';
import { flightSearchSchema } from '../schemas/flight-search.schema.js';
import { hotelSearchSchema } from '../schemas/hotel-search.schema.js';
import {
  activityResearchResultSchema,
  flightResearchResultSchema,
  hotelResearchResultSchema,
  selectedRecordIdsSchema,
} from '../schemas/research-result.schema.js';
import { toActivityResearchResult, toFlightResearchResult, toHotelResearchResult } from './research-result.js';
import type { ActivityResearchResult, FlightResearchResult, HotelResearchResult } from '../types/research-result.js';

type ErrorCode = 'INVALID_RESEARCH_INPUT' | 'TOOL_EXECUTION_FAILED' | 'MODEL_EXECUTION_FAILED' | 'INVALID_STRUCTURED_OUTPUT' | 'SOURCE_DATA_MISMATCH' | 'MISSING_AUTHORITATIVE_TOOL_RESULTS';
type Domain = 'flight' | 'hotel' | 'activity';
type CapturedEvent = {
  author?: string;
  content?: {
    parts?: Array<{
      text?: unknown;
      thought?: unknown;
      functionCall?: { name?: string; args?: unknown };
      functionResponse?: { name?: string; response?: unknown };
    }>;
  };
  actions?: { setModelResponse?: unknown };
  errorCode?: string;
  errorMessage?: string;
};

export interface StructuredResearchOptions { model?: BaseLlm }

const descriptions: Record<Domain, { tool: string; missing: string; invalid: string }> = {
  flight: { tool: 'search_flights', missing: 'Flight research did not return authoritative tool results.', invalid: 'Flight research returned invalid structured output.' },
  hotel: { tool: 'search_hotels', missing: 'Hotel research did not return authoritative tool results.', invalid: 'Hotel research returned invalid structured output.' },
  activity: { tool: 'search_activities', missing: 'Activity research did not return authoritative tool results.', invalid: 'Activity research returned invalid structured output.' },
};

function publicError(domain: Domain, code: ErrorCode, message?: string) {
  return { status: 'error' as const, code, message: message ?? `${domain[0].toUpperCase()}${domain.slice(1)} research could not be completed.` };
}

function getCalls(events: CapturedEvent[], name: string) {
  return events.flatMap((event) => event.content?.parts ?? [])
    .filter((part) => part.functionCall?.name === name);
}

function getResponses(events: CapturedEvent[], name: string) {
  return events.flatMap((event) => event.content?.parts ?? [])
    .filter((part) => part.functionResponse?.name === name)
    .map((part) => part.functionResponse?.response);
}

function findToolPayload(value: unknown, recordsKey: string): unknown {
  if (typeof value !== 'object' || value === null) return undefined;
  if ('source' in value && 'count' in value && recordsKey in value) return value;
  for (const nested of Object.values(value)) {
    const found = findToolPayload(nested, recordsKey);
    if (found !== undefined) return found;
  }
  return undefined;
}

function containsError(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  if ('error' in value) return true;
  return Object.values(value).some(containsError);
}

function finalStructuredValue(events: CapturedEvent[], agentName: string): unknown {
  const agentEvents = events.filter((event) => event.author === agentName);
  const setModelResponse = [...agentEvents].reverse().find((event) => event.actions?.setModelResponse !== undefined);
  if (setModelResponse) return setModelResponse.actions?.setModelResponse;
  const finalText = [...agentEvents].reverse().flatMap((event) => event.content?.parts ?? [])
    .find((part) => typeof part.text === 'string' && !part.thought)?.text;
  if (typeof finalText !== 'string') return undefined;
  try { return JSON.parse(finalText) as unknown; } catch { return undefined; }
}

async function execute<TInput, TResult>(options: {
  domain: Domain;
  input: unknown;
  inputSchema: {
    safeParse(value: unknown): { success: true; data: TInput } | { success: false };
  };
  factory: (model?: BaseLlm) => import('@google/adk').LlmAgent;
  recordsKey: string;
  adapt: (response: unknown) => TResult;
  resultSchema: { parse(value: unknown): TResult };
  options?: StructuredResearchOptions;
}): Promise<TResult> {
  const { domain, inputSchema } = options;
  const parsedInput = inputSchema.safeParse(options.input);
  if (!parsedInput.success) return publicError(domain, 'INVALID_RESEARCH_INPUT') as TResult;

  const agent = options.factory(options.options?.model);
  const appName = `structured-${domain}-research`;
  const userId = `research-${crypto.randomUUID()}`;
  const sessionService = new InMemorySessionService();
  const runner = new Runner({ appName, agent, sessionService });
  try {
    const session = await sessionService.createSession({ appName, userId });
    const events: CapturedEvent[] = [];
    for await (const event of runner.runAsync({
      userId,
      sessionId: session.id,
      newMessage: { role: 'user', parts: [{ text: JSON.stringify(parsedInput.data) }] },
    })) events.push(event);

    const detail = descriptions[domain];
    const calls = getCalls(events, detail.tool);
    const responses = getResponses(events, detail.tool);
    const modelFailed = events.some((event) => event.errorCode || event.errorMessage);
    if (calls.length === 0 || responses.length === 0) {
      return publicError(
        domain,
        modelFailed ? 'MODEL_EXECUTION_FAILED' : 'MISSING_AUTHORITATIVE_TOOL_RESULTS',
        modelFailed ? undefined : detail.missing,
      ) as TResult;
    }
    if (calls.length !== 1 || responses.length !== 1) {
      return publicError(
        domain,
        'SOURCE_DATA_MISMATCH',
        `${domain[0].toUpperCase()}${domain.slice(1)} research returned ambiguous tool results.`,
      ) as TResult;
    }

    const response = findToolPayload(responses[0], options.recordsKey);
    if (containsError(responses[0])) {
      return publicError(domain, 'TOOL_EXECUTION_FAILED') as TResult;
    }
    if (response === undefined) return publicError(domain, 'SOURCE_DATA_MISMATCH') as TResult;
    let authoritative: TResult;
    try { authoritative = options.adapt(response); } catch {
      return publicError(domain, 'SOURCE_DATA_MISMATCH') as TResult;
    }

    const actualArgs = calls[0].functionCall?.args;
    if (!isDeepStrictEqual(actualArgs, parsedInput.data)) {
      return publicError(domain, 'SOURCE_DATA_MISMATCH', `${domain[0].toUpperCase()}${domain.slice(1)} search arguments did not match the validated request.`) as TResult;
    }

    const structuredValue = finalStructuredValue(events, agent.name);
    const structured = selectedRecordIdsSchema.safeParse(structuredValue);
    if (!structured.success) {
      const rejectedResponses = getResponses(events, 'set_model_response');
      const schemaRejected = rejectedResponses.some(containsError);
      const invalidOutput = schemaRejected || (!modelFailed && structuredValue === undefined);
      return publicError(domain, invalidOutput ? 'INVALID_STRUCTURED_OUTPUT' : 'MODEL_EXECUTION_FAILED', invalidOutput ? detail.invalid : undefined) as TResult;
    }
    const records = (authoritative as { results: Array<{ id: string }> }).results;
    const ids = structured.data.recordIds;
    if (new Set(ids).size !== ids.length || ids.length !== records.length || ids.some((id) => !records.some((record) => record.id === id))) {
      return publicError(domain, 'SOURCE_DATA_MISMATCH', `${domain[0].toUpperCase()}${domain.slice(1)} response did not match the authoritative search records.`) as TResult;
    }
    return options.resultSchema.parse(authoritative);
  } catch {
    return publicError(domain, 'MODEL_EXECUTION_FAILED') as TResult;
  } finally {
    await runner.close();
  }
}

export function runFlightResearch(input: unknown, options?: StructuredResearchOptions): Promise<FlightResearchResult> {
  return execute({ domain: 'flight', input, inputSchema: flightSearchSchema, factory: createStructuredFlightAgent,
    recordsKey: 'flights', adapt: toFlightResearchResult, resultSchema: flightResearchResultSchema, options });
}

export function runHotelResearch(input: unknown, options?: StructuredResearchOptions): Promise<HotelResearchResult> {
  return execute({ domain: 'hotel', input, inputSchema: hotelSearchSchema, factory: createStructuredHotelAgent,
    recordsKey: 'hotels', adapt: toHotelResearchResult, resultSchema: hotelResearchResultSchema, options });
}

export function runActivityResearch(input: unknown, options?: StructuredResearchOptions): Promise<ActivityResearchResult> {
  return execute({ domain: 'activity', input, inputSchema: activitySearchSchema, factory: createStructuredActivityAgent,
    recordsKey: 'activities', adapt: toActivityResearchResult, resultSchema: activityResearchResultSchema, options });
}
