export function isEligibleSavingsAccount(account) {
  return account?.type === 'savings' && account.active !== false &&
    account.active !== 'false' && !account.deletedAt;
}

export function getSavingsBucketLinkStatus(accountId, account) {
  if (accountId == null || (typeof accountId === 'string' && !accountId.trim())) {
    return 'No savings account is linked.';
  }
  if (!account || account.deletedAt) return 'The linked account could not be found.';
  if (account.type !== 'savings') return 'The linked account is not a Savings account.';
  if (!isEligibleSavingsAccount(account)) return 'The linked savings account is inactive or archived.';
  return '';
}
