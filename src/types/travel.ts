/** Cities used by the Phase 2A fictional sample datasets. */
export type TravelCity = 'Kochi' | 'Goa' | 'Delhi' | 'Bengaluru';

/** A fictional one-way fare per person, with times shown in local 24-hour format. */
export interface Flight {
  id: string;
  airline: string;
  flightNumber: string;
  from: TravelCity;
  to: TravelCity;
  departureTime: string;
  arrivalTime: string;
  durationMinutes: number;
  price: number;
  stops: number;
}

/** A fictional nightly room rate in INR. */
export interface Hotel {
  id: string;
  name: string;
  city: TravelCity;
  pricePerNight: number;
  rating: number;
  amenities: string[];
}

/** A fictional activity cost per person in INR. */
export interface Activity {
  id: string;
  name: string;
  city: TravelCity;
  category: string;
  description: string;
  pricePerPerson: number;
  durationHours: number;
}
