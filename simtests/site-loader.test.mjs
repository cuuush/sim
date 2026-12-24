import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { load } from '../web/site-loader.mjs';

const file = (name) => readFileSync(new URL('../web/data/' + name + '.gz', import.meta.url));
function withoutNative(t) {
  const old = globalThis.DecompressionStream;
  globalThis.DecompressionStream = undefined;
  t.after(() => {
    globalThis.DecompressionStream = old;
  });
}

test('site loader preserves native gzip, browser-decoded data and every path format', async (t) => {
  let body;
  t.mock.method(globalThis, 'fetch', async () => new Response(body));
  for (const key of [
    'site',
    'canopy',
    'paths',
    'afternoon',
    'back40',
    'growth-0',
    'extend-500-0',
    'exit-1',
    'walk-2',
  ]) {
    const name = key + '.bin';
    body = file(name);
    const expected = gunzipSync(body);
    assert.deepEqual(Buffer.from(await load(name)), expected);
    body = expected;
    assert.deepEqual(Buffer.from(await load(name)), expected);
  }
});

test('browsers without DecompressionStream use the same site, canopy and path bytes', async (t) => {
  withoutNative(t);
  t.mock.method(
    globalThis,
    'fetch',
    async (url) => new Response(readFileSync(new URL('../web/' + url, import.meta.url))),
  );
  for (const name of ['site.bin', 'canopy.bin', 'paths.bin']) {
    assert.deepEqual(Buffer.from(await load(name)), gunzipSync(file(name)));
  }
});

test('a failed site preload is retried once with cache bypass, without changing the data', async (t) => {
  const cache = [],
    attempts = [];
  const bytes = file('site.bin');
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, './data/site.bin.gz');
    cache.push(options.cache);
    return cache.length === 1 ? new Response('offline', { status: 503 }) : new Response(bytes);
  });
  const actual = await load('site.bin', { onRetry: (error, next) => attempts.push([error.message, next]) });
  assert.deepEqual(cache, ['default', 'reload']);
  assert.deepEqual(attempts, [['HTTP 503', 2]]);
  assert.deepEqual(Buffer.from(actual), gunzipSync(bytes));
});

test('stalled request and stalled body both time out and abort, optional caches can be skipped', async (t) => {
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (_, { signal }) => {
    requests.push(signal);
    if (requests.length === 1) return new Promise(() => {});
    return new Response(new ReadableStream());
  });
  await assert.rejects(load('site.bin', { timeoutMs: 10 }), /site\.bin.*timed out/);
  assert.equal(requests.length, 2);
  assert.equal(await load('paths.bin', { timeoutMs: 10 }), null);
  assert.equal(requests.length, 3);
  assert.ok(requests.every((s) => s.aborted));
});

test('caller cancellation prevents attempts and retries', async (t) => {
  const c = new AbortController();
  const request = t.mock.method(globalThis, 'fetch', async () => new Promise(() => {}));
  const promise = load('canopy.bin', { signal: c.signal });
  c.abort();
  await assert.rejects(promise, { name: 'AbortError' });
  await assert.rejects(load('site.bin', { signal: c.signal }), { name: 'AbortError' });
  assert.equal(request.mock.callCount(), 1);
});

test('unrelated pages, short grids and truncated path bundles cannot become RF inputs', async (t) => {
  let body = () => new Response('No such page', { headers: { 'content-type': 'text/html; charset=UTF-8' } });
  t.mock.method(globalThis, 'fetch', async () => body());
  await assert.rejects(load('site.bin', { retries: 0 }), /site\.bin.*binary/);
  assert.equal(await load('paths.bin'), null);
  body = () => new Response(new Uint8Array(32));
  await assert.rejects(load('canopy.bin', { retries: 0 }), /canopy\.bin.*invalid/);
  const partial = gunzipSync(file('paths.bin')).subarray(0, -4);
  body = () => new Response(partial);
  assert.equal(await load('paths.bin'), null);
  await assert.rejects(load('paths.bin', { optional: false, retries: 0 }), /paths\.bin.*invalid/);
});

test('bad gzip checksum and implausible output size fail with or without native support', async (t) => {
  const bytes = file('canopy.bin');
  t.mock.method(globalThis, 'fetch', async () => new Response(bytes));
  bytes[bytes.length - 8] ^= 1;
  await assert.rejects(load('canopy.bin', { retries: 0 }), /gzip data/);
  withoutNative(t);
  await assert.rejects(load('canopy.bin', { retries: 0 }), /gzip data/);
  bytes.writeUInt32LE(0xffffffff, bytes.length - 4);
  await assert.rejects(load('canopy.bin', { retries: 0 }), /gzip size/);
});
