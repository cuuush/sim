"""Smoke-test a local Forest Mesh build with Python Playwright and Chromium.

Start 'python3 -m http.server 3000 --directory web' from the repo root first.
Install Playwright with 'python3 -m pip install playwright'. A system chromium
or the browser installed by 'python3 -m playwright install chromium' works.
Run 'python3 scripts/check_ui.py'. No remote services or screenshots are used.
"""
from decimal import Decimal, ROUND_HALF_UP
import csv
import json
import os
from pathlib import Path
import re
import shutil

from playwright.sync_api import expect, sync_playwright


URL = os.getenv("FOREST_MESH_URL", "http://localhost:3000/").rstrip("/") + "/"
TIMEOUT = 180_000


def ready(page):
    # Transmit and the network report are enabled
    # only after the current simulation result has arrived, even on mobile.
    expect(page.locator("#metrics")).to_be_enabled(timeout=TIMEOUT)


def check_width(page):
    # Check the controls too. A clipped button can hide behind overflow:hidden
    # without increasing the document width.
    problems = page.evaluate("""() => {
        const width = document.documentElement.clientWidth;
        const elements = document.querySelectorAll(
          'header button, header a, #trafficLab button, .map-top button, .zoom button, .dock button, .dock select, #panel button, dialog[open]');
        const bad = [];
        if (document.documentElement.scrollWidth > width) bad.push('page');
        const modal = document.querySelector('dialog[open]');
        if (modal && modal.scrollWidth > modal.clientWidth + 1) bad.push('dialog');
        for (const el of elements) {
            const box = el.getBoundingClientRect();
            if (box.width && (box.x < -1 || box.right > width + 1))
                bad.push(el.id || el.textContent);
        }
        return bad;
    }""")
    assert not problems, f"Horizontal overflow at {page.viewport_size}: {problems}"


def check_zoom(page):
    scale = page.locator("#scale")
    expect(scale).to_have_text(re.compile(r"\d+ ft"))
    initial = scale.inner_text()
    box = page.locator("#map").bounding_box()
    x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] * 0.45
    # Use Chromium touch input so the map must handle two pointer streams.
    cdp = page.context.new_cdp_session(page)
    for radius in (22, 38, 57, 82, 110, 136):
        cdp.send("Input.dispatchTouchEvent", {
            "type": "touchStart" if radius == 22 else "touchMove",
            "touchPoints": [{"x": x + i*radius, "y": y, "id": i+1} for i in (-1, 1)],
        })
    cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    cdp.detach()
    expect(scale).not_to_have_text(initial)
    pinched = scale.inner_text()
    assert int(pinched.split()[0]) < int(initial.split()[0]), (initial, pinched)
    assert page.evaluate("visualViewport.scale") == 1, "Pinch zoomed the browser"
    page.locator("#fit").tap()
    expect(scale).to_have_text(initial)
    page.locator("#sender").tap()
    page.locator("#zoomTo").tap()
    expect(scale).to_have_text("5 ft")
    ready(page)
    page.locator("#fit").tap()
    expect(scale).to_have_text(initial)
    print(f"Map zoom passed. {initial} → {pinched} → fit → 5 ft → fit", flush=True)


def replay_ready(page):
    ready(page)
    # The worker computes the RF overlay after the delivery result.
    expect(page.locator(".replay-play")).to_be_visible(timeout=TIMEOUT)
    expect(page.locator("#editor")).to_be_hidden()
    check_width(page)


def finish_replay(page):
    if page.locator(".replay-bar.guided").count():
        page.locator(".replay-live").tap()
    if page.locator(".replay-more[aria-expanded=false]").is_visible():
        page.locator(".replay-more").click()
    # Chromium serializes a fractional slider maximum to limited precision.
    # The last tick must count the final decode and offer Replay, even then.
    slider = page.locator(".replay-seek")
    # Playwright fill requires the exact string the browser would serialize.
    maximum = slider.evaluate("""el => {
        const probe = el.cloneNode();
        probe.value = el.max;
        return probe.value;
    }""")
    slider.fill(maximum)
    expect(page.locator(".replay-play")).to_have_text("Replay")
    expect(page.locator(".replay-next")).to_be_disabled()


def choose_scenario(page, key, repeated=False):
    page.locator("#stories").tap()
    expect(page.locator(".case-picker select, .case-picker > p")).to_have_count(0)
    if repeated:
        page.locator(".case-picker > details > summary").tap()
        page.locator("#case-series").check()
    card = page.locator(f'[data-story="{key}"]')
    if not card.is_visible():
        card.locator("xpath=ancestor::details[1]/summary").tap()
    card.tap()


def check_journey(page):
    choose_scenario(page, "lone", repeated=True)
    replay_ready(page)
    expect(page.locator(".replay-header")).to_contain_text("Lone camper")
    slider = page.locator(".replay-seek")
    slider.tap()
    expect(page.locator(".replay-play")).to_have_text("Play")
    assert slider.evaluate("el => el.valueAsNumber > 0 && el.valueAsNumber < Number(el.max)")
    expect(page.locator(".replay-speed")).to_have_value("0.5")
    page.locator(".replay-speed").select_option("1")
    slider.press("Home")
    assert float(slider.input_value()) == 0
    if "TX 1/" not in page.locator(".replay-event").inner_text():
        page.locator(".replay-next").tap()
    expect(page.locator(".replay-event")).to_contain_text("TX 1/")
    expect(page.locator(".replay-prev")).to_be_disabled()
    if page.locator(".replay-next").is_enabled():
        page.locator(".replay-next").tap()
        expect(page.locator(".replay-event")).to_contain_text("TX 2/")
    finish_replay(page)
    page.locator(".replay-prev").tap()
    expect(page.locator(".replay-play")).to_have_text("Play")
    page.locator(".replay-details").tap()
    expect(page.locator("#probeNode")).to_contain_text("Camp AC")
    page.locator("#receiverFilter").select_option("all")
    expect(page.locator("#receiverId option")).to_have_count(510)
    page.locator("#receiverId").select_option("500")
    expect(page.locator("#probeNode")).to_contain_text("Camp beacon")
    page.locator("#receiverFilter").select_option("targets")
    expect(page.locator("#probeNode")).to_contain_text("Lone camper")
    check_width(page)
    page.locator("#order summary").tap()
    page.locator("#eventList button").first.tap()
    expect(page.locator(".replay-event")).to_contain_text("TX 1/")
    expect(page.locator(".replay-play")).to_have_text("Play")
    page.locator(".replay-details").tap()
    trials = page.locator("#trials button")
    expect(trials).to_have_count(8)
    trials.last.tap()
    expect(trials.last).to_have_attribute("aria-pressed", "true")
    page.locator("#repeat").tap()
    replay_ready(page)
    expect(page.locator(".replay-header")).to_contain_text("8/8")
    page.locator(".replay-close").tap()
    expect(page.locator("#editor")).to_be_visible()
    expect(page.locator("#playAgain")).to_be_hidden()
    expect(page.locator("#caseUpdate")).to_be_hidden()
    ready(page)
    print("Lone camper scrubbing, radio report, transmission jump, editing and repeat passed", flush=True)

    choose_scenario(page, "back", repeated=True)
    replay_ready(page)
    page.locator(".replay-close").tap()
    expect(page.locator("#modeName")).to_have_text("Direct")
    source, recipient = page.locator("#sourceText"), page.locator("#friendText")
    sender, friend = source.text_content(), recipient.text_content()
    assert sender == "Lone camper" and sender != friend
    ready(page)
    page.locator("#pulse").tap()
    replay_ready(page)
    page.locator(".replay-details").tap()
    expect(page.locator("#dialogTitle")).to_have_text("Direct message")
    page.locator("#examine").tap()
    expect(page.locator("#profile")).to_be_visible()
    expect(page.locator("#body")).to_contain_text("dBm")
    check_width(page)
    page.locator("#close").tap()
    page.locator(".replay-close").tap()
    page.locator("#swap").tap()
    ready(page)
    expect(source).to_have_text(friend)
    expect(recipient).to_have_text(sender)
    expect(page.locator("#outcome")).to_be_hidden()
    expect(page.locator("#playAgain")).to_be_hidden()
    expect(page.locator("#reachCard")).to_contain_text("Preview")
    print(f"Message details, link profile and reverse passed for {sender} ↔ {friend}", flush=True)

    # At 5 ft the focused radio sits just above the center of the map.
    # Inspect it during playback, move it and send on the edited link.
    page.locator("#sender").tap()
    page.locator("#zoomTo").tap()
    expect(page.locator("#scale")).to_have_text("5 ft")
    page.locator("#pulse").tap()
    replay_ready(page)
    expect(page.locator(".replay-header")).to_contain_text(f"{friend} → {sender}")
    canvas = page.locator("#map")
    box = canvas.bounding_box()
    x, y = box["width"] / 2, box["height"] / 2 - 25
    canvas.tap(position={"x": x, "y": y})
    expect(page.locator("#probeNode")).to_contain_text("Sender")
    page.locator("#moveSelected").tap()
    expect(page.locator("#mapPickPrompt")).to_contain_text(friend)
    canvas.tap(position={"x": x + 90, "y": y})
    ready(page)
    expect(page.locator("#splits")).to_contain_text("Manual placements")
    expect(page.locator("#outcome")).to_be_hidden()
    page.locator("#pulse").tap()
    replay_ready(page)
    expect(page.locator(".replay-header")).to_contain_text(friend)
    page.locator(".replay-close").tap()
    print("Touch inspection, repositioning and replay of the edited link passed", flush=True)


