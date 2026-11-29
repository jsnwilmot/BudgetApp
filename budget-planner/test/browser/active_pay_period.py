"""Check the presentation of the current pay period using disposable Chromium profiles."""

import argparse
from datetime import date, timedelta
from functools import partial
from http.server import ThreadingHTTPServer
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread

from playwright.sync_api import expect, sync_playwright

from atomic_import import StaticHandler
from continuous_planner import ZONE, at_local, period_table, track_writes
from full_backup import census, open_settings, restore
from historical_integrity import open_planner, select_year
from year_navigation import DECEMBER, JANUARY, fixed_day, ledger_records, verify_balance


GRID = "Scrollable pay periods"
OUTLINE = ".planner-current-period"


def fixture():
    records = ledger_records()
    for key, name, validated in (
        ("synthetic-draft", "Synthetic draft expense", False),
        ("synthetic-conflict", "Synthetic source conflict", True),
    ):
        scheduled = {
            "id": key, "name": name, "type": "expense", "frequency": "once", "amount": 0,
            "startDate": DECEMBER, "accountId": "Old-cash", "categoryId": "Old-category",
        }
        records["scheduledItems"].append(scheduled)
        entry = {
            "entryKey": f"{key}__{DECEMBER}", "scheduledItemId": key, "payPeriodDate": DECEMBER,
            "plannedAmount": 0, "actualAmount": 0, "useActual": True, "validated": validated,
            "notes": "Synthetic Planner note",
        }
        if validated:
            entry["scheduledItemSnapshot"] = {**scheduled, "id": "different-source"}
        records["plannerEntries"].append(entry)
    records["appMetadata"][0]["plannerLastEntryMarker"] = {
        "plannerItemId": "dec-saving", "occurrenceId": DECEMBER, "cellKey": f"dec-saving__{DECEMBER}",
    }
    return records


def assert_active(page, start):
    table = period_table(page)
    header = table.locator('thead th[aria-current="date"]')
    expect(header).to_have_count(1 if start else 0)
    if not start:
        expect(table.locator(OUTLINE)).to_have_count(0)
        return
    expect(header.locator("time")).to_have_attribute("datetime", start)
    expect(header.locator('[title="Current pay period"]')).to_be_visible()
    misaligned = table.evaluate("""table => {
        const header = table.querySelector('[aria-current="date"]');
        const headerRect = header.getBoundingClientRect();
        const near = (left, right) => Math.abs(left - right) <= 0.75;
        return [...table.rows].flatMap(row => {
          const targets = row.querySelectorAll('.planner-current-period');
          const rowName = row.cells[0].textContent.trim();
          if (targets.length !== 1) return [{ rowName, targets: targets.length }];
          const cell = targets[0];
          const rect = cell.getBoundingClientRect();
          const style = getComputedStyle(cell);
          const outline = getComputedStyle(cell, '::after');
          const left = rect.left + parseFloat(style.borderLeftWidth) + parseFloat(outline.left);
          const aligned = outline.pointerEvents === 'none' && outline.borderLeftWidth === '2px' &&
            outline.borderRightWidth === '2px' && outline.top === '-1px' && outline.bottom === '-1px' &&
            near(left, headerRect.left) && near(parseFloat(outline.width), headerRect.width) &&
            (row.parentElement.tagName === 'THEAD' || style.backgroundImage !== 'none');
          return aligned ? [] : [{
            rowName, left, width: outline.width, expectedLeft: headerRect.left,
            expectedWidth: headerRect.width, top: outline.top, bottom: outline.bottom,
            border: outline.borderLeftWidth, tint: style.backgroundImage,
          }];
        });
    }""")
    assert not misaligned, f"the active outline should align through every regular and spanning cell: {misaligned}"


def assert_indicators(page):
    table = period_table(page)
    header = table.locator('thead th[aria-current="date"]')
    colours = header.evaluate("""cell => [getComputedStyle(cell).color, getComputedStyle(cell).backgroundColor]""")

    def luminance(color):
        values = (int(channel) / 255 for channel in color[4:-1].split(","))
        linear = [value / 12.92 if value <= 0.04045 else ((value + 0.055) / 1.055) ** 2.4
                  for value in values]
        return sum(channel * weight for channel, weight in zip(linear, (0.2126, 0.7152, 0.0722)))

    dark, light = sorted(map(luminance, colours))
    assert (light + 0.05) / (dark + 0.05) >= 4.5
    marked = table.locator("td.planner-last-entry-cell.planner-current-period")
    button = marked.get_by_role("button", name="Marked as Last Entry.", exact=False)
    expect(button).to_be_visible()
    assert marked.evaluate("(cell) => getComputedStyle(cell).boxShadow !== 'none'")
    expect(button.locator("svg.text-emerald-600")).to_be_visible()
    draft = table.get_by_role("row", name="Synthetic draft expense", exact=False).locator(
        "td.planner-current-period")
    expect(draft.locator("svg.text-amber-600")).to_be_visible()
    expect(draft.locator("svg.text-blue-600")).to_be_visible()
    expect(table.get_by_text("Source conflict. Excluded from totals.", exact=True)).to_be_visible()
    row_colours = [
        table.get_by_role("row", name=name, exact=False).first.evaluate(
            "row => getComputedStyle(row).backgroundColor")
        for name in ("dec-salary", "Synthetic draft expense", "dec-saving")
    ]
    assert len(set(row_colours)) == 3 and "rgba(0, 0, 0, 0)" not in row_colours
    button.focus()
    expect(button).to_be_focused()
    button.press("Enter")
    expect(page.get_by_role("heading", name="dec-saving", exact=True)).to_be_visible()
    page.get_by_role("button", name="Close", exact=True).click()


