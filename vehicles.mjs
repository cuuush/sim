// Synthetic campground parking, independent of handset placement. Coordinates
// are 1.5 m per map unit. Collision grid at 0.75 m resolution, heights in decimetres.
import { campAt, camps } from './camping.mjs';
import { roundedRect } from './canvas.mjs';

const LOW = 60,
  SIDE = 3360,
  METRES = 1.5;
const walkIn = new Set(['Sherwood Tent Only', 'Maplewoods', 'Effortless', 'Lucky Lake']);
const paint = [
  '#f0ede3',
  '#c9c9bf',
  '#aeb6b9',
  '#747e84',
  '#383f47',
  '#243948',
  '#884747',
  '#47788a',
  '#496551',
  '#b08c66',
  '#e4ded2',
  '#979ea3',
];

function random(seed) {
  let state = (seed ^ 0x93713eb7) >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
}

// Rasterize the same rectangles as the rendered vehicles using grid centre
// inclusion. Counting every touched cell would inflate car widths by ~40%.
function stamp(grid, x, y, width, length, height) {
  const l = Math.ceil(2 * (x - LOW) - width - 0.5);
  const r = Math.ceil(2 * (x - LOW) + width - 0.5);
  const t = Math.ceil(2 * (y - LOW) - length - 0.5);
  const b = Math.ceil(2 * (y - LOW) + length - 0.5);
  for (let j = t; j < b; j++) grid.fill(height, j * SIDE + l, j * SIDE + r);
}

// Vehicles line each aisle, tents back-to-back between aisles. Estimate
// from the 12 x 35 ft pitch at https://electricforest.com/passes/.
// Larger RV pitches and aisle widths are modeling assumptions. Lucky Lake
// mixes tent and car sites, so omit it in the absence of a site-level split.
// Leave crossing lanes at regular intervals rather than filling every field.
function buildRows() {
  const rows = [],
    districts = [[], []];
  for (const [name, l, t, r, b] of camps) {
    if (walkIn.has(name)) continue;
    const rv = name === 'GA RV';
    const pitch = (rv ? 6.1 : 12 * 0.3048) / METRES;
    const depth = (rv ? 15 : 35 * 0.3048) / METRES;
    const lane = (rv ? 8 : 5.5) / METRES;
    const module = depth * 2 + lane;
    const across = r - l < b - t;
    const span = across ? b - t : r - l;
    const deep = across ? r - l : b - t;
    const pairs = Math.floor(deep / module);
    const block = rv ? 10 : 16;
    let size = 0,
      slots = 0;
    while (size + pitch + (slots && slots % block === 0 ? lane : 0) <= span) {
      if (slots && slots % block === 0) size += lane;
      size += pitch;
      slots++;
    }
    const start = (span - size) / 2 + pitch / 2;
    const setback = (deep - module * pairs) / 2;
    for (let i = 0; i < pairs; i++)
      for (const sign of [-1, 1]) {
        const edge = setback + i * module + depth + (sign > 0 ? lane : 0);
        const district = l > 1300 ? 1 : 0;
        const row = { across, sign, edge: edge + (across ? l : t), rv, district, pitches: [] };
        for (let j = 0; j < slots; j++) {
          const along = start + j * pitch + Math.floor(j / block) * lane;
          const center = edge + (sign * depth) / 2;
          const x = l + (across ? center : along),
            y = t + (across ? along : center);
          if (campAt(x, y) !== name) continue;
          // Fill from Main Street and the Good Life entrances outwards. Weight
          // east-west distance more strongly to follow each field's outer edge.
          // Nominal pitch centers keep each row contiguous regardless of seed.
          const gx = district ? 1360 : 904;
          const gy = district ? (name === 'Back 40' ? 1216 : 623) : 968;
          const rankDistance = (x - gx) ** 2 + ((y - gy) * (district ? 0.4 : 0.65)) ** 2;
          const spot = { along: along + (across ? t : l), rankDistance };
          districts[district].push(spot);
          row.pitches.push(spot);
        }
        rows.push(row);
      }
  }
  for (const list of districts) {
    list.sort((a, b) => a.rankDistance - b.rankDistance);
    list.forEach((spot, i) => (spot.rank = i));
  }
  return { rows, east: districts[1].length, capacity: districts[0].length + districts[1].length };
}

