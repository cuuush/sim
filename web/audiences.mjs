// Audience ellipses (centre, radii, local angle), plus approximate stage fronts.
export const stages = [
  { name: 'Ranch Arena', x: 1194, y: 786, rx: 54, ry: 39, angle: -0.12, front: [1248, 776] },
  { name: 'Sherwood Court', x: 1199, y: 394, rx: 52, ry: 80, angle: 0.34, front: [1240, 318] },
  { name: 'Tripolee', x: 983, y: 985, rx: 69, ry: 46, angle: -0.3, front: [1042, 1015] },
  { name: 'Carousel Club', x: 1123, y: 350, rx: 24, ry: 34, angle: 0, front: [1123, 314] },
  { name: 'The Observatory', x: 1250, y: 572, rx: 24, ry: 21, angle: 0, front: [1253, 549] },
  { name: 'Honeycomb', x: 1297, y: 618, rx: 18, ry: 21, angle: 0, front: [1304, 597] },
  { name: 'Grand Artique', x: 1173, y: 586, rx: 21, ry: 18, angle: 0, front: [1170, 565] },
];

// Largest remainders preserve the exact population, even in small groups.
function divide(total, weights) {
  const sum = weights.reduce((a, b) => a + b, 0);
  const raw = weights.map((w) => (w * total) / sum),
    counts = raw.map(Math.floor);
  const order = raw.map((x, i) => i).sort((a, b) => raw[b] - counts[b] - (raw[a] - counts[a]));
  for (let n = total - counts.reduce((a, b) => a + b, 0); n > 0; n--) counts[order.shift()]++;
  return counts;
}
export function distribution(c, radios = true) {
  const total = radios ? c.users : c.attendees;
  if (c.scene === 'solo' && radios) {
    const out = Array(9).fill(0);
    out[c.focus] = total - 1;
    out[7] = 1;
    return out;
  }
  const [stage, camp, walk] = divide(total, [c.stage, c.camp, 100 - c.stage - c.camp]);
  return [...divide(stage, c.split), camp, walk];
}

// The density and velocity formula uses an integer count in each 12 m
// square. At 5.4 people/m² the slow-down reaches 1 for any larger count.
export const maxCount = Math.ceil(144 * 5.4);
export const slowdown = Array.from({ length: maxCount + 1 }, (_, occupants) => {
  const rho = occupants / 144;
  return rho ? Math.exp(-1.913 * Math.max(0, 1 / rho - 1 / 5.4)) : 0;
});
