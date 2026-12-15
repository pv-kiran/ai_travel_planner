import { InMemorySessionService, Runner } from '@google/adk';
import { createTravelResearchWorkflow } from '../workflows/travel-research.workflow.js';

const appName = 'travel-planner-parallel-research-experiment';
const workflow = createTravelResearchWorkflow({
  onBranchEvent: (observation) => console.log(JSON.stringify({ type: 'branch', ...observation })),
});
const sessionService = new InMemorySessionService();
const runner = new Runner({ appName, agent: workflow, sessionService });

try {
  const session = await sessionService.createSession({ appName, userId: 'manual-experiment-user' });
  const requirements = {
    departure: 'Kochi',
    destination: 'Goa',
    totalBudget: 25000,
    travellers: 2,
    durationDays: 3,
    preferences: {
      maxFlightStops: 0,
      maxHotelPricePerNight: 3000,
      maxActivityPricePerPerson: 0,
    },
  };
  let result: unknown;
  for await (const event of runner.runAsync({
    userId: session.userId,
    sessionId: session.id,
    newMessage: { role: 'user', parts: [{ text: JSON.stringify(requirements) }] },
  })) {
    if (event.author === 'aggregate_travel_research') result = event.output;
  }
  if (result === undefined) throw new Error('The workflow completed without an aggregate result.');
  console.log(JSON.stringify({ type: 'travel_research_result', result }, null, 2));
  if (typeof result === 'object' && result !== null && 'status' in result && result.status !== 'success') {
    process.exitCode = 1;
  }
} finally {
  await runner.close();
}
