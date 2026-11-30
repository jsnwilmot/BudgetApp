import { useMemo, useState } from 'react';
import { SavedEntry } from '../components/SavedPlannerHistory';
import useSavedPlannerReview from '../hooks/useSavedPlannerReview';
import { assessPlannerOverlap, buildPlannerOverlapIndex, plannerOverlapLabels } from '../logic/plannerOverlap';

const buttonClass = 'min-h-11 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium hover:bg-slate-100';
const selectClass = 'mt-1 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2';

export default function OrphanedPlannerHistory({ plannerData, plannerEntries, marker, currency, onBack }) {
  const [refresh, setRefresh] = useState(0);
  const [year, setYear] = useState('');
  const [validation, setValidation] = useState('');
  const [overlapFilter, setOverlapFilter] = useState('');
  const result = useSavedPlannerReview(refresh);
  const review = result?.review;
  const compared = useMemo(() => {
    if (!review) return [];
    const index = buildPlannerOverlapIndex(
      plannerData, plannerEntries, review.orphans.map(({ date }) => date), review.scheduledIds,
    );
    return review.orphans.map((record) => ({ ...record, overlap: assessPlannerOverlap(record, index) }));
  }, [review, plannerData, plannerEntries]);
  const years = [...new Set(compared.map(({ date }) => date.slice(0, 4)))].reverse();
  const filtered = compared.filter((record) =>
    (!year || record.date.startsWith(`${year}-`)) &&
    (!validation || record.validated === (validation === 'validated')) &&
    (!overlapFilter || record.overlap.status === overlapFilter));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h2 className="text-2xl font-bold text-slate-950 sm:text-3xl">Orphaned Planner history</h2>
        <button type="button" className={buttonClass} onClick={onBack}>Back to Planner</button>
      </div>
      <p className="text-sm text-slate-600">
        These read-only saved entries have no stored schedule. Excluded from totals until reconciled.
        Potential overlaps identify occurrences to review. Each candidate needs separate evidence of any duplicate.
      </p>
      {!result && <p role="status" className="text-sm text-slate-600">Reading saved Planner history…</p>}
      {result?.error && (
        <div className="space-y-2">
          <p role="alert">{result.error}</p>
          <button type="button" className={buttonClass} onClick={() => setRefresh(refresh + 1)}>Try again</button>
        </div>
      )}
      {review && (
        <section aria-label="Saved entries without schedules" className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <p className="font-semibold">{review.counts.total} orphaned entries · {review.counts.validated} validated</p>
          <div className="grid gap-3 text-sm sm:grid-cols-3">
            <label>
              Entry year
              <select className={selectClass} value={year} onChange={(event) => setYear(event.target.value)}>
                <option value="">All years</option>
                {years.map((item) => <option key={item}>{item}</option>)}
              </select>
            </label>
            <label>
              Validation status
              <select className={selectClass} value={validation} onChange={(event) => setValidation(event.target.value)}>
                <option value="">All statuses</option>
                <option value="validated">Validated</option>
                <option value="draft">Saved draft</option>
              </select>
            </label>
            <label>
              Overlap status
              <select className={selectClass} value={overlapFilter} onChange={(event) => setOverlapFilter(event.target.value)}>
                <option value="">All overlap statuses</option>
                {Object.entries(plannerOverlapLabels).map(([key, value]) => <option key={key} value={key}>{value}</option>)}
              </select>
            </label>
          </div>
          <p role="status" className="text-sm text-slate-600">Showing {filtered.length} of {review.counts.total} entries.</p>
          {filtered.length === 0 && <p className="text-sm text-slate-600">No entries match these filters.</p>}
          {filtered.map((record) => (
            <SavedEntry key={record.key} record={record} marker={marker} currency={currency} overlap={record.overlap} />
          ))}
        </section>
      )}
      {review?.invalid.length > 0 && (
        <section aria-label="Entries with invalid identity" className="space-y-3 rounded-2xl border border-amber-200 bg-white p-4 shadow-sm">
          <h3 className="font-semibold">Entries with invalid identity ({review.invalid.length})</h3>
          <p className="text-sm text-slate-600">These records have a malformed key or conflicting saved identity. They require review before they can be classified.</p>
          {review.invalid.map((record, index) => (
            <SavedEntry key={index} record={record} marker={marker} currency={currency}
              overlap={{ status: 'unknown', reason: 'The saved entry identity needs review.', candidates: [] }} />
          ))}
        </section>
      )}
    </div>
  );
}
