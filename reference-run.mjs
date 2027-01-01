// Recorded examples accelerate the first visit to the three published casts.
// The ordinary worker still constructs its RF route. Any changed input falls
// back to a fresh simulation. The revision versions the recording format.
export const referenceRevision = 1;
const published = typeof __FOREST_REFERENCES__ === 'undefined' ? {} : __FOREST_REFERENCES__;

export const referenceAvailable = id => Object.hasOwn(published, id);
export const referenceMatches = (record, id) => referenceAvailable(id) && record.modelDigest === published[id].modelDigest;

export async function referenceBytesMatch(id, bytes) {
  if (!referenceAvailable(id) || !globalThis.crypto?.subtle) return false;
  const sum = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  const hex = Array.from(new Uint8Array(sum), n => n.toString(16).padStart(2, '0')).join('');
  return hex === published[id].bytesDigest;
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.keys(value).sort().filter(k => value[k] !== undefined)
      .map(k => [k, canonical(value[k])]));
  return value;
}

function layoutSum(view) {
  if (!view) return null;
  let hash = 2166136261;
  for (const byte of new Uint8Array(view.buffer, view.byteOffset, view.byteLength))
    hash = Math.imul(hash ^ byte, 16777619);
  return hash >>> 0;
}

export function referenceKey(c, base, source, friend, dm, startTag) {
  const nodes = base.nodes.map(p => {
    // Sub-nanometre libm differences in generated camp coordinates and facing
    // directions have the same tolerance as the ordinary path signature.
    const node = { ...p };
    for (const k of ['x', 'y', 'fx', 'fy']) if (node[k] != null) node[k] = Math.round(node[k] * 1e8);
    return node;
  });
  return JSON.stringify(canonical([referenceRevision, c, source, friend, dm, startTag,
    nodes, layoutSum(base.people), base.floorMask?.map(layoutSum) ?? null, base.festivalMeetup ?? null]));
}

const arrays = { Int8Array, Uint8Array, Uint8ClampedArray, Int16Array, Uint16Array,
  Int32Array, Uint32Array, Float32Array, Float64Array };
const token = '$forest';
function encode(key, value) {
  if (ArrayBuffer.isView(value)) {
    const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    const chunks = [];
    for (let i = 0; i < bytes.length; i += 8192)
      chunks.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
    return { [token]: value.constructor.name, data: btoa(chunks.join('')) };
  }
  if (value === undefined) return { [token]: 'undefined' };
  if (typeof value === 'number' && (!Number.isFinite(value) || Object.is(value, -0)))
    return { [token]: 'number', data: Object.is(value, -0) ? '-0' : String(value) };
  return value;
}
export function encodeReference(record) {
  return new TextEncoder().encode(JSON.stringify(record, encode));
}

// Thousands of small typed arrays hold packet margins and walking poses.
// Avoid constructing an iterator and a temporary array of JS values for
// every string on phones without the native typed-array decoder.
export function recordingBytes(encoded) {
  if (typeof Uint8Array.fromBase64 === 'function') return Uint8Array.fromBase64(encoded);
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function restore(value) {
  if (!value || typeof value !== 'object') return value;
  if (value[token] === 'undefined') return undefined;
  if (value[token] === 'number') return Number(value.data);
  if (Object.hasOwn(arrays, value[token])) {
    const bytes = recordingBytes(value.data);
    return new arrays[value[token]](bytes.buffer);
  }
  for (const k of Object.keys(value)) value[k] = restore(value[k]);
  return value;
}
export function decodeReference(buffer) {
  return restore(JSON.parse(new TextDecoder().decode(buffer)));
}
