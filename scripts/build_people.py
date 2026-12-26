"""Bake the original attendee illustration code into transparent WebP sprite sheets.

Run from the repo root with Python Playwright and Chromium. The site ships
these files directly. No rasterizer, image server or build step on the phone.
"""
import base64
from pathlib import Path
import shutil

from playwright.sync_api import sync_playwright

web = Path(__file__).resolve().parents[1] / "web"
draw = """
(detail) => {
  const cell = detail ? 64 : 20, rows = detail ? 24 : 6;
  const sheet = document.createElement('canvas');
  sheet.width = looks * cell;
  sheet.height = rows * cell;
  const g = sheet.getContext('2d');
  for (let row = 0; row < rows; row++) {
    for (let look = 0; look < looks; look++) {
      g.setTransform(cell / 112, 0, 0, cell / 112, (look + 0.5) * cell, (row + 0.5) * cell);
      illustrate(g, look, row % 6, (row / 6) | 0, detail);
    }
  }
  return sheet.toDataURL('image/webp', 0.94);
}
"""


def main():
    # Supply the two local drawing modules directly to a blank page.
    source = (web / "attendee-art.mjs").read_text().replace(
        "import { roundedRect } from './canvas.mjs';", (web / "canvas.mjs").read_text()
    )
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"), args=["--disable-dev-shm-usage"])
        page = browser.new_page()
        page.add_script_tag(content=source.replace("export ", ""))
        for detail, name in [(False, "crowd"), (True, "attendees")]:
            url = page.evaluate(draw, detail)
            header, data = url.split(",", 1)
            if header != "data:image/webp;base64":
                raise ValueError("Chromium needs a WebP encoder")
            path = web / "data" / (name + ".webp")
            path.write_bytes(base64.b64decode(data))
            print(path.name, path.stat().st_size, "bytes")
        browser.close()


if __name__ == "__main__":
    main()
