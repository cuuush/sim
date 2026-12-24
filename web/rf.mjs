// All lengths in metres, frequencies in Hz, powers in dBm. See FIELD.md for limitations.
import { W, LOW, HIGH, M, clamp, distance, random } from './scene.mjs';

export const txPower = (c, node) => (node.beacon ? c.beaconPower : c.power);
export const presets = {
  ShortTurbo: [7, 500, 1],
  ShortFast: [7, 250, 1],
  ShortSlow: [8, 250, 1],
  MediumTurbo: [9, 500, 1],
  MediumFast: [9, 250, 1],
  MediumSlow: [10, 250, 1],
  LongTurbo: [11, 500, 4],
  LongFast: [11, 250, 1],
  LongModerate: [11, 125, 4],
  LongSlow: [12, 125, 4],
};
export function modem(c) {
  const [sf, khz, cr] = presets[c.preset],
    bw = khz * 1000;
  const symbol = 2 ** sf / bw;
  const noise = -174 + 10 * Math.log10(bw) + 6 + c.extraNoise;
  const threshold = noise - 7.5 - (sf - 7) * 2.5;
  const slot = Math.floor(7.6 + 4500 * symbol) / 1000; // SX126x 4-symbol CAD + turnaround
  function air(bytes) {
    const blocks = Math.max(0, Math.ceil((8 * bytes - 4 * sf + 44) / (4 * (sf - 2 * (symbol > 0.016)))));
    return (16 + 4.25 + 8 + blocks * (cr + 4)) * symbol;
  }
  return { sf, khz, cr, noise, threshold, slot, symbol, air };
}
export function readSite(buffer, fine) {
  const size = W * W;
  if (buffer.byteLength !== 3 * size) throw Error('Invalid site grid');
  const ground = Float32Array.from(new Int16Array(buffer, 0, size), (z) => z / 10);
  const trees = new Uint8Array(buffer, size * 2, size);
  if (!fine) return { ground, trees };
  if (fine.byteLength !== 4 * size) throw Error('Invalid canopy grid');
  const canopy = new Uint8Array(fine);
  return { ground, trees, canopy };
}
export const index = (x, y) =>
  clamp(Math.floor((y - LOW) / 2), 0, W - 1) * W + clamp(Math.floor((x - LOW) / 2), 0, W - 1);

// A normalized 5x5 binomial kernel on the 3 m grid. Integral = number of people.
const k = [1, 4, 6, 4, 1];
export function densityOf(people) {
  const d = new Float32Array(W * W);
  for (let n = 0; n < people.length; n += 2) {
    const at = index(people[n], people[n + 1]);
    const dx = at % W,
      dy = Math.floor(at / W);
    for (let y = -2; y <= 2; y++)
      for (let x = -2; x <= 2; x++) {
        const cell =
          dx >= 2 && dx < W - 2 && dy >= 2 && dy < W - 2
            ? at + x + W * y
            : clamp(dx + x, 0, W - 1) + W * clamp(dy + y, 0, W - 1);
        d[cell] += (k[x + 2] * k[y + 2]) / (9 * 256);
      }
  }
  return d;
}

// Remove just the two carriers from the smoothed crowd. They are already
// covered by wearable(). Anonymous receivers and masts have no crowd entry.
function kernel(axis, centre) {
  const offset = axis - centre;
  if (Math.abs(offset) > 2) return 0;
  if (axis === 0 || axis === W - 1) return [11, 5, 1][Math.abs(offset)];
  return k[offset + 2];
}
function contribution(cell, owner) {
  return (kernel(cell % W, owner % W) * kernel((cell / W) | 0, (owner / W) | 0)) / (9 * 256);
}
function ownerCell(p) {
  return !p.beacon && Number.isInteger(p.person) && p.person >= 0
    ? index(Math.fround(p.x), Math.fround(p.y))
    : -1;
}
export function crowdLoss(c, people) {
  const cap = c.crowdCap ?? 24;
  return cap * (1 - Math.exp((-c.crowdSlope * people) / cap)) * c.bodies;
}
export const antennaHeight = (c, p) => (p.beacon ? c.mast : (p.radioHeight ?? c.handheld));
const C = 299792458;
export const wavelength = C / 915e6;
export function knife(v) {
  return v <= -0.78 ? 0 : 6.9 + 20 * Math.log10(Math.hypot(v - 0.1, 1) + v - 0.1);
}
export const freeSpace = (d) => 20 * Math.log10((4 * Math.PI * d) / wavelength);

