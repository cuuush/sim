import { channelGate } from './live-charts.mjs';

// Prefer opposite sides for close pairs. The offset is purely visual. Every
// leader starts at the listener's actual position after the parking check.
const sites = {
  'Ranch Arena': ['Ranch', -1],
  'Sherwood Court': ['Sherwood', 1],
  Tripolee: ['Tripolee', 1],
  Entrance: ['Entrance', -1],
  'GA camping': ['GA camp', -1],
  'Higher Love': ['Higher Love', -1],
  'Good Life': ['Good Life', 1],
  'Camp AC': ['Camp AC', 1],
  'Back 40': ['Back 40', -1],
  'Lucky Lake': ['Lucky Lake', -1],
  'Center Stage': ['Center', -1, 0.28],
  'Carousel Club': ['Carousel', -1, 0.28],
  'The Observatory': ['Observatory', 1, 0.28],
  Honeycomb: ['Honeycomb', 1, 0.42],
  'Grand Artique': ['Artique', -1, 0.3],
};

const overlaps = (a, b, gap = 4) => a.left < b.right + gap && a.right > b.left - gap &&
  a.top < b.bottom + gap && a.bottom > b.top - gap;

export function placeLabels(points, width, height, zoom, obstacles, selected) {
  const occupied = obstacles.slice();
  const visible = [];
  points.forEach(({ x, y, name, w, h }, id) => {
    const [, side, minZoom = 0] = sites[name] ?? [name, 1];
    if (zoom < minZoom && id !== selected) return;
    if (x < 3 || x > width - 3 || y < 3 || y > height - 3) return;
    const anchor = { left: x, right: x, top: y, bottom: y };
    if (obstacles.some(r => overlaps(anchor, r, 2))) return;
    visible.push({ id, x, y, w, h, side, anchor });
  });
  // Give the chosen listener first refusal on a tight screen. Never pin
  // an offscreen observation to the edge of the map.
  visible.sort((a, b) => (b.id === selected) - (a.id === selected));
  const placed = [];
  for (const { id, x, y, w, h, side, anchor } of visible) {
    if (occupied.some(r => overlaps(anchor, r, 2))) continue;
    const offsets = [
      [side, -12], [side, 15], [-side, -12], [-side, 15],
      [0, -h - 6], [0, h + 6], [side, -h - 9], [side, h + 9],
      [-side, -h - 9], [-side, h + 9], [0, -2 * h - 8], [0, 2 * h + 8],
    ];
    let best, cost = Infinity;
    for (const [dir, dy] of offsets) {
      const left = Math.round(x + dir * (w / 2 + 13) - w / 2);
      const top = Math.round(y + dy - h / 2);
      const box = { left, top, right: left + w, bottom: top + h };
      if (left < 5 || top < 5 || box.right > width - 5 || box.bottom > height - 5) continue;
      if (occupied.some(r => overlaps(box, r))) continue;
      const endX = left + (dir ? (dir < 0 ? w - 4 : 4) : w / 2);
      const endY = top + (dir ? h / 2 : dy < 0 ? h - 4 : 4);
      const leader = { left: Math.min(x, endX), top: Math.min(y, endY),
        right: Math.max(x, endX), bottom: Math.max(y, endY) };
      if (occupied.some(r => overlaps(leader, r, 1))) continue;
      // On small screens a tag may have to occupy a lower-priority
      // listener's location. Prefer a free spot, then hide that listener.
      let covered = 0;
      for (const p of visible) {
        if (p.id !== id && (overlaps(box, p.anchor) || overlaps(leader, p.anchor, 2))) covered++;
      }
      if (covered >= cost) continue;
      best = { box, leader, endX, endY };
      cost = covered;
      if (!cost) break;
    }
    if (best) {
      occupied.push(best.box, best.leader);
      placed.push({ id, ...best.box, x, y, endX: best.endX, endY: best.endY });
    }
  }
  return placed;
}

export function createAreaLabels(map, load, select) {
  const root = document.createElement('div');
  root.className = 'area-readings';
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', 'Channel use at each listening point');
  map.overlay.after(root);
  const controls = ['#legend', '.zoom', '#stations', '#live'].map(s => document.querySelector(s));
  const pins = load.monitors.map(({ name }, i) => {
    const line = document.createElement('i');
    const button = document.createElement('button');
    button.className = 'area-pin';
    button.innerHTML = '<span></span><span></span><b></b>';
    button.firstChild.textContent = name;
    button.children[1].textContent = sites[name]?.[0] ?? name;
    const value = button.lastChild;
    // A gesture can start on a label. The canvas takes pointer capture
    // so a drag or pinch stays a map gesture and never selects a station.
    button.onpointerdown = e => map.canvas.onpointerdown(e, () => select(i));
    button.onclick = e => { if (!e.detail) select(i); };
    root.append(line, button);
    return { button, line, value, name };
  });
  root.onwheel = e => map.canvas.onwheel(e);
  let selected, meter, obstacles;
  const names = new Set();
  function layout() {
    if (!obstacles || !map.cx) return;
    const points = pins.map(({ name, w, h }, i) => {
      const [x, y] = map.screen(load.monitors[i]);
      return { name, x, y, w, h };
    });
    const labels = placeLabels(points, map.w, map.h, map.zoom, obstacles, selected);
    names.clear();
    for (const [i, { button, line, name }] of pins.entries()) {
      const pin = labels.find(p => p.id === i);
      button.style.visibility = line.style.visibility = pin ? 'visible' : 'hidden';
      if (!pin) continue;
      names.add(name.toUpperCase());
      const { x, y, left, top, endX, endY } = pin;
      button.style.transform = `translate(${left}px,${top}px)`;
      line.style.width = Math.hypot(endX - x, endY - y) + 'px';
      line.style.transform = `translate(${x}px,${y}px) rotate(${Math.atan2(endY - y, endX - x)}rad)`;
    }
  }
  // Cache real text and control sizes. No layout reads during pan or zoom.
  const observer = new ResizeObserver(() => {
    const origin = root.getBoundingClientRect();
    obstacles = controls.map(el => el.getBoundingClientRect()).filter(r => r.width && r.height)
      .map(r => ({ left: r.left - origin.left, right: r.right - origin.left,
        top: r.top - origin.top, bottom: r.bottom - origin.top }));
    for (const pin of pins) {
      pin.w = pin.button.offsetWidth;
      pin.h = pin.button.offsetHeight;
    }
    map.redraw();
  });
  for (const el of [root, ...controls, ...pins.map(p => p.button)]) observer.observe(el);
  return {
    layout, names,
    update(id) {
      if (id === selected && meter === load.meter) return;
      meter = load.meter;
      pins.forEach(({ name, button, value, line }, i) => {
        const reading = meter[i].toFixed(1) + '%';
        if (value.textContent !== reading) {
          value.textContent = reading;
          button.title = name + ' · ' + reading + ' channel use';
          button.setAttribute('aria-label', button.title);
        }
        button.dataset.gate = channelGate(meter[i]);
        button.setAttribute('aria-pressed', id === i);
        line.classList.toggle('selected', id === i);
      });
      if (selected !== id) {
        selected = id;
        map.redraw();
      }
    },
    destroy() {
      observer.disconnect();
      root.remove();
    },
  };
}
