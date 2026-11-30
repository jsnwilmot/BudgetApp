import { isValidDateString, scheduledItemTypes } from './scheduledItemLogic';

export function getPlannerEntryIdentity(key, entry) {
  if (typeof key !== 'string' || !entry || typeof entry !== 'object') return null;
  const split = key.lastIndexOf('__');
  if (split < 1) return null;
  const id = key.slice(0, split);
  const date = key.slice(split + 2);
  if (!isValidDateString(date) ||
      (entry.scheduledItemId != null && String(entry.scheduledItemId) !== id) ||
      (entry.payPeriodDate != null && entry.payPeriodDate !== date)) return null;
  return { id, date };
}

export function getSavedPlannerEntriesBeforeAnchor(plannerEntries, anchor) {
  if (!isValidDateString(anchor)) return [];

  const history = [];
  for (const [key, entry] of Object.entries(plannerEntries)) {
    const identity = getPlannerEntryIdentity(key, entry);
    if (identity && identity.date < anchor) {
      history.push({ ...identity, key, entry });
    }
  }
  return history.sort((left, right) =>
    left.date.localeCompare(right.date) || left.key.localeCompare(right.key)
  );
}

export function getSavedPlannerReview(entries, scheduledItems) {
  const scheduledIds = new Set(scheduledItems.filter((item) => item?.id != null).map((item) => String(item.id)));
  const orphans = [];
  const invalid = [];
  let validated = 0;
  for (const [key, entry] of entries) {
    const identity = Array.isArray(entry) ? null : getPlannerEntryIdentity(key, entry);
    const isValidated = isSavedPlannerEntryValidated(entry);
    if (!identity) {
      invalid.push({ key, entry, validated: isValidated });
    } else if (!scheduledIds.has(identity.id)) {
      orphans.push({ ...identity, key, entry, validated: isValidated });
      if (isValidated) validated += 1;
    }
  }
  orphans.sort((left, right) => left.date.localeCompare(right.date) || left.key.localeCompare(right.key));
  return { orphans, invalid, scheduledIds, counts: { total: orphans.length, validated } };
}

export function isSavedPlannerEntryValidated(entry) {
  return entry?.validated === true || entry?.validated === 'true';
}

export function summarizeOrphanedPlannerHistory(orphans, anchor, evaluated) {
  const validatedBefore = orphans.filter(({ date, validated }) => validated && date < anchor).length;
  const validatedOnOrAfter = orphans.filter(({ date, validated }) => validated && date >= anchor).length;
  const outside = evaluated && orphans.filter(({ date }) => !evaluated.has(date));
  return {
    validatedBefore, validatedOnOrAfter,
    earliest: orphans[0]?.date,
    latest: orphans.at(-1)?.date,
    outside: outside?.length,
    validatedOnOrAfterOutside: outside?.filter(({ date, validated }) => validated && date >= anchor).length,
  };
}

export function getSavedAmount(value) {
  if (typeof value !== 'number' &&
      (typeof value !== 'string' || !value.trim())) return undefined;
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : undefined;
}

export function getConfirmedAmount(entry) {
  if (entry.historicalAmountNeedsReview ||
      (entry.lineItems != null && !Array.isArray(entry.lineItems))) return undefined;
  if (entry.lineItems?.length) {
    const amounts = entry.lineItems.map((line) => getSavedAmount(line?.amount));
    if (amounts.includes(undefined)) return undefined;
    return getSavedAmount(amounts.reduce((total, amount) => total + amount, 0));
  }
  return getSavedAmount(entry.useActual ? entry.actualAmount : entry.plannedAmount);
}

export function getSavedPlannerReviewAmount(entry) {
  return getConfirmedAmount({ ...entry, useActual: entry.useActual === true || entry.useActual === 'true' });
}

export function getSavedPlannerSource(entry, sourceId) {
  const source = entry?.scheduledItemSnapshot;
  if (source?.id == null || String(source.id) !== String(sourceId) ||
      !scheduledItemTypes.includes(source.type)) return null;
  if (source.bucketId != null && source.savingsBucketId != null &&
      source.bucketId !== source.savingsBucketId) return null;
  return source;
}

export function isConfirmedPlannerSource(entry) {
  return entry.scheduledItemSnapshotProvenance === 'captured-at-entry-save' ||
    (entry.scheduledItemSnapshotProvenance === 'user-reconciled' &&
      Boolean(entry.historicalReview?.source?.evidence?.trim?.()));
}

export function capturePlannerSource(item) {
  return {
    id: item.id,
    name: item.name,
    type: item.type,
    accountId: item.accountId ?? null,
    categoryId: item.categoryId ?? null,
    bucketId: item.bucketId ?? item.savingsBucketId ?? null,
    toAccountId: item.toAccountId ?? null,
    allowLineItems: Boolean(item.allowLineItems),
  };
}

export function preserveLegacyPlannerSource(entry, previousSchedule) {
  if (entry.scheduledItemSnapshot != null) return entry;
  return {
    ...entry,
    scheduledItemSnapshot: capturePlannerSource(previousSchedule),
    scheduledItemSnapshotProvenance: 'unverified-current-source',
  };
}