def check_group(page):
    watch_wave_paints(page)
    page.locator("#recipient").click()
    expect(page.locator("#isolate")).not_to_be_checked()
    page.locator('[data-send="group"]').click()
    expect(page.locator("#groupSize")).to_have_value("5")
    expect(page.locator("#isolate")).not_to_be_checked()
    expect(page.locator("#broadcastAck")).to_be_checked()
    page.locator("#broadcastAck").uncheck()
    page.locator("#dialogHelp").click()
    expect(page.locator("#broadcastHelp")).to_contain_text("no individual")
    page.locator("#guideBack").click()
    expect(page.locator("#broadcastAck")).not_to_be_checked()
    page.locator("#broadcastAck").check()
    page.locator("#more").click()
    expect(page.locator("#roster button")).to_have_count(5)
    page.locator("#fewer").click()
    page.locator("#newGroup").click()
    expect(page.locator("#roster button")).to_have_count(4)
    ids = page.locator("#roster button").evaluate_all("nodes => nodes.map(el => el.dataset.member)")
    assert len(set(ids)) == 4
    check_width(page)
    page.locator("#sendNow").click()
    ready(page)
    page.locator("#pulse").click()
    replay_ready(page)
    expect(page.locator(".replay-header")).to_contain_text("Group of 5")
    replay = page.evaluate("packets")
    # Every nonmember may forward but cannot read. The selected handhelds
    # alone are credited for delivery. No recipient acknowledgments.
    assert not replay["backward"] and replay["targets"] == len(ids)
    assert all(not e["reply"] and not e["receipt"] for e in replay["log"])
    assert all(e["opaque"] == (str(e["from"]) not in ids) for e in replay["log"] if e["wave"])
    assert replay["request"] == 130
    finish_replay(page)
    delivery = page.locator(".replay-delivery b").inner_text()
    assert re.fullmatch(r"[0-4] / 4", delivery), delivery
    first_decodes = {str(i) for e in replay["log"] for i in e["received"]}
    assert len(set(ids) & first_decodes) == int(delivery[0]) == replay["hits"]
    last_receipt = max((e["end"] for e in replay["log"] if set(map(str, e["received"])) & set(ids)), default=None)
    slider = page.locator(".replay-seek")
    full_end = max(replay["lastRemoval"], max(e["end"] for e in replay["log"]))
    assert abs(float(slider.get_attribute("max")) - full_end) < 1e-6
    if last_receipt is not None:
        assert full_end >= last_receipt
    page.locator(".replay-play").click()
    expect(page.locator(".replay-play")).to_have_text("Pause")
    page.locator(".replay-details").click()
    expect(page.locator("#dialogTitle")).to_have_text("Private group chat")
    expect(page.locator("#trials")).to_have_count(0)
    expect(page.locator("#body")).to_contain_text("No individual ACKs")
    expect(page.locator("#probeNode")).to_contain_text("Group member")
    expect(page.locator(".probe-result")).to_have_text(f"{delivery[0]} of 4 received")
    selected = page.locator("#receiverId option").evaluate_all("nodes => nodes.map(el => el.value)")
    assert selected == ids, (selected, ids)
    # Every view and subsequent replay shares the full timeline.
    page.locator("#order summary").click()
    page.locator("#eventList button").last.click()
    assert float(slider.get_attribute("max")) == full_end
    finish_replay(page)
    page.locator(".replay-play").click()
    full_end = max(replay["lastRemoval"], max(e["end"] for e in replay["log"]))
    assert abs(float(slider.get_attribute("max")) - full_end) < 1e-6
    if last_receipt is not None:
        assert full_end >= last_receipt
    page.locator(".replay-details").click()
    page.locator("#close").click()
    page.locator(".replay-close").click()
    expect(page.locator("#friendText")).to_have_text("Group of 5")
    print("Group broadcast, selected recipients, final decode and replay passed", flush=True)


