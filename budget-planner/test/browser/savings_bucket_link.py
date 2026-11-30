"""Exercise the bucket account selector and guarded saves using synthetic databases."""

import argparse
from copy import deepcopy
from functools import partial
from http.server import ThreadingHTTPServer
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread

from playwright.sync_api import expect, sync_playwright

from account_reference_diagnostics import navigate, reference_details
from atomic_import import DB, StaticHandler, show_settings
from continuous_planner import ZONE, track_writes
from full_backup import census, open_settings, restore
from historical_integrity import encoded_fields, open_planner, select_year
from year_navigation import DECEMBER, JANUARY, fixed_day, ledger_records, verify_balance, verify_reports


BUCKET = "Old-bucket"
SAVINGS = "Old-bank"
OTHER_SAVINGS = "custom-savings-9a75"


def fixture():
    records = ledger_records()
    records["savingsBuckets"][0]["linkedAccountId"] = "acct-savings"
    records["manualAdjustments"].append({
        "id": "unrelated-adjustment", "accountId": "missing-account", "amount": -5,
        "date": JANUARY, "payPeriodDate": JANUARY,
    })
    records["plannerEntries"].append({
        "entryKey": f"missing-source__{DECEMBER}", "scheduledItemId": "missing-source",
        "payPeriodDate": DECEMBER, "validated": True, "useActual": False, "plannedAmount": 900,
    })
    return records


def open_fixture(env, records=None, **options):
    return open_settings(*env, records, timezone_id=ZONE, configure_clock=fixed_day(2027, 1, 14), **options)


def bucket_page(page):
    navigate(page, "Manage")
    page.get_by_role("button", name="Open Savings Buckets", exact=True).click()
    expect(page.get_by_role("button", name="Add Bucket", exact=True)).to_be_visible()


def click_edit(page, name):
    table = page.get_by_role("heading", name="Bucket Projection", exact=True).locator("xpath=../..")
    table.get_by_role("row").filter(has_text=name).get_by_role("button", name="Edit", exact=True).click()


def edit_existing(page, name="Old bucket"):
    click_edit(page, name)
    dialog = page.get_by_role("dialog", name=name, exact=True)
    expect(dialog).to_be_visible()
    return dialog


def selector(dialog):
    return dialog.get_by_role("combobox", name="Linked savings account", exact=True)


def save(dialog):
    dialog.get_by_role("button", name="Save Bucket", exact=True).click()


def confirm(dialog, account=SAVINGS):
    selector(dialog).select_option(account)
    dialog.get_by_role("checkbox", name="Confirm replacing the linked savings account").check()


def reference_warnings(page, expected):
    details = reference_details(page)
    expect(details.locator(":scope > ul > li")).to_have_count(expected)
    expect(details.get_by_text("Manual adjustment · Unnamed record", exact=True)).to_be_visible()
    expect(details.get_by_text("Bucket linked account could not be found.", exact=True)).to_have_count(
        1 if expected == 3 else 0)
    for label in ("Orphaned Planner entries", "Validated orphaned Planner entries"):
        expect(page.get_by_text(label, exact=True).locator("..").locator("dd")).to_have_text("1")


def assert_changed_link_only(before, after):
    expected = deepcopy(before)
    row = next(value for key, value in expected["stores"]["savingsBuckets"]["rows"] if key == ["scalar", BUCKET])
    link = next(field for field in row[1] if field[0] == "linkedAccountId")
    assert link[1] == ["scalar", "acct-savings"]
    link[1] = ["scalar", SAVINGS]
    assert after == expected


def creation(env, count):
    records = fixture()
    if count == 0:
        records["accounts"][1]["active"] = False
    if count == 2:
        records["accounts"].append({
            "id": OTHER_SAVINGS, "name": records["accounts"][1]["name"], "type": "savings", "startingBalance": 0,
        })
    context, page = open_fixture(env, records)
    try:
        before = census(page)
        track_writes(page)
        bucket_page(page)
        page.get_by_role("button", name="Add Bucket", exact=True).click()
        dialog = page.get_by_role("dialog", name="New Savings Bucket")
        dialog.get_by_role("textbox", name="Bucket name").fill("Synthetic new bucket")
        expect(selector(dialog)).to_have_value("")
        assert len(selector(dialog).get_by_role("option").all()) == count + 1
        if count == 0:
            expect(dialog.get_by_text("Add or activate a Savings account", exact=False)).to_be_visible()
            expect(dialog.get_by_role("button", name="Save Bucket")).to_be_disabled()
            dialog.get_by_role("button", name="Close", exact=True).click()
            assert census(page) == before and page.evaluate("window.storageWrites") == []
        else:
            save(dialog)
            expect(dialog.get_by_role("alert")).to_have_text("Choose an active Savings account.")
            assert census(page) == before and page.evaluate("window.storageWrites") == []
            if count == 2:
                expect(selector(dialog).get_by_role("option", name=f"Old Savings ({OTHER_SAVINGS})")).to_have_count(1)
            expected = SAVINGS if count == 1 else OTHER_SAVINGS
            selector(dialog).focus()
            selector(dialog).press("End")
            expect(selector(dialog)).to_have_value(expected)
            save(dialog)
            expect(dialog).to_have_count(0)
            after = census(page)
            for store, state in before["stores"].items():
                if store != "savingsBuckets":
                    assert after["stores"][store] == state
            added, = [key for key, _ in after["stores"]["savingsBuckets"]["rows"]
                      if key not in [old for old, _ in before["stores"]["savingsBuckets"]["rows"]]]
            assert encoded_fields(after, "savingsBuckets", added[1])["linkedAccountId"] == ["scalar", expected]
        print(f"PASS Issue #11 creation with {count} eligible savings accounts, explicit selection and original account IDs", flush=True)
    finally:
        context.close()


