import {
  classifiedErrorSchema,
  type ClassifiedError,
  type ErrorCategory,
  type ErrorCode,
  type Retryability,
} from '../schemas/classified-error.schema.js';

export type VerifiedProviderDisposition = 'temporary_throttling' | 'quota_exhausted';

type Policy = { category: ErrorCategory; retryability: Retryability; code: ErrorCode };

const safeMessages: Record<ErrorCode, string> = {
  INVALID_RESEARCH_INPUT: 'Research input failed validation.',
  INVALID_STRUCTURED_OUTPUT: 'Structured model output failed validation.',
  TOOL_EXECUTION_FAILED: 'The research tool could not complete its search.',
  PROVIDER_HTTP_ERROR: 'The model provider could not complete the request.',
  PROVIDER_ERROR: 'The model provider reported an error.',
  PROVIDER_RATE_LIMITED: 'The model provider temporarily limited the request.',
  PROVIDER_QUOTA_EXHAUSTED: 'The available provider quota is exhausted.',
  NETWORK_CONNECTION_FAILED: 'A network connection to the provider failed.',
  REQUEST_TIMEOUT: 'The provider request timed out.',
  SOURCE_DATA_MISMATCH: 'The model response did not match authoritative research data.',
  MISSING_AUTHORITATIVE_TOOL_RESULTS: 'Authoritative search results were not returned.',
  MODEL_EXECUTION_FAILED: 'Model execution failed without a more specific verified cause.',
  INTERNAL_ERROR: 'An internal research error occurred.',
  UNKNOWN_ERROR: 'The research failure could not be classified.',
};

function make(policy: Policy, httpStatus?: number): ClassifiedError {
  const candidate = {
    ...policy,
    message: safeMessages[policy.code],
    ...(httpStatus === undefined ? {} : { httpStatus }),
  };
  try {
    return classifiedErrorSchema.parse(candidate);
  } catch {
    return classifiedErrorSchema.parse({
      category: 'UNKNOWN', code: 'UNKNOWN_ERROR', retryability: 'non_retryable',
      message: safeMessages.UNKNOWN_ERROR,
    });
  }
}

const unknownFailure = () => make({ category: 'UNKNOWN', code: 'UNKNOWN_ERROR', retryability: 'non_retryable' });

function httpPolicy(status: number): Policy {
  switch (status) {
    case 401: return { category: 'AUTHENTICATION', code: 'PROVIDER_HTTP_ERROR', retryability: 'non_retryable' };
    case 403: return { category: 'AUTHORIZATION', code: 'PROVIDER_HTTP_ERROR', retryability: 'non_retryable' };
    case 408: return { category: 'TIMEOUT', code: 'PROVIDER_HTTP_ERROR', retryability: 'conditional' };
    case 429: return { category: 'RATE_LIMIT', code: 'PROVIDER_HTTP_ERROR', retryability: 'conditional' };
    case 500: return { category: 'PROVIDER', code: 'PROVIDER_HTTP_ERROR', retryability: 'conditional' };
    case 502:
    case 503: return { category: 'PROVIDER', code: 'PROVIDER_HTTP_ERROR', retryability: 'retryable' };
    case 504: return { category: 'PROVIDER', code: 'PROVIDER_HTTP_ERROR', retryability: 'conditional' };
    default: return { category: 'PROVIDER', code: 'PROVIDER_HTTP_ERROR', retryability: 'non_retryable' };
  }
}

function fromStatus(status: number): ClassifiedError {
  return make(httpPolicy(status), status);
}