def check_preview(page):
    preview = page.locator("#reachCard")
    expect(preview).to_be_visible(timeout=TIMEOUT)
    count = re.search(r"(\d+)/(\d+)", preview.inner_text())
    assert count and int(count[2]) == 499
    page.locator("#pulse").tap()
    replay_ready(page)
    finish_replay(page)
    expect(page.locator(".replay-delivery b")).to_have_text(f"{count[1]} / {count[2]}")
    page.locator(".replay-close").tap()
    preview.tap()
    page.locator("#trySettings").tap()
    expect(page.locator("#checkStatus")).to_have_text("Comparison complete", timeout=TIMEOUT)
    expect(page.locator("#planRows tr")).to_have_count(4)
    check_width(page)
    page.locator("#close").tap()
    page.locator("#path").tap()
    page.touchscreen.tap(157, 323)
    expect(page.locator("#mapPickPrompt")).to_contain_text("Beacon 3")
    page.locator("#showProfile").tap()
    expect(page.locator("#profile")).to_be_visible()
    page.locator("#close").tap()
    page.locator("#cancelPick").tap()
    expect(preview).to_be_visible()
    page.locator("#recipient").tap()
    page.locator('[data-send="one"]').tap()
    expect(page.locator("#dialog")).to_be_hidden()
    expect(page.locator("#mapPick")).to_be_visible()
    page.touchscreen.tap(157, 323)
    expect(page.locator("#dialog")).to_be_hidden()
    expect(page.locator("#friendText")).to_have_text("Beacon 3")
    expect(page.locator("#modeName")).to_have_text("Direct")
    ready(page)
    page.locator("#recipient").tap()
    expect(page.locator("#wantAck")).to_be_checked()
    expect(page.locator('[data-route="auto"]')).to_have_attribute("aria-pressed", "true")
    page.locator('[data-route="trace"]').tap()
    expect(page.locator("#ackHelp")).to_contain_text(re.compile("traceroute", re.I))
    page.locator('[data-route="auto"]').tap()
    page.locator("#sendNow").tap()
    ready(page)
    page.locator("#pulse").tap()
    replay_ready(page)
    finish_replay(page)
    page.locator(".replay-details").tap()
    expect(page.locator("#probeNode")).to_contain_text("Beacon 3")
    page.locator("#close").tap()
    page.locator(".replay-close").tap()
    page.locator("#reset").tap()
    page.locator("#confirmReset").tap()
    ready(page)
    print("Broadcast preview matched the completed flood and direct transmission opened", flush=True)


def shown_pct(row):
    rate = Decimal(row['delivery_pct']).quantize(Decimal('0.1'),rounding=ROUND_HALF_UP)
    return f"{rate}%"


def chat_row(users):
    with (Path(__file__).parents[1] / 'out/interactive-reference.csv').open() as data:
        return next(row for row in csv.DictReader(data)
                    if row['profile'] == 'chat' and row['seed'] == '42' and row['scenario'] == 'spread'
                    and row['preset'] == 'MediumFast' and row['users'] == str(users)
                    and row['camps'] == '10' and row['independent'] == 'true'
                    and row['hops'] == '3' and row['chat_size'] == '5')


def open_load_setup(page):
    toggle = page.locator("#loadSetupToggle")
    if toggle.is_visible() and toggle.get_attribute("aria-expanded") == "false":
        toggle.tap()
    expect(page.locator("#trafficProfiles")).to_be_visible()
    check_width(page)


def check_load(page):
    small, large = chat_row(500), chat_row(800)
    page.locator("#loadTest").tap()
    expect(page.locator(".live-play")).to_be_visible(timeout=TIMEOUT)
    expect(page.locator("#legend span")).to_have_text(["Public", "Group", "DM", "Position", "ACK", "Other", "» Relay"])
    expect(page.locator(".live-speed")).to_have_value("1")
    expect(page.locator(".live-monitor option")).to_have_count(9)
    expect(page.locator("#trafficChannel")).to_have_value("mixed")
    expect(page.locator(".live-seek")).to_have_count(0)
    expect(page.locator(".live-unit")).to_have_text("Radio est.")
    expect(page.locator(".live-event")).to_contain_text(re.compile(r"Detectable \d+(?:\.\d+)?%"))
    page.locator(".live-burst").tap()
    expect(page.locator(".live-probe")).not_to_contain_text("Ready to send")
    expect(page.locator(".live-probe")).not_to_contain_text("Submitting…", timeout=TIMEOUT)
    page.locator(".live-health").tap()
    page.locator("#body summary").filter(has_text="Sender radio").tap()
    expect(page.locator("details[open] .meter-mix")).to_contain_text("relay copies")
    expect(page.locator("#body")).to_contain_text("Routine hop limit")
    check_width(page)
    page.locator("#close").tap()
    check_width(page)
    page.locator("#loadModes button").last.tap()
    expect(page.locator(".live-seek")).to_be_visible(timeout=TIMEOUT)
    page.locator("#runHistory").tap()
    expect(page.locator("#messageMix tbody tr")).to_have_count(3)
    check_width(page)
    page.locator("#close").tap()
    check_width(page)
    page.locator(".live-loss").tap()
    expect(page.locator(".live-total")).to_be_visible()
    expect(page.locator(".live-lost")).to_be_visible()
    page.locator(".live-health").tap()
    expect(page.locator("#body")).to_contain_text("Queue drops in the past 60 seconds")
    page.locator("#close").tap()
    page.locator(".live-queues").tap()
    expect(page.locator(".live-average")).to_have_text(re.compile(r"\d+\.\d+"))
    page.locator(".live-health").tap()
    expect(page.locator("#body")).to_contain_text("Average per radio")
    page.locator("#close").tap()
    page.locator(".live-airtime").tap()
    # The published fixed-frame comparison used single-attempt broadcasts.
    page.locator(".live-settings").tap()
    expect(page.locator("#stress-retry")).to_be_checked()
    page.locator("#stress-retry").uncheck()
    ready(page)
    page.locator("#watchTraffic").tap()
    open_load_setup(page)
    page.locator('[data-profile="chat"]').tap()
    results = page.locator("#runHistory")
    expect(results).to_contain_text(shown_pct(small), timeout=TIMEOUT)
    page.locator("#campToggle").tap()
    page.locator('[data-fleet="800"]').tap()
    page.locator("#heightDone").tap()
    expect(results).to_contain_text(shown_pct(large), timeout=TIMEOUT)
    expect(page.locator("#profileNote")).to_contain_text("200 texts")
    results.tap()
    expect(page.locator("#body")).to_contain_text("800 handhelds")
    expect(page.locator("#body")).to_contain_text(f"{float(large['wait95_s']):.1f} s")
    expect(page.locator("#body")).to_contain_text("500 · 10 camp")
    expect(page.locator("#body")).to_contain_text("Member delivery")
    page.locator("#areaTraffic summary").tap()
    totals = page.locator("#areaTraffic tbody tr").evaluate_all("""rows => rows.map(row =>
        Array.from(row.cells).slice(1,3).map(cell => Number(cell.textContent.replaceAll(",", ""))))""")
    assert sum(x for x, _ in totals) == int(large['delivered'])
    assert sum(x + y for x, y in totals) == int(large['targets'])
    check_width(page)
    peak = page.locator("#seekPeak")
    clock, area = peak.inner_text().removeprefix("View peak at ").split(" · ")
    peak.tap()
    expect(page.locator(".live-time")).to_have_text(clock)
    expect(page.locator(".live-monitor option:checked")).to_have_text(area)
    open_load_setup(page)
    page.locator("#campToggle").tap()
    page.locator('[data-mast="2.4"]').tap()
    expect(page.locator("#antennaHeight")).to_contain_text("8 ft")
    expect(results).to_be_enabled(timeout=TIMEOUT)
    expect(results).to_contain_text(re.compile(r"[0-9.]+%"))
    check_width(page)
    page.locator('[data-mast="3"]').tap()
    page.locator('[data-fleet="500"]').tap()
    page.locator("#heightDone").tap()
    expect(results).to_contain_text(shown_pct(small), timeout=TIMEOUT)
    print("500 and 800 radio chat, canopy height and history matched the study", flush=True)
    # A cached return may leave the worker on a different fleet. The paired
    # timing test must reconstruct this exact layout without changing playback.
    results.tap()
    page.locator("#timingCheck summary").tap()
    page.locator("#checkTiming").tap()
    timing = page.locator("#timingResult tbody tr")
    expect(timing).to_have_count(2, timeout=TIMEOUT)
    expect(timing.nth(0)).to_contain_text(shown_pct(small))
    with (Path(__file__).parents[1] / 'out/interactive-reference.csv').open() as data:
        timer = next(row for row in csv.DictReader(data) if row['profile'] == 'no_resets')
    expect(timing.nth(1)).to_contain_text(shown_pct(timer))
    expect(timing.nth(1)).to_contain_text(f"{float(timer['median_busy_pct']):.1f}%")
    expect(page.locator("#timingResult")).to_contain_text("timer resets")
    check_width(page)
    page.locator("#close").tap()
    expect(results).to_contain_text(shown_pct(small))
    print("Paired receive-timer test preserved the current run", flush=True)
    open_load_setup(page)
    page.locator('[data-profile="rush"]').tap()
    expect(page.locator(".live-burst")).to_have_text("2:00 surge", timeout=TIMEOUT)
    # A fresh traffic profile starts at zero, even after viewing a peak.
    expect(page.locator(".live-time")).to_have_text(re.compile(r"^0:0[0-9]$"))
    page.locator(".live-burst").tap()
    expect(page.locator(".live-time")).to_have_text("2:00")
    page.locator(".live-monitor").select_option("2")
    page.locator(".live-seek").fill("121")
    expect(page.locator(".live-texts")).to_have_text(re.compile(r"[1-9][0-9]*"))
    page.locator(".live-seek").fill("240")
    expect(page.locator(".live-play")).to_have_text("Replay")
    page.locator(".live-settings").tap()
    expect(page.locator("#stress-burst")).to_have_value("25")
    expect(page.locator("#stress-burstWindow")).to_have_value("0")
    expect(page.locator("#stress-burst-report")).to_contain_text("of 125")
    expect(page.locator("#stress-local")).to_contain_text("GA camping")
    page.locator("#watchTraffic").tap()
    expect(page.locator("#trafficChannel")).to_have_value("5")
    open_load_setup(page)
    page.locator("#trafficChannel").select_option("0")
    expect(results).to_be_enabled(timeout=TIMEOUT)
    expect(page.locator(".live-time")).to_have_text(re.compile(r"^0:0[0-9]$"))
    page.locator('[data-profile="normal"]').tap()
    expect(page.locator(".live-burst")).to_have_text("2:00", timeout=TIMEOUT)
    page.locator(".live-settings").tap()
    expect(page.locator("#stress-radio")).to_contain_text("201.216 ms")
    expect(page.locator("#stress-state")).to_contain_text("TX")
    for key in ["smart", "gate"]:
        switch = page.locator("#stress-" + key)
        expect(switch).to_be_checked()
        switch.uncheck()
        ready(page)
        expect(switch).not_to_be_checked()
        switch.check()
        ready(page)
    check_width(page)
    for key, value in (("traffic", 5), ("burst", 65)):
        page.locator("#stress-" + key).evaluate("""(el, value) => {
            el.value = value;
            for (const kind of ['input', 'change'])
                el.dispatchEvent(new Event(kind, {bubbles: true}));
        }""", value)
        ready(page)
    for label in ("Positions held at 4:00", "Queue drops by 4:00", "Origin drops by 4:00", "Origin packets waiting at 5:00"):
        expect(page.locator("#stress-detail")).to_contain_text(label)
    expect(page.locator("#stressContainer")).to_contain_text("325 in 5 seconds")
    expect(page.locator("#stress-hops")).to_have_value("3")
    page.locator(".live-seek").evaluate("""el => {
        el.value = 152;
        el.dispatchEvent(new Event("input", {bubbles:true}));
    }""")
    expect(page.locator(".live-time")).to_have_text("2:32")
    page.locator("#stress-preset").select_option("ShortFast")
    ready(page)
    expect(page.locator(".live-time")).to_have_text("0:00")
    expect(page.locator("#stress-radio")).to_contain_text("60.544 ms")
    expect(page.locator("#stress-state")).to_contain_text("TX")
    page.locator("#fleetTrend summary").tap()
    page.locator(".tl-play").tap()
    page.locator(".tl-tabs button").last.tap()
    expect(page.locator(".tl-note")).to_contain_text("relays")
    page.locator(".tl-controls input").fill("120")
    expect(page.locator(".tl-controls time")).to_have_text("2:01")
    expect(page.locator(".tl-stats b").first).not_to_have_text("0")
    check_width(page)
    page.locator("#close").tap()
    page.locator(".live-close").tap()
    page.locator("#reset").tap()
    page.locator("#confirmReset").tap()
    ready(page)
    print("Mobile traffic sliders, airtime, surge and chart replay passed", flush=True)


