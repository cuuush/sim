"""Verify Network load preferences reach actual message simulations on a phone.

Serve the app as in scripts/check_ui.py and set FOREST_MESH_URL to the root.
The browser exercises the real worker. The listener observes only compact
summaries of its requests and results and never supplies synthetic responses.
"""
import json
import shutil
from playwright.sync_api import expect, sync_playwright

from check_ui import TIMEOUT, check_width, choose_scenario, exercise, open_load_setup, ready, replay_ready


# Record only final map and scenario calculations. Private replies, map
# rendering requests and intermediate worker status updates are excluded.
OBSERVE = """
window.packetRuns = [];
window.Worker = class extends Worker {
  constructor(...args) {
    super(...args);
    const jobs = new Map();
    this.observe = m => {
      if (m.live === false && !m.timing && m.c) {
        const { users, preset, power, messagesPerHour, burst, burstWindow, packetSize, hops, mixedTraffic } = m.c;
        jobs.set(m.id, { dm: m.dm, move: m.c.move, turnover: m.c.turnover, users, preset, power, messagesPerHour, burst, burstWindow,
                         packetSize, hops, mixedTraffic });
      }
    };
    this.addEventListener('message', ({ data }) => {
      const job = jobs.get(data.id);
      if (!job || !data.direct) return;
      const result = data.quiet ?? data.result;
      const trial = result?.trials[0];
      const messages = result?.load?.messages ?? [];
      const surge = messages.filter(m => m.burst);
      window.packetRuns.push({
        ...job, isolated: !!data.quiet, texts: messages.length, surge: surge.length,
        onAir: surge.filter(m => m.start !== null && m.start < trial?.at).length,
        burstAt: [...new Set(surge.map(m => m.born))],
        sizes: [...new Set(surge.map(m => m.bytes))],
        public: surge.every(m => !m.private),
        targets: trial?.messageTargets, at: trial?.at, busy: trial?.senderBusy, waypoint: trial?.snapshot,
        probeTx: trial?.events?.length
      });
      jobs.delete(data.id);
    });
  }
  postMessage(message, ...rest) {
    this.observe(message);
    super.postMessage(message, ...rest);
  }
};
"""


def check_load_layout(page):
    el = page.locator
    original = page.viewport_size
    for width, height in [(320, 640), (844, 390), (393, 852)]:
        page.set_viewport_size({"width": width, "height": height})
        expect(el("#loadSetup")).to_be_hidden()
        expect(el(".live-graph")).to_be_visible()
        expect(el(".live-counts")).to_be_visible()
        expect(el(".live-average")).to_be_hidden()
        check_width(page)
        # Leave a working area for the map even on the smallest phone.
        toolbar = el("#legend" if el("#legend").is_visible() else "#trafficLab").bounding_box()
        visible = el(".live-bar").bounding_box()["y"] - toolbar["y"] - toolbar["height"]
        assert visible > height * .25, (width, height, visible)
        el(".live-fold").tap()
        expect(el(".live-graph")).to_be_hidden()
        expect(el(".live-time")).to_be_visible()
        expect(el(".live-burst")).to_be_visible()
        expect(el(".live-unit")).to_have_text("Radio est.")
        check_width(page)
        el(".live-fold").tap()
        expect(el(".live-graph")).to_be_visible()
        open_load_setup(page)
        el("#campToggle").tap()
        expect(el("#liveMast")).to_be_visible()
        check_width(page)
        el("#heightDone").tap()
        expect(el("#loadSetup")).to_be_hidden()
        el(".live-queues").tap()
        expect(el(".live-average")).to_be_visible()
        el(".live-loss").tap()
        expect(el(".live-lost")).to_be_visible()
        el(".live-airtime").tap()
    page.set_viewport_size(original)
    print("PASS load controls and graph on narrow, landscape and portrait phones", flush=True)


