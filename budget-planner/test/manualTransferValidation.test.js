import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';
import test from 'node:test';

const hooks = registerHooks({
  resolve(specifier, context, next) {
    return next(specifier.startsWith('.') && !extname(specifier) ? `${specifier}.js` : specifier, context);
  },
});
const { safeBoolean, getSafeAppData } = await import('../src/data/migrations.js');
const { normalizeTransfer, getTransferValidationCounts } = await import('../src/logic/transferLogic.js');
const { buildPlannerRows, buildSavingsBucketProjection } = await import('../src/logic/projectionLogic.js');
hooks.deregister();

const december = '2026-12-30';
const january = '2027-01-13';
const stamp = '2026-12-30T12:00:00Z';
const flags = [true, false, 'true', 'false', '', 0, 'no', null, undefined, 1, ' true', 'TRUE', {}, []];
const validatedFlags = [true, false, true, false, false, false, false, false, false, false, false, false, false, false];

function transfer(date, index) {
  const inbound = date === december;
  return {
    id: `${date}-${index}`, date, payPeriodDate: date, bucketId: 'reserve',
    fromAccountId: inbound ? 'cash' : 'bank', toAccountId: inbound ? 'bank' : 'cash',
    transferType: inbound ? 'to_savings_bucket' : 'from_savings_bucket',
    amount: inbound ? index + 10 : index + 1,
    ...(index === 8 ? {} : { validated: flags[index] }), createdAt: stamp, updatedAt: stamp,
  };
}

function balances(transfers) {
  const input = {
    settings: { payPeriodAnchorDate: december, payFrequencyDays: 14, projectionMonths: 3 },
    today: '2027-01-14', scheduledItems: [], manualAdjustments: [], transfers,
    accounts: [
      { id: 'cash', type: 'chequing', startingBalance: 1000 },
      { id: 'bank', type: 'savings', startingBalance: 500 },
    ],
    savingsBuckets: [{ id: 'reserve', startingAmount: 200 }],
  };
  const planner = buildPlannerRows(input);
  const [bucket] = buildSavingsBucketProjection({ ...input, ...planner });
  const pair = (amounts) => [amounts[december], amounts[january]];
  return {
    plannedRows: planner.projectionRows.filter(({ id }) => !['validated-chequing', 'validated-savings'].includes(id)),
    validatedSavings: pair(planner.projectionRows.find(({ id }) => id === 'validated-savings').amountsByPeriod),
    validatedChequing: pair(planner.projectionRows.find(({ id }) => id === 'validated-chequing').amountsByPeriod),
    projectedChequing: pair(planner.projectionRows.find(({ id }) => id === 'projected-chequing').amountsByPeriod),
    projectedSavings: pair(planner.projectionRows.find(({ id }) => id === 'projected-savings').amountsByPeriod),
    projectedBucket: pair(bucket.balanceByPeriod), validatedBucket: pair(bucket.validatedBalanceByPeriod),
    bucketLegs: [bucket.validatedTransferRecordsInByPeriod[december], bucket.validatedTransferRecordsOutByPeriod[january]],
  };
}

test('manual transfer normalization agrees with Planner boolean semantics and leaves inputs intact', () => {
  const input = flags.map((_, index) => transfer(december, index));
  const original = structuredClone(input);
  assert.deepEqual(input.map(({ validated }) => safeBoolean(validated)), validatedFlags);
  assert.deepEqual(input.map((record) => normalizeTransfer(record).validated), validatedFlags);
  for (const invalid of [undefined, NaN, Infinity, 1n, new Boolean(true), ' true ', 'True', '\ntrue', '0']) {
    assert.equal(normalizeTransfer({ ...input[0], validated: invalid }).validated, false);
  }
  assert.deepEqual(input, original);
});

test('raw diagnostics distinguish legacy strings, malformed flags and absent properties', () => {
  const raw = flags.map((_, index) => transfer(december, index));
  raw.push({ ...raw[0], validated: undefined });
  const before = structuredClone(raw);
  assert.deepEqual(getTransferValidationCounts(raw), { legacyTrue: 1, legacyFalse: 1, malformed: 10, missing: 1 });
  assert.deepEqual(getTransferValidationCounts(raw.map(normalizeTransfer)), { legacyTrue: 0, legacyFalse: 0, malformed: 0, missing: 0 });
  assert.deepEqual(raw, before);
});

test('corrected validated Chequing and bucket legs carry across years with projected parity', () => {
  const raw = [december, january].flatMap(date => flags.map((_, index) => transfer(date, index)));
  const previous = raw.map(record => ({ ...record, validated: Boolean(record.validated) }));
  const before = structuredClone(raw);
  const legacy = balances(previous);
  const current = balances(raw);
  assert.deepEqual(current, balances(raw.map(normalizeTransfer)));
  // Deposits: planned 231, old validated 156, corrected 22.
  // Withdrawals: planned 105, old validated 75, corrected 4.
  assert.deepEqual(legacy.validatedChequing, [844, 919]);
  assert.deepEqual(current.validatedChequing, [978, 982]);
  assert.deepEqual(legacy.validatedSavings, [656, 581]);
  assert.deepEqual(current.validatedSavings, [522, 518]);
  assert.deepEqual(legacy.validatedBucket, [356, 281]);
  assert.deepEqual(current.validatedBucket, [222, 218]);
  assert.deepEqual(current.bucketLegs, [22, 4]);
  assert.deepEqual(current.projectedChequing, [769, 874]);
  assert.deepEqual(current.projectedSavings, [731, 626]);
  assert.deepEqual(current.projectedBucket, [431, 326]);
  assert.deepEqual(current.plannedRows, legacy.plannedRows);
  assert.deepEqual(current.projectedBucket, legacy.projectedBucket);
  assert.deepEqual(raw, before);
});

test('both boolean flags retain old results and legacy import preserves transfer identities and amounts', () => {
  const booleans = [december, january].flatMap(date => [transfer(date, 0), transfer(date, 1)]);
  assert.deepEqual(balances(booleans), balances(booleans.map(record => ({ ...record, validated: Boolean(record.validated) }))));
  const raw = flags.map((_, index) => transfer(december, index));
  const restored = getSafeAppData({ appDataVersion: 2, transfers: raw }).transfers;
  assert.deepEqual(restored.map(({ id, amount, fromAccountId, toAccountId, payPeriodDate }) =>
    [id, amount, fromAccountId, toAccountId, payPeriodDate]), raw.map(({ id, amount, fromAccountId, toAccountId, payPeriodDate }) =>
    [id, amount, fromAccountId, toAccountId, payPeriodDate]));
  assert.deepEqual(restored.map(({ validated }) => validated), validatedFlags);
});
