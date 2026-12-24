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

// PositionModule.cpp L774–820 and gps/GeoCoord.cpp L440–475. Use the
// configured channel precision as a proxy for the last active precision.
// A squad's primary channel is assumed to be set to all 32 bits.
export function smartDistance(a, b, squad) {
  const p = coordinates(a),
    q = coordinates(b);
  const rad = Math.PI / 180e7;
  const lat1 = squad ? p.lat : center(p.lat),
    lat2 = squad ? q.lat : center(q.lat);
  const lon1 = squad ? p.lon : center(p.lon),
    lon2 = squad ? q.lon : center(q.lon);
  const z = (((lat1 + lat2) * rad) / 2) ** 2;
  const cos = 0.9999932946 + z * (-0.4999124376 + z * (0.0414877472 - z * 0.0012712095));
  return Math.fround(6366000 * rad * Math.hypot((lon2 - lon1) * cos, lat2 - lat1));
}
