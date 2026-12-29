// Optional RF sensitivity test. The photographs and guides locate the
// entrances but do not survey the barrier. Leave all paths and gates open.
// These lines follow the forest edge, never individual paths or trees.
import { M } from './map-scale.mjs';

export const fenceRuns = [
  ['Court north', 1318,331, 1322,354, 1322,378, 1319,385, 1308,387],
  ['Court to forest', 1308,399, 1321,401, 1323,430, 1326,453, 1333,479,
    1335,536, 1339,590, 1341,634, 1343,647],
  ['Forest to Ranch', 1343,663, 1337,686, 1335,700, 1326,711],
  ['Ranch return', 1326,726, 1322,746],
  ['West woods', 1099,455, 1102,478, 1095,525, 1091,562, 1099,606, 1089,663, 1083,704],
];

export const fencePanels = fenceRuns.flatMap(([name, ...xy]) => {
  const panels = [];
  for (let i = 2; i < xy.length; i += 2) {
    const x = xy[i - 2], y = xy[i - 1], dx = xy[i] - x, dy = xy[i + 1] - y;
    panels.push({
      name: 'Estimated fence · ' + name, rfClass: 'fence', scrim: true,
      x: x + dx / 2, y: y + dy / 2,
      width: M * Math.hypot(dx, dy), depth: 0.06, height: 2,
      angle: Math.atan2(dy, dx) * 180 / Math.PI,
    });
  }
  return panels;
});

// The broken line distinguishes the test layout from mapped paths. The
// width is exaggerated for legibility. Its radio footprint stays 6 cm.
let outline;
export function drawPerimeter(g, z) {
  if (!outline) {
    outline = new Path2D();
    for (const [, x, y, ...xy] of fenceRuns) {
      outline.moveTo(x, y);
      for (let i = 0; i < xy.length; i += 2) outline.lineTo(xy[i], xy[i + 1]);
    }
  }
  g.save();
  g.lineJoin = 'round';
  g.lineWidth = Math.max(2.6 / z, 0.06 / M);
  g.strokeStyle = '#171c25';
  g.stroke(outline);
  g.lineWidth *= 0.44;
  g.strokeStyle = '#ffdaa1';
  g.setLineDash([5 / z, 5 / z]);
  g.stroke(outline);
  g.restore();
}
