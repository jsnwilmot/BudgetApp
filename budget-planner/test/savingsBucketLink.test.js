import assert from 'node:assert/strict';
import test from 'node:test';
import { getSavingsBucketLinkStatus, isEligibleSavingsAccount } from '../src/logic/savingsBucketLink.js';

test('bucket link choices include active savings accounts with their original IDs', () => {
  const accounts = [
    { id: 'custom-savings', type: 'savings', active: true },
    { id: 'uuid-like-bucket-account', type: 'savings' },
    { id: 'current', type: 'chequing', active: true },
    { id: 'archived', type: 'savings', active: false },
    { id: 'old-inactive', type: 'savings', active: 'false' },
    { id: 'removed', type: 'savings', active: true, deletedAt: '2026-06-03' },
  ];
  assert.deepEqual(accounts.filter(isEligibleSavingsAccount).map(({ id }) => id),
    ['custom-savings', 'uuid-like-bucket-account']);
  assert.equal(isEligibleSavingsAccount(undefined), false);
});

test('bucket link status distinguishes blank, missing, wrong type and inactive references', () => {
  assert.equal(getSavingsBucketLinkStatus(' ', undefined), 'No savings account is linked.');
  assert.equal(getSavingsBucketLinkStatus('missing', undefined), 'The linked account could not be found.');
  assert.equal(getSavingsBucketLinkStatus('cash', { type: 'chequing' }), 'The linked account is not a Savings account.');
  assert.equal(getSavingsBucketLinkStatus('archived', { type: 'savings', active: false }),
    'The linked savings account is inactive or archived.');
  assert.equal(getSavingsBucketLinkStatus('savings', { type: 'savings', active: true }), '');
});
