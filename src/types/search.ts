/** Filters for finding flights in the fictional local dataset. */
export interface FlightSearchInput {
  from: string;
  to: string;
  maxPrice?: number;
  maxStops?: number;
}

/** Filters for finding hotels in the fictional local dataset. */
export interface HotelSearchInput {
  city: string;
  maxPricePerNight?: number;
  minRating?: number;
  amenities?: readonly string[];
}

/** Filters for finding activities in the fictional local dataset. */
export interface ActivitySearchInput {
  city: string;
  maxPricePerPerson?: number;
  category?: string;
  maxDurationHours?: number;
}
