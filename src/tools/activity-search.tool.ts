import { FunctionTool } from '@google/adk';
import { activitySearchSchema } from '../schemas/activity-search.schema.js';
import { searchActivities } from '../services/activity-search.js';
import type { Activity } from '../types/travel.js';

export interface ActivitySearchToolResponse {
  source: 'mock_dataset';
  count: number;
  activities: Activity[];
}

export const activitySearchTool = new FunctionTool({
  name: 'search_activities',
  description:
    'Search fictional activity records in the local mock dataset. City is required. Maximum price per person, category, and maximum duration are optional. Prices are INR per person and durations are in hours. Use a maximum price of 0 to find free activities. These records do not describe live availability or bookings.',
  parameters: activitySearchSchema,
  execute: (input): ActivitySearchToolResponse => {
    const activities = searchActivities(input);
    return { source: 'mock_dataset', count: activities.length, activities };
  },
});
