"""Check click-to-drag on the source map using real Chromium pointer streams.

Run python3 scripts/check_map_drag.py. Local files are served via Playwright
routes. Only the camera and read-only positions are exposed to the test.
"""
from pathlib import Path
import shutil
from playwright.sync_api import expect, sync_playwright

from check_ui import ready, TIMEOUT

ROOT = Path(__file__).resolve().parents[1] / "web"
URL = "http://localhost.test/"
PROBE = """
window.dragCheck = {
  focus(id) { map.focus(id); },
  read(id) {
    const p = base.nodes[id], rect = map.canvas.getBoundingClientRect();
    const [x, y] = map.screen(map.scene.nodes[id]);
    return {
      camera: [map.cx, map.cy, map.zoom], xy: [p.x, p.y],
      screen: [rect.x + x, rect.y + y], source, visible: map.signalVisible,
      beacon: c.users, pointers: map.pointers.size,
    };
  }
};
"""


def local(route):
    url = route.request.url
    if not url.startswith(URL):
        return route.abort()
    file = ROOT / (url[len(URL):].split("?")[0] or "index.html")
    if not file.is_file() or ROOT not in file.resolve().parents:
        return route.abort()
    if file.name == "app.mjs":
        return route.fulfill(content_type="text/javascript", body=file.read_text() + PROBE)
    route.fulfill(path=file, content_type="text/javascript" if file.suffix == ".mjs" else None)


def check(browser, touch):
    page = browser.new_page(viewport={"width": 393 if touch else 1320, "height": 852},
                            has_touch=touch, is_mobile=touch)
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.route("**/*", local)
    page.goto(URL + "?quiet=1")
    ready(page)
    cdp = page.context.new_cdp_session(page)
    el = page.locator
    if touch:
        el("#sheet").tap()
    el("#users").fill("80")
    if touch:
        el("#sheet").tap()
    ready(page)

    def read(i):
        return page.evaluate("i => dragCheck.read(i)", i)

    def focus(i):
        page.evaluate("i => dragCheck.focus(i)", i)
        page.wait_for_function("() => !document.querySelector('#metrics').disabled", timeout=TIMEOUT)
        where = read(i)
        assert page.evaluate("([x,y])=>document.elementFromPoint(x,y)?.id==='map'", where["screen"]), where
        return where

    def drag(start, pinch=False):
        x, y = start
        if touch:
            def event(kind, points):
                cdp.send("Input.dispatchTouchEvent", {
                    "type": kind, "touchPoints": [
                        {"x": a, "y": b, "id": i + 1} for i, (a, b) in enumerate(points)
                    ],
                })
            event("touchStart", [(x, y)])
            event("touchMove", [(x + 17, y)])
            if pinch:
                event("touchStart", [(x + 17, y), (x - 12, y)])
                event("touchMove", [(x + 55, y), (x - 44, y)])
            else:
                event("touchMove", [(x + 44, y)])
            event("touchEnd", [])
        else:
            page.mouse.move(x, y)
            page.mouse.down()
            page.mouse.move(x + 44, y, steps=4)
            page.mouse.up()

    def pan(i):
        before = focus(i)
        drag(before["screen"])
        after = read(i)
        assert after["xy"] == before["xy"] and after["source"] == before["source"], (before, after)
        assert after["camera"] != before["camera"] and not after["pointers"], (before, after)

    tap = page.touchscreen.tap if touch else page.mouse.click
    beacon = read(0)["beacon"]
    assert beacon == 80
    # A hidden bystander acts like blank ground. In receiver mode all
    # radios are shown again, and the chosen endpoint keeps a visible ring.
    el("#layers").click()
    el("#layer-users").uncheck()
    el("#layers").click()
    tap(*focus(1)["screen"])
    assert read(1)["source"] == 0 and not read(1)["visible"]
    el("#recipient").click()
    el('[data-send="one"]').click()
    tap(*focus(1)["screen"])
    ready(page)
    expect(el("#modeName")).to_have_text("Direct")
    tap(*focus(1)["screen"])
    ready(page)
    assert read(1)["source"] == 1
    page.reload()
    ready(page)
    assert read(0)["source"] == 0 and read(0)["visible"]
    for i in (0, 1, beacon):
        # Even the default preview radio needs an explicit selection.
        pan(i)
        tap(*focus(i)["screen"])
        ready(page)
        before = read(i)
        assert before["source"] == i and before["visible"], before
        if touch:
            drag(before["screen"], pinch=True)
            after = read(i)
            assert after["xy"] == before["xy"] and after["camera"][2] > before["camera"][2]
            before = focus(i)
        drag(before["screen"])
        ready(page)
        after = read(i)
        assert after["xy"] != before["xy"] and after["camera"] == before["camera"], (before, after)
        assert after["source"] == i and not after["pointers"]
        if i == 0:
            el("#recipient").click()
            el('[data-send="one"]').click()
            expect(el("#mapPick")).to_be_visible()
            pan(i)
            el("#cancelPick").click()
            el("#close").click()
        x, y = focus(i)["screen"]
        tap(x - 65, y - 56)
        assert not read(i)["visible"]
        pan(i)
        print("PASS", "touch" if touch else "mouse", "radio", i, flush=True)

    assert not errors, errors
    cdp.detach()
    page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        chromium = pw.chromium.launch(executable_path=shutil.which("chromium"), args=["--disable-dev-shm-usage"])
        for mobile in (False, True):
            check(chromium, mobile)
        chromium.close()
