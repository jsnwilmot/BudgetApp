import { normalizePlannerEntriesRecord } from '../data/migrations';
import { getSavedAmount, getSavedPlannerReviewAmount, getSavedPlannerSource, isConfirmedPlannerSource, isSavedPlannerEntryValidated } from './plannerHistory';
import { getEntryKey } from './projectionLogic';
import { normalizeScheduledItem } from './scheduledItemLogic';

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

export function getReviewAccountLabel(accountsById, id) {
  if (id == null || id === '') return 'No account recorded';
  const account = accountsById.get(id);
  return account ? account.name?.trim?.() || 'Unnamed account' : 'Account not found';
}

export function getOccurrenceReferences(source, bucketsById) {
  const type = sourceType(source);
  const bucketId = type === 'transfer' ? transferBucket(source) : undefined;
  const bucket = bucketsById.get(bucketId);
  const explicitDestination = source.toAccountId;
  const hasDestination = explicitDestination != null && explicitDestination !== '';
  const linkedDestination = !hasDestination && !bucket?.deletedAt
    ? bucket?.linkedAccountId || bucket?.accountId : undefined;
  const accountId = type === 'income' ? source.fromAccountId : sourceAccount(source);
  const destinationId = type === 'income' ? source.accountId : hasDestination ? explicitDestination : linkedDestination;
  return {
    accountId, bucketId, bucket, linkedDestination, destinationId,
  };
}

const settingsFields = ['payPeriodAnchorDate', 'payFrequencyDays', 'projectionMonths', 'monthlyBillAssignmentRule', 'currency'];
const scheduleFields = [
  'name', 'type', 'accountId', 'fromAccountId', 'toAccountId', 'bucketId', 'savingsBucketId', 'toBucketId',
  'amount', 'startDate', 'endDate', 'frequency', 'dueDay', 'dueMonth', 'active', 'allowLineItems',
];

function comparisonEntry(entry) {
  const source = entry.scheduledItemSnapshot;
  const lines = entry.lineItems ?? [];
  return [
    entry.scheduledItemId, entry.payPeriodDate, entry.validated, entry.useActual, entry.plannedAmount,
    entry.actualAmount, entry.historicalAmountNeedsReview, entry.historicalSourceNeedsReview,
    entry.scheduledItemSnapshotProvenance, entry.notes,
    source != null, source?.id, source?.name, source?.type, source?.accountId, source?.fromAccountId,
    source?.toAccountId, source?.bucketId, source?.savingsBucketId, source?.toBucketId,
    ...lines.flatMap(({ amount, description }) => [amount, description]),
  ];
}

export function isPlannerReviewCurrent(snapshot, { settings, scheduledItems, plannerEntries }) {
  if (settingsFields.some((field) => snapshot.settings[field] !== settings[field])) return false;
  const currentSchedules = new Map(scheduledItems.map((item) => [item.id, normalizeScheduledItem(item)]));
  if (snapshot.scheduledItems.length !== currentSchedules.size || snapshot.scheduledItems.some((record) => {
    const saved = normalizeScheduledItem(record);
    const loaded = currentSchedules.get(saved.id);
    return !loaded || scheduleFields.some((field) => !Object.is(saved[field], loaded[field]));
  })) return false;

  // Compare fields used for the review and Planner amounts. Legacy line IDs and
  // timestamps can be filled in by normalization without any saved edit.
  const savedEntries = Object.entries(normalizePlannerEntriesRecord(Object.fromEntries(snapshot.entries)));
  return savedEntries.length === Object.keys(plannerEntries).length && savedEntries.every(([key, entry]) => {
    if (!Object.hasOwn(plannerEntries, key)) return false;
    const saved = comparisonEntry(entry);
    const loaded = comparisonEntry(plannerEntries[key]);
    return saved.length === loaded.length && saved.every((field, index) => Object.is(field, loaded[index]));
  });
}

function getAmountBasis(item, entry, validated, amount) {
  if (amount === undefined) return 'Amount unavailable for this pay period';
  if (entry?.lineItems?.length && (validated || item.allowLineItems)) {
    return validated ? 'Validated saved line items' : 'Unvalidated saved line items';
  }
  if (entry?.useActual && (validated || !Number.isNaN(Number(entry.actualAmount)))) {
    return validated ? 'Validated saved actual amount' : 'Unvalidated saved actual amount';
  }
  return validated ? 'Validated saved planned amount' : 'Schedule amount for this pay period';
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
      const amount = validated && (warning?.amount || warning?.source === 'Source conflict')
        ? undefined : getSavedAmount(row.amountsByPeriod[date]);
      const candidate = {
        id: row.id,
        name: row.name,
        source: row.item,
        validated,
        count,
        amount,
        amountBasis: getAmountBasis(row.item, entry, validated, amount),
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
  if (!record.id) return unknown('Comparison is unavailable because the saved entry identity is invalid.');
  if (!index) return unknown('Refresh FinPath to compare this entry with the current Planner.');
  if (!index.evaluated.has(record.date)) return unknown('This saved date is outside the evaluated Planner pay periods.');
  const { source, verified } = getPlannerReviewSource(record);
  if (!verified) return {
    ...unknown('The original source could not be verified.'),
    manualComparison: index.occurrences.get(record.date) ?? [],
  };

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
