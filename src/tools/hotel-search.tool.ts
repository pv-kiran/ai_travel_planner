import { FunctionTool } from '@google/adk';
import { hotelSearchSchema } from '../schemas/hotel-search.schema.js';
import { searchHotels } from '../services/hotel-search.js';
import type { Hotel } from '../types/travel.js';

export interface HotelSearchToolResponse {
  source: 'mock_dataset';
  count: number;
  hotels: Hotel[];
}

export const hotelSearchTool = new FunctionTool({
  name: 'search_hotels',
  description:
    'Search fictional hotel records in the local mock dataset. City is required. Maximum nightly price, minimum rating, and required amenities are optional. Prices are INR per room per night. Results do not show live availability and cannot be booked.',
  parameters: hotelSearchSchema,
  execute: (input): HotelSearchToolResponse => {
    const hotels = searchHotels(input);
    return { source: 'mock_dataset', count: hotels.length, hotels };
  },
});