def drag_camp(page):
    cdp = page.context.new_cdp_session(page)
    for i, (x, y) in enumerate([(159, 322), (145, 335), (110, 363), (65, 396)]):
        cdp.send("Input.dispatchTouchEvent", {
            "type": "touchMove" if i else "touchStart",
            "touchPoints": [{"x": x, "y": y, "id": 1}],
        })
    cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    cdp.detach()


def check_camp(page):
    # Seed 42 at the overview scale on the 393 × 852 touch viewport. Higher
    # Love is a gold diamond. Start the drag slightly off its center.
    drag_camp(page)
    expect(page.locator("#sourceText")).to_have_text("Node 001")
    page.locator("#fit").tap()
    page.touchscreen.tap(38, 498)
    expect(page.locator("#reachCard")).to_be_hidden()
    expect(page.locator("#legend")).to_be_hidden()
    page.touchscreen.tap(157, 323)
    ready(page)
    expect(page.locator("#sourceText")).to_have_text("Beacon 3")
    expect(page.locator("#senderHint")).to_have_text("Higher Love")
    page.locator("#checkBeacon").tap()
    expect(page.locator("#checkStatus")).to_have_text("Comparison complete", timeout=TIMEOUT)
    expect(page.locator("#coverage tr").first).to_contain_text("217")
    expect(page.locator("#coverage tr").first).to_contain_text("120")
    expect(page.locator("#outages tr")).to_have_count(4)
    expect(page.locator("#powerEstimate")).to_contain_text("Wh")
    check_width(page)
    page.locator("#close").tap()
    drag_camp(page)
    ready(page)
    expect(page.locator("#senderHint")).to_have_text("Overdrive", timeout=TIMEOUT)
    page.locator("#moveBeacon").tap()
    page.touchscreen.tap(283,325)  # Venue, forbidden
    expect(page.locator("#mapPickPrompt")).to_be_visible()
    page.touchscreen.tap(157,320)
    ready(page)
    expect(page.locator("#senderHint")).to_have_text("Higher Love", timeout=TIMEOUT)
    page.locator("#reset").tap()
    page.locator("#confirmReset").tap()
    ready(page)
    print("Overview drag, camp-only placement, two-way coverage, outages and energy passed", flush=True)


