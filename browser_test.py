"""Optional end-to-end checks. Playwright serves a single document from memory."""

import json
import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parent
SOURCE = (ROOT / "index.html").read_bytes()
URL = "https://schedule.test/"


def run(browser, engine, locale):
    errors = []
    context = browser.new_context(
        locale=locale,
        viewport={"width": 1280, "height": 940},
        color_scheme="dark" if locale == "zh-CN" else "light",
        offline=engine == "chromium",
        accept_downloads=True,
    )

    def serve(r):
        if r.request.url.split("#")[0] == URL:
            r.fulfill(content_type="text/html;charset=utf-8", body=SOURCE)
        else:
            errors.append(r.request.url[:90])
            r.abort()

    context.route("**/*", serve)
    page = context.new_page()
    page.set_default_timeout(7000)
    page.on("pageerror", lambda e: errors.append(str(e)[:100]))
    page.on(
        "console", lambda m: errors.append(m.text[:120]) if m.type == "error" else None
    )
    page.goto(URL)
    g = page.locator
    zh = locale == "zh-CN"

    def click(s):
        g(s).first.click()

    def close():
        page.keyboard.press("Escape")
        expect(g("dialog[open]")).to_have_count(0)

    def download(s, name):
        with page.expect_download() as pending:
            click(s)
        f = pending.value
        assert f.suggested_filename == name
        return f.path().read_bytes()

    def send(name, data):
        g("#file").set_input_files(
            {
                "name": name,
                "buffer": data,
                "mimeType": "text/calendar"
                if name.endswith(".ics")
                else "application/json",
            }
        )

    def size(w):
        page.set_viewport_size({"width": w, "height": 840})
        page.evaluate(
            "new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok)))"
        )
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"), w
        if g("dialog[open]").count():
            assert g("dialog[open]").evaluate(
                "d=>d.scrollWidth<=d.clientWidth+1 && d.querySelector('.dbody').scrollWidth<=d.querySelector('.dbody').clientWidth+1"
            )

    expect(g("#title")).to_contain_text("38")
    if zh:
        expect(g("html")).to_have_attribute("lang", "zh-CN")
    expect(g("#timeline tbody tr")).to_have_count(3)
    expect(
        g("#timeline tr:first-child td.missed, #timeline tbody tr:first-child .missed")
    ).to_have_count(3)
    expect(g("tbody tr:last-child .shifted")).to_have_count(3)
    expect(g("tbody tr:nth-child(2) .shifted")).to_have_count(34)
    expect(g("#trade")).to_contain_text("31")
    expect(g("#clocks")).to_contain_text("14:00–14:45")
    expect(g("#clocks")).to_contain_text("UTC+05:45")
    expect(g("#changes .change")).to_have_count(2)
    expect(g("#overview")).to_be_hidden()
    click("#lang")
    expect(g("html")).to_have_attribute("lang", "en" if zh else "zh-CN")
    click("#lang")
    # Roving focus follows the selected date and plan.
    g("td .tile[tabindex='0']").focus()
    page.keyboard.press("End")
    expect(g("#duration")).to_contain_text("2027-11-15")
    page.keyboard.press("ArrowUp")
    expect(g("#cap")).to_have_value("1")
    expect(g("#title")).to_contain_text("34")
    page.keyboard.press("ArrowLeft")
    expect(g("#duration")).to_contain_text("2027-11-08")
    page.keyboard.press("ArrowUp")
    expect(g("#calendar")).to_be_disabled()
    g("#cap").select_option("2")
    expect(g("#timeline tbody tr")).to_have_count(4)
    g("#cap").select_option("auto")
    click("#changes .change")
    expect(g("#weekTitle")).to_be_focused()
    expect(g("#duration")).to_contain_text("2027-03-15")
    click("#pin")
    expect(g("#calendar")).to_be_disabled()
    expect(g("#pin")).to_have_attribute("aria-pressed", "true")
    click("#pin")
    click("#jump")
    click("#jump")
    expect(g("#duration")).to_contain_text("2027-11-01")
    click("#next")
    click("#prev")
    expect(g("#duration")).to_contain_text("2027-11-01")
    spec = download("#save", "weekly-settings.json")
    assert json.loads(spec) == json.loads((ROOT / "examples/season.json").read_bytes())
    report = download("#list", "weekly-review.md").decode("utf8")
    assert report.count("- [ ]") == 3 and "2027-11-01" in report
    previous = set()
    for _ in range(2):
        click("#calendar")
        calendar = download("#content button", "weekly-preview.ics")
        rows = calendar.split(b"\r\n")
        assert (
            rows.count(b"BEGIN:VEVENT") == 38
            and rows.count(b"TRANSP:TRANSPARENT") == 38
        )
        assert b"DTSTART:20270315T140000Z" in rows and b"DTEND:20271101T144500Z" in rows
        assert not any(k in calendar for k in [b"ATTENDEE", b"ORGANIZER", b"London"])
        ids = {row for row in rows if row.startswith(b"UID:")}
        assert len(ids) == 38
        assert not ids.intersection(previous)
        previous = ids
    for width in [900, 681, 440, 390, 360, 320]:
        size(width)
    expect(g("#overview")).to_be_visible()
    g("#seek").focus()
    page.keyboard.press("Home")
    expect(g("#duration")).to_contain_text("2027-03-01")
    page.keyboard.press("End")
    expect(g("#duration")).to_contain_text("2027-11-15")
    assert g("#scroll").evaluate("s=>s.scrollLeft>500")
    click("#guide")
    size(320)
    close()
    click("#edit")
    size(320)
    g("#at").fill("24:00")
    click("#apply")
    expect(g("#error")).to_be_visible()
    g("#at").fill("09:00")
    click("#add")
    size(320)
    expect(g("#rows fieldset")).to_have_count(4)
    g("#rows fieldset:last-child input.zone").fill("not/private")
    click("#apply")
    expect(g("#error")).to_contain_text("IANA")
    assert "not/private" not in g("#error").inner_text()
    click("#rows fieldset:last-child .remove")
    g("#rows fieldset:nth-child(2) .open").fill("13:00")
    click("#apply")
    expect(g("#title")).to_contain_text("照常" if zh else "Keep all")
    assert "13:00" in download("#save", "weekly-settings.json").decode("utf8")
    click("#open")
    send("x.json", b"\xff")
    expect(g("#content .warn")).not_to_be_empty()
    send("private.ics", calendar)
    expect(g("#content .warn")).not_to_be_empty()
    expect(g("#editor")).not_to_be_visible()
    send("weekly.ics", (ROOT / "examples/weekly.ics").read_bytes())
    expect(g("#editor")).to_be_visible()
    expect(g("#importNote")).not_to_be_empty()
    expect(g("#rows fieldset")).to_have_count(1)
    expect(g("#rows .zone")).to_have_value("America/New_York")
    assert "Studio rehearsal" not in g("#editor").inner_text()
    click("#cancel")
    # Discard the pending edit, then reload the original settings.
    expect(g("#title")).to_contain_text("照常" if zh else "Keep all")
    click("#open")
    send("local.json", spec)
    expect(g("#rows fieldset")).to_have_count(3)
    click("#apply")
    expect(g("#trade")).to_contain_text("31")
    size(1280)
    click("#pin")
    click("#edit")
    g("#weeks").fill("1")
    click("#apply")
    expect(g("#error")).to_be_visible()
    click("#locks button")
    click("#apply")
    expect(g("#clocks .place")).to_have_count(3)
    expect(g("#next")).to_be_disabled()
    expect(g("#jump")).to_be_disabled()
    click("#reset")
    click("#content button")
    expect(g("#title")).to_contain_text("38")
    click("#open")
    send("sundays.json", (ROOT / "examples/sundays.json").read_bytes())
    expect(g("#weeks")).to_have_value("4")
    click("#apply")
    click("#open")
    send("changes.json", (ROOT / "examples/changes.json").read_bytes())
    expect(g("#locks button")).to_have_count(2)
    expect(g("#locks")).to_contain_text("2026-12-13")
    click("#apply")
    expect(g("#calendar")).to_be_disabled()
    assert json.loads(download("#save", "weekly-settings.json"))["fixed"] == [
        "2026-12-13",
        "2026-12-20",
    ]
    page.goto(URL + "#one-zh")
    page.reload()
    expect(g("#title")).to_contain_text("34")
    expect(g("#duration")).to_contain_text("2027-06-07")
    expect(g("html")).to_have_attribute("lang", "zh-CN")
    assert page.evaluate("localStorage.length + sessionStorage.length") == 0
    assert not errors, errors
    context.close()
    print(
        engine,
        locale,
        "OK · dates, keyboard, mobile, locks, files and exports",
        flush=True,
    )


if __name__ == "__main__":
    name = os.getenv("ENGINE", "chromium")
    with sync_playwright() as pw:
        browser = getattr(pw, name).launch(
            executable_path=os.getenv(name.upper() + "_PATH") or None
        )
        for lang in ("en-US", "zh-CN"):
            run(browser, name, lang)
        browser.close()
