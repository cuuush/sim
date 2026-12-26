import { coordinates } from './position.mjs';
import { random } from './scene.mjs';

// Stock 24904d0, TrafficManagementModule.cpp:1051–1067,1308–1386.
// All modeled receivers use the same 15-bit public grid. Rounding the
// sender's fix to the cell center preserves these four bits per axis.
export function positionFingerprint(point) {
  const { lat, lon } = coordinates(point);
  return ((((lat >>> 17) & 15) << 4) | ((lon >>> 17) & 15)) || 0xff;
}

// mesh-pb-constants.h:204–214, TrafficManagementModule.cpp:359–421.
// Model the position portion of each nRF52840's unified table. Real
// devices may keep fewer positions if other entries have preferred
// next-hop hints or special roles. The festival model uses CLIENTs.
const capacity = 250;
function table() {
  return {
    origins: new Uint16Array(capacity),
    cells: new Uint8Array(capacity),
    ticks: new Uint32Array(capacity),
    used: 0,
  };
}

function allocate(cache, tick) {
  // Use unwrapped ticks and reclaim expired slots lazily, approximating
  // the 24 h sweep (L1218–1254) without aliasing after 256 ticks.
  if (cache.used < capacity && tick < 240) return cache.used++;
  let oldest = 0;
  for (let slot = 0; slot < cache.used; slot++) {
    if (tick - cache.ticks[slot] >= 240) return slot;
    if (cache.ticks[slot] < cache.ticks[oldest]) oldest = slot;
  }
  return cache.used < capacity ? cache.used++ : oldest;
}

// The receive-side filter runs only on readable broadcasts on well-known
// channels (TrafficManagementModule.cpp:1160–1170; Channels.cpp:521–537).
// EF27's forest-chat and private squads don't qualify. Standalone position
// packet IDs are already filtered separately by the network engine.
export function publicPositionHistory(c, offsets) {
  if (c.firmware !== 'stock' || c.forestPositions !== true) return null;
  const caches = new Array(offsets.length);
  // The meter supplies the phase within a minute. Infer an independent
  // whole-minute phase for the firmware's 6-minute uptime ticks without
  // consuming any traffic draws. Keep synchronized clocks for fixed tests.
  const phased = c.localClocks ?? c.rxInterrupts;
  const phases = Uint32Array.from(offsets, (offset) =>
    phased ? offset + 60000 * Math.floor(6 * random((c.seed ^ 0x4ec07216) + offset)()) : offset,
  );
  return {
    drop(receiver, origin, mark, now) {
      const cache = (caches[receiver] ??= table());
      const tick = Math.floor(((now + 60) * 1000 + phases[receiver] + 1e-6) / 360000);
      // Store origin+1 so index 0 remains a usable simulated sender.
      let slot = cache.origins.indexOf(origin + 1);
      if (slot < 0) {
        slot = allocate(cache, tick);
        cache.origins[slot] = origin + 1;
      } else if (cache.cells[slot] === mark && tick - cache.ticks[slot] < 60) {
        // The 6-hour default (NodeDB.cpp:1555–1565) runs from the last
        // ADMITTED update. A suppressed packet cannot renew the window.
        return true;
      }
      cache.cells[slot] = mark;
      cache.ticks[slot] = tick;
      return false;
    },
  };
}
