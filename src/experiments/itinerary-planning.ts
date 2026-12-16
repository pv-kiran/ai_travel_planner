import { mockActivities } from '../data/activities.js';
import { mockFlights } from '../data/flights.js';
import { mockHotels } from '../data/hotels.js';
import { aggregateTravelResearch } from '../services/research-aggregation.js';
import { toActivityResearchResult, toFlightResearchResult, toHotelResearchResult } from '../services/research-result.js';
import { planItinerary } from '../services/itinerary-planning.js';

const requirements = {
  departure: 'Kochi', destination: 'Goa', totalBudget: 25000, travellers: 2, durationDays: 3,
  preferences: { maxFlightStops: 0, maxHotelPricePerNight: 3000, maxActivityPricePerPerson: 0 },
};
const flights = mockFlights.filter((flight) => flight.from === 'Kochi' && flight.to === 'Goa' && flight.stops === 0);
const hotels = mockHotels.filter((hotel) => hotel.id === 'HT-GOA-001');
const activities = mockActivities.filter((activity) => activity.id === 'AC-GOA-001');

const research = aggregateTravelResearch({
  prepare_research_inputs: {
    requirements,
    flightInput: { from: 'Kochi', to: 'Goa', maxStops: 0 },
    hotelInput: { city: 'Goa', maxPricePerNight: 3000 },
    activityInput: { city: 'Goa', maxPricePerPerson: 0 },
  },
  research_flights: toFlightResearchResult({ source: 'mock_dataset', count: flights.length, flights }),
  research_hotels: toHotelResearchResult({ source: 'mock_dataset', count: hotels.length, hotels }),
  research_activities: toActivityResearchResult({ source: 'mock_dataset', count: activities.length, activities }),
});

const result = await planItinerary(research);
console.log(JSON.stringify({
  requirements: research.requirements,
  availableRecordIds: {
    flights: research.flights.status === 'success' ? research.flights.results.map(({ id }) => id) : [],
    hotels: research.hotels.status === 'success' ? research.hotels.results.map(({ id }) => id) : [],
    activities: research.activities.status === 'success' ? research.activities.results.map(({ id }) => id) : [],
  },
  result,
}, null, 2));
