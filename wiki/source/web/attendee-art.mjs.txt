// Original three-quarter map figures. The chest (0, 0) remains over the
// simulated point. The same costume is painted in six directions. Nothing
// here consumes simulation RNG, creates a person or alters the RF geometry.
import { roundedRect } from './canvas.mjs';

const ink = '#192334', sole = '#faf4d9';
const complexion = ['#ffcc9f', '#ad6342', '#f2a372', '#e5ab75', '#844939', '#ffd6b9', '#cd8357'];
const hair = ['#433046', '#251f32', '#ab4b35', '#6d4433', '#f6c65c', '#1c2738', '#503140', '#70cec2', '#f787a0'];
// Fabric, accent, shorts, bag. Keep the wardrobe distinct from the glowing
// green, red and blue radio indicators.
const outfits = [
  ['#f68650', '#ffc84e', '#405573', '#254458'],
  ['#58c5c8', '#ffca4c', '#3f365a', '#9e4661'],
  ['#936acc', '#f3b0d2', '#373858', '#303452'],
  ['#f9d053', '#fff8d6', '#445e79', '#974031'],
  ['#f4789e', '#ffd873', '#404259', '#195d66'],
  ['#537ed1', '#91ead1', '#29324a', '#97422b'],
  ['#f4ede1', '#e75e4f', '#387978', '#30446c'],
  ['#437272', '#e6de8a', '#2c4250', '#a25433'],
];
export const looks = 24;
// Standing, hands up, two stride contacts, two passing legs, bent knees.
export const portraitRows = 7 * 6;

