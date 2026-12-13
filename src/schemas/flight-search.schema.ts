import { z } from 'zod';

export const flightSearchSchema = z
  .object({
    from: z.string().trim().min(1).describe('Required origin city name.'),
    to: z.string().trim().min(1).describe('Required destination city name.'),
    maxPrice: z
      .number()
      .nonnegative()
      .optional()
      .describe('Optional maximum one-way fare per person in INR.'),
    maxStops: z
      .number()
      .int()
      .nonnegative()
      .optional()
      .describe('Optional maximum number of stops; use 0 for direct flights.'),
  })
  .strict();
