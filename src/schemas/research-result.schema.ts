import { z } from 'zod';
import { activityRecordSchema, flightRecordSchema, hotelRecordSchema } from './travel-record.schema.js';

const errorCodeSchema = z.enum([
  'INVALID_RESEARCH_INPUT',
  'TOOL_EXECUTION_FAILED',
  'MODEL_EXECUTION_FAILED',
  'INVALID_STRUCTURED_OUTPUT',
  'SOURCE_DATA_MISMATCH',
  'MISSING_AUTHORITATIVE_TOOL_RESULTS',
]);

function successResultSchema<T extends z.ZodType>(recordSchema: T) {
  return z.object({
    status: z.literal('success'),
    source: z.literal('mock_dataset'),
    count: z.number().finite().int().positive(),
    results: z.array(recordSchema).min(1),
  }).strict().superRefine((result, context) => {
    if (result.count !== result.results.length) {
      context.addIssue({ code: 'custom', path: ['count'], message: 'Count must match results length.' });
    }
    const ids = result.results.map((record) => (record as { id: string }).id);
    if (new Set(ids).size !== ids.length) {
      context.addIssue({ code: 'custom', path: ['results'], message: 'Record IDs must be unique.' });
    }
  });
}

function noResultsSchema() {
  return z.object({
    status: z.literal('no_results'),
    source: z.literal('mock_dataset'),
    count: z.literal(0),
    results: z.tuple([]),
  }).strict();
}

function errorResultSchema(domain: string) {
  return z.object({
    status: z.literal('error'),
    code: errorCodeSchema,
    message: z.string().min(1),
  }).strict().describe(`${domain} research error with an application-controlled message.`);
}

export const flightResearchResultSchema = z.discriminatedUnion('status', [
  successResultSchema(flightRecordSchema), noResultsSchema(), errorResultSchema('Flight'),
]);
export const hotelResearchResultSchema = z.discriminatedUnion('status', [
  successResultSchema(hotelRecordSchema), noResultsSchema(), errorResultSchema('Hotel'),
]);
export const activityResearchResultSchema = z.discriminatedUnion('status', [
  successResultSchema(activityRecordSchema), noResultsSchema(), errorResultSchema('Activity'),
]);

/** Minimal model-facing contract; authoritative complete records come from the tool response. */
export const selectedRecordIdsSchema = z.object({
  recordIds: z.array(z.string().refine((value) => value.trim().length > 0)),
}).strict();
