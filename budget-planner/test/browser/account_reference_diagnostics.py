"""Verify Data Health reference details and financial parity in isolated Chromium."""

import argparse
from functools import partial
from http.server import ThreadingHTTPServer
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread

from playwright.sync_api import expect, sync_playwright

from atomic_import import KEY_PATHS, StaticHandler, legacy_backup, use_import
from continuous_planner import ZONE, track_writes
from full_backup import census, open_settings, restore
from historical_integrity import select_year
from year_navigation import DECEMBER, JANUARY, fixed_day, ledger_records, verify_balance, verify_reports


def fixture():
    records = ledger_records()
    records["accounts"].append({
        "id": "archived-savings", "name": "Synthetic archived account", "type": "savings",
        "startingBalance": 0, "active": False,
    })
    records["savingsBuckets"].extend([
        {"id": "missing-link", "name": "Synthetic missing link", "linkedAccountId": "acct-savings", "startingAmount": 0},
        {"id": "archived-link", "name": "Synthetic archived link", "linkedAccountId": "archived-savings", "startingAmount": 0},
    ])
    for key, name, bucket in (
        ("healthy", "Synthetic healthy bucket-only schedule", "Old-bucket"),
        ("deleted-bucket", "Synthetic unavailable bucket", "Old-deleted"),
        ("broken-bucket", "Synthetic broken bucket link", "missing-link"),
    ):
        records["scheduledItems"].append({
            "id": key, "name": name, "type": "transfer", "frequency": "once", "startDate": DECEMBER,
            "amount": 0, "accountId": "Old-cash", "savingsBucketId": bucket,
        })
    next(item for item in records["scheduledItems"] if item["id"] == "dec-saving")["toAccountId"] = "unknown-bank"
    validated = next(entry for entry in records["plannerEntries"] if entry["scheduledItemId"] == "dec-saving")
    validated["scheduledItemSnapshot"]["toAccountId"] = "unknown-original-bank"
    records["manualAdjustments"].extend([
        {"id": key, "notes": name, "accountId": account, "amount": -99,
         "date": "2027-01-15", "payPeriodDate": JANUARY, "adjustmentType": "correction"}
        for key, name, account in (
            ("missing-adjustment", "Synthetic adjustment without account", None),
            ("unknown-adjustment", "Synthetic adjustment with unknown account", "unknown-account"),
        )
    ])
    records["plannerEntries"].extend([
        {"entryKey": f"removed__{period}", "scheduledItemId": "removed", "payPeriodDate": period,
         "plannedAmount": 999, "useActual": False, "validated": valid}
        for period, valid in ((DECEMBER, True), (JANUARY, False))
    ])
    return records


def navigate(page, name):
    mobile = page.get_by_role("button", name="Open navigation menu")
    if mobile.is_visible():
        mobile.click()
    page.get_by_role("button", name=name, exact=True).click()


def reference_details(page):
    summary = page.locator("summary").filter(has_text="Account reference details")
    expect(summary).to_be_visible()
    details = summary.locator("..")
    if details.get_attribute("open") is None:
        summary.focus()
        summary.press("Enter")
    expect(details).to_have_attribute("open", "")
    return details


def warning(details, label):
    return details.locator(":scope > ul > li").filter(has_text=label)


