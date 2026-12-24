import { boundary, drawBoundary } from './contour.mjs';
import { M, LOW, HIGH, W, clamp, stages, roads, paths, camps, distribution } from './scene.mjs';
import { Festival } from './festival.mjs';
import { canopyLayer } from './trees.mjs';
import { chain } from './preview.mjs';
import { TrafficLayer } from './traffic-layer.mjs';
import { modem } from './rf.mjs';
import { PulseLayer, atTime, decoded, decodedPath, transmitted } from './pulse.mjs';

const $ = (id) => document.getElementById(id);
const TAU = 2 * Math.PI,
  blue = '#78e6ff',
  gold = '#ffbf57',
  lime = '#b6ff91',
  targetPink = '#ff9bcb',
  waiting = '#9bacb7',
  missed = '#ff9b8f';
const hopColors = [lime, lime, '#61dfff', '#cca0ff', gold];
const hopColor = (depth, truncated = false) =>
  depth < 0 ? (truncated ? waiting : '#ff8b84') : hopColors[Math.min(4, depth)];
const observatory = '#85e9d6',
  honeycomb = '#ffca6d';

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
function signalSurface(heat, threshold) {
  return pixels(Math.sqrt(heat.length), (a, k, i) => {
    const m = heat[i] - threshold;
    if (m < -3) return;
    const f = clamp(m / 34, 0, 1);
    a[k] = 12 + f ** 3 * 114;
    a[k + 1] = 144 + 96 * f;
    a[k + 2] = 202 - 110 * f;
    a[k + 3] = (78 + 66 * f) * clamp(1 + m / 3, 0, 1);
  });
}
function population(people, colorAt, width) {
  const im = raster(width),
    ctx = im.getContext('2d');
  ctx.scale(width / 2520, width / 2520);
  let previous;
  for (let i = 0; i < people.length; i += 2) {
    const color = colorAt(i);
    if (color !== previous) ctx.fillStyle = color + '90';
    previous = color;
    ctx.fillRect((people[i] - LOW) * M, (people[i + 1] - LOW) * M, 1.9, 1.9);
  }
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
// Draw missed radios last, so that a crowd of successful receivers cannot
// obscure the few failures. At festival zoom merge overlapping badges only.
function markMisses(ctx, ids, screen, zoom) {
  const cells = new Map();
  const size = zoom < 1.2 ? 20 : 11;
  for (const id of ids) {
    const [x, y] = screen(id);
    if (x < -24 || y < -24 || x > ctx.canvas.width + 24 || y > ctx.canvas.height + 24) continue;
    const key = Math.floor(x / size) + ',' + Math.floor(y / size);
    const mark = cells.get(key);
    if (mark) mark.count++;
    else cells.set(key, { x, y, count: 1, id });
  }
  ctx.save();
  for (const { x, y, count } of cells.values()) {
    const r = count > 1 ? 9 : 6.4;
    dot(ctx, x, y, r + 1.1, '#341926', '#260f19', 1);
    dot(ctx, x, y, r, '#782942', '#ff958a', 1.6);
    if (count > 1) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '800 ' + (count > 99 ? 8 : 10) + 'px Manrope';
      ctx.fillStyle = 'white';
      ctx.fillText(count, x, y + 0.5);
    } else {
      path(
        ctx,
        [
          [x - 2.4, y - 2.4],
          [x + 2.4, y + 2.4],
        ],
        '#fff',
        1.6,
      );
      path(
        ctx,
        [
          [x - 2.4, y + 2.4],
          [x + 2.4, y - 2.4],
        ],
        '#fff',
        1.6,
      );
    }
  }
  ctx.restore();
  return [...cells.values()];
}
export class MapView {
  canvas = $('map');
  ctx = this.canvas.getContext('2d', { alpha: false });
  overlay = $('waves');
  effect = this.overlay.getContext('2d');
  view = 'signal';
  signalVisible = true;
  spotlight = -1;
  style = 'festival';
  friend = -1;
  audience = [];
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
    this.canopy = this.terrain = null;
    canopyLayer(site).then((layer) => {
      if (site !== this.site) return;
      this.canopy = layer;
      this.redraw();
    });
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
    // Scene generation keeps attendees in stage order, including while
    // walking. Equal boundaries on an empty stage paint no extra audience.
    const groups = distribution(this.c, false);
    const first = groups.slice(0, 4).reduce((n, c) => n + 2 * c, 0);
    const middle = first + 2 * groups[4],
      end = middle + 2 * groups[5];
    // Reusing the same crowd while changing mast height or fleet size
    // should not allocate another 2520 × 2520 overview canvas (~25 MB).
    const colorKey = [first, middle, end].join(',');
    // A moved wearer edits the base typed array in place. Compare the
    // coordinates themselves so that a drag cannot leave a stale dot.
    if (this.personCoords?.length === scene.people.length && this.colorKey === colorKey) {
      let i = 0;
      while (i < scene.people.length && this.personCoords[i] === scene.people[i]) i++;
      if (i === scene.people.length) return;
    }
    this.personCoords = scene.people.slice();
    this.colorKey = colorKey;
    this.peopleColor = (i) => (i < first || i >= end ? '#ffbd90' : i < middle ? observatory : honeycomb);
    if (this.people) this.people.width = 0;
    this.people = null;
    this.peopleTiles = null;
    this.cloud = null;
  }
  indexPeople(scene) {
    this.peopleTiles = new Map();
    for (let i = 0; i < scene.people.length; i += 2) {
      const key = (scene.people[i] >> 6) + 32 * (scene.people[i + 1] >> 6);
      if (!this.peopleTiles.has(key)) this.peopleTiles.set(key, []);
      this.peopleTiles.get(key).push(i);
    }
  }
  crowdRaster(scene) {
    return pixels(W, (a, k, i) => {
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
    if (values) {
      const threshold = modem(this.c).threshold;
      this.heat = signalSurface(values, threshold);
      this.boundary = boundary(values, threshold);
    }
    this.redraw();
  }
  // Keep the playable area above both the replay deck and the phone sheet.
  padding() {
    if (this.live) {
      // Keep the radios above the measured deck on phones. On short
      // screens leave at least a narrow strip between the two controls.
      const bottom = Math.min($('live').getBoundingClientRect().height + 18, this.h - 100);
      const controls = Math.max(
        $('trafficLab').getBoundingClientRect().bottom,
        $('legend').getBoundingClientRect().bottom,
        $('surgeNote').getBoundingClientRect().bottom,
      );
      const top = Math.min(controls - this.overlay.getBoundingClientRect().top + 6, this.h - bottom - 72);
      return {
        left: this.mobile || innerHeight <= 520 ? 0 : 316,
        top,
        bottom,
      };
    }
    const left = this.mobile ? 0 : $('panel').getBoundingClientRect().right;
    const short = this.h < 500;
    const top = short ? 52 : this.mobile ? 109 : 70;
    const bottom = Math.min(
      this.h - top - 72,
      Math.max(
        this.mobile ? 248 : 184,
        (short ? 95 : this.mobile ? 201 : 158) + (this.friend >= 0 ? 40 : 0) + (this.c.move ? 42 : 0),
      ),
    );
    return { left, top, bottom };
  }
  fit() {
    if (!this.scene || !this.w) return;
    const { left, top, bottom } = this.padding();
    const margin = this.mobile ? 25 : 63;
    const nodes = this.live ? this.live.frames.flat() : this.scene.nodes;
    const xs = nodes.map((p) => p.x),
      ys = nodes.map((p) => p.y);
    let l = Math.min(...xs, 240),
      r = Math.max(...xs, 1560),
      t = Math.min(...ys, 305),
      b = Math.max(...ys, 1315);
    const w = Math.max(120, this.w - left - margin * 2),
      h = Math.max(72, this.h - top - bottom);
    this.zoom = Math.min(w / (r - l), h / (b - t));
    this.cx = (l + r) / 2 - left / (2 * this.zoom);
    this.cy = (t + b) / 2 + (bottom - top) / (2 * this.zoom);
    this.minZoom = Math.min(this.zoom, 0.16);
    this.redraw();
  }
  fitPair() {
    const ids = [this.selected, ...(this.audience.length ? this.audience : [this.friend])];
    const points = ids.map((i) => this.scene.nodes[i]).filter(Boolean);
    if (points.length < 2) return this.fit();
    const xs = points.map((p) => p.x),
      ys = points.map((p) => p.y);
    const l = Math.min(...xs),
      r = Math.max(...xs),
      t = Math.min(...ys),
      b = Math.max(...ys);
    const { left, top, bottom: reserved } = this.padding();
    const bottom = reserved + (this.c.probeText ? 32 : 0);
    this.zoom = Math.min(9, (this.w - left - 95) / (r - l + 1), (this.h - top - bottom - 32) / (b - t + 1));
    this.cx = (l + r) / 2 - left / (2 * this.zoom);
    this.cy = (t + b) / 2 + (bottom - top) / (2 * this.zoom);
    this.redraw();
  }
  // On a phone, the review sheet covers more of the map than the
  // playback controls. Fit the people and the paths that got through
  // above it. Restore the user's exact view when the sheet closes.
  frameReview(trial, height) {
    if (height < 100 || !this.scene) return;
    const { cx, cy, zoom, w, h } = this;
    this.beforeReview = { cx, cy, zoom, w, h };
    const ids = new Set([this.selected, ...this.audience]);
    const route = (id, ack) => {
      for (const leg of decodedPath(trial, id, Infinity, ack)) ids.add(leg.from);
    };
    for (const id of this.audience) route(id, false);
    if (trial.backward) route(this.selected, true);
    const points = this.audience.length ? [...ids].map((i) => this.scene.nodes[i]) : this.scene.nodes;
    const xs = points.map((p) => p.x),
      ys = points.map((p) => p.y);
    const l = Math.min(...xs),
      r = Math.max(...xs),
      top = Math.min(...ys),
      bottom = Math.max(...ys);
    this.zoom = Math.min(9, (w - 72) / (r - l + 1), (height - 86) / (bottom - top + 1));
    this.cx = (l + r) / 2;
    this.cy = (top + bottom) / 2 + (h - height) / (2 * this.zoom);
    this.redraw();
  }
  restoreReview() {
    const view = this.beforeReview;
    if (!view) return;
    this.beforeReview = null;
    if (view.w !== this.w || view.h !== this.h) return;
    this.cx = view.cx;
    this.cy = view.cy;
    this.zoom = view.zoom;
    this.redraw();
  }
  locate(id, nodes = this.scene.nodes) {
    const p = nodes[id];
    const { left, top, bottom } = this.padding();
    this.zoom = Math.max(this.zoom, 2.8);
    this.cx = p.x - left / 2 / this.zoom;
    this.cy = p.y + (bottom - top) / 2 / this.zoom;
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
    if (this.scaleZoom === this.zoom) return;
    this.scaleZoom = this.zoom;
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
    const dynamic = this.animation || this.live;
    const view = this.live ? 'traffic' : this.view;
    const preview =
      !dynamic && view === 'signal' && !this.drag?.preview && this.preview?.depth[this.selected] === 0
        ? this.preview
        : null;
    const staticLinks = !dynamic && !preview && this.signalVisible && this.layers.links;
    const ctx = this.ctx,
      z = this.zoom,
      w = this.w,
      h = this.h;
    const sx = (x) => (x - this.cx) * z + w / 2,
      sy = (y) => (y - this.cy) * z + h / 2;
    const pt = (p) => [sx(p[0]), sy(p[1])],
      nodes = this.drag?.preview ? this.scene.nodes.slice() : this.scene.nodes;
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
    const canopy = this.layers.trees ? this.canopy : null;
    if (festival) {
      this.festival.draw(ctx, {
        sx,
        sy,
        w,
        h,
        z,
        layers: this.layers,
        canopy: view === 'terrain' ? null : canopy,
      });
      ctx.fillStyle = view === 'terrain' ? '#0b191eb0' : '#081d3355';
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
    if (view === 'terrain') tile((this.terrain ??= surface(this.site, 'terrain')));
    // Draw below all signal and population overlays. The photo already
    // shows the crowns, so keep the registered tint subtle on that layer.
    if (canopy && (view === 'terrain' || !festival)) tile(canopy, view === 'terrain' ? 0.78 : 0.36);

    if (this.layers.lines) tile(this.lines, view === 'terrain' ? 0.9 : festival ? 0.16 : 0.46);
    if (view === 'signal' && !dynamic && this.signalVisible && this.heat && !this.drag?.preview) {
      tile(this.heat);
      drawBoundary(ctx, this.boundary, sx(LOW), sy(LOW), ((HIGH - LOW) * z) / this.heat.width);
    }
    if (view === 'crowd') tile((this.cloud ??= this.crowdRaster(this.scene)));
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
    // At phone overview scale the site occupies about 850 device pixels.
    // Keep only one backing per layer. Before closer inspection switch to
    // the original full-resolution map, then individual cars and people.
    const overview = this.mobile && z * this.ratio <= 0.6;
    if (this.layers.cars) {
      const parking = this.site.parking;
      if (z < 1.4) {
        const width = overview ? W : 2 * W;
        if (this.parking !== parking || this.mini?.width !== width) {
          this.parking = parking;
          if (this.mini) this.mini.width = 0;
          this.mini = raster(width);
          const mini = this.mini.getContext('2d');
          mini.scale(width / (2 * W), width / (2 * W));
          parking.draw(mini, {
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
    if (this.mini && (z >= 1.4 || !this.layers.cars)) {
      this.mini.width = 0;
      this.mini = null;
    }
    if (this.people && (z >= 2.7 || !this.layers.people)) {
      this.people.width = 0;
      this.people = null;
    }
    if (this.layers.people && !this.live) {
      if (z < 2.7) {
        const width = overview ? 1260 : 2520;
        if (this.people?.width !== width) {
          if (this.people) this.people.width = 0;
          this.people = population(this.scene.people, this.peopleColor, width);
        }
        tile(this.people, view === 'crowd' ? 1 : 0.7);
      } else {
        const p = this.scene.people;
        if (!this.peopleTiles) this.indexPeople(this.scene);
        for (const [key, indices] of this.peopleTiles) {
          if (!visible(sx((key % 32) * 64), sy(Math.floor(key / 32) * 64), 65 * z)) continue;
          for (const i of indices) {
            const x = sx(p[i]),
              y = sy(p[i + 1]);
            if (!visible(x, y)) continue;
            dot(ctx, x, y, Math.max(0.9, 0.16 * z), this.peopleColor(i) + '9a', '#391c1766', 0.5);
          }
        }
      }
    }
    // Static links are actual successful relay parents from one representative probe.
    if (staticLinks && this.trial && view === 'signal' && this.friend < 0 && !this.audience.length) {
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
    if (staticLinks && this.friend < 0 && this.trial) {
      for (const id of this.audience) {
        for (const leg of decodedPath(this.trial, id, Infinity))
          path(ctx, [this.screen(nodes[leg.from]), this.screen(nodes[leg.to])], '#ffe1ef', 2);
      }
    }
    if (staticLinks && this.friend >= 0 && nodes[this.friend]) {
      const route = this.trial?.route;
      if (!route?.length) {
        path(
          ctx,
          [this.screen(nodes[this.selected]), this.screen(nodes[this.friend])],
          this.trial ? '#ffa293' : '#ffdfed',
          1.7,
          [4, 6],
        );
      } else {
        for (const leg of route) {
          const segment = [this.screen(nodes[leg.from]), this.screen(nodes[leg.to])];
          path(ctx, segment, '#11242add', 4.6);
          path(ctx, segment, '#ffe1ef', 2.2);
        }
        for (const leg of this.trial.reply)
          path(ctx, [this.screen(nodes[leg.from]), this.screen(nodes[leg.to])], gold, 2, [6, 6]);
      }
    }
    if (!dynamic && !preview && this.target >= 0 && nodes[this.target] && this.target !== this.selected)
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
    const movingBeacon =
      this.actions.placement() === -2 ||
      nodes[this.actions.placement()]?.beacon ||
      this.drag?.preview?.beacon;
    if (movingBeacon) {
      ctx.save();
      ctx.fillStyle = '#ffc44b25';
      ctx.strokeStyle = '#ffda7f';
      ctx.lineWidth = 1.8;
      ctx.setLineDash([5, 3]);
      for (const [, l, t, r, b] of camps) {
        ctx.fillRect(sx(l), sy(t), (r - l) * z, (b - t) * z);
        ctx.strokeRect(sx(l), sy(t), (r - l) * z, (b - t) * z);
      }
      if (this.layers.labels) {
        // Keep tiny, outlying camp blocks discoverable at overview zoom.
        ctx.setLineDash([]);
        ctx.font = '800 11px Manrope';
        ctx.textAlign = 'center';
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#0e1c21';
        ctx.fillStyle = '#ffe3a3';
        for (const [name, l, t, r, b] of camps) {
          if (z < 0.85 && !['Back 40', 'Kilowatt', 'Camp AC'].includes(name)) continue;
          const x = clamp(sx((l + r) / 2), 40, w - 40);
          const y = sy(name === 'Back 40' ? b : t) + (name === 'Back 40' ? 16 : -7);
          if (!visible(sx((l + r) / 2), y)) continue;
          ctx.strokeText(name, x, y);
          ctx.fillText(name, x, y);
        }
      }
      ctx.restore();
    }
    if (!dynamic) {
      for (let i = 0; i < nodes.length; i++) {
        const p = nodes[i],
          tone = preview ? hopColor(preview.depth[i], preview.trial.truncated) : blue,
          [x, y] = this.screen(p);
        if (!visible(x, y)) continue;
        if (!this.layers.users && !p.beacon && i !== this.selected) continue;
        if (p.beacon) {
          ctx.save();
          ctx.translate(x, y);
          glow(ctx, 0, 0, 18, gold);
          ctx.rotate(Math.PI / 4);
          ctx.fillStyle = preview ? '#0e1723' : '#684322';
          ctx.strokeStyle = gold;
          ctx.lineWidth = 2;
          ctx.fillRect(-5, -5, 10, 10);
          ctx.strokeRect(-5, -5, 10, 10);
          ctx.restore();
          dot(ctx, x, y, preview ? 3.4 : 2, preview ? tone : '#ffdb95');
        } else {
          const r = preview ? clamp(2 + z, 2.45, 6) : clamp(1.4 + z * 1.15, 1.8, 6);
          if (z > 1.7 || p.group >= 7) glow(ctx, x, y, 10, tone);
          dot(ctx, x, y, r, tone, preview ? '#061622ed' : '#072a3dc0', 0.9);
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
      const audience = !this.signalVisible ? [] : this.audience.length ? this.audience : [this.friend];
      for (const id of audience) {
        if (!nodes[id]) continue;
        const [x, y] = this.screen(nodes[id]);
        glow(ctx, x, y, 33, '#ff8dc5');
        dot(ctx, x, y, 17, '#f15fa533', '#ff9bcb', 1.5);
        dot(ctx, x, y, 10, '#3c1f35', '#ff9bcb', 2);
        dot(ctx, x, y, 5, preview ? hopColor(preview.depth[id], preview.trial.truncated) : '#ffb9dc');
      }
      if (this.signalVisible) {
        const [tx, ty] = this.screen(nodes[this.selected]);
        glow(ctx, tx, ty, 36, lime);
        dot(ctx, tx, ty, 19, '#72ed6920', '#adff91ad', 1.3);
        dot(ctx, tx, ty, 10, '#203a2e', lime, 2);
        dot(ctx, tx, ty, 5, lime);
      }
      if (!preview && this.target >= 0 && nodes[this.target])
        dot(ctx, ...this.screen(nodes[this.target]), 10, null, '#fff', 2);
    }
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
        if (i > 2 && z < (i === 4 || i === 5 ? 0.65 : 1.25)) continue;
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
          small ? (i === 0 ? -34 : Math.sign(oy) * 23) : oy,
          i === 4 ? observatory : i === 5 ? honeycomb : '#dabaff',
        );
      }
      const camper = this.c.scene === 'solo' && nodes.find((node) => node.camper);
      if (camper?.name === 'Camp AC') {
        const [x, y] = this.screen(camper);
        if (visible(x, y)) label('Lone camper', x, y, 52, -28, blue);
      }
    }

    this.missedMarkers = [];
    if (preview && !preview.trial.truncated && this.layers.users) {
      const ids = this.audience.length ? this.audience : Array.from({ length: this.c.users }, (_, id) => id);
      this.missedMarkers = markMisses(
        ctx,
        ids.filter((id) => preview.depth[id] < 0),
        (id) => this.screen(nodes[id]),
        z,
      );
    }
    if (preview && nodes[preview.focus] && preview.focus !== this.selected)
      this.drawHopRoute(ctx, nodes, preview);
    if (this.mobile) {
      const gradient = ctx.createLinearGradient(0, h * 0.75, 0, h);
      gradient.addColorStop(0, '#09131800');
      gradient.addColorStop(1, '#091318ab');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, h * 0.75, w, h * 0.25);
    }
    if (this.drag?.preview?.beacon) {
      const p = this.drag.preview,
        [x, y] = this.screen(p);
      const text = this.actions.campLabel(p);
      const valid = !!text;
      ctx.save();
      ctx.font = 'bold 12px Manrope';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      const message = text || 'Outside camp';
      const width = ctx.measureText(message).width + 22;
      const cx = clamp(x, width / 2 + 6, w - width / 2 - 6),
        cy = clamp(y - 58, 22, h - 28);
      const color = valid ? gold : missed;
      path(
        ctx,
        [
          [x, y],
          [cx, cy],
        ],
        color,
        1.6,
      );
      dot(ctx, x, y, 9, '#111c25', color, 2);
      ctx.beginPath();
      ctx.roundRect(cx - width / 2, cy - 15, width, 30, 9);
      ctx.fillStyle = '#111c25';
      ctx.fill();
      ctx.fillStyle = color;
      ctx.fillText(message, cx, cy);
      ctx.restore();
    }
    this.scale();
    if (this.live) this.live.draw(this, true);
    else if (this.animation) this.drawReplay();
  }
  drawHopRoute(ctx, nodes, preview) {
    const { focus, depth } = preview,
      source = this.selected;
    const route = this.layers.links ? chain(preview, focus) : [];
    const xy = (i) => this.screen(nodes[i]);
    if (route.length) {
      path(ctx, route.map(xy), '#06131ef0', 6);
      for (let j = 1; j < route.length; j++) {
        const id = route[j],
          prev = xy(route[j - 1]),
          here = xy(id),
          tone = hopColor(j);
        path(ctx, [prev, here], tone, 3);
        const dx = here[0] - prev[0],
          dy = here[1] - prev[1];
        if (Math.hypot(dx, dy) > 48) {
          ctx.save();
          ctx.translate((here[0] + prev[0]) / 2, (here[1] + prev[1]) / 2);
          ctx.rotate(Math.atan2(dy, dx));
          const chevron = [
            [-4, -5],
            [2, 0],
            [-4, 5],
          ];
          path(ctx, chevron, '#06131e', 5);
          path(ctx, chevron, tone, 2.5);
          ctx.restore();
        }
      }
      dot(ctx, ...xy(source), 10, '#203a2e', lime, 2);
      dot(ctx, ...xy(source), 5, lime);
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 11px Manrope';
    for (const [index, id] of (route.length ? route.slice(1) : [focus]).entries()) {
      const [x, y] = xy(id),
        d = route.length ? index + 1 : depth[id],
        tone = hopColor(d, preview.trial.truncated),
        end = id === focus;
      if (nodes[id].beacon) {
        const r = end ? 13 : 9;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = '#0c1724';
        ctx.strokeStyle = gold;
        ctx.lineWidth = 2;
        ctx.fillRect(-r, -r, 2 * r, 2 * r);
        ctx.strokeRect(-r, -r, 2 * r, 2 * r);
        ctx.restore();
      }
      if (end) {
        glow(ctx, x, y, 26, tone);
        dot(ctx, x, y, 12, '#0c1724', '#fff', 1.8);
      }
      if (d < 0 && preview.trial.truncated) {
        ctx.fillStyle = tone;
        ctx.fillText('?', x, y + 0.4);
      } else if (d < 0) {
        path(
          ctx,
          [
            [x - 4, y - 4],
            [x + 4, y + 4],
          ],
          tone,
          2.6,
        );
        path(
          ctx,
          [
            [x - 4, y + 4],
            [x + 4, y - 4],
          ],
          tone,
          2.6,
        );
      } else {
        dot(ctx, x, y, end ? 9 : 8, tone, '#0c1724', 1.5);
        ctx.fillStyle = '#06131e';
        ctx.fillText(String(d), x, y + 0.4);
      }
    }
  }
  traffic(data, seconds) {
    if (!this.live) {
      if (this.animation) this.stop();
      const { cx, cy, zoom, minZoom, w, h } = this;
      this.beforeTraffic = { cx, cy, zoom, minZoom, w, h };
      this.drag = null;
      $('tip').hidden = true;
    }
    if (this.live?.load !== data.load || this.live?.frames !== data.frames) {
      this.live?.dispose();
      this.live = new TrafficLayer(data);
      this.live.grids = this.waveWindow;
      this.fit();
    }
    this.live.time = seconds;
    this.waveWindow?.seek(seconds, data.load.transmissions);
    if (!this.pending) this.live.draw(this);
  }
  stopTraffic() {
    if (!this.live) return;
    this.waveWindow?.stop();
    this.live.dispose();
    this.live = null;
    this.drag = null;
    const { cx, cy, zoom, minZoom, w, h } = this.beforeTraffic;
    if (w === this.w && h === this.h) Object.assign(this, { cx, cy, zoom, minZoom });
    else this.fit();
    this.effect.resetTransform();
    this.effect.clearRect(0, 0, this.overlay.width, this.overlay.height);
    this.redraw();
  }
  // The deck owns the clock. Only redraw the transparent event layer on
  // time changes. Zoom, pan and resize repaint both layers at the same time.
  seek(trial, fields, seconds, audience = this.audience) {
    if (this.live) this.stopTraffic();
    if (!this.animation || this.animation.trial !== trial || this.animation.fields !== fields) {
      this.animation?.dispose();
      this.animation = new PulseLayer(trial, fields);
      this.animation.grids = this.waveWindow;
      const ambient = fields?.ambient;
      if (ambient) {
        const layer = new PulseLayer(ambient, ambient.fields);
        layer.grids = this.waveWindow;
        for (const [from, color] of this.animation.colors) layer.colors.set(from, color);
        this.animation.background = layer;
      }
      this.redraw();
    }
    const pulse = this.animation;
    pulse.time = seconds;
    if (fields) this.waveWindow?.seek(seconds, trial.events, fields.ambient?.events, !!fields.raster);
    const sameAudience = pulse.audience === audience;
    if (!sameAudience) {
      pulse.audience = audience;
      pulse.targets = new Set(audience);
    }
    // Keep the deck clock running during channel waits. No pixels change
    // between events once the short receiver flashes have expired. Map
    // edits and viewport changes still force a draw through redraw().
    if (
      this.pending ||
      (!pulse.background && sameAudience && seconds >= pulse.idleFrom && seconds < pulse.idleUntil)
    )
      return;
    this.drawReplay();
  }
  // When paused on a transmission, incorporate arriving samples without
  // seeking the deck or repainting the fixed festival map.
  refreshField({ from, snapshot }) {
    if (this.pending) return;
    const layer = this.live ?? this.animation;
    if (!layer) return;
    const time = layer.time;
    const matches = (e) => e.from === from && e.snapshot === snapshot && e.t <= time && e.end > time;
    if (!layer.trial.events.some(matches) && !layer.background?.trial.events.some(matches)) return;
    if (this.live) this.live.draw(this, true);
    else this.drawReplay();
  }
  stop() {
    this.waveWindow?.stop();
    this.spotlight = -1;
    this.animation?.dispose();
    this.animation = null;
    this.effect.resetTransform();
    this.effect.clearRect(0, 0, this.overlay.width, this.overlay.height);
    this.redraw();
  }
  drawReplay() {
    const pulse = this.animation;
    const { trial, fields, time, targets } = pulse;
    const { events, forward, backward } = trial;
    const state = atTime(trial, time);
    const { nodes } = this.scene;
    const ctx = this.effect,
      z = this.zoom,
      source = this.selected;
    const sx = (x) => (x - this.cx) * z + this.w / 2;
    const sy = (y) => (y - this.cy) * z + this.h / 2;
    const ambient = fields?.ambient;
    const focused = ambient && targets.size > 0;
    const waypoint =
      ambient && this.c.move ? clamp(Math.round((trial.at + time) / 60), 0, 4) : state.snapshot;
    const positions = fields?.positions[waypoint] ?? fields?.positions[state.snapshot];
    pulse.positions = positions;
    // Reuse one projection per radio across links, markers and progress
    // rings. Reproject after seeking to another waypoint or panning.
    const projection = (pulse.projection ??= nodes.map(() => [0, 0]));
    if (
      pulse.xy !== positions ||
      pulse.z !== z ||
      pulse.cx !== this.cx ||
      pulse.cy !== this.cy ||
      pulse.w !== this.w ||
      pulse.h !== this.h
    ) {
      for (let i = 0; i < nodes.length; i++) {
        projection[i][0] = sx(positions ? positions[2 * i] : nodes[i].x);
        projection[i][1] = sy(positions ? positions[2 * i + 1] : nodes[i].y);
      }
      Object.assign(pulse, { xy: positions, z, cx: this.cx, cy: this.cy, w: this.w, h: this.h });
    }
    const screen = (i) => projection[i];
    // Radios keep walking. Draw each historical path and active emitter
    // at the waypoint that supplied the link budget for that packet.
    const screenAt = (i, snapshot) => {
      const xy = fields?.positions[snapshot];
      return xy && xy !== positions ? [sx(xy[2 * i]), sy(xy[2 * i + 1])] : screen(i);
    };
    const segmentAtSend = ({ from, to, tx }) => {
      const snapshot = events[tx].snapshot;
      return [screenAt(from, snapshot), screenAt(to, snapshot)];
    };
    ctx.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    ctx.fillStyle = '#040c1a57';
    ctx.fillRect(0, 0, this.w, this.h);
    const others = ambient?.active(time);
    if (others?.length) {
      ctx.save();
      ctx.globalAlpha = time < 0 ? 0.65 : 0.12;
      pulse.background.paint(ctx, others, time, sx(LOW), sy(LOW), (HIGH - LOW) * z, this.w, this.h);
      ctx.restore();
    }
    pulse.paint(ctx, state.active, time, sx(LOW), sy(LOW), (HIGH - LOW) * z, this.w, this.h);

    // A relay link appears only once the radio has actually started
    // forwarding. Destination paths appear after the final hop decodes.
    if (this.layers.links) {
      for (const e of state.relays) {
        // With many encrypted forwards, keep only the active relay links
        // and the actual delivery paths. Inspect any other copy by tapping.
        if (ambient && e.end <= time) continue;
        const snapshot = events[e.parentTx]?.snapshot;
        const a = screenAt(e.parent, snapshot),
          b = screenAt(e.from, snapshot);
        // Reject lines lying entirely outside the viewport, retaining
        // crossings with both endpoints offscreen.
        if (
          (a[0] < -2 && b[0] < -2) ||
          (a[0] > this.w + 2 && b[0] > this.w + 2) ||
          (a[1] < -2 && b[1] < -2) ||
          (a[1] > this.h + 2 && b[1] > this.h + 2)
        )
          continue;
        const color = e.end > time ? pulse.colors.get(e.from).hex : e.reply ? gold : blue;
        path(ctx, [a, b], color + (e.end > time ? 'ef' : '72'), e.end > time ? 2 : 1.2, [4, 4]);
      }
      const route = (id, ack = false) => {
        for (const leg of decodedPath(trial, id, time, ack)) {
          const segment = segmentAtSend(leg);
          path(ctx, segment, '#142331d9', 5);
          path(ctx, segment, ack ? gold : '#ffe7f1', 2.5, ack ? [5, 4] : []);
        }
      };
      for (const id of targets) route(id);
      if (backward) route(source, true);
    }

    const radius = clamp(1.6 + z, 2, 6);
    const onAir = (pulse.onAir ??= new Uint8Array(nodes.length));
    const recent = (pulse.recent ??= new Uint8Array(nodes.length));
    onAir.fill(0);
    recent.fill(0);
    for (const i of state.active) onAir[events[i].from] = 1;
    // The idle interval is half-open to match frame starts, completed
    // decodes and flash expiration exactly, even when scrubbing backwards.
    let idleFrom = state.active.length ? Infinity : -Infinity,
      idleUntil = Infinity;
    for (const e of events) {
      if (e.t > time) {
        idleUntil = Math.min(idleUntil, e.t);
        break;
      }
      if (e.end > time) continue;
      const expiry = e.end + 0.12;
      if (e.received.length && time < expiry) {
        for (const i of e.received) recent[i] = 1;
        idleFrom = Math.max(idleFrom, e.end);
        idleUntil = Math.min(idleUntil, expiry);
      } else idleFrom = Math.max(idleFrom, e.received.length ? expiry : e.end);
    }
    pulse.idleFrom = idleFrom;
    pulse.idleUntil = idleUntil;
    const colorAt = (i) => {
      if (transmitted(backward?.[i], events, time) || (i === source && decoded(backward?.[i], time)))
        return gold;
      if (transmitted(forward[i], events, time)) return i === source ? lime : blue;
      if (decoded(forward[i], time)) return lime;
      return state.done && !trial.truncated ? missed : waiting;
    };
    for (let i = 0; i < nodes.length; i++) {
      const [x, y] = screen(i);
      if (x < -25 || x > this.w + 25 || y < -25 || y > this.h + 25) continue;
      if (!this.layers.users && !nodes[i].beacon && !onAir[i] && !targets.has(i) && i !== source) continue;
      const quiet = focused && !onAir[i] && i !== source && !targets.has(i);
      const color = quiet ? '#b7cbdd85' : colorAt(i);
      // Preserve message state at festival zoom. Flash ACK receptions briefly,
      // keeping the fine amber outline visible when inspecting single radios.
      const ack = decoded(backward?.[i], time) && (z >= 1.25 || time < backward[i].at + 0.12);
      const r = quiet ? radius * 0.8 : radius + (recent[i] ? 1.4 : 0);
      if (nodes[i].beacon) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = '#23201c';
        ctx.fillRect(-5, -5, 10, 10);
        ctx.strokeStyle = gold;
        ctx.lineWidth = 1.6;
        ctx.strokeRect(-5, -5, 10, 10);
        ctx.restore();
      }
      dot(ctx, x, y, r, color, ack ? gold : '#061619d9', ack ? 1.4 : 0.95);
      if (z > 9) {
        ctx.textAlign = 'center';
        ctx.font = '800 11px Manrope';
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#081b25';
        ctx.strokeText('#' + (i + 1), x, y - 17);
        ctx.fillStyle = 'white';
        ctx.fillText('#' + (i + 1), x, y - 17);
      }
    }
    // Successful forwarders sit above the dense audience clusters.
    if (!focused && z < 1.25 && this.layers.users) {
      for (const e of state.relays) {
        dot(ctx, ...screen(e.from), radius + 0.9, e.reply ? gold : blue, '#0d2330', 1);
      }
    }
    if (others?.length) {
      ctx.save();
      ctx.globalAlpha = time < 0 ? 0.85 : 0.22;
      for (const i of others) {
        const { from, snapshot } = ambient.events[i];
        const xy = ambient.fields.positions[snapshot];
        const x = sx(xy[2 * from]),
          y = sy(xy[2 * from + 1]);
        const color = pulse.background.colors.get(from).hex;
        dot(ctx, x, y, time < 0 ? 6 : 4, time < 0 ? color : '#23323a', color, 1.4);
      }
      ctx.restore();
    }
    for (const id of [source, ...targets]) {
      if (!nodes[id]) continue;
      const [x, y] = screen(id),
        ring = id === source ? lime : targetPink;
      const color = colorAt(id);
      glow(ctx, x, y, 28, ring);
      dot(ctx, x, y, 10, '#0e1723', ring, 2.2);
      if (color === missed) {
        path(
          ctx,
          [
            [x - 4, y - 4],
            [x + 4, y + 4],
          ],
          color,
          2.4,
        );
        path(
          ctx,
          [
            [x - 4, y + 4],
            [x + 4, y - 4],
          ],
          color,
          2.4,
        );
      } else dot(ctx, x, y, 5.5, color);
    }
    this.missedMarkers = [];
    if (state.done && this.layers.users) {
      const ids = targets.size ? [...targets] : Array.from({ length: this.c.users }, (_, id) => id);
      this.missedMarkers = markMisses(
        ctx,
        ids.filter((id) => id !== source && colorAt(id) === missed),
        screen,
        z,
      );
    }
    if (this.spotlight >= 0 && nodes[this.spotlight]) {
      const id = this.spotlight;
      if (this.layers.links)
        for (const part of decodedPath(trial, id, time)) {
          const points = segmentAtSend(part);
          path(ctx, points, '#09161e', 5);
          path(ctx, points, '#e8fff1', 2.2);
        }
      dot(ctx, ...screen(id), 15, null, '#fff', 2);
    }
    // A small progress gauge stays anchored to each transmitting radio.
    for (const i of state.active) {
      const e = events[i],
        [x, y] = screenAt(e.from, e.snapshot);
      if (x < -32 || x > this.w + 32 || y < -32 || y > this.h + 32) continue;
      const color = pulse.colors.get(e.from).hex;
      const size = e.from === source || targets.has(e.from) ? 15 : 10;
      glow(ctx, x, y, 31, color);
      dot(ctx, x, y, size, null, '#0b171fa8', 3);
      ctx.beginPath();
      ctx.arc(x, y, size, -Math.PI / 2, (TAU * (time - e.t)) / (e.end - e.t) - Math.PI / 2);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.8;
      ctx.stroke();
      dot(ctx, x, y, 5, color, 'white', 1.6);
    }
    if (ambient) {
      ctx.save();
      ctx.font = '800 11px Manrope';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const labels = targets.size === 1 ? [source, ...targets] : [source];
      for (const id of labels) {
        const [x, y] = screen(id);
        if (x < 0 || y < 0 || x > this.w || y > this.h) continue;
        const you = id === source;
        const side = labels.length === 1 || screen(labels[+you])[1] >= y ? -1 : 1;
        const dy = (labels.length > 1 && screen(labels[+you])[1] === y ? (you ? -1 : 1) : side) * 28;
        const width = you ? 38 : 53;
        const left = clamp(x - width / 2, 3, this.w - width - 3);
        ctx.beginPath();
        ctx.roundRect(left, y + dy - 10, width, 20, 7);
        ctx.fillStyle = '#07141cf2';
        ctx.fill();
        ctx.fillStyle = you ? lime : targetPink;
        ctx.fillText(you ? 'You' : 'Friend', left + width / 2, y + dy);
      }
      ctx.restore();
    }
    // Preserve the measured path while dragging. The outlined preview
    // becomes a radio only after the drop and the new simulation.
    if (this.drag?.preview) {
      const { id, preview } = this.drag,
        point = this.screen(preview);
      const ring = id === source ? lime : targets.has(id) ? targetPink : preview.beacon ? gold : blue;
      path(ctx, [screen(id), point], '#15202c', 3);
      path(ctx, [screen(id), point], ring, 2, [4, 4]);
      glow(ctx, ...point, 22, ring);
      dot(ctx, ...point, 10, '#0e1723', ring, 2);
      dot(ctx, ...point, 4, '#fff');
    }
  }
  nearest(x, y, range, touch = false) {
    // A miss badge is painted over the other receivers in a dense crowd.
    // Its touch target must identify the missed radio under that badge.
    let badge,
      distance = Infinity;
    for (const mark of this.missedMarkers ?? []) {
      const d = Math.hypot(x - mark.x, y - mark.y);
      if (d <= (mark.count > 1 ? 10 : 8) && d < distance) {
        badge = mark.id;
        distance = d;
      }
    }
    if (badge != null && this.scene?.nodes[badge]) return badge;
    const positions = this.animation?.positions;
    // The participant rings sit on top of the crowd. A tap on a ring
    // should select that person even if a bystander is closer to the tap.
    if (this.animation?.fields?.ambient) {
      let hit = -1,
        nearest = touch ? 14 : 11;
      for (const i of [this.selected, ...this.animation.targets]) {
        const p = this.scene.nodes[i];
        if (!p) continue;
        const px = positions ? positions[2 * i] : p.x;
        const py = positions ? positions[2 * i + 1] : p.y;
        const d = Math.hypot(
          x - ((px - this.cx) * this.zoom + this.w / 2),
          y - ((py - this.cy) * this.zoom + this.h / 2),
        );
        if (d < nearest) {
          hit = i;
          nearest = d;
        }
      }
      if (hit >= 0) return hit;
    }
    let best = -1,
      beacon = -1,
      beaconDistance = 22,
      min = range;
    // Touch hit-testing can run while a replay is active. Avoid creating
    // hundreds of transient points, and reject distant radios before hypot.
    const nodes = this.scene?.nodes;
    for (let i = 0; i < nodes?.length; i++) {
      const p = nodes[i];
      const radius = touch && p.beacon ? Math.max(min, beaconDistance) : min;
      const px = positions ? positions[i * 2] : p.x;
      const dx = x - ((px - this.cx) * this.zoom + this.w / 2);
      if (Math.abs(dx) >= radius) continue;
      const py = positions ? positions[i * 2 + 1] : p.y;
      const dy = y - ((py - this.cy) * this.zoom + this.h / 2);
      if (Math.abs(dy) >= radius) continue;
      const d = Math.hypot(dx, dy);
      if (touch && p.beacon && d < beaconDistance) {
        beaconDistance = d;
        beacon = i;
      }
      if (d < min) {
        best = i;
        min = d;
      }
    }
    // A 44 px target for poles. Preserve precise taps on nearby handhelds.
    if (beacon >= 0 && (best < 0 || min > 7 || beaconDistance < min + 3)) return beacon;
    return best;
  }
  bind() {
    const el = this.canvas,
      pos = (e) => [e.clientX, e.clientY - el.getBoundingClientRect().top];
    const step = (f) => {
      if (!this.scene) return;
      const { left, top, bottom } = this.padding();
      this.zoomAt(f, (this.w + left) / 2, this.live ? (this.h + top - bottom) / 2 : this.h / 2 - 28);
    };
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
    // Pointer events handle taps and pinch gestures. A synthesized mouse
    // click can otherwise hit a dialog button opened under the finger.
    el.addEventListener(
      'touchstart',
      (e) => {
        if (e.cancelable) e.preventDefault();
      },
      { passive: false },
    );
    el.ondblclick = (e) => this.zoomAt(2.8, ...pos(e));
    el.onpointerdown = (e) => {
      if (!this.scene || this.actions.dismiss()) return;
      el.setPointerCapture(e.pointerId);
      const [x, y] = pos(e);
      this.pointers.set(e.pointerId, [x, y]);
      $('tip').hidden = true;
      if (this.pointers.size === 1) {
        // Traffic can already be open while the worker is preparing the first frame.
        const locked = this.live || document.body.classList.contains('monitoring');
        const touch = e.pointerType === 'touch';
        const id = locked ? -1 : this.nearest(x, y, touch ? 13 : 8, touch);
        const radio = this.scene.nodes[id];
        const beacon = radio?.beacon;
        const placing = this.actions.placement();
        const [px, py] = radio ? this.screen(radio) : [x, y];
        this.drag = {
          x,
          y,
          cx: this.cx,
          cy: this.cy,
          id,
          px,
          py,
          touch,
          moved: false,
          // A first gesture on a camp radio pans. Selection must precede
          // the drag even with a mouse. Explicit placement also selects it.
          allowed:
            !locked &&
            (placing !== -1
              ? id === placing
              : beacon
                ? this.actions.canDragBeacon(id)
                : !touch || this.zoom >= 1.4),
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
          const i = this.live ? -1 : this.nearest(x, y, 9);
          el.style.cursor = i >= 0 ? 'pointer' : 'grab';
          if (!this.live) this.actions.tip(i, x, e.clientY);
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
        if (!g.moved && Math.hypot(dx, dy) < (g.touch ? 8 : 5)) return;
        g.moved = true;
        if (g.id >= 0 && g.allowed)
          g.preview = { ...this.scene.nodes[g.id], ...this.point(g.px + dx, g.py + dy) };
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
      if (!this.live && g && this.pointers.size === 1) {
        if (g.moved && g.id >= 0 && g.allowed) {
          const [x, y] = pos(e);
          this.drag = null;
          this.actions.move(g.id, this.point(g.px + x - g.x, g.py + y - g.y));
        } else if (!g.moved) this.actions.choose(g.id, this.point(...pos(e)));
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
