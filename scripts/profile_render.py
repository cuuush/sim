"""Compare map, traffic and replay renderers in headless Chromium, 393 × 852 at DPR 2.

Install Python Playwright and either Chromium or its bundled browser (playwright install chromium).
From the repo root with a local reference revision, e.g. f9c360e:

    mkdir -p /tmp/forest-base
    git archive f9c360e web | tar -x -C /tmp/forest-base
    python3 scripts/profile_render.py --reference /tmp/forest-base/web --runs 3
    python3 scripts/profile_render.py --reference /tmp/forest-base/web --raw > render.jsonl

Only map.mjs, traffic-layer.mjs and pulse.mjs vary. Both use the candidate's
site, scene generator and dependencies with 800 handhelds and 120 synthetic
transmissions. Each timing measures 50 draws after warm-up, reference first.
This measures rendering work on the host, not device FPS or RF performance.
Bytes count cached canvas RGBA or tile array storage, not total memory.
Pixel errors compare RGBA channel values at the last draw for each case.
"""
import argparse
import functools
import json
import shutil
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from statistics import median

from playwright.sync_api import sync_playwright

MODULES = ("map.mjs", "traffic-layer.mjs", "pulse.mjs")


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, reference, **kwargs):
        self.reference = reference
        super().__init__(*args, **kwargs)

    def log_message(self, *_):
        pass

    def do_GET(self):
        if self.path != "/":
            return super().do_GET()
        self.send_response(200)
        self.send_header("Content-Type", "text/html")
        self.end_headers()
        self.wfile.write(b"<!doctype html><html><head></head><body></body></html>")

    def translate_path(self, path):
        version, _, name = path.lstrip("/").partition("/")
        if version == "old" and name in MODULES:
            return str(self.reference / name)
        return super().translate_path("/" + name if version in ("old", "new") else path)


PROFILE = r"""
async () => {
  document.head.innerHTML = '<meta name="viewport" content="width=device-width,initial-scale=1">';
  document.body.innerHTML =
    '<style>body{margin:0}canvas{width:393px;height:852px;position:fixed;inset:0}</style><canvas id=map></canvas><canvas id=waves></canvas><i id=tip></i><i id=scale></i><i id=plus></i><i id=minus></i><i id=fit></i><div id=panel></div>';
  const mods = await Promise.all(
    ['old', 'new'].map(async (ver) => ({
      ...(await import('/' + ver + '/map.mjs')),
      ...(await import('/' + ver + '/traffic-layer.mjs')),
    })),
  );
  const { festivalDefaults, generate, movement } = await import('/new/scene.mjs');
  const { densityOf, readSite } = await import('/new/rf.mjs');
  const { vehicles } = await import('/new/vehicles.mjs');
  async function gz(name) {
    const b = (await fetch('/new/data/' + name + '.bin.gz')).body.pipeThrough(new DecompressionStream('gzip'));
    return new Response(b).arrayBuffer();
  }
  const site = readSite(await gz('site'), await gz('canopy'));
  const c = { ...festivalDefaults, users: 800, move: true };
  site.parking = vehicles(c.occupancy, c.crowdSeed, true);
  site.cars = site.parking.heights;
  const base = generate(c, site),
    moved = movement(base, c, 60);
  base.density = densityOf(base.people);
  // Fixed burst, receipt lists and synthetic margins isolate rendering from RF changes.
  const n = base.nodes.length;
  const events = Array.from({ length: 120 }, (_, i) => ({
    from: (i * 7) % n,
    snapshot: 0,
    t: i * 0.068,
    end: i * 0.068 + 0.23,
    wave: i % 2,
    kind: i % 4 ? 'position' : 'text',
  }));
  const margins = [
    Int8Array.from({ length: n * n }, (_, i) => (i % n === Math.floor(i / n) ? -127 : ((i * 19) % 120) - 70)),
  ];
  let oldImg = {},
    stats = [];
  function cacheBytes(layer) {
    let bytes = 0;
    for (const value of layer.tiles.values()) for (const a of Object.values(value)) bytes += a?.byteLength || 0;
    return bytes;
  }
  function read(ctx) {
    return ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height).data;
  }
  function image(name, ctx) {
    const data = read(ctx);
    if (!oldImg[name]) {
      oldImg[name] = data;
      return;
    }
    let diff = 0,
      sum = 0,
      max = 0;
    for (let i = 0; i < data.length; i++) {
      const e = Math.abs(data[i] - oldImg[name][i]);
      if (e) diff++;
      sum += e;
      max = Math.max(max, e);
    }
    delete oldImg[name];
    return { diff, mean: sum / data.length, max };
  }
  function timed(ctx, draw, count) {
    // Warm up and read back a pixel every ten draws to limit deferred work.
    draw(-1);
    ctx.getImageData(0, 0, 1, 1);
    const start = performance.now();
    for (let i = 0; i < count; i++) {
      draw(i);
      if (i % 10 === 9) ctx.getImageData(0, 0, 1, 1);
    }
    return +(performance.now() - start).toFixed(2);
  }
  for (const { MapView, TrafficLayer } of mods) {
    const stat = {};
    stats.push(stat);
    const map = new MapView({ placement: () => -1 });
    map.redraw = () => {};
    map.size();
    map.setSite(site);
    map.setScene(base, c, 0, true);
    const deadline = performance.now() + 30_000;
    while (!map.canopy) {
      if (performance.now() > deadline) throw Error('Canopy did not render');
      await new Promise((res) => setTimeout(res, 30));
    }
    const home = { cx: map.cx, cy: map.cy, zoom: map.zoom };
    map.draw();
    const ctx = map.ctx,
      ef = map.effect;
    // Only count the two cached crowd/vehicle canvases, in RGBA bytes.
    const size = () => ((map.people?.width || 0) ** 2 + (map.mini?.width || 0) ** 2) * 4;
    stat.overviewBuffers = size();
    stat.zoom = map.zoom;
    stat.overview = image('overview', ctx);
    for (const z of [1.75, 4, 65]) {
      Object.assign(map, { zoom: z, cx: 1194, cy: 786 });
      map.draw();
      stat['zoom' + z] = image('zoom' + z, ctx);
    }
    stat.detailBuffers = size();
    function setup(moving, sending) {
      const a = moving ? [base, moved] : [base];
      const layer = new TrafficLayer({
        frames: a.map((x) => x.nodes),
        people: a.map((x) => x.people),
        load: { transmissions: sending ? events : [], margins },
      });
      return (time, force) => {
        layer.time = time;
        layer.draw(map, force);
        return layer;
      };
    }
    for (const [key, moving, sending, z] of [
      ['idle', false, false, 0],
      ['stationary', false, true, 0],
      ['moving', true, true, 0],
      ['movingStreet', true, false, 65],
    ]) {
      Object.assign(map, z ? { zoom: z, cx: 1194, cy: 786 } : home);
      const draw = setup(moving, sending);
      let layer;
      stat[key] = timed(
        ef,
        (i) => {
          layer = draw(1 + i / 60);
        },
        50,
      );
      stat[key + 'Pixels'] = image(key, ef);
      stat[key + 'Cache'] = cacheBytes(layer);
    }
    Object.assign(map, home);
    const replayEvents = events.map((e, i) => ({ ...e, parent: i === 0 ? -1 : 0, received: [(i + 1) % n] }));
    const trial = {
      events: replayEvents,
      forward: base.nodes.map((p, i) => ({ at: i < 100 ? i * 0.068 + 0.23 : null, tx: -1 })),
      backward: null,
      snapshot: 0,
      end: 8.5,
    };
    const fields = {
      positions: { 0: Float32Array.from(base.nodes.flatMap((p) => [p.x, p.y])) },
      margins: events.map((e) => margins[0].subarray(e.from * n, (e.from + 1) * n)),
    };
    for (const z of [0, 65]) {
      Object.assign(map, z ? { zoom: z, cx: 1194, cy: 786 } : home);
      stat['replay' + z] = timed(ef, (i) => map.seek(trial, fields, 1 + i / 9), 50);
      stat['replayPixels' + z] = image('replay' + z, ef);
      stat['replayCache' + z] = cacheBytes(map.animation);
    }
  }
  return stats;
}
"""


