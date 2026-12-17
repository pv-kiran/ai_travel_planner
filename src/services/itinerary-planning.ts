import { InMemorySessionService, Runner } from '@google/adk';
import type { BaseLlm } from '@google/adk';
import { createItineraryAgent } from '../agents/itinerary.agent.js';
import { itinerarySelectionSchema } from '../schemas/itinerary-selection.schema.js';
import { travelResearchResultSchema } from '../schemas/travel-research.schema.js';
import { itineraryPlanningResultSchema } from '../schemas/itinerary-planning.schema.js';
import type { ItineraryPlanningResult } from '../schemas/itinerary-planning.schema.js';
import { BudgetCalculationError, calculateTravelBudget } from './budget-calculator.js';
import { assembleItineraryContext, serializeItineraryContext } from './itinerary-context.js';
import { ExecutionCancellationError } from './execution-cancellation.js';

export interface ItineraryPlanningOptions { model?: BaseLlm; abortSignal?: AbortSignal }

type PlanningEvent = {
  author?: string;
  content?: { parts?: Array<{ text?: unknown; thought?: unknown }> };
  actions?: { setModelResponse?: unknown };
  errorCode?: string;
  errorMessage?: string;
};

/** Plan from validated research, then let the existing calculator decide the authoritative budget result. */
export async function planItinerary(
  researchInput: unknown,
  options: ItineraryPlanningOptions = {},
): Promise<ItineraryPlanningResult> {
  const parsedResearch = travelResearchResultSchema.safeParse(researchInput);
  if (!parsedResearch.success) return planningError('INVALID_RESEARCH_RESULT', 'Travel research data is invalid.');
  throwIfCancelled(options.abortSignal);
  const research = parsedResearch.data;

  const unavailableRequiredDomains = [];
  if (research.flights.status !== 'success') {
    unavailableRequiredDomains.push(toDiagnostic('flights', research.flights));
  }
  if (research.requirements.durationDays > 1 && research.hotels.status !== 'success') {
    unavailableRequiredDomains.push(toDiagnostic('hotels', research.hotels));
  }
  if (unavailableRequiredDomains.length > 0) {
    return itineraryPlanningResultSchema.parse({ status: 'insufficient_research', unavailableRequiredDomains });
  }

  const context = assembleItineraryContext(research);
  const agent = createItineraryAgent(options.model);
  const appName = 'itinerary-planning';
  const userId = `itinerary-${crypto.randomUUID()}`;
  const sessionService = new InMemorySessionService();
  const runner = new Runner({ appName, agent, sessionService });
  let events: PlanningEvent[];
  try {
    const session = await sessionService.createSession({ appName, userId });
    throwIfCancelled(options.abortSignal);
    events = [];
    for await (const event of runner.runAsync({
      userId,
      sessionId: session.id,
      newMessage: { role: 'user', parts: [{ text: serializeItineraryContext(context) }] },
      ...(options.abortSignal ? { abortSignal: options.abortSignal } : {}),
    })) events.push(event);
    throwIfCancelled(options.abortSignal);
  } catch (error) {
    if (error instanceof ExecutionCancellationError || options.abortSignal?.aborted) {
      throw new ExecutionCancellationError('PARENT_CANCELLED');
    }
    return planningError('MODEL_EXECUTION_FAILED', 'Itinerary planning could not be completed.');
  } finally {
    await runner.close();
  }

  if (events.some((event) => event.errorCode || event.errorMessage)) {
    return planningError('MODEL_EXECUTION_FAILED', 'Itinerary selection could not be generated.');
  }
  const value = finalStructuredValue(events, agent.name);
  if (value === undefined) return planningError('INVALID_STRUCTURED_OUTPUT', 'The model did not return an itinerary selection.');
  const selection = itinerarySelectionSchema.safeParse(value);
  if (!selection.success) return planningError('INVALID_STRUCTURED_OUTPUT', 'The model returned an invalid itinerary selection.');

  let budget;
  try {
    budget = calculateTravelBudget(research, selection.data);
  } catch (error) {
    if (error instanceof BudgetCalculationError && error.code === 'INVALID_SELECTION') {
      return planningError('INVALID_SELECTION', 'The selected records do not satisfy the available research and trip requirements.');
    }
    if (error instanceof BudgetCalculationError && error.code === 'RESEARCH_DATA_UNAVAILABLE') {
      return planningError('INVALID_SELECTION', 'The selection includes records from unavailable research.');
    }
    return planningError('BUDGET_CALCULATION_FAILED', 'The itinerary expenses could not be validated.');
  }

  return itineraryPlanningResultSchema.parse({
    status: budget.isWithinBudget ? 'success' : 'over_budget',
    selection: selection.data,
    budget,
  });
}

function throwIfCancelled(signal?: AbortSignal): void {
  if (signal?.aborted) throw new ExecutionCancellationError('PARENT_CANCELLED');
}

function finalStructuredValue(events: PlanningEvent[], agentName: string): unknown {
  const authored = events.filter((event) => event.author === agentName);
  const response = [...authored].reverse().find((event) => event.actions?.setModelResponse !== undefined);
  if (response) return response.actions?.setModelResponse;
  const text = [...authored].reverse().flatMap((event) => event.content?.parts ?? [])
    .find((part) => typeof part.text === 'string' && !part.thought)?.text;
  if (typeof text !== 'string') return undefined;
  try { return JSON.parse(text) as unknown; } catch { return undefined; }
}

function toDiagnostic(domain: 'flights' | 'hotels', result: { status: string; code?: string }) {
  if (result.status === 'error') return { domain, status: 'error' as const, code: result.code };
  return { domain, status: 'no_results' as const };
}

function planningError(
  code: 'INVALID_RESEARCH_RESULT' | 'MODEL_EXECUTION_FAILED' | 'INVALID_STRUCTURED_OUTPUT' | 'INVALID_SELECTION' | 'BUDGET_CALCULATION_FAILED',
  message: string,
): ItineraryPlanningResult {
  return itineraryPlanningResultSchema.parse({ status: 'error', code, message });
}
