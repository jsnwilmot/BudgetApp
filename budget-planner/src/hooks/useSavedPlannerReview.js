import { useEffect, useState } from 'react';
import { readSavedPlannerHistory } from '../data/db';
import { getSavedPlannerReview } from '../logic/plannerHistory';

export default function useSavedPlannerReview(refresh) {
  const [result, setResult] = useState(null);
  useEffect(() => {
    let current = true;
    readSavedPlannerHistory().then(({ entries, scheduledItems }) => {
      if (current) setResult({ refresh, review: getSavedPlannerReview(entries, scheduledItems) });
    }).catch(() => {
      if (current) setResult({ refresh, error: 'Saved Planner history could not be read. Try again.' });
    });
    return () => { current = false; };
  }, [refresh]);
  return result?.refresh === refresh ? result : null;
}
