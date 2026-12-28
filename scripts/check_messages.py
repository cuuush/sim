"""Check hourly demand, mix, short texts and a DM-only run on a phone."""
from pathlib import Path
import shutil
from playwright.sync_api import expect, sync_playwright

from check_ui import exercise, check_width, ready, TIMEOUT


def check(page):
    el = page.locator
    def saved():
        return page.evaluate("JSON.parse(localStorage.getItem('forest-mesh.current.v1')).settings")

    def mix():
        return [int(el("#share-" + kind).input_value()) for kind in ("public", "group", "dm")]

    def screenshot(name):
        page.screenshot(path=Path(__file__).parents[1] / "out/raw" / ("messages-" + name + ".png"))

    if el("#sheet").get_attribute("aria-expanded") == "false":
        el("#sheet").tap()
    el("#advanced").tap()
    el("#messageSettings summary").tap()
    expect(el("[name=squadShare]")).to_have_value("100")
    expect(el("[name=variedSquads]")).to_be_checked()
    expect(el("#hourlyTotal")).to_have_value("400")
    expect(el("#messageCadence")).to_contain_text("75 min")
    assert mix() == [31, 50, 19]
    assert el(".message-split small").all_text_contents() == ["125/h", "200/h", "75/h"]
    screenshot("baseline")
    el("#quickMessages").tap()
    assert mix() == [10, 60, 30]
    expect(el("#shortTexts")).to_be_checked()
    expect(el("#hourlyTotal")).to_have_value("150")
    assert el(".message-split small").all_text_contents() == ["15/h", "90/h", "45/h"]
    for width in (320, 393, 768):
        page.set_viewport_size({"width": width, "height": 780})
        check_width(page)
        screenshot(str(width))
    page.set_viewport_size({"width": 393, "height": 852})
    el("#hourlyTotal").fill("1250")
    el("#hourlyTotal").press("Tab")
    expect(el("#stress-traffic")).to_have_value("1250")
    el("#stress-traffic").fill("200")
    expect(el("#stress-traffic")).to_have_attribute("max", "2000")
    el("#share-public").fill("20")
    el("#share-dm").fill("55")
    assert mix() == [20, 25, 55]
    el("#tuning .accent").tap()
    ready(page)
    assert saved()["messagesPerHour"] == 200
    assert saved()["textMix"] == {"public": 20, "group": 25, "dm": 55}
    el("#loadTest").tap()
    el(".live-settings").tap(timeout=TIMEOUT)
    expect(el("#stress-radio")).to_contain_text("Group example · 32 B")
    expect(el("#stress-radio")).to_contain_text("DM example · 44 B")
    el("#watchTraffic").tap()
    el(".live-mix").tap()
    el(".live-mesh").tap()
    el(".live-tune").tap()
    expect(el(".live-exact")).to_have_value("200")
    expect(el('[data-share="dm"]')).to_have_value("55")
    el('[data-share="dm"]').fill("100")
    el(".live-exact").fill("24000")
    el(".live-speed").select_option("4")
    expect(el(".live-state")).to_have_text("Live", timeout=TIMEOUT)
    expect(el('[data-type="dm"]')).not_to_have_text("0", timeout=TIMEOUT)
    assert saved()["textMix"] == {"public": 0, "group": 0, "dm": 100}
    assert saved()["messagesPerHour"] == 24000
    check_width(page)
    el(".live-stop").tap()
    el("#loadTest").tap()
    ready(page)
    assert saved()["messagesPerHour"] == 0
    assert saved()["textMix"] == {"public": 0, "group": 0, "dm": 100}
    print("PASS baseline, check-ins, live custom rate and split, DM-only traffic and persistence")


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"), args=["--disable-dev-shm-usage"])
        exercise(browser, check, 393, 852)
        browser.close()
