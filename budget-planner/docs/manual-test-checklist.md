# Manual Test Checklist

Use this checklist after visual, documentation, PWA, or release-note changes.

## App Load

- [ ] App loads locally with `npm.cmd run dev`.
- [ ] Production preview loads after `npm.cmd run build` and `npm.cmd run preview`.
- [ ] `/BudgetApp/` path works in production preview.
- [ ] Splash screen appears after app refresh.
- [ ] Splash screen fades out when the app is ready.
- [ ] Dashboard loads after the splash screen.

## Updates And Navigation

- [ ] What's New popup appears when `APP_VERSION` changes.
- [ ] What's New popup does not reappear after dismissal for the same version.
- [ ] Main navigation opens Dashboard, Planner, Transactions, Reports, Manage, Settings, and Help.
- [ ] Manage opens Scheduled Items, Accounts, Savings Buckets, Budgets, and Categories.
- [ ] No chatbot launcher, widget, panel, or chatbot navigation item appears.
- [ ] Saved local data remains after refresh.
- [ ] Two missing-account planned rows named `Property Taxes` and `Property taxes` produce one Dashboard alert.
- [ ] Missing-account alert copy includes the transaction description, date, and amount when available.
- [ ] Assign account opens the affected source scheduled item when it is available.
- [ ] Scheduled income shows a Deposited to account field.
- [ ] Scheduled expenses and debts show a Paid from account field.
- [ ] Main Chequing is selected by default when an item has no saved account.
- [ ] Saving a scheduled item account updates its generated transaction and removes its missing-account alert.
- [ ] Scheduled transfers retain their existing savings bucket and transfer behavior.
- [ ] Older saved scheduled items without `accountId` load and can be assigned an account.
- [ ] JSON backup export/import preserves scheduled item `accountId` without changing record IDs.
- [ ] Dismissing a missing-account alert still works.
- [ ] Dismissed non-danger alerts stay dismissed after refresh.
- [ ] Danger alerts remain visible and cannot be dismissed.
- [ ] Unrelated Dashboard alerts still navigate and dismiss normally.
- [ ] PWA update banner and status message stack without overlap.

## Core Workflows

- [ ] Existing IndexedDB data loads without migration errors or data reset.
- [ ] Splash screen does not block app access.
- [ ] What's New popup appears for the current app version when unseen.
- [ ] Payday workflow works: add income, regular bills, misc expenses, misc payments, and savings transfers, then compare Dashboard, Planner, and Reports totals.
- [ ] Planner grid cells do not show Last Entry checkboxes or labels.
- [ ] Edit Planner Cell shows Mark as last entry directly below Mark as validated.
- [ ] Saving one Planner cell with Mark as last entry checked highlights that amount cell.
- [ ] Saving a different Planner cell with Mark as last entry checked clears the previous highlight.
- [ ] Unchecking Mark as last entry on the marked cell and saving leaves all Planner cells unmarked.
- [ ] Closing Edit Planner Cell without saving does not change the existing Last Entry marker.
- [ ] Planner Last Entry remains selected after refresh, navigation away from Planner, and reopening the PWA if practical.
- [ ] Planner Last Entry does not change validation, amount values, account balances, budgets, reports, recurrence, transactions, or planner sorting.
- [ ] With synthetic data, start Chequing at $1,265 and validate a $1,200
  planned rent cell with Use actual amount unchecked. Edit the schedule to
  $1,700. The confirmed period remains $1,200, Validated Chequing remains $65,
  and future forecasts use $1,700.
- [ ] End or deactivate the rent schedule. Confirm the saved cells remain
  accessible and totals retain validated amounts. Try deleting the schedule
  and check that the app offers an end date or deactivation instead.
- [ ] Open a confirmed cell with saved line items or notes after editing its
  schedule. Check the original source, forecast labels and amounts.
- [ ] Open a legacy cell with a known amount and uncertain source. Confirm the
  editor explains the uncertainty. Check that the grid flags missing amounts
  and conflicting sources, and that validated totals exclude them.
- [ ] Choose a marked future period beyond the 3-month range. Switch years,
  shorten the normal forecast to 3 months, and select the marked year again.
  The original cell shows its saved marker.
