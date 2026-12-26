// Adapted from https://www.netlib.org/fdlibm/e_log.c for positive normal inputs.
/*!
 * ====================================================
 * Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.
 *
 * Developed at SunSoft, a Sun Microsystems, Inc. business.
 * Permission to use, copy, modify, and distribute this
 * software is freely granted, provided that this notice
 * is preserved.
 * ====================================================
 */
const bits = new DataView(new ArrayBuffer(8));
const ln2Hi = 6.93147180369123816490e-1, ln2Lo = 1.90821492927058770002e-10;
const L1 = 6.666666666666735130e-1, L2 = 3.999999999940941908e-1,
  L3 = 2.857142874366239149e-1, L4 = 2.222219843214978396e-1,
  L5 = 1.818357216161805012e-1, L6 = 1.531383769920937332e-1, L7 = 1.479819860511658591e-1;

// log(1 - u) for scene.random()'s 32-bit draws. 1 - u is in [2^-32, 1].
// Math.log may vary by one ulp across engines, enough to reorder simultaneous
// backoff timers and change an entire run. Preserve fdlibm's operation order.
export function logSurvival(u) {
  bits.setFloat64(0, 1 - u);
  const hi = bits.getUint32(0);
  const fraction = hi & 0xfffff;
  const halve = (fraction + 0x95f64) & 0x100000;
  const k = (hi >>> 20) - 1023 + (halve >>> 20);
  bits.setUint32(0, fraction | (halve ^ 0x3ff00000));
  const f = bits.getFloat64(0) - 1;
  if (((fraction + 2) & 0xfffff) < 3) {
    if (f === 0) return k * ln2Hi + k * ln2Lo;
    const r = f * f * (0.5 - 0.33333333333333333 * f);
    return k === 0 ? f - r : k * ln2Hi - ((r - k * ln2Lo) - f);
  }
  const s = f / (2 + f), z = s * s, w = z * z;
  const r = z * (L1 + w * (L3 + w * (L5 + w * L7))) + w * (L2 + w * (L4 + w * L6));
  if (fraction >= 0x6147a && fraction <= 0x6b851) {
    const h = 0.5 * f * f;
    return k === 0 ? f - (h - s * (h + r)) : k * ln2Hi - ((h - (s * (h + r) + k * ln2Lo)) - f);
  }
  return k === 0 ? f - s * (f - r) : k * ln2Hi - ((s * (f - r) - k * ln2Lo) - f);
}
