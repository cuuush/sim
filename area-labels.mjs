import { channelGate, channelMix, share } from './live-charts.mjs';
import { meanQueue, queueValue, recentDrops } from './queue-view.mjs';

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

// The tag stays at the actual receiver. Prefer a card directly above or
// below it. Either side can work on a small phone or next to a panel.
export function placeAreaCard(pin, w, h, width, height, obstacles) {
  if (w < width + 8 || h < height + 8) return;
  const x = (pin.left + pin.right - width) / 2;
  const y = (pin.top + pin.bottom - height) / 2;
  const candidates = [
    [x, pin.bottom + 5], [x, pin.top - height - 5],
    [pin.right + 5, y], [pin.left - width - 5, y],
  ];
  function fit(a, b) {
    const left = Math.round(Math.max(4, Math.min(a, w - width - 4)));
    const top = Math.round(Math.max(4, Math.min(b, h - height - 4)));
    const box = { left, top, right: left + width, bottom: top + height };
    if (!obstacles.some(r => overlaps(box, r, 3))) return box;
  }
  for (const [a, b] of candidates) {
    const box = fit(a, b);
    if (box && !overlaps(box, pin, 3)) return box;
  }
  // A short phone may have no adjacent space. Expand in place, moving
  // away from the dock and zoom controls as little as possible.
  const xs = [x, ...obstacles.flatMap(r => [r.left - width - 4, r.right + 4])];
  const ys = [y, ...obstacles.flatMap(r => [r.top - height - 4, r.bottom + 4])];
  let best, cost = Infinity;
  for (const a of xs) for (const b of ys) {
    const box = fit(a, b);
    if (!box) continue;
    const distance = (box.left - x) ** 2 + (box.top - y) ** 2;
    if (distance < cost) {
      best = box;
      cost = distance;
    }
  }
  return best;
}

export function createAreaLabels(map, load, select, inspect) {
  const root = document.createElement('div');
  root.className = 'area-readings';
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', 'Channel use at each listening point');
  map.overlay.after(root);
  const controls = ['#legend', '.zoom', '#panel', '#live'].map(s => document.querySelector(s));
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
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-controls', 'areaDetail');
    button.onpointerdown = e => map.canvas.onpointerdown(e, () => toggle(i));
    button.onclick = e => { if (!e.detail) toggle(i); };
    root.append(line, button);
    return { button, line, value, name };
  });
  root.onwheel = e => map.canvas.onwheel(e);
  const card = document.createElement('section');
  card.id = 'areaDetail';
  card.className = 'area-detail glass';
  card.innerHTML = `<button aria-label="Close area details">×</button>
    <h4></h4><div>Relay share<strong></strong></div>
    <div class="area-queues">Queues within ${load.health.radius} m</div>
    <div>Waiting per radio<strong></strong></div>
    <div>Full radios<strong></strong></div>
    <div>Drops · 60 s<strong></strong></div>
    <button>Full report ›</button>`;
  root.append(card);
  const title = card.querySelector('h4');
  const [relays, queue, full, drops] = card.querySelectorAll('strong');
  let selected, meter, obstacles, cardWidth, cardHeight, expanded = -1;
  function updateCard() {
    if (expanded < 0) return;
    const samples = load.health.areas[expanded];
    const area = samples.at(-1);
    const mix = channelMix(load.monitors[expanded].mix.at(-1) ?? load.initial.mix[expanded]);
    title.textContent = pins[expanded].name;
    relays.textContent = share(mix.relays, mix.total);
    queue.textContent = queueValue(meanQueue(area));
    full.textContent = area.radios ? area.full + ' / ' + area.radios : '—';
    drops.textContent = recentDrops(samples, samples.length - 1).total;
    card.setAttribute('aria-label', title.textContent + ' · local queues within ' + load.health.radius + ' m');
  }
  function close() {
    if (expanded < 0) return;
    pins[expanded].button.setAttribute('aria-expanded', 'false');
    card.style.visibility = 'hidden';
    expanded = -1;
    map.redraw();
  }
  function toggle(i) {
    const wasOpen = expanded === i;
    close();
    if (wasOpen) return;
    expanded = i;
    pins[i].button.setAttribute('aria-expanded', 'true');
    select(i);
    updateCard();
    map.redraw();
  }
  card.firstElementChild.onclick = () => {
    pins[expanded]?.button.focus({ preventScroll: true });
    close();
  };
  card.lastElementChild.onclick = () => inspect(expanded);
  function escape(e) {
    if (expanded < 0 || e.key !== 'Escape' || document.querySelector('dialog[open]')) return;
    e.stopPropagation();
    card.firstElementChild.onclick();
  }
  document.addEventListener('keydown', escape, true);
  map.canvas.addEventListener('pointerdown', close);
  const names = new Set();
  function layout() {
    if (!obstacles || !map.cx) return;
    const points = pins.map(({ name, w, h }, i) => {
      const [x, y] = map.screen(load.monitors[i]);
      return { name, x, y, w, h };
    });
    const labels = placeLabels(points, map.w, map.h, map.zoom, obstacles, selected);
    const active = expanded < 0 ? null : labels.find(p => p.id === expanded);
    const box = active && cardWidth && placeAreaCard(active, map.w, map.h, cardWidth, cardHeight, obstacles);
    card.style.visibility = box ? 'visible' : 'hidden';
    if (box) card.style.transform = `translate(${box.left}px,${box.top}px)`;
    names.clear();
    for (const [i, { button, line, name }] of pins.entries()) {
      let pin = labels.find(p => p.id === i);
      if (box && pin && pin !== active && overlaps(box, pin)) pin = null;
      button.style.visibility = line.style.visibility = pin ? 'visible' : 'hidden';
      if (!pin) continue;
      names.add(name.toUpperCase());
      const { x, y, left, top, endX, endY } = pin;
      button.style.transform = `translate(${left}px,${top}px)`;
      // Translation should not resize an otherwise unchanged leader by
      // a fraction of a pixel and invalidate layout for the whole view.
      const width = Math.round(Math.hypot(endX - x, endY - y)) + 'px';
      if (line.style.width !== width) line.style.width = width;
      line.style.transform = `translate(${x}px,${y}px) rotate(${Math.atan2(endY - y, endX - x)}rad)`;
    }
  }
  // Cache real text and control sizes. No layout reads during pan or zoom.
  const observer = new ResizeObserver(() => {
    const origin = root.getBoundingClientRect();
    obstacles = controls.map(el => el.getBoundingClientRect()).filter(r => r.width && r.height)
      .map(r => ({ left: r.left - origin.left, right: r.right - origin.left,
        top: r.top - origin.top, bottom: r.bottom - origin.top }));
    cardWidth = card.offsetWidth;
    cardHeight = card.offsetHeight;
    for (const pin of pins) {
      pin.w = pin.button.offsetWidth;
      pin.h = pin.button.offsetHeight;
    }
    map.redraw();
  });
  for (const el of [root, card, ...controls, ...pins.map(p => p.button)]) observer.observe(el);
  return {
    layout, names,
    update(id) {
      if (id === selected && meter === load.meter) return;
      meter = load.meter;
      if (id !== expanded) close();
      else updateCard();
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
      map.canvas.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', escape, true);
      root.remove();
    },
  };
}
