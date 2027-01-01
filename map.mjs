import { linkTime, trialWalk } from './moving-links.mjs';
import { colorSignal, CoveragePreview } from './coverage-preview.mjs';
import { Backdrop } from './camera.mjs';
import { sensitivities } from './receivers.mjs';
import { heardInStep } from './steps.mjs';
import { boundary, drawBoundary } from './contour.mjs';
import { M, LOW, HIGH, W, clamp, roads, camps, distribution } from './scene.mjs';
import { drawStructures } from './structures.mjs';
import { drawPerimeter } from './perimeter.mjs';
import { drawSherwood } from './sherwood-art.mjs';
import { drawSideStages } from './side-stages.mjs';
import { drawEffortless } from './effortless.mjs';
import { drawLandmarks, drawMarket } from './visitor-art.mjs';
import { drawObservatoryRoof } from './forest-stages.mjs';
import { drawGuide, venueCamera } from './venue-guide.mjs';
import { createAreaLabels } from './area-labels.mjs';
import { Festival, drawFootways, drawGarden, drawNames } from './festival.mjs';
import { roundedRect } from './canvas.mjs';
import { canopyLayer } from './trees.mjs';
import { chain } from './preview.mjs';
import { hopColor as waveColor, decay, trailLength, beforeColor, currentColor } from './hops.mjs';
import { People, figureOpacity, figureSize, paintPopulation } from './people.mjs';
import { crowdAt, crowdEnd, rememberCrowd, TrafficLayer, WalkingLayer } from './traffic-layer.mjs';
import { trialEnd } from './forwarding.mjs';
import { atTime, decoded, decodedPath, transmitted } from './pulse.mjs';

const $ = (id) => document.getElementById(id);
const liveCrowd = live => live?.people?.length > 1 || live?.data?.recentCrowds?.length > 0;
const replayCrowd = pulse => !!pulse?.fields?.crowd && !pulse.overview?.guide;
const animatedPeople = map => !!map.crowdMotion || liveCrowd(map.live) || replayCrowd(map.animation);

// The RF log rounds to the nearest 5 s. The opening or closing fraction
// of an interval can have just one RF pose. Use the matching bodies for
// the missing endpoint without modifying the recorded radio positions.
function bodyPositions(pulse, segment, nodes, second) {
  const frame = segment?.people[(second - segment.start) / segment.step];
  if (!frame) return;
  const cache = pulse.bodyPositions ??= new WeakMap();
  if (cache.has(frame)) return cache.get(frame);
  const xy = new Float32Array(nodes.length * 2);
  for (let i = 0; i < nodes.length; i++) {
    const p = nodes[i], fixed = p.beacon || p.moved || p.person == null;
    xy[2 * i] = fixed ? p.x : frame[2 * p.person];
    xy[2 * i + 1] = fixed ? p.y : frame[2 * p.person + 1];
  }
  cache.set(frame, xy);
  return xy;
}

const TAU = 2 * Math.PI,
  blue = '#78e6ff',
  gold = '#ffbf57',
  lime = '#b6ff91',
  targetPink = '#ff9bcb',
  waiting = '#9bacb7',
  missed = '#ff9b8f';