def screenshot_grid(page, path):
    grid = page.get_by_role("region", name=GRID)
    grid.locator("..").screenshot(path=path, animations="disabled")


def verify_calendar(env, screenshots):
    context, page = open_settings(
        *env, fixture(), timezone_id=ZONE, viewport={"width": 1440, "height": 1050},
        configure_clock=lambda page: page.clock.install(time=at_local(page, 2027, 1, 1)),
    )
    try:
        before = census(page)
        track_writes(page, across_reload=True)
        open_planner(page)
        assert_active(page, DECEMBER)
        header_height = period_table(page).locator("thead").bounding_box()["height"]
        if screenshots:
            screenshot_grid(page, screenshots / "after-desktop.png")
        assert_indicators(page)
        verify_balance(page, "Validated Chequing", DECEMBER, "$415.00")
        verify_balance(page, "Projected Savings", DECEMBER, "$218.00")
        select_year(page, 2027)
        assert_active(page, None)
        assert period_table(page).locator("thead").bounding_box()["height"] == header_height
        verify_balance(page, "Validated Chequing", JANUARY, "$535.00")
        verify_balance(page, "Projected Savings", JANUARY, "$203.00")
        select_year(page, 2025)
        expect(period_table(page)).to_have_count(0)
        select_year(page, 2026)
        assert_active(page, DECEMBER)
        select_year(page, 2027)

        page.clock.set_system_time(at_local(page, 2027, 1, 12, 23, 58))
        page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
        assert_active(page, None)
        page.clock.fast_forward(120_000)
        assert_active(page, JANUARY)
        select_year(page, 2026)
        assert_active(page, None)
        assert census(page) == before
        assert page.evaluate("window.storageWrites") == []
        page.reload(wait_until="domcontentloaded")
        open_planner(page)
        assert_active(page, JANUARY)
        assert census(page) == before
        assert page.evaluate("window.storageWrites") == []
        print("PASS FP-006 calendar: Jan 1 highlights Dec 30, midnight switches to Jan 13, indicators and balances preserved, zero writes", flush=True)

        page.get_by_role("button", name="Settings", exact=True).click()
        with page.expect_download() as download:
            page.get_by_role("button", name="Export Backup", exact=True).click()
        backup = json.loads(Path(download.value.path()).read_text(encoding="utf-8"))
        return backup, before
    finally:
        context.close()


def verify_layout(env, screenshots):
    context, page = open_settings(
        *env, fixture(), configure_clock=fixed_day(2027, 1, 1),
        timezone_id=ZONE, has_touch=True,
    )
    try:
        before = census(page)
        track_writes(page)
        open_planner(page)
        grid = page.get_by_role("region", name=GRID)
        for width in (375, 414, 1440):
            page.set_viewport_size({"width": width, "height": 740})
            page.get_by_role("button", name="Today", exact=True).click()
            page.wait_for_function("""() => {
                const grid = document.querySelector('[aria-label="Scrollable pay periods"]');
                const width = grid.querySelector('thead th').getBoundingClientRect().width;
                return width === (grid.clientWidth < 480 ? 144 : 224);
            }""")
            assert_active(page, DECEMBER)
            if width == 414 and screenshots:
                grid.evaluate("grid => { grid.scrollTop = 0; }")
                screenshot_grid(page, screenshots / "after-mobile.png")
            assert page.evaluate("document.documentElement.scrollWidth === window.innerWidth")
            assert grid.evaluate("""grid => {
              grid.scrollTop = 150;
              const header = grid.querySelector('th[aria-current="date"]').getBoundingClientRect();
              const item = grid.querySelector('thead th').getBoundingClientRect();
              const frame = grid.getBoundingClientRect();
              return grid.scrollTop > 0 && grid.scrollLeft > 0 &&
                Math.abs(header.top - frame.top) < 2 && Math.abs(item.left - frame.left) < 2;
            }""")
        assert census(page) == before
        assert page.evaluate("window.storageWrites") == []
        print("PASS FP-006 layout: 375px, 414px and desktop, no overflow, sticky edges and outline alignment on scroll", flush=True)
    finally:
        context.close()


