import { buildOf } from './firmware.mjs';

// This projection is local to the 1,800 × 1,800 festival map. Fit a cubic to
// PROJ EPSG:26916 → EPSG:4326 at x,y = 0,100,...,1800 using the scene origin
// (549500 + 1.5*x, 4820200 - 1.5*y). Validation on a 5-unit grid gave a max
// error below 0.00001 E7 units before rounding. This says nothing about the
// survey accuracy of a stage location or a particular GPS fix.
export function coordinates({ x, y }) {
  const u = (x - 900) / 900,
    v = (y - 900) / 900;
  const lat =
    435208570.4443239 -
    919.22129097 * u -
    121550.26929542 * v +
    u * u * (-12.20007173 + 0.00005245 * u + 0.00514776 * v) +
    0.38792164 * u * v +
    v * v * (-0.13117581 - 0.00007734 * u + 0.00000111 * v);
  const lon =
    -863707974.3173045 +
    167035.01788657 * u -
    1263.19872166 * v +
    u * u * (-0.39468579 - 0.00349158 * u + 0.00029384 * v) -
    33.52886698 * u * v +
    v * v * (0.39468582 + 0.01047434 * u - 0.00009807 * v);
  return { lat: Math.round(lat), lon: Math.round(lon) };
}

// PositionPrecision.cpp (EF27 5741a58 L70–82, stock 24904d0 L46–59).
// The modeled coarse channels retain either 19 or 15 high bits. Signed
// shifts round negative longitudes down before adding half a cell.
const center = (e7, bits) => (e7 & (-1 << (32 - bits))) + (1 << (31 - bits));
export function cell(point, bits = 19) {
  const { lat, lon } = coordinates(point);
  const shift = 32 - bits;
  return (lat >> shift) * 2 ** bits + (lon >> shift);
}

// PositionModule.cpp L774–820 and gps/GeoCoord.cpp L440–475.
export function smartDistance(a, b, fullPrecision, coarseBits = 19) {
  const p = coordinates(a),
    q = coordinates(b);
  const rad = Math.PI / 180e7;
  const lat1 = fullPrecision ? p.lat : center(p.lat, coarseBits),
    lat2 = fullPrecision ? q.lat : center(q.lat, coarseBits);
  const lon1 = fullPrecision ? p.lon : center(p.lon, coarseBits),
    lon2 = fullPrecision ? q.lon : center(q.lon, coarseBits);
  const z = (((lat1 + lat2) * rad) / 2) ** 2;
  const cos = 0.9999932946 + z * (-0.4999124376 + z * (0.0414877472 - z * 0.0012712095));
  return Math.fround(6366000 * rad * Math.hypot((lon2 - lon1) * cos, lat2 - lat1));
}

