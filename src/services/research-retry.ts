import { randomUUID } from 'node:crypto';
import type { ClassifiedError } from '../schemas/classified-error.schema.js';
import { DEFAULT_RETRY_POLICY } from '../constants/retry-policy.js';
import { activitySearchSchema } from '../schemas/activity-search.schema.js';
import { flightSearchSchema } from '../schemas/flight-search.schema.js';
import { hotelSearchSchema } from '../schemas/hotel-search.schema.js';
import type { RetryPolicy } from '../schemas/retry-policy.schema.js';
import type { ActivityResearchResult, FlightResearchResult, HotelResearchResult } from '../types/research-result.js';
import type { RetryExecutionEvent, RetryExecutionResult } from '../types/retry-policy.js';
import {
  runActivityResearchDetailed,
  runFlightResearchDetailed,
  runHotelResearchDetailed,
  type StructuredResearchOptions,
} from './structured-research.js';
import { executeWithRetry, type RetryDependencies } from './retry-executor.js';

export interface ResearchRetryOptions extends StructuredResearchOptions {
  retryPolicy?: RetryPolicy;
  retryDependencies?: Pick<Partial<RetryDependencies>, 'sleep' | 'random'>;
}

export type ResearchRetryExecution<T> = RetryExecutionResult<{
  result: T;
  classification?: ClassifiedError;
}>;

function debugEnabled(): boolean { return process.env.TRAVEL_RESEARCH_DEBUG === 'true'; }

function writeRetryDiagnostic(domain: 'flight' | 'hotel' | 'activity', retryCorrelationId: string, attemptIds: Map<number, string>, event: RetryExecutionEvent): void {
  try {
    if (!debugEnabled()) return;
    const common = { domain, retryCorrelationId };
    let record: Record<string, unknown>;
    if (event.type === 'attempt_started') {
      record = { ...common, event: event.type, attempt: event.attempt, maxAttempts: event.maxAttempts, attemptExecutionId: attemptIds.get(event.attempt) };
    } else if (event.type === 'attempt_completed') {
      record = {
        ...common, event: event.type, attempt: event.attempt, maxAttempts: event.maxAttempts,
        attemptExecutionId: attemptIds.get(event.attempt), resultStatus: event.resultStatus,
        ...(event.classification ? classificationFields(event.classification) : {}),
      };
    } else if (event.type === 'retry_scheduled') {
      record = {
        ...common, event: event.type, attempt: event.attempt, maxAttempts: event.maxAttempts,
        attemptExecutionId: attemptIds.get(event.attempt), ...classificationFields(event.classification),
        calculatedBackoffMs: event.backoffMs, requestedDelayMs: event.delayMs,
        totalRequestedBackoffMs: event.totalBackoffMs,
      };
    } else {
      record = {
        ...common, event: event.type, attempts: event.attempts, retries: event.retries,
        maxAttempts: event.maxAttempts, totalRequestedBackoffMs: event.totalBackoffMs,
        terminationReason: event.terminationReason,
        ...(event.classification ? classificationFields(event.classification) : {}),
      };
    }
    console.error(`[travel-research-retry] ${JSON.stringify(record)}`);
  } catch {
    // Retry diagnostics are best-effort and cannot alter research execution.
  }
}

function classificationFields(classification: ClassifiedError): Record<string, unknown> {
  return {
    category: classification.category,
    classificationCode: classification.code,
    retryability: classification.retryability,
    ...(classification.httpStatus === undefined ? {} : { httpStatus: classification.httpStatus }),
  };
}

async function runWithRetry<T extends { status: string }>(
  domain: 'flight' | 'hotel' | 'activity',
  input: unknown,
  schema: { safeParse(value: unknown): { success: true; data: unknown } | { success: false } },
  run: (attemptInput: unknown, options: StructuredResearchOptions) => Promise<{ result: T; classification?: ClassifiedError }>,
  options: ResearchRetryOptions = {},
): Promise<ResearchRetryExecution<T>> {
  const policy = options.retryPolicy ?? DEFAULT_RETRY_POLICY;
  // Take one validated snapshot; each attempt gets its own clone.
  const parsed = schema.safeParse(input);
  const snapshot = parsed.success ? structuredClone(parsed.data) : undefined;
  const retryCorrelationId = randomUUID();
  const attemptIds = new Map<number, string>();
  let attemptNumber = 0;
  const onEvent = (event: RetryExecutionEvent) => {
    if (event.type === 'attempt_started') {
      attemptNumber = event.attempt;
      attemptIds.set(event.attempt, randomUUID());
    }
    writeRetryDiagnostic(domain, retryCorrelationId, attemptIds, event);
  };
  const outcome = await executeWithRetry(
    () => {
      const executionId = attemptIds.get(attemptNumber) ?? randomUUID();
      const attemptInput = parsed.success ? structuredClone(snapshot) : input;
      return run(attemptInput, { ...(options.model ? { model: options.model } : {}), executionId });
    },
    policy,
    { ...options.retryDependencies, onEvent },
  );
  return outcome;
}

export function runFlightResearchWithRetryDetailed(input: unknown, options: ResearchRetryOptions = {}): Promise<ResearchRetryExecution<FlightResearchResult>> {
  return runWithRetry('flight', input, flightSearchSchema, (attemptInput, attemptOptions) => runFlightResearchDetailed(attemptInput, attemptOptions), options);
}

export async function runFlightResearchWithRetry(input: unknown, options: ResearchRetryOptions = {}): Promise<FlightResearchResult> {
  return (await runFlightResearchWithRetryDetailed(input, options)).outcome.result;
}

export function runHotelResearchWithRetryDetailed(input: unknown, options: ResearchRetryOptions = {}): Promise<ResearchRetryExecution<HotelResearchResult>> {
  return runWithRetry('hotel', input, hotelSearchSchema, (attemptInput, attemptOptions) => runHotelResearchDetailed(attemptInput, attemptOptions), options);
}

export async function runHotelResearchWithRetry(input: unknown, options: ResearchRetryOptions = {}): Promise<HotelResearchResult> {
  return (await runHotelResearchWithRetryDetailed(input, options)).outcome.result;
}

export function runActivityResearchWithRetryDetailed(input: unknown, options: ResearchRetryOptions = {}): Promise<ResearchRetryExecution<ActivityResearchResult>> {
  return runWithRetry('activity', input, activitySearchSchema, (attemptInput, attemptOptions) => runActivityResearchDetailed(attemptInput, attemptOptions), options);
}

export async function runActivityResearchWithRetry(input: unknown, options: ResearchRetryOptions = {}): Promise<ActivityResearchResult> {
  return (await runActivityResearchWithRetryDetailed(input, options)).outcome.result;
}
