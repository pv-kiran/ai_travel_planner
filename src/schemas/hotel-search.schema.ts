import { z } from 'zod';

export const hotelSearchSchema = z
  .object({
    city: z.string().trim().min(1).describe('Required city where the hotel is located.'),
    maxPricePerNight: z
      .number()
      .nonnegative()
      .optional()
      .describe('Optional maximum room price per night in INR.'),
    minRating: z
      .number()
      .min(0)
      .max(5)
      .optional()
      .describe('Optional minimum hotel rating from 0 to 5.'),
    amenities: z
      .array(z.string().trim().min(1))
      .optional()
      .describe('Optional amenities; every listed amenity must match.'),
  })
  .strict();