def summarize(pairs):
    print(f"Median over {len(pairs)} paired runs. Draw times are in ms for 50 calls.")
    print(f"{'measurement':24} {'reference':>15} {'candidate':>15}")
    for key, value in pairs[0][0].items():
        if isinstance(value, (int, float)):
            old, new = (median(pair[index][key] for pair in pairs) for index in (0, 1))
            print(f"{key:24} {old:15,.3f} {new:15,.3f}")
    print("Largest mean and peak absolute RGBA error across runs (0–255)")
    for key, value in pairs[0][1].items():
        if isinstance(value, dict):
            errors = [pair[1][key] for pair in pairs]
            print(f"{key:24} {max(e['mean'] for e in errors):15.6f} {max(e['max'] for e in errors):15}")


def web_root(path):
    path = Path(path).resolve()
    if (path / "web").is_dir():
        path = path / "web"
    for name in MODULES:
        if not (path / name).is_file():
            raise argparse.ArgumentTypeError(f"Missing {path / name}")
    return path


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--reference", type=web_root, required=True, help="Reference web or repository directory")
    parser.add_argument("--root", type=web_root, default="web", help="Candidate web or repository directory")
    parser.add_argument("--runs", type=int, default=1)
    parser.add_argument("--raw", action="store_true", help="Write JSON Lines with per-run measurements to stdout")
    args = parser.parse_args()
    if args.runs < 1:
        parser.error("--runs must be positive")
    handler = functools.partial(Handler, directory=args.root, reference=args.reference)
    pairs = []
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        chromium = shutil.which("chromium") or shutil.which("chromium-browser")
        browser = pw.chromium.launch(executable_path=chromium, args=["--disable-dev-shm-usage"])
        try:
            for _ in range(args.runs):
                page = browser.new_page(viewport={"width": 393, "height": 852}, device_scale_factor=2,
                                        has_touch=True, is_mobile=True)
                page.goto(f"http://127.0.0.1:{server.server_port}/")
                pair = page.evaluate(PROFILE)
                page.close()
                pairs.append(pair)
                if args.raw:
                    print(json.dumps(dict(chromium=browser.version, reference=pair[0], candidate=pair[1])), flush=True)
            if not args.raw:
                print("Chromium", browser.version)
                summarize(pairs)
        finally:
            browser.close()
            server.shutdown()


if __name__ == "__main__":
    main()
