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
import { classifyAdkErrorEvent, classifyApplicationFailure, classifyException } from './research-error-classifier.js';
import { ResearchErrorCapturePlugin } from './research-error-capture.plugin.js';
import type { ClassifiedError, ErrorCode } from '../schemas/classified-error.schema.js';
import type { ActivityResearchResult, FlightResearchResult, HotelResearchResult } from '../types/research-result.js';
import { ExecutionCancellationError } from './execution-cancellation.js';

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

export interface StructuredResearchOptions {
  model?: BaseLlm;
  /** Internal per-attempt correlation value supplied by the retry wrapper. */
  executionId?: string;
  /** Cooperative cancellation for this one Runner invocation. */
  abortSignal?: AbortSignal;
}

export interface StructuredResearchOutcome<TResult> {
  result: TResult;
  classification?: ClassifiedError;
}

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
  category?: ClassifiedError['category'];
  classificationCode?: ClassifiedError['code'];
  retryability?: ClassifiedError['retryability'];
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

function failedOutcome<TResult>(domain: Domain, code: ErrorCode, message?: string, classification = classifyApplicationFailure(code)): StructuredResearchOutcome<TResult> {
  return { result: publicError(domain, code, message) as TResult, classification };
}

function classificationFields(classification: ClassifiedError): Pick<ResearchDiagnostic, 'category' | 'classificationCode' | 'retryability' | 'providerHttpStatus'> {
  return {
    category: classification.category,
    classificationCode: classification.code,
    retryability: classification.retryability,
    ...(classification.httpStatus === undefined ? {} : { providerHttpStatus: classification.httpStatus }),
  };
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
}): Promise<StructuredResearchOutcome<TResult>> {
  const { domain, inputSchema } = options;
  const parsedInput = inputSchema.safeParse(options.input);
  if (!parsedInput.success) return failedOutcome(domain, 'INVALID_RESEARCH_INPUT');
  throwIfCancelled(options.options?.abortSignal);

  const agent = options.factory(options.options?.model);
  const appName = `structured-${domain}-research`;
  const userId = `research-${crypto.randomUUID()}`;
  const correlationId = options.options?.executionId ?? crypto.randomUUID();
  const sessionService = new InMemorySessionService();
  const errorCapture = new ResearchErrorCapturePlugin();
  const runner = new Runner({ appName, agent, sessionService, plugins: [errorCapture] });
  const events: CapturedEvent[] = [];
  const detail = descriptions[domain];
  let stage: DiagnosticStage = 'session_setup';
  let searchCallObserved = false;
  let toolResponseObserved = false;
  let structuredOutputObserved = false;
  let invocationId: string | undefined;
  try {
    throwIfCancelled(options.options?.abortSignal);
    const session = await sessionService.createSession({ appName, userId });
    throwIfCancelled(options.options?.abortSignal);
    stage = 'runner_execution';
    for await (const event of runner.runAsync({
      userId,
      sessionId: session.id,
      newMessage: { role: 'user', parts: [{ text: JSON.stringify(parsedInput.data) }] },
      ...(options.options?.abortSignal ? { abortSignal: options.options.abortSignal } : {}),
    })) {
      const captured = event as CapturedEvent;
      events.push(captured);
      invocationId ??= typeof captured.invocationId === 'string' ? captured.invocationId : undefined;
    }
    // ADK may end iteration normally after a synthetic abort event, or yield nothing for pre-abort.
    throwIfCancelled(options.options?.abortSignal);

    stage = 'event_processing';
    const calls = getCalls(events, detail.tool);
    const responses = getResponses(events, detail.tool);
    searchCallObserved = calls.length > 0;
    toolResponseObserved = responses.length > 0;
    structuredOutputObserved = finalStructuredValue(events, agent.name) !== undefined;
    for (const event of events.filter((entry) => entry.errorCode || entry.errorMessage)) {
      const eventClassification = modelEventClassification(events, errorCapture, event);
      emitDiagnostic({
        domain,
        correlationId,
        ...(typeof event.invocationId === 'string' ? { invocationId: event.invocationId } : invocationId ? { invocationId } : {}),
        stage: 'adk_error_event',
        ...classificationFields(eventClassification),
        ...safeEventErrorFields(event),
        searchCallObserved,
        toolResponseObserved,
        structuredOutputObserved,
      });
    }
    const modelFailed = events.some((event) => event.errorCode || event.errorMessage);
    if (calls.length === 0 || responses.length === 0) {
      const modelErrorEvent = [...events].reverse().find((event) => event.errorCode || event.errorMessage);
      const classification = modelErrorEvent
        ? modelEventClassification(events, errorCapture, modelErrorEvent)
        : classifyApplicationFailure('MISSING_AUTHORITATIVE_TOOL_RESULTS');
      if (!modelFailed) emitDiagnostic({
        domain,
        correlationId,
        ...(invocationId ? { invocationId } : {}),
        stage: 'missing_execution_output',
        searchCallObserved,
        toolResponseObserved,
        structuredOutputObserved,
      });
      return failedOutcome(
        domain,
        modelFailed ? 'MODEL_EXECUTION_FAILED' : 'MISSING_AUTHORITATIVE_TOOL_RESULTS',
        modelFailed ? undefined : detail.missing,
        classification,
      );
    }
    if (calls.length !== 1 || responses.length !== 1) {
      return failedOutcome(
        domain,
        'SOURCE_DATA_MISMATCH',
        `${domain[0].toUpperCase()}${domain.slice(1)} research returned ambiguous tool results.`,
      );
    }

    stage = 'result_validation';
    const response = findToolPayload(responses[0], options.recordsKey);
    if (containsError(responses[0])) {
      const responseEvent = events.find((event) => (event.content?.parts ?? []).some((part) => part.functionResponse?.name === detail.tool));
      const capturedToolFailure = errorCapture.getToolFailure(responseEvent?.invocationId, detail.tool);
      const classification = capturedToolFailure && capturedToolFailure.category !== 'UNKNOWN'
        ? capturedToolFailure
        : classifyApplicationFailure('TOOL_EXECUTION_FAILED');
      emitDiagnostic({
        domain, correlationId,
        ...(invocationId ? { invocationId } : {}),
        stage: 'tool_response_validation',
        ...classificationFields(classification),
        searchCallObserved, toolResponseObserved, structuredOutputObserved,
      });
      return failedOutcome(domain, 'TOOL_EXECUTION_FAILED', undefined, classification);
    }
    if (response === undefined) return failedOutcome(domain, 'SOURCE_DATA_MISMATCH');
    let authoritative: TResult;
    try { authoritative = options.adapt(response); } catch (error) {
      emitDiagnostic({
        domain,
        correlationId,
        ...(invocationId ? { invocationId } : {}),
        stage: 'tool_response_validation',
        ...classificationFields(classifyApplicationFailure('SOURCE_DATA_MISMATCH')),
        ...exceptionFields(error),
        searchCallObserved,
        toolResponseObserved,
        structuredOutputObserved,
      });
      return failedOutcome(domain, 'SOURCE_DATA_MISMATCH');
    }

    const actualArgs = calls[0].functionCall?.args;
    if (!isDeepStrictEqual(actualArgs, parsedInput.data)) {
      return failedOutcome(domain, 'SOURCE_DATA_MISMATCH', `${domain[0].toUpperCase()}${domain.slice(1)} search arguments did not match the validated request.`);
    }

    stage = 'structured_output_processing';
    const structuredValue = finalStructuredValue(events, agent.name);
    structuredOutputObserved = structuredValue !== undefined;
    const structured = selectedRecordIdsSchema.safeParse(structuredValue);
    if (!structured.success) {
      const rejectedResponses = getResponses(events, 'set_model_response');
      const schemaRejected = rejectedResponses.some(containsError);
      const invalidOutput = schemaRejected || (!modelFailed && structuredValue === undefined);
      const classification = invalidOutput
        ? classifyApplicationFailure('INVALID_STRUCTURED_OUTPUT')
        : (modelErrorEventFor(events)
          ? modelEventClassification(events, errorCapture, modelErrorEventFor(events)!)
          : classifyApplicationFailure('MODEL_EXECUTION_FAILED'));
      emitDiagnostic({
        domain,
        correlationId,
        ...(invocationId ? { invocationId } : {}),
        stage: 'structured_output_processing',
        ...classificationFields(classification),
        searchCallObserved,
        toolResponseObserved,
        structuredOutputObserved,
      });
      return failedOutcome(domain, invalidOutput ? 'INVALID_STRUCTURED_OUTPUT' : 'MODEL_EXECUTION_FAILED', invalidOutput ? detail.invalid : undefined, classification);
    }
    const records = (authoritative as { results: Array<{ id: string }> }).results;
    const ids = structured.data.recordIds;
    if (new Set(ids).size !== ids.length || ids.length !== records.length || ids.some((id) => !records.some((record) => record.id === id))) {
      return failedOutcome(domain, 'SOURCE_DATA_MISMATCH', `${domain[0].toUpperCase()}${domain.slice(1)} response did not match the authoritative search records.`);
    }
    return { result: options.resultSchema.parse(authoritative) };
  } catch (error) {
    if (error instanceof ExecutionCancellationError) throw error;
    searchCallObserved ||= getCalls(events, detail.tool).length > 0;
    toolResponseObserved ||= getResponses(events, detail.tool).length > 0;
    structuredOutputObserved ||= finalStructuredValue(events, agent.name) !== undefined;
    const classification = stage === 'runner_execution' || stage === 'session_setup'
      ? classifyException(error)
      : classifyApplicationFailure('INTERNAL_ERROR');
    emitDiagnostic({
      domain,
      correlationId,
      ...(invocationId ? { invocationId } : {}),
      stage,
      ...classificationFields(classification),
      ...exceptionFields(error),
      searchCallObserved,
      toolResponseObserved,
      structuredOutputObserved,
    });
    return failedOutcome(domain, 'MODEL_EXECUTION_FAILED', undefined, classification);
  } finally {
    await runner.close();
  }
}

