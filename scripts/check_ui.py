"""Smoke-test a local Forest Mesh build with Python Playwright and Chromium.

Start 'python3 -m http.server 3000 --directory web' from the repo root first.
Install Playwright with 'python3 -m pip install playwright'. A system chromium
or the browser installed by 'python3 -m playwright install chromium' works.
Run 'python3 scripts/check_ui.py'. No remote services or screenshots are used.
"""
import re
import shutil

from playwright.sync_api import expect, sync_playwright


URL = "http://localhost:3000/"
TIMEOUT = 180_000


def ready(page):
    # Recalculation disables the buttons, so this waits for a completed worker
    # response even when two successive simulations happen to have equal reach.
    page.wait_for_function("""() => {
        const text = id => document.getElementById(id).textContent;
        return !document.getElementById('pulse').disabled &&
          ['direct', 'busy', 'reach', 'life'].every(id => Number.isFinite(parseFloat(text(id))));
    }""")


def check_width(page):
    # Check the controls too. A clipped button can hide behind overflow:hidden
    # without increasing the document width.
    problems = page.evaluate("""() => {
        const width = document.documentElement.clientWidth;
        const elements = document.querySelectorAll(
          'header button, .map-top button, .zoom button, .dock button, #panel button, dialog[open]');
        const bad = [];
        if (document.documentElement.scrollWidth > width) bad.push('page');
        for (const el of elements) {
            const box = el.getBoundingClientRect();
            if (box.width && (box.x < -1 || box.right > width + 1))
                bad.push(el.id || el.textContent);
        }
        return bad;
    }""")
    assert not problems, f"Horizontal overflow at {page.viewport_size}: {problems}"


def check_zoom(page):
    scale = page.locator("#scale")
    expect(scale).to_have_text(re.compile(r"\d+ ft"))
    initial = scale.inner_text()
    box = page.locator("#map").bounding_box()
    x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] * 0.45
    # Use Chromium touch input so the map must handle two pointer streams.
    cdp = page.context.new_cdp_session(page)
    for radius in (22, 38, 57, 82, 110, 136):
        cdp.send("Input.dispatchTouchEvent", {
            "type": "touchStart" if radius == 22 else "touchMove",
            "touchPoints": [{"x": x + i*radius, "y": y, "id": i+1} for i in (-1, 1)],
        })
    cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    cdp.detach()
    expect(scale).not_to_have_text(initial)
    pinched = scale.inner_text()
    assert int(pinched.split()[0]) < int(initial.split()[0]), (initial, pinched)
    assert page.evaluate("visualViewport.scale") == 1, "Pinch zoomed the browser"
    page.locator("#fit").tap()
    expect(scale).to_have_text(initial)
    page.locator("#sender").tap()
    page.locator("#zoomTo").tap()
    expect(scale).to_have_text("5 ft")
    ready(page)
    page.locator("#fit").tap()
    expect(scale).to_have_text(initial)
    print(f"Map zoom passed. {initial} → {pinched} → fit → 5 ft → fit", flush=True)


def check_journey(page):
    page.locator("#stories").tap()
    page.locator('[data-story="back"]').tap()
    ready(page)
    expect(page.locator("#outcome")).to_be_visible()
    check_width(page)
    source, recipient = page.locator("#sourceText"), page.locator("#friendText")
    sender, friend = source.text_content(), recipient.text_content()
    assert sender != friend
    page.locator("#outcome").tap()
    trials = page.locator("#trials button")
    expect(trials).to_have_count(8)
    trials.last.tap()
    expect(trials.last).to_have_attribute("aria-pressed", "true")
    page.locator("#examine").tap()
    expect(page.locator("#profile")).to_be_visible()
    expect(page.locator("#body")).to_contain_text("dBm")
    check_width(page)
    page.locator("#close").tap()
    page.locator("#swap").tap()
    ready(page)
    expect(source).to_have_text(friend)
    expect(recipient).to_have_text(sender)
    expect(page.locator("#outcome")).to_be_visible()
    print(f"Message details, link profile and reverse passed for {sender} ↔ {friend}", flush=True)