def verify_replacement(env):
    context, page = open_fixture(env, fixture())
    try:
        before = census(page)
        track_writes(page, across_reload=True)
        reference_warnings(page, 3)
        bucket_page(page)
        dialog = edit_existing(page)
        expect(dialog.get_by_text("The linked account could not be found.")).to_be_visible()
        confirm(dialog)
        dialog.get_by_role("button", name="Close", exact=True).click()
        assert census(page) == before and page.evaluate("window.storageWrites") == []

        dialog = edit_existing(page)
        selector(dialog).select_option(SAVINGS)
        save(dialog)
        expect(dialog.get_by_role("alert")).to_have_text("Confirm the linked savings account replacement before saving.")
        assert census(page) == before and page.evaluate("window.storageWrites") == []
        confirm(dialog)
        save(dialog)
        expect(dialog).to_have_count(0)
        after = census(page)
        assert_changed_link_only(before, after)
        navigate(page, "Settings")
        reference_warnings(page, 1)
        page.reload(wait_until="domcontentloaded")
        open_planner(page)
        for year, day, amounts in (
            (2026, DECEMBER, ("$415.00", "$415.00", "$218.00")),
            (2027, JANUARY, ("$535.00", "$535.00", "$203.00")),
        ):
            select_year(page, year)
            for label, amount in zip(("Projected Chequing", "Validated Chequing", "Projected Savings"), amounts):
                verify_balance(page, label, day, amount)
        verify_reports(page)
        dialog = edit_existing(page)
        expect(selector(dialog)).to_have_value(SAVINGS)
        expect(dialog.get_by_text("Current link · Old Savings", exact=True)).to_be_visible()
        dialog.get_by_role("button", name="Close", exact=True).click()
        assert census(page) == after and page.evaluate("window.storageWrites") == []
        navigate(page, "Settings")
        with page.expect_download() as capture:
            page.get_by_role("button", name="Export Backup", exact=True).click()
        backup = json.loads(Path(capture.value.path()).read_text(encoding="utf-8"))
        assert backup["formatVersion"] == 1 and backup["databaseVersion"] == 9
        print("PASS Issue #11 cancel and confirmation, only the linked ID changed, warnings clear selectively, and cross-year balances remain exact", flush=True)
        return backup, after
    finally:
        context.close()


def stale_and_failed_saves(env):
    context, page = open_fixture(env, fixture())
    origin = env[-1]
    try:
        other = context.new_page()
        fixed_day(2027, 1, 14)(other)
        show_settings(other, origin)
        bucket_page(page)
        bucket_page(other)
        stale = edit_existing(page)
        confirm(stale)
        current = edit_existing(other)
        expect(selector(current)).to_have_value("")
        current.get_by_role("textbox", name="Notes", exact=True).fill("Synthetic concurrent note")
        save(current)
        expect(current).to_have_count(0)
        revised = census(other)
        fields = encoded_fields(revised, "savingsBuckets", BUCKET)
        assert fields["linkedAccountId"] == ["scalar", "acct-savings"]
        assert fields["notes"] == ["scalar", "Synthetic concurrent note"]
        save(stale)
        expect(stale.get_by_role("alert")).to_contain_text("This bucket changed in another view.")
        assert census(page) == revised
        stale.get_by_role("button", name="Close", exact=True).click()
        editor = edit_existing(page)
        expect(editor.get_by_role("textbox", name="Notes", exact=True)).to_have_value("Synthetic concurrent note")
        confirm(editor)

        page.evaluate("""() => {
          const put = IDBObjectStore.prototype.put;
          IDBObjectStore.prototype.put = function (value) {
            const request = put.call(this, value);
            if (this.name === 'savingsBuckets') this.add(value);
            return request;
          };
        }""")
        save(editor)
        expect(editor.get_by_role("alert")).to_have_text("Could not save the savings bucket. Try again.")
        assert census(page) == revised

        other.evaluate("""async ({ dbName, accountId }) => {
          const db = await new Promise((resolve, reject) => {
            const open = indexedDB.open(dbName);
            open.onsuccess = () => resolve(open.result);
            open.onerror = () => reject(open.error);
          });
          await new Promise((resolve, reject) => {
            const tx = db.transaction('accounts', 'readwrite');
            const store = tx.objectStore('accounts');
            const request = store.get(accountId);
            request.onsuccess = () => store.put({ ...request.result, active: false });
            tx.oncomplete = resolve;
            tx.onabort = () => reject(tx.error);
          });
          db.close();
        }""", {"dbName": DB, "accountId": SAVINGS})
        archived = census(other)
        save(editor)
        expect(editor.get_by_role("alert")).to_contain_text("The selected account is unavailable.")
        assert census(page) == archived
        print("PASS Issue #11 two-tab stale bucket and archived account rejection, unrelated notes keep the broken link, and native write abort preserves all stores", flush=True)
    finally:
        context.close()


