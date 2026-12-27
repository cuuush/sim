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
            jobs[data.id].camp = [...data.direct.slice(jobs[data.id].users)];
            window.latestSelection = jobs[data.id];
          });
          attached.add(this);
        }
        if (job.source != null && job.key != null && !job.live && !job.timing) {
          const {source, c, base, id} = job;
          const radio = base?.nodes[source];
          jobs[id] = {id, source, users:c.users, beacons:c.beacons,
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
    advanced("users", 80)
    fewer = result(80, 3)
    assert fewer["pose"] == removed["pose"]
    sender(81)
    result(80, 3)
    advanced("users", 96)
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
