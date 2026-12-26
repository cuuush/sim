"""Run against FOREST_MESH_URL as in check_ui.py. Observe actual worker
samples and canvas paints without intercepting or delaying messages.
"""
import shutil

from playwright.sync_api import expect, sync_playwright

from check_ui import URL, TIMEOUT, ready, check_width


def check(browser):
    page = browser.new_page(viewport={"width": 393, "height": 852}, is_mobile=True, has_touch=True)
    page.set_default_timeout(TIMEOUT)
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.add_init_script("""
      window.progressLog = {patches: [], paints: [], finished: false, settled: false};
      window.Worker = class extends Worker {
        constructor(...args) {
          super(...args);
          this.addEventListener('message', ({data}) => {
            if (data.heatProgress) {
              const {completed, radius} = data.heatProgress;
              progressLog.patches.push({id:data.id, completed, radius});
            }
            if (data.heatReady) progressLog.finished = data.id;
          });
        }
      };
      const draw = CanvasRenderingContext2D.prototype.drawImage;
      CanvasRenderingContext2D.prototype.drawImage = function(image, ...args) {
        if (image.width === 210 && image.height === 210) {
          if (this.canvas.id === "waves")
            progressLog.paints.push({legend:document.querySelector("#legend").textContent, strokes:0});
          if (this.canvas.id === "map" && progressLog.finished) progressLog.settled = true;
        }
        return draw.call(this, image, ...args);
      };
      const stroke = CanvasRenderingContext2D.prototype.stroke;
      CanvasRenderingContext2D.prototype.stroke = function(...args) {
        if (this.canvas.id === "waves" && args[0] instanceof Path2D && progressLog.paints.length)
          progressLog.paints.at(-1).strokes++;
        return stroke.apply(this, args);
      };
    """)
    page.goto(URL)
    ready(page)
    page.touchscreen.tap(157, 323)
    page.wait_for_function("progressLog.settled && progressLog.patches.length > 0")
    expect(page.locator("#legend")).to_contain_text("dBm")
    log = page.evaluate("progressLog")
    patches = [p for p in log['patches'] if p['id'] == log['finished']]
    assert patches[0]["completed"] == 256 and patches[-1]["completed"] == 44100
    assert all(a['radius'] <= b['radius'] for a, b in zip(patches, patches[1:]))
    legends = {p['legend'] for p in log['paints'] if 'Drawing coverage' in p['legend']}
    assert len(legends) > 1, log['paints']
    # Understroke and hairline on every preview, through the last fading band.
    assert all(p['strokes'] == 2 for p in log['paints']), log['paints']
    print('PASS coverage sweep', len(patches), 'patches', len(log['paints']), 'outlined paints', flush=True)
    page.goto(URL + '?source=145&inspect=9')
    ready(page)
    page.locator("#showProfile").tap()
    trace = page.locator('.packet-evidence')
    trace.locator('summary').tap(timeout=10000)
    expect(trace).to_contain_text('22 too weak · 1 already receiving')
    expect(trace).to_contain_text('Node 133 began sending a DM')
    expect(trace).to_contain_text('overlapped for 86.0 ms')
    check_width(page)
    page.locator('#close').tap()
    if page.locator("#cancelPick").is_visible():
        page.locator("#cancelPick").tap()
    page.locator('#reachCard').tap()
    row = page.locator('[data-area]').filter(has_text='Ranch Arena')
    expect(row).to_contain_text('92 / 144')
    expect(row).to_contain_text('23 already receiving · 22 too weak · 7 overlaps')
    check_width(page)
    assert not errors, errors
    print('PASS individual DM lock and regional evidence match the offline audit', flush=True)
    page.close()


if __name__ == '__main__':
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"), args=['--disable-dev-shm-usage'])
        check(browser)
        browser.close()