def mobile_or_preview(env, *, baseline, mobile, screenshots):
    records = fixture()
    records["accounts"].append({
        "id": "archived-savings", "name": "Synthetic archived savings", "type": "savings",
        "active": False, "startingBalance": 0,
    })
    records["savingsBuckets"].extend([
        {"id": "archived", "name": "Synthetic archived link", "linkedAccountId": "archived-savings", "startingAmount": 0},
        {"id": "wrong-type", "name": "Synthetic wrong type link", "linkedAccountId": "Old-cash", "startingAmount": 0},
    ])
    context, page = open_fixture(env, records, has_touch=mobile)
    try:
        page.set_viewport_size({"width": 375 if mobile else 1400, "height": 850 if mobile else 1000})
        before = census(page)
        track_writes(page)
        bucket_page(page)
        if baseline:
            click_edit(page, "Old bucket")
            dialog = page.get_by_role("heading", name="Old bucket", exact=True).locator("xpath=../../..")
            expect(dialog).to_be_visible()
            expect(dialog.get_by_role("combobox", name="Linked savings account")).to_have_count(0)
        else:
            for name, status in (
                ("Synthetic archived link", "The linked savings account is inactive or archived."),
                ("Synthetic wrong type link", "The linked account is not a Savings account."),
            ):
                dialog = edit_existing(page, name)
                expect(dialog.get_by_text(status, exact=True)).to_be_visible()
                expect(selector(dialog)).to_have_value("")
                expect(selector(dialog).get_by_role("option")).to_have_count(2)
                dialog.get_by_role("button", name="Close", exact=True).click()
            dialog = edit_existing(page)
            confirm(dialog)
            assert dialog.evaluate("node => node.scrollWidth === node.clientWidth")
        if screenshots:
            mode = "before" if baseline else "after"
            device = "mobile" if mobile else "desktop"
            dialog.screenshot(path=screenshots / f"{mode}-{device}.png", animations="disabled")
        dialog.get_by_role("button", name="Close", exact=True).click()
        assert census(page) == before and page.evaluate("window.storageWrites") == []
        if not baseline and mobile:
            print("PASS Issue #11 375px touch layout, distinct archived and wrong-type links, and cancel with zero writes", flush=True)
    finally:
        context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--chromium", default="/usr/bin/chromium")
    parser.add_argument("--build", type=Path, default=Path(__file__).resolve().parents[2] / "dist")
    parser.add_argument("--screenshots", type=Path)
    parser.add_argument("--capture-baseline", action="store_true")
    args = parser.parse_args()
    assert (args.build / "index.html").is_file(), "Run npm run build first"
    if args.screenshots:
        args.screenshots.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix="finpath-savings-link-") as profiles, ThreadingHTTPServer(
        ("127.0.0.1", 0), partial(StaticHandler, directory=str(args.build)),
    ) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as playwright:
                def env(name):
                    return playwright.chromium, args.chromium, str(Path(profiles) / name), f"http://127.0.0.1:{server.server_port}"

                if not args.capture_baseline:
                    for count in (0, 1, 2):
                        creation(env(f"create-{count}"), count)
                    backup, after = verify_replacement(env("replacement"))
                    stale_and_failed_saves(env("stale"))
                    restore(*env("complete"), backup, after, "success")
                if args.screenshots:
                    mobile_or_preview(env("desktop"), baseline=args.capture_baseline, mobile=False, screenshots=args.screenshots)
                mobile_or_preview(env("mobile"), baseline=args.capture_baseline, mobile=True, screenshots=args.screenshots)
        finally:
            server.shutdown()


if __name__ == "__main__":
    main()
