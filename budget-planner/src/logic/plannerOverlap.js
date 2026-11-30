import { getSavedAmount, getSavedPlannerReviewAmount, getSavedPlannerSource, isConfirmedPlannerSource, isSavedPlannerEntryValidated } from './plannerHistory';
import { getEntryKey } from './projectionLogic';

export const plannerOverlapLabels = {
  potential: 'Potential overlap',
  none: 'No matching occurrence in evaluated range',
  unknown: 'Cannot assess',
};

function sourceType(source) {
  return source.type === 'savings' ? 'transfer' : source.type;
}

function transferBucket(source) {
  const ids = new Set([source.bucketId, source.savingsBucketId, source.toBucketId]
    .filter((id) => typeof id === 'string' && id.trim()));
  return ids.size === 1 ? ids.values().next().value : undefined;
}

function sourceAccount(source) {
  return sourceType(source) === 'transfer' ? source.fromAccountId ?? source.accountId : source.accountId;
}

export function getPlannerReviewSource(record) {
  const source = record.id && getSavedPlannerSource(record.entry, record.id);
  if (record.entry?.scheduledItemSnapshot == null) return { status: 'Missing source information' };
  if (!source || (sourceType(source) === 'transfer' &&
    ((source.fromAccountId != null && source.accountId != null && source.fromAccountId !== source.accountId) ||
      new Set([source.bucketId, source.savingsBucketId, source.toBucketId].filter((id) => id != null)).size > 1))) {
    return { status: 'Conflicting source information' };
  }
  const verified = isConfirmedPlannerSource(record.entry) && !record.entry.historicalSourceNeedsReview;
  return { source, verified, status: verified ? 'Verified original source' : 'Unverified historical source' };
}

export function buildPlannerOverlapIndex(plannerData, plannerEntries, orphanDates, scheduledIds) {
  const dates = new Set(orphanDates);
  const evaluated = new Set(plannerData.payPeriods.map(({ date }) => date));
  const occurrences = new Map();
  for (const row of plannerData.rows) {
    if (!scheduledIds.has(String(row.id))) continue;
    for (const [date, count] of row.occurrenceCounts) {
      if (!dates.has(date) || (row.item.endDate && date > row.item.endDate)) continue;
      const entry = plannerEntries[getEntryKey(row.id, date)];
      const validated = isSavedPlannerEntryValidated(entry);
      const warning = row.historyWarningsByPeriod[date];
      const candidate = {
        id: row.id,
        name: row.name,
        source: row.item,
        validated,
        count,
        amount: validated && (warning?.amount || warning?.source === 'Source conflict')
          ? undefined : getSavedAmount(row.amountsByPeriod[date]),
      };
      const list = occurrences.get(date) ?? [];
      list.push(candidate);
      occurrences.set(date, list);
    }
  }
  return { evaluated, occurrences };
}

function unknown(reason) {
  return { status: 'unknown', reason, candidates: [] };
}

function compareDetail(label, saved, current) {
  if (saved == null || saved === '' || current == null || current === '') return `${label} comparison unavailable`;
  return `${label} ${saved === current ? 'matches' : 'differs'}`;
}

export function assessPlannerOverlap(record, index) {
  if (!record.id) return unknown('The saved entry identity needs review.');
  const { source, verified } = getPlannerReviewSource(record);
  if (!verified) return unknown('The original source could not be verified.');
  if (!index.evaluated.has(record.date)) return unknown('This saved date is outside the evaluated Planner pay periods.');

  const type = sourceType(source);
  const isTransfer = type === 'transfer';
  const bucket = isTransfer ? transferBucket(source) : undefined;
  if (isTransfer && !bucket) return unknown('The saved transfer has no verifiable bucket.');
  const amount = getSavedPlannerReviewAmount(record.entry);
  const periodMatches = (index.occurrences.get(record.date) ?? []).filter((candidate) => sourceType(candidate.source) === type);
  const candidates = periodMatches
    .filter((candidate) => !isTransfer || transferBucket(candidate.source) === bucket)
    .map((candidate) => ({
      ...candidate,
      comparisons: [
        compareDetail('Amount', amount, candidate.amount),
        compareDetail('Account', sourceAccount(source), sourceAccount(candidate.source)),
        ...(isTransfer ? [compareDetail('Destination account', source.toAccountId, candidate.source.toAccountId)] : []),
      ],
    }));
  if (candidates.length) return {
    status: 'potential',
    reason: isTransfer
      ? 'Same pay period, transaction type, and savings bucket. Review the amounts and accounts.'
      : 'Same pay period and transaction type. Review the amounts and accounts.',
    candidates,
  };
  if (amount === undefined) return unknown('The saved amount needs review.');
  if (isTransfer && periodMatches.some((candidate) => !transferBucket(candidate.source))) {
    return unknown('A scheduled transfer in this period has an unavailable bucket.');
  }
  return { status: 'none', reason: 'The evaluated Planner contains no generated occurrence that meets these criteria.', candidates: [] };
}