- [ ] Use Previous Year, the Planner year selector, Next Year, and Today
  with the keyboard. Confirm Today scrolls to the period containing the
  current date. On January 1 this may be a December start.
- [ ] Run `python3 test/browser/active_pay_period.py` after building.
  Confirm the teal header, circular marker, column tint and outline follow
  today's local pay period across all four cadences. On January 1, 2027,
  the 2026 view highlights December 30 and the 2027 view stays unmarked
  until January 13. Check outline alignment through section dividers at
  375px, 414px, and desktop, and verify the marked cells still edit by keyboard.
- [ ] With a 3-month forecast, select full 2027, then a farther year and a
  year before the anchor. Check carry-forward, the empty state, and the
  separate 3-month Dashboard forecast.
- [ ] In a disposable database, validate entries on June 3 and June 17 with
  a June 3, 2026 anchor and 14-day frequency. Save an anchor of June 4 and
  confirm the warning counts two newly excluded entries. Try 28-day
  frequency and confirm it counts one. Reopen Planner and verify both
  entries and their totals. With a validated weekly-only entry, verify Reset
  to Defaults refuses the change. Changing only the forecast should save.
  Run `python3 test/browser/planner_cadence.py` against the production build.
- [ ] In a disposable database with saved entries dated before the Planner
  start, select the saved year and open the historical details. Verify the
  amount, original key, validation, Last Entry, notes, line items, and any
  source warning. Confirm the records are read-only, the year has no
  fabricated pay periods, and the Dashboard and Planner totals stay the same.
- [ ] At 375px and 414px, check that year controls wrap and the table scrolls
  inside its region. Open a marked historical cell and confirm its year,
  validated amount, notes, and line items. A saved draft excluded from totals
  must show that status.
- [ ] Run `python3 test/browser/historical_integrity.py` against the production
  build. Verify schedule-edit rollback and exact history backup recovery.
- [ ] Run `python3 test/browser/continuous_planner.py` against the production
  build. Confirm that a synthetic 3-month Dashboard forecast stays at 3 months
  when Planner adds the whole of 2027 at local midnight on December 1.
- [ ] Check January 1 coverage, December-to-January carry-forward, and exact
  storage equality after a local date change and Chromium reopening.
- [ ] Run `python3 test/browser/year_navigation.py` against the production
  build. Verify navigation, cross-year balances, backup recovery, and no
  writes from viewing or scrolling. In the ten-year fixture use the selector
  to return to the first year, then scroll to both ends of that year.
- [ ] Multiple misc expense rows in the same pay period can be added, edited, deleted, and reflected immediately in totals.
- [ ] Multiple misc payment rows in the same pay period can be added, edited, deleted, and reflected immediately in totals.
- [ ] Add transaction-related activity works by adding a supported source record, such as a manual adjustment or transfer, and confirming it appears in Transactions.
- [ ] Budgets still calculate used, remaining, near-budget, and over-budget states.
- [ ] Reports still open and charts render.
- [ ] Data Health loads.
- [ ] Data Health reports the currently loaded IndexedDB data and does not show stale full-app localStorage data.
- [ ] Data Health shows collection counts.
- [ ] On a synthetic profile, check manual-transfer validation flags for
  legacy true and false strings, malformed and missing values. Retry after
  a read failure and verify that no inspection writes occur. Compare both
  directions of validated transfer activity and restore the exact raw flags
  from a complete backup.
- [ ] In Data Health, check Account not found and expand technical details
  for the missing fields and IDs. Open Review orphaned Planner history.
  Check the totals, the current anchor and the count outside evaluated periods.
  Filter by year, validation and overlap. Inspect a pre-anchor entry, a
  cross-year candidate, and an invalid entry identity. On a synthetic profile,
  compare same-period occurrences with an unverified source, then change a
  schedule in another tab and confirm the comparison requires a refresh.
  Verify that reviewing records preserves totals and makes no database writes.
- [ ] Open a bucket with a broken account link. Close the editor and confirm
  Data Health still reports it. Reopen, select an active Savings account,
  confirm the replacement, and save. Verify the relevant warning clears
  while historical transfers and balances remain unchanged.
- [ ] Open the same bucket in two tabs. Save a change in one and verify a
  stale save in the other leaves the editor open with a conflict message.
