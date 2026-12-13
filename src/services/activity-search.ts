import { mockActivities } from '../data/activities.js';
import type { Activity } from '../types/travel.js';
import type { ActivitySearchInput } from '../types/search.js';

/** Returns matching fictional activities in ascending per-person price and then ID order. */
export function searchActivities(input: ActivitySearchInput): Activity[] {
  const city = input.city.trim().toLowerCase();
  const category = input.category?.trim().toLowerCase();

  return mockActivities
    .filter((activity) => {
      return (
        activity.city.toLowerCase() === city &&
        (input.maxPricePerPerson === undefined ||
          activity.pricePerPerson <= input.maxPricePerPerson) &&
        (category === undefined || activity.category.toLowerCase() === category) &&
        (input.maxDurationHours === undefined ||
          activity.durationHours <= input.maxDurationHours)
      );
    })
    .sort(
      (left, right) =>
        left.pricePerPerson - right.pricePerPerson ||
        (left.id < right.id ? -1 : left.id > right.id ? 1 : 0),
    );
}
