import { getPlannerEntryIdentity, getSavedPlannerSource, isConfirmedPlannerSource } from './plannerHistory';
import { getProjectionType, isValidDateString } from './scheduledItemLogic';

function isBlank(value) {
  return value == null || (typeof value === 'string' && !value.trim());
}

export function getMissingAccountFields(record, fields, accounts) {
  return fields.filter((field) => record[field] && !accounts.has(record[field]))
    .map((field) => ({ field, accountId: record[field] }));
}

function linkedAccountId(bucket) {
  return bucket.linkedAccountId || bucket.accountId;
}

function savingsAccountIssue(id, accounts, label, reviewInactive = true) {
  const account = accounts.get(id);
  if (isBlank(id)) return `${label} is missing or blank.`;
  if (!account) return `${label} could not be found.`;
  if (account.type !== 'savings') return `${label} is not a Savings account.`;
  if (reviewInactive && account.active === false) {
    return `${label} is inactive or archived and needs review.`;
  }
  return '';
}

function scheduleIssues(schedule, accounts, buckets, deletedBucketIds) {
  const issues = [];
  const hasExplicitDestination = !isBlank(schedule.toAccountId);
  const explicitIssue = hasExplicitDestination
    ? savingsAccountIssue(schedule.toAccountId, accounts, 'Explicit destination account')
    : '';
  if (explicitIssue) issues.push(explicitIssue);

  const bucketIds = [...new Set(
    [schedule.savingsBucketId, schedule.bucketId, schedule.toBucketId].filter((id) => !isBlank(id))
  )];
  if (bucketIds.length === 0) {
    if (!hasExplicitDestination) issues.push('Choose a savings bucket or review the missing destination account.');
    return issues;
  }
  if (bucketIds.length > 1) return [...issues, 'The savings bucket references disagree.'];

  const [bucketId] = bucketIds;
  const bucket = buckets.get(bucketId);
  if (bucket?.deletedAt || deletedBucketIds.has(bucketId)) {
    return [...issues, 'The referenced savings bucket was deleted.'];
  }
  if (!bucket) return [...issues, 'The referenced savings bucket could not be found.'];
  if (bucket.active === false) issues.push('The referenced savings bucket is inactive and needs review.');

  const linkedId = linkedAccountId(bucket);
  const linkedIssue = savingsAccountIssue(linkedId, accounts, 'Bucket linked account');
  if (linkedIssue) issues.push(linkedIssue);
  if (hasExplicitDestination && schedule.toAccountId !== linkedId &&
      accounts.get(schedule.toAccountId)?.type === 'savings' &&
      accounts.get(linkedId)?.type === 'savings') {
    issues.push('The explicit destination and the bucket link point to different Savings accounts.');
  }
  return issues;
}

export function getAccountReferenceIssues({
  accounts,
  savingsBuckets,
  scheduledItems,
  manualAdjustments,
  transfers = [],
  plannerEntries,
}, deletedSavingsBucketIds = []) {
  const accountsById = new Map(accounts.filter((account) => !isBlank(account?.id)).map((account) => [account.id, account]));
  const accountIds = new Set(accounts.map((account) => account.id));
  const bucketsById = new Map(savingsBuckets.filter((bucket) => !isBlank(bucket?.id)).map((bucket) => [bucket.id, bucket]));
  const deletedBucketIds = new Set(deletedSavingsBucketIds);
  const scheduleIds = new Set(scheduledItems.filter((item) => item?.id != null).map((item) => String(item.id)));
  const issues = [];

  function add(kind, name, actionPage, reasons, date, payPeriodDate, missingFields = []) {
    if (reasons.length === 0 && missingFields.length === 0) return;
    issues.push({
      key: issues.length,
      kind,
      name: typeof name === 'string' && name.trim() ? name : 'Unnamed record',
      actionPage,
      reasons,
      missingFields,
      date: isValidDateString(date) ? date : '',
      payPeriodDate: isValidDateString(payPeriodDate) ? payPeriodDate : '',
    });
  }

  for (const bucket of savingsBuckets) {
    if (!bucket || bucket.deletedAt || deletedBucketIds.has(bucket.id)) continue;
    const issue = savingsAccountIssue(linkedAccountId(bucket), accountsById, 'Linked account');
    add('Savings bucket', bucket.name, 'savings-buckets', issue ? [issue] : []);
  }

  for (const schedule of scheduledItems) {
    if (!schedule) continue;
    const isTransfer = getProjectionType(schedule.type) === 'transfer';
    add(isTransfer ? 'Scheduled transfer' : 'Scheduled item', schedule.name, 'scheduled-items',
      isTransfer ? scheduleIssues(schedule, accountsById, bucketsById, deletedBucketIds) : [], schedule.startDate, '',
      getMissingAccountFields(schedule, ['accountId'], accountIds));
  }

  for (const adjustment of manualAdjustments) {
    if (!adjustment) continue;
    const account = accountsById.get(adjustment.accountId);
    let issue = '';
    if (isBlank(adjustment.accountId)) issue = 'Account reference is missing or blank.';
    else if (!account) issue = 'Referenced account could not be found.';
    else if (account.active === false) issue = 'Referenced account is inactive or archived and needs review.';
    add('Manual adjustment', adjustment.name || adjustment.notes || adjustment.adjustmentType,
      'accounts', issue ? [issue] : [], adjustment.date, adjustment.payPeriodDate,
      getMissingAccountFields(adjustment, ['accountId'], accountIds));
  }

  for (const transfer of transfers) {
    if (!transfer) continue;
    add('Manual transfer', transfer.name || transfer.notes || transfer.transferType,
      'transactions', [], transfer.date, transfer.payPeriodDate,
      getMissingAccountFields(transfer, ['fromAccountId', 'toAccountId'], accountIds));
  }

  for (const [key, entry] of Object.entries(plannerEntries)) {
    if (entry?.validated !== true && entry?.validated !== 'true') continue;
    const identity = getPlannerEntryIdentity(key, entry);
    if (!identity || !scheduleIds.has(identity.id)) continue;
    const source = getSavedPlannerSource(entry, identity.id);
    if (!source || getProjectionType(source.type) !== 'transfer' || isBlank(source.toAccountId)) continue;

    // A current bucket link cannot verify the destination of a saved occurrence.
    const issue = savingsAccountIssue(source.toAccountId, accountsById, 'Saved destination account', false);
    const reasons = issue ? [issue] : [];
    if (!isConfirmedPlannerSource(entry) || entry.historicalSourceNeedsReview) {
      reasons.push('The saved destination has unverified historical source details.');
    }
    add('Saved Planner transfer', source.name, 'planner', reasons, '', identity.date);
  }

  return issues;
}