/** Classifies an exception without reading or retaining arbitrary message text. */
export function classifyException(
  thrown: unknown,
  options: { verifiedProviderDisposition?: VerifiedProviderDisposition } = {},
): ClassifiedError {
  try {
    if (!(thrown instanceof Error)) return unknownFailure();
    const chain: Error[] = [];
    const seen = new Set<object>();
    let current: unknown = thrown;
    for (let depth = 0; depth < 6 && current instanceof Error && !seen.has(current); depth += 1) {
      seen.add(current);
      chain.push(current);
      try { current = current.cause; } catch { current = undefined; }
    }

    // Explicit, allowlisted evidence can refine only a generic 429 (or an absent status).
    // RESOURCE_EXHAUSTED and message text are not such evidence.
    const apiStatuses = chain
      .filter((error) => ['ApiError', 'APIError', 'BadRequestError', 'AuthenticationError', 'PermissionDeniedError', 'NotFoundError', 'RateLimitError', 'InternalServerError', 'UnprocessableEntityError'].includes(error.name))
      .map((error) => readStatus(error))
      .filter((status): status is number => status !== undefined);
    const status = apiStatuses[0];
    if (options.verifiedProviderDisposition && (status === undefined || status === 429)) {
      return options.verifiedProviderDisposition === 'temporary_throttling'
        ? make({ category: 'RATE_LIMIT', code: 'PROVIDER_RATE_LIMITED', retryability: 'retryable' }, status)
        : make({ category: 'QUOTA', code: 'PROVIDER_QUOTA_EXHAUSTED', retryability: 'non_retryable' }, status);
    }
    if (status !== undefined) return fromStatus(status);

    if (chain.some((error) => ['APIConnectionTimeoutError', 'RequestTimeoutError', 'TimeoutError'].includes(error.name))) {
      return make({ category: 'TIMEOUT', code: 'REQUEST_TIMEOUT', retryability: 'conditional' });
    }
    if (chain.some((error) => readCode(error) === 'ETIMEDOUT')) {
      return make({ category: 'TIMEOUT', code: 'REQUEST_TIMEOUT', retryability: 'conditional' });
    }
    if (chain.some((error) => readCode(error) === 'ECONNRESET')) {
      return make({ category: 'NETWORK', code: 'NETWORK_CONNECTION_FAILED', retryability: 'retryable' });
    }
    if (chain.some((error) => ['AbortError', 'InvocationAbortedError'].includes(error.name) || ['ABORT_ERR', 'UND_ERR_ABORTED'].includes(readCode(error) ?? ''))) {
      return unknownFailure();
    }
    if (chain.some((error) => error instanceof TypeError || error instanceof ReferenceError || error instanceof RangeError || error instanceof SyntaxError)) {
      return make({ category: 'INTERNAL', code: 'INTERNAL_ERROR', retryability: 'non_retryable' });
    }
    return unknownFailure();
  } catch {
    return unknownFailure();
  }
}

