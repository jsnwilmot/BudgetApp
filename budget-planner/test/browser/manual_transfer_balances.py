"""Reconcile manual transfers and verify backup recovery in disposable Chromium profiles."""

import argparse
from functools import partial
from http.server import ThreadingHTTPServer
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread

from playwright.sync_api import expect, sync_playwright

from atomic_import import DATE, StaticHandler, legacy_backup, prepare_restore, use_import
from continuous_planner import ZONE, track_writes
from full_backup import census, open_settings, restore
from historical_integrity import encoded_fields, open_planner, select_year
from year_navigation import DECEMBER, JANUARY, fixed_day, ledger_records, verify_balance


LATER = "2027-01-27"


def fixture():
    records = ledger_records()
    records["accounts"].extend([
        {"id": "second-chequing", "name": "Synthetic second chequing",
         "type": "chequing", "startingBalance": 0},
        {"id": "second-savings", "name": "Synthetic second savings",
         "type": "savings", "startingBalance": 0},
    ])
    for key, period, source, destination, amount, validated in [
        ("internal-chequing", DECEMBER, "Old-cash", "second-chequing", 50, True),
        ("draft-chequing", DECEMBER, "second-chequing", "Old-cash", 25, False),
        ("internal-savings", DECEMBER, "Old-bank", "second-savings", 40, True),
        ("draft-savings", DECEMBER, "second-savings", "Old-bank", 15, False),
        ("draft-deposit", DECEMBER, "Old-cash", "Old-bank", 20, False),
        ("draft-withdrawal", JANUARY, "Old-bank", "Old-cash", 8, False),
        ("next-year-chequing", JANUARY, "Old-cash", "second-chequing", 11, True),
        ("next-year-savings", JANUARY, "Old-bank", "second-savings", 7, False),
        ("missing-destination", LATER, "Old-cash", "missing-bank", 12, True),
        ("missing-source", LATER, "missing-cash", "Old-bank", 9, True),
        ("draft-missing-source", LATER, "missing-cash", "Old-cash", 6, False),
        ("draft-missing-destination", LATER, "Old-bank", "missing-bank", 7, False),
    ]:
        records["transfers"].append({
            "id": key, "transferType": "account_transfer", "amount": amount, "validated": validated,
            "date": period, "payPeriodDate": period, "fromAccountId": source,
            "toAccountId": destination, "notes": "Synthetic " + key,
        })
    return records


def open_profile(env, records=None):
    return open_settings(*env, records, configure_clock=fixed_day(2027, 1, 14), timezone_id=ZONE)


def verify_ledger(page):
    open_planner(page)
    select_year(page, 2026)
    expect(page.get_by_role("button", name="Marked as Last Entry.", exact=False)).to_have_count(1)
    verify_balance(page, "Validated Chequing", DATE, "$65.00")
    for label, amount in (
        ("Projected Chequing", "$395.00"),
        ("Validated Chequing", "$415.00"),
        ("Projected Savings", "$238.00"),
    ):
        verify_balance(page, label, DECEMBER, amount)
    select_year(page, 2027)
    for label, january, later in (
        ("Projected Chequing", "$523.00", "$517.00"),
        ("Validated Chequing", "$535.00", "$523.00"),
        ("Projected Savings", "$215.00", "$217.00"),
    ):
        verify_balance(page, label, JANUARY, january)
        verify_balance(page, label, LATER, later)


def verify_unchanged_while_viewing(page, before):
    track_writes(page)
    verify_ledger(page)
    assert census(page) == before
    assert page.evaluate("window.storageWrites") == []


def verify_and_export(env, records):
    context, page = open_profile(env, records)
    try:
        original = census(page)
        verify_unchanged_while_viewing(page, original)
        page.reload(wait_until="domcontentloaded")
        verify_unchanged_while_viewing(page, original)
        print("PASS Issue #63 transfer ledger: same-type transfers net to zero, cross-type and missing legs preserve scope, all 11 stores unchanged across years and refresh", flush=True)
        page.get_by_role("button", name="Settings", exact=True).click()
        with page.expect_download() as capture:
            page.get_by_role("button", name="Export Backup", exact=True).click()
        backup = json.loads(Path(capture.value.path()).read_text(encoding="utf-8"))
        assert backup["databaseVersion"] == 9 and backup["formatVersion"] == 1
        return backup, original
    finally:
        context.close()


def verify_complete(env, backup, original):
    restore(*env, backup, original, "success")
    context, page = open_profile(env)
    try:
        verify_unchanged_while_viewing(page, original)
        print("PASS Issue #63 complete backup after reopening: exact 11-store inventory, original references, and corrected ledger", flush=True)
    finally:
        context.close()


def verify_legacy(env, records):
    context, page = open_profile(env, ledger_records())
    try:
        use_import(page, legacy_backup(records), confirm=False)
        expect(page.get_by_text("4 transfers reference missing accounts.", exact=True)).to_be_visible()
        prepare_restore(page)
        with page.expect_navigation(wait_until="domcontentloaded"):
            page.get_by_role("button", name="Import Backup", exact=True).nth(1).click()
        restored = census(page)
    finally:
        context.close()
    context, page = open_profile(env)
    try:
        for collection, key_field in (("plannerEntries", "entryKey"), ("transfers", "id")):
            expected = sorted(row[key_field] for row in records[collection])
            assert [key[1] for key, _ in restored["stores"][collection]["rows"]] == expected
        for transfer in records["transfers"]:
            saved = encoded_fields(restored, "transfers", transfer["id"])
            for field in ("fromAccountId", "toAccountId", "amount", "validated", "payPeriodDate"):
                assert saved[field] == ["scalar", transfer[field]]
        verify_unchanged_while_viewing(page, restored)
        print("PASS Issue #63 legacy backup after reopening: stable keys, amounts, flags and missing reference warnings with no navigation writes", flush=True)
    finally:
        context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--chromium", default="/usr/bin/chromium")
    args = parser.parse_args()
    build = Path(__file__).resolve().parents[2] / "dist"
    assert (build / "index.html").is_file(), "Run npm run build first"
    with TemporaryDirectory(prefix="finpath-transfer-balances-") as profiles, ThreadingHTTPServer(
        ("127.0.0.1", 0), partial(StaticHandler, directory=str(build)),
    ) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            origin = f"http://127.0.0.1:{server.server_port}"
            with sync_playwright() as playwright:
                def env(name):
                    return playwright.chromium, args.chromium, str(Path(profiles) / name), origin

                records = fixture()
                backup, original = verify_and_export(env("ledger"), records)
                verify_complete(env("complete"), backup, original)
                verify_legacy(env("legacy"), records)
        finally:
            server.shutdown()


if __name__ == "__main__":
    main()
