// The aerials show a ribbed barrel at Ranch, a white pyramid at Sherwood
// and a low ridged roof at Tripolee. Colours and console details are
// illustrative. Reuse the renderer's batched paths in metre coordinates.
export function paintMix(s, level, box, polygon, disc) {
  const { width: w, depth: d, profile } = s;
  const barrel = profile === 'barrel', peak = profile === 'peak';
  if (!level) return box(peak ? '#fffde9' : '#515b70', 0, 0, w, d);
  if (level === 1) {
    if (barrel) {
      const strips = ['#474255', '#71667a', '#9c909d', '#847987', '#706777', '#4f485b', '#3b3545'];
      strips.forEach((color, i) => box(color, w * i / 7, 0, w / 7 + 0.01, d));
      for (let i = 0; i <= 4; i++) box('#d7d3cb', 0, (d - 0.25) * i / 4, w, 0.25);
    } else {
      const ridge = peak ? w / 2 : 0.7;
      polygon('#fffde9', 0, 0, w, 0, w - ridge, d / 2, ridge, d / 2);
      polygon('#b6c4cf', 0, d, ridge, d / 2, w - ridge, d / 2, w, d);
      polygon('#e3e6d9', 0, 0, ridge, d / 2, 0, d);
      polygon('#848da9', w, 0, w, d, w - ridge, d / 2);
      if (!peak) for (let i = 1; i < 4; i++) box('#8c9399', i * w / 4 - 0.06, 0, 0.12, d);
    }
    // The open end of each front-of-house booth faces its own stage.
    box('#202838', 0, 0, w, 1.35);
  } else {
    box('#455776', 0.9, 0.24, w - 1.8, 0.9);
    for (const side of [1.15, w - 2.25]) {
      box('#7995aa', side, 0.14, 1.1, 0.4);
      box('#93f9ec', side + 0.07, 0.2, 0.96, 0.27);
    }
    for (let i = 0; i < 9; i++) {
      const x = w / 2 + (i - 4) * 0.26;
      box('#202838', x - 0.07, 0.34, 0.14, 0.6);
      box('#ffd486', x - 0.09, 0.47 + (i % 3) * 0.13, 0.18, 0.11);
    }
    for (const x of [0.26, w - 0.26]) {
      disc('#dde1e4', x, 0.26, 0.19);
      disc('#333645', x, d - 0.26, 0.19);
    }
  }
}

// Two alternating-panel sun shades at the back of Sherwood Court.
export function paintShade(s, level, polygon, disc) {
  const w = s.width / 2, d = s.depth / 2;
  const at = (i, r) => [w * (1 + Math.cos(i * Math.PI / 8) * r),
    d * (1 + Math.sin(i * Math.PI / 8) * r)];
  const color = s.name.endsWith('west shade') ? '#e35876bb' : '#264e99bb';
  if (!level) {
    const points = [];
    for (let i = 0; i < 16; i++) points.push(...at(i, i % 2 ? 0.83 : 1));
    polygon('#fef7e7b5', ...points);
  } else if (level === 1) {
    for (let i = 0; i < 16; i++) {
      polygon(i % 2 ? color : '#fff6de9e', w, d, ...at(i, i % 2 ? 0.83 : 1), ...at(i + 1, i % 2 ? 1 : 0.83));
    }
    disc('#fbebae', w, d, 0.68);
  } else {
    for (let i = 0; i < 16; i += 2) {
      polygon('#4936516a', ...at(i, 0.085), ...at(i - 0.04, 0.98), ...at(i + 0.04, 0.98));
      disc('#4e425c', ...at(i, 0.96), 0.16);
    }
    disc('#273450', w, d, 0.28);
  }
}
