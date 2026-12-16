import { z } from 'zod';

const recordId = z.string().trim().min(1, 'Record ID must not be empty.');

/** IDs selected from the current research result; prices and quantities are never caller supplied. */
export const itinerarySelectionSchema = z.object({
  flightId: recordId,
  hotelId: recordId.nullable(),
  activityIds: z.array(recordId).refine((ids) => new Set(ids).size === ids.length, {
    message: 'Activity IDs must be unique.',
  }),
}).strict();

export type ItinerarySelection = z.infer<typeof itinerarySelectionSchema>;
