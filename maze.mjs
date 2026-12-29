import { M } from './map-scale.mjs';

// The green walls are tall fences faced with artificial grass. The
// 2026 illustration gives the orientation, not the exact maze plan.
export const maze = {
  x: 1119, y: 341, angle: -30,
  thickness: 0.12 / M, // panel with facing, in map units
  height: 2.44, // estimated 8 ft
  walls: [
    // Western garden steps around the tree line. Leave the south end
    // and the centre open to the path leading from Sherwood Forest.
    [-31,24, -36,24, -36,18, -31,18, -31,8, -26,8, -26,-4,
      -21,-4, -21,-14, -15,-14, -15,-24, -8,-24, -8,-31, 5,-31, 5,-25],
    [-28,24, -16,24, -16,17, -8,17],
    [-31,14, -22,14, -22,7, -16,7, -16,-1, -9,-1, -9,-12, 0,-12, 0,-19, 6,-19],
    [-26,1, -22,1],
    [-15,-14, -15,-8],
    [-9,-12, -9,-19, -3,-19, -3,-25],
    [-16,7, -10,7],
    // Northern loop beside the stage. Keep a broad audience clearing
    // in front, and two entrances to the east, beside the services.
    [31,-29, 38,-29, 38,-9, 33,-9, 33,5, 27,5, 27,12, 19,12, 19,19, 10,19],
    [38,-19, 32,-19, 32,-13, 25,-13, 25,-6, 20,-6, 20,0],
    [27,5, 16,5, 16,11, 11,11],
    [33,-3, 28,-3],
  ],
};

// Generate the same rotated rectangles as the other pedestrian barriers.
// Touching runs overlap at the corners to avoid diagonal pinch points.
const a = maze.angle * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
export const mazePanels = [];
for (const line of maze.walls) {
  for (let i = 2; i < line.length; i += 2) {
    const x = line[i], y = line[i + 1];
    const u = (x + line[i - 2]) / 2, v = (y + line[i - 1]) / 2;
    const length = Math.hypot(x - line[i - 2], y - line[i - 1]);
    mazePanels.push({
      kind: 'fence', name: 'Wander Whirled · turf fence',
      rfClass: 'fence', cover: 'turf', height: maze.height,
      x: maze.x + u * c - v * s, y: maze.y + u * s + v * c,
      angle: maze.angle + (x === line[i - 2] ? 90 : 0),
      width: (length + maze.thickness) * M, depth: maze.thickness * M,
    });
  }
}
