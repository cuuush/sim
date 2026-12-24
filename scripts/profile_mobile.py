"""Local repeatable mobile-viewport benchmark. Chromium, Python Playwright, no CDN."""
import argparse
import functools
import http.server
import json
import shutil
import threading
from time import perf_counter

from playwright.sync_api import sync_playwright


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def measure(browser, url, scale):
    page = browser.new_page(viewport={"width": 393, "height": 852}, is_mobile=True,
                            device_scale_factor=2, has_touch=True)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.set_default_timeout(240_000)
    cdp = page.context.new_cdp_session(page)
    cdp.send("Emulation.setCPUThrottlingRate", {"rate": scale})
    page.add_init_script("""window.longTasks = [];
        new PerformanceObserver(list=>longTasks.push(...list.getEntries().map(e=>e.duration)))
          .observe({type:"longtask",buffered:true});""")
    start = perf_counter()
    page.goto(url)
    page.wait_for_selector("#metrics:enabled", state="attached")
    readings = {"ready_ms": round(1000 * (perf_counter() - start))}

    def action(selector, done, key):
        # Measure dispatch to response, excluding Playwright actionability polling.
        elapsed = page.evaluate("""([button, done])=>new Promise(resolve=>{
            const start=performance.now();
            const observer = new MutationObserver(()=>{
              if(document.querySelector(done)) {
                observer.disconnect();
                resolve(performance.now()-start);
              }
            });
            observer.observe(document.body,{attributes:true,childList:true,subtree:true});
            document.querySelector(button).click();
        })""", [selector, done])
        readings[key + '_ms'] = round(elapsed)

    def frames(name):
        # RAF intervals include headless software rasterization and host scheduling.
        readings[name] = page.evaluate("""async()=> {
            const deltas=[]; let last=0;
            for(let j=0;j<41;j++){
                const t=await new Promise(requestAnimationFrame);
                if(j) deltas.push(t-last); last=t;
            }
            deltas.sort((a,b)=>a-b);
            return {median_ms:Math.round(deltas[19]),p95_ms:Math.round(deltas[37])};
        }""")

    action("#pulse", ".replay-play", "send")
    frames('replay_frame')
    page.locator(".replay-close").tap()
    page.locator("#sender").tap()
    page.select_option("#nodeChoice","215")
    action("#use", "#metrics:enabled", "select_500")
    action("#loadTest", "#runHistory:enabled", "stationary_500")
    action('[data-profile="chat"]', "#runHistory:enabled", "chat_500")
    readings["score500"] = page.locator("#runHistory").inner_text()
    frames('traffic_frame')
    page.locator('#campToggle').tap()
    action('[data-fleet="800"]', "#runHistory:enabled", "chat_800")
    readings["score800"] = page.locator("#runHistory").inner_text()
    action('[data-fleet="500"]', "#runHistory:enabled", "back_500")
    assert readings["score500"] == page.locator("#runHistory").inner_text()
    readings["main_longest_ms"] = round(page.evaluate("Math.max(0,...window.longTasks)"))
    readings["main_long_count"] = page.evaluate("window.longTasks.length")
    assert not errors, errors
    page.close()
    return readings


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root",default="web")
    parser.add_argument("--runs",type=int,default=1)
    parser.add_argument("--slowdown",type=float,default=1)
    args = parser.parse_args()
    handler=functools.partial(QuietHandler,directory=args.root)
    with http.server.ThreadingHTTPServer(("127.0.0.1",0),handler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        chromium=shutil.which("chromium") or shutil.which("chromium-browser")
        browser=pw.chromium.launch(executable_path=chromium,args=["--disable-dev-shm-usage"])
        try:
            for _ in range(args.runs):
                record=measure(browser,"http://127.0.0.1:%d/" % server.server_port,args.slowdown)
                print(json.dumps({"chromium":browser.version,"slowdown":args.slowdown,**record}),flush=True)
        finally:
            browser.close()
            server.shutdown()
