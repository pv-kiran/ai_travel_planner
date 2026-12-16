import { z } from 'zod';
import { budgetCalculationResultSchema } from './budget-calculation.schema.js';
import { flightRecordSchema, hotelRecordSchema, activityRecordSchema } from './travel-record.schema.js';
import { itinerarySelectionSchema } from './itinerary-selection.schema.js';
import { partialTravelRequirementsSchema, travelRequirementsSchema } from './travel-requirements.schema.js';
import { itineraryPlanningResultSchema, researchAvailabilitySchema } from './itinerary-planning.schema.js';
import { travelResearchResultSchema } from './travel-research.schema.js';
import type { TravelResearchResult } from './travel-research.schema.js';

const researchErrorCode = z.enum([
  'INVALID_RESEARCH_INPUT', 'TOOL_EXECUTION_FAILED', 'MODEL_EXECUTION_FAILED',
  'INVALID_STRUCTURED_OUTPUT', 'SOURCE_DATA_MISMATCH', 'MISSING_AUTHORITATIVE_TOOL_RESULTS',
]);

export const researchDiagnosticSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('success'), count: z.number().int().positive() }).strict(),
  z.object({ status: z.literal('no_results'), count: z.literal(0) }).strict(),
  z.object({ status: z.literal('error'), code: researchErrorCode }).strict(),
]);

const researchDiagnosticsSchema = z.object({
  flights: researchDiagnosticSchema,
  hotels: researchDiagnosticSchema,
  activities: researchDiagnosticSchema,
}).strict();

const requiredFields = ['departure', 'destination', 'totalBudget', 'travellers', 'durationDays'] as const;

const plannedFields = {
  requirements: travelRequirementsSchema,
  selection: itinerarySelectionSchema,
  flight: flightRecordSchema,
  hotel: hotelRecordSchema.nullable(),
  activities: z.array(activityRecordSchema),
  budget: budgetCalculationResultSchema,
  research: researchDiagnosticsSchema,
};

function recordsMatchSelection(result: {
  requirements: z.infer<typeof travelRequirementsSchema>;
  selection: z.infer<typeof itinerarySelectionSchema>;
  flight: z.infer<typeof flightRecordSchema>;
  hotel: z.infer<typeof hotelRecordSchema> | null;
  activities: z.infer<typeof activityRecordSchema>[];
  budget: z.infer<typeof budgetCalculationResultSchema>;
}): boolean {
  return result.flight.id === result.selection.flightId &&
    (result.hotel === null ? result.selection.hotelId === null : result.hotel.id === result.selection.hotelId) &&
    (result.requirements.durationDays === 1 ? result.hotel === null : result.hotel !== null) &&
    result.activities.length === result.selection.activityIds.length &&
    result.activities.every((record, index) => record.id === result.selection.activityIds[index]) &&
    result.budget.totalBudget === result.requirements.totalBudget &&
    result.budget.quantities.travellers === result.requirements.travellers &&
    result.budget.quantities.nights === result.requirements.durationDays - 1;
}

export const travelPlanSuccessSchema = z.object({
  ...plannedFields,
  status: z.literal('success'),
}).strict().refine((result) => result.budget.isWithinBudget && recordsMatchSelection(result), {
  message: 'Successful plan must have consistent selected records and an in-budget calculation.',
});

export const travelPlanOverBudgetSchema = z.object({
  ...plannedFields,
  status: z.literal('over_budget'),
}).strict().refine((result) => !result.budget.isWithinBudget && recordsMatchSelection(result), {
  message: 'Over-budget plan must have consistent selected records and an over-budget calculation.',
});

