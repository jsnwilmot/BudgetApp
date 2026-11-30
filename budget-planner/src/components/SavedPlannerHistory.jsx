import {
  getConfirmedAmount, getSavedAmount, getSavedPlannerReviewAmount, getSavedPlannerSource, isConfirmedPlannerSource,
} from '../logic/plannerHistory';
import { isPlannerCellMarked } from '../logic/plannerLastEntryMarker';
import { formatCurrency } from '../logic/projectionLogic';
import { getPlannerReviewSource, plannerOverlapLabels } from '../logic/plannerOverlap';

function savedText(value) {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}

function savedMoney(value, currency) {
  return value === undefined ? 'Unavailable' : formatCurrency(value, currency);
}

function OverlapDetails({ overlap, currency }) {
  return (
    <div className="space-y-2 rounded-lg bg-slate-50 p-3">
      <p className="font-semibold">{plannerOverlapLabels[overlap.status]}</p>
      <p>{overlap.reason}</p>
      {overlap.candidates.length > 0 && (
        <ul aria-label="Potential matching occurrences" className="space-y-2">
          {overlap.candidates.map((candidate) => (
            <li key={candidate.id} className="space-y-1 break-anywhere rounded-md border border-slate-200 bg-white p-2">
              <p className="font-medium">{candidate.name}</p>
              <p>Scheduled item ID · {candidate.id}</p>
              <p>{candidate.source.type} · {candidate.count} assigned {candidate.count === 1 ? 'occurrence' : 'occurrences'}</p>
              <p>{candidate.validated ? 'Validated' : 'Unvalidated'} · Current amount {savedMoney(candidate.amount, currency)}</p>
              <p>Schedule account · {savedText(candidate.source.fromAccountId ?? candidate.source.accountId) || 'Unavailable'}</p>
              <p>Schedule destination · {savedText(candidate.source.toAccountId) || 'Unavailable'}</p>
              <p>Schedule bucket · {savedText(candidate.source.bucketId ?? candidate.source.savingsBucketId ?? candidate.source.toBucketId) || 'Unavailable'}</p>
              <p>{candidate.comparisons.join(' · ')}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function SavedEntry({ record, marker, currency, overlap }) {
  const { id, date, key } = record;
  const entry = record.entry ?? {};
  const inReview = Boolean(overlap);
  const source = getSavedPlannerSource(entry, id);
  const visibleSource = inReview ? entry.scheduledItemSnapshot : source;
  const conflict = entry.scheduledItemSnapshot != null && !source;
  const verified = source && isConfirmedPlannerSource(entry) && !entry.historicalSourceNeedsReview;
  const validated = inReview ? record.validated : entry.validated;
  const savedAmount = inReview ? getSavedPlannerReviewAmount(entry) : undefined;
  const confirmed = validated ? (inReview ? savedAmount : getConfirmedAmount(entry)) : undefined;
  const planned = getSavedAmount(entry.plannedAmount);
  const actual = getSavedAmount(entry.actualAmount);
  const lineItems = Array.isArray(entry.lineItems) ? entry.lineItems : [];
  const notes = savedText(entry.notes);
  const displayKey = key instanceof Date ? key.toISOString() : savedText(key) || JSON.stringify(key);
  const fields = [
    ['Entry key', displayKey],
    ['Scheduled item ID', id],
    ['Saved type', savedText(visibleSource?.type)],
    ['Saved account ID', savedText(visibleSource?.accountId)],
    ['Saved destination account ID', savedText(visibleSource?.toAccountId)],
    ['Saved category ID', savedText(visibleSource?.categoryId)],
    ['Saved savings bucket ID', savedText(visibleSource?.bucketId ?? visibleSource?.savingsBucketId)],
    ['Planned amount', planned === undefined ? '' : formatCurrency(planned, currency)],
    ['Actual amount', actual === undefined ? '' : formatCurrency(actual, currency)],
  ];
  if (inReview) fields.push(
    ['Saved scheduled item ID', savedText(entry.scheduledItemId)],
    ['Saved pay-period date', savedText(entry.payPeriodDate)],
    ['Saved name', savedText(visibleSource?.name)],
    ['Snapshot source ID', savedText(visibleSource?.id)],
    ['Saved source account ID', savedText(visibleSource?.fromAccountId)],
    ['Saved alternate bucket ID', savedText(visibleSource?.savingsBucketId)],
    ['Saved target bucket ID', savedText(visibleSource?.toBucketId)],
    ['Historical source provenance', savedText(entry.scheduledItemSnapshotProvenance)],
    ['Confirmed amount', validated ? savedMoney(confirmed, currency) : 'Saved draft'],
  );

  return (
    <details className="rounded-lg border border-slate-200">
      <summary className="cursor-pointer break-words px-4 py-3 text-sm font-medium text-slate-900">
        {date ? <time dateTime={date}>{date}</time> : 'Invalid entry identity'}{' · '}
        {savedText(visibleSource?.name) || id || displayKey}{' · '}
        {validated ? 'Validated' : 'Saved draft'}
        {confirmed !== undefined && ` · Confirmed amount ${formatCurrency(confirmed, currency)}`}
        {(id ? isPlannerCellMarked(marker, id, date) : marker?.cellKey === key) && ' · Marked as Last Entry'}
        {inReview && ` · ${plannerOverlapLabels[overlap.status]}`}
      </summary>
      <div className="space-y-3 border-t border-slate-200 px-4 py-3 text-sm text-slate-700">
        {(inReview ? savedAmount === undefined : validated && confirmed === undefined) && (
          <p className="font-medium text-amber-900">Amount needs review.</p>
        )}
        {inReview ? (
          <>
            <p className="font-medium">{getPlannerReviewSource(record).status}</p>
            {id && <p className="font-medium text-amber-900">Excluded from totals until reconciled.</p>}
          </>
        ) : conflict ? (
          <p className="font-medium text-amber-900">Source conflict. The saved source does not match this entry.</p>
        ) : !verified && (
          <p>The original source details could not be verified. Any source details shown come from the saved record.</p>
        )}
        <dl className="space-y-1">
          {fields.filter(([, value]) => inReview || value).map(([label, value]) => (
            <div key={label} className="flex flex-wrap gap-x-2 break-all">
              <dt className="font-medium">{label}</dt>
              <dd>{value || 'Unavailable'}</dd>
            </div>
          ))}
        </dl>
        {notes && <p className="whitespace-pre-wrap break-words"><strong>Notes</strong> {notes}</p>}
        {lineItems.length > 0 && (
          <ul aria-label="Saved line items" className="list-disc space-y-1 pl-5">
            {lineItems.map((line, index) => {
              const amount = getSavedAmount(line?.amount);
              return (
                <li key={index} className="break-words">
                  {savedText(line?.description) || 'Line item'}{' · '}
                  {amount === undefined ? 'Amount needs review' : formatCurrency(amount, currency)}
                </li>
              );
            })}
          </ul>
        )}
        {inReview && <OverlapDetails overlap={overlap} currency={currency} />}
      </div>
    </details>
  );
}

export default function SavedPlannerHistory({ records, marker, currency }) {
  if (records.length === 0) return null;

  return (
    <section aria-labelledby="saved-planner-history" className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <h3 id="saved-planner-history" className="text-lg font-semibold text-slate-950">
        Saved entries before the Planner start
      </h3>
      <p className="text-sm text-slate-600">
        These saved records are read-only. They are outside the calculated pay periods and excluded from Planner totals.
      </p>
      {records.map((record) => (
        <SavedEntry key={record.key} record={record} marker={marker} currency={currency} />
      ))}
    </section>
  );
}
