const appAreas = [
  ['Dashboard', 'Use this for the daily cash-flow overview, alerts, and projection chart.'],
  ['Planner', 'Use this for pay-period forecasting, Last Entry marking, and validating planned items.'],
  ['Transactions', 'Review derived income, expenses, transfers, and adjustments.'],
  ['Reports', 'Review filtered summaries, charts, trends, print view, and CSV exports.'],
  ['Manage', 'Open setup pages for scheduled items, accounts, savings buckets, budgets, and categories.'],
  ['Settings', 'Use this for backups, restore, reset, repair, and app preferences.'],
];

const plannerTotals = [
  ['Total Income', 'Income planned or entered for the pay period.'],
  ['Total Expenses', 'True expenses plus transfers to savings, matching cash leaving chequing.'],
  ['Total Transfers to Savings', 'The savings-transfer portion of total expenses.'],
  ['Net Chequing Change', 'Income minus total expenses.'],
  ['Projected Chequing', 'Forecast chequing after planned and actual items.'],
  ['Validated Chequing', 'Chequing based only on confirmed/validated items.'],
  ['Validated Savings', 'The Planner savings balance using validated activity and signed corrections.'],
  ['Projected Savings', 'Forecast savings after transfers and savings adjustments.'],
];

const bucketBalanceLabels = [
  [
    'Starting Bucket Balance',
    'The amount already assigned to the bucket before projected movement.',
  ],
  [
    'Current Projected Bucket Balance',
    "Starting balance plus planner transfers, transfer records, and adjustments through today's current pay period.",
  ],
  [
    'Current Validated Bucket Balance',
    'The current balance using only validated planner transfers, validated transfer records, and all bucket adjustments.',
  ],
  [
    'Final Projected Bucket Balance',
    'The end-of-projection bucket forecast, including future planned transfers.',
  ],
];

const transferTypes = [
  [
    'To Savings Bucket',
    'Moves money from chequing to savings and increases the selected bucket.',
  ],
  [
    'From Savings Bucket',
    'Moves money from savings back to chequing and decreases the selected bucket.',
  ],
  [
    'Account Transfer',
    'Moves money between your own accounts without changing any bucket.',
  ],
];

const faqs = [
  {
    question: 'Can other users see my data?',
    answer:
      'No account or cloud sync is included. Data is stored locally in this browser/device unless you export and share a backup file.',
  },
  {
    question: 'What happens if I clear browser data?',
    answer:
      'Clearing browser or site data can remove FinPath data. Export a backup first if you want to keep it.',
  },
  {
    question: 'How do I start with a blank app?',
    answer:
      'Open Settings, go to Data Management, and use Factory Reset to Empty App. It requires typing DELETE before anything is cleared.',
  },
  {
    question: 'How do I restore the demo?',
    answer:
      'Open Settings, go to Data Management, and use Reset to Demo Data. It requires typing DEMO.',
  },
  {
    question: 'How do I move data to another device?',
    answer:
      'Export a backup JSON file from the old device, move that file to the new device, then import it from Settings.',
  },
  {
    question: 'Does the app connect to my bank?',
    answer:
      'No. There are no bank connections, logins, cloud sync, receipt scanning, or AI categorization in this phase.',
  },
  {
    question: 'Can I use it offline?',
    answer:
      'After the app has loaded once, the PWA app shell can load offline where supported. Your local data stays on the device/browser profile.',
  },
];

function HelpCard({ title, children }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <h3 className="text-lg font-bold text-slate-950">{title}</h3>
      <div className="mt-3 space-y-3 text-sm leading-6 text-slate-600">
        {children}
      </div>
    </section>
  );
}