const hopColor = (depth, truncated = false) =>
  depth < 0 ? (truncated ? waiting : '#ff8b84') : waveColor(Math.max(0, depth - 1));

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
    const z = g[i];
    if (kind === 'terrain') {
      const x = clamp((z - 208) / 30, 0, 1),
        shade = clamp((g[i - 1] - g[i + 1] + (g[i - W] - g[i + W])) * 22, -60, 60);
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
  return pixels(Math.sqrt(heat.length), (a, k, i) => colorSignal(a, k, heat[i] - threshold));
}
function population(people, colorAt, width, seed) {
  const im = raster(width);
  paintPopulation(im.getContext('2d'), people, width, { colorAt, seed });
  return im;
}
function relayBadge(ctx, x, y, event, color) {
  dot(ctx, x, y, 8, '#0a1822', color, 1.5);
  ctx.save();
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '850 11px Manrope';
  ctx.fillText(String(event.wave), x, y);
  ctx.restore();
}
// Drawing text on the visible canvas can force layout after every scrubber
// update. Cache only the artwork. The event, position and highlight are
// evaluated at the current playback time, even on a backwards seek.
function replayStamp(pulse, key, width, height, paint) {
  const stamps = pulse.stamps ??= new Map();
  if (!stamps.has(key)) {
    const image = document.createElement('canvas');
    image.width = width * 2;
    image.height = height * 2;
    const pen = image.getContext('2d');
    if (!pen) return null;
    pen.scale(2, 2);
    paint(pen);
    stamps.set(key, image);
  }
  return stamps.get(key);
}
function roleLabel(ctx, you, left, y, width) {
  ctx.beginPath();
  roundedRect(ctx, left, y - 10, width, 20, 7);
  ctx.fillStyle = '#07141cf2';
  ctx.fill();
  ctx.fillStyle = you ? lime : targetPink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 11px Manrope';
  ctx.fillText(you ? 'You' : 'Friend', left + width / 2, y);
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
// Keep the red marks above successful receivers. Anchor grouping to the
// map, so panning can't change which overlapping radio owns the tap.
function markMisses(ctx, ids, screen, { zoom, w, h, cx, cy }) {
  const cells = new Map();
  const size = zoom < 1.2 ? 20 : 11;
  const originX = w / 2 - cx * zoom,
    originY = h / 2 - cy * zoom;
  for (const id of ids) {
    const [x, y] = screen(id);
    if (x < -24 || y < -24 || x > w + 24 || y > h + 24) continue;
    const key = Math.floor((x - originX) / size) + ',' + Math.floor((y - originY) / size);
    if (!cells.has(key)) cells.set(key, { x, y, id });
  }
  ctx.save();
  // Keep clusters of misses legible without covering the venue.
  // Use the total so panning cannot resize the visible markers.
  const scale = ids.length > 12 ? clamp(zoom * 0.6 + 0.48, 0.63, 1) : 1;
  const arm = 2.4 * scale;
  for (const { x, y } of cells.values()) {
    dot(ctx, x, y, 7.5 * scale, '#341926', '#260f19', scale);
    dot(ctx, x, y, 6.4 * scale, '#782942', '#ff958a', 1.6 * scale);
    for (const dy of [-arm, arm])
      path(ctx, [[x - arm, y - dy], [x + arm, y + dy]], '#fff', 1.6 * scale);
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
  figures = new People();
  backdrop = new Backdrop();
  spotlight = -1;
  style = 'festival';
  friend = -1;
  audience = [];
  layers = {
    labels: true,
    users: true,
    camps: true,
    cars: true,
    structures: true,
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
    if (typeof ResizeObserver === 'function') new ResizeObserver(() => this.size()).observe(this.canvas);
    else {
      this.size();
      window.addEventListener('resize', () => this.size());
    }
    document.fonts?.ready?.then(() => this.redraw());
  }
  setSite(site) {
    this.site = site;
    this.canopy = this.terrain = this.lines = null;
    this.festival = new Festival(site);
    this.redraw();
    // Let the festival map paint before creating the two display rasters.
    // The radio worker already has the complete LiDAR and terrain samples.
    requestAnimationFrame(() => setTimeout(() => this.prepareLayers(site), 0));
  }
  async prepareLayers(site) {
    if (site !== this.site) return;
    // While the opening layout is loading, put independent artwork in
    // separate tasks. A scene arriving between tasks can draw immediately
    // and reuse anything ready. Never wait on these tasks to show a map.
    if (this.mobile && !this.scene) {
      const tasks = [
        () => this.layers.cars && this.parkingOverview(site.parking),
        () => this.style === 'festival' && this.festival.textureFor(this.ctx),
        () => this.style === 'festival' && this.layers.trees && this.festival.pines(),
      ];
      for (const prepare of tasks) {
        prepare();
        await new Promise(resolve => setTimeout(resolve, 0));
        if (site !== this.site) return;
        if (this.scene) break;
      }
    }
    let lines, canopy;
    try {
      lines = surface(site, 'lines');
      canopy = await canopyLayer(site);
    } catch (error) {
      // A browser can refuse an extra canvas under memory pressure. Keep
      // the base map usable and any contours that finished rendering.
      console.warn('Unable to draw terrain or canopy overlay', error);
    }
    // Publish both together. A result arriving while the canopy is
    // shading can keep using the same phone backdrop until it's ready.
    if (site !== this.site) return;
    this.lines = lines;
    this.canopy = canopy;
    this.redraw();
  }
  size() {
    const cvs = this.canvas;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const w = cvs.clientWidth,
      h = cvs.clientHeight;
    if (this.displayRatio === ratio && this.w === w && this.h === h) return;
    this.displayRatio = ratio;
    this.w = w;
    this.h = h;
    this.mobile = w <= 760;
    this.resizeBuffers(ratio);
    this.fit();
  }
  resizeBuffers(ratio, effectRatio = ratio) {
    this.ratio = ratio;
    this.effectRatio = effectRatio;
    for (const [canvas, scale] of [[this.canvas, ratio], [this.overlay, effectRatio]]) {
      const width = Math.round(this.w * scale), height = Math.round(this.h * scale);
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
    }
  }
  // Resize directly before drawing both layers, never between the two paints.
  moving(wheel = false) {
    const first = !this.gesturing;
    this.gesturing = true;
    if (first && this.deferWaves()) this.waveWindow?.stop();
    clearTimeout(this.settle);
    if (wheel) this.settle = setTimeout(() => this.settled(), 135);
  }
  deferWaves() {
    return this.mobile && this.gesturing &&
      (this.live || (this.animation?.scenario && this.animation.fields?.walking && !this.animation.overview?.guide));
  }
  settled() {
    if (!this.gesturing) return;
    const resume = this.deferWaves();
    this.gesturing = false;
    if (!this.backdrop.tile?.ratio) this.backdrop.release();
    clearTimeout(this.settle);
    // A paused view has no next clock tick to request its field.
    if (resume) {
      const pulse = this.animation;
      if (this.live) this.waveWindow?.seek(this.live.time, this.live.load.transmissions);
      else this.waveWindow?.seek(pulse.time, pulse.trial.events, !!pulse.fields.raster, pulse.overview?.inspect);
    }
    this.redraw();
  }
  setScene(scene, c, selected, reset) {
    const replace = scene !== this.scene;
    this.scene = scene;
    this.c = c;
    this.selected = selected;
    if (replace) this.cacheScene(scene);
    this.result = null;
    this.heat = this.coverage = null;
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
    // should reuse the same color-coded overview canvas.
    const colorKey = [first, middle, end, this.c.crowdSeed].join(',');
    // A moved wearer edits the base typed array in place. Compare the
    // coordinates themselves so that a drag cannot leave a stale dot.
    if (this.personCoords?.length === scene.people.length && this.colorKey === colorKey) {
      let i = 0;
      while (i < scene.people.length && this.personCoords[i] === scene.people[i]) i++;
      if (i === scene.people.length) return;
    }
    this.personCoords = scene.people.slice();
    this.colorKey = colorKey;
    this.peopleColor = (i) => (i < first || i >= end ? null : i < middle ? 0x85e9d6 : 0xffca6d);
    if (this.people) this.people.width = 0;
    this.people = null;
    this.peopleTiles = null;
    this.figures.dropTile();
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
  appendCoverage(patch) {
    if (this.heat || this.live) return;
    if (patch.completed === patch.indices.length) {
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      this.coverage = new CoveragePreview(patch.total, sensitivities(this.c, undefined, this.scene?.nodes).reference, reduce);
    }
    if (!this.coverage) return;
    this.coverage.append(patch, performance.now());
    if (this.showCoverage()) {
      // The first batch needs to separate the foreground from the land.
      if (this.sweep) this.requestEffects();
      else this.redraw();
    }
  }
  showCoverage() {
    return this.coverage && !this.live && !this.animation && !this.crowdMotion && !this.inbound &&
      !this.drag?.preview && this.signalVisible && this.view === 'signal';
  }
  // While the field grows, use a temporary middle layer. Land stays on
  // #map and the same cars, people, radios and labels that cover the
  // finished field stay on #waves. Only the field animates per batch.
  coverageForeground(now) {
    if (!this.showCoverage()) {
      if (this.sweep) {
        this.sweep.canvas.width = 0;
        this.sweep.canvas.remove();
        this.sweep = null;
        this.effect.resetTransform();
        this.effect.clearRect(0, 0, this.overlay.width, this.overlay.height);
      }
      return this.ctx;
    }
    const { w, h, ratio } = this;
    if (!this.sweep) {
      const canvas = document.createElement('canvas');
      canvas.id = 'signalSweep';
      canvas.setAttribute('aria-hidden', 'true');
      this.sweep = canvas.getContext('2d');
      if (!this.sweep) {
        // No spare canvas. Paint inline in the same order as the final grid.
        this.paintCoverage(this.ctx, now);
        return this.ctx;
      }
      this.overlay.before(canvas);
    }
    // Bound the extra buffer to 6 MiB, leaving text at full resolution.
    const canvas = this.sweep.canvas;
    const scale = Math.min(ratio, Math.sqrt(1572864 / (w * h)));
    const width = Math.floor(w * scale), height = Math.floor(h * scale);
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    this.sweep.setTransform(width / w, 0, 0, height / h, 0, 0);
    this.effect.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.effect.clearRect(0, 0, w, h);
    return this.effect;
  }
  setHeat(values) {
    if (values) {
      const threshold = sensitivities(this.c, undefined, this.scene?.nodes).reference;
      this.heat = signalSurface(values, threshold);
      this.boundary = boundary(values, threshold);
      // The worker can deliver the final patch and completed field in the
      // same frame. Let the last visible band finish its normal sweep.
      if (!this.showCoverage() || this.coverage.completed !== this.coverage.total ||
          !this.coverage.recent.length) this.coverage = null;
    }
    this.redraw();
  }
  // Keep the playable area above both the replay deck and the phone sheet.
  padding() {
    if (this.live) {
      // Landscape phones have a side panel. Reserve its width and
      // center the map in the space to its left, clear of the zoom buttons.
      if (innerHeight <= 520 && this.w > 500) {
        return { left: 54, right: $('live').getBoundingClientRect().width + 12, top: 10, bottom: 10 };
      }
      const bottom = Math.min($('live').getBoundingClientRect().height + 18, this.h - 100);
      const controls = $('legend').getBoundingClientRect().bottom;
      const top = Math.min(controls - this.overlay.getBoundingClientRect().top + 6, this.h - bottom - 72);
      return {
        left: this.mobile || innerHeight <= 520 ? 0 : $('panel').getBoundingClientRect().right,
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
    const { left, right = 0, top, bottom } = this.padding();
    const margin = this.mobile ? 25 : 63;
    const nodes = this.live ? this.live.frames.flat() : this.scene.nodes;
    const xs = nodes.map((p) => p.x),
      ys = nodes.map((p) => p.y);
    let l = Math.min(...xs, 240),
      r = Math.max(...xs, 1560),
      t = Math.min(...ys, 305),
      b = Math.max(...ys, 1315);
    const w = Math.max(120, this.w - left - right - margin * 2),
      h = Math.max(72, this.h - top - bottom);
    this.zoom = Math.min(w / (r - l), h / (b - t));
    this.cx = (l + r) / 2 - (left - right) / (2 * this.zoom);
    this.cy = (t + b) / 2 + (bottom - top) / (2 * this.zoom);
    this.minZoom = Math.min(this.zoom, 0.16);
    this.redraw();
  }
  focusVenue(place) {
    if (!this.scene || !this.w) return;
    if (place === 'site') return this.fit();
    Object.assign(this, venueCamera(place, this.w, this.h, this.padding()));
    this.redraw();
  }
  fitPair(trial, fields, end, route) {
    const ids = route ?? [this.selected, ...(this.audience.length ? this.audience : [this.friend])];
    const points = ids.map((i) => this.scene.nodes[i]).filter(Boolean);
    if (points.length < 2) return this.fit();
    const xs = points.map((p) => p.x),
      ys = points.map((p) => p.y);
    // Include the actual radio tree on first play. A relay can be well
    // outside the rectangle between two friends. Use each packet's own
    // snapshot so that earlier links stay visible while people walk.
    if (trial && fields) {
      const include = (id, snapshot) => {
        const xy = fields.positions[snapshot];
        if (!xy) return;
        xs.push(xy[id * 2]);
        ys.push(xy[id * 2 + 1]);
      };
      for (const e of trial.events) {
        if (e.t >= end) break;
        include(e.from, e.snapshot);
        if (e.end <= end) for (const id of e.received) include(id, e.snapshot);
      }
      if (this.c.move)
        for (const snapshot of Object.keys(fields.positions))
          if (snapshot <= Math.round((trial.at + end) / 60)) for (const id of ids) include(id, snapshot);
    }
    const l = Math.min(...xs),
      r = Math.max(...xs),
      t = Math.min(...ys),
      b = Math.max(...ys);
    const { left, top, bottom: reserved } = this.padding();
    const bottom = Math.min(
      this.h - top - 72,
      reserved + (this.c.probeText ? (this.c.hops > 3 ? 100 : 50) : 0),
    );
    // Keep friends and their tap targets to the left of the zoom controls.
    const right = trial ? 40 : 28;
    const margin = trial ? 17 : 47.5;
    // The first fit precedes the actual relay path. Keep the pair centred
    // without drawing a street-level crowd for just this loading frame.
    // The final fit (or any user zoom in the meantime) is unrestricted.
    const staging = this.mobile && !trial && !route && this.scene.festivalProgram &&
      this.c.move && this.c.setMotion === 'festival';
    this.zoom = Math.min(
      staging ? 0.6 : 9,
      Math.max(48, this.w - left - right - 2 * margin) / (r - l + 1),
      Math.max(48, this.h - top - bottom - 32) / (b - t + 1),
    );
    this.cx = (l + r) / 2 - (left - right) / (2 * this.zoom);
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
  foreground(ctx, { sx, sy, z, w, h }, opacity) {
    const showStructures = this.c.structures && this.layers.structures;
    if (this.c.venue2026 && this.layers.cars) {
      ctx.save();
      ctx.translate(sx(0), sy(0));
      ctx.scale(z, z);
      drawEffortless(ctx, { sx, sy, z, w, h });
      ctx.restore();
    }
    if (showStructures) {
      ctx.save();
      ctx.translate(sx(0), sy(0));
      ctx.scale(z, z);
      if (this.c.venue2026) drawMarket(ctx, { sx, sy, z, w, h }, false);
      drawStructures(ctx, z, { sx, sy, w, h, festival: this.style === 'festival' }, this.c.venue2026);
      if (this.c.venue2026) {
        drawMarket(ctx, { sx, sy, z, w, h }, true);
        drawSherwood(ctx, { sx, sy, z, w, h });
        drawSideStages(ctx, { sx, sy, z, w, h }, this.c.scene !== 'day');
      }
      ctx.restore();
    }
    if (this.c.venue2026) {
      ctx.save();
      ctx.translate(sx(0), sy(0));
      ctx.scale(z, z);
      if (this.style !== 'festival' || !this.layers.camps) drawGarden(ctx, { sx, sy, z, w, h });
      drawPerimeter(ctx, z, showStructures && z >= 0.85);
      ctx.restore();
    }
    if (this.layers.lines && this.lines?.width) {
      ctx.globalAlpha = opacity;
      const size = (HIGH - LOW) * z;
      ctx.drawImage(this.lines, sx(LOW), sy(LOW), size, size);
      ctx.globalAlpha = 1;
    }
  }
  draw(now) {
    if (!this.scene || !this.w || !this.cx) return;
    const detail = figureOpacity(this.zoom);
    // Neither the static nor the walking overview uses portrait sheets.
    // If a pinch ends before decode, don't redraw an unrelated overview.
    if (detail && this.layers.people && !this.figures.ready) {
      this.figures.load(() => {
        if (this.layers.people && figureOpacity(this.zoom)) this.redraw();
      });
    }
    const walkingReplay = this.animation?.scenario && this.animation.fields?.walking && !this.animation.overview?.guide;
    const animated = animatedPeople(this);
    const moving = animated || walkingReplay;
    // At overview scale, keep the same backing stores on touch and
    // release. Resizing either canvas clears all its pixels and state.
    const overview = this.mobile && this.style === 'festival' && !detail;
    const fitted = overview && moving;
    const ratio = this.gesturing && !overview ? 1 : this.displayRatio;
    const effectRatio = this.mobile && moving ? Math.min(ratio, 1.25) : ratio;
    if (ratio && (ratio !== this.ratio || effectRatio !== this.effectRatio)) this.resizeBuffers(ratio, effectRatio);
    this.readings?.layout();
    this.ctx.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    // During a phone drag these layers are fixed in world coordinates.
    // Cache them together: repeatedly redrawing parked vehicles, guide
    // labels and festival artwork stalls touch events even at overview zoom.
    // The moving crowd, radios and on-air frames stay on the live canvas.
    const walking = this.mobile && this.gesturing && (animated || (walkingReplay && !detail));
    // A static crowd from a previous story cannot reappear during a walk.
    const key = 'walking-' + this.style + (walkingReplay ? '-replay' : '') + (animated ? '-crowd' : '') +
      (fitted ? '-fit-' + this.view : '');
    if (!overview && this.backdrop?.tile?.ratio) this.backdrop.release();
    if ((fitted || walking) && this.backdrop.paint(this, key, (ctx, viewport) =>
      this.drawGeography(ctx, viewport.w, viewport.h, true, now, fitted), { native: !this.gesturing })) {
      if (fitted) {
        // Names, control exclusion zones and the bottom fade are relative
        // to the visible viewport, never to the larger cached picture.
        const { w, h, zoom: z, ctx } = this;
        const sx = x => (x - this.cx) * z + w / 2, sy = y => (y - this.cy) * z + h / 2;
        // Live station labels already follow the camera. Defer secondary
        // place names so measuring fonts cannot force a layout after
        // moving the station leaders on every touch event.
        if (this.layers.labels && !(this.live && this.gesturing)) {
          if (this.layers.camps) drawNames(ctx, { sx, sy, z, w, h, skip: this.readings?.names });
          this.guide(ctx, sx, sy, z, w, h, true, false, this.scene.nodes);
        }
        this.mobileFade(ctx, w, h);
        this.missedMarkers = [];
      }
    } else {
      this.drawGeography(this.ctx, this.w, this.h, false, now);
    }
    this.scale();
    this.paintEffects(now);
  }
  guide(ctx, sx, sy, z, w, h, festival, preview, nodes) {
    drawGuide(ctx, {
      sx, sy, z, w, h, mobile: this.mobile, festival, live: !!this.live,
      showStructures: this.c.structures && this.layers.structures,
      showTrees: this.layers.trees,
      edition: this.c.venue2026, context: this.layers.camps,
      preview: !!preview, selected: this.signalVisible && nodes[this.selected] && this.screen(nodes[this.selected]),
    });
  }
  mobileFade(ctx, w, h) {
    const gradient = ctx.createLinearGradient(0, h * 0.75, 0, h);
    gradient.addColorStop(0, '#09131800');
    gradient.addColorStop(1, '#091318ab');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, h * 0.75, w, h * 0.25);
  }
  parkingOverview(parking) {
    const width = this.mobile ? W : 2 * W;
    if (this.parking === parking && this.mini?.width === width) return this.mini;
    if (this.mini) this.mini.width = 0;
    const image = raster(width);
    const mini = image.getContext('2d');
    mini.scale(width / (2 * W), width / (2 * W));
    parking.draw(mini, {
      overview: true,
      sx: x => x - LOW, sy: y => y - LOW,
      z: 1, w: 2 * W, h: 2 * W,
    });
    this.parking = parking;
    this.mini = image;
    return image;
  }
  drawGeography(ctx, w, h, padded, now, deferLabels = false) {
    const dynamic = this.animation || this.live || this.crowdMotion;
    const view = this.live ? 'traffic' : this.view;
    const preview =
      !dynamic && view === 'signal' && !this.drag?.preview && this.preview?.depth[this.selected] === 0
        ? this.preview
        : null;
    const inbound = !dynamic && this.inbound;
    const z = this.zoom;
    const sx = (x) => (x - this.cx) * z + w / 2,
      sy = (y) => (y - this.cy) * z + h / 2;
    const pt = (p) => [sx(p[0]), sy(p[1])],
      nodes = this.drag?.preview ? this.scene.nodes.slice() : this.scene.nodes;
    if (this.drag?.preview) nodes[this.drag.id] = this.drag.preview;
    const visible = (x, y, r = 50) => x >= -r && x <= w + r && y >= -r && y <= h + r;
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
      const land = (g, viewport) => {
        const { w, h } = viewport;
        this.festival.draw(g, { ...viewport, venue2026: this.c.venue2026, stageRoofs: this.c.structures, canopy: view === 'terrain' ? null : canopy });
        if (view === 'terrain') {
          g.fillStyle = '#0b191eb0';
          g.fillRect(0, 0, w, h);
        } else this.foreground(g, viewport, 0.16);
      };
      // On a stationary phone map the initial view, coverage sweep and
      // final result share native-resolution land. Keep changing data,
      // labels and markers outside the cache. Reuse the gesture buffer.
      // Paint the provisional land directly while the canopy is loading.
      // The survey would invalidate a padded copy almost immediately.
      const native = this.mobile && !this.gesturing && !figureOpacity(z) && (!this.layers.trees || !!canopy);
      if (padded || (!native && !this.gesturing) ||
          !this.backdrop.paint(this, view, land, { native, landOnly: true }))
        land(ctx, { sx, sy, z, w, h, layers: this.layers, gesturing: padded });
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

    if (!festival && this.layers.camps) {
      ctx.save();
      ctx.translate(sx(0), sy(0));
      ctx.scale(z, z);
      drawFootways(ctx, z, true, this.c.venue2026 && { sx, sy, z, w, h });
      ctx.restore();
    }
    if (!festival || view === 'terrain')
      this.foreground(ctx, { sx, sy, z, w, h }, view === 'terrain' ? 0.9 : 0.46);
    if (view === 'signal' && !dynamic && !inbound && this.signalVisible && this.heat && !this.coverage && !this.drag?.preview) {
      tile(this.heat);
      drawBoundary(ctx, this.boundary, sx(LOW), sy(LOW), ((HIGH - LOW) * z) / this.heat.width);
    }
    const walking = animatedPeople(this);
    if (view === 'crowd' && !walking) tile((this.cloud ??= this.crowdRaster(this.scene)));
    if (!padded) ctx = this.coverageForeground(now);
    if (!festival && this.layers.camps) {
      for (const [, l, t, r, b] of camps) {
        ctx.strokeStyle = '#edcf925e';
        ctx.lineWidth = 1;
        ctx.fillStyle = '#f3c15a10';
        ctx.fillRect(sx(l), sy(t), (r - l) * z, (b - t) * z);
        ctx.strokeRect(sx(l), sy(t), (r - l) * z, (b - t) * z);
      }
      for (const line of roads) path(ctx, line.map(pt), '#f8e6b455', clamp(2.5 * z, 1, 5));
    }
    // Keep one small parking overview on phones. Rebuilding the full lot
    // during a zoom competes with the crowd layer. At street zoom the
    // actual vehicles are drawn directly at their full resolution.
    if (this.layers.cars) {
      const parking = this.site.parking;
      if (z < 1.4) tile(this.parkingOverview(parking), clamp((1.4 - z) * 1.3, 0, 1));
      parking.draw(ctx, { sx, sy, z, w, h, gesturing: this.gesturing });
    }
    if (this.mini && (!this.layers.cars || (z >= 1.4 && !this.mobile))) {
      this.mini.width = 0;
      this.mini = null;
    }
    if (!this.layers.people) {
      this.figures.release();
      if (this.people) this.people.width = 0;
      this.people = null;
    } else if (walking) {
      this.figures.dropTile();
    } else {
      // One overview per layout. Crossing back and forth while pinching
      // must never reallocate the raster or redraw all 50,000 points.
      const detail = figureOpacity(z);
      if (detail < 1) {
        this.people ??= population(this.scene.people, this.peopleColor, this.mobile ? 1260 : 1680, this.c.crowdSeed);
        tile(this.people, (view === 'crowd' ? 1 : 0.86) * (1 - detail));
      }
      if (detail > 0) {
        if (!this.peopleTiles) this.indexPeople(this.scene);
        ctx.globalAlpha = detail;
        this.figures.stationary(this, ctx);
        ctx.globalAlpha = 1;
      } else if (z < 3) this.figures.release();
    }
    // People pass underneath the sun arch and willow. Keep the landmarks
    // above the crowd, with radio markers and selectable paths on top.
    if (this.c.venue2026 && (z >= 0.52 || (festival && this.layers.trees))) {
      ctx.save();
      ctx.translate(sx(0), sy(0));
      ctx.scale(z, z);
      if (view === 'crowd' || (view === 'signal' && this.signalVisible)) ctx.globalAlpha = 0.64;
      if (z >= 0.52 && this.c.structures && this.layers.structures) drawObservatoryRoof(ctx, { sx, sy, z, w, h });
      drawLandmarks(ctx, { sx, sy, z, w, h }, this.c.structures && this.layers.structures, festival && this.layers.trees);
      ctx.restore();
    }
    if (deferLabels) return;
    // Until the packet model returns, the selected endpoints are just
    // markers. A line must identify an actual simulated reception.
    if (festival && this.layers.labels && this.layers.camps && z <= 23)
      drawNames(ctx, { sx, sy, z, w, h, skip: this.readings?.names });
    if (!festival && this.layers.labels) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      for (const [x, y, text] of areaLabels) {
        if (
          this.readings?.names.has(text) ||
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
      const portraits = this.layers.people && z >= 36;
      const badgeOffset = portraits ? Math.min(h * 0.32, figureSize(z, 0) * 0.5 + 9) : 16;
      for (let i = 0; i < nodes.length; i++) {
        const p = nodes[i],
          tone = inbound
            ? inbound.color(i)
            : preview
              ? hopColor(preview.depth[i], preview.trial.truncated)
              : blue,
          [x, y] = this.screen(p);
        if (!visible(x, y)) continue;
        if (
          !this.layers.users &&
          !this.actions.selectingReceiver?.() &&
          !inbound &&
          !p.beacon &&
          i !== this.selected
        )
          continue;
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
          const r =
            inbound && !inbound.members.has(i)
              ? 1.25
              : inbound || preview
                ? clamp(2 + z, 2.45, 6)
                : clamp(1.4 + z * 1.15, 1.8, 6);
          if (portraits) {
            // Leave the face and clothes visible. The center pip stays at
            // the exact radio coordinate for all layer and link modes.
            dot(ctx, x, y, 3.5, tone, '#061622', 1.2);
          } else {
            if (z > 1.7) glow(ctx, x, y, 10, tone);
            dot(ctx, x, y, r, tone, preview ? '#061622ed' : '#072a3dc0', 0.9);
          }
          if (z > 9) {
            ctx.textAlign = 'center';
            ctx.font = '800 11px Manrope';
            ctx.lineWidth = 3;
            ctx.strokeStyle = '#081b25';
            ctx.strokeText('#' + (i + 1), x, y - badgeOffset);
            ctx.fillStyle = 'white';
            ctx.fillText('#' + (i + 1), x, y - badgeOffset);
          }
        }
      }
      const audience =
        !this.signalVisible || inbound ? [] : this.audience.length ? this.audience : [this.friend];
      for (const id of audience) {
        if (!nodes[id]) continue;
        const [x, y] = this.screen(nodes[id]);
        if (portraits && !nodes[id].beacon) {
          dot(ctx, x, y, badgeOffset - 8, null, '#ff9bcb', 2.5);
          continue;
        }
        glow(ctx, x, y, 33, '#ff8dc5');
        dot(ctx, x, y, 17, '#f15fa533', '#ff9bcb', 1.5);
        dot(ctx, x, y, 10, '#3c1f35', '#ff9bcb', 2);
        dot(ctx, x, y, 5, preview ? hopColor(preview.depth[id], preview.trial.truncated) : '#ffb9dc');
      }
      if (this.signalVisible) {
        const [tx, ty] = this.screen(nodes[this.selected]);
        const accent = inbound ? targetPink : lime;
        if (portraits && !nodes[this.selected].beacon) {
          dot(ctx, tx, ty, badgeOffset - 8, null, '#061622c0', 5);
          dot(ctx, tx, ty, badgeOffset - 8, null, accent, 2.5);
          dot(ctx, tx, ty, 3.5, accent, '#061622', 1.25);
        } else {
          glow(ctx, tx, ty, 36, accent);
          dot(ctx, tx, ty, 19, accent + '20', accent + 'ad', 1.3);
          dot(ctx, tx, ty, 10, '#16222b', accent, 2);
          dot(ctx, tx, ty, 5, accent);
        }
      }
      if (!preview && this.target >= 0 && nodes[this.target])
        dot(ctx, ...this.screen(nodes[this.target]), 10, null, '#fff', 2);
    }
    if (this.layers.labels) {
      this.guide(ctx, sx, sy, z, w, h, festival, preview, nodes);
      const camper = !this.live && !this.crowdMotion && this.c.scene === 'solo' && nodes.find(node => node.camper);
      if (camper?.name === 'Camp AC' && !this.animation?.scenario) {
        const [x, y] = this.screen(camper);
        if (visible(x, y)) {
          const cx = clamp(x + 48, 46, w - 46);
          path(ctx, [[x, y], [cx, y - 27]], blue, 1.3);
          ctx.save();
          ctx.font = '800 12px Manrope';
          ctx.textAlign = 'center';
          ctx.lineWidth = 4;
          ctx.strokeStyle = '#10252a';
          ctx.fillStyle = blue;
          ctx.strokeText('Lone camper', cx, y - 27);
          ctx.fillText('Lone camper', cx, y - 27);
          ctx.restore();
        }
      }
    }

    this.missedMarkers = [];
    if (preview && !preview.trial.truncated && this.layers.users) {
      const ids = this.audience.length ? this.audience : Array.from({ length: this.c.users }, (_, id) => id);
      this.missedMarkers = markMisses(
        ctx,
        ids.filter((id) => preview.depth[id] < 0),
        (id) => this.screen(nodes[id]),
        this,
      );
    }
    if (inbound) {
      const missedIds = [...inbound.members].filter((id) => inbound.rows[id]?.delivered === false);
      if (missedIds.length <= 12 || z > 1.2)
        this.missedMarkers = markMisses(ctx, missedIds, (id) => this.screen(nodes[id]), this);
      if (inbound.members.size <= 10) {
        for (const id of inbound.members)
          dot(ctx, ...this.screen(nodes[id]), 8, null, inbound.color(id), 1.8);
      }
      if (inbound.focus >= 0) {
        const from = inbound.focus;
        const route = inbound.rows[from]?.path;
        if (route?.length && this.layers.links) this.drawHopRoute(ctx, nodes, null, route);
        else dot(ctx, ...this.screen(nodes[from]), 12, null, '#fff', 1.8);
      }
    }
    if (preview && nodes[preview.focus] && preview.focus !== this.selected)
      this.drawHopRoute(ctx, nodes, preview);
    if (this.mobile) this.mobileFade(ctx, w, h);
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
      roundedRect(ctx, cx - width / 2, cy - 15, width, 30, 9);
      ctx.fillStyle = '#111c25';
      ctx.fill();
      ctx.fillStyle = color;
      ctx.fillText(message, cx, cy);
      ctx.restore();
    }
  }
  // RF grids can arrive several times within a display frame. A pending
  // map paint, clock tick or seek already picks up the latest samples.
  requestEffects() {
    if (this.pending) return;
    this.effectsDirty = true;
    if (!this.effectFrame) this.effectFrame = requestAnimationFrame((now) => {
      this.effectFrame = 0;
      if (!this.pending && this.effectsDirty) this.paintEffects(now);
    });
  }
  paintEffects(now, force = true) {
    this.effectsDirty = false;
    if (this.live) this.live.draw(this, force);
    else if (this.animation) this.drawReplay();
    else if (this.crowdMotion) this.crowdMotion.draw(this);
    else if (this.sweep && this.showCoverage()) {
      this.sweep.clearRect(0, 0, this.w, this.h);
      this.paintCoverage(this.sweep, now);
    }
  }
  paintCoverage(ctx, now) {
    const z = this.zoom;
    this.coverage.draw(ctx, (LOW - this.cx) * z + this.w / 2,
      (LOW - this.cy) * z + this.h / 2, (HIGH - LOW) * z, now ?? performance.now());
    if (this.coverage.recent.length) {
      if (this.sweep) this.requestEffects();
      else this.redraw();
    } else if (this.heat) {
      this.coverage = null;
      this.redraw();
    }
  }
  drawHopRoute(ctx, nodes, preview, incoming) {
    const focus = incoming?.at(-1) ?? preview.focus;
    const source = incoming?.[0] ?? this.selected;
    const route = incoming ?? (this.layers.links ? chain(preview, focus) : []);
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
        d = route.length ? index + 1 : preview.depth[id],
        tone = incoming && id === focus ? targetPink : hopColor(d, preview?.trial.truncated),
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
      if (d < 0 && preview?.trial.truncated) {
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
  // The Crowd viewer owns the clock. Keep its camera and drawing layer
  // separate from Live's radio session, queue meters and station labels.
  showCrowdMotion(segment, walk) {
    if (!this.crowdMotion) {
      this.drag = null;
      $('tip').hidden = true;
      this.crowdMotion = new WalkingLayer({ events: [] });
      this.redraw();
    }
    this.crowdMotion.segment = segment;
    this.crowdMotion.walk = walk;
    if (!this.pending) this.requestEffects();
  }
  stopCrowdMotion() {
    if (!this.crowdMotion) return;
    this.crowdMotion.dispose();
    this.crowdMotion = null;
    if (!this.live && !this.animation) {
      this.effect.resetTransform();
      this.effect.clearRect(0, 0, this.overlay.width, this.overlay.height);
    }
    this.redraw();
  }
  traffic(data, seconds, selected) {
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
      this.readings?.destroy();
      this.readings = createAreaLabels(this, data.load, data.select, data.inspect);
      this.live.grids = this.waveWindow;
      this.fit();
    }
    this.readings.update(selected);
    this.live.time = seconds;
    this.live.walk = data.motionAt?.(seconds) ?? seconds;
    // Pointer events and clock ticks can land in the same frame. The
    // pending camera paint already uses the latest time and positions.
    if (this.deferWaves()) return this.requestEffects();
    this.waveWindow?.seek(seconds, data.load.transmissions);
    if (!this.pending) this.paintEffects(undefined, !!this.effectsDirty);
  }
  stopTraffic() {
    if (!this.live) return;
    this.waveWindow?.stop();
    this.live.dispose();
    this.readings.destroy();
    this.live = this.readings = null;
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
  seek(
    trial,
    fields,
    seconds,
    audience = this.audience,
    scenario = false,
    overview = null,
    settle = overview?.settle ?? 0,
  ) {
    if (this.live) this.stopTraffic();
    if (
      !this.animation ||
      this.animation.trial !== trial ||
      this.animation.fields !== fields ||
      this.animation.scenario !== scenario
    ) {
      const recent = this.animation?.trial === trial ? this.animation.recentCrowds : undefined;
      this.animation?.dispose();
      this.animation = new WalkingLayer(trial, fields);
      this.animation.recentCrowds = recent;
      this.animation.grids = this.waveWindow;
      this.animation.scenario = scenario;
      this.redraw();
    }
    const pulse = this.animation;
    const changed =
      pulse.overview !== overview || pulse.highlight !== overview?.highlight || pulse.settle !== settle;
    if (fields?.crowd && !!pulse.overview?.guide !== !!overview?.guide) this.redraw();
    pulse.overview = overview;
    pulse.highlight = overview?.highlight;
    pulse.settle = settle;
    pulse.time = seconds;
    const defer = this.deferWaves();
    if (fields && !defer) this.waveWindow?.seek(seconds, trial.events, !!fields.raster, overview?.inspect);
    const sameAudience = pulse.audience === audience;
    if (!sameAudience) {
      pulse.audience = audience;
      pulse.targets = new Set(audience);
    }
    // Keep the deck clock running during channel waits. No pixels change
    // between events once the short receiver flashes have expired. Map
    // edits and viewport changes still force a draw through redraw().
    if (this.pending || (!changed && sameAudience && seconds >= pulse.idleFrom && seconds < pulse.idleUntil))
      return;
    if (defer) this.requestEffects();
    else this.paintEffects();
  }
  // When paused on a transmission, incorporate arriving samples without
  // seeking the deck or repainting the fixed festival map.
  refreshField({ from, snapshot }) {
    if (this.pending || this.deferWaves()) return;
    const layer = this.live ?? this.animation;
    if (!layer) return;
    const time = layer.time;
    const matches = (e) => e.from === from && e.snapshot === snapshot && e.t <= time && e.end > time;
    const events = layer.trial.events;
    // The live layer already indexes active sends by second. A new RF
    // sample needn't rescan thousands of old transmissions in a timed run.
    if (layer.air ? !layer.air(time).some(i => matches(events[i])) : !events.some(matches)) return;
    this.requestEffects();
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
  // Render one depth of the packet log. Other depths remain visible as
  // context without competing with this step’s active transmissions.
  drawStep(pulse, screen, screenAt, sx, sy) {
    const ctx = this.effect,
      z = this.zoom;
    const { overview, trial, targets } = pulse;
    const { model, index: h, done, active, trails, time, step } = overview.guide;
    const { nodes } = this.scene;
    const { depth, steps } = model;
    const source = this.selected;
    const heard = (id) => heardInStep(overview.guide, id);

    this.missedMarkers = [];
    pulse.idleFrom = Infinity;
    const recentSignal = (pulse.recent ??= new Float32Array(nodes.length));
    recentSignal.fill(0);
    if (!done) {
      pulse.paint(ctx, active, time, sx(LOW), sy(LOW), (HIGH - LOW) * z, this.w, this.h, trails);
      for (const trail of trails)
        for (const id of trial.events[trail.index].received)
          recentSignal[id] = Math.max(recentSignal[id], trail.level);
    }
    const upcoming = done && h >= 0 && h < model.lastHop ? steps[h + 1] : undefined;
    const branches = new Set();
    const drawBranch = (i) => {
      const e = trial.events[i];
      if (!e || e.parentTx < 0 || branches.has(i)) return;
      const parent = trial.events[e.parentTx];
      if (!parent) return;
      branches.add(i);
      drawBranch(e.parentTx);
      const segment = [screenAt(parent.from, parent), screenAt(e.from, parent)];
      path(ctx, segment, waveColor(parent.wave) + (e.wave < h ? '3f' : '9b'), 1.55);
    };
    if (this.layers.links) {
      for (let j = 1; j <= h; j++)
        for (const i of steps[j].packets) if (j < h || trial.events[i].t <= time) drawBranch(i);
      // Include every first decode. Keep these links subtle under the
      // active transmitters and the highlighted recipient path.
      for (let j = 0; j <= h; j++) {
        for (const i of steps[j].packets) {
          const e = trial.events[i];
          if (e.end > model.limit || (j === h && !overview.guide.revealed)) continue;
          const a = screenAt(e.from, e);
          for (const id of e.received) {
            const color = waveColor(e.wave);
            path(ctx, [a, screenAt(id, e)], color + (j < h ? '20' : '48'), 1);
          }
        }
      }
      for (const id of targets)
        if (heard(id)) {
          for (const leg of decodedPath(trial, id, Infinity)) {
            const at = trial.events[leg.tx];
            const a = screenAt(leg.from, at),
              b = screenAt(leg.to, at);
            path(ctx, [a, b], '#06121f', 4);
            path(ctx, [a, b], targetPink, 2);
          }
        }
    }
    const compare = done && h >= 0 && overview.comparison?.byHop;
    const finished = done && h >= 0 && h >= model.lastHop && !trial.truncated;
    const misses = [];
    for (let i = 0; i < nodes.length; i++) {
      if (i === source || targets.has(i)) continue;
      const [x, y] = screen(i);
      if (x < -16 || y < -16 || x > this.w + 16 || y > this.h + 16) continue;
      const beacon = nodes[i].beacon;
      if (!beacon && !this.layers.users) continue;
      const got = heard(i),
        recent = got && depth[i] === h;
      const missedBroadcast = finished && !targets.size && !beacon && !got;
      if (missedBroadcast) misses.push(i);
      const chosen = upcoming?.senders.has(i);
      const before = compare && compare.matched[i];
      if (compare && before != null && before <= Math.min(h, model.lastHop) !== got)
        dot(ctx, x, y, 4, null, got ? currentColor : beforeColor, 1.2);
      if (beacon) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(Math.PI / 4);
        ctx.strokeStyle = gold;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(-4.5, -4.5, 9, 9);
        ctx.restore();
      }
      const bright = recentSignal[i];
      const color =
        step?.ack && bright ? gold : got ? waveColor(depth[i]) : missedBroadcast ? missed : '#c3daee';
      const radius = clamp(1 + z, 1.2, 4.5);
      if (bright) dot(ctx, x, y, radius + 3 * bright, color + '40');
      ctx.globalAlpha = chosen ? 1 : recent ? 0.5 + 0.46 * bright : got ? 0.32 : missedBroadcast ? 0.8 : 0.15;
      dot(ctx, x, y, radius + (recent || missedBroadcast ? 0.55 : 0) + bright, color);
      ctx.globalAlpha = 1;
    }
    ctx.globalAlpha = 1;
    if (misses.length && (misses.length <= 12 || z > 1.2))
      this.missedMarkers = markMisses(ctx, misses, screen, this);
    // Mark every upcoming sender, then draw each concurrent TX in full.
    for (const id of upcoming?.senders ?? []) {
      if (id === source || targets.has(id)) continue;
      const [x, y] = screen(id);
      dot(ctx, x, y, 3.5, '#102029', waveColor(h + 1), 1.2);
    }
    for (const i of active) {
      const event = trial.events[i];
      if (event.from === source || targets.has(event.from)) continue;
      const [x, y] = screenAt(event.from, event);
      const color = waveColor(event.wave);
      ctx.globalAlpha = 1;
      glow(ctx, x, y, 22, color);
      if (event.wave) relayBadge(ctx, x, y, event, color);
      else dot(ctx, x, y, 5, color, 'white', 1.6);
      ctx.globalAlpha = 1;
    }
    for (const id of [source, ...targets]) {
      if (!nodes[id]) continue;
      const [x, y] = screen(id),
        you = id === source;
      const ring = you ? lime : targetPink;
      const lost = !you && !heard(id) && finished;
      glow(ctx, x, y, 24, ring);
      dot(ctx, x, y, 10, '#0d1721', ring, 2.1);
      if (lost) {
        for (const dy of [-3.5, 3.5])
          path(
            ctx,
            [
              [x - 3.5, y - dy],
              [x + 3.5, y + dy],
            ],
            missed,
            2,
          );
      } else dot(ctx, x, y, 5.6, you || heard(id) ? lime : waiting);
      if (you || targets.size === 1) {
        const title = you ? 'You' : nodes[id].camper ? 'Lone camper' : 'Friend';
        const w = title === 'Lone camper' ? 92 : you ? 40 : 54;
        const left = clamp(x - w / 2, 4, this.w - w - 4);
        const top = y + (you ? -37 : 15);
        ctx.save();
        ctx.fillStyle = '#0a1620ed';
        ctx.beginPath();
        roundedRect(ctx, left, top, w, 20, 6);
        ctx.fill();
        ctx.font = '800 11px Manrope';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = ring;
        ctx.fillText(title, left + w / 2, top + 10);
        ctx.restore();
      }
    }
    // Keep on-air indicators visible outside the larger endpoint badges,
    // including the recipient sending an ACK and a friend forwarding a copy.
    for (const i of active) {
      const event = trial.events[i];
      if (event.from === source || targets.has(event.from)) {
        const [x, y] = screenAt(event.from, event);
        const color = waveColor(event.wave);
        if (event.wave) relayBadge(ctx, x, y, event, color);
        else dot(ctx, x, y, 14, null, color, 2.5);
      }
    }
    if (this.spotlight >= 0 && nodes[this.spotlight])
      dot(ctx, ...screen(this.spotlight), 15, null, '#fff', 2);
  }
  // A seek can jump past a whole chunk before the worker replies. Retain
  // a bounded set of neighbours and redraw a paused frame when it arrives.
  acceptReplayCrowd(trial, segment) {
    const pulse = this.animation;
    if (!pulse || pulse.trial !== trial || !pulse.fields?.crowd) return;
    rememberCrowd(pulse.recentCrowds ??= [], segment);
    const walk = trialWalk(trial, pulse.time);
    if (pulse.requestedCrowd >= segment.start && pulse.requestedCrowd < crowdEnd(segment))
      pulse.requestedCrowd = undefined;
    if (walk >= segment.start && walk <= crowdEnd(segment)) this.requestEffects();
  }
  crowdSegment(walk) {
    const pulse = this.animation, { trial, fields, time } = pulse;
    const opening = fields.crowd;
    const segment = crowdAt(pulse.recentCrowds, walk) ??
      (walk >= opening.start && walk <= crowdEnd(opening) ? opening : undefined);
    const end = segment ? Math.min(crowdEnd(segment), trial.walkCycle || Infinity) : walk;
    const left = end - walk;
    // A saved opening may need a cold itinerary compilation. Prefetch
    // its successor immediately if the trial continues past the opening.
    const early = segment === opening || left <= segment?.step;
    if (!segment || (early && time + left < trialEnd(trial))) {
      let next = segment ? end : Math.floor(walk / opening.step) * opening.step;
      if (trial.walkCycle) next %= trial.walkCycle;
      const covered = (next >= opening.start && next < crowdEnd(opening)) ||
        crowdAt(pulse.recentCrowds, next, false);
      if (!covered && pulse.requestedCrowd !== next) {
        pulse.requestedCrowd = next;
        this.actions?.requestCrowd?.(trial, next);
      }
    }
    return segment;
  }
  drawReplay() {
    const pulse = this.animation;
    const { trial, fields, time, targets } = pulse;
    const { events, forward, backward } = trial;
    const state = pulse.overview?.guide
      ? { snapshot: pulse.overview.guide.snapshot ?? trial.snapshot }
      : atTime(trial, time);
    const { overview } = pulse;
    if (overview && !overview.guide && time >= overview.duration) {
      state.done = true;
      state.active = [];
    }
    const highlight = overview?.highlight ?? -1;
    const comparison = highlight < 0 ? overview?.comparison : null;
    const visible = (e) => highlight < 0 || (!e.reply && !e.receipt && e.wave === highlight);
    const now = time + (pulse.settle ?? 0);
    const { nodes } = this.scene;
    const ctx = this.effect,
      z = this.zoom,
      source = this.selected;
    const sx = (x) => (x - this.cx) * z + this.w / 2;
    const sy = (y) => (y - this.cy) * z + this.h / 2;
    const focused = pulse.scenario && targets.size > 0;
    const waypoint =
      (trial.live || (pulse.scenario && this.c.move)) && !overview?.guide
        ? Math.max(0, Math.round(trialWalk(trial, time) / 60))
        : state.snapshot;
    pulse.waypoint = fields?.positions[waypoint]
      ? waypoint
      : fields?.positions[state.snapshot]
        ? state.snapshot
        : undefined;
    const walkTime = trialWalk(trial, time);
    // At venue scale a quarter-second is a fraction of a pixel. At
    // walking zoom that same tick would move someone several pixels on
    // screen in a single jump. Tighten the interval to match the zoom.
    const fps = Math.min(60, Math.max(4, Math.ceil(z * 2)));
    const displayTime = Math.floor(walkTime * fps) / fps;
    const previous = Math.floor(displayTime / 5) * 5;
    const segment = replayCrowd(pulse) ? this.crowdSegment(walkTime) : undefined;
    const a = fields?.walking?.[previous] ?? bodyPositions(pulse, segment, nodes, previous);
    const b = fields?.walking?.[previous + 5] ?? bodyPositions(pulse, segment, nodes, previous + 5);
    let positions = fields?.walking?.[linkTime(walkTime)] ?? fields?.positions[pulse.waypoint];
    if (!overview?.guide && a && b) {
      positions = pulse.walkPositions ??= new Float32Array(a.length);
      if (pulse.walkPositionsTime !== displayTime) {
        pulse.walkPositionsTime = displayTime;
        const fraction = (displayTime - previous) / 5;
        for (let i = 0; i < a.length; i++) positions[i] = a[i] + (b[i] - a[i]) * fraction;
      }
    }
    pulse.positions = positions;
    // Reuse one projection per radio across links, markers and progress
    // rings. Reproject after seeking to another waypoint or panning.
    const projection = (pulse.projection ??= nodes.map(() => [0, 0]));
    if (
      pulse.xy !== positions || (positions === pulse.walkPositions && pulse.displayTime !== displayTime) ||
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
    pulse.displayTime = displayTime;
    const screen = (i) => projection[i];
    // Radios keep walking. Draw each historical path and active emitter
    // at the waypoint that supplied the link budget for that packet.
    const screenAt = (i, event) => {
      const xy = fields?.walking?.[event.walk] ?? fields?.positions[event.snapshot];
      return xy && xy !== positions ? [sx(xy[2 * i]), sy(xy[2 * i + 1])] : screen(i);
    };
    const segmentAtSend = ({ from, to, tx }) => {
      return [screenAt(from, events[tx]), screenAt(to, events[tx])];
    };
    const effectRatio = this.effectRatio ?? this.ratio;
    ctx.setTransform(effectRatio, 0, 0, effectRatio, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    ctx.fillStyle = '#040c1a57';
    ctx.fillRect(0, 0, this.w, this.h);
    if (overview?.guide) return this.drawStep(pulse, screen, screenAt, sx, sy);
    if (segment && this.layers.people)
      pulse.crowd(ctx, sx, sy, z, this.w, this.h, this, segment, walkTime);
    // A receipt is recorded at the end of a successful frame. Failed
    // attempts never create a line. Trails live on the display clock and
    // cannot cause a receipt, an extra hop or a busy channel.
    const trails = [];
    const recent = (pulse.recent ??= new Float32Array(nodes.length));
    recent.fill(0);
    let idleFrom = state.active.length || comparison ? Infinity : -Infinity;
    let idleUntil = Infinity;
    for (let index = 0; index < events.length; index++) {
      const e = events[index];
      if (e.t > time) {
        idleUntil = e.t;
        break;
      }
      if (e.end > time) continue;
      const level = decay(now - e.end);
      idleFrom = level ? Infinity : Math.max(idleFrom, e.end + trailLength);
      if (!level || !visible(e)) continue;
      for (const id of e.received) recent[id] = Math.max(recent[id], level);
      trails.push({ index, level });
    }
    // A directed walk keeps its verified delivery route, moving owners
    // and emitters during a pan. Restore the full reception fan on release.
    const defer = this.deferWaves();
    if (!defer)
      pulse.paint(ctx, state.active, time, sx(LOW), sy(LOW), (HIGH - LOW) * z, this.w, this.h, trails);

    if (this.layers.links && !(defer && focused)) {
      // Show every logged first decode in each direction. Hearing an ACK
      // at an intermediate radio does not establish that it reached the
      // original sender. Only the fully decoded return route is emphasized.
      for (const e of events) {
        if (e.t > time) break;
        if (e.end > time || !e.received.length || !visible(e)) continue;
        const a = screenAt(e.from, e);
        ctx.beginPath();
        for (const id of e.received) {
          const b = screenAt(id, e);
          ctx.moveTo(a[0], a[1]);
          ctx.lineTo(b[0], b[1]);
        }
        const strength = decay(now - e.end);
        ctx.strokeStyle = waveColor(e.wave);
        ctx.globalAlpha = (highlight < 0 ? 0.22 : 0.54) + strength * 0.45;
        ctx.lineWidth = (highlight < 0 ? 0.95 : 1.35) + strength * 0.7;
        ctx.setLineDash(e.reply ? [4, 4] : []);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
      // A relay can use a later copy with a different parent. Preserve that
      // actual link too, using the positions at which it heard that copy.
      for (const e of state.relays) {
        const parent = events[e.parentTx];
        if (!parent || !visible(parent)) continue;
        const heard = (e.reply ? backward : forward)?.[e.from];
        if (e.end <= time && heard?.receivedTx === e.parentTx) continue;
        const a = screenAt(e.parent, parent),
          b = screenAt(e.from, parent);
        const color = waveColor(parent.wave);
        path(ctx, [a, b], color + (e.end > time ? 'ef' : '72'), e.end > time ? 2 : 1.2, [4, 4]);
      }
    }
    if (this.layers.links) {
      const route = (id, ack = false) => {
        for (const leg of decodedPath(trial, id, time, ack)) {
          if (!visible(events[leg.tx])) continue;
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
    onAir.fill(0);
    for (const i of state.active) if (visible(events[i])) onAir[events[i].from] = 1;
    // Even when the channel goes quiet, moving radios can change
    // waypoint. Bound both directions for backward scrubbing.
    if ((fields?.walking && (a || b)) || (fields?.crowd && this.layers.people)) {
      idleFrom = Math.max(idleFrom, time - (walkTime - displayTime));
      idleUntil = Math.min(idleUntil, time + 1 / fps - (walkTime - displayTime));
    } else if (pulse.scenario && this.c.move) {
      idleFrom = Math.max(idleFrom, waypoint * 60 - 30 - trial.at);
      if (fields?.positions[waypoint + 1]) idleUntil = Math.min(idleUntil, waypoint * 60 + 30 - trial.at);
    }
    pulse.idleFrom = idleFrom;
    pulse.idleUntil = idleUntil;
    const colorAt = (i) => {
      if (transmitted(backward?.[i], events, time) || (i === source && decoded(backward?.[i], time)))
        return gold;
      if (transmitted(forward[i], events, time)) return waveColor(events[forward[i].tx].wave);
      if (decoded(forward[i], time)) return waveColor(events[forward[i].receivedTx]?.wave);
      return state.done && !trial.truncated && (!targets.size || targets.has(i)) ? missed : waiting;
    };
    for (let i = 0; i < nodes.length; i++) {
      const [x, y] = screen(i);
      if (x < -25 || x > this.w + 25 || y < -25 || y > this.h + 25) continue;
      if (!this.layers.users && !nodes[i].beacon && !onAir[i] && !targets.has(i) && i !== source) continue;
      const reception = decoded(forward[i], time) ? events[forward[i].receivedTx] : null;
      // A ring marks a difference at this instant. When the other run
      // catches up the ring goes away. Skip new people and unobserved time.
      const prior = comparison?.matched[i];
      if (prior != null && time <= comparison.cutoff && prior <= time !== !!reception) {
        const ring = reception ? currentColor : beforeColor;
        const focus = targets.has(i) || z > 1;
        const size = targets.has(i) ? 14 : radius + (focus ? 2.5 : 1.4);
        dot(ctx, x, y, size, null, focus ? ring : ring + 'b8', focus ? 1.6 : 1.15);
      }
      const send = events[forward[i]?.tx];
      const relayed = send?.wave && send.t <= time;
      const pendingRelay = send?.wave && send.t > time && send.t < (overview?.duration ?? Infinity);
      const matches = highlight < 0 || reception?.wave === highlight || (relayed && send.wave === highlight);
      const quiet =
        (focused || highlight >= 0) &&
        !onAir[i] &&
        i !== source &&
        !targets.has(i) &&
        (!reception || !matches);
      if (quiet && !nodes[i].beacon && z <= 9) {
        dot(ctx, x, y, radius * 0.72, '#c3daee54');
        continue;
      }
      const ack = !quiet && decoded(backward?.[i], time) && (z >= 1.25 || time < backward[i].at + 0.12);
      const flash = recent[i];
      const color = quiet
        ? '#b7cbdd85'
        : highlight >= 0 && reception
          ? waveColor(highlight)
          : relayed
            ? waveColor(send.wave)
            : reception
              ? waveColor(reception.wave)
              : colorAt(i);
      const r = quiet ? radius * 0.8 : radius + (relayed ? 1 : 0) + flash * 2.5;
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
      // Non-forwarding receivers settle into the background. A radio
      // keeps the receive color until its actual rebroadcast begins.
      if (flash > 0.05 && matches && !quiet) dot(ctx, x, y, r + 1 + 4 * flash, color + '36');
      if (reception && !quiet && !relayed && !pendingRelay && highlight < 0)
        ctx.globalAlpha = 0.4 + 0.6 * flash;
      dot(ctx, x, y, r, color, ack ? gold : '#061619d9', ack ? 1.4 : 0.95);
      ctx.globalAlpha = 1;
    }
    // Successful forwarders sit above the dense audience clusters.
    if (z < 1.25 && this.layers.users) {
      for (const e of state.relays) {
        if (visible(e)) dot(ctx, ...screen(e.from), radius + 0.9, waveColor(e.wave), '#0d2330', 1);
      }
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
    if (state.done && this.layers.users && highlight < 0) {
      const ids = targets.size ? [...targets] : Array.from({ length: this.c.users }, (_, id) => id);
      const lost = ids.filter((id) => id !== source && colorAt(id) === missed);
      // At festival scale, hundreds of red badges can cover the tree.
      // Keep individual red dots and restore badges on zoom or inspection.
      if (!overview || targets.size || lost.length <= 12 || z > 1.2)
        this.missedMarkers = markMisses(ctx, lost, screen, this);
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
    // Only an on-air relay carries a hop number.
    const stamps = this.mobile && pulse.scenario && ctx.drawImage &&
      typeof document !== 'undefined' && document.fonts?.status === 'loaded';
    for (const i of state.active) {
      const e = events[i],
        [x, y] = screenAt(e.from, e);
      if (x < -32 || x > this.w + 32 || y < -32 || y > this.h + 32) continue;
      if (!visible(e)) continue;
      const color = waveColor(e.wave);
      const badge = (pen, x, y) => {
        glow(pen, x, y, 27, color);
        if (e.wave) relayBadge(pen, x, y, e, color);
        else dot(pen, x, y, 5, color, 'white', 1.6);
      };
      const image = stamps && replayStamp(pulse, e.wave, 56, 56, pen => badge(pen, 28, 28));
      if (image) ctx.drawImage(image, x - 28, y - 28, 56, 56);
      else badge(ctx, x, y);
      if (i === overview?.inspect) dot(ctx, x, y, 13, null, '#fff', 2);
    }
    if (pulse.scenario) {
      ctx.save();
      const labels = targets.size === 1 ? [source, ...targets] : [source];
      for (const id of labels) {
        const [x, y] = screen(id);
        if (x < 0 || y < 0 || x > this.w || y > this.h) continue;
        const you = id === source;
        const side = labels.length === 1 || screen(labels[+you])[1] >= y ? -1 : 1;
        const dy = (labels.length > 1 && screen(labels[+you])[1] === y ? (you ? -1 : 1) : side) * 28;
        const width = you ? 38 : 53;
        const left = clamp(x - width / 2, 3, this.w - width - 3);
        const image = stamps && replayStamp(pulse, you, width, 20, pen => roleLabel(pen, you, 0, 10, width));
        if (image) ctx.drawImage(image, left, y + dy - 10, width, 20);
        else roleLabel(ctx, you, left, y + dy, width);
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
    if (this.crowdMotion) return -1;
    // A miss badge is painted over the other receivers in a dense crowd.
    // Its touch target must identify the missed radio under that badge.
    let badge,
      distance = Infinity;
    for (const mark of this.missedMarkers ?? []) {
      const d = Math.hypot(x - mark.x, y - mark.y);
      if (d <= (touch ? 10 : 8) && d < distance) {
        badge = mark.id;
        distance = d;
      }
    }
    if (badge != null && this.scene?.nodes[badge]) return badge;
    const positions = this.animation?.positions;
    // The participant rings sit on top of the crowd. A tap on a ring
    // should select that person even if a bystander is closer to the tap.
    if (this.animation?.scenario) {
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
    // Hidden bystanders must not capture a tap meant for empty ground or
    // an exposed endpoint. Picking a recipient exposes the handhelds again.
    const endpointsOnly = !this.layers.users && !this.animation && !this.inbound &&
      !this.actions.selectingReceiver?.();
    for (let i = 0; i < nodes?.length; i++) {
      const p = nodes[i];
      const radius = touch && p.beacon ? Math.max(min, beaconDistance) : min;
      const px = positions ? positions[i * 2] : p.x;
      const dx = x - ((px - this.cx) * this.zoom + this.w / 2);
      if (Math.abs(dx) >= radius) continue;
      const py = positions ? positions[i * 2 + 1] : p.y;
      const dy = y - ((py - this.cy) * this.zoom + this.h / 2);
      if (Math.abs(dy) >= radius) continue;
      if (endpointsOnly && !p.beacon && i !== this.selected && i !== this.target &&
          !(this.signalVisible && (this.audience.length ? this.audience.includes(i) : i === this.friend))) continue;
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
    const el = this.canvas;
    // Avoid forcing layout after the scale or live chart changed on every
    // pointer move. The canvas is fixed for the duration of the gesture.
    let bounds;
    const pos = (e) => {
      if (!this.pointers.size || !bounds) bounds = el.getBoundingClientRect();
      return [e.clientX - bounds.left, e.clientY - bounds.top];
    };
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
      if (!this.cx) return;
      this.moving(true);
      this.zoomAt(Math.exp(-clamp(e.deltaY, -220, 220) * 0.0025), ...pos(e));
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
    el.onpointerdown = (e, tap) => {
      if (!this.scene || this.actions.dismiss()) return;
      el.setPointerCapture(e.pointerId);
      const [x, y] = pos(e);
      this.pointers.set(e.pointerId, [x, y]);
      $('tip').hidden = true;
      if (this.pointers.size === 1) {
        // Traffic can already be open while the worker is preparing the first frame.
        const locked = this.live || this.crowdMotion || document.body.classList.contains('monitoring');
        const touch = e.pointerType === 'touch';
        const id = locked ? -1 : this.nearest(x, y, touch ? 13 : 8, touch);
        const radio = this.scene.nodes[id];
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
          tap,
          moved: false,
          // Decide at pointerdown, before a tap could select a sender.
          // An initial drag on any unselected radio always pans the map.
          allowed:
            !locked &&
            !this.inbound &&
            !this.actions.selectingReceiver?.() &&
            id >= 0 &&
            (placing !== -1 ? id === placing : this.actions.canDrag(id)),
        };
      } else if (this.pointers.size === 2) {
        const [[x1, y1], [x2, y2]] = [...this.pointers.values()];
        if (this.drag?.preview) this.redraw();
        this.drag = null;
        this.pinch = { x: (x1 + x2) / 2, y: (y1 + y2) / 2, d: Math.max(1, Math.hypot(x2 - x1, y2 - y1)) };
      }
    };
    el.onpointermove = (e) => {
      const [x, y] = pos(e);
      if (!this.pointers.has(e.pointerId)) {
        if (e.pointerType === 'mouse') {
          const i = this.live ? -1 : this.nearest(x, y, 9);
          el.style.cursor = i >= 0 ? 'pointer' : 'grab';
          if (!this.live && !this.crowdMotion) this.actions.tip(i, x, e.clientY);
        }
        return;
      }
      this.pointers.set(e.pointerId, [x, y]);
      if (this.pointers.size === 2 && this.pinch) {
        const [[x1, y1], [x2, y2]] = [...this.pointers.values()],
          midX = (x1 + x2) / 2,
          midY = (y1 + y2) / 2,
          d = Math.max(1, Math.hypot(x1 - x2, y1 - y2));
        this.moving();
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
          this.moving();
          this.cx = g.cx - dx / this.zoom;
          this.cy = g.cy - dy / this.zoom;
          this.bound();
        }
        this.redraw();
      }
    };
    el.onpointerup = (e) => {
      const g = this.drag;
      if (this.live && g && !g.moved && this.pointers.size === 1) g.tap?.();
      if (!this.live && !this.crowdMotion && g && this.pointers.size === 1) {
        if (g.moved && g.id >= 0 && g.allowed) {
          const [x, y] = pos(e);
          this.drag = null;
          this.actions.move(g.id, this.point(g.px + x - g.x, g.py + y - g.y));
        } else if (!g.moved) this.actions.choose(g.id, this.point(...pos(e)));
      }
      this.drag = null;
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) {
        this.pinch = null;
        this.settled();
      }
    };
    el.onlostpointercapture = el.onpointercancel = (e) => {
      if (!this.pointers.has(e.pointerId)) return;
      this.drag = null;
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) {
        this.pinch = null;
        this.settled();
      }
      this.redraw();
    };
    el.onpointerleave = () => {
      $('tip').hidden = true;
    };
  }
}