function throwIfCancelled(signal?: AbortSignal): void {
  if (!signal?.aborted) return;
  const reason = signal.reason;
  if (reason instanceof ExecutionCancellationError) throw reason;
  throw new ExecutionCancellationError('PARENT_CANCELLED');
}

export function runFlightResearchDetailed(input: unknown, options?: StructuredResearchOptions): Promise<StructuredResearchOutcome<FlightResearchResult>> {
  return execute({ domain: 'flight', input, inputSchema: flightSearchSchema, factory: createStructuredFlightAgent,
    recordsKey: 'flights', adapt: toFlightResearchResult, resultSchema: flightResearchResultSchema, options });
}

export function runFlightResearch(input: unknown, options?: StructuredResearchOptions): Promise<FlightResearchResult> {
  return runFlightResearchDetailed(input, options).then(({ result }) => result);
}

export function runHotelResearchDetailed(input: unknown, options?: StructuredResearchOptions): Promise<StructuredResearchOutcome<HotelResearchResult>> {
  return execute({ domain: 'hotel', input, inputSchema: hotelSearchSchema, factory: createStructuredHotelAgent,
    recordsKey: 'hotels', adapt: toHotelResearchResult, resultSchema: hotelResearchResultSchema, options });
}

export function runHotelResearch(input: unknown, options?: StructuredResearchOptions): Promise<HotelResearchResult> {
  return runHotelResearchDetailed(input, options).then(({ result }) => result);
}

