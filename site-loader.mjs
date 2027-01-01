import { layoutBytesMatch } from './start-layout.mjs';
import { W } from './scene.mjs';
import { referenceBytesMatch } from './reference-run.mjs';

const terrain = new Map([
  ['site.bin', W * W * 3],
  ['canopy.bin', W * W * 4],
]);
const maxBytes = 4 * 1024 * 1024;

// Each shipped asset is a single gzip member. Check the trailer's byte count
// before allocating and limit the actual output to that size. Some HTTP
// servers send Content-Encoding: gzip and the browser already inflated it.
async function decode(bytes, size, signal) {
  if (bytes.byteLength > maxBytes) throw Error('oversized file');
  const data = new Uint8Array(bytes);
  if (data[0] !== 31 || data[1] !== 139) return bytes;
  if (bytes.byteLength < 18) throw Error('incomplete gzip file');
  const length = new DataView(bytes).getUint32(bytes.byteLength - 4, true);
  if (!length || length > maxBytes || (size && length !== size)) throw Error('invalid gzip size');
  const output = new Uint8Array(length);
  let pos = 0;
  const append = (chunk) => {
    output.set(chunk, pos);
    pos += chunk.length;
  };
  let stream;
  if (typeof DecompressionStream === 'function') {
    try {
      stream = new Response(bytes).body.pipeThrough(new DecompressionStream('gzip'));
    } catch {
      // Some WebViews expose Streams but lack the gzip transform.
    }
  }
  if (stream) {
    const reader = stream.getReader();
    const cancel = () => reader.cancel().catch(() => {});
    signal.addEventListener('abort', cancel);
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        append(value);
      }
    } catch {
      cancel();
      throw Error('invalid gzip data');
    } finally {
      signal.removeEventListener('abort', cancel);
    }
  } else {
    const { Inflate } = await import('./vendor/pako-inflate.mjs');
    if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
    const decoder = new Inflate({ windowBits: 31 });
    decoder.onData = append;
    // Require an actual end-of-stream marker and verified checksum.
    if (!decoder.push(data, false) || !decoder.ended || decoder.strm.avail_in)
      throw Error('invalid gzip data');
  }
  if (pos !== length) throw Error('incomplete gzip data');
  return output.buffer;
}

// The worker verifies the full numerical signature before reusing paths.
// Here we only need to reject unrelated files and truncated downloads.
function validPaths(buffer) {
  if (buffer.byteLength < 8 || buffer.byteLength % 4) return false;
  const len = new DataView(buffer).getUint32(0, true);
  if (!len || len > 4096 || len + 4 > buffer.byteLength) return false;
  const { users, from, relativeTo } = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, len)));
  if (!Number.isInteger(users) || users < 1 || users > 1000) return false;
  if (from != null && (!Number.isInteger(from) || from < 0 || from >= users)) return false;
  const count = (n) => (n * (n - 1)) / 2;
  if (relativeTo != null && (typeof relativeTo !== 'string' || !relativeTo || from != null)) return false;
  const entries = count(users) + (relativeTo != null ? 0 : from == null ? 210 * 210 : -count(from));
  return buffer.byteLength === 4 * (1 + Math.ceil(len / 4) + entries);
}

async function download(name, options) {
  const response = await fetch('./data/' + name + '.gz', options);
  if (!response.ok) throw Error('HTTP ' + response.status);
  if (/^(text\/html|application\/json)\b/i.test(response.headers.get('content-type')))
    throw Error('expected binary data');
  if (Number(response.headers.get('content-length')) > maxBytes) throw Error('oversized download');
  const size = terrain.get(name);
  const buffer = await decode(await response.arrayBuffer(), size, options.signal);
  // Full packet recordings are UTF-8 envelopes. The worker validates their
  // model, geometry, complete inputs and trial before displaying a result.
  const reference = /^2026\/([a-z-]+)-reference\.bin$/.exec(name);
  if (reference && !await referenceBytesMatch(reference[1], buffer)) throw Error('stale recording');
  const layout = /^2026\/([a-z-]+)-layout\.bin$/.exec(name);
  if (layout && !await layoutBytesMatch(layout[1], buffer)) throw Error('stale layout');
  if (size ? buffer.byteLength !== size : !reference && !layout && !validPaths(buffer)) throw Error('invalid data');
  return buffer;
}

// Race the entire operation, including body consumption and inflation. A
// request joined to a pending preload may not promptly reject on abort.
async function attempt(name, timeoutMs, cache, signal) {
  const controller = new AbortController();
  let timer, abort;
  const deadline = new Promise((_, reject) => {
    abort = () => reject(signal.reason ?? new DOMException('Cancelled', 'AbortError'));
    signal?.addEventListener('abort', abort, { once: true });
    timer = setTimeout(() => reject(Error('download timed out')), Math.min(60000, timeoutMs));
  });
  try {
    return await Promise.race([download(name, { cache, signal: controller.signal }), deadline]);
  } catch (error) {
    controller.abort();
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

// Failed acceleration files can be skipped. Site elevation and canopy are
// mandatory so that startup never silently switches to a different RF model.
export async function load(name, options = {}) {
  const {
    optional = !terrain.has(name),
    timeoutMs = optional ? 6000 : 12000,
    retries = optional ? 0 : 1,
    signal,
    onRetry,
    cache = 'default',
  } = options;
  const limit = Math.min(2, Math.trunc(retries)) || 0;
  for (let i = 0; ; i++) {
    if (signal?.aborted) throw signal.reason ?? new DOMException('Cancelled', 'AbortError');
    try {
      return await attempt(name, timeoutMs, i ? 'reload' : cache, signal);
    } catch (error) {
      if (signal?.aborted) throw error;
      if (i >= limit) {
        if (optional) return null;
        throw Error(name + ' · ' + error.message);
      }
      onRetry?.(error, i + 2);
    }
  }
}
