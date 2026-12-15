import { runFlightResearch } from '../services/structured-research.js';

// Opt-in manual compatibility check. Output contains only the fictional search result.
const result = await runFlightResearch({ from: 'Kochi', to: 'Goa', maxStops: 0 });
console.log(JSON.stringify(result, null, 2));
if (result.status === 'error') process.exitCode = 1;