export const travelPlanResultSchema = z.discriminatedUnion('status', [
  travelPlanSuccessSchema,
  travelPlanOverBudgetSchema,
  z.object({
    status: z.literal('insufficient_research'),
    requirements: travelRequirementsSchema,
    unavailableRequiredDomains: z.array(researchAvailabilitySchema).min(1)
      .refine((domains) => new Set(domains.map(({ domain }) => domain)).size === domains.length, {
        message: 'Each unavailable required domain must appear once.',
      })
      .refine((domains) => domains.every(({ domain }) => domain === 'flights' || domain === 'hotels'), {
        message: 'Only required flight and hotel domains can block itinerary planning.',
      })
  }).strict(),
  z.object({
    status: z.literal('incomplete_requirements'),
    requirements: partialTravelRequirementsSchema,
    missingFields: z.array(z.enum(['departure', 'destination', 'totalBudget', 'travellers', 'durationDays'])).min(1),
  }).strict().superRefine((result, context) => {
    const expected = requiredFields.filter((field) => result.requirements[field] === undefined);
    if (expected.length !== result.missingFields.length || expected.some((field, index) => field !== result.missingFields[index])) {
      context.addIssue({ code: 'custom', path: ['missingFields'], message: 'Missing fields must match the validated requirements in stable order.' });
    }
  }),
  z.object({
    status: z.literal('error'),
    code: z.enum([
      'INVALID_TOOL_CONTEXT',
      'INVALID_SESSION_STATE',
      'INVALID_REQUIREMENTS',
      'RESEARCH_EXECUTION_FAILED',
      'INVALID_RESEARCH_RESULT',
      'ITINERARY_MODEL_FAILED',
      'INVALID_STRUCTURED_SELECTION',
      'BUDGET_CALCULATION_FAILED',
      'RESULT_ENRICHMENT_FAILED',
    ]),
    message: z.string().min(1),
  }).strict(),
]);

export type TravelPlanResult = z.infer<typeof travelPlanResultSchema>;

/** Validate and enrich a completed itinerary outcome using only its current research result. */
export function enrichTravelPlan(
  requirementsInput: unknown,
  researchInput: unknown,
  itineraryInput: unknown,
): TravelPlanResult {
  const requirements = travelRequirementsSchema.parse(requirementsInput);
  const research = travelResearchResultSchema.parse(researchInput);
  const itinerary = itineraryPlanningResultSchema.parse(itineraryInput);

  if (itinerary.status === 'insufficient_research') {
    return travelPlanResultSchema.parse({
      status: itinerary.status,
      requirements,
      unavailableRequiredDomains: itinerary.unavailableRequiredDomains,
    });
  }
  if (itinerary.status === 'error') {
    const code = itinerary.code === 'MODEL_EXECUTION_FAILED'
      ? 'ITINERARY_MODEL_FAILED'
      : itinerary.code === 'INVALID_STRUCTURED_OUTPUT' || itinerary.code === 'INVALID_SELECTION'
        ? 'INVALID_STRUCTURED_SELECTION'
        : itinerary.code === 'BUDGET_CALCULATION_FAILED'
          ? 'BUDGET_CALCULATION_FAILED'
          : 'INVALID_RESEARCH_RESULT';
    return travelPlanResultSchema.parse({ status: 'error', code, message: itinerary.message });
  }

  const flight = research.flights.status === 'success'
    ? research.flights.results.find((record) => record.id === itinerary.selection.flightId)
    : undefined;
  const hotel = itinerary.selection.hotelId === null
    ? null
    : research.hotels.status === 'success'
      ? research.hotels.results.find((record) => record.id === itinerary.selection.hotelId)
      : undefined;
  const activities = itinerary.selection.activityIds.map((id) =>
    research.activities.status === 'success'
      ? research.activities.results.find((record) => record.id === id)
      : undefined,
  );
  if (!flight || hotel === undefined || activities.some((record) => record === undefined)) {
    return travelPlanResultSchema.parse({
      status: 'error',
      code: 'RESULT_ENRICHMENT_FAILED',
      message: 'Selected records could not be resolved from the current research results.',
    });
  }

  const diagnostics = {
    flights: diagnose(research.flights),
    hotels: diagnose(research.hotels),
    activities: diagnose(research.activities),
  };
  const result = {
    status: itinerary.status,
    requirements,
    selection: itinerary.selection,
    flight: { ...flight },
    hotel: hotel === null ? null : { ...hotel, amenities: [...hotel.amenities] },
    activities: activities.map((record) => ({ ...record! })),
    budget: itinerary.budget,
    research: diagnostics,
  };
  return travelPlanResultSchema.parse(result);
}

type ResearchBranch = TravelResearchResult['flights'] | TravelResearchResult['hotels'] | TravelResearchResult['activities'];

function diagnose(result: ResearchBranch) {
  if (result.status === 'success') return { status: 'success' as const, count: result.count };
  if (result.status === 'no_results') return { status: 'no_results' as const, count: 0 as const };
  return { status: 'error' as const, code: result.code };
}
