import { useEffect, useState } from 'react';
import { readSavedPlannerHistory } from '../data/db';
import { getSavedPlannerReview } from '../logic/plannerHistory';

export default function useSavedPlannerReview(refresh, includeComparison = false) {
  const [result, setResult] = useState(null);
  useEffect(() => {
    let current = true;
    let sequence = 0;
    async function read() {
      const request = ++sequence;
      setResult({ refresh, checking: true });
      try {
        const snapshot = await readSavedPlannerHistory({ includeComparison });
        if (current && request === sequence) setResult({
          refresh, snapshot, review: getSavedPlannerReview(snapshot.entries, snapshot.scheduledItems),
        });
      } catch {
        if (current && request === sequence) setResult({ refresh, error: 'Saved Planner history could not be read. Try again.' });
      }
    }
    function onVisibilityChange() {
      if (document.visibilityState === 'visible') void read();
    }
    void read();
    if (includeComparison) {
      window.addEventListener('focus', read);
      document.addEventListener('visibilitychange', onVisibilityChange);
    }
    return () => {
      current = false;
      window.removeEventListener('focus', read);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [refresh, includeComparison]);
  return result?.refresh === refresh ? result : null;
}
