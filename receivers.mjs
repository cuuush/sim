import { deviceOrder } from './energy.mjs';
import { modem } from './rf.mjs';

// Typical sub-GHz, boosted reception, dBm. Semtech LR1110 H2 v2.0
// specifies SF7 and SF12 only. Interpolate between them in dB.
// LR2021 v1.1 table 3-17 lists each SF at CR 4/5. For CR 4/8
// use that same sensitivity as a proxy, with no invented coding gain.
const lr1110 = { 125: [-127, -141], 250: [-124, -138], 500: [-121, -134] };
const lr2021 = {
  125: [-127.5, -130.5, -133, -136, -138.5, -141.5],
  250: [-124.5, -127.5, -130, -133, -135.5, -138.5],
  500: [-122, -124.5, -127.5, -130, -133, -135.5],
};

export function sensitivities(c, radio = modem(c)) {
  const { sf, khz } = radio;
  const [lo, hi] = lr1110[khz];
  const t1000 = lo + ((hi - lo) * (sf - 7)) / 5 + c.extraNoise;
  const x1 = lr2021[khz][sf - 7] + c.extraNoise;
  const count = Math.round((c.users * c.x1Share) / 100);
  // A contour needs one physical reference. Use the older card when
  // present. Never treat the median of two models as a real receiver.
  const allX1 = count === c.users && count > 0;
  return {
    t1000,
    x1,
    camp: radio.threshold,
    count,
    reference: allX1 ? x1 : t1000,
    label: allX1 ? 'X1' : 'T1000-E',
  };
}

// The link matrix contains path losses only. Device type belongs to the
// receiving column, independent of sender and the direction of the ACK.
export function receivers(c, n = c.users + c.beacons, radio = modem(c)) {
  const spec = sensitivities(c, radio);
  const levels = new Float64Array(n).fill(spec.camp);
  const order = deviceOrder(c.users, c.seed);
  const isX1 = new Uint8Array(n);
  for (let k = 0; k < order.length; k++) {
    const id = order[k];
    isX1[id] = Number(k < spec.count);
    levels[id] = isX1[id] ? spec.x1 : spec.t1000;
  }
  const model = (id) => (id < 0 ? spec.label : id >= c.users ? 'Camp' : isX1[id] ? 'X1' : 'T1000-E');
  return { ...spec, levels, isX1, model };
}
