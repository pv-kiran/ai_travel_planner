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
  invocationId?: string;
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

type DiagnosticStage = 'adk_error_event' | 'tool_response_validation' | 'structured_output_processing' | 'missing_execution_output' | 'session_setup' | 'runner_execution' | 'event_processing' | 'result_validation';

const providerErrorCodes = new Set([
  'INVALID_ARGUMENT', 'FAILED_PRECONDITION', 'OUT_OF_RANGE', 'UNAUTHENTICATED',
  'PERMISSION_DENIED', 'NOT_FOUND', 'ABORTED', 'ALREADY_EXISTS', 'RESOURCE_EXHAUSTED',
  'CANCELLED', 'DATA_LOSS', 'UNKNOWN', 'INTERNAL', 'UNAVAILABLE', 'DEADLINE_EXCEEDED',
  'INVALID_API_KEY', 'API_KEY_INVALID',
]);

interface ResearchDiagnostic {
  domain: Domain;
  correlationId: string;
  invocationId?: string;
  stage: DiagnosticStage;
  exceptionClass?: string;
  providerHttpStatus?: number;
  providerErrorCode?: string;
  safeMessage?: string;
  searchCallObserved: boolean;
  toolResponseObserved: boolean;
  structuredOutputObserved: boolean;
}

function safeProviderCode(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const normalized = value.toUpperCase();
  return providerErrorCodes.has(normalized) ? normalized : undefined;
}

function safeStatus(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value >= 100 && value <= 599
    ? value
    : undefined;
}

/** Map free-form provider text to a small allowlist of messages; never print raw error bodies. */
function safeMessage(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 4_000) return undefined;
  if (/\b(?:AIza[0-9A-Za-z_-]{20,}|Bearer\s+\S+|api[_-]?key|authorization|cookie|prompt|contents|functionCall|toolArgs)\b/i.test(value)) return undefined;
  const status = value.match(/\b(?:HTTP\s+|status(?:\s+code)?\s*[:=]?\s*)([1-5]\d\d)\b/i);
  if (status) return `HTTP ${status[1]}`;
  if (/timed?\s*out|timeout/i.test(value)) return 'Request timed out';
  if (/fetch failed|network error|socket hang up|connection reset|connection refused|ENOTFOUND/i.test(value)) return 'Network request failed';
  if (/invalid json payload|unknown name|cannot find field|schema.+(?:invalid|unsupported)/i.test(value)) return 'Provider rejected the model request schema';
  if (/resource_exhausted|overloaded|high demand|quota/i.test(value)) return 'Provider reported a capacity or quota error';
  return undefined;
}

function diagnosticEnabled(): boolean {
  return process.env.TRAVEL_RESEARCH_DEBUG === 'true';
}

/** Diagnostics are opt-in, allowlisted, terminal-only, and must never affect research results. */
function emitDiagnostic(diagnostic: ResearchDiagnostic): void {
  try {
    if (!diagnosticEnabled()) return;
    const record = Object.fromEntries(Object.entries(diagnostic).filter(([, value]) => value !== undefined));
    console.error(`[travel-research-debug] ${JSON.stringify(record)}`);
  } catch {
    // Debug output is strictly best-effort and cannot change the research outcome.
  }
}

function exceptionFields(error: unknown): Pick<ResearchDiagnostic, 'exceptionClass' | 'providerHttpStatus' | 'providerErrorCode' | 'safeMessage'> {
  try {
    if (typeof error !== 'object' || error === null) return {};
    const value = error as { name?: unknown; status?: unknown; code?: unknown; message?: unknown };
    const exceptionClass = typeof value.name === 'string' && /^[A-Za-z][A-Za-z0-9_.]{0,79}$/.test(value.name)
      ? value.name
      : undefined;
    // @google/genai exposes API HTTP failures as ApiError.status.
    const isGenAiApiError = value.name === 'ApiError';
    const providerHttpStatus = isGenAiApiError ? safeStatus(value.status) : undefined;
    const providerErrorCode = isGenAiApiError ? safeProviderCode(value.code) : undefined;
    return {
      ...(exceptionClass ? { exceptionClass } : {}),
      ...(providerHttpStatus !== undefined ? { providerHttpStatus } : {}),
      ...(providerErrorCode ? { providerErrorCode } : {}),
      ...(safeMessage(value.message) ? { safeMessage: safeMessage(value.message) } : {}),
    };
  } catch {
    return {};
  }
}

function eventErrorFields(event: CapturedEvent): Pick<ResearchDiagnostic, 'providerHttpStatus' | 'providerErrorCode' | 'safeMessage'> {
  const eventCode = event.errorCode;
  const numericCode = typeof eventCode === 'string' && /^\d{3}$/.test(eventCode) ? Number(eventCode) : undefined;
  const status = safeStatus(numericCode);
  const providerErrorCode = status === undefined ? safeProviderCode(eventCode) : undefined;
  const message = safeMessage(event.errorMessage);
  return {
    ...(status !== undefined ? { providerHttpStatus: status } : {}),
    ...(providerErrorCode ? { providerErrorCode } : {}),
    ...(message ? { safeMessage: message } : {}),
  };
}

