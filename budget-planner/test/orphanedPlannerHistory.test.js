import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';
import test from 'node:test';

const hooks = registerHooks({
  resolve(specifier, context, next) {
    return next(specifier.startsWith('.') && !extname(specifier) ? `${specifier}.js` : specifier, context);
  },
});
const { getSavedPlannerReview, getConfirmedAmount } = await import('../src/logic/plannerHistory.js');
const { buildPlannerRows } = await import('../src/logic/projectionLogic.js');
const { assessPlannerOverlap, buildPlannerOverlapIndex, getPlannerReviewSource } = await import('../src/logic/plannerOverlap.js');
const { getDataHealthDetails } = await import('../src/data/migrations.js');
hooks.deregister();

const december = '2026-12-30';
const january = '2027-01-13';
const anchor = '2026-06-03';
const historySource = 'historical__source';
const snapshot = {
  id: historySource, name: 'Synthetic historical transfer', type: 'transfer',
  accountId: 'old-cash', toAccountId: 'old-bank', bucketId: 'synthetic-reserve',
};

function historical(date = december, overrides = {}) {
  return {
    key: `${historySource}__${date}`, id: historySource, date, validated: true,
    entry: {
      plannedAmount: 0, validated: true, scheduledItemSnapshot: snapshot,
      scheduledItemSnapshotProvenance: 'captured-at-entry-save',
      ...overrides,
    },
  };
}

function schedule(id, fields = {}) {
  return {
    id, name: id, type: 'transfer', amount: 100, accountId: 'current-cash', toAccountId: 'current-bank',
    bucketId: 'synthetic-reserve', active: true, frequency: 'once', startDate: december,
    createdAt: '2026-06-03T12:00:00Z', updatedAt: '2026-06-03T12:00:00Z',
    ...fields,
  };
}

function build(scheduledItems, plannerEntries = {}, rule = 'previous-pay-period') {
  return buildPlannerRows({
    settings: { payPeriodAnchorDate: anchor, payFrequencyDays: 14, projectionMonths: 3, monthlyBillAssignmentRule: rule },
    today: '2027-01-14', accounts: [], manualAdjustments: [], scheduledItems, plannerEntries,
  });
}

function overlap(record, schedules, entries = {}, rule) {
  const plan = build(schedules, entries, rule);
  const index = buildPlannerOverlapIndex(plan, entries, [record.date], new Set(schedules.map(({ id }) => id)));
  return assessPlannerOverlap(record, index);
}

test('25 orphaned entries and 11 validated agree with Data Health across saved dates', () => {
  const dates = ['2024-01-12', anchor, december, january, '2030-01-12'];
  const entries = Array.from({ length: 25 }, (_, i) => [
    `missing-${i}__${dates[i % dates.length]}`, { plannedAmount: i, validated: i < 11 ? 'true' : 'false' },
  ]);
  entries.push(
    [`archived__item__${december}`, { validated: true, scheduledItemId: 'archived__item' }],
    ['invalid-key', { validated: true }],
    [`conflict__${january}`, { validated: true, scheduledItemId: 'different' }],
  );
  const scheduledItems = [schedule('archived__item', { active: false })];
  const review = getSavedPlannerReview(entries, scheduledItems);
  const health = getDataHealthDetails({ appDataVersion: 2, plannerEntries: Object.fromEntries(entries), scheduledItems });
  assert.deepEqual(health.orphanedPlannerEntries, review.counts);
  assert.deepEqual(review.counts, { total: 25, validated: 11 });
  assert.deepEqual(review.invalid.map(({ key }) => key), ['invalid-key', `conflict__${january}`]);
  assert.equal(review.orphans.some(({ id }) => id === 'archived__item'), false);
  assert.deepEqual([...new Set(review.orphans.map(({ date }) => date))], dates);
});