- [ ] With synthetic data, open Account reference details on desktop and mobile.
  Check affected names, dates, review buttons, and total and validated orphan
  counts. Include a healthy bucket-only scheduled transfer, a broken bucket link,
  and a manual adjustment with a blank account. Compare balances and the 11
  stored inventories before and after reviewing the warnings.
- [ ] Run Health Check button works without changing data.
- [ ] Existing healthy data shows no serious errors.
- [ ] Transfer counts appear.
- [ ] Savings bucket adjustment counts appear.
- [ ] Reports still open after running Data Health.
- [ ] App still loads after refresh.
- [ ] Add income and confirm Reports income changes.
- [ ] Add expense and confirm Reports expense and category totals change.
- [ ] Manual account adjustment income/expense activity appears in report summary totals.
- [ ] Add transfer and confirm Reports transfer totals change without inflating income or expenses.
- [ ] In a synthetic database, transfer between two chequing accounts and
  between two savings accounts. Confirm each combined total stays the same
  across December and January. Confirm cross-type transfers still affect the
  projected totals and only validated ones affect Validated Chequing. Run
  `python3 test/browser/manual_transfer_balances.py` after building.
- [ ] Add savings transfer or bucket-linked transfer and confirm savings movement updates.
- [ ] Savings Buckets shows Current Projected Buckets, Current Validated Buckets, Final Projected Buckets, Current Savings Account Balance, and Current Savings vs Buckets Difference.
- [ ] Scheduled transfer to a savings bucket appears in the future bucket projection.
- [ ] Unvalidated current-period planner transfer increases Current Projected bucket balance but not Current Validated bucket balance.
- [ ] Validating that planner transfer updates Current Validated bucket balance.
- [ ] Reports Bucket Balances chart uses current projected bucket balances.
- [ ] Reports Bucket Balances table balance does not equal the starting amount when current movement exists.
- [ ] Pay Period view planned transfer appears under Reports Planned To Savings.
- [ ] Validated planner transfer appears under Reports Validated Planner Transfers.
- [ ] Manual transfer into savings appears under Reports Transfer Records In.
- [ ] Manual transfer from savings appears under Reports Transfer Records Out.
- [ ] Bucket adjustment appears in Reports Bucket Adjustments or Net Savings Movement.
- [ ] Reports Net Savings Movement reflects validated planner transfers plus manual transfer records and bucket adjustments.
- [ ] Reports Savings Movement no longer shows an empty state when planned, validated, manual, or adjustment activity exists.
- [ ] Month view includes all matching transfer activity in the month.
- [ ] Pay Period view includes only the selected pay period's transfer activity.
- [ ] Savings Buckets and Reports show consistent current projected bucket balances.
- [ ] Validated planner transfer appears as read-only Bucket Activity.
- [ ] Manual transfer record appears in Bucket Activity with Edit/Delete actions.
- [ ] Matching validated planner transfer and manual `to_savings_bucket` transfer shows a duplicate warning and does not crash or lose data.
- [ ] Future planned transfer after today's current pay period affects Final Projected only.
- [ ] Transfer from savings bucket subtracts from current projected and current validated when inside the current cutoff and validated for the validated balance.
- [ ] Savings vs bucket difference labels clearly distinguish current difference from Final Projection Difference.
- [ ] Known sample values show Income 2000, Expenses 100, Transfers 300, and Savings Movement 300 when entered in the same report period.
- [ ] Add budget target and confirm Reports budget status matches Budgets.
- [ ] Switch report period or month and confirm totals update.
- [ ] Check Reports empty state after Factory Reset to Empty App if practical.
- [ ] Backup export still downloads JSON.
- [ ] Complete backup JSON includes `appName`, `formatVersion`, `databaseVersion`,
  `exportedAt`, `stores`, and `integrity`.
- [ ] The `appMetadata` store preserves the Last Entry marker when one is selected.
- [ ] Backup import preview still opens for a valid backup.
- [ ] Backup import shows warnings for older backups where applicable.
- [ ] Backup import prepares a full safety copy. Check that downloading it
  alone leaves Import disabled. Save the file, acknowledge it, and confirm.
- [ ] Cancel after downloading a safety copy and check that no stored records
  or backup reminder metadata changed. If the data changes after the download,
  check that import requests a fresh safety copy.
- [ ] Export includes all 11 stores, including empty stores and soft-deleted
  records, and a restore in a second disposable profile matches the raw source.