export default function Help() {
  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm font-semibold uppercase tracking-wide text-slate-500">
          Help
        </p>
        <h2 className="text-2xl font-bold text-slate-950 sm:text-3xl">
          Help Guide
        </h2>
        <p className="mt-2 max-w-3xl text-sm text-slate-600">
          A quick guide to starting with demo data, setting up your own planner,
          protecting local data, and using the main app areas.
        </p>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <HelpCard title="About FinPath">
          <p>
            FinPath helps you track pay periods, bills, savings buckets,
            transfers, and budgets.
          </p>
          <p className="font-semibold text-slate-950">
            Track smarter. Save better.
          </p>
          <p>
            FinPath is local-first, so your data stays in this browser/device.
            Export backups regularly so you have a recovery file.
          </p>
        </HelpCard>

        <HelpCard title="Getting Started">
          <p>
            FinPath opens with fictional demo data so you can explore the
            app before setting up your own records.
          </p>
          <p>
            You can explore the demo, start empty from Settings, or import a
            backup. Changes are saved locally in this browser/device.
          </p>
        </HelpCard>

        <HelpCard title="Local Data and Backups">
          <p>
            App records are stored in browser-managed IndexedDB. Small interface
            preferences, such as dismissed non-danger alerts, may use
            localStorage. Clearing browser/site data, switching browsers,
            switching devices, or uninstalling the PWA can remove local records.
          </p>
          <p>
            Export a backup before major updates or before clearing browser
            data. Also export before changing devices
            or uninstalling the PWA. A future desktop version is planned with
            app-managed local database storage.
          </p>
        </HelpCard>

        <HelpCard title="Backup Reminders">
          <p>
            The app tracks when you last exported a backup and recommends a new
            one if no backup exists or the last backup is older than 30 days.
          </p>
          <p>
            This reminder does not mean data has been uploaded anywhere.
            Backups are downloaded files that you need to store somewhere safe.
          </p>
          <p>
            Dismissed non-danger alerts stay dismissed after refresh in this
            browser profile. Danger alerts remain visible.
          </p>
        </HelpCard>

      <HelpCard title="Backups and Migration">
          <p>
            Export Backup includes every IndexedDB store, including inactive
            and soft-deleted records, original keys and Planner Last Entry
            information. Keep the downloaded file somewhere separate from
            browser storage.
          </p>
          <p>
            Import Backup validates the file and shows a preview. FinPath
            prepares a complete copy of your current data before replacement.
            Download it, check that you saved it, and keep it before confirming
            the import. Older logical backups may omit stored records. A failed
            import leaves your previous data in place.
          </p>
          <p>
            Backup files preserve stable record IDs so relationships can move
            cleanly into a future desktop version with local database storage.
          </p>
        </HelpCard>

        <HelpCard title="Data Health">
          <p>
            Manual transfer validation flags reports older text values, missing flags,
            and values FinPath does not recognize. Only true and the exact text "true"
            count toward validated balances. If a transfer was previously counted by
            mistake, Validated Chequing or a validated bucket balance may change.
            Run Health Check to retry an unavailable result. Looking at the check
            leaves the original saved flags intact.
          </p>
          <p>
            Choose Review orphaned Planner history to inspect saved entries
            whose schedules are missing. Filter by year, validation, or overlap
            status. The summary shows validated entries before and after the
            current Planner start and entries outside the evaluated pay periods.
            When a saved source cannot be verified, compare current same-period
            occurrences and check the basis of each amount. Verify possible
            matches separately. If another tab changed the data, refresh when
            prompted. Expand technical details for original fields and account IDs.
          </p>
          <p>
            In Savings Buckets, choose an active Linked savings account when
            adding a bucket. For an existing bucket, review its current link
            and confirm any replacement before saving. Historical transfer
            destinations still need their original evidence.
          </p>
          <p>
            Open Account reference details to see which buckets, transfers or
            adjustments need review. Follow the review button to open the
            relevant page. Data Health also counts saved Planner entries with
            no schedule, including how many were validated. Displayed balances
            can still include transfers with unresolved links.
          </p>
          <p>
            Data Health checks your local FinPath records for missing links,
            duplicate IDs, invalid dates, invalid amounts, and transfer risks.
          </p>
          <p>
            Errors should be fixed before relying on reports, backups, or a
            future desktop import. Warnings may affect totals or filtered views.
          </p>
          <p>
            Export a backup before making major changes. The health check does
            not delete records or rewrite IDs.
          </p>
        </HelpCard>

        <HelpCard title="App Updates">
          <p>
            After a user-facing update, FinPath may show a one-time
            What&apos;s New popup with the main changes in plain language.
          </p>
          <p>
            The popup is local to this browser/device and appears once per app
            version. Export a backup after major updates so your local data has
            a recent recovery file.
          </p>
          <p>
            If the installed PWA or browser tab looks stale after an update,
            refresh the app and review the What&apos;s New notes.
          </p>
        </HelpCard>

        <HelpCard title="Stable Web/PWA Release">
          <p>
            FinPath is ready for stable web/PWA daily use while remaining
            local-first. Your data is saved on this browser/device.
          </p>
          <p>
            Export backups regularly, especially before clearing browser data,
            switching devices, importing a backup, or installing a major update.
          </p>
          <p>
            If totals look wrong, run Data Health from Settings. Future desktop
            migration will use exported backups.
          </p>
        </HelpCard>

        <HelpCard title="Splash Screen">
          <p>
            FinPath shows a brief branded splash screen while the app starts.
            It uses the same local data and does not upload anything.
          </p>
          <p>
            The splash screen fades out automatically when the app is ready.
          </p>
        </HelpCard>

        <HelpCard title="Demo Data">
          <p>
            Demo records are fictional and show accounts, income, bills, savings
            buckets, budgets, transactions, reports, multi-line notes, and
            alerts.
          </p>
          <p>
            To restore the public demo, open Settings, go to Data Management,
            and choose Reset to Demo Data.
          </p>
        </HelpCard>

        <HelpCard title="Starting Fresh">
          <p>
            To clear the demo and begin with a blank planner, open Settings and
            use Factory Reset to Empty App.
          </p>
          <p>
            Empty mode keeps required defaults like planner settings and base
            categories, but clears demo/user accounts, scheduled items, budgets,
            savings buckets, adjustments, and planner entries.
          </p>
          <p>
            Demo and empty resets finish only after all saved data is updated.
            If a reset fails, your previous records stay in place. Export a
            backup before a reset if you want to keep your current records.
          </p>
        </HelpCard>

        <HelpCard title="Importing a Backup">
          <p>
            Importing a backup replaces current local data. Download the safety
            backup that FinPath prepares in the preview. FinPath asks you to confirm
            that you saved it because the app cannot verify that the file was saved.
          </p>
          <p>
            After a backup is imported, the app reloads/restores the imported
            settings and records.
          </p>
        </HelpCard>

        <HelpCard title="PWA Install">
          <p>
            Supported desktop browsers may show an install icon in the address
            bar. On mobile, use the browser menu and choose Add to Home Screen
            or Install App.
          </p>
          <p>
            Exact wording depends on browser and device. Installed PWA data is
            still browser-managed, so backups remain important.
          </p>
        </HelpCard>

        <HelpCard title="Mobile and Tablet Use">
          <p>
            FinPath is designed to work on desktop, tablet, phone-sized screens,
            and installed PWA windows.
          </p>
          <p>
            On smaller screens, some lists appear as stacked cards and wide
            planner/report areas may scroll within their own section for easier
            reading.
          </p>
          <p>
            Your data still stays saved locally on this browser/device.
          </p>
        </HelpCard>
      </div>

      <HelpCard title="Using the App">
        <p>
          Navigation was simplified so daily pages stay at the top level and
          setup pages live under Manage.
        </p>
        <div className="grid gap-3 md:grid-cols-2">
          {appAreas.map(([title, description]) => (
            <div key={title} className="rounded-xl border border-slate-200 p-3">
              <p className="font-semibold text-slate-950">{title}</p>
              <p className="mt-1 text-sm text-slate-600">{description}</p>
            </div>
          ))}
        </div>
      </HelpCard>

      <HelpCard title="Missing Account Alerts">
        <p>
          Scheduled income, expenses, and debts need an account so generated
          transactions and projections stay accurate. Missing-account alerts
          open the source scheduled item so you can assign the account.
        </p>
        <p>
          Income uses a deposit account. Expenses and debts use a paid-from
          account. Existing scheduled transfers continue to use their savings
          bucket and transfer setup.
        </p>
      </HelpCard>

      <HelpCard title="Confirmed Planner History">
        <p>
          Mark a cell as validated to keep the amount and source you confirmed
          for that pay period. Changing its scheduled item updates forecasts.
          Inactive or ended schedules keep their saved cells. Deactivate a
          schedule or set an end date when it
          has confirmed history you want to keep.
        </p>
        <p>
          Open an older cell to see whether its original source is uncertain.
          The grid flags missing amounts and conflicting sources, and FinPath
          excludes them from totals. Complete backups include the saved
          historical details.
        </p>
      </HelpCard>

      <HelpCard title="Planner Years and Forecast">
        <p>
          Choose a Planner year or use Previous Year and Next Year above the
          grid. Scroll within the grid to see its periods. The current pay
          period has a teal header, a circular marker, and a column outline.
          Today returns to that period, even when it started in the previous year.
          If that year contains saved entries dated before your Planner start,
          open them in Saved entries before the Planner start to see their
          amounts, notes, and source details. These records are read-only and
          excluded from Planner totals.
        </p>
        <p>
          Your forecast setting still controls how many months the Dashboard
          projects from the current pay period. Balances carry forward from
          your original anchor. Switching years keeps saved entries and the
          Last Entry marker. A saved draft can remain visible with a notice
          that it is excluded from totals.
        </p>
        <p>
          Save Settings and Reset to Defaults refuse an anchor or frequency
          change that would exclude validated entries from Planner totals.
          The warning gives the affected count. Keep the current anchor and
          frequency or choose values that include those saved dates.
        </p>
      </HelpCard>

      <HelpCard title="Planner Last Entry">
        <p>
          Open a Planner amount cell, select Mark as last entry in the Edit
          Planner Cell panel, and save the cell. The selected cell becomes
          highlighted in the Planner.
        </p>
        <p>
          Selecting another cell as Last Entry replaces the previous marker.
          Unchecking Mark as last entry on the marked cell and saving removes
          the marker. Closing without saving does not change the marker.
        </p>
        <p>
          Last Entry is separate from validation and does not change amounts,
          balances, budgets, reports, recurrence, or transactions.
        </p>
      </HelpCard>

      <HelpCard title="Planner Total Rows">
        <p>
          Validated Savings carries forward the opening balances of all savings
          accounts, including archived accounts. It adds confirmed scheduled
          savings activity, eligible legs of validated manual transfers, and
          positive or negative savings account and bucket adjustments. Only true
          and the exact legacy text "true" count as validated manual transfers.
          Scheduled savings transfers follow the Planner's existing aggregate
          rule. This is a Planner balance. Review bank statements and individual
          bucket balances separately.
        </p>
        <div className="grid gap-3 md:grid-cols-2">
          {plannerTotals.map(([title, description]) => (
            <div key={title} className="rounded-xl border border-slate-200 p-3">
              <p className="font-semibold text-slate-950">{title}</p>
              <p className="mt-1 text-sm text-slate-600">{description}</p>
            </div>
          ))}
        </div>
      </HelpCard>

      <HelpCard title="Savings Bucket Balances">
        <p>
          Savings Buckets separates what is current from what is still a future
          forecast.
        </p>
        <div className="grid gap-3 md:grid-cols-2">
          {bucketBalanceLabels.map(([title, description]) => (
            <div key={title} className="rounded-xl border border-slate-200 p-3">
              <p className="font-semibold text-slate-950">{title}</p>
              <p className="mt-1 text-sm text-slate-600">{description}</p>
            </div>
          ))}
        </div>
        <p>
          Validated planner transfers appear as read-only Bucket Activity
          because they are derived from planner cells. They are not silently
          converted into transfer records or added to backups as transfers.
        </p>
        <p>
          Manual transfer records are saved account movements that can be
          edited or deleted. If the same savings movement exists as both a
          validated planner transfer and a manual transfer record, both are
          counted and the page shows a warning.
        </p>
      </HelpCard>

      <HelpCard title="Reports">
        <p>
          Reports summarize saved FinPath data from the planner, transactions,
          transfers, savings buckets, budget targets, categories, and
          adjustments.
        </p>
        <p>
          Transfers are shown separately from income and expenses so internal
          account movement does not inflate spending.
        </p>
        <p>
          Planned To Savings means scheduled planner transfers. Validated
          Planner Transfers means planned transfers marked as confirmed.
          Transfer Records In/Out are manual transfer records, and Bucket
          Adjustments are corrections, interest, fees, or other manual bucket
          changes. Net Savings Movement uses validated planner transfers plus
          manual transfer records and adjustments.
        </p>
        <p>
          Budget reports compare category spending against monthly budget
          targets.
        </p>
        <p>
          Reports &gt; Bucket Balances uses the same current bucket projection
          data as Savings Buckets. Starting bucket balances are the baseline;
          current projected balances include bucket movement through the
          current or selected report period, while current validated balances
          include validated planner activity and validated transfer records.
        </p>
      </HelpCard>

      <HelpCard title="Transfers">
        <p>
          Use Add Transfer when money moves between your own accounts. A
          transfer updates account projections and, when a savings bucket is
          selected, updates the bucket projection too.
        </p>
        <p>
          Moving money between two accounts of the same type changes each
          account but leaves the combined chequing or savings total unchanged.
          Validated Chequing includes only manual transfers marked validated.
        </p>
        <p>
          Use manual adjustments for corrections, fees, interest, refunds, or
          unexpected changes that are not money moving between your own
          accounts.
        </p>
        <div className="grid gap-3 md:grid-cols-3">
          {transferTypes.map(([title, description]) => (
            <div key={title} className="rounded-xl border border-slate-200 p-3">
              <p className="font-semibold text-slate-950">{title}</p>
              <p className="mt-1 text-sm text-slate-600">{description}</p>
            </div>
          ))}
        </div>
        <p>
          Example: move $175 from chequing to savings for Property Taxes, or
          move $1,150 from Deferred Taxes savings back to chequing.
        </p>
      </HelpCard>

      <HelpCard title="Common Questions">
        <div className="grid gap-3">
          {faqs.map((item) => (
            <div key={item.question} className="rounded-xl bg-slate-50 p-3">
              <p className="font-semibold text-slate-950">{item.question}</p>
              <p className="mt-1 text-sm text-slate-600">{item.answer}</p>
            </div>
          ))}
        </div>
      </HelpCard>
    </div>
  );
}
