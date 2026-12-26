"""Time zoom transitions at the front of Ranch Arena on a 393 x 852 DPR 2 viewport.

Use --reference /path/to/old/web from a git archive and --runs 3.
Numbers include forced canvas rasterization in headless Chromium. They do
not estimate hardware FPS. Chromium decodes available sprite sheets before
the first gesture. The first zoom includes building any per-scene indices.
"""
import argparse
import functools
import json
from pathlib import Path
import shutil
import statistics
import threading
from http.server import ThreadingHTTPServer

from playwright.sync_api import sync_playwright
from profile_render import Handler as ProfileHandler, web_root


class Handler(ProfileHandler):
    def translate_path(self, path):
        prefix, _, filename = path.lstrip("/").partition("/")
        if prefix == "old" and filename in {"people.mjs", "attendee-art.mjs"}:
            return str(self.reference / filename)
        return super().translate_path(path)


PROFILE = r"""
async (ver) => {
  document.head.innerHTML = '<meta name="viewport" content="width=device-width,initial-scale=1">';
  document.body.innerHTML =
    '<style>body{margin:0}canvas{width:393px;height:852px;position:fixed;inset:0}</style><canvas id=map></canvas><canvas id=waves></canvas><i id=tip></i><i id=scale></i><i id=plus></i><i id=minus></i><i id=fit></i><div id=panel></div>';
  const { MapView } = await import('/' + ver + '/map.mjs');
  const { TrafficLayer } = await import('/' + ver + '/traffic-layer.mjs');
  const { interactiveDefaults, generate, movement } = await import('/' + ver + '/scene.mjs');
  const { densityOf, readSite } = await import('/' + ver + '/rf.mjs');
  const { vehicles } = await import('/' + ver + '/vehicles.mjs');
  async function gz(name) {
    const b = (await fetch('/new/data/' + name + '.bin.gz')).body.pipeThrough(new DecompressionStream('gzip'));
    return new Response(b).arrayBuffer();
  }
  const site = readSite(await gz('site'), await gz('canopy'));
  const c = { ...interactiveDefaults, move: true };
  site.parking = vehicles(c.occupancy, c.crowdSeed, true);
  site.cars = site.parking.heights;
  const base = generate(c, site);
  base.density = densityOf(base.people);
  const map = new MapView({ placement: () => -1 });
  map.redraw = () => {};
  map.size();
  map.setSite(site);
  map.setScene(base, c, 0, true);
  const deadline = performance.now() + 30_000;
  while (!map.canopy) {
    if (performance.now() > deadline) throw Error('Canopy did not render');
    await new Promise(res => setTimeout(res, 20));
  }
  if (map.figures.ready) {
    await map.figures.ready;
    const { small, full, raster } = map.figures.wardrobe;
    if (!small || !full || !raster) throw Error('Missing attendee sheets or compact raster');
  }
  Object.assign(map, {cx:1229, cy:784});
  const read = ctx => ctx.getImageData(0, 0, 1, 1);
  const times = {}, raw = [];
  function time(key, z, draw, ctx) {
    const t = performance.now();
    draw();
    read(ctx);
    const dt = performance.now() - t;
    (times[key] ??= []).push(dt);
    raw.push([key,z,+dt.toFixed(2)]);
  }
  map.draw();
  read(map.ctx);
  const up = [0.28,0.31,0.55,0.75,1,1.35,1.6,2,2.5,2.69,2.71,2.9,3.2,3.6,4,4.6,5.2,6,7,8,9,10,11.9,12.1,14,16,18,20,23,26,30,36,45,55,65,75,78,83,90,105,130,168];
  for (const z of up.concat([...up].reverse())) {
    map.zoom = z;
    time(z<2.69 ? 'overview' : z<12 ? 'stage' : z<78 ? 'near' : 'deep', z, () => map.draw(), map.ctx);
  }
  // Cross the old and new LOD boundaries repeatedly in the same gesture.
  for (const threshold of [2.7, 4.5, 8.5, 12, 22, 26, 32, 78]) {
    for (const delta of [-0.1, 0.1, -0.2, 0.2]) {
      const z = threshold + delta;
      map.zoom = z;
      time('reversal', z, () => map.draw(), map.ctx);
    }
  }
  if (map.figures.ready && !map.people?.width) throw Error('Lost the overview across zooms');
  const frames = [base,movement(base,c,60)];
  const layer = new TrafficLayer({
    frames: frames.map(x=>x.nodes), people: frames.map(x=>x.people), load:{transmissions:[],margins:[]}
  });
  for (const z of [3,6,10,15,32,80]) {
    map.zoom = z;
    for(let i=0; i<10; i++){
      layer.time=1+i/30;
      time('walk'+z,z,()=>layer.draw(map,true),map.effect);
    }
  }
  function stats(data) {
    const sorted = data.slice().sort((a,b)=>a-b);
    return {sum: data.reduce((a,b)=>a+b,0), max: sorted.at(-1), p95:sorted[Math.ceil(data.length*0.95)-1]};
  }
  return {raw, ...Object.fromEntries(Object.entries(times).map(([k,data])=>[k,stats(data)]))};
}
"""


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--reference", required=True, type=web_root)
    parser.add_argument("--runs", type=int, default=3)
    parser.add_argument("--raw", action="store_true")
    args = parser.parse_args()
    handler = functools.partial(Handler, directory=Path("web").resolve(), reference=args.reference)
    results = {"old": [], "new": []}
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"), args=["--disable-dev-shm-usage"])
        print("Chromium", browser.version, flush=True)
        for i in range(args.runs):
            for version in (["old", "new"] if i % 2 == 0 else ["new", "old"]):
                page = browser.new_page(
                    viewport={"width": 393, "height": 852}, device_scale_factor=2, has_touch=True, is_mobile=True
                )
                page.goto(f"http://127.0.0.1:{server.server_port}/")
                data = page.evaluate(PROFILE, version)
                results[version].append(data)
                if args.raw:
                    print(version, json.dumps(data["raw"]), flush=True)
                page.close()
        browser.close()
        server.shutdown()
    print("Median of", args.runs, "runs, milliseconds. Before / after")
    for key in results["old"][0]:
        if key == "raw":
            continue
        numbers = []
        for field in ["sum", "p95", "max"]:
            values = [statistics.median(r[key][field] for r in runs) for runs in results.values()]
            numbers.append(f"{field} {values[0]:.1f} / {values[1]:.1f}")
        print(f"{key:10}", *numbers)


if __name__ == "__main__":
    main()
