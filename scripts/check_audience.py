"""Exercise recipient selection on the phone layout. See check_ui.py for local server setup."""

import shutil

from playwright.sync_api import expect, sync_playwright

from check_ui import check_width, exercise, ready


def audience(page):
    def tap(selector):
        page.locator(selector).tap()

    def on_map(x, y):
        page.touchscreen.tap(x, y)

    def chosen(mode, label):
        expect(page.locator("#dialog")).to_be_hidden()
        expect(page.locator("#mapPick")).to_be_hidden()
        expect(page.locator("#modeName")).to_have_text(mode)
        expect(page.locator("#friendText")).to_have_text(label)
        ready(page)
        check_width(page)

    # Default layout at 393 x 852. The pole in Higher Love and a handheld
    # in GA are on opposite sides of the camp-vs-handheld selection rule.
    pole = (157, 323)
    handheld = (74, 469)
    tap("#recipient")
    expect(page.locator(".composer select")).to_have_count(0)
    expect(page.locator("#sendModes button")).to_have_text(["Everyone", "Group", "Direct"])
    tap("[data-send=one]")
    expect(page.locator("#mapPick")).to_be_visible()
    expect(page.locator("#dialog")).to_be_hidden()
    on_map(160, 180)
    expect(page.locator("#mapPickPrompt")).to_contain_text("different radio")
    on_map(*pole)
    chosen("Direct", "Beacon 3")

    tap("#recipient")
    expect(page.locator("#wantAck")).to_be_checked()
    tap("[data-route=trace]")
    tap("#dialogHelp")
    expect(page.locator("#dialogGuide")).to_contain_text("acknowledgment")
    tap("#guideBack")
    expect(page.locator("[data-route=trace]")).to_have_attribute("aria-pressed", "true")
    tap("#sendNow")
    chosen("Direct", "Beacon 3")
    tap("#recipient")
    expect(page.locator("[data-route=trace]")).to_have_attribute("aria-pressed", "true")
    tap("[data-route=auto]")
    tap("#tapFriend")
    on_map(*handheld)
    ready(page)
    target = page.locator("#friendText").inner_text()
    assert target.startswith("Node "), target
    chosen("Direct", target)
    tap("#recipient")
    tap("#wantAck")
    expect(page.locator("#routing")).to_be_hidden()
    expect(page.locator("#ackHelp")).to_contain_text("Public broadcast")
    tap("#sendNow")
    chosen("Broadcast", target)

    tap("#recipient")
    tap("[data-send=all]")
    chosen("Broadcast", "Everyone")
    tap("#recipient")
    tap("#trackRadio")
    on_map(*pole)
    chosen("Broadcast", "Beacon 3")

    tap("#recipient")
    tap("[data-send=group]")
    tap("#more")
    tap("#newGroup")
    tap("#broadcastAck")
    tap("[data-send=one]")
    tap("#cancelPick")
    expect(page.locator("#groupSize")).to_have_value("6")
    expect(page.locator("#broadcastAck")).not_to_be_checked()
    tap("#roster [data-index='0']")
    on_map(*pole)
    expect(page.locator("#mapPickPrompt")).to_contain_text("handheld")
    on_map(*handheld)
    expect(page.locator("#roster [data-index='0'] b")).to_have_text(target)
    page.set_viewport_size({"width": 320, "height": 640})
    check_width(page)
    tap("#sendNow")
    chosen("Group chat", "Group of 6")
    tap("#recipient")
    expect(page.locator("#broadcastAck")).not_to_be_checked()
    expect(page.locator("#roster [data-index='0'] b")).to_have_text(target)
    check_width(page)


if __name__ == "__main__":
    with sync_playwright() as playwright:
        chromium = shutil.which("chromium") or shutil.which("chromium-browser")
        browser = playwright.chromium.launch(executable_path=chromium, args=["--disable-dev-shm-usage"])
        exercise(browser, audience, 393, 852)
        browser.close()
        print("Direct selection, routing, one-radio broadcast tracking and group membership passed.")
