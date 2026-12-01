"""Verify strict transfer flags, read-only Data Health, and exact recovery in synthetic Chromium profiles."""

import argparse
from functools import partial
from http.server import ThreadingHTTPServer
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread

from playwright.sync_api import expect, sync_playwright

from account_reference_diagnostics import navigate
from atomic_import import KEY_PATHS, StaticHandler, legacy_backup, use_import
from continuous_planner import ZONE, track_writes
from full_backup import census, open_settings, restore
from historical_integrity import encoded_fields, open_planner, select_year
from year_navigation import DECEMBER, JANUARY, fixed_day, ledger_records, verify_balance


FLAGS = [True, False, "true", "false", "", 0, "no", None, None, 1, " true", "TRUE", {"legacy": False}, []]
MISSING = 8
VALIDATED = {0, 2}
COUNTS = {'Legacy "true" flags': "2", 'Legacy "false" flags': "2", "Malformed flags": "18", "Missing flags": "2"}
TITLE = "Manual transfer validation flags"


def fixture():
    records = ledger_records()
    for date in (DECEMBER, JANUARY):
        inbound = date == DECEMBER
        for index, flag in enumerate(FLAGS):
            record = {
                "id": f"synthetic-flag-{date}-{index}", "date": date, "payPeriodDate": date,
                "fromAccountId": "Old-cash" if inbound else "Old-bank",
                "toAccountId": "Old-bank" if inbound else "Old-cash",
                "bucketId": records["savingsBuckets"][0]["id"],
                "transferType": "to_savings_bucket" if inbound else "from_savings_bucket",
                "amount": index + (10 if inbound else 1), "notes": f"Synthetic flag case {index}",
                "syntheticEvidence": {"position": index, "source": "browser fixture"},
            }
            if index != MISSING:
                record["validated"] = flag
            records["transfers"].append(record)
    return records


def open_profile(env, records=None):
    def configure(page):
        fixed_day(2027, 1, 14)(page)
        track_writes(page, across_reload=True)
    return open_settings(*env, records, configure_clock=configure, timezone_id=ZONE)


def counts(page, expected=COUNTS):
    panel = page.get_by_role("region", name=TITLE, exact=True)
    for label, value in expected.items():
        expect(panel.get_by_text(label, exact=True).locator("..").locator("dd")).to_have_text(value)
    return panel


def verify_unchanged(page, before):
    assert census(page) == before
    assert page.evaluate("window.storageWrites") == []


def verify_balances(page):
    open_planner(page)
    for year, date, values in (
        (2026, DECEMBER, ("$184.00", "$393.00", "$449.00")),
        (2027, JANUARY, ("$409.00", "$517.00", "$329.00")),
    ):
        select_year(page, year)
        for label, amount in zip(("Projected Chequing", "Validated Chequing", "Projected Savings"), values):
            verify_balance(page, label, date, amount)
    assert page.get_by_role("rowheader", name="Validated Savings", exact=True).count() == 0
    navigate(page, "Manage")
    page.get_by_role("button", name="Savings Buckets", exact=False).click()
    for label, amount in (("Current Validated Buckets", "$166.00"), ("Current Projected Buckets", "$274.00")):
        expect(page.get_by_text(label, exact=True).locator("..")).to_contain_text(amount)


def verify_read_error(page, screenshots):
    page.evaluate("""() => {
      const getAll = IDBObjectStore.prototype.getAll;
      IDBObjectStore.prototype.getAll = function(...args) {
        const request = getAll.apply(this, args);
        if (this.name === 'transfers' && this.transaction.mode === 'readonly') this.transaction.abort();
        return request;
      };
      window.restoreGetAll = () => { IDBObjectStore.prototype.getAll = getAll; };
    }""")
    page.get_by_role("button", name="Run Health Check", exact=True).click()
    panel = page.get_by_role("region", name=TITLE, exact=True)
    expect(panel.get_by_role("alert")).to_contain_text("Validation flag counts are unavailable.")
    expect(panel.locator("dd")).to_have_count(0)
    if screenshots:
        panel.screenshot(path=screenshots / "read-error.png", animations="disabled")
    page.evaluate("window.restoreGetAll()")
    page.get_by_role("button", name="Run Health Check", exact=True).click()
    counts(page)
    expect(panel.get_by_role("alert")).to_have_count(0)


