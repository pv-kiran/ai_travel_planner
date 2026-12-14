import { START, Workflow } from '@google/adk';
import {
  prepareResearchInputsNode,
  returnResearchPreparationNode,
  validateTravelRequirementsNode,
} from './research-preparation.nodes.js';

/** Create a fresh deterministic ADK graph for one workflow composition. */
export function createResearchPreparationWorkflow(): Workflow {
  return new Workflow({
    name: 'research_preparation_workflow',
    description: 'Validates complete trip requirements and prepares domain search inputs.',
    edges: [[
      START,
      validateTravelRequirementsNode,
      prepareResearchInputsNode,
      returnResearchPreparationNode,
    ]],
  });
}
