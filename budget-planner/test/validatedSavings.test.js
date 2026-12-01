import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';
import test from 'node:test';

const hooks = registerHooks({
  resolve(specifier, context, next) {
    return next(specifier.startsWith('.') && !extname(specifier) ? `${specifier}.js` : specifier, context);
  },
});
const { getSafeAppData, getDataHealthDetails } = await import('../src/data/migrations.js');
const {
  buildExportPlannerRows, buildPlannerRows, buildSavingsBucketProjection, buildValidatedPlannerBucketActivities,
} = await import('../src/logic/projectionLogic.js');
hooks.deregister();

const fixture = JSON.parse(readFileSync(new URL('./fixtures/validatedSavings.json', import.meta.url)));
const opening = '2026-06-03';
const december = '2026-12-30';
const january = '2027-01-13';
const dates = [opening, december, january];
const existingRows = {
  'total-income': [0, 60, 0], 'total-expenses': [0, 145, 25], 'total-transfers': [0, 250, 0],
  'net-chequing-change': [0, -250, 110], 'projected-chequing': [1000, 750, 860],
  'validated-chequing': [1000, 865, 895], 'projected-savings': [700, 1036, 884],
};

function model(records) {
  const data = getSafeAppData({ ...records, appDataVersion: 2, settings: records.appSettings[0] });
  const input = { ...data, today: '2027-01-14' };
  return { ...input, ...buildPlannerRows(input) };
}

function row(model, id = 'validated-savings') {
  return model.projectionRows.find((row) => row.id === id).amountsByPeriod;
}

function emptyLedger() {
  return {
    ...structuredClone(fixture), scheduledItems: [], plannerEntries: [], transfers: [],
    manualAdjustments: [], savingsBucketAdjustments: [],
  };
}

function schedule(records, id, type, { period = december, active = true, accountId = 'bank-a', ...overrides } = {}, entry = {}) {
  const item = { id, name: id, type, amount: 100, frequency: 'once', startDate: period, accountId, active, ...overrides };
  records.scheduledItems.push(item);
  records.plannerEntries.push({
    entryKey: `${id}__${period}`, scheduledItemId: id, payPeriodDate: period, validated: true,
    plannedAmount: 100, useActual: false, scheduledItemSnapshot: { ...item },
    scheduledItemSnapshotProvenance: 'captured-at-entry-save', ...entry,
  });
}

function transfer(id, fromAccountId, toAccountId, amount, validated, { period = december, ...other } = {}) {
  return { id, date: period, payPeriodDate: period, fromAccountId, toAccountId, amount, validated, ...other };
}

test('approved ledger, archived opening balance and signed bucket comparator match across the year boundary', () => {
  const records = structuredClone(fixture);
  const before = structuredClone(records);
  const result = model(records);
  const ids = result.projectionRows.map(({ id }) => id);
  assert.equal(ids.length, 8);
  assert.deepEqual(ids.slice(-3), ['validated-chequing', 'validated-savings', 'projected-savings']);
  assert.equal(result.projectionRows[6].type, 'balance');
  // December: 700 + 100 scheduled + 60 interest + 9 account + 17 bucket + 35 transfer.
  // January: 921 - 25 fee lines - 11 account - 6 bucket - 30 transfer.
  assert.deepEqual(dates.map(date => row(result)[date]), [700, 921, 849]);
  assert.equal(row(result)['2027-01-27'], 849);
  assert.deepEqual(dates.map(date => row(model({ ...records, savingsBucketAdjustments: [] }))[date]), [700, 904, 838]);
  for (const [id, expected] of Object.entries(existingRows)) {
    assert.deepEqual(dates.map(date => row(result, id)[date]), expected, id);
  }
  assert.deepEqual(records, before);
});

test('validated saved plan, actual and line items win, including zero and archived source routing', () => {
  const data = emptyLedger();
  schedule(data, 'planned-income', 'income', { active: false, amount: 800 }, { plannedAmount: 11 });
  schedule(data, 'actual-income', 'income', { accountId: 'cash' }, {
    actualAmount: 24, useActual: true, scheduledItemSnapshot: { id: 'actual-income', type: 'income', accountId: 'bank-b' },
  });
  schedule(data, 'line-expense', 'expense', {}, {
    actualAmount: 55, useActual: true, lineItems: [{ id: 'a', amount: 12 }, { id: 'b', amount: 7 }],
  });
  schedule(data, 'saved-zero', 'expense', {}, { plannedAmount: 0 });
  schedule(data, 'forecast-income', 'income', {}, { validated: false });
  schedule(data, 'forecast-expense', 'expense', {}, { validated: false });
  assert.equal(row(model(data))[december], 716); // 700 + 11 + 24 - 19
});