export function runActivityResearchDetailed(input: unknown, options?: StructuredResearchOptions): Promise<StructuredResearchOutcome<ActivityResearchResult>> {
  return execute({ domain: 'activity', input, inputSchema: activitySearchSchema, factory: createStructuredActivityAgent,
    recordsKey: 'activities', adapt: toActivityResearchResult, resultSchema: activityResearchResultSchema, options });
}

export function runActivityResearch(input: unknown, options?: StructuredResearchOptions): Promise<ActivityResearchResult> {
  return runActivityResearchDetailed(input, options).then(({ result }) => result);
}

function modelErrorEventFor(events: CapturedEvent[]): CapturedEvent | undefined {
  return [...events].reverse().find((event) => event.errorCode || event.errorMessage);
}

function modelEventClassification(events: CapturedEvent[], capture: ResearchErrorCapturePlugin, event: CapturedEvent): ClassifiedError {
  const invocationId = event.invocationId;
  const sameInvocationEvents = invocationId
    ? events.filter((candidate) => candidate.invocationId === invocationId && (candidate.errorCode || candidate.errorMessage)).length
    : 0;
  // With multiple terminal error events, invocation ID alone cannot associate the original exception safely.
  if (sameInvocationEvents === 1) {
    const captured = capture.getModelFailure(invocationId);
    if (captured && captured.category !== 'UNKNOWN') return captured;
  }
  return classifyAdkErrorEvent(event);
}
