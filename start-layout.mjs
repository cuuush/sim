import { siteTag } from './paths.mjs';
import { decodeReference } from './reference-run.mjs';
import { W } from './scene.mjs';

// A release bundles only the digests. The loader fetches one optional
// layout for the requested page, in parallel with its terrain.
const published = typeof __FOREST_LAYOUTS__ === 'undefined' ? {} : __FOREST_LAYOUTS__;
const verified = new WeakMap();

export const layoutAvailable = id => Object.hasOwn(published, id);

export async function layoutBytesMatch(id, buffer) {
  if (!layoutAvailable(id) || !globalThis.crypto?.subtle || !(buffer instanceof ArrayBuffer)) return false;
  verified.delete(buffer);
  // Hash and read the same immutable snapshot even if the caller later
  // transfers the original buffer or edits its contents.
  const bytes = buffer.slice(0);
  const sum = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  const hex = Array.from(new Uint8Array(sum), n => n.toString(16).padStart(2, '0')).join('');
  if (hex !== published[id].bytesDigest) return false;
  verified.set(buffer, { id, bytes });
  return true;
}

function same(a, b) {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b))
    return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(k => Object.hasOwn(b, k) && same(a[k], b[k]));
}

function byteGrid(grid, length) {
  return grid instanceof Uint8Array && grid.length === length && grid.byteOffset % 4 === 0;
}

// Return a fresh mutable scene just like setup() or generate(). Never
// hydrate changed inputs, even if the requested cast name is the same.
export function startLayout(id, c, site, buffer) {
  const hit = verified.get(buffer);
  if (!hit || hit.id !== id) return;
  const { bytes } = hit;
  const size = new DataView(bytes).getUint32(0, true);
  const record = decodeReference(new Uint8Array(bytes, 4, size));
  const recipe = record.recipes.find(r => same(r.input, c));
  if (!recipe || record.id !== id || bytes.byteLength !== 4 + size + 8 * c.attendees) return;
  // siteTag compares words. Check the grid types and dimensions as well,
  // so a different interpretation of identical bytes cannot pass.
  if (!(site?.ground instanceof Float32Array) || site.ground.length !== W * W ||
      !byteGrid(site.canopy, 4 * W * W) || !byteGrid(site.cars, 16 * W * W) ||
      !same(record.tag, siteTag(site))) return;

  const packed = new Uint8Array(bytes, 4 + size);
  const people = new Float32Array(2 * c.attendees);
  const words = new Uint32Array(people.buffer), n = words.length;
  for (let i = 0; i < n; i++)
    words[i] = packed[i] | (packed[n + i] << 8) | (packed[2 * n + i] << 16) | (packed[3 * n + i] << 24);
  record.scene.base.people = people;
  return { ...record.scene, config: recipe.config };
}
