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

// EF27 5741a58, src/mesh/PositionPrecision.cpp L70–82. Keep 19 high bits
// of each signed coordinate. Negative longitudes also round down on a shift.
const center = (e7) => (e7 & ~8191) + 4096;
export function cell(point) {
  const { lat, lon } = coordinates(point);
  // A pair of signed 19-bit cell indices fits exactly in a JS number.
  return (lat >> 13) * 524288 + (lon >> 13);
}

// PositionModule.cpp L774–820 and gps/GeoCoord.cpp L440–475.
export function smartDistance(a, b, fullPrecision) {
  const p = coordinates(a),
    q = coordinates(b);
  const rad = Math.PI / 180e7;
  const lat1 = fullPrecision ? p.lat : center(p.lat),
    lat2 = fullPrecision ? q.lat : center(q.lat);
  const lon1 = fullPrecision ? p.lon : center(p.lon),
    lon2 = fullPrecision ? q.lon : center(q.lon);
  const z = (((lat1 + lat2) * rad) / 2) ** 2;
  const cos = 0.9999932946 + z * (-0.4999124376 + z * (0.0414877472 - z * 0.0012712095));
  return Math.fround(6366000 * rad * Math.hypot((lon2 - lon1) * cos, lat2 - lat1));
}

// Start at t=-60 with a valid fix and independent phases in an already
// running festival. Here squad means that 32-bit sharing is enabled on a
// real private key. Forest-chat uses 19 bits. Ordinary CLIENT, no GPS jitter.
export function positionClock(c, { squad, scale, initial, primaryPhase, copyPhase, send, gate }) {
  const forest = c.forestPositions !== false;
  // PositionModule.cpp:823–852. With no enabled channel a fresh fix
  // cannot trigger a mesh update or an entry in the utilization gate.
  if (!squad && !forest) return null;
  // EF27 5741a58 uses the highest precision for the primary transmission
  // (PositionModule.cpp:377–428) but the first enabled channel to check
  // stationarity (L575–615, PositionPrecision.cpp:59–68). A squad added
  // after forest-chat can therefore inherit the coarse stationary floor.
  const coarseFirst = !squad || (forest && c.forestFirst === true);
  const interval = 900 * scale;
  const stationary = Math.max(21960, interval); // Default.h:22–26,46
  const minimum = c.eventMode ? Math.max(300, c.smartTime) : c.smartTime;
  let lastPrimary = -60 - primaryPhase * (coarseFirst ? stationary : interval);
  let lastCopy = -60 - copyPhase * c.keepalive;
  let last = initial,
    copy = initial,
    current = initial;
  // The member precision is set at packet allocation (PositionModule.cpp
  // L502–503). Secondary sends restore the primary ID, not its precision.
  let precise = squad && (!forest || lastPrimary >= lastCopy);
  let heldPrimary = false,
    heldCopy = false;
  function held(t, primary, secondary) {
    if (t < 0) return;
    if (primary !== heldPrimary) gate(primary ? 1 : -1);
    if (secondary !== heldCopy) gate(secondary ? 1 : -1);
    heldPrimary = primary;
    heldCopy = secondary;
  }
  const smart = (t) => t - lastPrimary >= minimum && smartDistance(current, last, precise) >= c.smartDistance;
  const copyDue = (t) =>
    squad && forest && t - lastCopy >= 900 && (t - lastCopy >= c.keepalive || cell(current) !== cell(copy));
  function secondary(t) {
    precise = false;
    if (send(t, 'position')) {
      copy = current;
      lastCopy = t;
    }
  }
  function primary(t) {
    precise = squad;
    if (!send(t, squad ? 'privateFix' : 'position')) return false;
    last = current;
    lastPrimary = t;
    // A successful primary also checks secondary channels (L392–397).
    if (copyDue(t)) secondary(t);
    return true;
  }
  return {
    // GPS.cpp:1717–1731 and PositionModule.cpp:837–876. Publication of a
    // new fix invokes trySmartBroadcast outside runOnce's utilization gate.
    fix(t, point) {
      current = point;
      if (smart(t) && primary(t)) held(t, false, heldCopy && copyDue(t));
    },
    // L678–745: poll every 5 s, checking secondary channels first. A busy
    // period postpones evaluation. Recheck the latest sample instead of
    // forcing a stale send if the wearer has since returned to their cell.
    tick(t, busySeconds) {
      // A bypass is an explicit simulator stress test, not an EF27 setting.
      const blocked = c.positionGate !== false && busySeconds >= 15;
      const secondaryDue = copyDue(t);
      if (secondaryDue && !blocked) secondary(t);
      const due = coarseFirst && cell(current) === cell(last) ? stationary : interval;
      // The firmware checks position_broadcast_smart_enabled only in
      // runOnce(). The fresh-fix callback above bypasses that check.
      const primaryDue = t - lastPrimary >= due || (c.smartEnabled !== false && smart(t));
      held(t, blocked && primaryDue, blocked && secondaryDue);
      if (primaryDue && !blocked) primary(t);
    },
  };
}