def check_details(page):
    for label, value in (("Orphaned Planner entries", "2"), ("Validated orphaned Planner entries", "1")):
        count = page.get_by_text(label, exact=True).locator("..").locator("dd")
        expect(count).to_have_text(value)
    expect(page.get_by_text("Planner entries reference missing scheduled items", exact=True)).to_be_visible()
    details = reference_details(page)
    for label, reason in (
        ("Savings bucket · Synthetic missing link", "Linked account could not be found."),
        ("Savings bucket · Synthetic archived link", "Linked account is inactive or archived and needs review."),
        ("Scheduled transfer · Synthetic unavailable bucket", "The referenced savings bucket was deleted."),
        ("Scheduled transfer · Synthetic broken bucket link", "Bucket linked account could not be found."),
        ("Scheduled transfer · dec-saving", "Explicit destination account could not be found."),
        ("Saved Planner transfer · dec-saving", "Saved destination account could not be found."),
        ("Manual adjustment · Synthetic adjustment without account", "Account reference is missing or blank."),
        ("Manual adjustment · Synthetic adjustment with unknown account", "Referenced account could not be found."),
    ):
        expect(warning(details, label).get_by_text(reason, exact=True)).to_be_visible()
    expect(details.locator(":scope > ul > li")).to_have_count(8)
    expect(details.get_by_text("Synthetic healthy bucket-only schedule", exact=False)).to_have_count(0)
    saved = warning(details, "Saved Planner transfer · dec-saving")
    expect(saved.locator("time")).to_have_attribute("datetime", DECEMBER)
    adjustment = warning(details, "Manual adjustment · Synthetic adjustment without account")
    assert adjustment.locator("time").evaluate_all("(dates) => dates.map(date => date.dateTime)") == ["2027-01-15", JANUARY]
    return details


def assert_untouched(page, before):
    assert census(page) == before
    assert page.evaluate("window.storageWrites") == []


def desktop(env):
    context, page = open_settings(*env, fixture(), timezone_id=ZONE, configure_clock=fixed_day(2027, 1, 1))
    try:
        before = census(page)
        assert before["version"] == 9 and set(before["stores"]) == set(KEY_PATHS)
        track_writes(page, across_reload=True)
        page.get_by_role("button", name="Run Health Check", exact=True).click()
        details = check_details(page)
        for label, button, heading in (
            ("Savings bucket · Synthetic missing link", "Review Savings Buckets", "Bucket Adjustments"),
            ("Scheduled transfer · dec-saving", "Review Scheduled Items", "Income, expenses, and transfers"),
            ("Manual adjustment · Synthetic adjustment without account", "Review Accounts", "Manual Adjustments"),
            ("Saved Planner transfer · dec-saving", "Review Planner", "Pay-period budget grid"),
        ):
            warning(details, label).get_by_role("button", name=button).click()
            expect(page.get_by_role("heading", name=heading, exact=True)).to_be_visible()
            if button != "Review Planner":
                navigate(page, "Settings")
                details = reference_details(page)
        print("PASS Issue #69 desktop details, warning counts, archived and deleted distinctions, and read-only review routes", flush=True)
        for year, date, balances in ((2026, DECEMBER, ("$415.00", "$415.00", "$218.00")),
                                     (2027, JANUARY, ("$535.00", "$535.00", "$203.00"))):
            select_year(page, year)
            for label, balance in zip(("Projected Chequing", "Validated Chequing", "Projected Savings"), balances):
                verify_balance(page, label, date, balance)
        assert_untouched(page, before)
        page.clock.set_fixed_time("2027-01-14T19:00:00Z")
        page.reload(wait_until="domcontentloaded")
        verify_reports(page)
        assert_untouched(page, before)
        print("PASS Issue #69 2026/2027 Planner, Dashboard, Reports and bucket reference balances with zero writes", flush=True)

        navigate(page, "Settings")
        with page.expect_download() as download:
            page.get_by_role("button", name="Export Backup", exact=True).click()
        archive = json.loads(Path(download.value.path()).read_text(encoding="utf-8"))
        assert archive["formatVersion"] == 1 and archive["databaseVersion"] == 9
        return archive, before
    finally:
        context.close()


