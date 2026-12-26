"""Mobile broadcast controls with actual simulation results and deferred RF tiles.

Run against the local site as in check_ui.py. The test temporarily queues the
worker's real grid replies to exercise redraws after the clock has stopped.
"""
import shutil

from playwright.sync_api import expect, sync_playwright

from check_ui import URL, TIMEOUT, ready, replay_ready


def check(browser):
    page = browser.new_page(viewport={"width": 393, "height": 852}, is_mobile=True, has_touch=True)
    page.set_default_timeout(TIMEOUT)
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.add_init_script("""
      window.pendingTiles = [];
      window.deferTiles = true;
      window.Worker = class extends Worker {
        constructor(...args) {
          super(...args);
          this.addEventListener('message', event => {
            if (deferTiles && event.data.grid) {
              event.stopImmediatePropagation();
              pendingTiles.push({worker:this, event});
            }
          });
        }
      };
    """)
    page.goto(URL)
    ready(page)
    page.evaluate("""async () => {
      const {PulseLayer} = await import('./app.mjs');
      const paint = PulseLayer.prototype.paint;
      PulseLayer.prototype.paint = function(ctx, active, time, ...args) {
        const r = paint.call(this, ctx, active, time, ...args);
        if (!this.fields || !this.trial.forward) return r;
        window.events ??= this.trial.events;
        const i = this.overview?.inspect;
        window.frame = {i, time, active};
        if (i >= 0) {
          const m = this.fields.margins;
          const tile = this.fields.raster && m[i] === m[0] ? this.initial : this.tiles.get(m[i]);
          frame.complete = !!tile?.grid;
          frame.area = this.image.data.filter((a, k) => k % 4 === 3 && a >= 45).length;
        }
        return r;
      };
    }""")
    el = page.locator
    el("#pulse").tap()
    replay_ready(page)
    slider = el(".replay-seek")
    slider.press("Home")
    expect(el(".replay-play")).to_have_text("Play")
    el(".replay-next").tap()
    page.wait_for_function("frame.i === 0 && frame.time === events[0].t")
    assert page.evaluate("frame.area > 0 && frame.active.includes(0)")
    expect(el(".replay-delivery b")).to_have_text("0 / 499")
    el(".replay-next").tap()
    page.wait_for_function("frame.i === 1 && frame.time === events[1].t")
    assert page.evaluate("!frame.complete")
    page.wait_for_function("""pendingTiles.some(({event:{data:d}}) =>
      !d.local && d.from === events[1].from && d.snapshot === events[1].snapshot)""")
    page.evaluate("""() => {
      deferTiles = false;
      for (const {worker,event} of pendingTiles.splice(0)) worker.onmessage(event);
    }""")
    page.wait_for_function("frame.complete && frame.area > 0")
    assert page.evaluate("frame.i === 1 && frame.time === events[1].t")
    if page.evaluate("events[2]?.t === events[1].t"):
        el(".replay-next").tap()
        page.wait_for_function("frame.i === 2 && frame.time === events[1].t && frame.area > 0")
        el(".replay-prev").tap()
        page.wait_for_function("frame.i === 1 && frame.time === events[1].t && frame.area > 0")
    el(".replay-prev").tap()
    page.wait_for_function("frame.i === 0 && frame.time === events[0].t && frame.area > 0")
    # Find an overlap from this actual simulation rather than fixing a seed-specific time.
    slider.evaluate("""slider => {
      const later = events.find((e,i) => i && events[i-1].end - e.t > 0.002);
      slider.value = later.t + 0.001;
      slider.dispatchEvent(new Event('input', {bubbles:true}));
    }""")
    page.wait_for_function("frame.active.length > 1 && frame.i === frame.active.at(-1) && frame.area > 0")
    # Pause immediately to keep the same short packet in flight even on a slow host.
    el(".replay-play").evaluate("button => {button.click(); button.click()}")
    page.wait_for_function("frame.i >= 0 && frame.area > 0")
    el(".replay-play").tap()
    page.wait_for_function("frame.i === -1")
    slider.press("End")
    expect(el(".replay-play")).to_have_text("Replay")
    page.wait_for_function("frame.i === -1 && !frame.active.length")
    assert not errors, errors
    print("PASS broadcast step, rewind, late RF grid, overlapping packets, resume and end")
    page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"), args=["--disable-dev-shm-usage"])
        check(browser)
        browser.close()
