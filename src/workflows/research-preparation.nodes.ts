import { node } from '@google/adk';
import { z } from 'zod';
import { researchPreparationOutputSchema } from '../schemas/research-preparation.schema.js';
import { travelRequirementsSchema } from '../schemas/travel-requirements.schema.js';
import type { TravelRequirements } from '../types/travel-requirements.js';
import type { ResearchPreparationOutput } from '../schemas/research-preparation.schema.js';

const jsonTextInputSchema = z.string().trim().min(1, 'Workflow input must contain JSON text.');

/** Decode the Runner message; ADK's output schema performs domain validation and normalization. */
export const validateTravelRequirementsNode = node(
  (_context, input: string): unknown => JSON.parse(input) as unknown,
  {
    name: 'validate_travel_requirements',
    inputSchema: jsonTextInputSchema,
    outputSchema: travelRequirementsSchema,
  },
);

/** Map already-validated trip details into the existing search input contracts. */
export function prepareResearchInputs(
  requirements: TravelRequirements,
): ResearchPreparationOutput {
  const preferences = requirements.preferences;
  const flightInput = {
    from: requirements.departure,
    to: requirements.destination,
    ...(preferences?.maxFlightPrice !== undefined
      ? { maxPrice: preferences.maxFlightPrice }
      : {}),
    ...(preferences?.maxFlightStops !== undefined
      ? { maxStops: preferences.maxFlightStops }
      : {}),
  };
  const hotelInput = {
    city: requirements.destination,
    ...(preferences?.maxHotelPricePerNight !== undefined
      ? { maxPricePerNight: preferences.maxHotelPricePerNight }
      : {}),
    ...(preferences?.minHotelRating !== undefined
      ? { minRating: preferences.minHotelRating }
      : {}),
    ...(preferences?.hotelAmenities !== undefined
      ? { amenities: [...preferences.hotelAmenities] }
      : {}),
  };
  const activityInput = {
    city: requirements.destination,
    ...(preferences?.maxActivityPricePerPerson !== undefined
      ? { maxPricePerPerson: preferences.maxActivityPricePerPerson }
      : {}),
    ...(preferences?.activityCategory !== undefined
      ? { category: preferences.activityCategory }
      : {}),
    ...(preferences?.maxActivityDurationHours !== undefined
      ? { maxDurationHours: preferences.maxActivityDurationHours }
      : {}),
  };

  return {
    requirements: {
      ...requirements,
      ...(preferences !== undefined
        ? {
            preferences: {
              ...preferences,
              ...(preferences.hotelAmenities !== undefined
                ? { hotelAmenities: [...preferences.hotelAmenities] }
                : {}),
            },
          }
        : {}),
    },
    flightInput,
    hotelInput,
    activityInput,
  };
}

export const prepareResearchInputsNode = node(
  (_context, requirements: TravelRequirements) => prepareResearchInputs(requirements),
  { name: 'prepare_research_inputs' },
);

/** Final node: ADK validates the complete public output contract at this boundary. */
export const returnResearchPreparationNode = node(
  (_context, result: ResearchPreparationOutput) => result,
  {
    name: 'return_research_preparation',
    outputSchema: researchPreparationOutputSchema,
  },
);
