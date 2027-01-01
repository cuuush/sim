// All lengths in metres, frequencies in Hz, powers in dBm. See FIELD.md for limitations.
import { carries, W, LOW, HIGH, M, clamp, clearSpot, distance, parked, random } from './scene.mjs';
import { partialLoss, structureGrid, structureRegistry } from './structure-loss.mjs';
import { crossings, screenLoss } from './radio-screens.mjs';

export const txPower = (c, node) => (node.beacon ? c.beaconPower : c.power);
export const preambleSymbols = 16;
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
    return (preambleSymbols + 4.25 + 8 + blocks * (cr + 4)) * symbol;
  }
  return { sf, khz, cr, noise, threshold, slot, symbol, air };
}
export function readSite(buffer, fine) {
  const size = W * W;
  if (buffer.byteLength !== 3 * size) throw Error('Invalid site grid');
  const ground = new Float32Array(size);
  const decimetres = new Int16Array(buffer, 0, size);
  for (let i = 0; i < size; i++) ground[i] = decimetres[i] / 10;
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
const weights = k.map((y) => k.map((x) => (x * y) / (9 * 256)));
export function densityOf(people) {
  const d = new Float32Array(W * W);
  for (let n = 0; n < people.length; n += 2) {
    const at = index(people[n], people[n + 1]);
    const dx = at % W,
      dy = Math.floor(at / W);
    // Most kernels are wholly inside the site. Keep addition order and
    // round to Float32 after each person, including crowded dance floors.
    if (dx >= 2 && dx < W - 2 && dy >= 2 && dy < W - 2) {
      for (let y = 0, row = at - 2 * W; y < 5; y++, row += W) {
        const w = weights[y];
        d[row - 2] += w[0];
        d[row - 1] += w[1];
        d[row] += w[2];
        d[row + 1] += w[3];
        d[row + 2] += w[4];
      }
      continue;
    }
    for (let y = -2; y <= 2; y++)
      for (let x = -2; x <= 2; x++) {
        const cell = clamp(dx + x, 0, W - 1) + W * clamp(dy + y, 0, W - 1);
        d[cell] += weights[y + 2][x + 2];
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
    ? p.crowdCell ?? index(Math.fround(p.x), Math.fround(p.y))
    : -1;
}
// A 5×5 density kernel cannot extend beyond three 3 m cell diagonals.
const ownerReach = 13;

// The packet pose may lead or lag the crowd snapshot. Remove the wearer's
// kernel where that snapshot placed them, even if it's now well down the
// path. Do not subtract a bystander at the radio's current location.
export function radioAtPose(snapshot, pose) {
  const radio = { ...snapshot, ...pose };
  const cell = ownerCell(snapshot);
  if (cell >= 0 && cell !== ownerCell(radio)) {
    radio.crowdCell = cell;
    radio.crowdReach = ownerReach + distance(snapshot, radio);
  }
  return radio;
}
export function crowdLoss(c, people) {
  const cap = c.crowdCap ?? 24;
  return cap * (1 - Math.exp((-c.crowdSlope * people) / cap)) * c.bodies;
}
export const antennaHeight = (c, p) => p.radioHeight ?? (p.beacon ? c.mast :
  Math.max(0.3, c.handheld + (carries[p.carry]?.offset ?? 0)));
const C = 299792458;
export const wavelength = C / 915e6;
// Tolerance of the illustrated specular path against the gridded ground.
const clearance = 0.15;
export function knife(v) {
  return v <= -0.78 ? 0 : 6.9 + 20 * Math.log10(Math.hypot(v - 0.1, 1) + v - 0.1);
}
export const freeSpace = (d) => 20 * Math.log10((4 * Math.PI * d) / wavelength);

// Smooth local plane joining the terminal grounds. Vertical polarization,
// relative permittivity 15. Fresnel field coefficient, not a second packet.
export function reflection(d, a, b, permittivity = 15, coherence = 1) {
  const direct = Math.hypot(d, a - b),
    reflected = Math.hypot(d, a + b);
  const sin = (a + b) / reflected,
    root = Math.sqrt(permittivity - 1 + sin * sin);
  const gamma = (permittivity * sin - root) / (permittivity * sin + root);
  const relative = (gamma * direct) / reflected;
  return (
    -10 *
    Math.log10(
      1 + relative * relative + 2 * relative * coherence * Math.cos((2 * Math.PI * (reflected - direct)) / wavelength),
    )
  );
}

// A radio hanging on a backpack radiates best behind its carrier. The smooth
// bearing term varies a nominal endpoint penalty by ±50%. Unspecified headings
// (including virtual map receivers) use the angular mean.
function wearable(node, ux, uy) {
  if (node.beacon) return 0;
  const facing = node.fx === undefined ? 0 : node.fx * ux + node.fy * uy;
  const mode = carries[node.carry];
  return mode ? mode.wear * (1 + mode.facing * facing) : 1 + 0.5 * facing;
}

// Only the detailed link view needs the per-endpoint breakdown. Use the
// exact same projection and 1 m range floor as the RF budget.
export function bodyShadow(c, node, other) {
  const scale = M / Math.max(1, distance(node, other));
  const ux = (other.x - node.x) * scale, uy = (other.y - node.y) * scale;
  const dot = node.fx == null ? null : node.fx * ux + node.fy * uy;
  return {
    loss: wearable(node, ux, uy) * c.wear * c.bodies,
    placement: node.beacon ? 'Mast' : carries[node.carry]?.name ?? 'Reference handheld',
    bearing: node.beacon || dot == null || !(ux || uy) ? null :
      dot > 0.5 ? 'toward front' : dot < -0.5 ? 'toward back' : 'to the side',
  };
}

// One synchronous ray at a time per worker. Reuse ~93 KiB for even the
// map diagonal at 75 cm spacing. No buffer escapes into the returned
// profile. Float64 keeps clearances identical to recomputing the ray.
const rayCapacity = Math.ceil(Math.SQRT2 * (HIGH - LOW) * M / 0.75);
function rayBuffers(size) {
  return {
    clearances: new Float64Array(size),
    cells: new Int32Array(size),
    tops: new Float64Array(size),
  };
}
const scratch = rayBuffers(rayCapacity);

export function pathLoss(site, c, a, b, profile = null, exposure = null, obstacles = null) {
  const { ground, trees, density, canopy: fine, cars } = site;
  const ha = antennaHeight(c, a),
    hb = antennaHeight(c, b);
  const carrierA = ownerCell(a),
    carrierB = a.person === b.person ? -1 : ownerCell(b);
  const reachA = a.crowdReach ?? ownerReach,
    reachB = b.crowdReach ?? ownerReach;
  const d = Math.max(1, distance(a, b)),
    ax = a.x,
    ay = a.y,
    dx = b.x - ax,
    dy = b.y - ay;
  const za = ground[index(ax, ay)] + ha,
    zb = ground[index(b.x, b.y)] + hb;
  // Preserve the historical raster for the archived layout. Every
  // registered 2026 footprint uses its rotated outline below.
  const screens = c.structures && !c.venue2026 ? structureGrid(false) : null;
  const structures = screens && structureRegistry(false);
  let peaks, dominant;
  // Clear central venue has no camp parcels. Use the finer roof grid only
  // where the segment's bounding box can intersect parking.
  const parking = cars && !(Math.min(ax, b.x) > 918 && Math.max(ax, b.x) < 1361 && Math.max(ay, b.y) < 1040);
  // Roof sensitivity keeps the same sample positions for every other loss.
  const sampleCars = parking && !site.ignoreRoofs;
  const steps = Math.ceil(d / (parking ? 0.75 : fine || c.structures ? 1.5 : 3)),
    step = d / steps;
  const { clearances, cells, tops } = steps <= rayCapacity ? scratch : rayBuffers(steps);
  const curvature = (d * d) / (2 * (4 / 3) * 6371000);
  let canopy = 0,
    people = 0,
    sharedCanopy = 0,
    sharedPeople = 0,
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
  // Trace the direct ray once, keeping the terrain samples until the
  // horizons are known. A hill can raise the path over an earlier tree.
  for (let i = 0; i < steps; i++) {
    const u = (i + 0.5) / steps,
      q = 1 - u;
    const x = ax + dx * u - LOW,
      y = ay + dy * u - LOW;
    const cell = (y >> 1) * W + (x >> 1);
    const earth = ground[cell] + curvature * u * q,
      ray = za + (zb - za) * u;
    const h = ray - earth;
    const car = sampleCars ? cars[((y * 2) | 0) * 4 * W + ((x * 2) | 0)] * 0.1 : 0;
    // The same sloping, curvature-corrected ray used for vehicles.
    // Take one peak per footprint, also when bare earth blocks the ray.
    const screen = screens && screens[(y | 0) * 2 * W + (x | 0)];
    // Height-dependent and narrow screens use continuous intersections
    // below, even when their drawing also occupies a coarse cell.
    if (screen && !structures[screen - 1].rfClass) {
      const s = structures[screen - 1];
      const nu = (Math.SQRT2 * (s.height - h)) / Math.sqrt(wavelength * d * u * q);
      peaks ??= new Map();
      if (nu > (peaks.get(s) ?? -Infinity)) peaks.set(s, nu);
      if (profile && h <= s.height) canReflect = false;
    }
    if (h < 0) {
      left = Math.max(left, -h / u);
      right = Math.max(right, -h / q);
    }
    if (car && car > h) {
      metalL = Math.max(metalL, (car - h) / u);
      metalR = Math.max(metalR, (car - h) / q);
    }
    const top = fine ? fine[(y | 0) * 2 * W + (x | 0)] : trees[cell];
    clearances[i] = h;
    cells[i] = cell;
    tops[i] = top;
    // Once terrain blocks a path, both diffraction terms will use
    // horizon slopes. The profile still needs each Fresnel radius.
    if (left && !profile) continue;
    const r = Math.sqrt(wavelength * d * u * q);
    const vi = (-Math.SQRT2 * h) / r;
    if (vi > v) {
      v = vi;
      ridge = u;
    }
    if (car) carV = Math.max(carV, (Math.SQRT2 * (car - h)) / r);
    if (profile) {
      if (car && !under && car > h) roofs++;
      under = car > 0 && car > h;
      if (h - car + clearance < 2 * Math.min(q * ha, u * hb)) canReflect = false;
      const sample = { u, earth, top, car, ray, r, density: 0, path: ray };
      if (screen && !structures[screen - 1].rfClass) sample.screen = structures[screen - 1];
      profile.push(sample);
    }
  }
  metalL = Math.max(left, metalL);
  metalR = Math.max(right, metalR);

  // Integrate the clutter along the terrain envelope. Vehicle roof
  // horizons affect diffraction, never the integration height.
  for (let i = 0; i < steps; i++) {
    const u = (i + 0.5) / steps, q = 1 - u, cell = cells[i], top = tops[i];
    let h = clearances[i];
    if (left) {
      const rise = Math.min(left * u, right * q);
      h += rise;
      if (profile) profile[i].path = profile[i].ray + rise;
    }
    if (top && h < top) canopy += step;
    if (h < 2.05 || profile) {
      let rho = density[cell];
      if (rho) {
        if (carrierA >= 0 && u * d < reachA) rho -= contribution(cell, carrierA);
        if (carrierB >= 0 && q * d < reachB) rho -= contribution(cell, carrierB);
        rho = Math.max(0, rho);
        if (h < 2.05) {
          const amount = rho * step * clamp((2.05 - h) / 0.6, 0, 1);
          people += amount;
          if (exposure && top && h < top && amount > 0) {
            sharedCanopy += step;
            sharedPeople += amount;
          }
        }
      }
      if (profile) profile[i].density = rho;
    }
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
  let structure = 0, noCars = 0;
  if (peaks) {
    for (const [s, nu] of peaks) {
      const aboveTerrain = knife(nu) - flat - terrain;
      const excess = partialLoss(aboveTerrain - vehicle, s.kind);
      if (obstacles) obstacles.push({ screen: s, excess });
      if (excess > structure) {
        structure = excess;
        dominant = s.name;
      }
      if (exposure) noCars = Math.max(noCars, partialLoss(aboveTerrain, s.kind));
    }
  }
  const hits = c.venue2026 && crossings(ax, ay, dx, dy, c.structures === true, site.auditWithoutBoundary);
  if (hits) for (const hit of hits) {
    const { s, u } = hit, q = 1 - u;
    if (!s.rfClass) {
      // Integrate only inside the clipped chord. Use at least one sample
      // even for corner grazes and the same subdivisions in reverse.
      // Keep the highest edge per roof, then the strongest excess overall.
      const span = hit.exit - hit.entry;
      const n = Math.max(1, Math.ceil(span * steps - 1e-9));
      let peak = -Infinity;
      for (let k = 0; k < n; k++) {
        const t = hit.entry + (k + 0.5) * span / n, r = 1 - t;
        const groundAt = ground[index(ax + dx*t, ay + dy*t)] + curvature*t*r;
        const clearance = za*r + zb*t - groundAt - s.height;
        peak = Math.max(peak, -Math.SQRT2 * clearance / Math.sqrt(wavelength*d*t*r));
        if (profile) {
          const sample = profile[Math.min(steps - 1, Math.floor(t*steps))];
          if (!sample.screen || (sample.screenHeight ?? sample.screen.height) < s.height) {
            sample.screen = s;
            sample.screenHeight = s.height;
            sample.screenBottom = 0;
          }
          if (clearance <= 0) canReflect = false;
        }
      }
      const aboveTerrain = knife(peak) - flat - terrain;
      const excess = partialLoss(aboveTerrain - vehicle, s.kind);
      if (obstacles) obstacles.push({ screen: s, excess });
      if (excess > structure) {
        structure = excess;
        dominant = s.name;
      }
      if (exposure) noCars = Math.max(noCars, partialLoss(aboveTerrain, s.kind));
      continue;
    }
    const earth = ground[index(ax + dx*u, ay + dy*u)] + curvature*u*q;
    hit.above = za*q + zb*u - earth;
    hit.factor = Math.SQRT2 / Math.sqrt(wavelength*d*u*q);
    const excess = screenLoss(hit, flat + terrain + vehicle, knife, wavelength);
    if (obstacles) obstacles.push({ screen: s, excess });
    if (excess > structure) {
      structure = excess;
      dominant = s.name;
    }
    if (exposure) noCars = Math.max(noCars, screenLoss(hit, flat + terrain, knife, wavelength));
    if (profile) {
      const sample = profile[Math.min(steps - 1, Math.floor(u*steps))];
      if (!sample.screen || (sample.screenHeight ?? sample.screen.height) < hit.height) {
        sample.screen = s;
        sample.screenHeight = hit.height;
        sample.screenBottom = s.rfClass === 'arch' ? s.height - 1.8
          : s.rfClass === 'openCanopy' ? s.height - 1.1 : 0;
      }
      if (hit.above <= hit.height && s.rfClass !== 'openCanopy' && s.rfClass !== 'arch') canReflect = false;
    }
  }
  const forest = 26.5 * (1 - Math.exp((-0.17 * canopy) / 26.5)) * c.forest;
  const crowd = crowdLoss(c, people);

  const ux = (dx * M) / d,
    uy = (dy * M) / d;
  const facing = (wearable(a, ux, uy) + wearable(b, -ux, -uy)) * c.bodies;
  const body = c.wear * facing;
  if (exposure) {
    exposure.d = d;
    exposure.ha = ha;
    exposure.hb = hb;
    exposure.bounce = bounce;
    exposure.terrain = terrain;
    exposure.canopy = canopy;
    exposure.crowd = crowd;
    exposure.sharedCanopy = sharedCanopy;
    exposure.sharedPeople = sharedPeople;
    exposure.people = people;
    exposure.forest = forest;
    // The sensitivity study removes cars while leaving structures in place.
    exposure.vehicle = Math.max(0, vehicle + structure - noCars);
    exposure.facing = facing;
  }
  const gain = (a.beacon ? c.beaconGain : c.cardGain) + (b.beacon ? c.beaconGain : c.cardGain);
  const loss = fs + bounce + terrain + vehicle + structure + forest + crowd + body - gain;
  if (profile && metalL)
    for (const p of profile) p.envelope = p.ray + Math.min(metalL * p.u, metalR * (1 - p.u));
  if (profile) {
    // A clear broken line can still turn in mid-air over a depression.
    // Require contact with ground at the actual turn, including between
    // trace samples. This gates the illustration only. Smooth-plane loss
    // remains the reference against which excess diffraction is computed.
    if (canReflect && !metalL) {
      const u = ha / (ha + hb);
      const point = { x: ax + u * dx, y: ay + u * dy };
      const plane = (za - ha) * (1 - u) + (zb - hb) * u;
      const surface = ground[index(point.x, point.y)] + curvature * u * (1 - u);
      canReflect = Math.abs(surface - plane) <= clearance && !parked(site, point);
    }
    return {
      d,
      fs,
      bounce,
      terrain,
      vehicle,
      ...((screens || c.venue2026) && { structure, dominant, footprints: (peaks?.size ?? 0) + (hits?.length ?? 0) }),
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
  }
  return loss;
}

// Mulberry32 advances by one fixed increment per uniform draw. Jump to
// the two draws for a given Gaussian, preserving the original seeded series.
export function normalAt(seed, index) {
  const rng = random(seed + Math.imul(2 * index, 0x6d2b79f5));
  return Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
}

// The original 500 handhelds and up to 20 camp radios keep their published
// rows. Reserve all 20 even when no beacons are installed. A physical
// radio keeps its slot through resizing, movement and array reordering.
export function shadowSlots(nodes) {
  const cards = new Set(),
    masts = new Set();
  const slots = nodes.map((p) => {
    const id = p.radioId ?? (p.beacon ? undefined : p.person);
    const assigned = p.beacon ? masts : cards;
    if (!Number.isInteger(id) || id < 0 || assigned.has(id)) return null;
    assigned.add(id);
    return id;
  });
  // Anonymous test nodes and a proposed, as yet uninstalled beacon take
  // the first free number in their own class without displacing known IDs.
  let card = 0,
    mast = 0;
  return slots.map((id, i) => {
    if (nodes[i].beacon) {
      if (id === null) {
        while (masts.has(mast)) mast++;
        id = mast++;
      }
      return 500 + id;
    }
    if (id === null) {
      while (cards.has(card)) card++;
      id = card++;
    }
    return id < 500 ? id : id + 20;
  });
}

// Address the lower triangle by the unordered radio pair, independent of
// which other radios are currently present or where they appear in nodes.
export function shadowNormal(seed, a, b) {
  const hi = Math.max(a, b);
  return normalAt(seed + 17031, (hi * (hi - 1)) / 2 + Math.min(a, b));
}

// Reciprocal links. A single shadow realization per pair remains fixed during each snapshot.
export function matrix(
  site,
  c,
  nodes,
  handhelds,
  record,
  reuse = c.users,
  retainedMasts = null,
  lookup = null,
) {
  const terms = record ? {} : null;
  const triangle = handhelds?.triangle;
  const width = triangle ? handhelds.users : handhelds ? Math.sqrt(handhelds.length) : 0;
  const cached = Math.min(width, reuse, c.users);
  const n = nodes.length,
    loss = new Float32Array(n * n),
    slots = shadowSlots(nodes);
  for (let i = 0; i < n; i++) {
    loss[i * n + i] = Infinity;
    if (i < cached && triangle) {
      const start = (i * (i - 1)) / 2;
      for (let j = 0; j < i; j++) loss[i * n + j] = loss[j * n + i] = triangle[start + j];
      continue;
    }
    if (i < cached && handhelds.subarray) {
      // A previous live snapshot already has both halves.
      loss.set(handhelds.subarray(i * width, i * width + cached), i * n);
      loss[i * n + i] = Infinity;
      continue;
    }
    const reuseMast = retainedMasts?.[i - c.users];
    for (let j = 0; j < i; j++) {
      if (i < cached || (reuseMast && (j < cached || retainedMasts[j - c.users]))) {
        loss[i * n + j] = loss[j * n + i] = handhelds[i * width + j];
        continue;
      }
      if (lookup) {
        const value = lookup(i, j);
        if (value !== undefined) {
          loss[i * n + j] = loss[j * n + i] = value;
          continue;
        }
      }
      const normal = shadowNormal(c.seed, slots[i], slots[j]);
      // Keep the trace direction stable too, especially on raster boundaries.
      const first = slots[i] > slots[j] ? i : j;
      const second = first === i ? j : i;
      const budget = pathLoss(site, c, nodes[first], nodes[second], null, terms) + normal * c.shadow;
      if (record) record(i, j, terms, budget);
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
  firstColumn = 0,
  lastColumn = size,
) {
  const delta = (HIGH - LOW) / size;
  const p = { x: 0, y: 0 };
  for (let j = start; j < end; j++) {
    p.y = LOW + (j + 0.5) * delta;
    for (let i = firstColumn; i < lastColumn; i++) {
      p.x = LOW + (i + 0.5) * delta;
      // A map pixel represents a wearable standing beside a parked car.
      // Stay in the same camp within 4.5 m. Leave inaccessible pixels blank.
      const receiver = clearSpot(site, p, 3);
      values[j * size + i] = receiver ? txPower(c, source) - pathLoss(site, c, source, receiver) : -Infinity;
    }
  }
  return values;
}
