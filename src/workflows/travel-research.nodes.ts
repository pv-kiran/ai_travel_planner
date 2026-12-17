import { node } from '@google/adk';
import type { NodeContext } from '@google/adk';
import { researchPreparationOutputSchema } from '../schemas/research-preparation.schema.js';
import { activitySearchSchema } from '../schemas/activity-search.schema.js';
import { flightSearchSchema } from '../schemas/flight-search.schema.js';
import { hotelSearchSchema } from '../schemas/hotel-search.schema.js';
import {
  activityResearchResultSchema,
  flightResearchResultSchema,
  hotelResearchResultSchema,
} from '../schemas/research-result.schema.js';
import { joinedTravelResearchSchema, travelResearchResultSchema } from '../schemas/travel-research.schema.js';
import type { ActivityResearchResult, FlightResearchResult, HotelResearchResult } from '../types/research-result.js';
import { runActivityResearchWithRetry, runFlightResearchWithRetry, runHotelResearchWithRetry } from '../services/research-retry.js';
import type { ResearchRetryOptions } from '../services/research-retry.js';
import { aggregateTravelResearch } from '../services/research-aggregation.js';
import type { ResearchPreparationOutput } from '../schemas/research-preparation.schema.js';
import { ExecutionCancellationError } from '../services/execution-cancellation.js';

export interface TravelResearchExecutors {
  flight(input: ResearchPreparationOutput['flightInput'], parentSignal?: AbortSignal): Promise<FlightResearchResult>;
  hotel(input: ResearchPreparationOutput['hotelInput'], parentSignal?: AbortSignal): Promise<HotelResearchResult>;
  activity(input: ResearchPreparationOutput['activityInput'], parentSignal?: AbortSignal): Promise<ActivityResearchResult>;
}

export interface BranchObservation {
  domain: 'flight' | 'hotel' | 'activity';
  phase: 'started' | 'completed' | 'failed';
  invocationId: string;
}

type BranchObserver = (observation: BranchObservation) => void;
export type BranchExecutionTracker = (execution: Promise<unknown>) => void;

function createExecutors(options?: ResearchRetryOptions): TravelResearchExecutors {
  return {
    flight: (input, parentSignal) => runFlightResearchWithRetry(input, { ...options, parentSignal }),
    hotel: (input, parentSignal) => runHotelResearchWithRetry(input, { ...options, parentSignal }),
    activity: (input, parentSignal) => runActivityResearchWithRetry(input, { ...options, parentSignal }),
  };
}

export function createTravelResearchNodes(executors = createExecutors(), observeBranch?: BranchObserver, trackBranch?: BranchExecutionTracker): {
  flightInputNode: ReturnType<typeof node>;
  hotelInputNode: ReturnType<typeof node>;
  activityInputNode: ReturnType<typeof node>;
  flightNode: ReturnType<typeof node>;
  hotelNode: ReturnType<typeof node>;
  activityNode: ReturnType<typeof node>;
  aggregateNode: ReturnType<typeof node>;
} {
  const flightInputNode = node((_context, input: ResearchPreparationOutput) => input.flightInput, {
    name: 'select_flight_research_input',
    inputSchema: researchPreparationOutputSchema,
    outputSchema: flightSearchSchema,
  });
  const hotelInputNode = node((_context, input: ResearchPreparationOutput) => input.hotelInput, {
    name: 'select_hotel_research_input',
    inputSchema: researchPreparationOutputSchema,
    outputSchema: hotelSearchSchema,
  });
  const activityInputNode = node((_context, input: ResearchPreparationOutput) => input.activityInput, {
    name: 'select_activity_research_input',
    inputSchema: researchPreparationOutputSchema,
    outputSchema: activitySearchSchema,
  });
  const flightNode = node(async (context: NodeContext, input: ResearchPreparationOutput['flightInput']) => {
    if (context.abortSignal?.aborted) throw new ExecutionCancellationError('PARENT_CANCELLED');
    observeBranch?.({ domain: 'flight', phase: 'started', invocationId: context.invocationId });
    try {
      const execution = executors.flight(input, context.abortSignal);
      trackBranch?.(execution);
      const result = await execution;
      if (context.abortSignal?.aborted) throw new ExecutionCancellationError('PARENT_CANCELLED');
      observeBranch?.({ domain: 'flight', phase: 'completed', invocationId: context.invocationId });
      return result;
    } catch (error) {
      observeBranch?.({ domain: 'flight', phase: 'failed', invocationId: context.invocationId });
      throw error;
    }
  }, {
    name: 'research_flights',
    inputSchema: flightSearchSchema,
    outputSchema: flightResearchResultSchema,
  });
  const hotelNode = node(async (context: NodeContext, input: ResearchPreparationOutput['hotelInput']) => {
    if (context.abortSignal?.aborted) throw new ExecutionCancellationError('PARENT_CANCELLED');
    observeBranch?.({ domain: 'hotel', phase: 'started', invocationId: context.invocationId });
    try {
      const execution = executors.hotel(input, context.abortSignal);
      trackBranch?.(execution);
      const result = await execution;
      if (context.abortSignal?.aborted) throw new ExecutionCancellationError('PARENT_CANCELLED');
      observeBranch?.({ domain: 'hotel', phase: 'completed', invocationId: context.invocationId });
      return result;
    } catch (error) {
      observeBranch?.({ domain: 'hotel', phase: 'failed', invocationId: context.invocationId });
      throw error;
    }
  }, {
    name: 'research_hotels',
    inputSchema: hotelSearchSchema,
    outputSchema: hotelResearchResultSchema,
  });
  const activityNode = node(async (context: NodeContext, input: ResearchPreparationOutput['activityInput']) => {
    if (context.abortSignal?.aborted) throw new ExecutionCancellationError('PARENT_CANCELLED');
    observeBranch?.({ domain: 'activity', phase: 'started', invocationId: context.invocationId });
    try {
      const execution = executors.activity(input, context.abortSignal);
      trackBranch?.(execution);
      const result = await execution;
      if (context.abortSignal?.aborted) throw new ExecutionCancellationError('PARENT_CANCELLED');
      observeBranch?.({ domain: 'activity', phase: 'completed', invocationId: context.invocationId });
      return result;
    } catch (error) {
      observeBranch?.({ domain: 'activity', phase: 'failed', invocationId: context.invocationId });
      throw error;
    }
  }, {
    name: 'research_activities',
    inputSchema: activitySearchSchema,
    outputSchema: activityResearchResultSchema,
  });
  const aggregateNode = node((_context, input: unknown) => aggregateTravelResearch(input), {
    name: 'aggregate_travel_research',
    inputSchema: joinedTravelResearchSchema,
    outputSchema: travelResearchResultSchema,
  });
  return { flightInputNode, hotelInputNode, activityInputNode, flightNode, hotelNode, activityNode, aggregateNode };
}