def check_planning(page):
    # Match the reference test modem even after resetting to Turbo.
    if page.locator("#sheet").get_attribute("aria-expanded") == "false":
        page.locator("#sheet").tap()
    page.locator("#preset").select_option("MediumFast")
    ready(page)
    page.locator("#sheet").tap()
    choose_scenario(page, "back40", repeated=True)
    replay_ready(page)
    expect(page.locator(".replay-header")).to_contain_text("Back 40 to GA")
    finish_replay(page)
    page.locator(".replay-details").tap()
    expect(page.locator("#probeNode")).to_contain_text("Kilowatt")
    page.locator("#examine").tap()
    page.locator("#linkSettings").tap()
    expect(page.locator("#checkStatus")).to_have_text("Comparison complete", timeout=TIMEOUT)
    # Cross-check against the full desktop-independent route experiment.
    with (Path(__file__).parents[1] / 'out/interactive-reference.csv').open() as data:
        expected = next(row for row in csv.DictReader(data)
                        if row['layout']=='back40' and row['mode']=='auto')
    current = page.locator("#planRows tr").first
    expect(current).to_contain_text(f"{expected['delivered']} / 8")
    expect(current).to_contain_text(f"{expected['confirmed']}/8")
    expect(current).to_contain_text(f"{float(expected['mean_tx_seconds']):.2f} s")
    check_width(page)
    page.locator("#close").tap()
    page.locator(".replay-close").tap()
    page.locator("#path").tap()
    expect(page.locator("#profile")).to_be_visible()
    page.locator("#linkCamp").tap()
    page.touchscreen.tap(280, 322)
    expect(page.locator("#mapPickPrompt")).to_contain_text("gold camp")
    page.touchscreen.tap(83, 395)
    expect(page.locator("#checkStatus")).to_have_text("Comparison complete", timeout=TIMEOUT)
    expect(page.locator("#planRows tr")).to_have_count(4)
    check_width(page)
    page.locator("#planRows button").first.tap()
    ready(page)
    expect(page.locator("#summary")).to_contain_text("11 beacons")
    page.locator("#sheet").tap()
    page.locator("#campReport").tap()
    page.locator("#campChoice").select_option("510")
    expect(page.locator("#localMast")).to_have_value("2.4")
    page.locator("#localMast").fill("3.5")
    ready(page)
    expect(page.locator("#localMast")).to_have_value("3.5",timeout=TIMEOUT)
    page.locator("#campChoice").select_option("500")
    expect(page.locator("#localMast")).to_have_value("3")
    page.locator("#close").tap()
    page.locator("#reset").tap()
    page.locator("#confirmReset").tap()
    ready(page)
    print("Back 40 results, placement boundaries and individual beacon heights passed", flush=True)


def check_heights(page):
    choose_scenario(page, "cars", repeated=True)
    replay_ready(page)
    expect(page.locator(".replay-message")).to_be_hidden()
    page.locator(".replay-details").tap()
    page.locator("#testPhysics").tap()
    expect(page.locator("#checkStatus")).to_have_text("Comparison complete", timeout=TIMEOUT)
    expect(page.locator("#heights tr")).to_have_count(3)
    expect(page.locator("#checks")).to_contain_text("No vehicle roofs")
    expect(page.locator("#checks")).to_contain_text("Wearer")
    check_width(page)
    page.locator("#backToTest").tap()
    page.locator("#close").tap()
    page.locator(".replay-close").tap()
    print("Camp scenario, matched height tests and eight-send sensitivity checks passed", flush=True)


def mobile(page):
    expect(page.locator('[data-scene="day"]')).to_have_attribute("aria-pressed", "true")
    expect(page.locator("#summary")).to_have_text("500 nodes · 10 beacons")
    expect(page.locator("#beacons")).to_have_value("10")
    expect(page.locator("#preset")).to_have_value("MediumTurbo")
    def night():
        # The published traffic and camp fixtures use the peak-night radio IDs.
        page.locator("#sheet").tap()
        page.locator("#preset").select_option("MediumFast")
        page.locator('[data-scene="night"]').tap()
        ready(page)
        if page.locator("#sheet").get_attribute("aria-expanded") == "true":
            page.locator("#sheet").tap()
    night()
    check_width(page)
    check_camp(page)
    night()
    check_zoom(page)
    check_preview(page)
    night()
    check_load(page)
    check_planning(page)
    check_journey(page)
    check_heights(page)
    page.locator("#sheet").tap()
    check_width(page)
    day = page.locator('[data-scene="day"]')
    day.tap()
    ready(page)
    expect(day).to_have_attribute("aria-pressed", "true")
    expect(page.locator("#outcome")).to_be_hidden()
    page.locator("#sheet").tap()
    preset = page.locator("#preset")
    preset.select_option("LongTurbo")
    ready(page)
    expect(preset).to_have_value("LongTurbo")
    page.locator("#sheet").tap()
    check_width(page)
    print("Mobile scenario, modem and viewport checks passed", flush=True)


def check_camp_relays(page):
    # Matched public sends in the published night layout. These two previews
    # must leave the audience unchanged, even with a destination in focus.
    prompt = page.locator("#mapPickPrompt")
    report = page.locator(".camp-relays")
    page.goto(URL + "?source=451&inspect=149&quiet=1&preset=MediumFast")
    ready(page)
    expect(prompt).to_contain_text("Node 451 → Beacon 1 → Node 149")
    expect(prompt).to_contain_text("Heard in 8 of 8 sends")
    page.locator("#cancelPick").tap()
    expect(page.locator("#reachCard")).to_contain_text("/499")
    page.locator("#reachCard").tap()
    expect(report.locator("summary")).to_contain_text("1 of 10 forwarded")
    report.locator("summary").tap()
    expect(report.locator("button")).to_have_count(10)
    tower = report.locator("button").filter(has_text="Beacon 1 · Good Life")
    expect(tower).to_contain_text("Forwarded at 0.75 s · Hop 1")
    check_width(page)
    tower.tap()
    expect(prompt).to_contain_text("Node 451 → Beacon 1")
    page.locator("#showProfile").tap()
    expect(page.locator(".link-brief")).to_contain_text("Forwarded at 0.75 s")
    page.goto(URL + "?source=149&inspect=451&quiet=1&preset=MediumFast")
    ready(page)
    expect(prompt).to_contain_text("Node 149 → Node 492 → Beacon 7 → Node 451")
    expect(prompt).to_contain_text("3 links · 2 relays")
    expect(prompt).to_contain_text("Heard in 8 of 8 sends")
    page.locator("#cancelPick").tap()
    page.locator("#pulse").tap()
    replay_ready(page)
    finish_replay(page)
    page.locator(".replay-details").tap()
    expect(report.locator("summary")).to_contain_text("2 of 10 forwarded")
    report.locator("summary").tap()
    expect(report).to_contain_text("Cancelled after hearing Node 416")
    pole = report.locator("button").filter(has_text="Beacon 7 · Higher Love")
    expect(pole).to_contain_text("Forwarded at 1.34 s · Hop 2")
    pole.tap()
    expect(page.locator("#probeNode")).to_contain_text("Beacon 7")
    check_width(page)
    print("Terawatt and Sherwood broadcasts, beacon cancellations and relay paths passed", flush=True)


