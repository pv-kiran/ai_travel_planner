import { mockFlights } from '../data/flights.js';
import type { Flight } from '../types/travel.js';
import type { FlightSearchInput } from '../types/search.js';

/** Returns matching fictional flights in ascending price and then ID order. */
export function searchFlights(input: FlightSearchInput): Flight[] {
  const from = input.from.trim().toLowerCase();
  const to = input.to.trim().toLowerCase();

  return mockFlights
    .filter((flight) => {
      return (
        flight.from.toLowerCase() === from &&
        flight.to.toLowerCase() === to &&
        (input.maxPrice === undefined || flight.price <= input.maxPrice) &&
        (input.maxStops === undefined || flight.stops <= input.maxStops)
      );
    })
    .sort(
      (left, right) =>
        left.price - right.price || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0),
    );
}