def verify_cadence(env, frequency):
    records = fixture()
    start = date(2026, 1, 1)
    records["appSettings"][0].update(payPeriodAnchorDate=start.isoformat(), payFrequencyDays=frequency)
    records["plannerEntries"] = []
    records["appMetadata"][0]["plannerLastEntryMarker"] = None
    context, page = open_settings(
        *env, records, configure_clock=fixed_day(2025, 12, 31), timezone_id=ZONE,
    )
    try:
        before = census(page)
        track_writes(page)
        open_planner(page)
        select_year(page, 2026)
        assert_active(page, None)
        target = start + timedelta(days=8 * frequency)
        for offset in (-1, 0):
            today = target + timedelta(days=offset)
            fixed_day(today.year, today.month, today.day)(page)
            page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
            page.get_by_role("button", name="Today", exact=True).click()
            expected = target if offset == 0 else target - timedelta(days=frequency)
            assert_active(page, expected.isoformat())
        if frequency == 7:
            table = period_table(page)
            grid = page.get_by_role("region", name=GRID)
            assert int(table.get_attribute("aria-colcount")) > 49
            assert table.locator("thead time").count() < 24
            assert table.locator('thead th[aria-hidden="true"]').count() == 2
            grid.evaluate("grid => { grid.scrollLeft = grid.scrollWidth; }")
            assert_active(page, None)
            page.get_by_role("button", name="Today", exact=True).click()
            assert_active(page, target.isoformat())
        assert census(page) == before
        assert page.evaluate("window.storageWrites") == []
        print(f"PASS FP-006 {frequency}-day start/end boundaries, visibility resume, pre-anchor state and zero writes", flush=True)
    finally:
        context.close()


def verify_recovered(env, original):
    context, page = open_settings(*env, configure_clock=fixed_day(2027, 1, 1), timezone_id=ZONE)
    try:
        assert census(page) == original
        track_writes(page)
        open_planner(page)
        assert_active(page, DECEMBER)
        verify_balance(page, "Validated Chequing", DECEMBER, "$415.00")
        assert census(page) == original
        assert page.evaluate("window.storageWrites") == []
        print("PASS FP-006 recovery: exact 11-store backup and restore after reopening", flush=True)
    finally:
        context.close()


def capture_baseline(env, screenshots):
    for name, width, height in (("desktop", 1440, 1050), ("mobile", 414, 740)):
        context, page = open_settings(
            *env(name), fixture(), configure_clock=fixed_day(2027, 1, 1), timezone_id=ZONE,
            has_touch=name == "mobile",
        )
        try:
            open_planner(page)
            page.set_viewport_size({"width": width, "height": height})
            page.wait_for_function("""() => {
                const grid = document.querySelector('[aria-label="Scrollable pay periods"]');
                return grid.querySelector('thead th').getBoundingClientRect().width ===
                  (grid.clientWidth < 480 ? 144 : 224);
            }""")
            page.get_by_role("button", name="Today", exact=True).click()
            expect(period_table(page).locator("[aria-current]")).to_have_count(0)
            screenshot_grid(page, screenshots / f"before-{name}.png")
        finally:
            context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--chromium", default="/usr/bin/chromium")
    parser.add_argument("--screenshots", type=Path)
    parser.add_argument("--capture-baseline", action="store_true")
    args = parser.parse_args()
    build = Path(__file__).resolve().parents[2] / "dist"
    assert (build / "index.html").is_file(), "Run npm run build first"
    if args.screenshots:
        args.screenshots.mkdir(parents=True, exist_ok=True)
    if args.capture_baseline and not args.screenshots:
        parser.error("--capture-baseline requires --screenshots")

    with TemporaryDirectory(prefix="finpath-active-period-") as profiles, ThreadingHTTPServer(
        ("127.0.0.1", 0), partial(StaticHandler, directory=str(build)),
    ) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            origin = f"http://127.0.0.1:{server.server_port}"
            with sync_playwright() as playwright:
                def env(name):
                    return playwright.chromium, args.chromium, str(Path(profiles) / name), origin

                if args.capture_baseline:
                    capture_baseline(env, args.screenshots)
                    return
                backup, original = verify_calendar(env("desktop"), args.screenshots)
                verify_layout(env("layout"), args.screenshots)
                for frequency in (7, 14, 28, 30):
                    verify_cadence(env(f"cadence-{frequency}"), frequency)
                restore(*env("restore"), backup, original, "success")
                verify_recovered(env("restore"), original)
        finally:
            server.shutdown()


if __name__ == "__main__":
    main()
