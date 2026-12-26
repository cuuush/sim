// Marching squares over *cell centers* of the same 12 m field used to
// color the map. Keep islands and holes. Never extrapolate beyond samples.
export function crossings(grid, level, segment, sweeping = false) {
  const size = Math.sqrt(grid.length);
  if (!Number.isInteger(size)) throw new Error('Expected a square signal grid');
  // Only the preview uses NaN for cells the sweep has yet to show.
  // Stop a temporary edge at the side of the visible pixel. As soon as
  // both samples are available interpolate the real threshold crossing.
  const cross = (a, b) => Number.isNaN(a + b) ? 0.5 : a / (a - b);
  for (let j = 0; j < size - 1; j++) {
    for (let i = 0; i < size - 1; i++) {
      const k = j * size + i;
      const a = grid[k] - level,
        b = grid[k + 1] - level;
      const c = grid[k + size + 1] - level,
        d = grid[k + size] - level;
      const mask = (a >= 0) | ((b >= 0) << 1) | ((c >= 0) << 2) | ((d >= 0) << 3);
      if (!mask || mask === 15) continue;
      const pending = !Number.isFinite(a + b + c + d);
      // Inaccessible locations have -Infinity in the RF field. They
      // stay gaps even where the moving front meets them.
      if (pending && (!sweeping || Math.abs(a) === Infinity || Math.abs(b) === Infinity ||
          Math.abs(c) === Infinity || Math.abs(d) === Infinity)) continue;
      const x = i + 0.5,
        y = j + 0.5;
      const top = [x + cross(a, b), y],
        right = [x + 1, y + cross(b, c)];
      const bottom = [x + cross(d, c), y + 1],
        left = [x, y + cross(a, d)];
      const line = (p, q) => segment(p[0], p[1], q[0], q[1]);
      switch (mask) {
        case 1:
        case 14:
          line(top, left);
          break;
        case 2:
        case 13:
          line(top, right);
          break;
        case 3:
        case 12:
          line(left, right);
          break;
        case 4:
        case 11:
          line(right, bottom);
          break;
        case 6:
        case 9:
          line(top, bottom);
          break;
        case 7:
        case 8:
          line(left, bottom);
          break;
        // Asymptotic decider for the two ambiguous saddle cases.
        default:
          // Don't connect diagonal islands through an unrevealed corner.
          if (pending ? mask === 10 : a * c > b * d) {
            line(top, right);
            line(bottom, left);
          } else if (pending || a * c < b * d) {
            line(left, top);
            line(right, bottom);
          } else {
            line(top, bottom);
            line(left, right);
          }
      }
    }
  }
}

export function boundary(grid, threshold, sweeping = false) {
  const curve = new Path2D();
  crossings(grid, threshold, (x, y, u, v) => {
    curve.moveTo(x, y);
    curve.lineTo(u, v);
  }, sweeping);
  return curve;
}

// Keep the contour hairline in screen pixels at all zoom levels.
export function drawBoundary(ctx, curve, x, y, scale) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.lineCap = 'round';
  ctx.lineWidth = 2.3 / scale;
  ctx.strokeStyle = '#051f3260';
  ctx.stroke(curve);
  ctx.lineWidth = 1.05 / scale;
  ctx.strokeStyle = '#7de6edbb';
  ctx.stroke(curve);
  ctx.restore();
}