def check_scenario_link(page):
    link = page.locator("#notes")
    expect(link).to_have_attribute("target", "_blank")
    expect(link).to_have_attribute("rel", "noopener")
    check_width(page)
    if link.get_attribute("href") == "./wiki/":  # Production build includes the wiki.
        with page.expect_popup() as popup:
            link.tap()
        wiki = popup.value
        expect(wiki).to_have_url(URL + "wiki/")
        expect(wiki.locator("a[href='faq.html']").first).to_be_visible()
        wiki.close()
        page.bring_to_front()
    else:
        expect(link).to_have_attribute("href", "https://cuuush.github.io/sim/wiki/")
    expect(page.locator("#dialog")).to_be_hidden()
    expect(page.locator("#preset")).to_have_value("MediumTurbo")
    if page.locator("#sheet").get_attribute("aria-expanded") == "false":
        page.locator("#sheet").tap()
    page.locator("#savedPresets").tap()
    with page.expect_download() as download:
        page.locator("#save").tap()
    scenario = json.loads(download.value.path().read_text())
    assert scenario["config"]["preset"] == "MediumTurbo" and len(scenario["nodes"]) == 510
    page.locator("#close").tap()
    page.goto(URL + "?scenario=back40&preset=MediumFast")
    replay_ready(page)
    expect(page.locator(".replay-header")).to_contain_text("Back 40 to GA")
    finish_replay(page)
    page.locator(".replay-details").tap()
    page.locator("#caseMore").tap()
    page.locator("#caseDetails").tap()
    expect(page.locator("#trials")).to_have_count(0)
    expect(page.locator("#probeNode")).to_contain_text("Kilowatt")
    check_width(page)
    page.locator("#locateReceiver").tap()
    expect(page.locator(".replay-play")).to_have_text("Replay")
    page.locator(".replay-close").tap()
    assert "scenario=" not in page.url
    expect(page.locator("#caseUpdate")).to_be_hidden()
    expect(page.locator("#playAgain")).to_be_hidden()
    expect(page.locator("#friendText")).to_have_text("Everyone")
    ready(page)
    page.locator("#fit").tap()
    page.locator("#basemap").tap()
    page.locator('[data-v="terrain"]').tap()
    expect(page.locator("#reachCard")).to_be_hidden()
    page.locator("#basemap").tap()
    page.locator('[data-v="signal"]').tap()
    expect(page.locator("#reachCard")).to_be_visible()
    page.locator("#reachCard").tap()
    page.locator("#trySettings").tap()
    expect(page.locator("#checkStatus")).to_have_text("Comparison complete", timeout=TIMEOUT)
    check_width(page)
    print("Scenario URL, narrow screen, locating a miss and layer switching passed", flush=True)


def watch_wave_paints(page):
    # Watch actual field paints, including the first frame, before tapping play.
    page.evaluate("""async () => {
        const {PulseLayer} = await import('./app.mjs');
        const paint = PulseLayer.prototype.paint;
        window.packets = {indices: [], unrelated: 0};
        PulseLayer.prototype.paint = function(ctx, active, t, ...args) {
            if (this.fields && active.length) {
                if (!this.trial.forward) window.packets.unrelated++;
                else {
                    window.packets.start ??= this.trial.events[0].t;
                    window.packets.request ??= this.trial.at;
                    window.packets.backward = !!this.trial.backward;
                    window.packets.hits = this.trial.messageHits;
                    window.packets.lastRemoval = this.trial.removals?.at(-1)?.t ?? 0;
                    window.packets.targets = this.trial.messageTargets;
                    window.packets.log ??= this.trial.events.map(({wave,reply,receipt,t,end,from,opaque,received})=>({wave,reply,receipt,t,end,from,opaque,received}));
                    if (this.overview?.guide) {
                        window.packets.batches ??= {};
                        window.packets.batches[this.overview.guide.index] = [...active];
                    }
                    window.packets.indices.push(...active);
                }
            }
            return paint.call(this, ctx, active, t, ...args);
        };
    }""")


def check_ack_waves(page):
    page.locator("#sheet").tap()
    page.locator("#preset").select_option("ShortFast")
    ready(page)
    page.locator("#sheet").tap()
    watch_wave_paints(page)
    choose_scenario(page, "cars")
    replay_ready(page)
    page.locator(".replay-guided").tap()
    page.locator(".replay-hops button").filter(has_text="ACK").tap()
    page.wait_for_function("window.packets.log?.length > 0")
    page.locator(".step-seek").fill("0.25")
    assert page.evaluate("packets.log.every((e,i) => (!e.reply && !e.receipt) || packets.indices.includes(i))")
    page.locator(".step-seek").press("End")
    expect(page.locator(".replay-caption")).to_contain_text("15 ACK sends · 1 receipt")
    page.locator(".replay-live").tap()
    page.locator(".replay-more").tap()
    page.locator(".replay-seek").evaluate("""async slider => {
        packets.indices = [];
        for (const e of packets.log) {
            slider.value = (e.t + e.end) / 2;
            slider.dispatchEvent(new Event('input', {bubbles:true}));
            await new Promise(requestAnimationFrame);
        }
    }""")
    assert page.evaluate("packets.log.every((e,i) => packets.indices.includes(i))")
    finish_replay(page)
    expect(page.locator(".replay-progress")).to_contain_text("Delivery confirmed")
    check_width(page)
    print("Every acknowledgment and receipt wave in Steps and every transmission on the timeline passed", flush=True)


