// Physical detail smaller than a radio-grid cell, or at a particular height.
// Geometry comes from the drawings. Electrical inputs and limits are in
// STRUCTURES.md. These are power estimates, never measured site coefficients.
import { M } from './map-scale.mjs';
import { entranceScreens } from './entrance.mjs';
import { presetTents } from './effortless.mjs';
import { venueBarriers } from './perimeter.mjs';
import { structures } from './structures.mjs';

// ITU-R P.2040-4 §2.2.2.2, normal incidence on an air/slab/air interface.
// The low-loss dielectric approximation gives the single-pass power decay.
// Independent sheets are power-averaged, without tracking cavity phase.
export function slabTransmission(wavelength, thickness, epsilon, lossTangent) {
  const n = Math.sqrt(epsilon);
  const phase = 2 * Math.PI * n * thickness / wavelength;
  const power = Math.exp(-phase * lossTangent);
  const r = ((n - 1) / (n + 1)) ** 2;
  return power * (1 - r) ** 2 / ((1 - r * power) ** 2 + 4 * r * power * Math.sin(phase) ** 2);
}

// Luukkonen et al. (2008), eqs. (2), (4). Electrically dense, continuous
// conducting strip mesh in air at normal incidence. Only for the tall
// mesh wings, not the wider pitch of the open crowd-control bars.
export function meshReflection(wavelength, pitch, wire) {
  const alpha = 2 * pitch / wavelength * Math.log(1 / Math.sin(Math.PI * wire / (2 * pitch)));
  return 1 / (1 + alpha * alpha);
}

export const radioScreens = [
  ...structures.filter(s => s.rfClass), ...entranceScreens, ...presetTents,
];

// Simple spatial buckets: clip once against each group's coarse extent
// before testing the actual rotated outlines. Each object belongs to
// exactly one bucket, even a fence that spans several map cells.
function indexScreens(screens) {
  const all = new Map();
  for (const s of screens) {
    const u = Math.floor(s.x / 48), v = Math.floor(s.y / 48);
    const id = u + v * 64;
    if (!all.has(id)) all.set(id, { x: 48*u + 24, y: 48*v + 24, radius: 0, rows: [] });
    const group = all.get(id);
    const a = s.angle * Math.PI / 180;
    const w = s.width / (2*M), h = s.depth / (2*M);
    const radius = Math.hypot(w,h);
    group.radius = Math.max(group.radius, Math.hypot(s.x - group.x, s.y - group.y) + radius);
    group.rows.push({ s, w, h, radius, co: Math.cos(a), si: Math.sin(a) });
  }
  return [...all.values()];
}
// Clip solid roofs too. Sampling the old 1.5 m raster could skip a real
// corner crossing and hit an adjacent parallel truck on the same link.
// The five open/technical roofs in structures have a specialized RF class.
const buildings = indexScreens([...structures, ...entranceScreens.filter(s => s.rfClass !== 'fence'), ...presetTents]);
const security = indexScreens(radioScreens.filter(s => s.rfClass === 'fence'));
const barriers = security.concat(indexScreens(venueBarriers));
const groups = buildings.concat(barriers);
const auditBaseline = buildings.concat(security);

