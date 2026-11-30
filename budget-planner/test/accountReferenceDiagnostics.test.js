import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';
import test from 'node:test';

const hooks = registerHooks({
  resolve(specifier, context, next) {
    return next(specifier.startsWith('.') && !extname(specifier) ? `${specifier}.js` : specifier, context);
  },
});
const { getDataHealthSummary } = await import('../src/data/migrations.js');
const { buildPlannerRows, buildSavingsBucketProjection } = await import('../src/logic/projectionLogic.js');
hooks.deregister();

const december = '2026-12-30';
const january = '2027-01-13';
const firstSavings = 'local-savings';
const secondSavings = '96ca9048-1c9b-49ac-b215-283760c739c6';
const schedule = {
  id: 'reserve__schedule', name: 'Synthetic reserve contribution', type: 'transfer',
  frequency: 'once', startDate: december, amount: 100, accountId: 'cash', savingsBucketId: 'reserve',
  createdAt: '2026-06-03T12:00:00Z', updatedAt: '2026-06-03T12:00:00Z',
};

function fixture(overrides = {}) {
  return {
    appDataVersion: 2,
    today: january,
    settings: { payPeriodAnchorDate: '2026-06-03', payFrequencyDays: 14, projectionMonths: 3 },
    accounts: [
      { id: 'cash', type: 'chequing', startingBalance: 1000 },
      { id: firstSavings, type: 'savings', startingBalance: 500, active: true },
      { id: secondSavings, type: 'savings', startingBalance: 200, active: true },
      { id: 'archived', type: 'savings', startingBalance: 0, active: false },
    ],
    savingsBuckets: [{ id: 'reserve', name: 'Synthetic reserve', startingAmount: 20, linkedAccountId: firstSavings }],
    scheduledItems: [{ ...schedule }],
    manualAdjustments: [], plannerEntries: {},
    ...overrides,
  };
}

function health(data, deleted) {
  return getDataHealthSummary(data, deleted).healthDetails;
}

test('Data Health identifies bad savings bucket references by record and reason', () => {
  const savingsBuckets = [
    ['blank', '  '], ['missing', undefined], ['unknown', 'acct-savings'],
    ['wrong type', 'cash'], ['archived', 'archived'], ['healthy', secondSavings],
  ].map(([name, linkedAccountId]) => ({ id: name, name, linkedAccountId, startingAmount: 0 }));
  const details = health(fixture({ savingsBuckets, scheduledItems: [] }));
  const issues = details.accountReferenceIssues;
  assert.equal(issues.length, 5);
  assert.deepEqual(issues.map(({ name, reasons, actionPage }) => [name, reasons[0], actionPage]), [
    ['blank', 'Linked account is missing or blank.', 'savings-buckets'],
    ['missing', 'Linked account is missing or blank.', 'savings-buckets'],
    ['unknown', 'Linked account could not be found.', 'savings-buckets'],
    ['wrong type', 'Linked account is not a Savings account.', 'savings-buckets'],
    ['archived', 'Linked account is inactive or archived and needs review.', 'savings-buckets'],
  ]);
  assert.equal(details.warnings.filter(({ title }) => title === 'Account references need review').length, 1);
});

test('Valid bucket-only and valid explicit account-only schedules have no account diagnostic', () => {
  const data = fixture();
  const options = [
    schedule,
    { ...schedule, type: 'savings', toAccountId: null },
    { ...schedule, toAccountId: '  ' },
    { ...schedule, toAccountId: firstSavings },
    { ...schedule, savingsBucketId: null, toBucketId: 'reserve' },
    { ...schedule, savingsBucketId: null, toAccountId: secondSavings },
  ];
  for (const item of options) {
    data.scheduledItems = [item];
    assert.deepEqual(health(data).accountReferenceIssues, []);
  }
  data.scheduledItems = [schedule];
  data.savingsBuckets = [{ ...data.savingsBuckets[0], linkedAccountId: undefined, accountId: firstSavings }];
  assert.deepEqual(health(data).accountReferenceIssues, []);
});

test('Scheduled diagnostics distinguish explicit destination errors and conflicting links', () => {
  const data = fixture();
  for (const [toAccountId, expected] of [
    ['no-savings', 'Explicit destination account could not be found.'],
    ['cash', 'Explicit destination account is not a Savings account.'],
    ['archived', 'Explicit destination account is inactive or archived and needs review.'],
    [secondSavings, 'The explicit destination and the bucket link point to different Savings accounts.'],
  ]) {
    data.scheduledItems = [{ ...schedule, toAccountId }];
    const [issue] = health(data).accountReferenceIssues;
    assert.equal(issue.date, december);
    assert.equal(issue.actionPage, 'scheduled-items');
    assert.ok(issue.reasons.includes(expected));
  }
  data.scheduledItems = [{ ...schedule, toAccountId: undefined, savingsBucketId: undefined }];
  assert.match(health(data).accountReferenceIssues[0].reasons[0], /missing destination/);
});

