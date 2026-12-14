import type { z } from 'zod';
import type {
  partialTravelRequirementsSchema,
  travelPreferencesSchema,
  travelPreferencesUpdateSchema,
  travelRequirementsSchema,
  travelRequirementsUpdateSchema,
} from '../schemas/travel-requirements.schema.js';

export type TravelPreferences = z.infer<typeof travelPreferencesSchema>;
export type TravelRequirements = z.infer<typeof travelRequirementsSchema>;
export type PartialTravelRequirements = z.infer<typeof partialTravelRequirementsSchema>;
export type TravelPreferencesUpdate = z.infer<typeof travelPreferencesUpdateSchema>;
export type TravelRequirementsUpdate = z.infer<typeof travelRequirementsUpdateSchema>;