def verify_and_export(env, records, screenshots):
    context, page = open_profile(env, records)
    try:
        before = census(page)
        assert before["version"] == 9 and set(before["stores"]) == set(KEY_PATHS)
        for date in (DECEMBER, JANUARY):
            for index, original in enumerate(FLAGS):
                raw = encoded_fields(before, "transfers", f"synthetic-flag-{date}-{index}")
                if index == MISSING:
                    assert "validated" not in raw
                elif isinstance(original, (dict, list)):
                    assert raw["validated"][0] == ("object" if isinstance(original, dict) else "array")
                else:
                    assert raw["validated"] == ["scalar", original]
        panel = counts(page)
        page.get_by_role("button", name="Run Health Check", exact=True).click()
        counts(page)
        if screenshots:
            panel.screenshot(path=screenshots / "desktop.png", animations="disabled")
        page.set_viewport_size({"width": 375, "height": 850})
        counts(page)
        assert panel.evaluate("node => node.getBoundingClientRect().right <= window.innerWidth")
        if screenshots:
            panel.screenshot(path=screenshots / "mobile.png", animations="disabled")
        page.set_viewport_size({"width": 1280, "height": 850})
        verify_read_error(page, screenshots)
        verify_unchanged(page, before)
        print("PASS Issue #62 raw counts, responsive layout, read abort and retry, zero writes from app load and inspections", flush=True)

        verify_balances(page)
        verify_unchanged(page, before)
        print("PASS Issue #62 projected parity and corrected validated Chequing and bucket ledger across December deposits and January withdrawals", flush=True)
        navigate(page, "Settings")
        with page.expect_download() as capture:
            page.get_by_role("button", name="Export Backup", exact=True).click()
        archive = json.loads(Path(capture.value.path()).read_text(encoding="utf-8"))
        assert archive["databaseVersion"] == 9 and archive["formatVersion"] == 1
        return archive, before
    finally:
        context.close()


def verify_complete(env, archive, before):
    restore(*env, archive, before, "success")
    context, page = open_profile(env)
    try:
        counts(page)
        verify_balances(page)
        verify_unchanged(page, before)
        print("PASS Issue #62 complete restore and another Chromium reopen preserve every field and flag across all 11 stores", flush=True)
    finally:
        context.close()


def verify_legacy(env, records):
    context, page = open_profile(env, ledger_records())
    try:
        with page.expect_navigation(wait_until="domcontentloaded"):
            use_import(page, legacy_backup(records))
        restored = census(page)
        for store, primary_key in KEY_PATHS.items():
            assert [key[1] for key, _ in restored["stores"][store]["rows"]] == sorted(record[primary_key] for record in records[store])
        for date in (DECEMBER, JANUARY):
            for index in range(len(FLAGS)):
                raw = encoded_fields(restored, "transfers", f"synthetic-flag-{date}-{index}")
                assert raw["validated"] == ["scalar", index in VALIDATED]
                assert raw["payPeriodDate"] == ["scalar", date]
                assert raw["amount"] == ["scalar", index + (10 if date == DECEMBER else 1)]
                assert raw["notes"] == ["scalar", f"Synthetic flag case {index}"]
    finally:
        context.close()
    context, page = open_profile(env)
    try:
        counts(page, {label: "0" for label in COUNTS})
        verify_balances(page)
        verify_unchanged(page, restored)
        print("PASS Issue #62 legacy import retains all store memberships, normalized flags and corrected results after reopen", flush=True)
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
    with TemporaryDirectory(prefix="finpath-transfer-flags-") as profiles, ThreadingHTTPServer(
        ("127.0.0.1", 0), partial(StaticHandler, directory=str(build)),
    ) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as playwright:
                def env(name):
                    return playwright.chromium, args.chromium, str(Path(profiles) / name), f"http://127.0.0.1:{server.server_port}"

                records = fixture()
                backup, before = verify_and_export(env("ledger"), records, args.screenshots)
                verify_complete(env("complete"), backup, before)
                verify_legacy(env("legacy"), records)
        finally:
            server.shutdown()


if __name__ == "__main__":
    main()