def check_load(page):
    page.locator("#loadTest").tap()
    expect(page.locator("#stress-radio")).to_contain_text("201.216 ms")
    expect(page.locator("#stress-state")).to_contain_text("TX")
    check_width(page)
    for key, value in (("traffic", 5), ("burst", 65)):
        page.locator("#stress-" + key).evaluate("""(el, value) => {
            el.value = value;
            for (const kind of ['input', 'change'])
                el.dispatchEvent(new Event(kind, {bubbles: true}));
        }""", value)
        ready(page)
    expect(page.locator("#stress-detail")).to_contain_text("Positions held")
    expect(page.locator("#stressContainer")).to_contain_text("325 in 5 seconds")
    page.locator("#stress-preset").select_option("ShortFast")
    ready(page)
    expect(page.locator("#stress-radio")).to_contain_text("60.544 ms")
    expect(page.locator("#stress-state")).to_contain_text("TX")
    page.locator(".tl-play").tap()
    page.locator(".tl-tabs button").last.tap()
    expect(page.locator(".tl-note")).to_contain_text("relays")
    page.locator(".tl-controls input").fill("120")
    expect(page.locator(".tl-controls time")).to_have_text("2:01")
    expect(page.locator(".tl-stats b").first).not_to_have_text("0")
    check_width(page)
    page.locator("#close").tap()
    page.locator("#reset").tap()
    ready(page)
    print("Mobile traffic sliders, airtime, surge and chart replay passed", flush=True)


def mobile(page):
    check_width(page)
    check_zoom(page)
    check_load(page)
    check_journey(page)
    page.locator("#sheet").tap()
    check_width(page)
    day = page.locator('[data-scene="day"]')
    day.tap()
    ready(page)
    expect(day).to_have_attribute("aria-pressed", "true")
    expect(page.locator("#outcome")).to_be_hidden()
    page.locator("#sheet").tap()
    preset = page.locator("#preset")
    preset.select_option("LongTurbo")
    ready(page)
    expect(preset).to_have_value("LongTurbo")
    page.locator("#sheet").tap()
    check_width(page)
    print("Mobile scenario, modem and viewport checks passed", flush=True)


def desktop(page):
    presets = page.locator("#preset option").all_text_contents()
    assert {"LongFast", "LongTurbo", "MediumFast"} <= set(presets)
    page.locator("#compare").click()
    variants = page.locator("#variants tr button")
    expect(variants).to_have_count(len(presets))
    assert sorted(variants.all_text_contents()) == sorted(presets)
    expect(page.locator("#variants")).not_to_contain_text(re.compile("NaN|Infinity|undefined"))
    variants.filter(has_text="LongFast").click()
    ready(page)
    expect(page.locator("#preset")).to_have_value("LongFast")
    print(f"Desktop comparison and preset selection passed for {len(presets)} presets", flush=True)


def exercise(browser, test, width, height):
    touch = test is mobile
    page = browser.new_page(viewport={"width": width, "height": height}, is_mobile=touch, has_touch=touch)
    page.set_default_timeout(TIMEOUT)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("response", lambda r: errors.append(f"{r.status} {r.url}") if r.status >= 400 else None)
    page.route("**/*", lambda route: route.continue_() if route.request.url.startswith(URL) else route.abort())
    try:
        page.goto(URL)
        ready(page)
        test(page)
        assert not errors, errors
    except Exception:
        print(f"Failed at {width} × {height}. Browser errors: {errors}", flush=True)
        raise
    finally:
        page.close()


if __name__ == "__main__":
    expect.set_options(timeout=TIMEOUT)
    with sync_playwright() as playwright:
        chromium = shutil.which("chromium") or shutil.which("chromium-browser")
        browser = playwright.chromium.launch(executable_path=chromium, args=["--disable-dev-shm-usage"])
        exercise(browser, mobile, 393, 852)
        exercise(browser, desktop, 1440, 900)
        browser.close()
