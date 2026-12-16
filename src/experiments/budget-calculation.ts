import { mockActivities } from '../data/activities.js';
import { mockFlights } from '../data/flights.js';
import { mockHotels } from '../data/hotels.js';
import type { TravelResearchResult } from '../schemas/travel-research.schema.js';
import { calculateTravelBudget } from '../services/budget-calculator.js';
import { toActivityResearchResult, toFlightResearchResult, toHotelResearchResult } from '../services/research-result.js';

const flight = find(mockFlights, 'FL-KOC-GOA-001');
const hotel = find(mockHotels, 'HT-GOA-001');
const activity = find(mockActivities, 'AC-GOA-001');

const research: TravelResearchResult = {
  status: 'success',
  requirements: {
    departure: 'Kochi', destination: 'Goa', totalBudget: 25000, travellers: 2, durationDays: 3,
  },
  flights: toFlightResearchResult({ source: 'mock_dataset', count: 1, flights: [flight] }),
  hotels: toHotelResearchResult({ source: 'mock_dataset', count: 1, hotels: [hotel] }),
  activities: toActivityResearchResult({ source: 'mock_dataset', count: 1, activities: [activity] }),
};

const result = calculateTravelBudget(research, {
  flightId: flight.id,
  hotelId: hotel.id,
  activityIds: [activity.id],
});

console.log(JSON.stringify(result, null, 2));

function find<T extends { id: string }>(records: T[], id: string): T {
  const record = records.find((candidate) => candidate.id === id);
  if (!record) throw new Error(`Expected fictional demo record ${id} was not found.`);
  return record;
}
