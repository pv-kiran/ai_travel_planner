import { z } from 'zod';

export const activitySearchSchema = z
  .object({
    city: z.string().trim().min(1),
    maxPricePerPerson: z.number().nonnegative().optional(),
    category: z.string().trim().min(1).optional(),
    maxDurationHours: z.number().positive().optional(),
  })
  .strict();
