"""Smoke-test the Pages build, including cold startup and recoverable failures.

Run npm run build, then python3 -m http.server 3002 --directory out/raw/pages.
Run python3 scripts/check_startup.py, or pass --url to test a different
deployment. Requires the same Chromium and Playwright setup as check_ui.py.
"""

import argparse
import re
import shutil
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

from check_ui import TIMEOUT, check_width, check_zoom, ready


def map_drawn(page):
    # MapView updates the scale at the end of the first scene draw.
    expect(page.locator("#scale")).to_have_text(re.compile(r"\d+ ft"), timeout=TIMEOUT)


def interactive(page):
    # The raw HTML can contain enabled buttons before app initialization.
    # Require a real worker result as well as a rendered map.
    expect(page.locator("#reachCard")).to_be_visible(timeout=TIMEOUT)
    expect(page.locator("#retryLoad")).to_be_hidden()
    ready(page)
    expect(page.locator("#pulse")).to_be_enabled()
    map_drawn(page)
    check_width(page)


def check(browser, url, case, broken=None):
    page = browser.new_page(viewport={"width": 320, "height": 640}, is_mobile=True, has_touch=True)
    page.set_default_timeout(TIMEOUT)
    modules, errors, held, artwork = set(), [], [], []
    injecting = True
    target = urlsplit(url)
    if broken and not target.query:
        # Reload must keep a shared node link intact.
        target = target._replace(query="source=1")

    def route_request(route):
        request = urlsplit(route.request.url)
        if request.netloc != target.netloc:
            return route.abort()
        name = request.path.rsplit("/", 1)[-1]
        if name.endswith((".js", ".mjs")):
            modules.add(name)
        if name in ("attendees.webp", "crowd.webp"):
            artwork.append(name)
            if case == "missing artwork":
                return route.abort()
        # An old raw module must not be on either bundle's startup path.
        if name == "map.mjs":
            return route.abort()
        if injecting and name == broken:
            if broken == "site.bin.gz":
                return route.fulfill(status=200, body=b"truncated data")
            return route.abort()
        if injecting and case == "delayed paths" and name in ("afternoon.bin.gz", "paths.bin.gz"):
            # Leave the network request pending until the map has appeared.
            held.append(route)
            return
        route.continue_()

    page.context.route("**/*", route_request)
    page.on("pageerror", lambda error: errors.append(str(error)))
    if case == "legacy APIs":
        page.add_init_script("""
            delete window.DecompressionStream;
            delete window.structuredClone;
            delete window.ResizeObserver;
            delete CanvasRenderingContext2D.prototype.roundRect;
        """)
    try:
        page.goto(target.geturl(), wait_until="commit")
        if broken:
            retry = page.locator("#retryLoad")
            expect(retry).to_be_visible(timeout=TIMEOUT)
            expect(retry).to_be_enabled()
            expect(retry).to_have_text("Try again")
            expect(page.locator("#status")).to_be_visible()
            expect(page.locator("#status")).to_have_text(re.compile(r"couldn.t|failed|unable", re.I))
            original = page.url
            injecting = False
            errors.clear()
            with page.expect_event("framenavigated", lambda frame: frame == page.main_frame):
                retry.tap()
        elif case == "delayed paths":
            map_drawn(page)
            assert held, "Optional path request was never intercepted"
            injecting = False
            for route in held:
                route.continue_()

        interactive(page)
        if broken:
            assert page.url == original, (original, page.url)
        if case == "cold":
            assert modules == {"app.mjs", "engine.mjs"}, sorted(modules)
        if case in ("cold", "missing artwork"):
            check_zoom(page)
            assert sorted(artwork) == ["attendees.webp", "crowd.webp"], artwork
        assert not errors, errors
        print(f"Passed {case}", flush=True)
    except Exception:
        print(f"Failed {case}. Errors {errors}. Modules {sorted(modules)}", flush=True)
        raise
    finally:
        page.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://localhost:3002/")
    args = parser.parse_args()
    expect.set_options(timeout=15_000)
    with sync_playwright() as playwright:
        chromium = shutil.which("chromium") or shutil.which("chromium-browser")
        browser = playwright.chromium.launch(executable_path=chromium, args=["--disable-dev-shm-usage"])
        check(browser, args.url, "cold")
        check(browser, args.url, "missing artwork")
        check(browser, args.url, "legacy APIs")
        check(browser, args.url, "delayed paths")
        for asset in ("site.bin.gz", "app.mjs", "engine.mjs"):
            check(browser, args.url, "retry after broken " + asset, broken=asset)
        browser.close()
