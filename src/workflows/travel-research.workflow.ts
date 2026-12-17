import { JoinNode, START, Workflow } from '@google/adk';
import type { BaseLlm } from '@google/adk';
import {
  prepareResearchInputsNode,
  validateTravelRequirementsNode,
} from './research-preparation.nodes.js';
import { createTravelResearchNodes } from './travel-research.nodes.js';
import type { BranchExecutionTracker, BranchObservation, TravelResearchExecutors } from './travel-research.nodes.js';
import type { ResearchRetryOptions } from '../services/research-retry.js';
import { runActivityResearchWithRetry, runFlightResearchWithRetry, runHotelResearchWithRetry } from '../services/research-retry.js';

export interface TravelResearchWorkflowOptions {
  /** Test seam for deterministic graph scheduling tests; production uses structured research services. */
  executors?: TravelResearchExecutors;
  /** Optional per-invocation branch observations for experiments and diagnostics. */
  onBranchEvent?: (observation: BranchObservation) => void;
  /** Optional deterministic model substitution for integration tests. */
  model?: BaseLlm;
  maxConcurrency?: number;
  /** Test/configuration seam for bounded branch execution; parent signals remain node-owned. */
  retryOptions?: Omit<ResearchRetryOptions, 'parentSignal'>;
  /** Internal execution-local tracking so outer cancellation can await started branches. */
  trackBranchExecution?: BranchExecutionTracker;
}

/** A fresh static graph definition; each invocation owns its graph state in ADK. */
export function createTravelResearchWorkflow(options: TravelResearchWorkflowOptions = {}): Workflow {
  const researchOptions: Omit<ResearchRetryOptions, 'parentSignal'> = {
    ...options.retryOptions,
    ...(options.model ? { model: options.model } : {}),
  };
  const executors = options.executors ?? {
    flight: (input, parentSignal) => runFlightResearchWithRetry(input, { ...researchOptions, parentSignal }),
    hotel: (input, parentSignal) => runHotelResearchWithRetry(input, { ...researchOptions, parentSignal }),
    activity: (input, parentSignal) => runActivityResearchWithRetry(input, { ...researchOptions, parentSignal }),
  };
  return buildWorkflow(createTravelResearchNodes(executors, options.onBranchEvent, options.trackBranchExecution), options.maxConcurrency);
}

function buildWorkflow(nodes: ReturnType<typeof createTravelResearchNodes>, maxConcurrency = 3): Workflow {
  const join = new JoinNode({ name: 'join_research_branches' });
  return new Workflow({
    name: 'travel_research_workflow',
    description: 'Prepares and concurrently researches fictional flights, hotels, and activities.',
    maxConcurrency,
    edges: [
      [START, validateTravelRequirementsNode, prepareResearchInputsNode],
      [prepareResearchInputsNode, join],
      [prepareResearchInputsNode, [nodes.flightInputNode, nodes.hotelInputNode, nodes.activityInputNode]],
      [nodes.flightInputNode, nodes.flightNode, join],
      [nodes.hotelInputNode, nodes.hotelNode, join],
      [nodes.activityInputNode, nodes.activityNode, join],
      [join, nodes.aggregateNode],
    ],
  });
}
