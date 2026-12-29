import { drawSherwoodLabels } from './sherwood-art.mjs';
import { structures } from './structures.mjs';
import { audienceTent, givingTree } from './entrance.mjs';
import { stages } from './audiences.mjs';
import { venueGates } from './footways.mjs';
import { serviceGate } from './perimeter.mjs';

// The guide is illustrated and non-uniformly scaled. All anchors use the
// same local coordinates as the crowd, paths and RF production buildings.
const roofs = structures.filter(s => s.kind === 'stage');
const roof = name => roofs.find(s => s.name === name);
const details = [
  ['Silent Disco · equipment', 'SILENT DISCO', 1.1],
  ['The Chapel', 'THE CHAPEL', 1.1],
  ['Uplift Lounge', 'UPLIFT LOUNGE', 2],
].map(([name, title, min]) => ({ ...structures.find(s => s.name === name), title, min }));
details.push({ ...audienceTent, title: 'THE BRAINERY', min: 1.45 });

// Bound the entire floor, the roof and a little of the approach. Padding
// includes the open controls, which differ on phones and wide screens.
const frames = {
  venue: [878, 255, 1405, 1070],
  ranch: [1092, 713, 1300, 856],
  // Include Wander Whirled’s western wall and Sherwood’s east entrance.
  sherwood: [1086, 272, 1314, 489],
  tripolee: [888, 895, 1094, 1062],
  givingtree: [1012, 876, 1060, 919],
  forest: [1073, 483, 1390, 728],
  mainstreet: [675, 966, 870, 1039],
  entrance: [841, 936, 937, 1013],
  goodlife: [1312, 630, 1396, 743],
  effortless: [756, 929, 808, 963],
};
export function venueCamera(place, w, h, { left, right = 0, top, bottom }) {
  const [x1, y1, x2, y2] = frames[place];
  // Allow space for a two-line Sherwood Court title below the radio key.
  if (place === 'venue' && w <= 760 && h >= 510) top += 12;
  // On shorter phones the eastern entrance sits beside the zoom buttons.
  if (place === 'sherwood' && w <= 760 && (h + top - bottom) / 2 < 326) right = Math.max(right, 44);
  const zoom = Math.min(Math.max(85, w - left - right - 26) / (x2 - x1),
    Math.max(80, h - top - bottom) / (y2 - y1));
  return {
    zoom, cx: (x1 + x2) / 2 - (left - right) / (2 * zoom),
    cy: (y1 + y2) / 2 + (bottom - top) / (2 * zoom),
  };
}


// Label position preferences, in screened compass directions. Point away
// from the rail, including at zoom levels where roofs replace guide art.
const directions = {
  e: [1, 0], ne: [1, -1], n: [0, -1], nw: [-1, -1],
  w: [-1, 0], sw: [-1, 1], s: [0, 1], se: [1, 1],
};
const preferences = [
  ['e', 'se', 's', 'n', 'ne', 'nw', 'sw'], ['n', 'e', 'ne', 'nw', 'se', 'w'],
  ['s', 'e', 'se', 'sw', 'ne'], ['n', 'w', 'nw'], ['n', 'ne', 'e', 'nw'],
  ['se', 'e', 'ne', 's', 'w', 'sw'], ['w', 'nw', 'n'], ['e', 'ne', 'n'],
];
const names = ['RANCH ARENA', 'SHERWOOD COURT', 'TRIPOLEE', 'CENTER STAGE',
  'THE OBSERVATORY', 'HONEYCOMB', 'GRAND ARTIQUE', 'GOOD LIFE STAGE'];
const positions = [roof('Ranch Arena'), roof('Sherwood Court'), roof('Tripolee'),
  roof('Center Stage · Wander Whirled'), roof('The Observatory'), roof('Honeycomb'),
  roof('Grand Artique Trading Post'), roof('Good Life Stage')];
const mint = '#a3f5d9', parchment = '#fff1b8';

