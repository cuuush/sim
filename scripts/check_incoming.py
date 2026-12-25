"""Check incoming DMs for the whole fleet and a private group on a phone."""

import shutil

from playwright.sync_api import expect, sync_playwright

from check_ui import TIMEOUT, check_width, exercise, ready


def check_incoming(page):
    loc = page.locator

    def tap(selector):
        loc(selector).tap()

    tap("#swap")
    expect(loc("#editor")).to_have_class("glass incoming")
    expect(loc("#legend")).to_contain_text("Incoming DMs")
    tap("#swap")
    expect(loc("#editor")).not_to_have_class("glass incoming")
    tap("#swap")
    expect(loc("#incomingOpen")).to_be_enabled(timeout=TIMEOUT)
    expect(loc("#reachCard")).to_contain_text("499/499 arrived")
    check_width(page)
    tap("#incomingOpen")
    expect(loc("#incomingAreas")).to_contain_text("Back 40")
    expect(loc("#body")).to_contain_text("499 delivered")
    tap("#dialogHelp")
    expect(loc("#guideText")).to_contain_text("separate direct message")
    tap("#guideBack")
    loc("#incomingAreas summary").filter(has_text="Back 40").first.tap()
    loc("[data-incoming]").first.tap()
    expect(loc("#incomingHint")).to_contain_text("Node")
    tap("#incomingTry")
    ready(page)
    expect(loc("#modeName")).to_have_text("Direct")
    expect(loc("#friendText")).to_have_text("Node 001")
    tap("#path")
    expect(loc("#profile")).to_be_visible()
    tap("#close")
    tap("#swap")
    ready(page)
    expect(loc("#sourceText")).to_have_text("Node 001")
    tap("#recipient")
    tap('[data-send="group"]')
    tap("#sendNow")
    ready(page)
    tap("#swap")
    expect(loc("#incomingOpen")).to_be_enabled(timeout=TIMEOUT)
    tap("#incomingOpen")
    expect(loc("[data-incoming]")).to_have_count(4)
    check_width(page)
    loc("[data-incoming]").last.tap()
    expect(loc("#incomingTry")).to_be_visible()
    tap("#swap")
    expect(loc("#friendText")).to_have_text("Group of 5")
    expect(loc("#pulse")).to_be_visible()
    print("Inbound cancellation, all senders, area selection, chosen DM, link details, swap and groups passed")


if __name__ == "__main__":
    expect.set_options(timeout=15_000)
    with sync_playwright() as playwright:
        chromium = shutil.which("chromium") or shutil.which("chromium-browser")
        browser = playwright.chromium.launch(executable_path=chromium, args=["--disable-dev-shm-usage"])
        exercise(browser, check_incoming, 320, 640)
        browser.close()
