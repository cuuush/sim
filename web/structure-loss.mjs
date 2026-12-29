// Footprints are hand-registered scenario inputs. Keep the numerical model
// separate from the map renderer so both workers and the CLI use it.
import { LOW, W, M } from './scene.mjs';
import { structures as extended, legacyStructures } from './structures.mjs';

// Coarse sensitivity assumptions, not measured wall transmission. Fractions
// describe how much of the power encounters a screen instead of passing
// gaps and light cover. Even a grazing ray cannot collect a loss per pixel.
export const screening = { building: 0.95, stage: 0.85, vendor: 0.5, tent: 0.15, food: 0.8, truck: 0.97 };
export const structureRevision = (venue2026, forestFence = false) => {
  if (!venue2026) return 'EF26-markets-3';
  return forestFence ? 'EF26-venue-8-perimeter-1' : 'EF26-venue-8';
};
export const structureRegistry = venue2026 => venue2026 ? extended : legacyStructures;

const grids = new Map();
export function structureGrid(venue2026 = false) {
  const structures = structureRegistry(venue2026);
  if (grids.has(structures)) return grids.get(structures);
  if (structures.length > 65535) throw Error('Structure grid needs wider indices');
  const size = 2 * W;
  const Index = structures.length <= 255 ? Uint8Array : Uint16Array;
  const cells = new Index(size * size);
  for (const [i, s] of structures.entries()) {
    const a = (s.angle * Math.PI) / 180;
    const cos = Math.cos(a), sin = Math.sin(a);
    const radius = Math.hypot(s.width, s.depth) / (2 * M);
    const cx = s.x - LOW, cy = s.y - LOW;
    for (let y = Math.max(0, Math.floor(cy - radius)); y < Math.min(size, cy + radius); y++)
      for (let x = Math.max(0, Math.floor(cx - radius)); x < Math.min(size, cx + radius); x++) {
        const dx = (x + 0.5 - cx) * M, dy = (y + 0.5 - cy) * M;
        if (Math.abs(dx * cos + dy * sin) <= s.width / 2 &&
            Math.abs(dy * cos - dx * sin) <= s.depth / 2)
          cells[y * size + x] = i + 1;
      }
  }
  grids.set(structures, cells);
  return cells;
}

// Incoherent power sum for a partial screen. Only the strongest excess
// over the existing diffraction horizon is charged along the entire path.
export function partialLoss(extra, kind) {
  if (extra <= 0) return 0;
  return -10 * Math.log10(1 - screening[kind] * (1 - 10 ** (-extra / 10)));
}
