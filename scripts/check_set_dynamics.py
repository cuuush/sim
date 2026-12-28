"""Exercise an entire stage departure in the real phone UI and packet worker.

Use the same local server and FOREST_MESH_URL as scripts/check_ui.py.
"""
import shutil

from playwright.sync_api import expect, sync_playwright
from check_ui import TIMEOUT, check_width, exercise, ready


# Capture the options that made it to the packet worker and the counts
# it returned. Never replace a response, a clock or a route.
OBSERVE = """
window.steps = [];
window.requests = [];
window.Worker = class extends Worker {
  constructor(...args) {
    super(...args);
    this.addEventListener('message', ({ data }) => {
      for (const {t, walk, row} of data.samples ?? [])
        if (row.movement) steps.push({ t, walk, ...row.movement, walking: row.walking,
            fixes: row.fixes, tx: row.tx, requests: row.positionRequests });
    });
  }
  postMessage(message, ...rest) {
    if (message.c && 'live' in message) {
      const {setStage, setMotion, moveShare, departShare, move} = message.c;
      requests.push([message.live, setStage, setMotion, moveShare, departShare, move]);
    }
    super.postMessage(message, ...rest);
  }
};
"""


def run(page):
    el = page.locator
    if el("#sheet").get_attribute("aria-expanded") == "false":
        el("#sheet").tap()
    el("#users").fill("55")
    el("#sheet").tap()
    ready(page)
    page.add_init_script(OBSERVE)
    page.reload()
    ready(page)
    el("#loadTest").tap()
    el(".live-settings").tap(timeout=TIMEOUT)
    expect(el("#stress-setMotion")).to_have_value("during")
    expect(el("#stress-move")).not_to_be_checked()
    expect(el("#stress-moveShare")).to_have_value("5")
    expect(el("#stress-setStage")).to_be_hidden()
    el("#stress-setMotion").select_option("change")
    expect(el("#stress-move")).to_be_checked()
    expect(el("#stress-setStage")).to_have_value("1")
    expect(el("#stress-departShare")).to_have_value("40")
    el("#stress-setStage").select_option("2")
    el("#stress-moveShare").fill("0")
    el("#stress-departShare").fill("100")
    check_width(page)
    el("#watchTraffic").tap()
    expect(el(".live-play")).to_be_visible(timeout=TIMEOUT)
    el(".live-speed").select_option("24")
    config = [2, "change", 0, 100, True]
    assert page.evaluate("requests.at(-1)") == [True, *config], page.evaluate("requests")
    page.wait_for_function("steps.at(-1)?.walk > 600", timeout=TIMEOUT)
    assert page.evaluate("steps.some(r => r.enRoute > 0 && r.walk > 300)")
    page.wait_for_function("steps.at(-1)?.walking === false", timeout=TIMEOUT)
    page.wait_for_function("steps.at(-1).t > steps.at(-1).walk + 8", timeout=TIMEOUT)
    last = page.evaluate("steps.at(-1)")
    assert last["departed"] > 0 and last["enRoute"] == 0, last
    assert page.evaluate("steps.some(r => r.walk > 600 && r.fixes > 0)")
    assert page.evaluate("steps.some(r => r.requests.fresh + r.requests.movement > 0)")
    print("PASS trips finish and GPS and traffic continue", last, flush=True)
    el(".live-health").tap()
    el("#body summary").filter(has_text="GPS activity").tap()
    text = el("#body").inner_text()
    assert f"Of 55 handhelds, {last['departed']} have left" in text, text
    assert "Movement triggered" in text and "Full queues rejected" in text
    assert all(k not in text for k in ["NaN", "Infinity", "undefined"])
    check_width(page)
    el("#close").tap()
    el("#loadTest").tap()
    ready(page)
    assert page.evaluate("requests.at(-1)") == [False, *config], page.evaluate("requests")
    page.reload()
    ready(page)
    assert page.evaluate("requests.at(-1)") == [False, *config], page.evaluate("requests")
    print("PASS Movement selection and both percentages reach map tests and survive reload")


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"), args=["--disable-dev-shm-usage"])
        exercise(browser, run, 320, 640)
        browser.close()
