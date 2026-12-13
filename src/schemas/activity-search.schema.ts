import { z } from 'zod';

export const activitySearchSchema = z
  .object({
    city: z.string().trim().min(1).describe('Required city where the activity takes place.'),
    maxPricePerPerson: z
      .number()
      .nonnegative()
      .optional()
      .describe('Optional maximum cost per person in INR; use 0 to find free activities.'),
    category: z.string().trim().min(1).optional().describe('Optional activity category to match.'),
    maxDurationHours: z
      .number()
      .refine((duration) => duration > 0, 'Duration must be positive.')
      .optional()
      .describe('Optional maximum activity duration in hours. Must be greater than zero.'),
  })
  .strict();
