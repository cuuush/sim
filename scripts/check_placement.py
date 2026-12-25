"""Exercise camp placement on a touch viewport. See check_ui.py for local server setup."""

import shutil

from playwright.sync_api import expect, sync_playwright

from check_ui import TIMEOUT, check_width, exercise, ready


def layout(page):
    return page.evaluate("JSON.parse(localStorage.getItem('forest-mesh.current.v1')).camp")


def optimize(page):
    page.locator("#optimizeCamp").tap()
    expect(page.locator("#placementPreview")).to_be_visible(timeout=TIMEOUT)
    expect(page.locator("#applyPlacement")).to_be_enabled()
    expect(page.locator("#applyPlacement")).to_be_in_viewport()
    check_width(page)


def check_placement(page):
    page.locator("#sheet").tap()
    page.locator("#optimizeCamp").tap()
    page.locator("#cancelSearch").tap()
    expect(page.locator("#dialog")).to_be_hidden()
    expect(page.locator("#undoPlacement")).to_be_hidden()

    # Set a height override on a single pole before moving any radios.
    page.locator("#campReport").tap()
    page.locator("#campChoice").select_option("500")
    page.locator("#localMast").fill("3.5")
    ready(page)
    expect(page.locator("#localMast")).to_have_value("3.5", timeout=TIMEOUT)
    page.locator("#close").tap()
    original = layout(page)
    assert original[0]["radioHeight"] == 3.5
    optimize(page)
    assert layout(page) == original
    scores = page.locator("#placementScores tbody tr")
    scores_after = scores.first.locator("td").last.inner_text()
    for index in (0, 2, 3):  # direct reach, connected beacons, deliveries
        cells = scores.nth(index).locator("td").all_text_contents()
        before, after = (int(value.split("/")[0]) for value in cells[1:])
        assert after >= before, cells

    page.locator("#placementResult summary").first.tap()
    check_width(page)
    page.locator("#applyPlacement").tap()
    ready(page)
    proposed = layout(page)
    assert proposed != original and len(proposed) == len(original)
    assert proposed[0]["radioHeight"] == 3.5
    expect(page.locator("#undoPlacement")).to_be_visible()
    check_width(page)
    page.locator("#undoPlacement").tap()
    ready(page)
    expect(page.locator("#undoPlacement")).to_be_hidden()
    assert layout(page) == original

    optimize(page)
    page.locator("#applyPlacement").tap()
    ready(page)
    assert layout(page) == proposed
    page.reload()
    ready(page)
    page.locator("#sheet").tap()
    optimize_button = page.locator("#optimizeCamp")
    optimize_button.tap()
    expect(page.locator("#placementPreview")).to_be_visible(timeout=TIMEOUT)
    restored = page.locator("#placementScores tbody tr").first.locator("td").nth(1)
    expect(restored).to_have_text(scores_after)
    page.locator("#cancelPlacement").tap()
    page.locator("#beacons").fill("0")
    ready(page)
    expect(optimize_button).to_be_disabled()
    print("Placement cancel, preview, apply, undo, saved heights and reload passed")


if __name__ == "__main__":
    expect.set_options(timeout=15_000)
    with sync_playwright() as playwright:
        chromium = shutil.which("chromium") or shutil.which("chromium-browser")
        browser = playwright.chromium.launch(executable_path=chromium, args=["--disable-dev-shm-usage"])
        exercise(browser, check_placement, 320, 640)
        browser.close()
