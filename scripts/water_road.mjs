// Run from the repo root. Optional argument: USGS_one_meter_x55y482_MI_31Co_Oceana_2016.tif
// Uses only local data. The optional 1 m check needs Python 3 with rasterio.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { M, distance, webDefaults } from '../web/scene.mjs';
import { avenues } from '../web/footways.mjs';
import { givingTree } from '../web/entrance.mjs';
import { index, pathLoss } from '../web/rf.mjs';
import { siteData } from './radio_audit.mjs';

// The reference is the intersection of the drawn road and walked avenue.
// Neither the drawing nor the user photos survey the actual crossing.
const road = readFileSync(new URL('../web/festival.mjs', import.meta.url), 'utf8');
assert.ok(road.includes('L1018.75 861Q1020 910.5 1042.2 960'), 'Recheck the Water Road curve');
const at = t => ({ x: 1018.75 + 2.5*t + 20.95*t*t, y: 861 + 99*t });
const line = avenues[0];
const path = [];
for (let i = 0; i < line.length; i += 2) {
  const p = { x: line[i], y: line[i + 1] };
  p.s = i ? path.at(-1).s + distance(p, path.at(-1)) : 0;
  path.push(p);
}
const position = s => {
  const j = path.findIndex(p => p.s >= s);
  assert.ok(j > 0, 'Outside the walking route');
  const a = path[j-1], b = path[j], u = (s - a.s) / (b.s - a.s);
  return { x: a.x + u*(b.x - a.x), y: a.y + u*(b.y - a.y) };
};
const west = path.findIndex(p => p.x === 994 && p.y === 923);
assert.ok(west >= 0 && path[west+1].x === 1027 && path[west+1].y === 893, 'Recheck crossing');
const a = path[west], b = path[west+1];
let lo = 0, hi = 1;
for (let i = 0; i < 48; i++) {
  const t = (lo + hi) / 2;
  const p = at(t);
  if (p.y > a.y + (p.x - a.x) * (b.y - a.y) / (b.x - a.x)) hi = t;
  else lo = t;
}
const crossing = at(lo), offset = a.s + distance(a, crossing);
const walk = s => position(offset + s);
assert.ok(distance(crossing, walk(0)) < 0.001);
const site = siteData();
site.density = new Float32Array(site.ground.length);
const ground = p => site.ground[index(p.x,p.y)];
const positions = [-180,-60,-20,0,25,65,78,93,115].map(m => ({ m, ...walk(m) }));
positions.push({ m: 'Giving Tree', ...givingTree });

// Walk the Water Road curve in sub-20 cm chords, then sample either
// verge on the normal to the local tangent. Positive offsets go east.
function roadPoint(s, side = 0) {
  let t = lo, remain = Math.abs(s);
  while (remain > 0) {
    const next = t + Math.sign(s) * .001;
    assert.ok(next >= 0 && next <= 1);
    const length = distance(at(t), at(next));
    t += (next - t) * Math.min(1, remain / length);
    remain -= length;
  }
  const p = at(t), dx = 2.5 + 41.9*t, dy = 99;
  const delta = side / (M * Math.hypot(dx,dy));
  return { x: p.x + dy*delta, y: p.y - dx*delta };
}
for (const s of [-50,-25,0,25,35,45,50]) for (const side of [-15,0,15])
  positions.push({ m: 'road ' + s + ' offset ' + side, ...roadPoint(s, side) });

// Compare the same coordinates to the USGS processed DEM. Bilinearly
// interpolate the four surrounding pixel centres in NAD83 / UTM 16N.
const dem = process.argv[2] && JSON.parse(execFileSync(process.env.PYTHON || 'python3', [
  '-c', `
import json, sys, math, rasterio
from rasterio.windows import Window
values = []
with rasterio.open(sys.argv[1]) as src:
    assert src.crs.to_epsg() == 26916 and src.res == (1, 1)
    for east, north in json.loads(sys.argv[2]):
        col, row = (~src.transform) * (east, north)
        i, j = math.floor(col-.5), math.floor(row-.5)
        u, v = col-i-.5, row-j-.5
        z = src.read(1, window=Window(i,j,2,2), masked=True)
        assert z.shape == (2,2) and z.count() == 4
        values.append(float((1-v)*((1-u)*z[0,0]+u*z[0,1]) + v*((1-u)*z[1,0]+u*z[1,1])))
print(json.dumps(values))`, process.argv[2], JSON.stringify(positions.map(p => [549500 + p.x*M, 4820200 - p.y*M])),
], { timeout: 10000, encoding: 'utf8' }));