// Parametric slab clipping in the plane. Using midpoint of the intercepted
// segment makes the height calculation independent of transmission direction.
// Sample count and map zoom cannot erase a 5 cm-wide fence.
export function crossings(ax, ay, dx, dy, buildingsOn = true, auditWithoutBoundary = false) {
  const length = Math.hypot(dx, dy);
  if (!length) return;
  const mx = ax + dx / 2, my = ay + dy / 2;
  const rx = Math.abs(dx)/2, ry = Math.abs(dy)/2;
  let hits;
  const index = auditWithoutBoundary ? (buildingsOn ? auditBaseline : security) : (buildingsOn ? groups : barriers);
  for (const g of index) {
    if (Math.abs(g.x - mx) > rx + g.radius || Math.abs(g.y - my) > ry + g.radius ||
        Math.abs((g.x - ax)*dy - (g.y - ay)*dx) > length*g.radius) continue;
    for (const { s, w, h, radius, co, si } of g.rows) {
      const x = s.x - ax, y = s.y - ay;
      if (Math.abs(x*dy - y*dx) > length*radius) continue;
      const a = x*co + y*si, b = y*co - x*si;
      const p = dx*co + dy*si, q = dy*co - dx*si;
      let entry = 0, exit = 1;
      if (Math.abs(p) < 1e-10) {
        if (Math.abs(a) > w) continue;
      } else {
        const l = (a - w)/p, r = (a + w)/p;
        entry = Math.max(entry, Math.min(l,r));
        exit = Math.min(exit, Math.max(l,r));
      }
      if (entry >= exit) continue;
      if (Math.abs(q) < 1e-10) {
        if (Math.abs(b) > h) continue;
      } else {
        const l = (b - h)/q, r = (b + h)/q;
        entry = Math.max(entry, Math.min(l,r));
        exit = Math.min(exit, Math.max(l,r));
      }
      if (entry + 1e-10 >= exit) continue;
      const u = (entry + exit) / 2;
      let height = s.height;
      if (s.rfClass === 'fly') {
        // Approximate the conical fly at the closest point on this chord.
        const k = Math.min(exit, Math.max(entry, (x*dx + y*dy) / (length*length)));
        height *= 1 - Math.hypot(x - dx*k, y - dy*k) / w;
        if (height <= 0) continue;
      }
      // At a shared corner the two adjoining panels can intercept the
      // same chord. Report it only once in the link inspector.
      if (s.cover && hits?.some(h => h.s.cover === s.cover && Math.abs(h.u - u) * length * M < 2 * s.depth)) continue;
      (hits ??= []).push({ s, u, height, entry, exit });
    }
  }
  return hits;
}

// Evaluate the fraction of power intercepted below a top edge, with the
// bare-ground and parked-vehicle horizon already accounted for. Subtract
// the bottom-edge contribution for a raised span or a roof on open sides.
export function screenLoss(hit, reference, knife, wave) {
  const { s, height, factor, above } = hit;
  function below(z) {
    const excess = knife((z - above) * factor) - reference;
    return excess <= 0 ? 0 : 1 - 10 ** (-excess / 10);
  }
  const top = below(height);
  if (!top) return 0;
  let blocked;
  switch (s.rfClass) {
    case 'fence': {
      // The queue dividers have open pickets. Use projected metal area
      // as a sensitivity estimate for those, not a mesh transmission law.
      const metal = s.height > 1.5 ? meshReflection(wave, 0.05, 0.0025) : 0.016 / 0.125;
      // Dry 130 g/m² polyethylene windscreen, approximated as a uniform
      // equal-mass film. Apply only to the power passing the wire grid.
      // No measured turf properties. Use the metal backing alone in the
      // maze, without applying live foliage loss to artificial grass.
      const cloth = s.cover === 'fabric' ? slabTransmission(wave, 0.130 / 950, 2.3, 0.0005) : 1;
      blocked = top * (1 - (1 - metal) * cloth);
      break;
    }
    case 'foh': {
      // Front-of-house console and equipment racks below the fabric roof.
      const racks = Math.min(1, 3.6 / s.width);
      blocked = racks * below(1.85) + 0.08 * (top - below(1.85));
      break;
    }
    case 'arch':
      // Towers have their own footprints. Avoid closing the walk-through.
      blocked = 0.32 * (top - below(height - 1.8));
      break;
    case 'openCanopy':
      // Sparse posts below the fabric and a light frame overhead.
      blocked = 0.025 * top + 0.10 * (top - below(height - 1.1));
      break;
    case 'fly':
      blocked = top * (1 - slabTransmission(wave, 0.0005, 2.8, 0.02) ** 2);
      break;
    default: throw Error('Unknown RF screen class ' + s.rfClass);
  }
  return -10 * Math.log10(1 - blocked);
}