/** Classifies an ADK event using only its code; event messages are never evidence. */
export function classifyAdkErrorEvent(event: unknown): ClassifiedError {
  try {
    if (typeof event !== 'object' || event === null) return unknownFailure();
    const rawCode = (event as { errorCode?: unknown }).errorCode;
    if (typeof rawCode !== 'string') return unknownFailure();
    if (/^[45]\d\d$/.test(rawCode)) return fromStatus(Number(rawCode));

    const providerPolicies: Record<string, Policy> = {
      INVALID_ARGUMENT: { category: 'VALIDATION', code: 'PROVIDER_ERROR', retryability: 'non_retryable' },
      FAILED_PRECONDITION: { category: 'PROVIDER', code: 'PROVIDER_ERROR', retryability: 'non_retryable' },
      OUT_OF_RANGE: { category: 'PROVIDER', code: 'PROVIDER_ERROR', retryability: 'non_retryable' },
      UNAUTHENTICATED: { category: 'AUTHENTICATION', code: 'PROVIDER_ERROR', retryability: 'non_retryable' },
      INVALID_API_KEY: { category: 'AUTHENTICATION', code: 'PROVIDER_ERROR', retryability: 'non_retryable' },
      API_KEY_INVALID: { category: 'AUTHENTICATION', code: 'PROVIDER_ERROR', retryability: 'non_retryable' },
      PERMISSION_DENIED: { category: 'AUTHORIZATION', code: 'PROVIDER_ERROR', retryability: 'non_retryable' },
      NOT_FOUND: { category: 'PROVIDER', code: 'PROVIDER_ERROR', retryability: 'non_retryable' },
      DEADLINE_EXCEEDED: { category: 'TIMEOUT', code: 'PROVIDER_ERROR', retryability: 'conditional' },
      ABORTED: { category: 'PROVIDER', code: 'PROVIDER_ERROR', retryability: 'non_retryable' },
      ALREADY_EXISTS: { category: 'PROVIDER', code: 'PROVIDER_ERROR', retryability: 'non_retryable' },
      CANCELLED: { category: 'PROVIDER', code: 'PROVIDER_ERROR', retryability: 'non_retryable' },
      DATA_LOSS: { category: 'PROVIDER', code: 'PROVIDER_ERROR', retryability: 'non_retryable' },
      INTERNAL: { category: 'PROVIDER', code: 'PROVIDER_ERROR', retryability: 'non_retryable' },
      UNAVAILABLE: { category: 'PROVIDER', code: 'PROVIDER_ERROR', retryability: 'non_retryable' },
    };
    const policy = providerPolicies[rawCode.toUpperCase()];
    if (policy) return make(policy);
    // In particular, RESOURCE_EXHAUSTED alone does not distinguish throttling from quota.
    return make({ category: 'UNKNOWN', code: 'MODEL_EXECUTION_FAILED', retryability: 'non_retryable' });
  } catch {
    return unknownFailure();
  }
}

/** Maps known application outcomes to safe internal classifications. */
export function classifyApplicationFailure(code: string): ClassifiedError {
  const policies: Partial<Record<ErrorCode, Policy>> = {
    INVALID_RESEARCH_INPUT: { category: 'VALIDATION', code: 'INVALID_RESEARCH_INPUT', retryability: 'non_retryable' },
    INVALID_STRUCTURED_OUTPUT: { category: 'STRUCTURED_OUTPUT', code: 'INVALID_STRUCTURED_OUTPUT', retryability: 'conditional' },
    TOOL_EXECUTION_FAILED: { category: 'TOOL_EXECUTION', code: 'TOOL_EXECUTION_FAILED', retryability: 'non_retryable' },
    SOURCE_DATA_MISMATCH: { category: 'INTERNAL', code: 'SOURCE_DATA_MISMATCH', retryability: 'non_retryable' },
    MISSING_AUTHORITATIVE_TOOL_RESULTS: { category: 'INTERNAL', code: 'MISSING_AUTHORITATIVE_TOOL_RESULTS', retryability: 'non_retryable' },
    MODEL_EXECUTION_FAILED: { category: 'UNKNOWN', code: 'MODEL_EXECUTION_FAILED', retryability: 'non_retryable' },
    INTERNAL_ERROR: { category: 'INTERNAL', code: 'INTERNAL_ERROR', retryability: 'non_retryable' },
    UNKNOWN_ERROR: { category: 'UNKNOWN', code: 'UNKNOWN_ERROR', retryability: 'non_retryable' },
  };
  try { return make(policies[code as ErrorCode] ?? { category: 'UNKNOWN', code: 'UNKNOWN_ERROR', retryability: 'non_retryable' }); }
  catch { return unknownFailure(); }
}

function readStatus(error: Error): number | undefined {
  try {
    const status = (error as Error & { status?: unknown }).status;
    return Number.isInteger(status) && typeof status === 'number' && status >= 400 && status <= 599 ? status : undefined;
  } catch { return undefined; }
}

function readCode(error: Error): string | undefined {
  try {
    const code = (error as Error & { code?: unknown }).code;
    return typeof code === 'string' && /^[A-Z0-9_]{1,32}$/.test(code) ? code : undefined;
  } catch { return undefined; }
}
