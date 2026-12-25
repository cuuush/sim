import { dataFrame } from './frames.mjs';

// EF27 5741a58, mesh/generated/meshtastic/mesh.pb.h:2624–2652 and
// modules/TraceRouteModule.cpp:134–152,406–446,487–509,614–630.
// Count readable on-air frames including the 16-byte Meshtastic header,
// on a compatible channel without optional authentication overhead.
// The forward destination appends only SNR before sending the reply.
// Each relay adds its own fixed32 ID and a signed quarter-dB SNR reading.
// Nanopb packs each populated array with a one-byte tag and length (<=80).
// The SNR wire type is int32. A negative value occupies ten bytes, even
// though the stored value fits in int8. Assume nonnegative readings when
// only hop counts are known. Include negative and unknown readings from
// both legs in negativeSnrs for a packet with known SNR history.
export function traceFrame(response, forwardHops, backHops = 0, negativeSnrs = 0) {
  for (const hops of [forwardHops, backHops])
    if (!Number.isInteger(hops) || hops < 0 || hops > 7) throw new RangeError('Invalid traceroute hop count');
  if (!response && backHops) throw new RangeError('A request cannot contain return hops');
  const toward = forwardHops + Number(!!response);
  if (!Number.isInteger(negativeSnrs) || negativeSnrs < 0 || negativeSnrs > toward + backHops)
    throw new RangeError('Invalid count of negative SNR readings');
  const packed = (bytes) => (bytes ? bytes + 2 : 0);
  const route =
    packed(4 * forwardHops) + packed(toward) + packed(4 * backHops) + packed(backHops) + 9 * negativeSnrs;
  // Query carries Data.want_response. Reply carries the fixed32 request ID
  // (mesh/MeshModule.cpp:287–299). want_ack is a header flag in both cases.
  return dataFrame(route, { requestId: response }) + (response ? 0 : 2);
}
