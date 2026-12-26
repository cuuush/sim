// Show the original message class on every hop, even if the transmitting
// radio itself cannot read the payload. Chevrons mark forwarded copies.
export const trafficLegend = {
  text: ['#b6ff91', 'Public'],
  group: ['#ff9bcb', 'Group'],
  dm: ['#cca0ff', 'DM'],
  position: ['#61dfff', 'Position'],
  ack: ['#ffbf57', 'ACK'],
  other: ['#e2e8f0', 'Other'],
};

export function trafficKind(event) {
  const kind = event.kind;
  if (kind === 'text' || kind === 'probe') return event.audience || 'text';
  if (kind === 'dm' || kind === 'group') return kind;
  if (kind === 'position' || kind === 'privateFix') return 'position';
  if (kind === 'ack' || kind === 'reply' || kind === 'receipt') return 'ack';
  return 'other';
}
