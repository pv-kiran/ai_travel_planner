import { z } from 'zod';
import {
  activityResearchResultSchema,
  flightResearchResultSchema,
  hotelResearchResultSchema,
} from '../schemas/research-result.schema.js';
import { activityRecordSchema, flightRecordSchema, hotelRecordSchema } from '../schemas/travel-record.schema.js';
import type { ActivityResearchResult, FlightResearchResult, HotelResearchResult } from '../types/research-result.js';

const flightToolResponseSchema = z.object({ source: z.literal('mock_dataset'), count: z.number().finite().int().nonnegative(), flights: z.array(flightRecordSchema) }).strict();
const hotelToolResponseSchema = z.object({ source: z.literal('mock_dataset'), count: z.number().finite().int().nonnegative(), hotels: z.array(hotelRecordSchema) }).strict();
const activityToolResponseSchema = z.object({ source: z.literal('mock_dataset'), count: z.number().finite().int().nonnegative(), activities: z.array(activityRecordSchema) }).strict();

function validateCountAndIds(records: readonly { id: string }[], count: number): void {
  if (count !== records.length) throw new Error('Tool count does not match its records.');
  if (new Set(records.map(({ id }) => id)).size !== records.length) throw new Error('Tool response contains duplicate record IDs.');
}

function flightResult(response: unknown): FlightResearchResult {
  const parsed = flightToolResponseSchema.parse(response);
  validateCountAndIds(parsed.flights, parsed.count);
  const result = parsed.count === 0
    ? { status: 'no_results' as const, source: parsed.source, count: 0 as const, results: [] as [] }
    : { status: 'success' as const, source: parsed.source, count: parsed.count, results: parsed.flights.map((flight) => ({ ...flight })) };
  return flightResearchResultSchema.parse(result) as FlightResearchResult;
}

function hotelResult(response: unknown): HotelResearchResult {
  const parsed = hotelToolResponseSchema.parse(response);
  validateCountAndIds(parsed.hotels, parsed.count);
  const result = parsed.count === 0
    ? { status: 'no_results' as const, source: parsed.source, count: 0 as const, results: [] as [] }
    : { status: 'success' as const, source: parsed.source, count: parsed.count, results: parsed.hotels.map((hotel) => ({ ...hotel, amenities: [...hotel.amenities] })) };
  return hotelResearchResultSchema.parse(result) as HotelResearchResult;
}

function activityResult(response: unknown): ActivityResearchResult {
  const parsed = activityToolResponseSchema.parse(response);
  validateCountAndIds(parsed.activities, parsed.count);
  const result = parsed.count === 0
    ? { status: 'no_results' as const, source: parsed.source, count: 0 as const, results: [] as [] }
    : { status: 'success' as const, source: parsed.source, count: parsed.count, results: parsed.activities.map((activity) => ({ ...activity })) };
  return activityResearchResultSchema.parse(result) as ActivityResearchResult;
}

export const toFlightResearchResult = flightResult;
export const toHotelResearchResult = hotelResult;
export const toActivityResearchResult = activityResult;
