"""Verify Gate A read-only Planner history with a synthetic database."""

import argparse
from functools import partial
from http.server import ThreadingHTTPServer
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread

from playwright.sync_api import expect, sync_playwright

from account_reference_diagnostics import navigate, reference_details
from atomic_import import KEY_PATHS, StaticHandler, legacy_backup, use_import
from continuous_planner import ZONE, track_writes
from full_backup import census, open_settings, restore
from historical_integrity import open_planner, select_year
from year_navigation import DECEMBER, JANUARY, fixed_day, ledger_records, verify_balance, verify_reports


OLD_DATE = "2025-11-05"
OLD_KEY = f"synthetic-orphan-2__{OLD_DATE}"
INVALID_KEY = " malformed-saved-key "
REVIEW = "Review orphaned Planner history"
INVENTORY = "Saved entries without schedules"


def fixture(*, legacy=False):
    records = ledger_records()
    bucket_id = records["savingsBuckets"][0]["id"]
    for i in range(25):
        day = [DECEMBER, JANUARY, OLD_DATE, "2030-01-12", DECEMBER][i % 5]
        source_id = f"synthetic-orphan-{i}"
        record = {
            "entryKey": f"{source_id}__{day}", "scheduledItemId": source_id, "payPeriodDate": day,
            "validated": i < 11, "useActual": False, "plannedAmount": 0,
            "scheduledItemSnapshot": {
                "id": source_id, "name": f"Synthetic saved entry {i:02d}", "type": "debt" if i == 4 else "transfer",
                "accountId": "synthetic-original-cash", "toAccountId": "synthetic-original-bank",
                "bucketId": bucket_id,
            },
            "scheduledItemSnapshotProvenance": "captured-at-entry-save",
        }
        if i == 0:
            record.update(useActual=True, actualAmount=-25, notes="Synthetic saved receipt",
                          lineItems=[{"id": "synthetic-line", "amount": -25, "description": "Synthetic line"}])
        if i == 5:
            record.pop("scheduledItemSnapshot")
        if i == 6:
            record["scheduledItemSnapshot"]["id"] = "conflicting-snapshot"
        if i == 7:
            record["scheduledItemSnapshotProvenance"] = "unverified-current-source"
            record["plannedAmount"] = ""
        records["plannerEntries"].append(record)
    records["plannerEntries"].append({
        "entryKey": INVALID_KEY.strip() if legacy else INVALID_KEY,
        "scheduledItemId": "conflicting-saved-id", "payPeriodDate": DECEMBER, "validated": True, "plannedAmount": 1,
    })
    records["appMetadata"][0]["plannerLastEntryMarker"] = {
        "plannerItemId": "synthetic-orphan-2", "occurrenceId": OLD_DATE, "cellKey": OLD_KEY,
    }
    records["scheduledItems"].append({
        "id": "missing-expense-source", "name": "Synthetic expense with missing account", "type": "expense",
        "active": False, "amount": 8, "startDate": DECEMBER, "frequency": "once",
        "accountId": "synthetic-missing-expense-account",
    })
    records["manualAdjustments"].append({
        "id": "missing-adjustment-source", "notes": "Synthetic missing adjustment account",
        "date": JANUARY, "payPeriodDate": JANUARY, "amount": 12, "accountId": "synthetic-missing-adjustment-account",
    })
    records["transfers"].append({
        "id": "missing-transfer-endpoints", "notes": "Synthetic missing transfer endpoints",
        "date": DECEMBER, "payPeriodDate": DECEMBER, "amount": 0, "validated": False,
        "fromAccountId": "synthetic-missing-from", "toAccountId": "synthetic-missing-to", "transferType": "account_transfer",
    })
    return records


def open_profile(env, records=None, **options):
    return open_settings(*env, records, timezone_id=ZONE, configure_clock=fixed_day(2027, 1, 14), **options)


def open_review(page):
    page.get_by_role("button", name=REVIEW, exact=True).click()
    inventory = page.get_by_role("region", name=INVENTORY)
    expect(inventory.get_by_text("25 orphaned entries · 11 validated", exact=True)).to_be_visible()
    return inventory


def check_counts(page):
    for label, count in (("Orphaned Planner entries", "25"), ("Validated orphaned Planner entries", "11")):
        expect(page.get_by_text(label, exact=True).locator("..").locator("dd")).to_have_text(count)


def open_entry(inventory, label):
    summary = inventory.locator("summary").filter(has_text=label)
    expect(summary).to_have_count(1)
    summary.focus()
    summary.press("Enter")
    card = summary.locator("..")
    expect(card).to_have_attribute("open", "")
    return card


