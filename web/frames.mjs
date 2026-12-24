// LoRa payload bytes including the Meshtastic header. modem.air() accounts
// for the preamble, physical header, error correction and CRC separately.
// Firmware references below are relative to
// https://github.com/efmesh/firmware/tree/5741a58a2dc2ce1524216333269a92b35c20f146/src
// mesh/RadioInterface.h lines 21–24 and mesh/Router.cpp lines 1504–1557.
export const MAX_FRAME_BYTES = 255;
const HEADER = 16,
  PKI_OVERHEAD = 12;
const utf8 = new TextEncoder();

function varintBytes(value) {
  let length = 1;
  while (value >= 128) {
    value = Math.floor(value / 128);
    length++;
  }
  return length;
}

// All modeled ports fit in one varint byte. Originating firmware includes
// Data.bitfield even when its value is zero. Use null to model its absence.
// mesh/generated/meshtastic/mesh.pb.h lines 2642–2652 and mesh/Router.cpp
// lines 1404–1437. Assumes a compatible channel with no optional signature,
// reply threading, emoji reaction, or extra application metadata.
export function dataFrame(payloadBytes, { bitfield = 1, requestId = false, pki = false } = {}) {
  if (!Number.isSafeInteger(payloadBytes) || payloadBytes < 0) throw new RangeError('Invalid byte count');
  if (bitfield !== null && (!Number.isInteger(bitfield) || bitfield < 0 || bitfield > 0xffffffff))
    throw new RangeError('Invalid Data bitfield');
  const port = 2;
  const payload = payloadBytes ? 1 + varintBytes(payloadBytes) + payloadBytes : 0;
  const flags = bitfield === null ? 0 : 1 + varintBytes(bitfield);
  return HEADER + port + payload + flags + (requestId ? 5 : 0) + (pki ? PKI_OVERHEAD : 0);
}

// Return the full requirement even for oversized drafts. The caller can
// compare with MAX_FRAME_BYTES without silently truncating UTF-8 text.
export function textFrame(text, dm = false) {
  return dataFrame(utf8.encode(text).byteLength, { pki: dm });
}

// A story sends its stated text. The generic test keeps the adjustable
// background frame size for controlled comparisons.
export function probeSize(c, dm) {
  return c.probeText ? textFrame(c.probeText, dm) : c.packetSize + (dm ? PKI_OVERHEAD : 0);
}

// Compact reproduces efsim/firmware.py lines 75–80. Full adds the fields
// enabled by mesh/NodeDB.cpp lines 1434–1438 and populated by
// modules/PositionModule.cpp lines 210–269. The field numbers/types are in
// mesh/generated/meshtastic/mesh.pb.h lines 2584–2607. Both 19 and 32 bits
// of precision use fixed-width coordinates and a one-byte precision value.
// These are examples. GNSS availability, values and settings change sizes.
export function positionFrame(profile = 'compact') {
  // Position flags off as in the public guide, with time, source and precision.
  if (profile === 'flagsOff') return dataFrame(5 + 5 + 5 + 2 + 3);
  if (profile !== 'compact' && profile !== 'full') throw new RangeError('Unknown position profile');
  // Two coordinates, altitude (220 m MSL), time, source, satellites, precision.
  const compact = 5 + 5 + 3 + 5 + 2 + 3 + 3;
  // PDOP 1.50, speed 4 km/h and track 90 degrees in firmware units.
  // gps/GPS.cpp lines 2516–2526 and 2561–2571.
  const extra = 1 + varintBytes(150) + 1 + varintBytes(4) + 2 + varintBytes(9000000);
  return dataFrame(compact + (profile === 'full' ? extra : 0));
}

// mesh/MeshModule.cpp lines 57–99 emits Routing.error_reason (including
// success) and a fixed32 request ID. With a known peer, mesh/AckProof.cpp
// lines 74–95 appends an eight-byte proof plus its field tag and length
// (mesh/generated/meshtastic/mesh.pb.h lines 1069, 2632–2636). A shared
// channel usually carries the ACK. See mesh/Router.cpp lines 1350–1392
// for the separate PKI fallback when no usable channel is shared.
export function ackFrame(proof = true, pkiFallback = false) {
  return dataFrame(2 + (proof ? 10 : 0), { requestId: true, pki: pkiFallback });
}