def check_single(page):
    watch_wave_paints(page)
    choose_scenario(page, "stages")
    replay_ready(page)
    play = page.locator(".replay-play")
    slider = page.locator(".replay-seek")
    groups = page.locator(".replay-hops button:visible")
    expect(page.locator(".wave-key span")).to_have_text(["Direct", "Hop 1", "Hop 2", "Hop 3", "Missed"])
    expect(page.locator(".replay-live")).to_have_attribute("aria-pressed", "true")
    expect(play).to_have_text("Pause")
    expect(page.locator(".replay-speed")).to_have_value("0.5")
    page.locator(".replay-guided").tap()
    expect(groups.locator("span")).to_have_text(["Direct", "Hop 1", "Hop 2", "Hop 3", "ACK"])
    log = page.evaluate("packets.log")
    sent = [0] * 5
    senders = [set() for _ in range(5)]
    for event in log:
        hop = 4 if event["reply"] or event["receipt"] else event["wave"]
        senders[hop].add(event["from"])
        sent[hop] += 1
    expect(groups.locator("b")).to_have_text([f"{n} sent" for n in sent])
    expect(groups.locator("small")).to_have_text([f"{len(ids)} radio" + ("s" if len(ids) != 1 else "") for ids in senders])
    for hop in range(4):
        if hop:
            expect(play).to_have_text(f"Hop {hop}")
            play.tap()
        page.locator(".step-seek").fill("0.25")
        page.wait_for_function("h=>!!packets.batches?.[h]",arg=hop)
        assert page.evaluate("""h=>packets.log.every((e,i) =>
            e.reply || e.receipt || e.wave!==h || packets.batches[h].includes(i))""",hop)
        page.locator(".step-seek").press("End")
        heard = [140, 12, 190, 152][hop]
        expect(page.locator(".replay-caption")).to_contain_text(f"{heard} newly heard")
    # The friend decoded it, but no ACK got back. The next test covers a confirmed DM.
    expect(page.locator(".replay-caption")).to_contain_text("Your friend received it")
    expect(play).to_have_text("ACK")
    play.tap()
    page.locator(".step-seek").fill("0.25")
    page.wait_for_function("!!packets.batches?.[4]")
    page.locator(".step-seek").press("End")
    expect(page.locator(".replay-caption")).to_contain_text("13 ACK sends")
    expect(page.locator(".replay-caption")).to_contain_text("No confirmation")
    painted = page.evaluate("packets")
    assert len(painted["log"]) == 271
    assert set(painted["indices"]) == set(range(len(painted["log"])))
    expect(play).to_have_text("Replay")
    page.locator(".replay-back").tap()
    expect(play).to_have_text("ACK")
    page.locator(".replay-live").tap()
    expect(slider).to_be_visible()
    slider.press("Home")
    assert float(slider.get_attribute("min")) == 0
    overview_end = float(slider.get_attribute("max"))
    assert overview_end == max(painted["lastRemoval"], max(row["end"] for row in painted["log"]))
    expect(page.locator(".replay-progress")).to_contain_text("Queued")
    play.tap()
    elapsed = slider.evaluate("""async slider => {
        const t = performance.now(), a = Number(slider.value);
        await new Promise(resolve => setTimeout(resolve, 1000));
        return [Number(slider.value) - a, (performance.now() - t) / 1000];
    }""")
    assert abs(elapsed[0] - elapsed[1] * 0.5) < 0.15, elapsed
    play.tap()
    groups.nth(1).tap()
    expect(groups.nth(1)).to_have_attribute("aria-pressed","true")
    groups.nth(1).tap()
    expect(groups.nth(1)).to_have_attribute("aria-pressed","false")
    page.locator(".replay-more").tap()
    assert float(slider.get_attribute("max")) == overview_end
    slider.press("Home")
    assert float(slider.input_value()) == 0
    if "TX 1/" not in page.locator(".replay-event").inner_text():
        page.locator(".replay-next").tap()
    expect(page.locator(".replay-event")).to_contain_text("TX 1/")
    page.locator(".replay-next").tap()
    expect(page.locator(".replay-event")).to_contain_text("TX 2/")
    page.wait_for_function("packets.indices.includes(1)")
    painted = page.evaluate("window.packets")
    assert 0.790 <= painted["start"] < 0.791, painted
    assert painted["indices"][0] == 0 and painted["unrelated"] == 0, painted
    page.locator(".replay-more").tap()
    slider.press("Home")
    expect(groups.locator("b")).to_have_text(["0 sent"] * 4)
    slider.press("End")
    expect(page.locator(".replay-progress")).to_contain_text("Delivered · No confirmation")
    page.locator(".replay-details").tap()
    expect(page.locator(".case-outcome")).to_contain_text(re.compile("Delivered|Not delivered|Unresolved|Still queued|Not sent"))
    expect(page.locator("dialog select")).to_have_count(0)
    expect(page.locator(".case-stats")).to_be_hidden()
    page.locator("#caseAdjust").tap()
    page.locator("#preset").select_option("MediumTurbo")
    page.locator("#beacons").fill("5")
    ready(page)
    expect(page.locator("#caseUpdate")).to_have_text("Play changes")
    page.locator("#caseUpdate").tap()
    replay_ready(page)
    expect(page.locator(".paired-reach b")).to_have_count(2)
    page.locator(".replay-details").tap()
    expect(page.locator(".case-change")).to_contain_text("Medium Turbo", timeout=TIMEOUT)
    expect(page.locator(".case-change")).to_contain_text("10 beacons → 5 beacons")
    check_width(page)
    page.locator("#caseReplay").tap()
    expect(page.locator(".replay-play")).to_have_text("Pause")
    page.locator("#sheet").tap()
    page.locator("#preset").select_option("MediumFast")
    ready(page)
    page.locator("#caseUpdate").tap()
    replay_ready(page)
    expect(page.locator(".replay-play")).to_have_text("Pause")
    page.locator(".replay-live").tap()
    page.locator(".replay-seek").evaluate("""slider => {
        slider.value = Number(slider.max) - .5;
        slider.dispatchEvent(new Event("input", {bubbles: true}));
    }""")
    page.locator(".replay-play").tap()
    expect(page.locator(".case-outcome")).to_be_visible()
    expect(page.locator("#preset")).to_have_value("MediumFast")
    print("DM, grouped hops, relayed waves, half-speed clock, modem and beacon changes, replay and automatic Review passed", flush=True)


def check_quick_test(page):
    choose_scenario(page, "gate")
    replay_ready(page)
    page.locator(".replay-live").tap()
    slider = page.locator(".replay-seek")
    end = float(slider.get_attribute("max"))
    assert abs(end - 5948.6568) < 0.001, end
    expect(page.locator(".replay-speed")).to_have_value("0.5")
    expect(page.locator(".replay-landmarks")).to_contain_text("723 TX · 607 after delivery")
    expect(page.locator(".replay-ticks i")).to_have_count(723)
    expect(page.locator(".replay-ticks em")).to_have_count(487)
    page.locator(".replay-arrival").tap()
    assert abs(float(slider.input_value()) - 101.2441) < .001
    expect(page.locator(".replay-progress")).to_contain_text("4 of 4 friends reached")
    expect(page.locator(".replay-play")).to_have_text("Play")
    # The landmark names the end, but seeking shows this packet from its start.
    page.locator(".replay-final").tap()
    assert abs(float(slider.input_value()) - 4258.8821) < .001, slider.input_value()
    assert int(page.locator(".replay-waiting").inner_text().split()[0]) > 0
    page.locator(".replay-clear").tap()
    expect(page.locator(".replay-waiting")).to_have_text("0 queued")
    expect(page.locator(".replay-play")).to_have_text("Replay")
    check_width(page)
    expect(page.locator("#replay")).not_to_contain_text("Made it through the gate")
    page.locator(".replay-more").tap()
    assert float(slider.get_attribute("max")) == end
    expect(page.locator(".replay-next")).to_be_visible()
    slider.press("End")
    page.locator(".replay-details").tap()
    expect(page.locator("#dialog")).not_to_contain_text("Unresolved at cutoff")
    expect(page.locator(".case-clock").first).to_contain_text("Last TX 4259.10 s")
    expect(page.locator(".case-review")).to_contain_text("607 started after delivery")
    expect(page.locator(".case-review")).to_contain_text("Queue cleared at 5948.66 s")
    expect(page.locator(".queue-counts summary")).to_contain_text("287 rejected · 198 evicted · 2 cancelled")
    page.locator(".queue-counts summary").tap()
    expect(page.locator(".queue-counts")).to_contain_text("341 followed the ID leaving")
    page.locator(".queue-counts summary").tap()
    people = page.locator(".case-friends li span")
    expect(people).to_have_count(4)
    names = people.all_text_contents()
    expect(page.locator("#caseCompare")).to_have_text("Try Medium Turbo")
    page.locator("#caseCompare").tap()
    replay_ready(page)
    pair = page.locator(".paired-reach")
    expect(pair.locator("em")).to_have_count(2)
    expect(pair).to_contain_text("Before · Medium Fast")
    expect(pair).to_contain_text("Now · Medium Turbo")
    page.locator(".replay-live").tap()
    slider.press("End")
    after = pair.locator("b").all_text_contents()
    slider.press("Home")
    assert after != pair.locator("b").all_text_contents()
    slider.press("End")
    assert after == pair.locator("b").all_text_contents()
    page.locator(".replay-more").tap()
    expect(pair).to_be_visible()
    page.locator(".replay-details").tap()
    expect(page.locator(".case-change")).to_contain_text("Medium Fast → Medium Turbo", timeout=TIMEOUT)
    assert names == people.all_text_contents()
    expect(page.locator(".case-change")).to_contain_text("Last delivery was")
    check_width(page)
    page.locator("#caseReplay").tap()
    replay_ready(page)
    # Details do not change the time axis.
    expect(page.locator(".replay-speed")).to_have_value("0.5")
    slider.evaluate("""slider => {
        slider.value = Number(slider.max)-0.25;
        slider.dispatchEvent(new Event("input", {bubbles:true}));
    }""")
    page.locator(".replay-play").tap()
    expect(page.locator(".case-outcome")).to_be_visible(timeout=20_000)
    assert slider.evaluate("el => Math.abs(el.valueAsNumber - Number(el.max)) < 1e-6")
    times = page.locator(".case-friends li b").all_text_contents()
    last = max(float(t.split()[0]) / (1000 if t.endswith(" ms") else 1) for t in times)
    assert abs(last - 49.09) < 0.01 and abs(float(slider.get_attribute("max")) - 3155.8673) < 0.001
    expect(page.locator(".case-clock").first).to_contain_text("Last delivery")
    page.locator("#caseChoose").tap()
    page.locator('[data-story="lone"]').tap()
    replay_ready(page)
    page.locator(".replay-details").tap()
    expect(page.locator("#caseCompare")).to_have_text("Try 15 beacons")
    page.locator("#caseCompare").tap()
    replay_ready(page)
    expect(pair).to_contain_text("Now · 15 beacons")
    page.locator(".replay-details").tap()
    expect(page.locator(".case-change")).to_contain_text("10 beacons → 15 beacons", timeout=TIMEOUT)
    expect(page.locator("#caseCompare")).to_have_text("Try 10 beacons")
    page.locator("#caseAdjust").tap()
    expect(page.locator("#shuffle")).to_be_hidden()
    page.locator("#users").tap()
    expect(page.locator("#casePopulation input")).to_have_count(1)
    page.locator("#casePopulation input").fill("100")
    page.locator("#casePopulation button").tap()
    ready(page)
    page.locator("#caseUpdate").tap()
    replay_ready(page)
    # The population change also scales the offered message rate. Check
    # both full-run totals and the two settings in this short run's Review.
    expect(pair.locator("span > small")).to_have_text(["498", "98"])
    expect(page.locator(".case-change")).to_contain_text("500 handhelds → 100 handhelds")
    expect(page.locator(".case-change")).to_contain_text("330 messages/h → 66 messages/h")
    expect(page.locator(".case-name")).to_contain_text("Camp AC")
    page.locator("#caseAdjust").tap()
    page.locator("#leaveStory").tap()
    page.locator("#sheet").tap()
    expect(page.locator("#shuffle")).to_be_visible()
    expect(page.locator("#caseUpdate")).to_be_hidden()
    print("One-tap comparisons, full group timeline, population and scenario exit passed", flush=True)


