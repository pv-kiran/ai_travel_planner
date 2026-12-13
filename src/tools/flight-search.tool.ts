import { FunctionTool } from '@google/adk';
import { flightSearchSchema } from '../schemas/flight-search.schema.js';
import { searchFlights } from '../services/flight-search.js';
import type { Flight } from '../types/travel.js';

export interface FlightSearchToolResponse {
  source: 'mock_dataset';
  count: number;
  flights: Flight[];
}

export const flightSearchTool = new FunctionTool({
  name: 'search_flights',
  description:
    'Search fictional flight records in the local mock dataset. Origin and destination are required. Maximum price and maximum stops are optional. Prices are one-way fares in INR per person; 0 stops means a direct flight. Results do not show live availability and cannot be booked.',
  parameters: flightSearchSchema,
  execute: (input): FlightSearchToolResponse => {
    const flights = searchFlights(input);
    return { source: 'mock_dataset', count: flights.length, flights };
  },
});