function safeEventErrorFields(event: CapturedEvent): Pick<ResearchDiagnostic, 'providerHttpStatus' | 'providerErrorCode' | 'safeMessage'> {
  try { return eventErrorFields(event); } catch { return {}; }
}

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
  const correlationId = crypto.randomUUID();
  const sessionService = new InMemorySessionService();
  const runner = new Runner({ appName, agent, sessionService });
  const events: CapturedEvent[] = [];
  const detail = descriptions[domain];
  let stage: DiagnosticStage = 'session_setup';
  let searchCallObserved = false;
  let toolResponseObserved = false;
  let structuredOutputObserved = false;
  let invocationId: string | undefined;
  try {
    const session = await sessionService.createSession({ appName, userId });
    stage = 'runner_execution';
    for await (const event of runner.runAsync({
      userId,
      sessionId: session.id,
      newMessage: { role: 'user', parts: [{ text: JSON.stringify(parsedInput.data) }] },
    })) {
      const captured = event as CapturedEvent;
      events.push(captured);
      invocationId ??= typeof captured.invocationId === 'string' ? captured.invocationId : undefined;
    }

    stage = 'event_processing';
    const calls = getCalls(events, detail.tool);
    const responses = getResponses(events, detail.tool);
    searchCallObserved = calls.length > 0;
    toolResponseObserved = responses.length > 0;
    structuredOutputObserved = finalStructuredValue(events, agent.name) !== undefined;
    for (const event of events.filter((entry) => entry.errorCode || entry.errorMessage)) {
      emitDiagnostic({
        domain,
        correlationId,
        ...(typeof event.invocationId === 'string' ? { invocationId: event.invocationId } : invocationId ? { invocationId } : {}),
        stage: 'adk_error_event',
        ...safeEventErrorFields(event),
        searchCallObserved,
        toolResponseObserved,
        structuredOutputObserved,
      });
    }
    const modelFailed = events.some((event) => event.errorCode || event.errorMessage);
    if (calls.length === 0 || responses.length === 0) {
      if (!modelFailed) emitDiagnostic({
        domain,
        correlationId,
        ...(invocationId ? { invocationId } : {}),
        stage: 'missing_execution_output',
        searchCallObserved,
        toolResponseObserved,
        structuredOutputObserved,
      });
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

    stage = 'result_validation';
    const response = findToolPayload(responses[0], options.recordsKey);
    if (containsError(responses[0])) {
      return publicError(domain, 'TOOL_EXECUTION_FAILED') as TResult;
    }
    if (response === undefined) return publicError(domain, 'SOURCE_DATA_MISMATCH') as TResult;
    let authoritative: TResult;
    try { authoritative = options.adapt(response); } catch (error) {
      emitDiagnostic({
        domain,
        correlationId,
        ...(invocationId ? { invocationId } : {}),
        stage: 'tool_response_validation',
        ...exceptionFields(error),
        searchCallObserved,
        toolResponseObserved,
        structuredOutputObserved,
      });
      return publicError(domain, 'SOURCE_DATA_MISMATCH') as TResult;
    }

    const actualArgs = calls[0].functionCall?.args;
    if (!isDeepStrictEqual(actualArgs, parsedInput.data)) {
      return publicError(domain, 'SOURCE_DATA_MISMATCH', `${domain[0].toUpperCase()}${domain.slice(1)} search arguments did not match the validated request.`) as TResult;
    }

    stage = 'structured_output_processing';
    const structuredValue = finalStructuredValue(events, agent.name);
    structuredOutputObserved = structuredValue !== undefined;
    const structured = selectedRecordIdsSchema.safeParse(structuredValue);
    if (!structured.success) {
      const rejectedResponses = getResponses(events, 'set_model_response');
      const schemaRejected = rejectedResponses.some(containsError);
      const invalidOutput = schemaRejected || (!modelFailed && structuredValue === undefined);
      emitDiagnostic({
        domain,
        correlationId,
        ...(invocationId ? { invocationId } : {}),
        stage: 'structured_output_processing',
        searchCallObserved,
        toolResponseObserved,
        structuredOutputObserved,
      });
      return publicError(domain, invalidOutput ? 'INVALID_STRUCTURED_OUTPUT' : 'MODEL_EXECUTION_FAILED', invalidOutput ? detail.invalid : undefined) as TResult;
    }
    const records = (authoritative as { results: Array<{ id: string }> }).results;
    const ids = structured.data.recordIds;
    if (new Set(ids).size !== ids.length || ids.length !== records.length || ids.some((id) => !records.some((record) => record.id === id))) {
      return publicError(domain, 'SOURCE_DATA_MISMATCH', `${domain[0].toUpperCase()}${domain.slice(1)} response did not match the authoritative search records.`) as TResult;
    }
    return options.resultSchema.parse(authoritative);
  } catch (error) {
    searchCallObserved ||= getCalls(events, detail.tool).length > 0;
    toolResponseObserved ||= getResponses(events, detail.tool).length > 0;
    structuredOutputObserved ||= finalStructuredValue(events, agent.name) !== undefined;
    emitDiagnostic({
      domain,
      correlationId,
      ...(invocationId ? { invocationId } : {}),
      stage,
      ...exceptionFields(error),
      searchCallObserved,
      toolResponseObserved,
      structuredOutputObserved,
    });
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
