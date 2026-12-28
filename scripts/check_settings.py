"""Check local settings on a 320 px phone using scripts/check_ui.py's local server."""

import shutil

from playwright.sync_api import expect, sync_playwright

from check_ui import URL, check_width, exercise, ready


def settings(page):
    def tap(selector):
        page.locator(selector).tap()

    def open_panel():
        if page.locator("#sheet").get_attribute("aria-expanded") == "false":
            tap("#sheet")

    def current():
        return page.evaluate("JSON.parse(localStorage.getItem('forest-mesh.current.v1'))")

    def visit(query=""):
        page.goto(URL + query)
        page.wait_for_function("() => !document.querySelector('#panel').inert && document.querySelector('#preset').value")

    page.on("dialog", lambda dialog: dialog.accept())
    open_panel()
    check_width(page)
    expect(page.locator("#preset")).to_have_value("MediumTurbo")
    page.select_option("#preset", "MediumFast")
    page.fill("#hops", "6")
    page.fill("#users", "32")
    tap("#people")
    expect(page.locator("#casePopulation input")).to_have_count(1)
    page.fill("#casePopulation input", "10000")
    tap("#casePopulation .accent")
    tap("#carry")
    page.fill("#carry-pack", "100")
    tap("#carryForm .accent")
    tap("#advanced")
    expect(page.locator("#dialogTitle")).to_have_text("Advanced settings")
    expect(page.locator("#tuning [name=users]")).to_have_count(0)
    changes = {"handheld": 1.37, "beaconSeed": 74,
               "forest": 1.8, "x1Idle": 12.32, "occupancy": 25}
    for key, value in changes.items():
        page.fill(f"#tuning [name={key}]", str(value))
    tap("#messageSettings summary")
    tap("#quickMessages")
    page.fill("#stress-traffic", "70")
    page.fill("#share-public", "15")
    page.fill("#share-group", "65")
    expect(page.locator("#share-dm")).to_have_value("20")
    check_width(page)
    tap("#tuning [name=telemetry]")
    tap("#tuning .accent")
    ready(page)
    open_panel()
    tap("#campReport")
    page.fill("#localMast", "5.4")
    page.wait_for_selector("#localMast")
    tap("#close")
    initial = current()
    assert initial["settings"]["messagesPerHour"] == 70
    assert initial["settings"]["carryMix"] == {"clip": 0, "pack": 100, "pocket": 0}
    assert initial["settings"]["textMix"] == {"public": 15, "group": 65, "dm": 20}
    assert initial["settings"]["shortTexts"]
    assert any(x.get("radioHeight") == 5.4 for x in initial["camp"])

    tap("#savedPresets")
    name = "<img src=x onerror=alert(1)>" + "w" * 20
    page.fill("#presetName", name)
    tap("#savePreset .accent")
    expect(page.locator("#presetNotice")).to_contain_text("Saved")
    expect(page.locator(".preset-item b")).to_have_text(name)
    expect(page.locator(".preset-item img")).to_have_count(0)
    check_width(page)

    page.reload()
    ready(page)
    open_panel()
    expect(page.locator("#preset")).to_have_value("MediumFast")
    expect(page.locator("#hops")).to_have_value("6")
    expect(page.locator("#users")).to_have_value("32")
    expect(page.locator("#peopleVal")).to_have_text("10,000")
    expect(page.locator("#carryVal")).to_have_text("0%")
    tap("#advanced")
    for key, value in changes.items():
        expect(page.locator(f"#tuning [name={key}]")).to_have_value(str(value))
    expect(page.locator("#tuning [name=telemetry]")).to_be_checked()
    tap("#messageSettings summary")
    expect(page.locator("#hourlyTotal")).to_have_value("70")
    expect(page.locator("#share-group")).to_have_value("65")
    expect(page.locator("#share-dm")).to_have_value("20")
    expect(page.locator("#shortTexts")).to_be_checked()
    tap("#close")
    tap("#campReport")
    expect(page.locator("#localMast")).to_have_value("5.4")
    tap("#close")

    page.select_option("#preset", "LongFast")
    tap("#savedPresets")
    tap(".preset-item button:first-of-type")
    expect(page.locator("#preset")).to_have_value("MediumFast")
    assert current() == initial
    for query in ("?source=461&inspect=145", "?scenario=day"):
        visit(query)
        expect(page.locator("#preset")).to_have_value("MediumTurbo")
        assert current() == initial
    visit()
    expect(page.locator("#preset")).to_have_value("MediumFast")
    tap("#reset")
    tap("#confirmReset")
    assert current() is None
    expect(page.locator("#preset")).to_have_value("MediumTurbo")
    open_panel()
    tap("#savedPresets")
    tap(".preset-item button:last-of-type")
    expect(page.locator(".preset-item")).to_have_count(0)

    page.add_init_script("Object.defineProperty(window, 'localStorage', {get: () => {throw Error('Storage blocked')}})")
    visit()
    open_panel()
    page.select_option("#preset", "LongFast")
    tap("#savedPresets")
    page.fill("#presetName", "Disabled")
    tap("#savePreset .accent")
    expect(page.locator("#presetNotice")).to_contain_text("storage")
    check_width(page)


if __name__ == "__main__":
    with sync_playwright() as playwright:
        chromium = shutil.which("chromium") or shutil.which("chromium-browser")
        browser = playwright.chromium.launch(executable_path=chromium, args=["--disable-dev-shm-usage"])
        exercise(browser, settings, 320, 680)
        browser.close()
        print("Mobile reload, settings, camp height, preset controls, shared examples and blocked storage passed.")
