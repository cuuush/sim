// The same north-up height samples used by pathLoss. Show crown cover rather
// than interpreting each pixel as an individual tree or counting trunks.
import { HIGH, LOW, M, clamp } from './scene.mjs';

const sideMetres = 15;
function source(site) {
  const crowns = site.canopy ?? site.trees;
  const n = Math.sqrt(crowns.length);
  const scale = n / (HIGH - LOW);
  return { crowns, n, scale, radius: (sideMetres * scale) / (2 * M) };
}

// Fraction of a 15 by 15 m square covered by crowns, and mean height in m
// above ground on just that fraction. Weight partial cells by overlap area.
// At the edge use only the portion of the square within the survey.
export function canopyStats(site, x, y) {
  const { crowns, n, scale, radius } = source(site);
  const i = (x - LOW) * scale,
    j = (y - LOW) * scale;
  const left = Math.max(0, i - radius),
    right = Math.min(n, i + radius);
  const top = Math.max(0, j - radius),
    bottom = Math.min(n, j + radius);
  let occupied = 0,
    total = 0;
  for (let row = Math.floor(top); row < bottom; row++) {
    const dy = Math.min(row + 1, bottom) - Math.max(row, top);
    for (let col = Math.floor(left); col < right; col++) {
      const h = crowns[row * n + col];
      if (!h) continue;
      const area = dy * (Math.min(col + 1, right) - Math.max(col, left));
      occupied += area;
      total += area * h;
    }
  }
  return occupied > 0
    ? { cover: occupied / ((right - left) * (bottom - top)), height: total / occupied }
    : { cover: 0, height: 0 };
}

// Generate the entire overlay once. A running count per column and one row
// of prefix sums give the local 15 m cover fraction in linear time. Weight
// outer half-cells so it agrees with canopyStats at cell centres. This is
// purely cartographic, with no smoothing or multipliers on the RF path.
export async function shadeCanopy(site, pixels, flush) {
  const { crowns, n, radius } = source(site);
  const rows = pixels.length / (4 * n);
  const r = Math.floor(radius),
    trim = r + 0.5 - radius;
  const columns = new Uint16Array(n);
  const prefix = new Float32Array(n + 1);
  const span = new Float32Array(n);
  for (let x = 0; x < n; x++) {
    span[x] = Math.min(n, x + 0.5 + radius) - Math.max(0, x + 0.5 - radius);
    for (let y = 0; y < r; y++) if (crowns[y * n + x]) columns[x]++;
  }
  function updateCounts(y) {
    const start = (y - r) * n,
      end = (y + r) * n;
    for (let x = 0; x < n; x++) {
      if (start >= n && crowns[start - n + x]) columns[x]--;
      if (end < crowns.length && crowns[end + x]) columns[x]++;
      const partial =
        Number(start >= 0 && crowns[start + x] > 0) + Number(end < crowns.length && crowns[end + x] > 0);
      prefix[x + 1] = prefix[x] + columns[x] - trim * partial;
    }
  }
  function shadeRow(y, row) {
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      const h = crowns[i];
      if (!h) continue;
      const a = x - r,
        b = x + r;
      let count = prefix[Math.min(n, b + 1)] - prefix[Math.max(0, a)];
      if (a >= 0) count -= trim * (prefix[a + 1] - prefix[a]);
      if (b < n) count -= trim * (prefix[b + 1] - prefix[b]);
      const cover = count / (span[x] * span[y]);
      // More closed stands are darker and more opaque. Lift tall crowns
      // toward the sunlit greens of the illustrated festival basemap.
      const tall = clamp((h - 4) / 20, 0, 1);
      // Relief follows crown heights only. Never use a transition to open
      // ground as a slope or wrap the illumination around a row boundary.
      let light = 0;
      if (x > 0 && x + 1 < n && y > 0 && y + 1 < n) {
        const east = crowns[i + 1] || h,
          west = crowns[i - 1] || h;
        const south = crowns[i + n] || h,
          north = crowns[i - n] || h;
        light = clamp((east - west + south - north) * 2.6, -22, 22);
      }
      const p = 4 * (row * n + x);
      pixels[p] = 64 - 50 * cover + 33 * tall + light;
      pixels[p + 1] = 123 - 56 * cover + 52 * tall + light;
      pixels[p + 2] = 60 - 8 * cover + 18 * tall + light * 0.5;
      pixels[p + 3] = 124 + 103 * cover;
    }
  }
  // Keep touch and map events responsive on slower phones while the
  // off-screen layer is prepared. Only a completed layer is ever displayed.
  let until = performance.now() + 7;
  for (let y = 0, first = 0; y < n; y++) {
    updateCounts(y);
    shadeRow(y, y - first);
    // Keep the rolling density window across strips. Open cells in the
    // next strip must not inherit any pixels from the previous one.
    if (flush && (y + 1 === first + rows || y + 1 === n)) {
      flush(first, y + 1 - first);
      first = y + 1;
      if (first < n) pixels.fill(0);
    }
    if (y % 8 === 7 && performance.now() >= until) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      until = performance.now() + 7;
    }
  }
}

export async function canopyLayer(site) {
  const { n } = source(site);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = n;
  const ctx = canvas.getContext('2d');
  // Keep a single full-resolution canvas. A 64-row staging strip uses
  // 420 KiB at 1,680 px wide, where a second full frame took 10.8 MiB.
  const frame = ctx.createImageData(n, Math.min(64, n));
  await shadeCanopy(site, frame.data, (first, rows) => {
    ctx.putImageData(frame, 0, first, 0, 0, n, rows);
  });
  return canvas;
}