def count_cards(inventory, count):
    expect(inventory.locator("summary")).to_have_count(count)


def assert_untouched(page, before):
    assert census(page) == before
    assert page.evaluate("window.storageWrites") == []


def desktop(env, screenshots):
    context, page = open_profile(env, fixture())
    try:
        before = census(page)
        assert before["version"] == 9 and set(before["stores"]) == set(KEY_PATHS)
        track_writes(page, across_reload=True)
        page.get_by_role("button", name="Run Health Check", exact=True).click()
        check_counts(page)
        expect(page.get_by_text("4 account references point to missing accounts.", exact=True)).to_be_visible()
        details = reference_details(page)
        expect(details.locator(":scope > ul > li")).to_have_count(3)
        for field, value in (
            ("accountId", "synthetic-missing-expense-account"),
            ("accountId", "synthetic-missing-adjustment-account"),
            ("fromAccountId", "synthetic-missing-from"), ("toAccountId", "synthetic-missing-to"),
        ):
            expect(details.get_by_text(f"Missing account ID · {field} · {value}", exact=True)).to_be_visible()
        details.get_by_role("button", name="Review Scheduled Items").click()
        expect(page.get_by_role("heading", name="Income, expenses, and transfers", exact=True)).to_be_visible()
        navigate(page, "Settings")
        check_counts(page)
        inventory = open_review(page)
        count_cards(inventory, 25)
        expect(page.get_by_role("region", name="Saved entries before the Planner start")).to_have_count(0)
        expect(page.get_by_text("Excluded from totals until reconciled.", exact=False).first).to_be_visible()
        expect(page.get_by_role("region", name="Entries with invalid identity").locator("summary")).to_have_count(1)
        invalid = open_entry(page.get_by_role("region", name="Entries with invalid identity"), "Invalid entry identity")
        assert invalid.get_by_text("Entry key", exact=True).locator("..").locator("dd").text_content() == INVALID_KEY
        expect(invalid.get_by_text("Cannot assess", exact=True)).to_be_visible()
        assert_untouched(page, before)
        print("PASS Issue #68 Data Health 25/11 parity, distinct invalid identity, four missing fields on three records, zero writes", flush=True)

        page.get_by_role("combobox", name="Validation status").select_option("validated")
        count_cards(inventory, 11)
        page.get_by_role("combobox", name="Entry year").select_option("2025")
        old = open_entry(inventory, "Synthetic saved entry 02")
        expect(old.locator("summary")).to_contain_text("Marked as Last Entry")
        expect(old.get_by_text(OLD_KEY, exact=True)).to_be_visible()
        expect(old.get_by_text("Cannot assess", exact=True)).to_be_visible()
        expect(old.get_by_text("Verified original source", exact=True)).to_be_visible()

        page.get_by_role("combobox", name="Entry year").select_option("2026")
        page.get_by_role("combobox", name="Overlap status").select_option("potential")
        saved = open_entry(inventory, "Synthetic saved entry 00")
        expect(saved.get_by_text("Synthetic saved receipt", exact=False)).to_be_visible()
        expect(saved.get_by_role("list", name="Saved line items")).to_contain_text("Synthetic line · -$25.00")
        candidate = saved.get_by_role("list", name="Potential matching occurrences")
        expect(candidate).to_contain_text("dec-saving")
        expect(candidate).to_contain_text("Validated · Current amount $100.00")
        expect(candidate).to_contain_text("Amount differs")
        expect(candidate).to_contain_text("Account differs")
        if screenshots:
            page.screenshot(path=screenshots / "desktop.png", animations="disabled")

        page.get_by_role("combobox", name="Overlap status").select_option("none")
        distinct = open_entry(inventory, "Synthetic saved entry 04")
        expect(distinct.get_by_text("No matching occurrence in evaluated range", exact=True)).to_be_visible()
        page.get_by_role("combobox", name="Overlap status").select_option("unknown")
        missing = open_entry(inventory, "synthetic-orphan-5")
        expect(missing.get_by_text("Missing source information", exact=True)).to_be_visible()
        page.get_by_role("combobox", name="Entry year").select_option("2027")
        conflict = open_entry(inventory, "Synthetic saved entry 06")
        expect(conflict.get_by_text("Conflicting source information", exact=True)).to_be_visible()
        page.get_by_role("combobox", name="Entry year").select_option("2025")
        amount = open_entry(inventory, "Synthetic saved entry 07")
        expect(amount.get_by_text("Amount needs review.", exact=True)).to_be_visible()
        expect(amount.get_by_text("Unverified historical source", exact=True)).to_be_visible()
        assert_untouched(page, before)
        print("PASS Issue #68 year, validation and overlap filters, original evidence, negative line item and keyboard detail review", flush=True)

        page.get_by_role("button", name="Back to Planner", exact=True).click()
        select_year(page, 2025)
        pre_anchor = page.get_by_role("region", name="Saved entries before the Planner start")
        expect(pre_anchor.locator("summary").filter(has_text="Synthetic saved entry 02")).to_have_count(1)
        expect(page.get_by_role("region", name=INVENTORY)).to_have_count(0)
        select_year(page, 2026)
        for year, period, values in (
            (2026, DECEMBER, ("$415.00", "$415.00", "$218.00")),
            (2027, JANUARY, ("$535.00", "$535.00", "$203.00")),
        ):
            select_year(page, year)
            for label, value in zip(("Projected Chequing", "Validated Chequing", "Projected Savings"), values):
                verify_balance(page, label, period, value)
        verify_reports(page)
        assert_untouched(page, before)
        print("PASS Issue #68 original marker and pre-anchor display, 2026/2027 balances, Dashboard, Reports and buckets with zero writes", flush=True)

        navigate(page, "Settings")
        with page.expect_download() as capture:
            page.get_by_role("button", name="Export Backup", exact=True).click()
        backup = json.loads(Path(capture.value.path()).read_text(encoding="utf-8"))
        assert backup["formatVersion"] == 1 and backup["databaseVersion"] == 9
        return backup, before
    finally:
        context.close()


