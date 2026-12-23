// The configured prep journeys (Mobile App Settings → Preparation Journeys),
// loaded once per page load and shared by every picker and form.
import { useEffect, useState } from 'react';
import { PreparationJourneys } from './preparationJourneysApi';

let cached = null;
let pending = null;

// Resolves with the master rows. A login without preparationJourney.view (or
// a failed request) resolves with [], and pickers fall back to the journeys
// the rows on screen carry. A failure is not cached, so the next page retries.
export function loadPrepJourneys() {
  if (cached) return Promise.resolve(cached);
  if (!pending) {
    pending = PreparationJourneys.list('all', { size: 100 })
      .then(({ data }) => {
        cached = Array.isArray(data) ? data : [];
        return cached;
      })
      .catch(() => [])
      .finally(() => { pending = null; });
  }
  return pending;
}

// After the master list is edited in Mobile App Settings.
export function forgetPrepJourneys() {
  cached = null;
}

export function usePrepJourneys() {
  const [journeys, setJourneys] = useState(cached || []);
  useEffect(() => {
    let live = true;
    loadPrepJourneys().then((rows) => { if (live) setJourneys(rows); });
    return () => { live = false; };
  }, []);
  return journeys;
}