def check_hop_change(page):
    choose_scenario(page, "day")
    replay_ready(page)
    page.locator(".replay-details").tap()
    page.locator("#caseAdjust").tap()
    page.locator("#hops").fill("1")
    ready(page)
    page.locator("#caseUpdate").tap()
    replay_ready(page)
    pair = page.locator(".paired-reach")
    expect(pair).to_contain_text("Before · 3 hops")
    expect(pair).to_contain_text("Now · 1 hop")
    expect(page.locator(".replay-hops button span")).to_have_text(["Direct", "Hop 1"])
    page.locator(".replay-live").tap()
    page.locator(".replay-seek").press("End")
    # The faster run can be over while the earlier message is still queued.
    # Both recorded totals must remain visible alongside the equal-time counts.
    before, after = map(int, pair.locator("span > small").all_text_contents())
    assert before == 440 and after == 219
    assert int(pair.locator("b").first.inner_text()) <= before
    assert int(pair.locator("b").last.inner_text()) == after
    page.locator(".replay-details").tap()
    change = "more" if after > before else "fewer"
    expect(page.locator(".case-change")).to_contain_text(f"{abs(after - before)} {change} reached")
    print("Hop limit, equal-time signal comparison and full-run totals passed", flush=True)


def desktop(page):
    page.locator("#metrics").click()
    report = page.locator("#body")
    expect(report).not_to_contain_text("The map stays on Propagation only")
    expect(report).to_contain_text("Background DMs received / requested")
    expect(report).to_contain_text("Queue rejects and evictions by 5:00")
    for label in ("Direct RF reach", "RF reception", "Channel busy", "Fleet median"):
        expect(report.locator(".data").filter(has_text=label).locator("b")).to_have_text(re.compile(r"\d+"))
    page.locator("#close").click()
    check_group(page)
    presets = page.locator("#preset option").all_text_contents()
    assert {"LongFast", "LongTurbo", "MediumFast"} <= set(presets)
    page.locator("#hops").fill("0")
    ready(page)
    expect(page.locator("#hopHint")).to_contain_text("Direct only")
    page.locator("#hops").fill("7")
    ready(page)
    expect(page.locator("#hopHint")).to_contain_text("Hypothetical")
    page.locator("#reachCard").click()
    page.locator("#trySettings").click()
    expect(page.locator("#checkStatus")).to_have_text("Comparison complete", timeout=TIMEOUT)
    variants = page.locator("#planRows tr")
    expect(variants).to_have_count(6)
    expect(page.locator("#planRows")).not_to_contain_text(re.compile("NaN|Infinity|undefined"))
    variants.locator("button").filter(has_text="MediumTurbo · 3").click()
    ready(page)
    expect(page.locator("#preset")).to_have_value("MediumTurbo")
    expect(page.locator("#hops")).to_have_value("3")
    page.locator("#reset").click()
    page.locator("#keepSetup").click()
    expect(page.locator("#preset")).to_have_value("MediumTurbo")
    print("Desktop airtime comparison, hop limits and preset selection passed", flush=True)


def exercise(browser, test, width, height, *, reference=False):
    touch = test is not desktop
    page = browser.new_page(viewport={"width": width, "height": height}, is_mobile=touch, has_touch=touch)
    page.set_default_timeout(15_000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("response", lambda r: errors.append(f"{r.status} {r.url}") if r.status >= 400 else None)
    page.route("**/*", lambda route: route.continue_() if route.request.url.startswith(URL) else route.abort())
    try:
        # Hold the reference modem fixed for recorded packet timelines.
        page.goto(URL + ("?preset=MediumFast" if reference else ""))
        ready(page)
        test(page)
        assert not errors, errors
    except Exception:
        print(f"Failed at {width} × {height}. Browser errors: {errors}", flush=True)
        raise
    finally:
        page.close()


if __name__ == "__main__":
    expect.set_options(timeout=15_000)
    with sync_playwright() as playwright:
        chromium = shutil.which("chromium") or shutil.which("chromium-browser")
        browser = playwright.chromium.launch(executable_path=chromium, args=["--disable-dev-shm-usage"])
        exercise(browser, mobile, 393, 852)
        exercise(browser, desktop, 1440, 900)
        exercise(browser, check_scenario_link, 320, 640)
        exercise(browser, check_camp_relays, 320, 640)
        exercise(browser, check_single, 393, 852, reference=True)
        exercise(browser, check_ack_waves, 320, 640)
        exercise(browser, check_quick_test, 320, 640, reference=True)
        exercise(browser, check_hop_change, 393, 852, reference=True)
        browser.close()
