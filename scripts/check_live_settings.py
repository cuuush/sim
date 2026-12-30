"""Verify Network load preferences reach real worker simulations on phone and desktop.

Serve the app as in scripts/check_ui.py and set FOREST_MESH_URL to the root.
The browser exercises the real worker. The listener observes only compact
summaries of its requests and results and never supplies synthetic responses.
"""
import json
import re
import shutil
from playwright.sync_api import expect, sync_playwright

from check_ui import TIMEOUT, check_width, choose_scenario, exercise, ready, replay_ready


# Record only final map and scenario calculations. Private replies, map
# rendering requests and intermediate worker status updates are excluded.
OBSERVE = """
window.packetRuns = [];
window.loads = [];
window.samples = [];
window.Worker = class extends Worker {
  constructor(...args) {
    super(...args);
    const jobs = new Map();
    this.observe = m => {
      if (m.live) loads.push(m.id);
      if (m.live === false && !m.timing && m.c) {
        const { users, preset, power, messagesPerHour, burst, burstWindow, packetSize, hops, mixedTraffic } = m.c;
        jobs.set(m.id, { selectedAt: m.forecast?.at, source: m.source, dm: m.dm, move: m.c.move, setMotion: m.c.setMotion, turnover: m.c.turnover, users, preset, power, messagesPerHour, burst, burstWindow,
                         packetSize, hops, mixedTraffic });
      }
    };
    this.addEventListener('message', ({ data }) => {
      for (const {t, row, walk, meter, busy, health} of data.samples ?? [])
        window.samples.push({ id: data.id, t, walk, rate: row.rate, edits: row.edits,
          requests: row.requests, tx: row.tx, relays: row.relays, dmRelays: row.dmRelays,
          meter, busy, pending: health.network.pending, drops: health.network.drops, sent: row.byType });
      const job = jobs.get(data.id);
      if (!job || !data.direct) return;
      const result = data.quiet ?? data.result;
      const trial = result?.trials[0];
      const messages = result?.load?.messages ?? [];
      const surge = messages.filter(m => m.burst);
      window.packetRuns.push({
        ...job, forecast: trial?.live, isolated: !!data.quiet, texts: messages.length, surge: surge.length,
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


def check_area_map(page):
    el = page.locator
    original = page.viewport_size
    page.wait_for_function("document.querySelector('.live-time').textContent !== '0:00'")
    el(".live-play").tap()
    el(".live-mix").tap()
    el(".live-mesh").tap()
    # Match the time actually rendered. The worker can already have computed
    # the next few seconds, even when the user pauses.
    assert page.evaluate("""() => {
      const [m,s] = document.querySelector('.live-time').textContent.split(':').map(Number);
      const rows = samples.filter(r => r.t <= 60*m+s);
      const labels = [...document.querySelectorAll('.area-pin b')];
      const keys = [...document.querySelectorAll('.live-keys b')];
      const total = fn => rows.slice(-5).reduce((n,r) => n+fn(r),0);
      const texts = total(r => r.requests.text + r.requests.group + r.requests.dm);
      const summary = texts + ' new texts · ' + total(r => r.relays) + ' relays (' + total(r => r.dmRelays) + ' DM)';
      return labels.length === 14 && labels.every((el,i) =>
        el.textContent === rows.at(-1).meter[i].toFixed(1) + '%') &&
        document.querySelector('.live-relays').textContent === summary &&
        keys.every(el => Number(el.textContent) === rows.slice(-5)
          .reduce((n,r) => n+r.sent[el.dataset.type],0));
    }""")
    expect(el(".live-stacks path")).to_have_count(6)
    expect(el(".live-graph")).to_be_visible()
    expect(el(".live-label")).to_contain_text("transmissions/s")
    for width, height in [(320, 568), (844, 390), (1280, 800), (393, 852)]:
        page.set_viewport_size({"width": width, "height": height})
        el("#fit").tap()
        page.wait_for_function("""() => {
          const pins = [...document.querySelectorAll('.area-pin')].filter(el =>
            getComputedStyle(el).visibility === 'visible').map(el => el.getBoundingClientRect());
          const controls = [...document.querySelectorAll('#live, .zoom, #legend, #panel')].map(
            el => el.getBoundingClientRect()).filter(box => box.width && box.height);
          return pins.length >= (innerWidth === 320 ? 2 : 5) && pins.every((a,i) =>
            a.left >= 0 && a.right <= innerWidth && a.top >= document.querySelector('#map').getBoundingClientRect().top &&
            a.bottom <= innerHeight && ![...controls, ...pins.slice(i+1)].some(b =>
              a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top));
        }""")
        if width == 1280:
            expect(el("#panel #firmware")).to_be_visible()
            assert el(".live-bar").bounding_box()["height"] <= 170
            el('.area-pin[aria-pressed="true"]').click()
            expect(el("#areaDetail")).to_be_visible()
            expect(el("#areaDetail h4")).to_have_text(el(".live-monitor option:checked").text_content())
            el("#areaDetail button").last.click()
            expect(el("#body")).to_contain_text("Relay share of signal time")
            expect(el("#body")).to_contain_text("Of these, DM relays")
            expect(el("#body a[href$='burst-recovery.html']")).to_be_visible()
            el("#close").click()
            page.keyboard.press("Escape")
            expect(el("#areaDetail")).to_be_hidden()
            expect(el("#live")).to_be_visible()
    el('.area-pin[aria-label^="Back 40"]').tap()
    expect(el("#areaDetail")).to_be_visible()
    expect(el("#areaDetail h4")).to_have_text("Back 40")
    expect(el(".live-monitor option:checked")).to_have_text("Back 40")
    expect(el(".live-busy")).to_have_text(el('.area-pin[aria-pressed="true"] b').text_content())
    el(".live-here").tap()
    expect(el(".live-label")).to_contain_text("Channel use by type")
    el(".live-monitor").select_option("0")
    expect(el("#areaDetail")).to_be_hidden()
    el(".live-mesh").tap()
    el(".live-airtime").tap()
    el(".live-play").tap()
    page.set_viewport_size(original)
    print("PASS local map meters, listener selection and Mix counts match displayed worker time", flush=True)


def check_load_layout(page):
    el = page.locator
    original = page.viewport_size
    for width, height in [(320, 568), (844, 390), (393, 852)]:
        page.set_viewport_size({"width": width, "height": height})
        expect(el(".live-graph")).to_be_visible()
        expect(el(".live-unit")).to_have_text("Channel use")
        check_width(page)
        el(".live-tune").tap()
        # Track stays draggable and a large area is available for panning.
        assert el('[data-share="group"]').bounding_box()["width"] >= 80
        panel = el(".live-bar").bounding_box()
        if width > height:
            assert panel["x"] > width * .45
        else:
            legend = el("#legend").bounding_box()
            assert panel["y"] - legend["y"] - legend["height"] > height * .4
        assert el(".live-unit").bounding_box()["x"] + el(".live-unit").bounding_box()["width"] < el(".live-busy").bounding_box()["x"]
        check_width(page)
        el(".live-tune").tap()
        el(".live-fold").tap()
        expect(el(".live-graph")).to_be_hidden()
        expect(el(".live-time")).to_be_visible()
        expect(el(".live-burst, .live-probe")).to_have_count(0)
        el(".live-fold").tap()
        el(".live-mix").tap()
        expect(el(".live-distribution")).to_be_visible()
        el(".live-mesh").tap()
        expect(el(".live-sum")).to_contain_text("TX")
        el(".live-here").tap()
        el(".live-queues").tap()
        expect(el(".live-pending")).to_be_visible()
        el(".live-loss").tap()
        expect(el(".live-lost")).to_be_visible()
        el(".live-airtime").tap()
    page.set_viewport_size(original)
    print("PASS load controls and graph on narrow, landscape and portrait phones", flush=True)


def run(page):
    el = page.locator

    def verify_forecast(result):
        state = result['forecast']
        assert result['at'] == result['selectedAt'] < state['through'], result
        # Compare real samples from the independent running worker, not
        # a station near the sender or the most recently downloaded row.
        if result['at']:
            sample = page.evaluate('''t => samples.find(r => r.id === loads.at(-1) && r.t === t)''', result['at'])
            assert sample and state['walk'] == sample['walk'], (state, sample)
            assert state['drops'] == sample['drops'] and state['networkWaiting'] == sample['pending']
            assert state['meter'] == sample['meter'] and state['busy'] == sample['busy']
        assert result['busy'] is not None and state['requests'] >= 1

    def verify(label, targets, burst=25, move=False, forecast=False):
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
        if forecast:
            # Fresh after a setup change. The scheduled 120s surge has not
            # occurred just because the user closed the panel.
            verify_forecast(result)
            assert result['at'] < 120 and result['forecast']['rate'] == 0
            for key in ('at', 'waypoint', 'texts', 'surge', 'sizes', 'public', 'burstAt'):
                expected.pop(key)
            assert all(result[k] == v for k, v in expected.items()), (label, result)
            print(f"PASS {label} at live second {result['at']} before the surge", flush=True)
            return
        assert not result.get('forecast')
        assert all(result[k] == v for k, v in expected.items()), (label, result)
        assert result["onAir"] > 0 and result["busy"] is not None, (label, result)
        assert result["probeTx"] > 0, (label, result)
        print(f"PASS {label}, {result['onAir']} public surge texts started before the probe, "
              f"{result['targets']} selected recipients, sender {result['busy']:.1f}% busy", flush=True)

    # Keep the fixture small while using the real site, radio and channel model.
    if el("#sheet").get_attribute("aria-expanded") == "false":
        el("#sheet").tap()
    el("#users").fill("80")
    el("#sheet").tap()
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
    check_area_map(page)
    # 80 fully participating users, 0.25 public + 0.40 group + 0.15 DMs per hour.
    expect(el(".live-exact")).to_have_value("64")
    for rate in ["0.25", "0.5", "4"]:
        el(".live-speed").select_option(rate)
        expect(el(".live-speed")).to_have_value(rate)
    el(".live-play").tap()
    clock = el(".live-time").text_content()
    el(".live-tune").tap()
    el('[data-share="group"]').fill("100")
    el(".live-volume").fill("2000")
    expect(el(".live-state")).to_have_text("On play")
    expect(el(".live-exact")).to_have_value("24000")
    expect(el(".live-pace")).to_have_text("≈6.7/s")
    expect(el(".live-time")).to_have_text(clock)
    el(".live-play").tap()
    page.wait_for_function("samples.filter(s => s.rate === 24000 && s.requests.group > 0).length > 2")
    el(".live-stop").tap()
    expect(el(".live-pace")).to_have_text("Off")
    el(".live-move").tap()
    page.wait_for_function("samples.at(-1).walk > 3 && samples.at(-1).rate === 0")
    el(".live-move").tap()
    page.wait_for_function("samples.some(s => s.edits?.walking === false)")
    page.wait_for_function("samples.at(-1).t > samples.find(s => s.edits?.walking === false).t + 3")
    live = page.evaluate("({ loads, samples })")
    rows = live["samples"]
    assert len(live["loads"]) == 1 and all(r["id"] == live["loads"][0] for r in rows)
    assert [r["t"] for r in rows] == list(range(1, len(rows) + 1))
    assert all(not r["requests"]["dm"] and not r["requests"]["text"] for r in rows if r["rate"] == 24000)
    assert all(not sum(r["requests"].values()) for r in rows if not r["rate"])
    assert any(r["relays"] for r in rows if not r["rate"])
    assert rows[-1]["walk"] == rows[-4]["walk"] > 0
    expect(el(".live-changes")).to_have_attribute("d", re.compile("M.*"))
    el(".live-stop").tap()
    expect(el(".live-exact")).to_have_value("24000")
    el(".live-exact").fill("60")
    expect(el(".live-pace")).to_have_text("≈1 / 60 s")
    expect(el(".live-volume")).to_have_attribute("aria-valuetext", "60 new texts per hour across the mesh")
    el(".live-stop").tap()
    print("PASS live rate, split, pause, move and hold share one worker history", flush=True)
    # A paused view must resume exactly where it left off, including graph
    # history. While playing, it should keep advancing behind map forecasts.
    page.wait_for_function("samples.at(-1).rate === 0")
    el(".live-play").tap()
    clock = el(".live-time").text_content()
    trace = el(".live-changes").get_attribute("d")
    el("#loadTest").tap()
    ready(page)
    preview = page.evaluate("packetRuns.at(-1)")
    verify_forecast(preview)
    assert preview['forecast']['walk'] > 0 and not preview['forecast']['walking']
    el("#loadTest").tap()
    expect(el(".live-time")).to_have_text(clock)
    expect(el(".live-changes")).to_have_attribute("d", trace)
    expect(el(".live-speed")).to_have_value("4")
    el(".live-play").tap()
    el("#loadTest").tap()
    start = page.evaluate("samples.at(-1).t")
    page.wait_for_function("t => samples.at(-1).t > t+5", arg=start)
    el("#pulse").tap()
    replay_ready(page)
    sent = page.evaluate("packetRuns.at(-1)")
    assert sent['at'] > preview['at']
    verify_forecast(sent)
    el(".replay-close").tap()
    el("#loadTest").tap()
    assert page.evaluate("loads.length === 1 && samples.every((s,i) => s.t === i+1)")
    print("PASS matched forecasts, paused graph and continuous clock behind the map", flush=True)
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
    for key, value in [("hops", 1), ("power", 19), ("burst", 25), ("burstWindow", 0), ("packetSize", 81)]:
        el("#stress-" + key).fill(str(value))
    el("#trafficChannel").select_option("0")
    el("#watchTraffic").tap()
    expect(el(".live-play")).to_be_visible(timeout=TIMEOUT)
    el("#loadTest").tap()
    verify("return from Live", 79, forecast=True)
    page.reload()
    verify("reload", 79)
    el("#pulse").tap()
    replay_ready(page)
    verify("manual broadcast", 79)
    el(".replay-close").tap()

    el("#loadTest").tap()
    expect(el(".live-exact")).to_have_value("0", timeout=TIMEOUT)
    el(".live-settings").tap(timeout=TIMEOUT)
    expect(el("#trafficChannel")).to_have_value("0")
    expect(el("#stress-burst")).to_have_value("25")
    el("#watchTraffic").tap()
    el("#loadTest").tap()
    verify("reopen and leave live", 79)  # Retain the message already sent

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

    # Departure parameters persist. Only explicit movement in the current
    # session should advance the audience while warming up background traffic.
    el("#loadTest").tap()
    el(".live-settings").tap(timeout=TIMEOUT)
    el("#stress-burst").fill("10")
    el("#stress-setMotion").select_option("all")
    el("#stress-move").check()
    el("#watchTraffic").tap()
    expect(el(".live-play")).to_be_visible(timeout=TIMEOUT)
    el("#loadTest").tap()
    expect(el("#modeName")).to_have_text("Direct")
    verify("apply walk to map", 1, burst=10, move=True, forecast=True)
    el("#loadTest").tap()
    el(".live-settings").tap(timeout=TIMEOUT)
    expect(el("#applyTimed")).to_have_count(0)
    expect(el("#stress-move")).to_be_checked()
    expect(el("#stress-burst")).to_have_value("10")
    page.reload()
    verify("reload with stationary audiences", 79, burst=10)
    assert page.evaluate("packetRuns.at(-1).setMotion") == "all"
    expect(el("#crowdMotion")).to_be_hidden()

    # Changes made in Live should persist even when reloading in place.
    el("#loadTest").tap()
    el(".live-settings").tap(timeout=TIMEOUT)
    el("#stress-burst").fill("15")
    page.reload()
    verify("reload during Live", 79, burst=15)
    el("#recipient").tap()
    el("#isolate").check()
    el("#sendNow").tap()
    ready(page)
    quiet = page.evaluate("packetRuns.at(-1)")
    assert quiet["isolated"] and quiet["surge"] == 0 and quiet["busy"] is None, quiet
    print("PASS explicit propagation-only comparison carries no background packets", flush=True)

    # Replace the scenario walk with a staggered departure.
    choose_scenario(page, "exit")
    replay_ready(page)
    assert page.evaluate("packetRuns.at(-1).at") == 10
    el("#loadTest").tap()
    el(".live-settings").tap(timeout=TIMEOUT)
    el("#stress-turnover").check()
    el("#stress-burst").fill("0")
    el("#watchTraffic").tap()
    expect(el(".live-play")).to_be_visible(timeout=TIMEOUT)

    def breakdown():
        el(".live-health").tap()
        expect(el("#body")).to_contain_text("All signals added up")
        expect(el("#body")).to_contain_text("Relay share of signal time")
        expect(el("#body")).to_contain_text("Channel use · local listener")
        el("#body summary").filter(has_text="What used this meter?").tap()
        expect(el("#body details[open]")).to_contain_text("failed payload checks")
        assert all(k not in el("#body").inner_text() for k in ["NaN", "Infinity", "undefined"])
        check_width(page)
        el("#close").tap()

    breakdown()
    el("#loadTest").tap()
    ready(page)
    last = page.evaluate("packetRuns.at(-1)")
    assert last["turnover"] and last["move"] and last["at"] == 130 and last["waypoint"] == 2, last
    page.reload()
    ready(page)
    restored = page.evaluate("packetRuns.at(-1)")
    assert restored["turnover"] and not restored["move"] and restored["waypoint"] == 0, restored
    print("PASS staggered departure settings persist without starting on reload", flush=True)

    # The desktop panel must affect the active worker, persist on exit
    # and still leave the same settings for a normal broadcast.
    page.set_viewport_size({"width": 1280, "height": 800})
    el("#loadTest").click()
    expect(el(".live-play")).to_be_visible(timeout=TIMEOUT)
    for selector, value in (("#preset", "MediumFast"), ("#hops", "2"), ("#users", "120")):
        previous = page.evaluate("loads.length")
        if selector == "#preset":
            el(selector).select_option(value)
        else:
            el(selector).fill(value)
        page.wait_for_function("n => loads.length > n", arg=previous, timeout=TIMEOUT)
        expect(el(".live-play")).to_be_visible(timeout=TIMEOUT)
    el(".live-close").click()
    ready(page)
    restored = page.evaluate("packetRuns.at(-1)")
    assert restored["preset"] == "MediumFast" and restored["hops"] == 2 and restored["users"] == 120, restored
    print("PASS desktop load radio edits restart the worker and reach the map", flush=True)


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"), args=["--disable-dev-shm-usage"])
        exercise(browser, run, 393, 852)
        browser.close()
