import { z } from 'zod';

export const flightSearchSchema = z
  .object({
    from: z.string().trim().min(1),
    to: z.string().trim().min(1),
    maxPrice: z.number().nonnegative().optional(),
    maxStops: z.number().int().nonnegative().optional(),
  })
  .strict();