const layout = buildRows();

export function vehicles(occupancy = 85, seed = 2025, visual = true) {
  const heights = new Uint8Array(SIDE * SIDE),
    rng = random(seed);
  const { capacity } = layout;
  const count = Math.round(capacity * Math.max(0, Math.min(1, occupancy / 100)));
  // Keep proportional shares of west and east pitches. Every additional
  // vehicle extends exactly one district's occupied prefix.
  const east = Math.round((count * layout.east) / capacity);
  const limit = [count - east, east];
  const rows = [];
  if (count)
    for (const { across, sign, edge, rv, district, pitches } of layout.rows) {
      const cars = [];
      for (const spot of pitches) {
        rng(); // Preserve the per-pitch random stream of the original layout.
        const along = spot.along + (rng() - 0.5) * 0.31;
        const type = rng();
        const length = (rv ? 7.6 + 3 * rng() : 4 + 1.1 * rng()) / METRES;
        const width = (rv ? 2.5 : 1.78 + 0.23 * rng()) / METRES;
        const height = rv
          ? 30 + Math.floor(type * 7)
          : type < 0.5
            ? 14 + Math.floor(5 * type)
            : 17 + Math.floor(8 * (type - 0.5));
        const inset = edge + sign * (length / 2 + 0.24 + 0.36 * rng());
        const color = Math.floor(rng() * paint.length);
        const backedIn = rng() < 0.35;
        if (spot.rank >= limit[district]) continue;
        const x = across ? inset : along,
          y = across ? along : inset;
        stamp(heights, x, y, across ? length : width, across ? width : length, height);
        if (visual) cars.push({ x, y, width, length, color, rv, backedIn });
      }
      if (cars.length) rows.push({ across, sign, edge, cars });
    }
  // Walk-in camping has no car stamp. Keep tents and open-sided canopies
  // out of the metal roof grid. Dry fabric loss is not calibrated.
  const tents = visual ? lakePitches(seed) : [];
  let parking;
  return {
    heights,
    count,
    capacity,
    tentCount: tents.length,
    draw(ctx, viewport) {
      const { z, gesturing, overview } = viewport;
      if (z <= 0.6) return;
      if (tents.length) drawLake(ctx, viewport, tents);
      if (!rows.length) return;
      // The first overview already needs every vehicle. Preserve that
      // drawing to reuse when a finger crosses into street-level detail.
      if (overview || (gesturing && z <= 4)) {
        if (parking === undefined) parking = parkingSheet(rows);
        if (parking) return drawSheet(parking, ctx, viewport);
      }
      drawRows(rows, ctx, viewport);
    },
  };
}

// Stylized roofs, with triangular panels and a stitched ridge. The
// footprint of each car stays unchanged even in the combined sprite.
const cloth = ['#e7d6b0', '#5d9da2', '#819164', '#dd9867', '#6b90c0', '#846b95', '#b6c7cf'];
function roof(ctx, kind, x, y, size) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size, size);
  ctx.fillStyle = '#09172b55';
  ctx.fillRect(0.04, 0.05, 0.96, 0.95);
  const tent = kind % 3 === 0;
  ctx.fillStyle = cloth[kind % cloth.length];
  ctx.strokeStyle = '#172938b0';
  ctx.lineWidth = 0.02;
  ctx.beginPath();
  roundedRect(ctx, 0.02, 0.02, 0.92, 0.92, tent ? 0.19 : 0.02);
  ctx.fill();
  ctx.stroke();
  const tip = tent ? 0.15 : 0.48;
  for (const [edge, peak, shade] of [[0.03, tip, '#ffffff58'], [0.93, 0.96 - tip, '#0e25364f']]) {
    ctx.fillStyle = shade;
    ctx.beginPath();
    ctx.moveTo(0.03, edge);
    ctx.lineTo(0.93, edge);
    ctx.lineTo(0.48, peak);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = '#142f4344';
  ctx.beginPath();
  ctx.moveTo(0.93, 0.03);
  ctx.lineTo(0.93, 0.93);
  ctx.lineTo(0.48, 0.96 - tip);
  ctx.lineTo(0.48, tip);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#ffffff66';
  ctx.fillRect(0.46, tip, 0.035, 1 - 2 * tip);
  ctx.restore();
}

