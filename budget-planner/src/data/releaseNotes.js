export const APP_VERSION = '2.5.2';

export const RELEASE_NOTES = {
  version: APP_VERSION,
  title: "What's New",
  date: '2026-11-30',
  highlights: [
    'The Planner shows Validated Savings based on savings account opening balances, validated activity, and signed account and bucket adjustments. Bank-statement reconciliation remains a separate step.',
    'Manual transfers count as validated only with true or the exact legacy text "true". Validated Chequing and validated bucket balances may change if a saved flag was misread. Data Health shows legacy, malformed, and missing flags while preserving the saved records.',
    'Review saved Planner entries whose schedules are missing, see how many fall before the current Planner start, and compare current same-period occurrences when the saved source cannot be verified. Data Health shows missing account references with their original IDs in technical details.',
    'Choose an active linked Savings account when adding a bucket. To correct an existing link, choose the intended account, confirm the replacement, and save. The link-only update does not change financial calculations or rewrite saved historical transfers.',
    'Choose a calendar year in Planner or use Today to return to the current pay period. The Dashboard keeps your configured forecast range.',
    'The current pay period has a teal header, a circular marker, and a column outline, including when it started in the previous year.',
    'Inspect saved entries dated before the Planner start in a separate read-only section. These entries stay outside calculated pay periods and totals.',
    'Settings refuses anchor or pay frequency changes that would exclude validated Planner entries, including when resetting to defaults.',
    'Previously validated balances may look different after upgrading. Earlier calculations could use the latest recurring amount. Rent confirmed at $1,200 stays $1,200 after the schedule changes to $1,700.',
    'Review any affected historical balances. This correction changes displayed calculations and keeps the saved records intact.',
    'Transfers between two chequing accounts or two savings accounts now leave the combined account balance unchanged. Historical Projected Chequing, Validated Chequing, or Projected Savings may increase where the destination credit was previously omitted. Saved transfers and their validation are preserved.',
    'The Planner grid highlights missing amounts and conflicting sources. Open an older cell to see when its source details could not be verified.',
    'Export Backup includes all 11 database stores. Before restoring, download the complete safety backup and confirm that you saved it.',
    'Data Health identifies missing or conflicting account and savings bucket links, and counts orphaned Planner entries including validated ones. These new warnings may reveal existing issues; checking them does not change financial balances or stored records.',
  ],
};
