"""Exercise recipient selection on the phone layout. See check_ui.py for local server setup."""

import shutil

from playwright.sync_api import expect, sync_playwright

from check_ui import URL, check_width, exercise, finish_replay, ready, replay_ready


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
    expect(page.locator("#dialogTitle")).to_be_focused()
    expect(page.locator("#dialogHelp")).not_to_be_focused()
    expect(page.locator("#dialogHelp")).to_have_attribute("aria-expanded", "false")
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
    expect(page.locator("#guideText a[href$='faq.html#sending-messages']")).to_be_visible()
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
    page.locator("#groupSize").fill("5")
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


def preview_matches_send(page):
    # Hold just the 210-square display raster. The link matrix and the packet
    # log still arrive. This used to look like a path chosen before computing RF.
    page.add_init_script("""
        window.Worker = class extends Worker {
          constructor(...args) {
            super(...args);
            this.addEventListener('message', e => {
              if (e.data.heatReady) e.stopImmediatePropagation();
            });
          }
        };
    """)
    page.goto(URL + "?preset=MediumFast")
    ready(page)
    loc = page.locator
    loc("#recipient").tap()
    loc("[data-send=one]").tap()
    page.touchscreen.tap(157, 323)
    ready(page)
    loc("#pulse").tap()
    replay_ready(page)
    loc(".replay-close").tap()
    loc("#swap").tap()
    ready(page)
    expect(loc("#legend")).to_contain_text("Drawing coverage")
    expect(loc("#outcome")).to_be_hidden()
    expect(loc("#playAgain")).to_be_hidden()
    loc("#path").tap()
    # A manual send injects one request at t=130. The eight-trial mode
    # is explicitly selected in Scenarios and tested in check_ui.py.
    expect(loc(".link-brief")).to_contain_text("Beacon 3 → Node 380 → Node 413 → Node 046 → Node 001")
    trace = loc(".packet-evidence")
    expect(trace).to_contain_text("Test 1 of 1")
    trace.locator("summary").tap()
    expect(trace.locator("li")).to_have_count(7)  # Four outbound links and three for the ACK.
    expect(trace.locator("li").nth(3)).to_contain_text("Node 046 → Node 001")
    expect(trace.locator("li").last).to_contain_text("Node 288 → Beacon 3")
    expect(trace).to_contain_text("T1000-E")
    expect(trace).to_contain_text("X1")
    expect(trace).to_contain_text("dBm")
    expect(trace).to_contain_text("ACK returned")
    check_width(page)
    loc("#close").tap()
    loc("#pulse").tap()
    replay_ready(page)
    expect(loc(".replay-header")).to_contain_text("Beacon 3 → Node 001")
    finish_replay(page)
    expect(loc(".replay-delivery")).to_contain_text("ACK received")
    loc(".replay-close").tap()
    loc("#path").tap()
    expect(loc(".link-brief")).to_contain_text("Beacon 3 → Node 380 → Node 413 → Node 046 → Node 001")
    expect(trace).to_contain_text("Test 1 of 1")
    expect(trace).to_contain_text("ACK returned")
    loc("#close").tap()
    loc("#sheet").tap()
    # The ten-camp Turbo trace delivers and confirms at three hops.
    # One relay still delivers but loses the return ACK.
    loc("#preset").select_option("MediumTurbo")
    loc("#hops").fill("1")
    ready(page)
    loc("#sheet").tap()
    expect(loc("#outcome")).to_be_hidden()
    loc("#path").tap()
    expect(trace).to_contain_text("Test 1 of 1")
    expect(loc(".link-brief")).to_contain_text("Beacon 3 → Node 041 → Node 001")
    expect(trace).to_contain_text("No ACK returned")
    loc("#close").tap()
    loc("#pulse").tap()
    replay_ready(page)
    finish_replay(page)
    expect(loc(".replay-delivery")).to_contain_text("1 / 1")
    expect(loc(".replay-delivery")).to_contain_text("No ACK")


if __name__ == "__main__":
    with sync_playwright() as playwright:
        chromium = shutil.which("chromium") or shutil.which("chromium-browser")
        browser = playwright.chromium.launch(executable_path=chromium, args=["--disable-dev-shm-usage"])
        exercise(browser, audience, 393, 852)
        exercise(browser, preview_matches_send, 393, 852)
        browser.close()
        print("Direct selection, packet previews before shading, swap, reset, routing and groups passed.")