// Smooth local plane joining the terminal grounds. Vertical polarization,
// relative permittivity 15. Fresnel field coefficient, not a second packet.
export function reflection(d, a, b) {
  const direct = Math.hypot(d, a - b),
    reflected = Math.hypot(d, a + b);
  const sin = (a + b) / reflected,
    root = Math.sqrt(14 + sin * sin);
  const gamma = (15 * sin - root) / (15 * sin + root);
  const relative = (gamma * direct) / reflected;
  return (
    -10 *
    Math.log10(
      1 + relative * relative + 2 * relative * Math.cos((2 * Math.PI * (reflected - direct)) / wavelength),
    )
  );
}

// A radio hanging on a backpack radiates best behind its carrier. The smooth
// bearing term varies a nominal endpoint penalty by ±50%. Unspecified headings
// (including virtual map receivers) use the angular mean.
function wearable(node, ux, uy) {
  if (node.beacon) return 0;
  const facing = node.fx === undefined ? 0 : node.fx * ux + node.fy * uy;
  return 1 + 0.5 * facing;
}

export function pathLoss(site, c, a, b, profile = null, exposure = null) {
  const { ground, trees, density, canopy: fine, cars } = site;
  const ha = antennaHeight(c, a),
    hb = antennaHeight(c, b);
  const carrierA = ownerCell(a),
    carrierB = a.person === b.person ? -1 : ownerCell(b);
  const d = Math.max(1, distance(a, b)),
    ax = a.x,
    ay = a.y,
    dx = b.x - ax,
    dy = b.y - ay;
  const za = ground[index(ax, ay)] + ha,
    zb = ground[index(b.x, b.y)] + hb;
  // Clear central venue has no camp parcels. Use the finer roof grid only
  // where the segment's bounding box can intersect parking.
  const parking = cars && !(Math.min(ax, b.x) > 918 && Math.max(ax, b.x) < 1361 && Math.max(ay, b.y) < 1040);
  const steps = Math.ceil(d / (parking ? 0.75 : fine ? 1.5 : 3)),
    step = d / steps;
  const curvature = (d * d) / (2 * (4 / 3) * 6371000);
  let canopy = 0,
    people = 0,
    v = -Infinity,
    carV = -Infinity,
    ridge = 0,
    roofs = 0;
  let left = 0,
    right = 0,
    metalL = 0,
    metalR = 0,
    under = false,
    canReflect = true;
  // First determine both horizons using the direct segment. A second pass is
  // needed only when that segment intersects ground or vehicle roofs.
  for (let pass = 0; pass < 2; pass++) {
    if (pass && !left) break;
    canopy = 0;
    people = 0;
    for (let i = 0; i < steps; i++) {
      const u = (i + 0.5) / steps,
        q = 1 - u;
      const x = ax + dx * u - LOW,
        y = ay + dy * u - LOW;
      const cell = (y >> 1) * W + (x >> 1);
      const top = fine ? fine[(y | 0) * 2 * W + (x | 0)] : trees[cell];
      const earth = ground[cell] + curvature * u * q,
        ray = za + (zb - za) * u;
      let h = ray - earth;
      // A 5x5 kernel cannot reach farther than three cell diagonals.
      let rho = density[cell];
      if (rho && (h < 2.05 || profile)) {
        if (carrierA >= 0 && u * d < 13) rho -= contribution(cell, carrierA);
        if (carrierB >= 0 && q * d < 13) rho -= contribution(cell, carrierB);
        rho = Math.max(0, rho);
      }
      if (!pass) {
        const car = parking ? cars[((y * 2) | 0) * 4 * W + ((x * 2) | 0)] * 0.1 : 0;
        const r = Math.sqrt(wavelength * d * u * q);
        const vi = (-Math.SQRT2 * h) / r;
        if (vi > v) {
          v = vi;
          ridge = u;
        }
        if (h < 0) {
          left = Math.max(left, -h / u);
          right = Math.max(right, -h / q);
        }
        if (car) {
          carV = Math.max(carV, (Math.SQRT2 * (car - h)) / r);
          if (car > h) {
            metalL = Math.max(metalL, (car - h) / u);
            metalR = Math.max(metalR, (car - h) / q);
          }
          if (!under && car > h) roofs++;
        }
        under = car > 0 && car > h;
        if (profile) {
          if (h - car + 0.15 < 2 * Math.min(q * ha, u * hb)) canReflect = false;
          profile.push({ u, earth, top, car, ray, r, density: rho, path: ray });
        }
      } else {
        // Correct the terrain path before integrating forest and crowd.
        // The virtual obstacle formed by two roofs can be far above either
        // roof. Using that height for foliage would erase intervening woods.
        const rise = Math.min(left * u, right * q);
        h += rise;
        if (profile) profile[i].path = ray + rise;
      }
      if (top && h < top) canopy += step;
      if (h < 2.05) people += rho * step * clamp((2.05 - h) / 0.6, 0, 1);
    }
    metalL = Math.max(left, metalL);
    metalR = Math.max(right, metalR);
  }
  const slant = Math.hypot(d, za - zb);
  const fs = freeSpace(slant),
    bounce = reflection(d, ha, hb);
  // P.526 Bullington point for transhorizon paths. Use the incremental
  // knife-edge term over a smooth-plane reference, then the additional
  // obstruction with roofs included. Do not add a fixed loss per vehicle.
  if (left) v = Math.sqrt((2 * left * right) / (wavelength * d));
  const combined = metalL ? Math.sqrt((2 * metalL * metalR) / (wavelength * d)) : Math.max(v, carV);
  const flat = knife(-Math.sqrt((8 * ha * hb) / (wavelength * d)));
  const terrain = Math.max(0, knife(v) - flat);
  const vehicle = Math.max(0, knife(combined) - flat - terrain);
  const forest = 26.5 * (1 - Math.exp((-0.17 * canopy) / 26.5)) * c.forest;
  const crowd = crowdLoss(c, people);

  const ux = (dx * M) / d,
    uy = (dy * M) / d;
  const facing = (wearable(a, ux, uy) + wearable(b, -ux, -uy)) * c.bodies;
  const body = c.wear * facing;
  if (exposure) {
    exposure.people = people;
    exposure.forest = forest;
    exposure.vehicle = vehicle;
    exposure.facing = facing;
  }
  const gain = (a.beacon ? c.beaconGain : c.cardGain) + (b.beacon ? c.beaconGain : c.cardGain);
  const loss = fs + bounce + terrain + vehicle + forest + crowd + body - gain;
  if (profile && metalL)
    for (const p of profile) p.envelope = p.ray + Math.min(metalL * p.u, metalR * (1 - p.u));
  if (profile)
    return {
      d,
      fs,
      bounce,
      terrain,
      vehicle,
      roofs,
      forest,
      crowd,
      body,
      canopy,
      gain,
      loss,
      rssi: txPower(c, a) - loss,
      timeUs: (slant / C) * 1e6,
      za,
      zb,
      ha,
      hb,
      ridge: metalL ? metalR / (metalL + metalR) : ridge,
      blocked: metalL > 0,
      canReflect: !metalL && canReflect,
    };
  return loss;
}

