"""Verify the Option A read-only row and recovery using disposable Chromium profiles."""

import argparse
import csv
from functools import partial
from http.server import ThreadingHTTPServer
from io import StringIO
import json
import re
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread

from playwright.sync_api import expect, sync_playwright

from account_reference_diagnostics import navigate
from atomic_import import DATE, KEY_PATHS, StaticHandler, legacy_backup, use_import
from continuous_planner import ZONE, dates_on_grid, period_table, track_writes
from full_backup import census, open_settings, restore
from historical_integrity import open_planner, select_year
from year_navigation import DECEMBER, JANUARY, fixed_day, open_period_reports, verify_balance

TITLE = "Validated Savings"
FIXTURE = Path(__file__).resolve().parents[1] / "fixtures" / "validatedSavings.json"
PLANNER_HEADER = ["Pay Period", "Income", "Fixed Expenses", "Misc Payments", "Misc Expenses",
                  "Savings Transfers In", "Savings Transfers Out", "Remaining Balance"]


def records():
    return json.loads(FIXTURE.read_text(encoding="utf-8"))


def open_profile(env, dataset=None, **options):
    def configure(page):
        fixed_day(2027, 1, 14)(page)
        track_writes(page, across_reload=True)
    return open_settings(*env, dataset, configure_clock=configure, timezone_id=ZONE, **options)


def assert_readonly(page, original):
    assert page.evaluate("window.storageWrites") == []
    assert census(page) == original


def savings_row(page):
    row = period_table(page).locator('tr[data-row-id="validated-savings"]')
    expect(row.get_by_role("rowheader")).to_have_text(TITLE)
    assert row.evaluate("row => [row.previousElementSibling.dataset.rowId, row.nextElementSibling.dataset.rowId]") == [
        "validated-chequing", "projected-savings",
    ]
    expect(row.locator("button, input, [contenteditable], [role=button]")).to_have_count(0)
    return row


def verify_ledger(page):
    open_planner(page)
    select_year(page, 2026)
    savings_row(page)
    verify_balance(page, TITLE, DATE, "$700.00")
    for label, amount in ((TITLE, "$921.00"), ("Projected Savings", "$1,036.00"),
                          ("Projected Chequing", "$750.00"), ("Validated Chequing", "$865.00")):
        verify_balance(page, label, DECEMBER, amount)
    select_year(page, 2027)
    row = savings_row(page)
    for label, amount in ((TITLE, "$849.00"), ("Projected Savings", "$884.00"),
                          ("Projected Chequing", "$860.00"), ("Validated Chequing", "$895.00")):
        verify_balance(page, label, JANUARY, amount)
    cell = row.get_by_role("cell").nth(dates_on_grid(page).index(JANUARY))
    expect(cell).to_have_class(re.compile(r"\bplanner-current-period-tint\b"))
    return cell


def download(page, button):
    with page.expect_download() as captured:
        page.get_by_role("button", name=button, exact=True).click()
    return Path(captured.value.path()).read_bytes()


def check_exports(page):
    navigate(page, "Settings")
    planner = download(page, "Export Planner CSV")
    planner_csv = list(csv.reader(StringIO(planner.decode("utf-8-sig"))))
    assert planner_csv[0] == PLANNER_HEADER
    assert any(line[0] == "Jan 13" and line[-1] == "860" for line in planner_csv[1:])
    report_picker = open_period_reports(page)
    report_picker.select_option(JANUARY)
    remaining = page.get_by_text("Remaining Balance", exact=True).locator("..").filter(
        has=page.get_by_text("$860.00", exact=True))
    expect(remaining).to_be_visible()
    report = download(page, "Export Current Report CSV")
    report_csv = list(csv.reader(StringIO(report.decode("utf-8-sig"))))
    assert ["Summary", "Remaining Balance", "860"] in report_csv
    page.emulate_media(media="print")
    expect(page.get_by_text(f"Jan 13 ({JANUARY})", exact=False).first).to_be_visible()
    printable_report = page.locator("main.app-main").inner_text()
    assert TITLE not in printable_report
    page.emulate_media(media="screen")
    return planner, report, printable_report


def verify_desktop(env, screenshots):
    context, page = open_profile(env, records())
    try:
        original = census(page)
        assert original["version"] == 9 and set(original["stores"]) == set(KEY_PATHS)
        assert_readonly(page, original)
        current = verify_ledger(page)
        grid = page.get_by_role("region", name="Scrollable pay periods")
        if screenshots:
            grid.evaluate("grid => { grid.scrollTop = grid.scrollHeight; }")
            grid.screenshot(path=screenshots / "desktop.png", animations="disabled")
        page.emulate_media(media="print")
        expect(current).to_be_visible()
        expect(savings_row(page).get_by_role("rowheader")).to_be_visible()
        assert grid.evaluate("grid => getComputedStyle(grid).maxHeight === 'none' && getComputedStyle(grid).overflowY === 'visible'")
        printed = page.pdf(format="A4", landscape=True)
        assert printed.startswith(b"%PDF-")
        if screenshots:
            (screenshots / "planner-print.pdf").write_bytes(printed)
        page.emulate_media(media="screen")
        assert_readonly(page, original)
        print("PASS Issue #62 desktop row order, identifier, currency, readonly, both years, active period and Planner print", flush=True)
        page.reload(wait_until="domcontentloaded")
        verify_ledger(page)
        exports = check_exports(page)
        assert_readonly(page, original)
        print("PASS Issue #62 reload, Planner CSV, Report CSV and print, with no writes to any store", flush=True)
        navigate(page, "Settings")
        archive = json.loads(download(page, "Export Backup"))
        assert archive["databaseVersion"] == 9 and archive["formatVersion"] == 1
        return archive, original, exports
    finally:
        context.close()


