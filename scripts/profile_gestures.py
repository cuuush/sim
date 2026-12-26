"""Measure frame intervals in the normal app and radio worker at 393 × 852 DPR 2.

Use --root web or a reference directory extracted with git archive. Exercise
the normal touch handlers with a repeatable path, one input per animation
frame. No forced canvas readbacks. Host results depend on the compositor.
"""
import argparse
import functools
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import shutil
import threading

from playwright.sync_api import sync_playwright


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


GESTURE = r"""
async ([mode, frames]) => {
  const m = window.gestureMap, el = m.canvas, extent = el.getBoundingClientRect();
  const frame = () => new Promise(requestAnimationFrame);
  const delay = ms => new Promise(r => setTimeout(r,ms));
  const metrics = [];
  // Dispatch to the production pointer handlers. Chromium only permits
  // pointer capture during a real hardware event.
  el.setPointerCapture = () => {};
  const x = extent.width/2, y = extent.top + extent.height*0.48;
  const finger = (type,id,dx,dy) => el.dispatchEvent(new PointerEvent('pointer'+type,{
    pointerType:'touch',pointerId:id, clientX:x+dx,clientY:y+dy, bubbles:true
  }));
  for (const [name,cx,cy,zoom,spread,travel] of [
    ['overview',900,820,0.29,0.95,55],
    ['parking',505,829,1.1,0,105],
    ['stage',1219,781,5.7,1.43,48],
    ['close',1228,783,24,1.05,38],
  ]) {
    Object.assign(m, {cx,cy,zoom});
    m.bound();
    m.redraw();
    await delay(400);
    // Avoid dragging a radio when one is under the first pointer.
    const both = spread !== 0;
    const radius = both ? 36 : 0;
    finger('down',1,-radius,0);
    if (both) finger('down',2,radius,0);
    if (m.drag) m.drag.allowed = false;
    let prev = await frame();
    const intervals=[], tx=new Set();
    let draws=0, effects=0;
    const mapDraw = m.draw, liveDraw = m.live?.draw;
    m.draw = function(...args) { draws++; return mapDraw.apply(this,args) };
    if (liveDraw) m.live.draw = function(...args) {
      effects++;
      for(const i of this.air(this.time)) tx.add(this.load.transmissions[i]);
      return liveDraw.apply(this,args)
    };
    const t0=m.live?.time;
    for(let i=1; i<=frames; i++){
      const p = Math.PI*2*i/frames;
      const r = radius * Math.exp(spread * (1-Math.cos(p))/2);
      const dx = travel * Math.sin(p), dy = travel * 0.55 * (1-Math.cos(p));
      finger('move',1,dx-r,dy);
      if (both) finger('move',2,dx+r,dy);
      const next=await frame();
      intervals.push(next-prev);
      prev=next;
    }
    finger('up',1,-radius,0);
    if (both) finger('up',2,radius,0);
    m.draw = mapDraw;
    if (liveDraw) m.live.draw = liveDraw;
    const elapsed = intervals.reduce((a,b)=>a+b,0);
    const sorted = intervals.slice().sort((a,b)=>a-b);
    const ms = n => +n.toFixed(1);
    const duration = m.live ? m.live.time-t0 : null;
    metrics.push({mode,name,frames,draws,effects,tx:tx.size,sim:duration===null ? null : ms(duration),
      elapsed:ms(elapsed),fps:ms(1000*frames/elapsed),p50:ms(sorted[Math.ceil(frames*0.5)-1]),
      p95:ms(sorted[Math.ceil(frames*0.95)-1]),worst:ms(sorted.at(-1)),
      over34:intervals.filter(x=>x>34).length});
    if (draws < frames/2 || m.live && (!effects || duration<=0)) throw Error('Camera or live clock stalled');
    await delay(350);
    if (m.gesturing || m.ratio !== 2) throw Error('Gesture failed to settle');
  }
  return metrics;
}
"""


def measure(browser, url, root, args):
    page = browser.new_page(viewport={"width":393, "height":852}, device_scale_factor=2,
                            has_touch=True, is_mobile=True)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.set_default_timeout(120000)
    page.route("**/app.mjs", lambda r: r.fulfill(
        body=(root / "app.mjs").read_text() + "\nwindow.gestureMap=map;", content_type="application/javascript"))
    page.goto(url)
    page.wait_for_function("window.gestureMap?.scene && window.gestureMap?.canopy && !document.querySelector('#metrics').disabled")
    page.evaluate("window.gestureMap.figures.ready")
    for mode in ["normal", "live"]:
        if mode == "live":
            page.locator("#loadTest").tap()
            page.wait_for_function("window.gestureMap.live?.time > 0.3")
        for row in page.evaluate(GESTURE, [mode, args.frames]):
            print(json.dumps(row), flush=True)
    page.close()
    if errors:
        raise RuntimeError(errors)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=Path('web'))
    parser.add_argument('--frames', type=int, default=60)
    parser.add_argument('--runs', type=int, default=1)
    args = parser.parse_args()
    root = args.root.resolve()
    handler = functools.partial(Handler, directory=root)
    with ThreadingHTTPServer(('127.0.0.1',0), handler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=shutil.which('chromium'), args=['--disable-dev-shm-usage'])
        for _ in range(args.runs):
            measure(browser, f'http://127.0.0.1:{server.server_port}/', root, args)
        browser.close()
        server.shutdown()


if __name__ == '__main__':
    main()
