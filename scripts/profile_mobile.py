"""Local repeatable mobile-viewport benchmark. Chromium, Python Playwright, no CDN."""
import argparse
import functools
import http.server
import json
import shutil
import threading
from time import perf_counter

from playwright.sync_api import sync_playwright

from check_ui import open_load_setup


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
        page.add_init_script("""window.jobs = [];
            const send = Worker.prototype.postMessage;
            Worker.prototype.postMessage = function(data, ...args) {
                if (data.live && !data.timing) jobs.push([data.id, data.c.burst]);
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
    action("#loadModes button:last-child", "#runHistory:enabled", "stationary_500")
    if stationary_only:
        assert not errors, errors
        page.close()
        return readings
    open_load_setup(page)
    action('[data-profile="chat"]', "#runHistory:enabled", "chat_500")
    readings["score500"] = page.locator("#runHistory").text_content()
    frames('traffic_frame')
    page.locator('#campToggle').tap()
    action('[data-fleet="800"]', "#runHistory:enabled", "chat_800")
    readings["score800"] = page.locator("#runHistory").text_content()
    if stress:
        # CDP describes the page isolate, excluding worker, native and GPU allocations.
        def sample():
            cdp.send("HeapProfiler.collectGarbage")
            return cdp.send("Runtime.getHeapUsage")
        readings["page800"] = sample()
        action('[data-fleet="1000"]', "#runHistory:enabled", "chat_1000")
        readings["score1000"] = page.locator("#runHistory").text_content()
        readings["page1000"] = sample()
        page.locator("#heightDone").tap()
        # All four changes happen before a response is possible. At most the
        # active request and last edit should be sent to the worker.
        page.evaluate("""() => {
            jobs.length = 0;
            for (const name of ['rush','walk','rush','all'])
                document.querySelector('[data-profile="'+name+'"]').click();
        }""")
        page.wait_for_selector("#runHistory:enabled", state="attached")
        readings["rapid_edits"] = page.evaluate("jobs")
        assert [edit[1] for edit in readings["rapid_edits"]] == [25, 100], readings
        assert page.locator('[data-profile="all"]').get_attribute('aria-pressed') == 'true'
        readings["all1000"] = page.locator("#runHistory").text_content()
        readings["page_all1000"] = sample()
        page.locator('.live-burst').tap()
        frames('burst_frame')
        open_load_setup(page)
        page.locator('[data-profile="chat"]').tap()
        page.wait_for_selector("#runHistory:enabled", state="attached")
        assert readings["score1000"] == page.locator("#runHistory").text_content()
        page.locator("#campToggle").tap()
    action('[data-fleet="500"]', "#runHistory:enabled", "back_500")
    assert readings["score500"] == page.locator("#runHistory").text_content()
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