def verify_mobile(env, screenshots):
    context, page = open_profile(env, records(), has_touch=True)
    try:
        page.set_viewport_size({"width": 375, "height": 850})
        original = census(page)
        navigate(page, "Planner")
        select_year(page, 2027)
        row = savings_row(page)
        verify_balance(page, TITLE, JANUARY, "$849.00")
        grid = page.get_by_role("region", name="Scrollable pay periods")
        grid.evaluate("grid => { grid.scrollLeft = grid.scrollWidth; }")
        assert grid.evaluate("grid => grid.scrollLeft > 0 && document.documentElement.scrollWidth === innerWidth")
        expect(row.get_by_role("rowheader")).to_be_visible()
        grid.evaluate("grid => { grid.scrollLeft = 0; }")
        expect(row.get_by_role("cell", name="$849.00", exact=True).first).to_be_visible()
        if screenshots:
            grid.evaluate("grid => { grid.scrollTop = grid.scrollHeight; }")
            grid.screenshot(path=screenshots / "mobile.png", animations="disabled")
        assert_readonly(page, original)
        print("PASS Issue #62 mobile touch viewport and internal horizontal scrolling without database writes", flush=True)
    finally:
        context.close()


def verify_complete(env, archive, original):
    restore(*env, archive, original, "success")
    context, page = open_profile(env)
    try:
        verify_ledger(page)
        assert_readonly(page, original)
        print("PASS Issue #62 exact restored keys, typed values and membership across all 11 stores after reopening", flush=True)
    finally:
        context.close()


def verify_legacy(env):
    dataset = records()
    for item in dataset["transfers"]:
        if item["id"] == "recorded-in":
            item["validated"] = "true"
        if item["id"] == "draft-out":
            item["validated"] = "false"
    context, page = open_profile(env, records())
    try:
        with page.expect_navigation(wait_until="domcontentloaded"):
            use_import(page, legacy_backup(dataset))
        restored = census(page)
        for store, key_path in KEY_PATHS.items():
            assert [key[1] for key, _ in restored["stores"][store]["rows"]] == sorted(
                record[key_path] for record in dataset[store])
        verify_ledger(page)
        assert_readonly(page, restored)
        print("PASS Issue #62 legacy backup preserves record membership and exact true and false flag semantics", flush=True)
    finally:
        context.close()


def verify_duplicate_warning(env):
    dataset = records()
    duplicate = {**dataset["transfers"][0], "id": "synthetic-possible-duplicate", "amount": 100}
    dataset["transfers"].append(duplicate)
    context, page = open_profile(env, dataset)
    try:
        original = census(page)
        open_planner(page)
        select_year(page, 2026)
        verify_balance(page, TITLE, DECEMBER, "$1,021.00")
        navigate(page, "Manage")
        page.get_by_role("button", name="Open Savings Buckets", exact=True).click()
        expect(page.get_by_text("Possible duplicate bucket movement", exact=True)).to_be_visible()
        assert_readonly(page, original)
        print("PASS Issue #62 existing duplicate warning stays advisory and both ledger records contribute", flush=True)
    finally:
        context.close()


def compare_browser_exports(env, candidate):
    context, page = open_profile(env, records())
    try:
        original = census(page)
        baseline = check_exports(page)
        for label, before, after in zip(("Planner CSV", "Reports CSV", "Reports print"), baseline, candidate):
            assert before == after, label
        assert_readonly(page, original)
        print("PASS Issue #62 exact-base Planner CSV and Reports CSV bytes and rendered Reports print text match", flush=True)
    finally:
        context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--chromium", default="/usr/bin/chromium")
    parser.add_argument("--screenshots", type=Path)
    parser.add_argument("--baseline-dist", type=Path)
    args = parser.parse_args()
    build = Path(__file__).resolve().parents[2] / "dist"
    assert (build / "index.html").is_file(), "Run npm run build first"
    if args.screenshots:
        args.screenshots.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix="finpath-validated-savings-") as profiles, ThreadingHTTPServer(
        ("127.0.0.1", 0), partial(StaticHandler, directory=str(build)),
    ) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as playwright:
                def env(name, port=server.server_port):
                    return playwright.chromium, args.chromium, str(Path(profiles) / name), f"http://127.0.0.1:{port}"

                archive, original, exports = verify_desktop(env("desktop"), args.screenshots)
                verify_mobile(env("mobile"), args.screenshots)
                verify_complete(env("complete"), archive, original)
                verify_legacy(env("legacy"))
                verify_duplicate_warning(env("duplicate"))
                if args.baseline_dist:
                    assert (args.baseline_dist / "index.html").is_file()
                    with ThreadingHTTPServer(("127.0.0.1", 0), partial(
                        StaticHandler, directory=str(args.baseline_dist.resolve()),
                    )) as baseline:
                        Thread(target=baseline.serve_forever, daemon=True).start()
                        try:
                            compare_browser_exports(env("baseline", baseline.server_port), exports)
                        finally:
                            baseline.shutdown()
        finally:
            server.shutdown()


if __name__ == "__main__":
    main()