def run(page):
    el = page.locator

    def verify(label, targets, burst=25, move=False):
        ready(page)
        result = page.evaluate("packetRuns.at(-1)")
        assert result, label
        texts = round(80 * burst / 100)
        expected = {
            "users": 80, "hops": 1, "messagesPerHour": 0, "burst": burst, "burstWindow": 0,
            "packetSize": 81, "power": 19, "preset": "MediumTurbo", "mixedTraffic": False,
            "isolated": False, "surge": texts, "texts": texts, "sizes": [81], "public": True,
            "burstAt": [120], "dm": targets == 1, "targets": targets,
            "at": 130, "move": move, "waypoint": 2 if move else 0,
        }
        assert all(result[k] == v for k, v in expected.items()), (label, result)
        assert result["onAir"] > 0 and result["busy"] is not None, (label, result)
        assert result["probeTx"] > 0, (label, result)
        print(f"PASS {label}, {result['onAir']} public surge texts started before the probe, "
              f"{result['targets']} selected recipients, sender {result['busy']:.1f}% busy", flush=True)

    # Keep the fixture small while using the real site, radio and channel model.
    if el("#sheet").get_attribute("aria-expanded") == "false":
        el("#sheet").tap()
    el("#advanced").tap()
    el("#tuning [name=users]").fill("80")
    el("#tuning .accent").tap()
    ready(page)
    page.add_init_script(OBSERVE)
    page.reload()
    ready(page)
    before = page.evaluate("packetRuns.at(-1)")
    assert before["preset"] == "MediumTurbo", before
    assert before["surge"] == 0 and before["users"] == 80, before

    el("#loadTest").tap()
    expect(el(".live-play")).to_be_visible(timeout=TIMEOUT)
    check_load_layout(page)
    el(".live-settings").tap(timeout=TIMEOUT)
    expect(el("#stress-preset")).to_have_value("MediumTurbo")
    with page.expect_download() as export:
        el("#downloadLoad").tap()
    snapshot = json.loads(export.value.path().read_text())
    assert snapshot["config"]["preset"] == "MediumTurbo"
    assert snapshot["traffic"]["load"]["health"]["stream"]
    el("#dialogHelp").tap()
    expect(el("#guideText a[href$='faq.html#network-load']")).to_be_visible()
    el("#guideBack").tap()
    expect(el("#hourlyTotal")).to_have_value("52.8")
    el("#stress-traffic").fill("60")
    expect(el("#stress-traffic")).to_have_attribute("aria-valuetext", "60 messages per hour across 80 radios")
    expect(el("#messageCadence")).to_contain_text("1 per radio every 80 min")
    for key, value in [("hops", 1), ("power", 19), ("traffic", 0), ("burst", 25),
                       ("burstWindow", 0), ("packetSize", 81)]:
        el("#stress-" + key).fill(str(value))
    el("#watchTraffic").tap()
    expect(el("#loadSetup")).to_be_hidden()
    open_load_setup(page)
    el("#trafficChannel").select_option("0")
    page.keyboard.press("Escape")
    expect(el("#loadSetup")).to_be_hidden()
    expect(el("#loadSetupToggle")).to_be_focused()
    expect(el(".live-play")).to_be_visible(timeout=TIMEOUT)
    el("#loadTest").tap()
    verify("return from Live", 79)
    page.reload()
    verify("reload", 79)
    el("#pulse").tap()
    replay_ready(page)
    verify("manual broadcast", 79)
    el(".replay-close").tap()

    # Change Timed, then leave directly without switching back to Live.
    el("#loadTest").tap()
    expect(el("#trafficChannel")).to_have_value("0")
    el(".live-settings").tap(timeout=TIMEOUT)
    expect(el("#stress-burst")).to_have_value("25")
    expect(el("#stress-traffic")).to_have_value("0")
    el("#watchTraffic").tap()
    el("#loadModes button").last.tap()
    el(".live-settings").tap(timeout=TIMEOUT)
    el("#stress-traffic").fill("7")
    el("#stress-burst").fill("0")
    el("#watchTraffic").tap()
    expect(el(".live-seek")).to_be_visible(timeout=TIMEOUT)
    el("#loadTest").tap()
    verify("leave Timed", 79)
    page.reload()
    verify("reload after Timed", 79)

    for key, targets in [("day", 79), ("gate", 4), ("stages", 1)]:
        choose_scenario(page, key)
        replay_ready(page)
        verify(key + " scenario", targets)
        el(".replay-close").tap()
        ready(page)
    # A repeated DM case retains the pair in the regular map editor.
    choose_scenario(page, "stages", repeated=True)
    replay_ready(page)
    el(".replay-close").tap()
    expect(el("#modeName")).to_have_text("Direct")
    ready(page)
    el("#pulse").tap()
    replay_ready(page)
    verify("manual DM", 1)
    el(".replay-close").tap()

    # Explicitly applying a timed run should update both the selected DM
    # and the next Live setup, including movement before the probe.
    el("#loadTest").tap()
    el("#loadModes button").last.tap()
    el(".live-settings").tap(timeout=TIMEOUT)
    el("#stress-burst").fill("10")
    el("#stress-move").check()
    el("#applyTimed").tap()
    expect(el("#modeName")).to_have_text("Direct")
    verify("apply Timed to map", 1, burst=10, move=True)
    el("#loadTest").tap()
    el(".live-settings").tap(timeout=TIMEOUT)
    expect(el("#applyTimed")).to_have_count(0)
    expect(el("#stress-move")).to_be_checked()
    expect(el("#stress-burst")).to_have_value("10")
    page.reload()
    verify("reload with applied Timed settings", 79, burst=10, move=True)

    # Changes made in Live should persist even when reloading in place.
    el("#loadTest").tap()
    el(".live-settings").tap(timeout=TIMEOUT)
    el("#stress-burst").fill("15")
    page.reload()
    verify("reload during Live", 79, burst=15, move=True)
    el("#recipient").tap()
    el("#isolate").check()
    el("#sendNow").tap()
    ready(page)
    quiet = page.evaluate("packetRuns.at(-1)")
    assert quiet["isolated"] and quiet["surge"] == 0 and quiet["busy"] is None, quiet
    print("PASS explicit propagation-only comparison carries no background packets", flush=True)

    # A committed Gradual run overrides the scripted Ranch-only departure.
    # The timed draft keeps an independent walk even though both last 10 min.
    choose_scenario(page, "exit")
    replay_ready(page)
    assert page.evaluate("packetRuns.at(-1).at") == 10
    el("#loadTest").tap()

    def profile(key):
        open_load_setup(page)
        option = el(f'[data-profile="{key}"]')
        option.tap()
        expect(option).to_have_attribute("aria-pressed", "true")
        if el("#loadSetup").is_visible():
            page.keyboard.press("Escape")
        expect(el(".live-play")).to_be_visible(timeout=TIMEOUT)

    def breakdown():
        el(".live-health").tap()
        expect(el("#body")).to_contain_text("All signals added up")
        expect(el("#body")).to_contain_text("Relay share of signal time")
        expect(el("#body")).to_contain_text("Radio estimate · chart")
        el("#body summary").filter(has_text="What used this meter?").tap()
        expect(el("#body details[open]")).to_contain_text("failed payload checks")
        assert all(k not in el("#body").inner_text() for k in ["NaN", "Infinity", "undefined"])
        check_width(page)
        el("#close").tap()

    profile("gradual")
    breakdown()
    el("#loadModes button").last.tap()
    profile("walk")
    expect(el(".live-seek")).to_have_attribute("max", "600")
    el(".live-seek").fill("590")
    breakdown()
    el("#loadTest").tap()
    ready(page)
    last = page.evaluate("packetRuns.at(-1)")
    assert last["turnover"] and last["move"] and last["at"] == 130 and last["waypoint"] == 2, last
    page.reload()
    ready(page)
    assert page.evaluate("packetRuns.at(-1).turnover")
    print("PASS Gradual replaces Ranch timing, survives a separate timed test and reload, and both views show local airtime", flush=True)


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"), args=["--disable-dev-shm-usage"])
        exercise(browser, run, 393, 852)
        browser.close()
