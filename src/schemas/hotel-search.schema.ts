import { z } from 'zod';

export const hotelSearchSchema = z
  .object({
    city: z.string().trim().min(1),
    maxPricePerNight: z.number().nonnegative().optional(),
    minRating: z.number().min(0).max(5).optional(),
    amenities: z.array(z.string().trim().min(1)).optional(),
  })
  .strict();