// Use only the existing conservative Lucky Lake dry interiors, leaving
// breaks for cross aisles. These positions are illustrative tent pitches.
export function lakePitches(seed) {
  const rng = random(seed + 9204), result = [];
  for (const [name, l, t, r, b] of camps) {
    if (name !== 'Lucky Lake') continue;
    for (let y = t + 2; y <= b - 2; y += 4.4) {
      for (let x = l + 2; x <= r - 2; x += 3.4) {
        if (Math.floor((x - l) / 3.4) % 9 === 8 || Math.floor((y - t) / 4.4) % 6 === 5) continue;
        result.push({ x: x + rng() - 0.5, y: y + rng() - 0.5, kind: Math.floor(rng() * 12) });
      }
    }
  }
  return result;
}
const shelters = new Map();
function drawLake(ctx, {sx, sy, z, w, h}, tents) {
  if (sx(950) < 0 || sx(832) > w || sy(1493) < 0 || sy(1344) > h) return;
  ctx.save();
  ctx.globalAlpha *= carOpacity(z);
  for (const p of tents) {
    const x = sx(p.x), y = sy(p.y);
    if (x < -2*z || x > w+2*z || y < -2*z || y > h+2*z) continue;
    if (!shelters.has(p.kind)) {
      const tile = document.createElement('canvas');
      tile.width = tile.height = 80;
      roof(tile.getContext('2d'), p.kind, 0, 0, 80);
      shelters.set(p.kind, tile);
    }
    ctx.drawImage(shelters.get(p.kind), x-z, y-z, 2*z, 2*z);
  }
  ctx.restore();
}

// Bake bodywork and glass once. The worker and Node use only the height grid.
const sprites = new Map();
function sprite(color, rv, backedIn, miniature) {
  const id = 2 * (rv ? paint.length : color) + Number(backedIn) + (miniature ? 2 * (paint.length + 1) : 0);
  if (sprites.has(id)) return sprites.get(id);
  const canvas = document.createElement('canvas');
  const scale = miniature ? 8 : 1;
  canvas.width = (rv ? 96 : 144) / scale;
  canvas.height = (rv ? 336 : 392) / scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(1 / scale, (rv ? 1.5 : 1) / scale);
  if (!rv) {
    roof(ctx, (color * 5 + Number(backedIn)) % 12, 0, 240, 144);
    ctx.translate(24, 0);
  }
  if (backedIn) {
    ctx.translate(96, 224);
    ctx.rotate(Math.PI);
  }
  ctx.fillStyle = rv ? '#eee6d4' : paint[color];
  ctx.strokeStyle = '#16242b';
  ctx.lineWidth = 5;
  ctx.beginPath();
  roundedRect(ctx, 3, 3, 90, 218, rv ? 6 : 21);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#ffffff45';
  ctx.fillRect(10, 22, 4, 177);
  ctx.fillStyle = '#151c2980';
  ctx.fillRect(83, 21, 6, 183);
  ctx.fillStyle = '#233844';
  ctx.beginPath();
  ctx.moveTo(12, 60);
  ctx.quadraticCurveTo(48, 45, 84, 60);
  ctx.lineTo(76, 91);
  ctx.lineTo(20, 91);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#84b7c9';
  ctx.fillRect(24, 63, 48, 6);
  if (rv) {
    ctx.fillStyle = '#b6b5a8';
    ctx.fillRect(21, 102, 54, 35);
    ctx.fillRect(27, 161, 41, 23);
    ctx.fillStyle = '#686f71';
    ctx.fillRect(28, 106, 40, 26);
  } else {
    ctx.fillStyle = '#20303b';
    ctx.fillRect(18, 158, 60, 27);
    ctx.fillRect(10, 94, 7, 59);
    ctx.fillRect(79, 94, 7, 59);
    ctx.fillStyle = '#ffffff26';
    ctx.fillRect(22, 96, 51, 54);
  }
  ctx.fillStyle = '#edcd87';
  ctx.fillRect(11, 12, 18, 6);
  ctx.fillRect(67, 12, 18, 6);
  ctx.fillStyle = '#bc382f';
  ctx.fillRect(11, 205, 17, 8);
  ctx.fillRect(68, 205, 17, 8);
  sprites.set(id, canvas);
  return canvas;
}