const round = v => Number(v.toFixed(2));
console.table(positions.map((p,i) => ({
  metres: p.m, x: round(p.x), y: round(p.y), grid: round(ground(p)),
  ...(dem && { usgs: round(dem[i]) }),
})));
for (const [start, end] of [[-180,-20], [65,115], [78,93]]) {
  const rise = ground(walk(end)) - ground(walk(start));
  console.log({ start, end, rise: round(rise), feet: round(rise / .3048), grade: round(100*rise/(end-start)) });
}

// Isolate the terrain component. The ray takes the straight line between
// the two sampled positions, even if the path bends between them.
const config = { ...webDefaults, structures: false };
const links = [];
for (const [start,end] of [[-60,65], [0,65], [65,115], [-60,115]]) {
  for (const radioHeight of [1.22, 3]) {
    const samples = [];
    const endpoint = s => ({ ...walk(s), radioHeight });
    const p = pathLoss(site, config, endpoint(start), endpoint(end), samples);
    links.push({ start, end, radioHeight, distance: round(p.d), terrainDb: round(p.terrain),
      minClearanceM: round(Math.min(...samples.map(s => s.ray - s.earth))) });
  }
}
console.table(links);

// Plot the actual quantized RF surface. Sample at 1 m along the avenue,
// without interpolating a fictitious slope across adjacent 3 m cells.
const X = s => round(80 + (s+90)*2.4);
const Y = elevation => round(315 - (elevation-212.5)*145);
const trace = (start, end) => {
  let d = 'M' + X(start) + ' ' + Y(ground(walk(start)));
  for (let s = start + 1; s <= end; s++) d += 'H' + X(s) + 'V' + Y(ground(walk(s)));
  return d;
};
const rise = (ground(walk(115)) - ground(walk(65))) / .3048;
const chart = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 418" width="640" height="418" role="img" aria-labelledby="title desc">
<title id="title">Elevation on the walk from Tripolee toward Ranch Arena</title>
<desc id="desc">The model crosses Water Road, crests, dips and rises ${rise.toFixed(1)} feet from 65 to 115 metres past the crossing. The vertical scale is exaggerated.</desc>
<rect width="640" height="418" rx="18" fill="#f2f6ed"/>
<g font-family="DejaVu Sans,sans-serif" font-size="18" fill="#173f33">
<text x="20" y="35" font-size="24" font-weight="bold">Tripolee → Ranch Arena</text>
<text x="20" y="63">Ground elevation (m) · Vertical scale exaggerated</text>
${[212.5,213,213.5,214].map(h => `<path d="M80 ${Y(h)}H596" stroke="#aabfad"/><text x="70" text-anchor="end" y="${Y(h)+6}">${h.toFixed(1)}</text>`).join('\n')}
<path d="${trace(-90,125)}V340H80Z" fill="#d3e6cf"/>
<path d="M296 117V340" stroke="#655742" stroke-width="2" stroke-dasharray="6 5"/>
<path d="${trace(-90,125)}" stroke="#246655" stroke-width="4" fill="none" stroke-linejoin="round"/>
<path d="${trace(65,115)}" stroke="#a03c17" stroke-width="5" fill="none" stroke-linejoin="round"/>
${[0,25,65,115].map(s => `<circle cx="${X(s)}" cy="${Y(ground(walk(s)))}" r="6" fill="${s<65?'#246655':'#a03c17'}" stroke="white" stroke-width="2"/>`).join('\n')}
<g font-weight="bold">
<text x="288" y="119" text-anchor="end">Water Road</text>
<text x="356" y="118" text-anchor="middle">Crest</text>
<text x="414" y="298" text-anchor="middle">Dip</text>
<text x="552" y="229" text-anchor="middle" fill="#923216" font-size="23">+${rise.toFixed(1)} ft</text>
</g>
<path d="M80 340H596" stroke="#839a88"/>
${[-90,-45,0,25,65,115].map(s => `<text x="${X(s)}" y="365" text-anchor="middle">${s>0?'+':''}${s}</text>`).join('\n')}
<text x="335" y="399" text-anchor="middle">Distance from Water Road (m)</text>
</g>
</svg>
`;
writeFileSync(new URL('../charts/water-road.svg', import.meta.url), chart);