// Start at t=-60 with a valid fix and independent phases in an already
// running festival. Here squad means that 32-bit sharing is enabled on a
// real private key. Ordinary CLIENT, no GPS jitter.
export function positionClock(c, { squad, scale, initial, primaryPhase, copyPhase, send, gate }) {
  const stock = c.firmware === 'stock';
  const { defaults } = buildOf(c);
  // Stock 24904d0 starts with position sharing off (Channels.cpp:178–180).
  // If enabled, its default public primary uses the 15-bit public key cap
  // (PositionPrecision.h:11). EF27 uses 19 bits on forest-chat.
  const coarse = c.forestPositions ?? defaults.forestPositions;
  const coarseBits = stock ? 15 : 19;
  // PositionModule.cpp:823–852. With no enabled channel a fresh fix
  // cannot trigger a mesh update or an entry in the utilization gate.
  if (!squad && !coarse) return null;
  // EF27 5741a58 uses the highest precision for the primary transmission
  // (PositionModule.cpp:377–428) but the first enabled channel to check
  // stationarity (L575–615, PositionPrecision.cpp:59–68). A squad added
  // after forest-chat can therefore inherit the coarse stationary floor.
  // Stock PositionModule.cpp:363–378 sends only on the first enabled
  // channel. An opted-in public primary precedes a private squad.
  const coarseFirst = !squad || (coarse && (stock || c.forestFirst === true));
  const privatePrimary = squad && !(stock && coarse);
  const secondaryEnabled = !stock && squad && coarse;
  const position = c.positionSeconds ?? defaults.positionSeconds;
  const interval = (stock && coarse ? Math.max(3600, position) : position) * scale;
  const stationary = Math.max(21960, interval); // Default.h:22–26,46
  // NodeDB.cpp:741–757 applies the stock minimum on the selected default
  // channel only. EF27's event build applies it to every selected channel.
  const smartTime = c.smartTime ?? defaults.smartTime;
  const enforceMinimum = stock ? coarse : (c.eventMode ?? defaults.eventMode);
  const minimum = enforceMinimum ? Math.max(300, smartTime) : smartTime;
  const distance = c.smartDistance ?? defaults.smartDistance;
  const keepalive = c.keepalive ?? defaults.keepalive;
  let lastPrimary = -60 - primaryPhase * (coarseFirst ? stationary : interval);
  let lastCopy = secondaryEnabled ? -60 - copyPhase * keepalive : -Infinity;
  let last = initial,
    copy = initial,
    current = initial;
  // The member precision is set at packet allocation (PositionModule.cpp
  // L502–503). Secondary sends restore the primary ID, not its precision.
  let precise = privatePrimary && lastPrimary >= lastCopy;
  let heldPrimary = false,
    heldCopy = false;
  function held(t, primary, secondary) {
    if (t < 0) return;
    if (primary !== heldPrimary) gate(primary ? 1 : -1);
    if (secondary !== heldCopy) gate(secondary ? 1 : -1);
    heldPrimary = primary;
    heldCopy = secondary;
  }
  const smart = (t) => t - lastPrimary >= minimum && smartDistance(current, last, precise, coarseBits) >= distance;
  const copyDue = (t) =>
    secondaryEnabled && t - lastCopy >= 900 && (t - lastCopy >= keepalive || cell(current) !== cell(copy));
  function secondary(t) {
    precise = false;
    if (send(t, 'position')) {
      copy = current;
      lastCopy = t;
    }
  }
  function primary(t) {
    precise = privatePrimary;
    if (!send(t, privatePrimary ? 'privateFix' : 'position')) return false;
    last = current;
    lastPrimary = t;
    // A successful primary also checks secondary channels (L392–397).
    if (copyDue(t)) secondary(t);
    return true;
  }
  return {
    // Snapshot the held fix at packet allocation. Relays carry that same
    // position even if a later GPS sample arrives before transmission.
    get point() {
      return current;
    },
    // A readable update changes the precision used for smart distance
    // (PositionModule.cpp EF27:131–132, stock:117–118). A local channel
    // precision of 0 or 32 leaves that calculation untruncated. This never
    // changes which channel we send on or when we last sent.
    receive(kind) {
      precise = kind === 'privateFix' || !coarse;
    },
    // GPS.cpp:1717–1731 and PositionModule.cpp:837–876. Publication of a
    // new fix invokes trySmartBroadcast outside runOnce's utilization gate.
    fix(t, point, defer = false) {
      current = point;
      if (!defer && smart(t) && primary(t)) held(t, false, heldCopy && copyDue(t));
    },
    // L678–745: poll every 5 s, checking secondary channels first. A busy
    // period postpones evaluation. Recheck the latest sample instead of
    // forcing a stale send if the wearer has since returned to their cell.
    tick(t, busySeconds) {
      // A bypass is an explicit simulator stress test, not an EF27 setting.
      const blocked = c.positionGate !== false && busySeconds >= 15;
      const secondaryDue = copyDue(t);
      if (secondaryDue && !blocked) secondary(t);
      const due = coarseFirst && cell(current, coarseBits) === cell(last, coarseBits) ? stationary : interval;
      // The firmware checks position_broadcast_smart_enabled only in
      // runOnce(). The fresh-fix callback above bypasses that check.
      const primaryDue = t - lastPrimary >= due || (c.smartEnabled !== false && smart(t));
      held(t, blocked && primaryDue, blocked && secondaryDue);
      if (primaryDue && !blocked) primary(t);
    },
  };
}