export function drawGuide(g, { sx, sy, z, w, h, mobile, festival, showStructures, showTrees, edition,
  context, selected, live, preview }) {
  const willow = z >= 1.05 && z < 24 && festival && edition && context && showTrees &&
    sx(givingTree.x) > 0 && sx(givingTree.x) < w && sy(givingTree.y) > 0 && sy(givingTree.y) < h;
  if (z >= 11 && !willow) return;
  const occupied = [];
  const visible = (x, y, m) => x >= m && x <= w - m && y >= m && y <= h - m;
  const free = (x, y, a, b) => x - a > 2 && x + a < w - 2 && y - b > 2 && y + b < h - 2 &&
    occupied.every(p => Math.abs(p.x - x) > p.a + a + 3 || Math.abs(p.y - y) > p.b + b + 3);
  const reserve = (x, y, a, b) => occupied.push({ x, y, a, b });
  if (selected) reserve(...selected, 16, 16);
  reserve(w - 25, 0, 28, mobile ? 333 : 365);
  if (mobile) {
    // The legend is wider than the result chip below it. Keep the
    // northeast corner free for Sherwood Court on narrow phones.
    reserve(0, 0, Math.min(w * 0.72, 240), preview ? 82 : 61);
    if (preview) reserve(0, 0, 178, 127);
  }
  g.save();
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = g.lineCap = 'round';

  function text(title, x, y, size, color, options, dx, dy = dx, major = false) {
    const lines = title.split('\n');
    g.font = major ? 'bold ' + size + 'px Georgia, "Times New Roman", serif' : '800 ' + size + 'px Manrope, sans-serif';
    const a = Math.max(...lines.map(line => g.measureText(line).width)) / 2 + 2;
    const b = size * lines.length / 2 + 1;
    const tryPlace = (side, gap) => {
      const [u, v] = directions[side];
      const target = x + u * (a + dx + gap);
      const Y = Math.round(y + v * (b + dy + gap));
      // A title above or below a stage can slide along its edge, keeping
      // the venue name clear of the zoom buttons and its own illustration.
      const inset = Y - b < (mobile ? 336 : 368) ? 60 : 5;
      const left = mobile && preview && Y - b < 131 ? 183 : 5;
      const X = Math.round(u ? target : Math.max(a + left, Math.min(w - a - inset, target)));
      if (Math.abs(target - X) > a + 3 || !free(X, Y, a, b)) return false;
      reserve(X, Y, a, b);
      g.strokeStyle = '#102620';
      g.lineWidth = Math.min(5.4, size * 0.35);
      g.fillStyle = color;
      for (const [j, line] of lines.entries()) {
        const t = Y + (j - (lines.length - 1) / 2) * size;
        g.strokeText(line, X, t);
        g.fillText(line, X, t);
      }
      return true;
    };
    for (const side of options) if (tryPlace(side, 0)) return;
    // The selected-radio halo can extend beyond a nearby roof at fit zoom.
    if (major) for (const side of options) if (tryPlace(side, 8)) return;
  }

  if (willow) text('GIVING TREE', sx(givingTree.x), sy(givingTree.y), Math.min(14, 9 + z),
    parchment, ['s', 'se', 'e', 'w'], 8 * z, 4 * z + 4);
  if (z >= 11) {
    g.restore();
    return;
  }
  const showGates = festival && context && edition && z >= 0.35;
  if (showGates && z < 5) {
    for (const [i, [x, y]] of venueGates.entries()) {
      if (visible(sx(x), sy(y), 4)) reserve(sx(x), sy(y), i ? 13 : 20, i ? 10 : 15);
    }
  }
  if (!live) {
    const anchors = [];
    for (let i = 0; i < positions.length; i++) {
      const main = i < 3;
      if (!main && z < (i === 7 ? 0.8 : 0.5)) continue;
      if (i === 7 && !edition) continue;
      const p = positions[i];
      const [x, y] = edition ? [sx(p.x), sy(p.y)] : [sx(stages[i].front[0]), sy(stages[i].front[1])];
      if (!visible(x, y, -4)) continue;
      const r = z < 1.6 ? (main ? 1 : 0.64) * (9 + 13 * z) : z * (main ? 14 : 7);
      reserve(x, y, r - 1, r - 1);
      anchors.push({ i, main, x, y, r });
    }
    for (const { i, main, x, y, r } of anchors) {
      const title = !edition && i === 3 ? 'CAROUSEL CLUB' : names[i];
      const size = Math.min(main ? 19 : 15, (main ? 11.2 : 8.2) + z * 4.9);
      const lines = (i === 7 || i === 4 || i === 6 || (i < 2 && (z < 1.9 || mobile))) ? title.replace(' ', '\n') : title;
      text(lines, x, y, size, mint, preferences[i], r + 4, r + 4, true);
    }
  }
  if (showGates) {
    for (const [i, [gx, gy]] of venueGates.entries()) {
      const x = sx(gx), y = sy(gy);
      if (!visible(x, y, 4)) continue;
      const title = i ? (z < 1 ? 'GL GATE' : 'GOOD LIFE\nENTRANCE') : 'VENUE\nENTRANCE';
      // The waiting lines extend east from the checks at walking scale.
      const sides = !i ? ['n', 'nw', 'sw'] : z >= 3.5 ? ['n', 's', 'nw', 'sw'] :
        ['e', 'ne', 'se', 's', 'n', 'nw', 'sw', 'w'];
      text(title, x, y, Math.min(13, 9 + z * 1.7), parchment, sides, i ? 18 : 25, i ? 15 : 20);
    }
  }
  if (edition && showStructures) {
    drawSherwoodLabels(g, { sx, sy, z, free, reserve });
  }
  if (festival && context && z >= 0.52) {
    if (edition && z >= 3 && visible(sx(serviceGate.x), sy(serviceGate.y), 0))
      text('SERVICE GATE · EST.', sx(serviceGate.x), sy(serviceGate.y), 10,
        parchment, ['s', 'n', 'e'], 0, 2 * z);
    if (z < 3.6) {
      // Off the main line through the trees, to keep the stage audiences clear.
      text('SHERWOOD\nFOREST', sx(1210), sy(647), Math.min(16, 10 + 3 * z),
        '#e2f2a6', ['s', 'w', 'n', 'e'], 0, 0, true);
    }
    // Follow the southwest edge of the garden through the same zoom
    // range as the other landmarks. Keep the audience and maze walls clear.
    if (edition && z >= 0.9 && visible(sx(1103), sy(382), 0))
      text('WANDER\nWHIRLED', sx(1103), sy(382), Math.min(15, 10 + z),
        mint, ['s', 'w', 'sw'], 6, 4, true);
    if (showStructures) {
      for (const p of details) {
        if (z < p.min || !visible(sx(p.x), sy(p.y), 4)) continue;
        text(p.title, sx(p.x), sy(p.y), Math.min(13, 9 + z), parchment, ['w', 'n', 's', 'e'], 6 * z, 4 * z);
      }
    }
  }
  g.restore();
}
