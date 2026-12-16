import { budgetCalculationResultSchema } from '../schemas/budget-calculation.schema.js';
import { itinerarySelectionSchema } from '../schemas/itinerary-selection.schema.js';
import { travelResearchResultSchema } from '../schemas/travel-research.schema.js';
import type { BudgetCalculationResult } from '../schemas/budget-calculation.schema.js';
import type { TravelResearchResult } from '../schemas/travel-research.schema.js';
import type { ItinerarySelection } from '../schemas/itinerary-selection.schema.js';

export type BudgetCalculationErrorCode =
  | 'INVALID_RESEARCH_RESULT'
  | 'INVALID_SELECTION'
  | 'RESEARCH_DATA_UNAVAILABLE'
  | 'UNSUPPORTED_AMOUNT'
  | 'UNSAFE_CALCULATION';

/** A stable, application-controlled calculation error without internal Zod details. */
export class BudgetCalculationError extends Error {
  constructor(public readonly code: BudgetCalculationErrorCode, message: string) {
    super(message);
    this.name = 'BudgetCalculationError';
  }
}

/** Calculate a deterministic INR subtotal from IDs in this exact research result. */
export function calculateTravelBudget(researchInput: unknown, selectionInput: unknown): BudgetCalculationResult {
  const research = parseResearch(researchInput);
  const selection = parseSelection(selectionInput);
  const { requirements } = research;

  const totalBudget = requireWholeINR(requirements.totalBudget, 'Total budget');
  const travellers = requireSafeQuantity(requirements.travellers, 'Traveller count');
  const durationDays = requireSafeQuantity(requirements.durationDays, 'Trip duration');
  const nights = durationDays - 1;
  const rooms = nights === 0 ? 0 : Math.ceil(travellers / 2);

  const flight = requireSelectedRecord(research.flights, selection.flightId, 'Flight');
  const flightCost = multiply(requireWholeINR(flight.price, 'Flight price'), travellers);

  let accommodationCost = 0;
  if (nights === 0) {
    if (selection.hotelId !== null) invalidSelection('A one-day trip must not select a hotel.');
  } else {
    if (selection.hotelId === null) invalidSelection('An overnight trip requires a hotel selection.');
    const hotel = requireSelectedRecord(research.hotels, selection.hotelId, 'Hotel');
    accommodationCost = multiply(multiply(requireWholeINR(hotel.pricePerNight, 'Hotel nightly price'), rooms), nights);
  }

  let activityPricePerPerson = 0;
  if (selection.activityIds.length > 0) {
    if (research.activities.status !== 'success') unavailable('Activity research is unavailable for the selected activities.');
    const records = new Map(research.activities.results.map((activity) => [activity.id, activity]));
    for (const id of selection.activityIds) {
      const activity = records.get(id);
      if (!activity) invalidSelection(`Activity ${id} is not present in the current research results.`);
      activityPricePerPerson = add(activityPricePerPerson, requireWholeINR(activity.pricePerPerson, 'Activity price'));
    }
  }
  const activityCost = multiply(activityPricePerPerson, travellers);
  const totalCost = add(add(flightCost, accommodationCost), activityCost);
  const remainingBudget = subtract(totalBudget, totalCost);

  return budgetCalculationResultSchema.parse({
    currency: 'INR',
    quantities: { travellers, rooms, nights },
    totalBudget,
    breakdown: { flights: flightCost, accommodation: accommodationCost, activities: activityCost },
    totalCost,
    remainingBudget,
    isWithinBudget: totalCost <= totalBudget,
  });
}

function parseResearch(input: unknown): TravelResearchResult {
  const parsed = travelResearchResultSchema.safeParse(input);
  if (!parsed.success) {
    if (parsed.error.issues.some((issue) => issue.code === 'too_big' && 'note' in issue && String(issue.note).includes('safe integer'))) {
      throw new BudgetCalculationError('UNSAFE_CALCULATION', 'A research quantity exceeds the safe integer range.');
    }
    throw new BudgetCalculationError('INVALID_RESEARCH_RESULT', 'Travel research result is invalid.');
  }
  return parsed.data;
}

function parseSelection(input: unknown): ItinerarySelection {
  const parsed = itinerarySelectionSchema.safeParse(input);
  if (!parsed.success) {
    throw new BudgetCalculationError('INVALID_SELECTION', 'Itinerary selection is invalid.');
  }
  return parsed.data;
}

function requireSelectedRecord<T extends { id: string }>(
  branch: { status: string; results?: T[] },
  id: string,
  domain: string,
): T {
  if (branch.status !== 'success') unavailable(`${domain} research is unavailable for the selected record.`);
  const record = branch.results?.find((candidate) => candidate.id === id);
  if (!record) invalidSelection(`${domain} ID ${id} is not present in the current research results.`);
  return record;
}

function requireWholeINR(value: number, label: string): number {
  if (!Number.isFinite(value) || value < 0 || !Number.isInteger(value)) {
    throw new BudgetCalculationError('UNSUPPORTED_AMOUNT', `${label} must be a non-negative whole-rupee amount.`);
  }
  if (!Number.isSafeInteger(value)) {
    throw new BudgetCalculationError('UNSAFE_CALCULATION', `${label} exceeds the safe integer range.`);
  }
  return value;
}

function requireSafeQuantity(value: number, label: string): number {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new BudgetCalculationError('UNSAFE_CALCULATION', `${label} must be a positive safe integer.`);
  }
  return value;
}

function multiply(left: number, right: number): number {
  const result = left * right;
  if (!Number.isSafeInteger(result)) unsafe();
  return result;
}

function add(left: number, right: number): number {
  const result = left + right;
  if (!Number.isSafeInteger(result)) unsafe();
  return result;
}

function subtract(left: number, right: number): number {
  const result = left - right;
  if (!Number.isSafeInteger(result)) unsafe();
  return result;
}

function invalidSelection(message: string): never {
  throw new BudgetCalculationError('INVALID_SELECTION', message);
}

function unavailable(message: string): never {
  throw new BudgetCalculationError('RESEARCH_DATA_UNAVAILABLE', message);
}

function unsafe(): never {
  throw new BudgetCalculationError('UNSAFE_CALCULATION', 'Calculated amount exceeds the safe integer range.');
}
