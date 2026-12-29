import { useRealtimeQuery } from '@/hooks/useRealtimeQuery';
import { fetchHomePage, ORIGINAL_HOME_PAGE } from '@/lib/homePage';

// Loaded as the app opens, so Home starts with the salon's own words instead of
// changing to them in front of the customer.
let lastSeen = ORIGINAL_HOME_PAGE;

export async function loadHomePage() {
  lastSeen = await fetchHomePage();

  return lastSeen;
}

/** What staff have set for Home, from the staff app. */
export function useHomePage() {
  return useRealtimeQuery({ fetcher: loadHomePage, initialData: lastSeen, tables: [] });
}