test('overlap uses assigned occurrences, including January 13 monthly bills assigned to December 30', () => {
  const schedules = [
    schedule('month', { frequency: 'monthly', startDate: january, dueDay: 13, amount: 0 }),
    schedule('once', { startDate: january }),
    schedule('inactive', { active: false }),
    schedule('ended', { frequency: 'weekly', startDate: '2026-12-16', endDate: '2026-12-29' }),
    schedule('other-bucket', { bucketId: 'different' }),
    schedule('other-type', { type: 'expense' }),
  ];
  const entries = {
    [`month__${december}`]: { validated: true, plannedAmount: 0 },
    [`inactive__${december}`]: { validated: true, plannedAmount: 100 },
    [`ended__${december}`]: { validated: true, plannedAmount: 100 },
  };
  const dec = overlap(historical(), schedules, entries);
  assert.equal(dec.status, 'potential');
  assert.deepEqual(dec.candidates.map(({ id, amount, validated }) => [id, amount, validated]), [['month', 0, true]]);
  assert.deepEqual(dec.candidates[0].comparisons, ['Amount matches', 'Account differs', 'Destination account differs']);
  assert.deepEqual(overlap(historical(january), schedules, entries).candidates.map(({ id }) => id), ['once']);
  assert.equal(overlap(historical(), schedules, entries, 'same-pay-period').status, 'none');
});

test('multiple candidates with different amount and account stay potential matches', () => {
  const amount = historical(december, { useActual: true, actualAmount: -25, plannedAmount: 0 });
  assert.equal(getConfirmedAmount(amount.entry), -25);
  const result = overlap(amount, [
    schedule('first', { amount: 100 }),
    schedule('second', { amount: 25, accountId: 'old-cash', toAccountId: 'old-bank' }),
  ]);
  assert.equal(result.status, 'potential');
  assert.equal(result.candidates.length, 2);
  assert.deepEqual(result.candidates[1].comparisons, ['Amount differs', 'Account matches', 'Destination account matches']);
  const legacy = historical(december, { useActual: 'false', actualAmount: 25, plannedAmount: 0 });
  assert.equal(overlap(legacy, [schedule('zero', { amount: 0 })]).candidates[0].comparisons[0], 'Amount matches');
});

test('missing evidence, conflicting snapshots, invalid identities and dates outside the range are uncertain', () => {
  const candidates = [schedule('candidate')];
  for (const record of [
    historical('2030-01-12'),
    historical('2025-01-14'),
    historical('2026-12-31'),
    historical(december, { scheduledItemSnapshot: null }),
    historical(december, { scheduledItemSnapshot: { ...snapshot, id: 'conflict' } }),
    historical(december, { scheduledItemSnapshotProvenance: 'unverified-current-source' }),
    historical(december, { scheduledItemSnapshot: { ...snapshot, fromAccountId: 'conflict' } }),
    { key: 'malformed', entry: {} },
  ]) assert.equal(overlap(record, candidates).status, 'unknown');
  assert.equal(getPlannerReviewSource(historical(december, { scheduledItemSnapshot: null })).status, 'Missing source information');
  assert.equal(getPlannerReviewSource(historical(december, { scheduledItemSnapshot: { ...snapshot, id: 'wrong' } })).status,
    'Conflicting source information');
  assert.equal(overlap(historical(december, { plannedAmount: '' }), []).status, 'unknown');
  assert.equal(overlap(historical(), [schedule('unknown-bucket', { bucketId: undefined })]).status, 'unknown');
  assert.equal(overlap(historical(), [schedule('other', { bucketId: 'different' })]).status, 'none');
});

test('missing account diagnostics count original fields while grouping them by record', () => {
  const health = getDataHealthDetails({
    appDataVersion: 2,
    accounts: [{ id: 'archived-account', active: false }],
    scheduledItems: [
      schedule('funding', { accountId: 'missing-funding' }),
      schedule('income', { type: 'income', accountId: 'missing-deposit' }),
      schedule('archived', { type: 'expense', accountId: 'archived-account' }),
    ],
    manualAdjustments: [{ name: 'adjustment', accountId: 'missing-adjustment', date: january }],
    transfers: [{ name: 'both', fromAccountId: 'missing-from', toAccountId: 'missing-to', date: january }],
  });
  const missing = health.accountReferenceIssues.filter(({ missingFields }) => missingFields.length);
  assert.equal(missing.length, 4);
  assert.deepEqual(missing.at(-1).missingFields, [
    { field: 'fromAccountId', accountId: 'missing-from' }, { field: 'toAccountId', accountId: 'missing-to' },
  ]);
  assert.equal(health.warnings.find(({ title }) => title === 'Missing account references').message,
    '5 account references point to missing accounts.');
});

test('review preserves inputs and orphan entries have zero effect on existing projection totals', () => {
  const entry = historical();
  const entries = { [entry.key]: entry.entry };
  const schedules = [schedule('remaining')];
  const before = structuredClone(entries);
  overlap(entry, schedules, entries);
  assert.deepEqual(entries, before);
  assert.deepEqual(build(schedules, entries).projectionRows, build(schedules).projectionRows);
});