const carOpacity = (z) => Math.min(0.97, (z - 0.6) * 0.72);

// Pack the actual occupied lots onto one transparent sheet at two pixels
// per map unit. A gutter keeps sampling inside each lot. The full set of
// 2026 lots fits in 1024 × 1520 (<6 MiB), including the 35 ft pitches.
function parkingSheet(rows) {
  const blocks = new Map();
  for (const row of rows) {
    const { x, y } = row.cars[0];
    const lot = camps.find(([, l, t, r, b]) => x >= l && y >= t && x <= r && y <= b);
    if (!lot) return null;
    if (!blocks.has(lot)) {
      const [, l, t, r, b] = lot;
      blocks.set(lot, { l: l - 1, t: t - 1, w: r - l + 2, h: b - t + 2, rows: [] });
    }
    blocks.get(lot).rows.push(row);
  }
  const lots = [...blocks.values()].sort((a, b) => b.h - a.h);
  let x = 0, y = 0, bottom = 0;
  for (const lot of lots) {
    if (x + 2 * lot.w > 1024) {
      x = 0;
      y = bottom;
    }
    lot.x = x;
    lot.y = y;
    x += 2 * lot.w;
    bottom = Math.max(bottom, y + 2 * lot.h);
    if (x > 1024 || bottom > 1536) return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = bottom;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  for (const lot of lots) {
    ctx.save();
    ctx.translate(lot.x, lot.y);
    drawRows(lot.rows, ctx, {
      sx: (px) => (px - lot.l) * 2, sy: (py) => (py - lot.t) * 2,
      z: 2, w: 2 * lot.w, h: 2 * lot.h,
    }, true);
    ctx.restore();
  }
  return { canvas, lots };
}

function drawSheet({ canvas, lots }, ctx, { sx, sy, w, h, z }) {
  ctx.save();
  ctx.globalAlpha *= carOpacity(z);
  for (const lot of lots) {
    const x = sx(lot.l), y = sy(lot.t);
    if (x + z * lot.w < 0 || x > w || y + z * lot.h < 0 || y > h) continue;
    ctx.drawImage(canvas, lot.x, lot.y, 2 * lot.w, 2 * lot.h, x, y, z * lot.w, z * lot.h);
  }
  ctx.restore();
}

function drawRows(rows, ctx, { sx, sy, z, w, h }, miniature = false) {
  ctx.save();
  if (!miniature) ctx.globalAlpha *= carOpacity(z);
  for (const { across, sign, edge, cars } of rows) {
    // Reject entire rows outside the view. Transform per row, not per vehicle.
    const cross = across ? sx(edge) : sy(edge);
    if (cross < -9 * z || cross > (across ? w : h) + 9 * z) continue;
    // Pitches are ordered along each aisle, even with the small offset
    // within a pitch. Reject entire rows before a transform or sprite call.
    const last = cars[cars.length - 1];
    const margin = 1.01 * z; // Up to 1.005 map units each side for an attached canopy.
    const end = (across ? h : w) + margin;
    if ((across ? sy(last.y) : sx(last.x)) < -margin ||
        (across ? sy(cars[0].y) : sx(cars[0].x)) > end) continue;
    ctx.save();
    if (across) ctx.transform(0, 1, sign, 0, 0, 0);
    else ctx.scale(1, sign);
    for (const car of cars) {
      const u = across ? sy(car.y) : sx(car.x);
      if (u < -margin) continue;
      if (u > end) break;
      const v = sign * (across ? sx(car.x) : sy(car.y));
      const width = car.width * z * (car.rv ? 1 : 1.5), length = car.length * z;
      ctx.drawImage(sprite(car.color, car.rv, car.backedIn, miniature),
        u - width / 2, v - length / 2, width, car.rv ? length : 1.75 * length);
    }
    ctx.restore();
  }
  ctx.restore();
}
