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


def measure(browser, url, scale, stress=False, stationary_only=False):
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
    if stress:
        page.add_init_script("""window.jobs = []; window.updates = [];
            const send = Worker.prototype.postMessage;
            Worker.prototype.postMessage = function(data, ...args) {
                if (data.live) jobs.push([data.id, data.c.users]);
                if (data.edits) updates.push([data.id, data.edits.messagesPerHour]);
                return send.call(this, data, ...args);
            };""")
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
    action("#loadTest", ".live-play", "live_500")
    frames("stationary_frame")
    if stationary_only:
        assert not errors, errors
        page.close()
        return readings
    def resize(n, key):
        page.locator(".live-settings").tap()
        start = perf_counter()
        page.locator("#stress-users").fill(str(n))
        page.locator("#watchTraffic").tap()
        page.wait_for_selector(".live-play")
        readings[key + "_ms"] = round(1000 * (perf_counter() - start))

    page.locator(".live-tune").tap()
    page.locator('[data-share="group"]').fill("100")
    page.locator(".live-exact").fill("1250")
    page.wait_for_function("document.querySelector('.live-state').innerText === 'Live'")
    frames("traffic_frame")
    resize(800, "chat_800")
    if stress:
        # CDP describes the page isolate, excluding worker, native and GPU allocations.
        def sample():
            cdp.send("HeapProfiler.collectGarbage")
            return cdp.send("Runtime.getHeapUsage")
        readings["page800"] = sample()
        resize(1000, "chat_1000")
        readings["page1000"] = sample()
        # Four edits in one JS task must be coalesced before the next pull.
        page.evaluate("""() => {
            updates.length = 0;
            const el = document.querySelector('.live-exact');
            for (const rate of [250, 0, 500, 24000]) {
                el.value = rate;
                el.dispatchEvent(new Event('input'));
            }
        }""")
        page.wait_for_function("updates.length > 0")
        readings["rapid_edits"] = page.evaluate("updates")
        assert readings["rapid_edits"] == [[page.evaluate("jobs.at(-1)[0]"), 24000]], readings
        assert page.evaluate("jobs.map(j => j[1])") == [500, 800, 1000]
        page.wait_for_function("document.querySelector('.live-state').innerText === 'Live'")
        frames("high_rate_frame")
        readings["page_all1000"] = sample()
        page.locator(".live-stop").tap()
    resize(500, "back_500")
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
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--stress", action="store_true", help="Also run 1,000 radios and four rapid edits")
    mode.add_argument("--stationary-only", action="store_true", help="Stop after stationary traffic")
    args = parser.parse_args()
    handler=functools.partial(QuietHandler,directory=args.root)
    with http.server.ThreadingHTTPServer(("127.0.0.1",0),handler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        chromium=shutil.which("chromium") or shutil.which("chromium-browser")
        browser=pw.chromium.launch(executable_path=chromium,args=["--disable-dev-shm-usage"])
        try:
            for _ in range(args.runs):
                record = measure(browser, "http://127.0.0.1:%d/" % server.server_port,
                                 args.slowdown, args.stress, args.stationary_only)
                print(json.dumps({"chromium":browser.version,"slowdown":args.slowdown,**record}),flush=True)
        finally:
            browser.close()
            server.shutdown()
