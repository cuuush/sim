"""Check mobile preview recalculation through the real map controls and worker.

Use FOREST_MESH_URL as in scripts/check_ui.py. A listener observes job IDs,
sender poses and the returned radio count without replacing worker results.
"""
import shutil

from playwright.sync_api import expect, sync_playwright

from check_ui import URL, TIMEOUT, ready


def check(browser):
    page = browser.new_page(viewport={"width": 393, "height": 852}, is_mobile=True, has_touch=True)
    page.set_default_timeout(TIMEOUT)
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.add_init_script("""
      const send = Worker.prototype.postMessage;
      const attached = new WeakSet();
      window.jobs = {};
      Worker.prototype.postMessage = function (job, ...args) {
        if (!attached.has(this)) {
          this.addEventListener('message', ({data}) => {
            if (!data.direct || !jobs[data.id]) return;
            jobs[data.id].count = data.direct.length;
            jobs[data.id].hits = data.result?.trials[0]?.messageHits;
            jobs[data.id].camp = [...data.direct.slice(jobs[data.id].users)];
            window.latestSelection = jobs[data.id];
          });
          attached.add(this);
        }
        if (job.source != null && job.key != null && !job.live && !job.timing) {
          const {source, c, base, id} = job;
          const radio = base?.nodes[source];
          jobs[id] = {id, source, users:c.users, beacons:c.beacons,
            preset:c.preset, hops:c.hops, power:c.power, carry:radio?.carry,
            efExperiment:c.efExperiment, key:job.key, event:c.eventMode,
            allCarry:base?.nodes.filter(n => !n.beacon).map(n => n.carry),
            pose:radio && [radio.radioId, radio.x, radio.y, radio.beacon]};
        }
        return send.call(this, job, ...args);
      };
    """)
    page.goto(URL)
    ready(page)
    element = page.locator

    def sheet(opened):
        if (element("#sheet").get_attribute("aria-expanded") == "true") != opened:
            element("#sheet").tap()

    def sender(index):
        sheet(False)
        element("#sender").tap()
        element("#nodeChoice").select_option(str(index))
        element("#zoomTo").tap()
        ready(page)
        expect(element("#scale")).to_have_text("5 ft")

    def advanced(name, value):
        sheet(True)
        element("#advanced").tap()
        element(f"#tuning [name={name}]").fill(str(value))
        element("#tuning .accent").tap()

    last = 0

    def result(users, beacons, zoomed=True):
        nonlocal last
        ready(page)
        r = page.evaluate("latestSelection")
        assert r["id"] > last, r
        last = r["id"]
        assert (r["users"], r["beacons"], r["count"]) == (users, beacons, users + beacons), r
        expect(element("#reachCard")).to_contain_text("Preview")
        if zoomed:
            expect(element("#scale")).to_have_text("5 ft")
        return r

    # The wiki link, simulator and paired offline Sherwood run must agree.
    # Avoid prior settings or saved layouts affecting the incoming example.
    page.goto(URL + '?scene=day&source=71')
    ready(page)
    sample = page.evaluate('latestSelection')
    assert (sample['source'], sample['hits']) == (70, 235), sample
    sheet(True)
    element('.fleet-stops [value="250"]').tap()
    ready(page)
    resized = page.evaluate('latestSelection')
    assert (resized['pose'], resized['users'], resized['hits']) == (sample['pose'], 250, 145), resized
    element('.fleet-stops [value="500"]').tap()
    ready(page)
    assert page.evaluate('latestSelection.hits') == 235
    sheet(False)
    element("#recipient").tap()
    element('[data-send="group"]').tap()
    expect(element('#groupSize')).to_have_value('2')
    expect(element('#roster button')).to_have_attribute("data-member", "450")
    element('#close').tap()
    sender(274)
    result(500, 10)
    sheet(True)
    element("#beacons").fill("0")
    removed = result(500, 0)
    assert removed["source"] == 274
    expect(element("#sourceText")).to_have_text("Node 275")
    element("#beacons").fill("10")
    element("#beacons").fill("3")
    restored = result(500, 3)
    assert restored["pose"] == removed["pose"]
    advanced("mast", 7)
    taller = result(500, 3)
    assert taller["pose"] == removed["pose"] and taller["camp"] != restored["camp"]
    sheet(False)
    # Blank ground dismisses the signal, without forgetting the sender.
    page.touchscreen.tap(112, 275)
    expect(element("#reachCard")).to_be_hidden()
    sheet(True)
    element('.fleet-stops [value="250"]').tap()
    half = result(250, 3)
    assert half["pose"] == removed["pose"]
    expect(element("#usersExact")).to_have_value("250")
    element("#users").fill("80")
    fewer = result(80, 3)
    assert fewer["pose"] == removed["pose"]
    element("#carry").tap()
    element("#carry-pack").fill("100")
    element("#carryForm .accent").tap()
    packs = result(80, 3)
    assert packs["pose"] == removed["pose"] and set(packs["allCarry"]) == {1}
    element("#usersExact").fill("250")
    element("#usersExact").press("Enter")
    expanded = result(250, 3)
    assert expanded["pose"] == removed["pose"] and set(expanded["allCarry"]) == {1}
    element("#users").fill("80")
    small = result(80, 3)
    for selector, value, key in [("#power", 19, "power"), ("#hops", 2, "hops")]:
        element(selector).fill(str(value))
        current = result(80, 3)
        assert current[key] == value and current["key"] == small["key"]
    element("#preset").select_option("MediumFast")
    assert result(80, 3)["preset"] == "MediumFast"
    element("#efExperiment").check()
    exp = result(80, 3)
    assert exp["efExperiment"] and exp["event"]
    element("#efExperiment").uncheck()
    assert not result(80, 3)["efExperiment"]
    sender(81)
    result(80, 3)
    sheet(True)
    element("#usersExact").fill("96")
    element("#usersExact").press("Enter")
    shifted = result(96, 3)
    assert shifted["source"] == 97 and shifted["pose"][0] == 1 and shifted["pose"][3]
    expect(element("#sourceText")).to_have_text("Beacon 2")
    sheet(True)
    element("#beacons").fill("0")
    fallback = result(96, 0, zoomed=False)
    assert fallback["source"] < 96 and not fallback["pose"][3]
    assert not errors, errors
    print("PASS selected sender, 5 ft zoom, fresh RF and packet previews, rapid edits and removed beacon")
    page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"), args=["--disable-dev-shm-usage"])
        check(browser)
        browser.close()