- [ ] The import preview clearly identifies a complete database backup or a
  legacy logical backup. Invalid full backups do not offer confirmation.
- [ ] In a disposable profile, a failed import shows an error, leaves all 11
  stores unchanged, and keeps the same data after reopening the browser.
  Run `python3 test/browser/atomic_import.py` and
  `python3 test/browser/pre_restore.py` after building the app.
- [ ] Settings still shows app version, data version, last backup, and backup status.

## Responsive Layout

- [ ] App is usable at 375px wide mobile layout.
- [ ] App is usable at 414px wide mobile layout.
- [ ] App is usable at tablet width.
- [ ] App is usable at desktop width.
- [ ] Installed PWA window layout is usable if practical to test.
- [ ] Dashboard cards stack cleanly on mobile.
- [ ] Transactions display readable stacked cards on mobile.
- [ ] Budgets display readable stacked cards on mobile.
- [ ] Add/edit transaction-related source records work on mobile.
- [ ] Pay Period Planner fits mobile with only intentional internal scrolling.
- [ ] On a synthetic profile, find Validated Savings between Validated Chequing
  and Projected Savings. Confirm the cells are read-only, follow the active
  period highlight, and carry forward from December to January. Compare
  approved adjustments and validated transfers, then confirm Planner CSV,
  Reports, and the saved database are unchanged by viewing the row.
- [ ] Reports open on mobile without chart overflow.
- [ ] Settings/Data Management fits mobile.
- [ ] Import preview and overwrite confirmation fit mobile.
- [ ] Data Health issue lists wrap correctly on mobile.
- [ ] Run Health Check works on mobile.
- [ ] Export Backup works on mobile.
- [ ] Release Notes modal fits mobile.
- [ ] No unexpected full-page horizontal scrolling appears.

## PWA And Deployment

- [ ] PWA build outputs `manifest.webmanifest`.
- [ ] PWA build outputs `sw.js`.
- [ ] PWA icons are present in `dist/icons`.
- [ ] FinPath manifest name and theme color are present.
- [ ] GitHub Pages workflow still uploads `budget-planner/dist`.
- [ ] GitHub Pages base path remains `/BudgetApp/`.

## Final Web/PWA Release Test

- [ ] Existing data loads.
- [ ] Export a fresh backup before release testing.
- [ ] Run Health Check and review warnings/errors.
- [ ] Dashboard totals look correct.
- [ ] Planner totals look correct.
- [ ] Reports totals look correct.
- [ ] Transfers appear separately from income and spending.
- [ ] Savings Movement looks correct.
- [ ] Budgets match Reports for the same month.
- [ ] Data Management opens.
- [ ] Import preview opens and waits for confirmation.
- [ ] Desktop browser loads `http://127.0.0.1:4173/BudgetApp/` from production preview.
- [ ] Refreshing `/BudgetApp/` reloads the app shell.
- [ ] Mobile width preview loads Dashboard, Planner, Reports, Settings, and Help.
- [ ] Installed PWA/window test is completed if practical.
- [ ] Splash screen appears briefly and fades out.
- [ ] What's New popup appears for `2.0.0-web-final` when unseen.
- [ ] PWA update prompt still offers Refresh App when a service worker update is available.
- [ ] Export Backup downloads JSON before deploy testing.
- [ ] Import Backup shows preview and does not overwrite until confirmed.
- [ ] Data Health recheck works without changing records.
- [ ] Dashboard, Planner, and Reports open after refresh.
- [ ] No unexpected full-page horizontal scrolling appears.
- [ ] Built script, stylesheet, manifest, and icon paths use `/BudgetApp/`.
- [ ] GitHub Pages live site works after deployment.

## Final Commands

```powershell
cd budget-planner
npm.cmd run lint
npm.cmd run build
cd ..
git diff --check
```

## Atomic Reset Checks

- [ ] With synthetic data, confirm `DEMO` and `DELETE` separately. Verify all
  11 stores, saved backup and onboarding timestamps, and application state after
  reopening.
- [ ] Run `python3 test/browser/atomic_reset.py` against the production build
  using local Playwright and Chromium. Verify that an injected error after an
  earlier store write aborts either reset, preserves each raw store, and shows
  an error without a success message.
