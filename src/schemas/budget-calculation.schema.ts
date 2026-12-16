import { z } from 'zod';

const safeNonNegativeInteger = z.number().finite().safe().int().nonnegative();
const safePositiveInteger = z.number().finite().safe().int().positive();
const safeSignedInteger = z.number().finite().safe().int();

const breakdownSchema = z.object({
  flights: safeNonNegativeInteger,
  accommodation: safeNonNegativeInteger,
  activities: safeNonNegativeInteger,
}).strict();

const quantitiesSchema = z.object({
  travellers: safePositiveInteger,
  rooms: safeNonNegativeInteger,
  nights: safeNonNegativeInteger,
}).strict();

/** Validated application output; arithmetic consistency is checked along with field types. */
export const budgetCalculationResultSchema = z.object({
  currency: z.literal('INR'),
  quantities: quantitiesSchema,
  totalBudget: safePositiveInteger,
  breakdown: breakdownSchema,
  totalCost: safeNonNegativeInteger,
  remainingBudget: safeSignedInteger,
  isWithinBudget: z.boolean(),
}).strict().superRefine((result, context) => {
  const expectedRooms = result.quantities.nights === 0 ? 0 : Math.ceil(result.quantities.travellers / 2);
  if (result.quantities.rooms !== expectedRooms) {
    context.addIssue({ code: 'custom', path: ['quantities', 'rooms'], message: 'Room count must match the two-travellers-per-room calculation.' });
  }
  const sum = result.breakdown.flights + result.breakdown.accommodation + result.breakdown.activities;
  if (!Number.isSafeInteger(sum)) {
    context.addIssue({ code: 'custom', path: ['totalCost'], message: 'Total cost must be a safe integer.' });
    return;
  }
  if (result.totalCost !== sum) {
    context.addIssue({ code: 'custom', path: ['totalCost'], message: 'Total cost must equal the expense breakdown.' });
  }
  const remaining = result.totalBudget - sum;
  if (!Number.isSafeInteger(remaining)) {
    context.addIssue({ code: 'custom', path: ['remainingBudget'], message: 'Remaining budget must be a safe integer.' });
  } else if (result.remainingBudget !== remaining) {
    context.addIssue({ code: 'custom', path: ['remainingBudget'], message: 'Remaining budget must equal budget minus total cost.' });
  }
  if (result.isWithinBudget !== (sum <= result.totalBudget)) {
    context.addIssue({ code: 'custom', path: ['isWithinBudget'], message: 'Budget status must match total cost.' });
  }
});

export type BudgetCalculationResult = z.infer<typeof budgetCalculationResultSchema>;
