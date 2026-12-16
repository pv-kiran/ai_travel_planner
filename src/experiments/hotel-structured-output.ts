import { runHotelResearch } from '../services/structured-research.js';

const scenarioArgument = process.argv.find((argument) => argument.startsWith('--scenario='));
const scenario = scenarioArgument?.slice('--scenario='.length);

if (scenario !== 'goa' && scenario !== 'goa-under-3000') {
  console.error('Choose one scenario: --scenario=goa or --scenario=goa-under-3000.');
  process.exitCode = 2;
} else {
  const input = scenario === 'goa'
    ? { city: 'Goa' }
    : { city: 'Goa', maxPricePerNight: 3000 };
  const result = await runHotelResearch(input);
  console.log(JSON.stringify({ scenario, input, result }, null, 2));
  if (result.status === 'error') process.exitCode = 1;
}
