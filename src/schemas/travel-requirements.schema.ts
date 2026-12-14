import { z } from 'zod';

const nonEmptyText = z.string().trim().min(1);
const finiteNonNegativeNumber = z.number().finite().nonnegative();
const finitePositiveNumber = z
  .number()
  .finite()
  .refine((value) => value > 0, 'Value must be greater than zero.');
const positiveInteger = z
  .number()
  .finite()
  .int()
  .refine((value) => value > 0, 'Value must be a positive integer.');

const travelPreferenceFields = {
  maxFlightPrice: finiteNonNegativeNumber
    .optional()
    .describe('Optional maximum one-way flight fare per person in INR.'),
  maxFlightStops: z
    .number()
    .finite()
    .int()
    .nonnegative()
    .optional()
    .describe('Optional maximum flight stops; zero means a direct flight.'),
  maxHotelPricePerNight: finiteNonNegativeNumber
    .optional()
    .describe('Optional maximum hotel room rate per night in INR.'),
  minHotelRating: z
    .number()
    .finite()
    .min(0)
    .max(5)
    .optional()
    .describe('Optional minimum hotel rating from zero to five.'),
  hotelAmenities: z
    .array(nonEmptyText)
    .optional()
    .describe('Optional hotel amenities; each supplied amenity is trimmed.'),
  maxActivityPricePerPerson: finiteNonNegativeNumber
    .optional()
    .describe('Optional maximum activity price per person in INR.'),
  activityCategory: nonEmptyText.optional().describe('Optional activity category.'),
  maxActivityDurationHours: finitePositiveNumber
    .optional()
    .describe('Optional maximum activity duration in hours; must be greater than zero.'),
};

const travelRequirementsFields = {
  departure: nonEmptyText.describe('Departure city name; any non-empty city is accepted.'),
  destination: nonEmptyText.describe('Destination city name; any non-empty city is accepted.'),
  totalBudget: finitePositiveNumber.describe(
    'Total budget for the entire trip for all travellers, in INR; must be greater than zero.',
  ),
  travellers: positiveInteger.describe('Number of travellers; must be a positive integer.'),
  durationDays: positiveInteger.describe('Trip duration in days; must be a positive integer.'),
};

function addDifferentCitiesRule(
  requirements: { departure?: string; destination?: string },
  context: z.RefinementCtx,
): void {
  const { departure, destination } = requirements;
  if (
    departure !== undefined &&
    destination !== undefined &&
    departure.toLowerCase() === destination.toLowerCase()
  ) {
    context.addIssue({
      code: 'custom',
      path: ['destination'],
      message: 'Departure and destination must be different cities.',
    });
  }
}

/** Optional search-like preferences stored separately from mandatory trip requirements. */
export const travelPreferencesSchema = z.object(travelPreferenceFields).strict();

/** A validated, possibly incomplete set of requirements. The empty object is a valid starting point. */
export const partialTravelRequirementsSchema = z
  .object({
    departure: travelRequirementsFields.departure.optional(),
    destination: travelRequirementsFields.destination.optional(),
    totalBudget: travelRequirementsFields.totalBudget.optional(),
    travellers: travelRequirementsFields.travellers.optional(),
    durationDays: travelRequirementsFields.durationDays.optional(),
    preferences: travelPreferencesSchema.optional(),
  })
  .strict()
  .superRefine(addDifferentCitiesRule);

/** All five mandatory trip requirements, with optional search preferences. */
export const travelRequirementsSchema = z
  .object({
    ...travelRequirementsFields,
    preferences: travelPreferencesSchema.optional(),
  })
  .strict()
  .superRefine(addDifferentCitiesRule);

const travelPreferencesUpdateFields = {
  maxFlightPrice: finiteNonNegativeNumber
    .nullable()
    .optional()
    .describe('Optional one-way fare per person in INR; set to null to clear.'),
  maxFlightStops: z
    .number()
    .finite()
    .int()
    .nonnegative()
    .nullable()
    .optional()
    .describe('Optional maximum stops; zero is direct; set to null to clear.'),
  maxHotelPricePerNight: finiteNonNegativeNumber
    .nullable()
    .optional()
    .describe('Optional room rate per night in INR; set to null to clear.'),
  minHotelRating: z
    .number()
    .finite()
    .min(0)
    .max(5)
    .nullable()
    .optional()
    .describe('Optional minimum rating from zero to five; set to null to clear.'),
  hotelAmenities: z
    .array(nonEmptyText)
    .nullable()
    .optional()
    .describe('Optional amenity list, replacing the previous list; set to null to clear.'),
  maxActivityPricePerPerson: finiteNonNegativeNumber
    .nullable()
    .optional()
    .describe('Optional activity price per person in INR; set to null to clear.'),
  activityCategory: nonEmptyText
    .nullable()
    .optional()
    .describe('Optional activity category; set to null to clear.'),
  maxActivityDurationHours: finitePositiveNumber
    .nullable()
    .optional()
    .describe('Optional positive maximum duration in hours; set to null to clear.'),
};

/** A non-empty preference patch; null means remove that one preference. */
export const travelPreferencesUpdateSchema = z
  .object(travelPreferencesUpdateFields)
  .strict()
  .refine((preferences) => Object.values(preferences).some((value) => value !== undefined), {
    message: 'At least one preference update is required.',
  });

/** A non-empty patch to mandatory requirements and/or nested preferences. */
export const travelRequirementsUpdateSchema = z
  .object({
    departure: travelRequirementsFields.departure.optional().describe('Optional departure city update.'),
    destination: travelRequirementsFields.destination.optional().describe('Optional destination city update.'),
    totalBudget: travelRequirementsFields.totalBudget
      .optional()
      .describe('Optional total trip budget for all travellers in INR.'),
    travellers: travelRequirementsFields.travellers.optional().describe('Optional positive traveller count.'),
    durationDays: travelRequirementsFields.durationDays.optional().describe('Optional positive trip duration in days.'),
    preferences: travelPreferencesUpdateSchema
      .optional()
      .describe('Optional nested preference updates; null clears a preference, omitted fields are preserved.'),
  })
  .strict()
  .superRefine((update, context) => {
    if (!Object.values(update).some((value) => value !== undefined)) {
      context.addIssue({
        code: 'custom',
        message: 'At least one requirement or preference update is required.',
      });
    }
    addDifferentCitiesRule(update, context);
  });
