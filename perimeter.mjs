// Estimated public boundary, registered to the same vendor backs, trail
// bends and entry points as the visitor model. All points are in map units.
// A run ends where the next starts, except across the four open entrances.
import { M } from './map-scale.mjs';
import { gateWings, gatePosition, ga } from './entrance.mjs';
import { goodLifeApproaches } from './footways.mjs';
import { mazePanels } from './maze.mjs';

function tip(wing) {
  const { x, y } = gatePosition(0, wing.side * (ga.bays * ga.bay / 2 + wing.width));
  return [x, y];
}

// Offset both sides of each camp approach, including its bends. End the
// fences before the first public crossing on the Good Life side. Keep
// space for the rounded trail edges and the displaced queue positions.
function flank(line, end, side) {
  const pts = [];
  let prev;
  for (let i = 0; i < end; i += 2) {
    const x = line[i], y = line[i + 1];
    const a = Math.atan2(line[i + 3] - y, line[i + 2] - x);
    const half = (a - (prev ?? a)) / 2;
    const d = side * 4.4 / Math.cos(half);
    pts.push([x - d * Math.sin(a - half), y + d * Math.cos(a - half)]);
    prev = a;
  }
  return pts;
}
const [court, forest, ranch] = goodLifeApproaches.map((line, i) => {
  const end = [6, 4, 6][i];
  return [flank(line, end, -1).flat(), flank(line, end, 1).reverse().flat()];
});
// The Court trail approaches at an angle. Set back the southern return
// to keep the entire two-way walking corridor clear through the bend.
court[1][court[1].length - 2] += 3;

export const fenceRuns = [];
function edge(start) {
  let point = start;
  return (name, ...coordinates) => {
    fenceRuns.push([name, ...point, ...coordinates]);
    point = coordinates.slice(-2);
  };
}

// The paths run inside the stalls. Behind the stalls include the kitchens,
// production aprons and trailers, with tighter returns at the treeline.
const west = edge(tip(gateWings[0]));
west('Tripolee north', 916,945, 924,936, 945,927, 963,917, 983,902, 1004,887);
west('Market walk', 1021,871, 1040,850, 1068,826, 1065,800, 1088,788);
west('Ranch west approach', 1098,757, 1106,729, 1105,701);
west('West forest walk', 1108,660, 1119,634, 1114,603, 1118,574, 1121,540,
  1118,504, 1112,470, 1102,462, 1104,406, 1110,390);
west('Wander Whirled outside', 1094,384, 1086,355, 1088,324, 1108,300, 1131,294, 1152,289);
west('Sherwood Court north', 1199,286, 1244,286, 1273,298, 1288,318, 1302,348,
  1321,370, 1320,384, ...court[0]);

const east = edge(court[1].slice(0, 2));
east('Sherwood Court east', ...court[1].slice(2), 1318,401, 1316,417, 1310,447,
  1285,462, 1256,454, 1242,450, 1233,461, 1228,483);
east('Court to Honeycomb', 1229,509, 1243,521, 1274,524, 1305,526,
  1326,542, 1334,573, 1335,606, 1332,630, 1330,649, ...forest[0]);

const gl = edge(forest[1].slice(0, 2));
gl('Good Life forest walk', ...forest[1].slice(2), 1336,676, 1336,697,
  1325,707, ...ranch[0]);

const south = edge(ranch[1].slice(0, 2));
south('Good Life Ranch walk', ...ranch[1].slice(2), 1314,720, 1291,711, 1275,712, 1262,722);
south('Ranch backstage', 1268,743, 1276,758, 1275,790, 1258,804, 1212,806, 1198,817);
south('Ranch south market', 1192,844, 1160,846, 1128,848, 1100,855, 1077,876);
south('Ranch to Tripolee walk', 1050,901, 1031,923, 1045,949);
south('Tripolee · Water Road', 1056,979, 1073,1013, 1068,1038, 1024,1041, 966,1041);
south('Tripolee to security', 940,1040, 923,1030, 906,1025, 904,1000, ...tip(gateWings[1]));

// Close the openings only for this point-in-polygon test. It keeps
// wandering visitors on the public side of the forest and off service
// roads. The walking and radio models leave the gate mouths open.
const outline = fenceRuns.flatMap(([, ...points]) => points);
export function insideVenue(x, y) {
  let inside = false;
  for (let i = 0, j = outline.length - 2; i < outline.length; j = i, i += 2) {
    const ax = outline[j], ay = outline[j+1], bx = outline[i], by = outline[i+1];
    if ((ay > y) !== (by > y) && x < ax + (y - ay) * (bx - ax) / (by - ay)) inside = !inside;
  }
  return inside;
}

export const fencePanels = fenceRuns.flatMap(([name, ...xy]) => {
  const panels = [];
  for (let i = 2; i < xy.length; i += 2) {
    const x = xy[i - 2], y = xy[i - 1], dx = xy[i] - x, dy = xy[i + 1] - y;
    panels.push({
      name: 'Fence · ' + name, kind: 'fence', rfClass: 'fence', cover: 'fabric',
      x: x + dx / 2, y: y + dy / 2,
      width: M * Math.hypot(dx, dy), depth: 0.06, height: 2,
      angle: Math.atan2(dy, dx) * 180 / Math.PI,
    });
  }
  return panels;
});
export const venueBarriers = [...fencePanels, ...mazePanels];

// A dark privacy screen, top seam and individual posts. Use one cached
// path per detail level, with a minimum width for the overview.
let wire, posts, wings;
export function drawPerimeter(g, z, gateDrawn = false) {
  if (!wire) {
    wire = new Path2D();
    posts = new Path2D();
    // Continue to the edges of the open checkpoint even when the
    // detailed security tents and their banners aren't drawn.
    wings = new Path2D();
    for (const wing of gateWings) {
      const { x, y } = gatePosition(0, wing.side * ga.bays * ga.bay / 2);
      wings.moveTo(x, y);
      wings.lineTo(...tip(wing));
    }
    for (const [, x, y, ...xy] of fenceRuns) {
      wire.moveTo(x, y);
      for (let i = 0; i < xy.length; i += 2) wire.lineTo(xy[i], xy[i + 1]);
    }
    for (const panel of fencePanels) {
      const a = panel.angle * Math.PI / 180;
      const count = Math.ceil(panel.width / 3.05);
      for (let j = 0; j <= count; j++) {
        const d = panel.width * (j / count - 0.5) / M;
        posts.rect(panel.x + d * Math.cos(a) - 0.075, panel.y + d * Math.sin(a) - 0.075, 0.15, 0.15);
      }
    }
  }
  g.save();
  g.lineJoin = g.lineCap = 'round';
  g.strokeStyle = '#eedaa581';
  g.lineWidth = Math.max(Math.min(2.7, 4.5 * z) / z, 0.22);
  g.stroke(wire);
  g.strokeStyle = '#1b2223';
  g.lineWidth = Math.max(Math.min(2, 3.2 * z) / z, 0.16);
  g.stroke(wire);
  if (!gateDrawn) g.stroke(wings);
  if (z >= 1.3) {
    g.strokeStyle = '#b5bfb5';
    g.lineWidth = Math.max(0.65 / z, 0.035);
    g.setLineDash([0.28, 1.72]);
    g.stroke(wire);
    if (z >= 7) {
      g.fillStyle = '#a1a79c';
      g.fill(posts);
    }
  }
  g.restore();
}
