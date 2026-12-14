import {
  partialTravelRequirementsSchema,
  travelRequirementsSchema,
  travelRequirementsUpdateSchema,
} from '../schemas/travel-requirements.schema.js';
import type {
  PartialTravelRequirements,
  TravelRequirements,
  TravelRequirementsUpdate,
} from '../types/travel-requirements.js';

export type MissingTravelRequirementField =
  | 'departure'
  | 'destination'
  | 'totalBudget'
  | 'travellers'
  | 'durationDays';

const mandatoryFieldOrder: readonly MissingTravelRequirementField[] = [
  'departure',
  'destination',
  'totalBudget',
  'travellers',
  'durationDays',
];

/** Validates and merges a patch. Validation failures throw ZodError; neither input is mutated. */
export function mergeTravelRequirements(
  existing: PartialTravelRequirements,
  update: TravelRequirementsUpdate,
): PartialTravelRequirements {
  const current = partialTravelRequirementsSchema.parse(existing);
  const patch = travelRequirementsUpdateSchema.parse(update);
  const { preferences: currentPreferences, ...currentCore } = current;
  const { preferences: preferencePatch, ...updatedCore } = patch;

  const mergedPreferences: Record<string, unknown> = { ...currentPreferences };
  for (const [key, value] of Object.entries(preferencePatch ?? {})) {
    if (value === undefined) continue;
    if (value === null) {
      delete mergedPreferences[key];
    } else {
      mergedPreferences[key] = Array.isArray(value) ? [...value] : value;
    }
  }

  const merged: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(currentCore)) {
    if (value !== undefined) merged[key] = value;
  }
  for (const [key, value] of Object.entries(updatedCore)) {
    if (value !== undefined) merged[key] = value;
  }
  if (Object.keys(mergedPreferences).length > 0) {
    merged.preferences = mergedPreferences;
  }

  return partialTravelRequirementsSchema.parse(merged);
}

/** Returns unset mandatory fields in the stable product order. Invalid input throws ZodError. */
export function getMissingFields(
  requirements: PartialTravelRequirements,
): MissingTravelRequirementField[] {
  const validated = partialTravelRequirementsSchema.parse(requirements);
  return mandatoryFieldOrder.filter((field) => validated[field] === undefined);
}

/** True only when the complete schema accepts the supplied value. */
export function isTravelRequirementsComplete(requirements: unknown): requirements is TravelRequirements {
  return travelRequirementsSchema.safeParse(requirements).success;
}

/** Returns a cloned, validated snapshot plus values derived from the complete requirements schema. */
export function getTravelRequirementsSummary(requirements: PartialTravelRequirements): {
  requirements: PartialTravelRequirements;
  missingFields: MissingTravelRequirementField[];
  isComplete: boolean;
} {
  const validated = partialTravelRequirementsSchema.parse(requirements);
  return {
    requirements: validated,
    missingFields: getMissingFields(validated),
    isComplete: travelRequirementsSchema.safeParse(validated).success,
  };
}
