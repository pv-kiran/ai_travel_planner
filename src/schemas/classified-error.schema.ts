import { z } from 'zod';

export const errorCategorySchema = z.enum([
  'VALIDATION',
  'AUTHENTICATION',
  'AUTHORIZATION',
  'RATE_LIMIT',
  'QUOTA',
  'NETWORK',
  'TIMEOUT',
  'PROVIDER',
  'STRUCTURED_OUTPUT',
  'TOOL_EXECUTION',
  'INTERNAL',
  'UNKNOWN',
]);

export const retryabilitySchema = z.enum(['retryable', 'non_retryable', 'conditional']);

export const errorCodeSchema = z.enum([
  'INVALID_RESEARCH_INPUT',
  'INVALID_STRUCTURED_OUTPUT',
  'TOOL_EXECUTION_FAILED',
  'PROVIDER_HTTP_ERROR',
  'PROVIDER_ERROR',
  'PROVIDER_RATE_LIMITED',
  'PROVIDER_QUOTA_EXHAUSTED',
  'NETWORK_CONNECTION_FAILED',
  'REQUEST_TIMEOUT',
  'SOURCE_DATA_MISMATCH',
  'MISSING_AUTHORITATIVE_TOOL_RESULTS',
  'MODEL_EXECUTION_FAILED',
  'INTERNAL_ERROR',
  'UNKNOWN_ERROR',
]);

export const classifiedErrorSchema = z.object({
  category: errorCategorySchema,
  code: errorCodeSchema,
  retryability: retryabilitySchema,
  message: z.string().min(1),
  httpStatus: z.number().int().min(100).max(599).optional(),
}).strict().superRefine((error, context) => {
  const issue = (message: string) => context.addIssue({ code: 'custom', path: [], message });
  const expectedMessages: Record<z.infer<typeof errorCodeSchema>, string> = {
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

  if (error.message !== expectedMessages[error.code]) issue('Message must be the fixed safe message for its code.');

  const noHttpStatus = () => error.httpStatus === undefined;
  const expect = (category: z.infer<typeof errorCategorySchema>, retryability: z.infer<typeof retryabilitySchema>) => {
    if (error.category !== category || error.retryability !== retryability) issue('Category and retryability do not match the error code.');
  };

  switch (error.code) {
    case 'INVALID_RESEARCH_INPUT': expect('VALIDATION', 'non_retryable'); break;
    case 'INVALID_STRUCTURED_OUTPUT': expect('STRUCTURED_OUTPUT', 'conditional'); break;
    case 'TOOL_EXECUTION_FAILED': expect('TOOL_EXECUTION', 'non_retryable'); break;
    case 'SOURCE_DATA_MISMATCH':
    case 'MISSING_AUTHORITATIVE_TOOL_RESULTS':
    case 'INTERNAL_ERROR': expect('INTERNAL', 'non_retryable'); break;
    case 'MODEL_EXECUTION_FAILED':
    case 'UNKNOWN_ERROR': expect('UNKNOWN', 'non_retryable'); break;
    case 'NETWORK_CONNECTION_FAILED': expect('NETWORK', 'retryable'); break;
    case 'REQUEST_TIMEOUT': expect('TIMEOUT', 'conditional'); break;
    case 'PROVIDER_RATE_LIMITED':
      expect('RATE_LIMIT', 'retryable');
      if (error.httpStatus !== undefined && error.httpStatus !== 429) issue('Confirmed rate limiting may only carry HTTP 429.');
      break;
    case 'PROVIDER_QUOTA_EXHAUSTED':
      expect('QUOTA', 'non_retryable');
      if (error.httpStatus !== undefined && error.httpStatus !== 429) issue('Quota exhaustion may only carry HTTP 429.');
      break;
    case 'PROVIDER_ERROR':
      if (!noHttpStatus()) issue('Provider code errors do not carry an HTTP status.');
      if (!(['VALIDATION', 'AUTHENTICATION', 'AUTHORIZATION', 'TIMEOUT', 'PROVIDER'] as string[]).includes(error.category)) {
        issue('Provider category is not supported for this code.');
      }
      if (error.category === 'TIMEOUT') expect('TIMEOUT', 'conditional');
      else expect(error.category, 'non_retryable');
      break;
    case 'PROVIDER_HTTP_ERROR': {
      if (error.httpStatus === undefined || error.httpStatus < 400) {
        issue('Provider HTTP errors require a 4xx or 5xx status.');
        break;
      }
      const expected = httpPolicy(error.httpStatus);
      expect(expected.category, expected.retryability);
      break;
    }
  }
});

function httpPolicy(status: number): {
  category: z.infer<typeof errorCategorySchema>;
  retryability: z.infer<typeof retryabilitySchema>;
} {
  switch (status) {
    case 401: return { category: 'AUTHENTICATION', retryability: 'non_retryable' };
    case 403: return { category: 'AUTHORIZATION', retryability: 'non_retryable' };
    case 408: return { category: 'TIMEOUT', retryability: 'conditional' };
    case 429: return { category: 'RATE_LIMIT', retryability: 'conditional' };
    case 500: return { category: 'PROVIDER', retryability: 'conditional' };
    case 502:
    case 503: return { category: 'PROVIDER', retryability: 'retryable' };
    case 504: return { category: 'PROVIDER', retryability: 'conditional' };
    default: return { category: 'PROVIDER', retryability: 'non_retryable' };
  }
}

export type ErrorCategory = z.infer<typeof errorCategorySchema>;
export type ErrorCode = z.infer<typeof errorCodeSchema>;
export type Retryability = z.infer<typeof retryabilitySchema>;
export type ClassifiedError = z.infer<typeof classifiedErrorSchema>;
