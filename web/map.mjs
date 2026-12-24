import { M, LOW, HIGH, W, clamp, stages, roads, paths, camps } from './scene.mjs';
import { Festival } from './festival.mjs';
import { modem } from './rf.mjs';

const $ = (id) => document.getElementById(id);
const TAU = 2 * Math.PI,
  blue = '#78e6ff',
  gold = '#ffbf57',
  lime = '#b6ff91';
const areaLabels = [
  [396, 866, 'GA CAMPING'],
  [780, 556, 'HIGHER LOVE'],
  [746, 846, 'MAPLEWOODS'],
  [1490, 679, 'GOOD LIFE'],
  [786, 996, 'MAIN STREET'],
  [731, 1492, 'LUCKY LAKE'],
  [1324, 957, 'WILDWOOD LAKE'],
  [1196, 632, 'SHERWOOD FOREST'],
  [920, 1369, 'SOUTH ENTRANCE'],
];
const image = (src) => {
  const i = new Image();
  i.src = src;
  return i;
};
const raster = (width) => {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = width;
  return canvas;
};
function pixels(width, fn) {
  const canvas = raster(width),
    ctx = canvas.getContext('2d'),
    data = ctx.createImageData(width, width);
  for (let i = 0; i < width * width; i++) fn(data.data, 4 * i, i);
  ctx.putImageData(data, 0, 0);
  return canvas;
}
function surface(site, kind) {
  const { ground: g } = site;
  return pixels(W, (a, k, i) => {
    const z = g[i],
      x = clamp((z - 208) / 30, 0, 1),
      shade = clamp((g[i - 1] - g[i + 1] + (g[i - W] - g[i + W])) * 22, -60, 60);
    if (kind === 'terrain') {
      a[k] = 25 + x * 167 + shade;
      a[k + 1] = 79 + x * 85 + shade;
      a[k + 2] = 110 - 50 * x + shade;
      a[k + 3] = 205;
    } else if (
      Math.floor(z / 2) !== Math.floor(g[i + 1] / 2) ||
      Math.floor(z / 2) !== Math.floor(g[i + W] / 2)
    ) {
      a[k] = 186;
      a[k + 1] = 223;
      a[k + 2] = 213;
      a[k + 3] = 100;
    }
  });
}
// The line follows the exact boundary between occupied and open canopy cells.
// Keep this layer separate from the illustrated tree symbols.
function outline(site) {
  const tree = site.canopy || site.trees,
    n = Math.sqrt(tree.length);
  return pixels(n, (a, k, i) => {
    if (!tree[i]) return;
    const edge = !tree[i + 1] || !tree[i - 1] || !tree[i + n] || !tree[i - n];
    a[k] = edge ? 170 : 24;
    a[k + 1] = edge ? 251 : 185;
    a[k + 2] = edge ? 112 : 89;
    a[k + 3] = edge ? 230 : 70;
  });
}
function signalSurface(heat, threshold) {
  return pixels(Math.sqrt(heat.length), (a, k, i) => {
    const m = heat[i] - threshold;
    if (m < -8) return;
    const f = clamp(m / 40, 0, 1);
    a[k] = 12 + f ** 3 * 117;
    a[k + 1] = 125 + 115 * f;
    a[k + 2] = 202 - 100 * f;
    a[k + 3] = clamp(56 + 2.35 * m, 0, 150) * clamp(1 + m / 8, 0, 1);
  });
}
function population(people) {
  const im = raster(2520),
    ctx = im.getContext('2d');
  ctx.fillStyle = '#ffbd9090';
  for (let i = 0; i < people.length; i += 2)
    ctx.fillRect((people[i] - LOW) * M, (people[i + 1] - LOW) * M, 1.9, 1.9);
  return im;
}
function dot(ctx, x, y, r, color, stroke, width = 1) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  if (color) {
    ctx.fillStyle = color;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke();
  }
}
function path(ctx, pts, color, width, dash = []) {
  ctx.beginPath();
  ctx.moveTo(...pts[0]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(...pts[i]);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.setLineDash(dash);
  ctx.stroke();
  ctx.setLineDash([]);
}
function glow(ctx, x, y, r, color) {
  const gradient = ctx.createRadialGradient(x, y, 0, x, y, r);
  gradient.addColorStop(0, color + 'a0');
  gradient.addColorStop(1, color + '00');
  ctx.fillStyle = gradient;
  ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
}
export class MapView {
  canvas = $('map');
  ctx = this.canvas.getContext('2d', { alpha: false });
  overlay = $('waves');
  effect = this.overlay.getContext('2d');
  view = 'signal';
  style = 'festival';
  friend = -1;
  layers = {
    labels: true,
    users: true,
    camps: true,
    cars: true,
    people: true,
    trees: true,
    lines: true,
    links: true,
  };
  pointers = new Map();
  zoom = 1;
  pending = 0;
  target = -1;
  selected = 0;
  constructor(actions) {
    this.actions = actions;

    this.bind();
    new ResizeObserver(() => this.size()).observe(this.canvas);
    document.fonts.ready.then(() => this.redraw());
  }
  setSite(site) {
    this.site = site;
    this.outline = this.terrain = null;
    this.festival = new Festival(site);

    this.lines = surface(site, 'lines');
    this.redraw();
  }
  size() {
    const cvs = this.canvas;
    this.ratio = Math.min(window.devicePixelRatio || 1, 2);
    this.w = cvs.clientWidth;
    this.h = cvs.clientHeight;
    cvs.width = Math.round(this.w * this.ratio);
    cvs.height = Math.round(this.h * this.ratio);
    this.overlay.width = cvs.width;
    this.overlay.height = cvs.height;
    this.mobile = this.w <= 760;
    this.fit();
  }
  setScene(scene, c, selected, reset) {
    const replace = scene !== this.scene;
    this.scene = scene;
    this.c = c;
    this.selected = selected;
    if (replace) this.cacheScene(scene);
    this.result = null;
    this.heat = null;
    this.trial = null;
    if (reset || !this.cx) this.fit();
    else this.redraw();
  }
  cacheScene(scene) {
    this.people = population(scene.people);
    this.peopleTiles = new Map();
    for (let i = 0; i < scene.people.length; i += 2) {
      const key = (scene.people[i] >> 6) + 32 * (scene.people[i + 1] >> 6);
      if (!this.peopleTiles.has(key)) this.peopleTiles.set(key, []);
      this.peopleTiles.get(key).push(i);
    }
    this.cloud = pixels(W, (a, k, i) => {
      const d = scene.density[i];
      if (!d) return;
      a[k] = 255;
      a[k + 1] = clamp(190 - 100 * d, 55, 185);
      a[k + 2] = 66 + 75 * d;
      a[k + 3] = Math.min(220, 1000 * d);
    });
  }
  setResult(data) {
    this.result = data.result;
    this.direct = data.direct;
    this.setHeat(data.heat);
  }
  setHeat(values) {
    if (values) this.heat = signalSurface(values, modem(this.c).threshold);
    this.redraw();
  }
  fit() {
    if (!this.scene || !this.w) return;
    const left = this.mobile ? 0 : $('panel').getBoundingClientRect().right;
    const top = this.h < 500 ? 43 : this.mobile ? 109 : 70;
    const bottom =
      (this.h < 500 ? 95 : this.mobile ? 201 : 158) + (this.friend >= 0 ? 40 : 0) + (this.c.move ? 42 : 0);
    const margin = this.mobile ? 25 : 63;
    const xs = this.scene.nodes.map((p) => p.x),
      ys = this.scene.nodes.map((p) => p.y);
    let l = Math.min(...xs, 240),
      r = Math.max(...xs, 1560),
      t = Math.min(...ys, 305),
      b = Math.max(...ys, 1315);
    const w = Math.max(120, this.w - left - margin * 2),
      h = Math.max(130, this.h - top - bottom);
    this.zoom = Math.min(w / (r - l), h / (b - t));
    this.cx = (l + r) / 2 - left / (2 * this.zoom);
    this.cy = (t + b) / 2 + (bottom - top) / (2 * this.zoom);
    this.minZoom = Math.min(this.zoom, 0.16);
    this.redraw();
  }
  fitPair() {
    const a = this.scene.nodes[this.selected],
      b = this.scene.nodes[this.friend];
    const left = this.mobile ? 0 : $('panel').getBoundingClientRect().right;
    this.zoom = Math.min(
      9,
      (this.w - left - 95) / (Math.abs(b.x - a.x) + 1),
      Math.max(1.3, (this.h - 475) / (Math.abs(b.y - a.y) + 1)),
    );
    this.cx = (a.x + b.x) / 2 - left / (2 * this.zoom);
    this.cy = (a.y + b.y) / 2 + 50 / this.zoom;
    this.redraw();
  }
  focus(id) {
    const p = this.scene.nodes[id];
    this.zoom = 65;
    this.cx = p.x - (this.mobile ? 0 : $('panel').getBoundingClientRect().right / 2) / this.zoom;
    this.cy = p.y + 25 / this.zoom;
    this.redraw();
  }
  screen(p) {
    return [(p.x - this.cx) * this.zoom + this.w / 2, (p.y - this.cy) * this.zoom + this.h / 2];
  }
  point(x, y) {
    return {
      x: clamp(this.cx + (x - this.w / 2) / this.zoom, LOW + 0.1, HIGH - 0.1),
      y: clamp(this.cy + (y - this.h / 2) / this.zoom, LOW + 0.1, HIGH - 0.1),
    };
  }
  zoomAt(factor, x, y) {
    if (!this.cx) return;
    const next = clamp(this.zoom * factor, this.minZoom, Math.max(118, this.w));
    this.cx += (x - this.w / 2) * (1 / this.zoom - 1 / next);
    this.cy += (y - this.h / 2) * (1 / this.zoom - 1 / next);
    this.zoom = next;
    this.bound();
    this.redraw();
  }
  bound() {
    this.cx = clamp(this.cx, LOW - (this.mobile ? 0 : 160) / this.zoom, HIGH);
    this.cy = clamp(this.cy, LOW, HIGH);
  }
  redraw() {
    if (!this.pending)
      this.pending = requestAnimationFrame((now) => {
        this.pending = 0;
        this.draw(now);
      });
  }
  scale() {
    const len = Math.max(0.3048, (85 * M) / this.zoom);
    const m =
      [0.3048, 0.6096, 1.524, 3.048, 6.096, 15.24, 30.48, 60.96, 152.4, 304.8, 609.6, 1524]
        .filter((v) => v <= len)
        .pop() || 0.3048;
    $('scale').style.width = (m * this.zoom) / M + 'px';
    $('scale').textContent = Math.round(m / 0.3048) + ' ft';
  }
  draw(now) {
    if (!this.scene || !this.w || !this.cx) return;
    const ctx = this.ctx,
      z = this.zoom,
      w = this.w,
      h = this.h;
    const sx = (x) => (x - this.cx) * z + w / 2,
      sy = (y) => (y - this.cy) * z + h / 2;
    const pt = (p) => [sx(p[0]), sy(p[1])],
      nodes = this.scene.nodes.slice();
    if (this.drag?.preview) nodes[this.drag.id] = this.drag.preview;
    const visible = (x, y, r = 50) => x >= -r && x <= w + r && y >= -r && y <= h + r;
    ctx.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    ctx.fillStyle = '#0b2022';
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingQuality = 'low';
    const tile = (im, alpha = 1, l = LOW, span = HIGH - LOW) => {
      if (!im || !im.width) return;
      ctx.globalAlpha = alpha;
      ctx.drawImage(im, sx(l), sy(l), span * z, span * z);
      ctx.globalAlpha = 1;
    };
    // Keep the overview legible. At street zoom, expose the orthophoto detail.
    const festival = this.style === 'festival';
    if (festival) {
      this.festival.draw(ctx, { sx, sy, w, h, z, layers: this.layers });
      ctx.fillStyle = this.view === 'terrain' ? '#0b191eb0' : '#081d3355';
      ctx.fillRect(0, 0, w, h);
    } else {
      if (!this.aerial) {
        this.aerial = image('data/aerial.jpg');
        this.context = image('data/context.jpg');
        this.context.onload = this.aerial.onload = () => this.redraw();
      }
      tile(this.context, 0.66, -1800, 5400);
      if (this.aerial.naturalWidth) {
        ctx.fillStyle = '#0b2022';
        ctx.fillRect(sx(0), sy(0), 1800 * z, 1800 * z);
        tile(this.aerial, 0.66, 0, 1800);
      }
      ctx.fillStyle = z > 2 ? '#00142344' : '#04162475';
      ctx.fillRect(0, 0, w, h);
    }
    if (this.view === 'terrain') tile((this.terrain ??= surface(this.site, 'terrain')));

    if (this.layers.lines) tile(this.lines, this.view === 'terrain' ? 0.9 : festival ? 0.16 : 0.46);
    if (this.view === 'signal') tile(this.heat);
    if (this.view === 'crowd') tile(this.cloud);
    if (this.layers.trees && (this.view === 'terrain' || !festival || z >= 1.3)) {
      ctx.imageSmoothingEnabled = false;
      tile((this.outline ??= outline(this.site)), clamp(z * 0.7, 0.38, 1));
      ctx.imageSmoothingEnabled = true;
    }
    if (!festival && this.layers.camps) {
      for (const [, l, t, r, b] of camps) {
        ctx.strokeStyle = '#edcf925e';
        ctx.lineWidth = 1;
        ctx.fillStyle = '#f3c15a10';
        ctx.fillRect(sx(l), sy(t), (r - l) * z, (b - t) * z);
        ctx.strokeRect(sx(l), sy(t), (r - l) * z, (b - t) * z);
      }
      for (const line of roads) path(ctx, line.map(pt), '#f8e6b455', clamp(2.5 * z, 1, 5));
      for (const line of paths) path(ctx, line.map(pt), '#f4dfbd95', clamp(z * 2.7, 1.2, 5), [4, 4]);
    }
    if (this.layers.cars) {
      const parking = this.site.parking;
      if (z < 1.4) {
        if (this.parking !== parking) {
          this.parking = parking;
          this.mini = raster(2 * W);
          parking.draw(this.mini.getContext('2d'), {
            sx: (x) => x - LOW,
            sy: (y) => y - LOW,
            z: 1,
            w: 2 * W,
            h: 2 * W,
          });
        }
        tile(this.mini, clamp((1.4 - z) * 1.3, 0, 1));
      }
      parking.draw(ctx, { sx, sy, z, w, h });
    }
    if (this.layers.people) {
      if (z < 2.7) tile(this.people, this.view === 'crowd' ? 1 : 0.7);
      else {
        const p = this.scene.people;
        for (const [key, indices] of this.peopleTiles) {
          if (!visible(sx((key % 32) * 64), sy(Math.floor(key / 32) * 64), 65 * z)) continue;
          for (const i of indices) {
            const x = sx(p[i]),
              y = sy(p[i + 1]);
            if (!visible(x, y)) continue;
            dot(ctx, x, y, Math.max(0.9, 0.16 * z), '#ffd2a89a', '#391c1766', 0.5);
          }
        }
      }
    }
    // Static links are actual successful relay parents from one representative probe.
    if (this.trial && this.layers.links && this.view === 'signal' && this.friend < 0) {
      for (let i = this.c.users; i < nodes.length; i++) {
        const parent = this.trial.parent[i];
        if (parent >= 0)
          path(ctx, [this.screen(nodes[parent]), this.screen(nodes[i])], '#ffce767c', 1.25, [4, 5]);
      }
      for (const f of this.trial.trace) {
        if (f.parent < 0) continue;
        path(ctx, [this.screen(nodes[f.parent]), this.screen(nodes[f.from])], '#b5fccabb', 1.3, [4, 4]);
      }
    }
    if (this.friend >= 0 && nodes[this.friend] && this.layers.links) {
      const route = this.trial?.route;
      if (!route?.length) {
        path(
          ctx,
          [this.screen(nodes[this.selected]), this.screen(nodes[this.friend])],
          this.trial ? '#ffa293' : '#ffdfed',
          1.7,
          [4, 6],
        );
      } else if (!this.animation) {
        for (const leg of route) {
          const segment = [this.screen(nodes[leg.from]), this.screen(nodes[leg.to])];
          path(ctx, segment, '#11242add', 4.6);
          path(ctx, segment, '#ffe1ef', 2.2);
        }
        for (const leg of this.trial.reply)
          path(ctx, [this.screen(nodes[leg.from]), this.screen(nodes[leg.to])], gold, 2, [6, 6]);
      }
    }
    if (this.target >= 0 && nodes[this.target] && this.target !== this.selected)
      path(ctx, [this.screen(nodes[this.selected]), this.screen(nodes[this.target])], '#fff', 1.6, [5, 5]);
    if (!festival && this.layers.labels) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      for (const [x, y, text] of areaLabels) {
        if (
          (text === 'GOOD LIFE' && z < 0.7) ||
          !visible(sx(x), sy(y)) ||
          (z < 0.36 && !['GA CAMPING', 'GOOD LIFE', 'LUCKY LAKE'].includes(text))
        )
          continue;
        ctx.font = '800 ' + clamp(12 * z + 3, 9, 14) + 'px Manrope';
        ctx.letterSpacing = '1.3px';
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#071a22dd';
        ctx.strokeText(text, sx(x), sy(y));
        ctx.fillStyle = '#e2eddfcd';
        ctx.fillText(text, sx(x), sy(y));
      }
      ctx.letterSpacing = '0px';
    }
    for (let i = 0; i < nodes.length; i++) {
      const p = nodes[i],
        [x, y] = this.screen(p);
      if (!visible(x, y)) continue;
      if (!this.layers.users && !p.beacon && i !== this.selected) continue;
      if (p.beacon) {
        ctx.save();
        ctx.translate(x, y);
        glow(ctx, 0, 0, 18, gold);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = '#684322';
        ctx.strokeStyle = gold;
        ctx.lineWidth = 2;
        ctx.fillRect(-5, -5, 10, 10);
        ctx.strokeRect(-5, -5, 10, 10);
        ctx.restore();
        dot(ctx, x, y, 2, '#ffdb95');
      } else {
        const r = clamp(1.4 + z * 1.15, 1.8, 6);
        if (z > 1.7 || p.group >= 7) glow(ctx, x, y, 10, blue);
        dot(ctx, x, y, r, blue, '#072a3dc0', 0.9);
        if (z > 9) {
          ctx.textAlign = 'center';
          ctx.font = '800 11px Manrope';
          ctx.lineWidth = 3;
          ctx.strokeStyle = '#081b25';
          ctx.strokeText('#' + (i + 1), x, y - 16);
          ctx.fillStyle = 'white';
          ctx.fillText('#' + (i + 1), x, y - 16);
        }
      }
    }
    if (this.friend >= 0 && nodes[this.friend]) {
      const [x, y] = this.screen(nodes[this.friend]);
      glow(ctx, x, y, 33, '#ff8dc5');
      dot(ctx, x, y, 17, '#f15fa533', '#ff9bcb', 1.5);
      dot(ctx, x, y, 10, '#3c1f35', '#ff9bcb', 2);
      dot(ctx, x, y, 5, '#ffb9dc');
    }
    const [tx, ty] = this.screen(nodes[this.selected]);
    glow(ctx, tx, ty, 36, lime);
    dot(ctx, tx, ty, 19, '#72ed6920', '#adff91ad', 1.3);
    dot(ctx, tx, ty, 10, '#203a2e', lime, 2);
    dot(ctx, tx, ty, 5, lime);
    if (this.target >= 0 && nodes[this.target])
      dot(ctx, ...this.screen(nodes[this.target]), 10, null, '#fff', 2);
    if (this.layers.labels) {
      const small = z < 0.45;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '800 ' + (small ? 11 : 12) + 'px Manrope';
      const label = (text, x, y, offsetX, offsetY, color) => {
        const tw = ctx.measureText(text).width,
          bw = tw + 30,
          bh = small ? 22 : 26;
        const l = clamp(x + offsetX, bw / 2 + 6, w - bw / 2 - 6),
          t = y + offsetY;
        path(
          ctx,
          [
            [x, y],
            [l, t],
          ],
          color + 'ac',
          1.25,
        );
        dot(ctx, x, y, 3.2, color, '#181725', 1.1);
        ctx.beginPath();
        ctx.roundRect(l - bw / 2, t - bh / 2, bw, bh, 6);
        ctx.fillStyle = '#121827ef';
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = color + '99';
        ctx.stroke();
        ctx.fillStyle = '#f8faf7';
        ctx.fillText(text, l + 7, t + 0.3);
        const xx = l - bw / 2 + 8;
        for (let i = 0; i < 3; i++)
          path(
            ctx,
            [
              [xx + i * 3, t - [3, 5, 2][i]],
              [xx + i * 3, t + [3, 5, 2][i]],
            ],
            color,
            1.8,
          );
      };
      for (const [i, s] of stages.entries()) {
        if (i > 2 && z < 1.25) continue;
        const [x, y] = pt(s.front);
        if (!visible(x, y, 5)) continue;
        const ox = [72, 48, 50, -50, 66, 58, -56][i],
          oy = [-30, -29, 30, -33, -18, 25, -22][i];
        const nearRight = x > w - 160 && y < 230;
        label(
          s.name,
          x,
          y,
          nearRight ? -74 : small ? (i === 2 ? -45 : 40) : ox,
          small ? Math.sign(oy) * 23 : oy,
          '#dabaff',
        );
      }
      if (this.c.scene === 'solo' && nodes[this.c.users - 1].name === 'Camp AC') {
        const [x, y] = this.screen(nodes[this.c.users - 1]);
        if (visible(x, y)) label('Lone camper', x, y, 52, -28, blue);
      }
    }

    if (this.mobile) {
      const gradient = ctx.createLinearGradient(0, h * 0.75, 0, h);
      gradient.addColorStop(0, '#09131800');
      gradient.addColorStop(1, '#091318ab');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, h * 0.75, w, h * 0.25);
    }
    this.scale();
  }
  // Render just the wave layer on each frame. The map is static while playing.
  play(trial, fields) {
    this.stop();
    this.animation = { start: performance.now() - 1000 * trial.trace[0].t, trial, fields };
    this.redraw();
    this.raf = requestAnimationFrame((now) => this.wave(now));
  }
  stop() {
    this.animation = null;
    cancelAnimationFrame(this.raf);
    this.effect.clearRect(0, 0, this.overlay.width, this.overlay.height);
    this.redraw();
  }
  wave(now) {
    const { start, trial, fields } = this.animation,
      elapsed = Math.max(0, now - start),
      { trace } = trial;
    const ctx = this.effect;
    ctx.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    const tx = this.scene.nodes;
    const speed = 650; // horizontal metres per second on screen, time stretched
    const stop = trace[trace.length - 1].t * 1000 + 3100;
    if (elapsed > stop) {
      this.animation = null;
      this.actions.done();
      return;
    }
    for (const f of trace) {
      const ms = elapsed - f.t * 1000;
      if (ms < 0 || ms > 3100) continue;
      const p = tx[f.from],
        [x, y] = this.screen(p),
        meters = (ms / 1000) * speed;
      const radius = (meters * this.zoom) / M;
      const color = f.reply ? gold : f.wave ? blue : lime;
      const rays = fields[f.from];
      // Each sector fades with that ray's median link margin, including terrain shadows.
      ctx.lineWidth = f.wave ? 1.7 : 3;
      ctx.strokeStyle = color;
      for (let i = 0; i < rays.length; i++) {
        const bins = rays[i].length;
        const power = rays[i][Math.min(bins - 1, Math.floor((meters * bins) / 2000))];
        ctx.globalAlpha = (1 - ms / 3200) * clamp((power + 10) / 20, 0, 1);
        if (!ctx.globalAlpha) continue;
        ctx.beginPath();
        ctx.arc(x, y, radius, (i * TAU) / rays.length, ((i + 1.1) * TAU) / rays.length);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      dot(ctx, x, y, 7, color, 'white', 1.5);
    }
    // Highlight only the path that actually decoded this trial. Leg times
    // include contention, packet airtime and the optional return ACK.
    if (this.layers.links)
      for (const chain of [trial.route, trial.reply]) {
        for (const leg of chain) {
          const reply = chain === trial.reply;
          const from = trace.find((f) => f.from === leg.from && f.reply === reply);
          if (!from || elapsed < from.t * 1000) continue;
          const f = clamp((elapsed / 1000 - from.t) / (leg.t - from.t), 0, 1);
          const [x, y] = this.screen(tx[leg.from]),
            [x2, y2] = this.screen(tx[leg.to]);
          const end = [x + (x2 - x) * f, y + (y2 - y) * f],
            color = reply ? gold : '#ffdeed';
          path(ctx, [[x, y], end], '#172c2ba0', 5);
          path(ctx, [[x, y], end], color, 2.7, reply ? [6, 4] : []);
          dot(ctx, ...end, 5, color, '#201929');
        }
      }
    this.raf = requestAnimationFrame((ts) => this.wave(ts));
  }
  nearest(x, y, range) {
    let best = -1,
      min = range;
    this.scene?.nodes.forEach((p, i) => {
      const [px, py] = this.screen(p),
        d = Math.hypot(x - px, y - py);
      if (d < min) {
        best = i;
        min = d;
      }
    });
    return best;
  }
  bind() {
    const el = this.canvas,
      pos = (e) => [e.clientX, e.clientY - el.getBoundingClientRect().top];
    const step = (f) =>
      this.zoomAt(
        f,
        (this.w + (this.mobile ? 0 : $('panel').getBoundingClientRect().right)) / 2,
        this.h / 2 - 28,
      );
    $('plus').onclick = () => step(1.8);
    $('minus').onclick = () => step(1 / 1.8);
    $('fit').onclick = () => this.fit();
    el.onwheel = (e) => {
      e.preventDefault();
      if (this.cx) this.zoomAt(Math.exp(-clamp(e.deltaY, -220, 220) * 0.0025), ...pos(e));
    };
    el.onkeydown = (e) => {
      if (e.key === '+' || e.key === '=') step(1.8);
      if (e.key === '-') step(1 / 1.8);
      if (e.key === '0') this.fit();
    };
    el.ondblclick = (e) => this.zoomAt(2.8, ...pos(e));
    el.onpointerdown = (e) => {
      if (!this.scene || this.actions.dismiss()) return;
      el.setPointerCapture(e.pointerId);
      const [x, y] = pos(e);
      this.pointers.set(e.pointerId, [x, y]);
      $('tip').hidden = true;
      if (this.pointers.size === 1) {
        this.drag = {
          x,
          y,
          cx: this.cx,
          cy: this.cy,
          id: this.nearest(x, y, e.pointerType === 'touch' ? 13 : 8),
          moved: false,
          allowed: e.pointerType !== 'touch' || this.zoom >= 1.4 || this.actions.placing(),
        };
      } else if (this.pointers.size === 2) {
        const [[x1, y1], [x2, y2]] = [...this.pointers.values()];
        this.drag = null;
        this.redraw();
        this.pinch = { x: (x1 + x2) / 2, y: (y1 + y2) / 2, d: Math.max(1, Math.hypot(x2 - x1, y2 - y1)) };
      }
    };
    el.onpointermove = (e) => {
      const [x, y] = pos(e);
      if (!this.pointers.has(e.pointerId)) {
        if (e.pointerType === 'mouse') {
          const i = this.nearest(x, y, 9);
          el.style.cursor = i >= 0 ? 'pointer' : 'grab';
          this.actions.tip(i, x, e.clientY);
        }
        return;
      }
      this.pointers.set(e.pointerId, [x, y]);
      if (this.pointers.size === 2 && this.pinch) {
        const [[x1, y1], [x2, y2]] = [...this.pointers.values()],
          midX = (x1 + x2) / 2,
          midY = (y1 + y2) / 2,
          d = Math.max(1, Math.hypot(x1 - x2, y1 - y2));
        this.cx -= (midX - this.pinch.x) / this.zoom;
        this.cy -= (midY - this.pinch.y) / this.zoom;
        this.zoomAt(d / this.pinch.d, midX, midY);
        this.pinch = { x: midX, y: midY, d };
      } else if (this.drag) {
        const g = this.drag,
          dx = x - g.x,
          dy = y - g.y;
        if (!g.moved && Math.hypot(dx, dy) < 5) return;
        g.moved = true;
        if (g.id >= 0 && g.allowed) g.preview = { ...this.scene.nodes[g.id], ...this.point(x, y) };
        else {
          this.cx = g.cx - dx / this.zoom;
          this.cy = g.cy - dy / this.zoom;
          this.bound();
        }
        this.redraw();
      }
    };
    el.onpointerup = (e) => {
      const g = this.drag;
      if (g && this.pointers.size === 1) {
        if (g.moved && g.id >= 0 && g.allowed) this.actions.move(g.id, this.point(...pos(e)));
        else if (!g.moved) this.actions.choose(g.id, this.point(...pos(e)));
      }
      this.drag = null;
      this.pointers.delete(e.pointerId);
    };
    el.onpointercancel = (e) => {
      this.drag = null;
      this.pointers.delete(e.pointerId);
      this.redraw();
    };
    el.onpointerleave = () => {
      $('tip').hidden = true;
    };
  }
}