def mobile(env, screenshots):
    context, page = open_profile(env, fixture(), has_touch=True)
    try:
        page.set_viewport_size({"width": 375, "height": 850})
        before = census(page)
        track_writes(page)
        check_counts(page)
        inventory = open_review(page)
        page.get_by_role("combobox", name="Overlap status").select_option("potential")
        saved = open_entry(inventory, "Synthetic saved entry 00")
        expect(saved.get_by_text("Verified original source", exact=True)).to_be_visible()
        assert page.evaluate("document.documentElement.scrollWidth === window.innerWidth")
        if screenshots:
            saved.evaluate("node => window.scrollTo(0, node.getBoundingClientRect().top + window.scrollY - 85)")
            page.screenshot(path=screenshots / "mobile.png", animations="disabled")
        page.get_by_role("button", name="Back to Planner", exact=True).tap()
        expect(page.get_by_role("heading", name="Pay-period budget grid", exact=True)).to_be_visible()
        assert_untouched(page, before)
        print("PASS Issue #68 375px mobile layout, exact evidence and touch navigation with zero writes", flush=True)
    finally:
        context.close()


def verify_recovery(env, before=None):
    context, page = open_profile(env)
    try:
        restored = census(page)
        if before is not None:
            assert restored == before
        track_writes(page)
        check_counts(page)
        count_cards(open_review(page), 25)
        assert_untouched(page, restored)
        print("PASS Issue #68 orphan and validated counts survive browser reopening with an exact inventory", flush=True)
    finally:
        context.close()


def import_legacy(env):
    incoming = fixture(legacy=True)
    context, page = open_profile(env, ledger_records())
    try:
        with page.expect_navigation(wait_until="domcontentloaded"):
            use_import(page, legacy_backup(incoming))
        restored = census(page)
        for store, key_path in KEY_PATHS.items():
            assert [key[1] for key, _ in restored["stores"][store]["rows"]] == sorted(
                record[key_path] for record in incoming[store])
        return restored
    finally:
        context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--chromium", default="/usr/bin/chromium")
    parser.add_argument("--screenshots", type=Path)
    args = parser.parse_args()
    build = Path(__file__).resolve().parents[2] / "dist"
    assert (build / "index.html").is_file(), "Run npm run build first"
    if args.screenshots:
        args.screenshots.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix="finpath-orphans-") as profiles, ThreadingHTTPServer(
        ("127.0.0.1", 0), partial(StaticHandler, directory=str(build)),
    ) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as playwright:
                def env(name):
                    return playwright.chromium, args.chromium, str(Path(profiles) / name), f"http://127.0.0.1:{server.server_port}"

                archive, before = desktop(env("desktop"), args.screenshots)
                mobile(env("mobile"), args.screenshots)
                restore(*env("complete"), archive, before, "success")
                verify_recovery(env("complete"), before)
                legacy = import_legacy(env("legacy"))
                verify_recovery(env("legacy"), legacy)
        finally:
            server.shutdown()


if __name__ == "__main__":
    main()