test('current source rules retain usable evidence and exclude conflicting, invalid, off-cadence and orphan history', () => {
  const data = emptyLedger();
  schedule(data, 'no-snapshot', 'income', {}, { plannedAmount: 12, scheduledItemSnapshot: undefined });
  schedule(data, 'unverified', 'income', {}, { plannedAmount: 8, scheduledItemSnapshotProvenance: 'unverified-current-source' });
  schedule(data, 'mismatched', 'income', {}, { scheduledItemSnapshot: { id: 'other', type: 'income', accountId: 'bank-a' } });
  schedule(data, 'bad-amount', 'income', {}, { plannedAmount: '' });
  schedule(data, 'stale-account', 'income', {}, { scheduledItemSnapshot: { id: 'stale-account', type: 'income', accountId: 'missing-bank' } });
  schedule(data, 'bad-identity', 'income', {}, { payPeriodDate: january });
  schedule(data, 'outside', 'income', { period: '2025-11-05', active: false });
  schedule(data, 'off-cadence', 'income', { period: '2026-12-31', active: false });
  schedule(data, 'orphan', 'income');
  data.scheduledItems.pop();
  assert.equal(row(model(data))[december], 720); // 700 + 12 + 8
});

test('validated scheduled savings retain aggregate routing with absent and unresolved destinations', () => {
  const data = emptyLedger();
  schedule(data, 'bucket-only', 'transfer', { savingsBucketId: 'reserve' }, { plannedAmount: 23 });
  schedule(data, 'missing-destination', 'transfer', { accountId: 'missing-account', toAccountId: 'unavailable', bucketId: 'missing-bucket' }, { plannedAmount: 7 });
  schedule(data, 'forecast', 'transfer', { savingsBucketId: 'reserve' }, { validated: false });
  assert.equal(row(model(data))[december], 730);
});

test('manual transfer legs use strict flags and retain only recognized savings accounts', () => {
  const data = emptyLedger();
  data.transfers = [
    transfer('confirmed-deposit', 'cash', 'bank-a', 12, true),
    transfer('legacy-deposit', 'cash', 'bank-b', 9, 'true'),
    transfer('confirmed-withdrawal', 'bank-b', 'cash', 6, true, { period: january }),
    transfer('single-debit', 'bank-a', 'missing', 3, true, { period: january }),
    transfer('single-credit', 'missing', 'bank-a', 5, true),
    transfer('internal', 'bank-a', 'bank-b', 40, true),
    ...[false, 'false', 'no', 1, null, undefined, {}, ' TRUE'].map((flag, index) =>
      transfer(`draft-${index}`, 'cash', 'bank-a', 80, flag)),
  ];
  assert.deepEqual(dates.map(date => row(model(data))[date]), [700, 726, 717]);
});

test('signed and zero adjustments follow account membership and the aggregate bucket convention', () => {
  const data = emptyLedger();
  data.manualAdjustments = [
    { id: 'positive', accountId: 'bank-b', amount: 9, payPeriodDate: december },
    { id: 'negative', accountId: 'bank-a', amount: -11, payPeriodDate: january },
    { id: 'zero', accountId: 'bank-a', amount: 0, payPeriodDate: january },
    { id: 'missing', accountId: 'absent', amount: 800, payPeriodDate: january },
  ];
  data.savingsBucketAdjustments = [
    { id: 'positive-bucket', bucketId: 'reserve', amount: 17, payPeriodDate: december },
    { id: 'negative-bucket', bucketId: 'missing-bucket', amount: -6, payPeriodDate: january },
    { id: 'zero-bucket', bucketId: 'reserve', amount: 0, payPeriodDate: january },
  ];
  const result = row(model(data));
  assert.deepEqual(dates.map(date => result[date]), [700, 726, 709]);
});

test('matching saved records retain duplicate warnings and remain separately counted', () => {
  const data = emptyLedger();
  schedule(data, 'scheduled-deposit', 'transfer', { savingsBucketId: 'reserve' });
  data.transfers.push(transfer('manual-deposit', 'cash', 'bank-a', 100, true, {
    bucketId: 'reserve', transferType: 'to_savings_bucket',
  }));
  data.savingsBucketAdjustments.push({ id: 'bucket-adjustment', bucketId: 'reserve', amount: 100, payPeriodDate: december });
  const result = model(data);
  assert.equal(row(result)[december], 1000); // 700 + three distinct ledger effects of 100
  assert.equal(buildValidatedPlannerBucketActivities(result)[0].amount, 100);
  assert.ok(getDataHealthDetails(result).warnings.some(({ title }) => title === 'Possible duplicate savings movement'));
});

test('bucket balances and the fixed Planner export retain their independent values', () => {
  const result = model(fixture);
  const [bucket] = buildSavingsBucketProjection(result);
  assert.deepEqual(dates.map(date => bucket.validatedBalanceByPeriod[date]), [150, 302, 266]);
  assert.deepEqual(buildExportPlannerRows(result).find(row => row.date === january), {
    payPeriodLabel: 'Jan 13', date: january, income: 0, fixedExpenses: 25, savingsTransfersIn: 0, remainingBalance: 860,
  });
});