def mobile_offline(env):
    context, page = open_settings(*env, fixture(), timezone_id=ZONE, configure_clock=fixed_day(2027, 1, 14),
                                  has_touch=True, service_workers="allow")
    try:
        page.set_viewport_size({"width": 375, "height": 780})
        before = census(page)
        track_writes(page, across_reload=True)
        details = check_details(page)
        assert page.evaluate("document.documentElement.scrollWidth === window.innerWidth")
        review = warning(details, "Manual adjustment · Synthetic adjustment without account").get_by_role(
            "button", name="Review Accounts")
        review.tap()
        expect(page.get_by_role("heading", name="Manual Adjustments", exact=True)).to_be_visible()
        assert_untouched(page, before)
        page.wait_for_function("navigator.serviceWorker.getRegistration().then(registration => Boolean(registration?.active))")
        if not page.evaluate("Boolean(navigator.serviceWorker.controller)"):
            page.reload(wait_until="domcontentloaded")
        page.wait_for_function("Boolean(navigator.serviceWorker.controller)")
        context.set_offline(True)
        page.reload(wait_until="domcontentloaded")
        expect(page.get_by_role("button", name="Open navigation menu")).to_be_visible()
        navigate(page, "Settings")
        check_details(page)
        assert_untouched(page, before)
        print("PASS Issue #69 mobile keyboard/touch details and offline Chromium PWA reload with zero writes", flush=True)
    finally:
        context.close()


def verify_complete(env, before):
    context, page = open_settings(*env, timezone_id=ZONE, configure_clock=fixed_day(2027, 1, 14))
    try:
        track_writes(page)
        check_details(page)
        assert_untouched(page, before)
        print("PASS Issue #69 complete restoration preserves exact typed records and diagnostic results after reopening", flush=True)
    finally:
        context.close()


def import_legacy(env, *, verify_details=True):
    records = fixture()
    context, page = open_settings(*env, ledger_records(), timezone_id=ZONE, configure_clock=fixed_day(2027, 1, 14))
    try:
        with page.expect_navigation(wait_until="domcontentloaded"):
            use_import(page, legacy_backup(records))
        restored = census(page)
        assert restored["version"] == 9
        for store, key_path in KEY_PATHS.items():
            assert restored["stores"][store]["keyPath"] == key_path
            assert [key[1] for key, _ in restored["stores"][store]["rows"]] == sorted(
                record[key_path] for record in records[store])
    finally:
        context.close()
    context, page = open_settings(*env, timezone_id=ZONE, configure_clock=fixed_day(2027, 1, 14))
    try:
        track_writes(page)
        if verify_details:
            check_details(page)
        assert_untouched(page, restored)
    finally:
        context.close()
    return restored


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--chromium", default="/usr/bin/chromium")
    parser.add_argument("--baseline-dist", type=Path, help="Optional exact-base production build for independent legacy parity")
    args = parser.parse_args()
    build = Path(__file__).resolve().parents[2] / "dist"
    assert (build / "index.html").is_file(), "Run npm run build first"
    with TemporaryDirectory(prefix="finpath-diagnostic-") as profiles, ThreadingHTTPServer(
        ("127.0.0.1", 0), partial(StaticHandler, directory=str(build)),
    ) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as playwright:
                def env(name, port=server.server_port):
                    return playwright.chromium, args.chromium, str(Path(profiles) / name), f"http://127.0.0.1:{port}"

                archive, before = desktop(env("desktop"))
                mobile_offline(env("mobile"))
                restore(*env("complete"), archive, before, "success")
                verify_complete(env("complete"), before)
                legacy = import_legacy(env("legacy"))
                print(f"PASS Issue #69 legacy recovery preserves all {len(KEY_PATHS)} store memberships and exact post-import inventory after reopening", flush=True)
                if args.baseline_dist:
                    with ThreadingHTTPServer(("127.0.0.1", 0), partial(
                        StaticHandler, directory=str(args.baseline_dist.resolve()),
                    )) as baseline:
                        Thread(target=baseline.serve_forever, daemon=True).start()
                        try:
                            assert legacy == import_legacy(env("baseline", baseline.server_port), verify_details=False)
                            print(f"PASS Issue #69 legacy inventory matches the approved base exactly across all {len(KEY_PATHS)} stores", flush=True)
                        finally:
                            baseline.shutdown()
        finally:
            server.shutdown()


if __name__ == "__main__":
    main()
