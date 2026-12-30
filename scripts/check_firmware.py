"""Exercise the built firmware selector with the local server in check_ui.py."""
import csv
from pathlib import Path
import shutil

from playwright.sync_api import expect, sync_playwright

from check_ui import TIMEOUT, URL, check_width, exercise, ready, replay_ready


def phone(page):
    el = page.locator

    def settings():
        if el("#sheet").get_attribute("aria-expanded") == "false":
            el("#sheet").tap()
        check_width(page)

    settings()
    expect(el("#firmware")).to_have_value("ef27")
    el("#firmwareHelp").tap()
    expect(el("#dialogTitle")).to_have_text("Firmware models")
    expect(el("#body .wiki-links a").first).to_have_attribute("target", "_blank")
    expect(el("#body .wiki-links a").first).to_have_attribute("href", el("#notes").get_attribute("href") + "firmware.html#which-software-is-modeled")
    expect(el("#body")).to_contain_text("EF Mesh · EF27")
    check_width(page)
    el("#close").tap()
    el("#experimentHelp").tap()
    expect(el("#dialogTitle")).to_have_text("Experimental patches")
    expect(el("#body")).to_contain_text("Camp beacons")
    wiki_patch = el("#notes").get_attribute("href") + "patches.html"
    expect(el("#body .wiki-links a").first).to_have_attribute("href", wiki_patch)
    expect(el("#body .wiki-links a").first).to_have_attribute("target", "_blank")
    check_width(page)
    el("#close").tap()
    expect(el("#efExperiment")).not_to_be_checked()
    el("#users").fill("80")
    el("#efExperiment").check()
    expect(el("#experimentHint")).to_contain_text("Active")
    el("#firmware").select_option("stock")
    expect(el("#efExperiment")).to_be_hidden()
    expect(el("#experimentHelp")).to_be_hidden()
    expect(el("#firmwareHint")).to_have_text("GPS sharing off")
    el("#advanced").tap()
    expect(el("[name=privatePositionShare]")).to_have_value("0")
    expect(el("[name=smartDistance]")).to_have_value("100")
    expect(el("[name=positionSeconds]")).to_have_value("3600")
    expect(el("[name=keepalive]")).to_have_count(0)
    el("[name=privatePositionShare]").fill("25")
    el("#tuning button.accent").tap()
    ready(page)
    page.reload()
    ready(page)
    settings()
    expect(el("#firmware")).to_have_value("stock")
    expect(el("#firmwareHint")).to_contain_text("25%")
    el("#firmware").select_option("ef27")
    expect(el("#efExperiment")).to_be_checked()
    expect(el("#firmwareHint")).to_contain_text("100%")
    el("#firmware").select_option("stock")
    ready(page)
    expect(el("#firmwareHint")).to_contain_text("25%")
    if el("#sheet").get_attribute("aria-expanded") == "true":
        el("#sheet").tap()
    el("#loadTest").tap()
    el(".live-settings").tap(timeout=TIMEOUT)
    expect(el("#stress-firmware")).to_have_value("stock")
    expect(el("#stress-experiment")).to_be_hidden()
    expect(el("#stress-experiment-help")).to_be_hidden()
    el("#stress-coarse").check()
    expect(el("#stress-privatePositionShare")).to_be_disabled()
    el("#stress-firmware").select_option("ef27")
    expect(el("#stress-privatePositionShare")).to_be_enabled()
    expect(el("#stress-smartDistance")).to_have_value("200")
    expect(el("#stress-experiment")).to_be_checked()
    el("#stress-experiment-help").tap()
    expect(el("#stress-experiment-help")).to_have_attribute("aria-expanded", "true")
    expect(el("#stress-experiment-guide")).to_be_visible()
    expect(el("#stress-experiment-guide a").first).to_have_attribute("href", wiki_patch)
    check_width(page)
    el("#stress-experiment-help").tap()
    expect(el("#stress-experiment-guide")).to_be_hidden()
    expect(el("#stress-experiment")).to_be_checked()
    el("#stress-experiment").uncheck()
    check_width(page)
    el("#watchTraffic").tap()
    el(".live-settings").tap(timeout=TIMEOUT)
    expect(el("#stress-firmware")).to_have_value("ef27")
    expect(el("#stress-sharing")).to_contain_text("Forest-chat")
    el("#watchTraffic").tap()
    el("#loadTest").tap()
    ready(page)
    expect(el("#firmware")).to_have_value("ef27")
    expect(el("#efExperiment")).not_to_be_checked()
    expect(el("#firmwareHint")).to_contain_text("100%")
    print("PASS firmware selection, save, reload, Live carryover and advanced radio settings", flush=True)

    # Compare against the same source, four recipients and trace in Node.
    # Refresh with node scripts/firmware_compare.mjs --current > out/receivers/firmware-current.csv
    page.goto(URL + "?firmware=ef27&scenario=gate&preset=MediumFast")
    replay_ready(page)
    el(".replay-details").tap()
    el("#caseMore").tap()
    expect(el("#caseFirmware")).to_contain_text("Meshtastic")
    el("#caseFirmware").tap()
    pair = el(".case-change")
    expect(pair).to_be_visible(timeout=TIMEOUT)
    path = Path(__file__).resolve().parents[1] / "out/receivers/firmware-current.csv"
    with path.open() as f:
        rows = list(csv.DictReader(f))
    reference = {r["firmware"]: r for r in rows}
    assert len(rows) == 2 and set(reference) == {"ef27", "stock"}
    assert len({(r["seed"], r["users"], r["camps"], r["independent"]) for r in rows}) == 1
    assert all(r["reached"] == r["targets"] == "4" for r in rows)
    for field in ["tx", "last_delivery_s", "last_tx_end_s"]:
        values = [reference[build][field] for build in ["ef27", "stock"]]
        if field != "tx":
            values = [f"{float(s):.2f} s" for s in values]
        expect(pair).to_contain_text(" → ".join(values))
    check_width(page)
    el("#caseReplay").tap()
    replay_ready(page)
    end = float(el(".replay-seek").get_attribute("max"))
    assert abs(end - float(reference["stock"]["queue_clear_s"])) < 0.001
    print("PASS both gate traces and complete stock replay", flush=True)


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"), args=["--disable-dev-shm-usage"])
        exercise(browser, phone, 390, 844)
        browser.close()