// Identical outline, face and clothing proportions in each level. Small
// symbols keep the head and shoulders readable without subpixel details.
export function illustrate(ctx, look, direction, pose, detail) {
  const [cloth, trim, shorts, pack] = outfits[look % outfits.length];
  const skin = complexion[(look * 5 + 1) % complexion.length];
  const curls = hair[(look * 7 + 3) % hair.length];
  const cut = look % 7;
  const side = direction >> 1;
  const profile = side === 1, rear = side === 2;
  const turn = profile ? 0.84 : 1;
  const bag = look % 4 !== 1;
  const cap = cut === 2 || cut === 6;
  const cx = profile ? 5 : 1.4;
  const cy = -27;
  const dancing = pose === 1 || pose === 6, dip = pose === 6;
  const walking = pose >= 2 && pose <= 5;
  const passing = pose === 4 || pose === 5;
  const step = walking && !passing ? (pose === 2 ? -1 : 1) : 0;
  const raised = dancing && look % 3 !== 0;
  const sign = direction & 1 ? -1 : 1;
  ctx.lineJoin = ctx.lineCap = 'round';
  const fill = (color, edge) => {
    ctx.fillStyle = color;
    ctx.fill();
    if (edge) {
      ctx.strokeStyle = ink;
      ctx.lineWidth = edge;
      ctx.stroke();
    }
  };
  const oval = (color, x, y, rx, ry, edge) => {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    fill(color, edge);
  };
  const box = (color, x, y, w, h, r, edge) => {
    ctx.beginPath();
    roundedRect(ctx, x, y, w, h, r);
    fill(color, edge);
  };
  const line = (color, width, ...xy) => {
    ctx.beginPath();
    ctx.moveTo(xy[0], xy[1]);
    for (let i = 2; i < xy.length; i += 2) ctx.lineTo(xy[i], xy[i + 1]);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  };
  oval('#19192f58', 4, 39, 23, 8);
  ctx.scale(sign, 1);
  if (!detail) {
    oval(ink, 0, 15, 18, 27);
    oval(cloth, 0, 0, 25, 24, 5);
    if (rear && bag) oval(pack, 0, 5, 15, 16);
    oval(skin, cx, -21, 16, 17, 4);
    oval(cap ? trim : curls, cx - (profile ? 3 : 0), rear ? -21 : -29, 16, rear ? 18 : 11);
    return;
  }
  // Legs, low-cut trainers and shoe soles. Alternate the step on the
  // interpolated walk, never on an independent wall clock.
  for (const i of [-1, 1]) {
    const x = i * (profile ? 5 : 9);
    const swing = passing && (pose === 4 ? i > 0 : i < 0);
    const spread = i * step * 14;
    const ankle = profile && walking ? spread + i * 2 - (swing ? 7 : 0) :
      x + i * 2 + (dancing ? dip ? -3 : 3 : 0);
    const y = 35 + (profile ? i * 2 : spread * 0.42) - (swing ? 7 : dip ? 2 : 0);
    const knee = (ankle + x) / 2 + (swing ? 8 : dip ? i * 5 : 0);
    const bend = swing ? 19 : 23;
    line(ink, 12, x, 14, knee, bend, ankle, y);
    line(skin, 8, x, 14, knee, bend, ankle, y);
    line(shorts, 12, x, 12, knee, bend);
    box(sole, ankle - 6, y - 2, 14, 9, 4.3, 2.4);
    box(look % 3 ? trim : shorts, ankle - 5, y - 2, 10, 5, 2.5);
  }
  // Short sleeves, wrist bands and open hands. The silhouette varies by
  // performer-facing pose while standing viewers keep a relaxed stance.
  function arm(i) {
    const up = raised && (i === 1 || look % 5 === 0);
    const x = 16 * i * turn;
    const elbow = (24 + (up ? 5 : 0)) * i * turn - step * i * 6;
    const hand = (up ? dip ? 41 : 31 : 23) * i * turn - step * i * 14;
    const mid = up ? dip ? -11 : -21 : 4;
    const end = up ? dip ? -23 : -41 : walking ? 11 - step * i * 6 : dancing && dip ? 7 : 17;
    line(ink, 12, x, -9, elbow, mid, hand, end);
    line(skin, 8, x, -9, elbow, mid, hand, end);
    line(ink, 15, x, -9, (x + elbow) / 2, (mid - 9) / 2);
    line(cloth, 11, x, -9, (x + elbow) / 2, (mid - 9) / 2);
    oval(skin, hand, end, 4.7, 5, 1.7);
    line(trim, 3.4, hand - 4, end + (up ? 6 : -6), hand + 4, end + (up ? 5 : -5));
  }
  if (profile) arm(1);
  if (bag && !rear) box(pack, -22, -15, profile ? 17 : 38, 32, 8, 2.7);
  const w = 35 * turn;
  box(shorts, -w / 2, 1, w, 19, 7, 2.8);
  box(cloth, -w / 2, -18, w, 35, 8, 3);
  box('#25264047', -w / 2 + 0.8, 8, w - 1.6, 7, 3);
  if (!rear) {
    if (look % 3 === 0) {
      for (const y of [-3, 3, 9]) line(trim, 3, -w / 2 + 2, y, w / 2 - 2, y);
    } else {
      oval(trim, cx, 1, 6, 6);
      line(cloth, 2, cx - 2, 3, cx + 2, -2);
    }
    if (bag) for (const i of [-1, 1]) line(pack, 4, i * (w / 2 - 5), -12, i * (w / 2 - 4), 5);
    if (look % 2) line(ink, 2, -10, -9, 11, 9);
  }
  if (!profile) arm(1);
  arm(-1);
  if (rear && bag) {
    box(pack, -14, -12, 28, 31, 8, 2.8);
    box('#ffffff30', -10, -6, 20, 9, 3);
    box('#1828397a', -11, 5, 22, 10, 4);
    line(trim, 2, -8, 8, 8, 8);
    box(trim, 3, -4, 5, 4, 1);
  }
  // Hairline, ears, head and accessories.
  ctx.translate(cx, cy);
  if (cut === 4 || cut === 5) box(curls, -16, -9, 30, 34, 10, 2.6);
  oval('#16213947', -1, 11, 16, 7);
  oval(skin, 0, 0, 14.6, 16, 2.8);
  oval(skin, -14, 3, 3.2, 4, 1.6);
  if (!profile) oval(skin, 14, 3, 3.2, 4, 1.6);
  if (!rear) {
    if (profile) oval(skin, 14, 5, 3, 3, 1.4);
    const shades = look % 3 !== 1;
    const left = profile ? 6 : -4;
    if (shades) line(ink, 2.3, -11, 1, 13, 3);
    for (const eye of profile ? [left] : [left, left + 11]) {
      if (shades) {
        box(ink, eye - 5, -0.2, 10, 7, 2.6);
        line('#9cdded', 1.3, eye - 2, 3, eye, 1.4);
      } else oval(ink, eye, 3, 1.55, 2.2);
    }
    const lip = profile ? 9 : 2;
    line('#713c3b', 1.5, lip - 3, 9, lip, 10, lip + 2, 9);
  }
  const hairX = profile ? -4 : 0;
  oval(curls, hairX, rear ? -1 : -8, 16, rear ? 17 : 10, 2);
  if (profile && !cap) oval(curls, -12, -4, 6, 10);
  if (cut === 0) {
    for (const i of [-1, 1]) oval(curls, i * 12 + hairX, -15, 7.5, 8, 2);
  } else if (cut === 1) {
    for (let n = 0; n < 6; n++) oval(curls, hairX + n * 5 - 12, -10 - (n % 3) * 3, 6, 6);
    line(trim, 3.5, -15, -6, 0, -9, 13, -6);
  } else if (cap) {
    box(cloth, -15, -20, 30, 15, 7, 2.3);
    oval(trim, profile ? 4 : 0, -6, cut === 2 ? 21 : 17, 4.5, 2);
    if (!rear) box(sole, 0, -15, 6, 4, 1);
  } else if (cut === 3) {
    for (const i of [-1, 1]) {
      box(ink, i * 15 - 4, -4, 8, 12, 4);
      oval(trim, i * 15, 2, 2.6, 4);
    }
  } else if (cut === 4) {
    oval(curls, -7, -17, 9, 8, 2);
    line(trim, 2.5, -12, -12, -3, -14);
  } else {
    for (let i = -2; i <= 2; i++) oval(i % 2 ? trim : sole, hairX + i * 5, -10 - Math.abs(i), 2.8, 3);
  }
}
