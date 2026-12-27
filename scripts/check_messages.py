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

    el("#loadTest").tap()
    el(".live-settings").tap(timeout=TIMEOUT)
    expect(el("#hourlyTotal")).to_have_value("330")
    expect(el("#messageCadence")).to_contain_text("91 min")
    assert mix() == [38, 39, 23]
    assert el(".message-split small").all_text_contents() == ["125/h", "130/h", "75/h"]
    screenshot("baseline")
    el("#quickMessages").tap()
    assert mix() == [10, 60, 30]
    expect(el("#shortTexts")).to_be_checked()
    expect(el("#hourlyTotal")).to_have_value("150")
    assert el(".message-split small").all_text_contents() == ["15/h", "90/h", "45/h"]
    assert saved()["messagesPerHour"] == 150
    expect(el("#stress-radio")).to_contain_text("Group example · 32 B")
    expect(el("#stress-radio")).to_contain_text("DM example · 44 B")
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
    assert mix() == [20, 25, 55] and saved()["messagesPerHour"] == 200
    assert saved()["textMix"] == {"public": 20, "group": 25, "dm": 55}
    el("#watchTraffic").tap()
    el("#loadModes button").last.tap()
    el(".live-settings").tap(timeout=TIMEOUT)
    el("#share-dm").fill("100")
    assert mix() == [0, 0, 100]
    expect(el("#stress-summary")).to_contain_text("DM delivery", timeout=TIMEOUT)
    el("#watchTraffic").tap()
    el("#runHistory").tap(timeout=TIMEOUT)
    expect(el("#body")).to_contain_text("Direct messages")
    expect(el("#body")).to_contain_text("100% DM")
    check_width(page)
    el("#close").tap()
    el("#loadTest").tap()
    ready(page)
    assert saved()["textMix"] == {"public": 20, "group": 25, "dm": 55}
    print("PASS baseline, check-ins, custom rate and split, 100% DM results, Live and Timed isolation")


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"), args=["--disable-dev-shm-usage"])
        exercise(browser, check, 393, 852)
        browser.close()