test('Scheduled diagnostics distinguish missing, deleted, inactive and broken buckets', () => {
  const data = fixture();
  data.savingsBuckets.push(
    { id: 'inactive', linkedAccountId: firstSavings, startingAmount: 0, active: false },
    { id: 'deleted', startingAmount: 0, deletedAt: '2026-06-03' },
    { id: 'broken', linkedAccountId: 'acct-savings', startingAmount: 0 },
  );
  for (const [savingsBucketId, expected] of [
    ['missing', 'The referenced savings bucket could not be found.'],
    ['deleted', 'The referenced savings bucket was deleted.'],
    ['removed-from-display', 'The referenced savings bucket was deleted.'],
    ['inactive', 'The referenced savings bucket is inactive and needs review.'],
    ['broken', 'Bucket linked account could not be found.'],
  ]) {
    data.scheduledItems = [{ ...schedule, savingsBucketId }];
    const issues = health(data, ['removed-from-display']).accountReferenceIssues;
    const current = issues.find(({ kind }) => kind === 'Scheduled transfer');
    assert.deepEqual(current.reasons, [expected]);
    assert.equal(issues.some(({ name }) => name === 'deleted'), false);
  }
  data.scheduledItems = [{ ...schedule, bucketId: 'broken' }];
  assert.deepEqual(health(data).accountReferenceIssues.find(({ kind }) => kind === 'Scheduled transfer').reasons,
    ['The savings bucket references disagree.']);
});

test('Historical destinations use the saved reference and orphan counts use original occurrence identity', () => {
  const data = fixture({ scheduledItems: [{ ...schedule, toAccountId: firstSavings }] });
  const original = { id: schedule.id, type: 'transfer', name: 'Synthetic original', toAccountId: 'archived' };
  const entry = { validated: true, scheduledItemSnapshot: original, scheduledItemSnapshotProvenance: 'captured-at-entry-save' };
  const key = `${schedule.id}__${december}`;
  data.plannerEntries = {
    [key]: entry,
    [`missing__schedule__${december}`]: { validated: true },
    [`missing__schedule__${january}`]: { validated: false },
    'legacy__2026-06-03': { validated: 'true' },
    [`legacy__${january}`]: { scheduledItemId: schedule.id, validated: true },
  };
  let details = health(data);
  assert.deepEqual(details.orphanedPlannerEntries, { total: 3, validated: 2 });
  assert.ok(details.warnings.some(({ title }) => title === 'Planner entries reference missing scheduled items'));
  assert.deepEqual(details.accountReferenceIssues, []);
  data.plannerEntries[key] = { ...entry, scheduledItemSnapshot: { ...original, toAccountId: null, bucketId: 'reserve' } };
  assert.deepEqual(health(data).accountReferenceIssues, []);
  data.plannerEntries[key] = { ...entry, scheduledItemSnapshot: { ...original, toAccountId: 'missing-original' } };
  details = health(data);
  assert.deepEqual(details.accountReferenceIssues.map(({ kind, payPeriodDate, reasons }) => [kind, payPeriodDate, reasons]), [
    ['Saved Planner transfer', december, ['Saved destination account could not be found.']],
  ]);
});

test('Manual adjustment diagnostics keep names, dates and adjustment membership', () => {
  const manualAdjustments = [null, 'missing', 'archived', 'cash'].map((accountId, index) => ({
    id: `adjustment-${index}`, notes: `Synthetic adjustment ${index}`,
    accountId, date: '2027-01-14', payPeriodDate: january, amount: -25,
  }));
  const data = fixture({ manualAdjustments });
  const before = structuredClone(data);
  const details = health(data);
  assert.deepEqual(details.accountReferenceIssues.map(({ name, date, payPeriodDate, actionPage, reasons }) =>
    [name, date, payPeriodDate, actionPage, reasons[0]]), [
    ['Synthetic adjustment 0', '2027-01-14', january, 'accounts', 'Account reference is missing or blank.'],
    ['Synthetic adjustment 1', '2027-01-14', january, 'accounts', 'Referenced account could not be found.'],
    ['Synthetic adjustment 2', '2027-01-14', january, 'accounts', 'Referenced account is inactive or archived and needs review.'],
  ]);
  assert.ok(details.warnings.some(({ title }) => title === 'Missing account references'));
  assert.deepEqual(data, before);
});

test('Diagnostics leave all affected account and bucket projection values unchanged', () => {
  const data = fixture({ scheduledItems: [{ ...schedule, toAccountId: 'missing' }] });
  data.plannerEntries[`${schedule.id}__${december}`] = { validated: true, plannedAmount: 100 };
  data.plannerEntries[`removed__${january}`] = { validated: true, plannedAmount: 400 };
  data.manualAdjustments.push({ id: 'unattributed', date: january, payPeriodDate: january, accountId: null, amount: 80 });
  const original = structuredClone(data);
  const planner = buildPlannerRows(data);
  const bucket = buildSavingsBucketProjection({ ...data, ...planner })[0];
  assert.ok(health(data).accountReferenceIssues.length > 0);
  assert.deepEqual(data, original);
  assert.deepEqual(buildPlannerRows(data), planner);
  for (const period of [december, january]) {
    const value = (id) => planner.projectionRows.find((row) => row.id === id).amountsByPeriod[period];
    assert.deepEqual([value('projected-chequing'), value('validated-chequing'), value('projected-savings'),
      bucket.balanceByPeriod[period], bucket.validatedBalanceByPeriod[period]], [900, 900, 800, 120, 120]);
  }
});
