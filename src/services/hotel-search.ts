import { mockHotels } from '../data/hotels.js';
import type { Hotel } from '../types/travel.js';
import type { HotelSearchInput } from '../types/search.js';

/** Returns matching fictional hotels in ascending nightly price and then ID order. */
export function searchHotels(input: HotelSearchInput): Hotel[] {
  const city = input.city.trim().toLowerCase();
  const amenities = input.amenities?.map((amenity) => amenity.trim().toLowerCase());

  return mockHotels
    .filter((hotel) => {
      const hasAllAmenities =
        amenities === undefined ||
        amenities.every((requested) =>
          hotel.amenities.some((amenity) => amenity.toLowerCase() === requested),
        );

      return (
        hotel.city.toLowerCase() === city &&
        (input.maxPricePerNight === undefined || hotel.pricePerNight <= input.maxPricePerNight) &&
        (input.minRating === undefined || hotel.rating >= input.minRating) &&
        hasAllAmenities
      );
    })
    .sort(
      (left, right) =>
        left.pricePerNight - right.pricePerNight ||
        (left.id < right.id ? -1 : left.id > right.id ? 1 : 0),
    );
}