// Reciprocal links. A single shadow realization per pair remains fixed during each snapshot.
export function matrix(site, c, nodes, handhelds, record, reuse = c.users) {
  const terms = record ? {} : null;
  const width = handhelds ? Math.sqrt(handhelds.length) : 0;
  const cached = Math.min(width, reuse, c.users);
  const n = nodes.length,
    loss = new Float32Array(n * n),
    rng = random(c.seed + 17031);
  for (let i = 0; i < n; i++) {
    loss[i * n + i] = Infinity;
    for (let j = 0; j < i; j++) {
      const u = rng(),
        v = rng();
      if (i < cached) {
        loss[i * n + j] = loss[j * n + i] = handhelds[i * width + j];
        continue;
      }
      const normal = Math.sqrt(-2 * Math.log(1 - u)) * Math.cos(2 * Math.PI * v);
      const budget = pathLoss(site, c, nodes[i], nodes[j], null, terms) + normal * c.shadow;
      if (record) record(i, j, terms);
      loss[i * n + j] = loss[j * n + i] = budget;
    }
  }
  return loss;
}

// The layer shows median received power at handheld height, without random shadow.
// The worker can fill [start, end) rows of an existing raster between messages.
export function field(
  site,
  c,
  source,
  size = 210,
  values = new Float32Array(size * size),
  start = 0,
  end = size,
) {
  const delta = (HIGH - LOW) / size;
  const p = { x: 0, y: 0 };
  for (let j = start; j < end; j++) {
    p.y = LOW + (j + 0.5) * delta;
    for (let i = 0; i < size; i++) {
      p.x = LOW + (i + 0.5) * delta;
      values[j * size + i] = txPower(c, source) - pathLoss(site, c, source, p);
    }
  }
  return values;
}
