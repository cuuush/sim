import { textFrame } from './frames.mjs';

// Synthetic examples, not captured attendee traffic. Size the UTF-8
// payload once, including protobuf, radio headers and unicast overhead.
// No actual text is kept on the event heap, in exports or in the DOM.
const examples = {
  public: [
    'Found keys by the gate',
    'Happy Forest! 🌲',
    'Water refill open?',
    'How long is the line at the main entrance?',
    'Anyone know if the shuttle is still running from GA?',
    'Lost a green bottle near Sherwood Court. Please take it to lost and found.',
    'Heads up, the path by Ranch is packed',
    'Thanks!',
  ],
  group: [
    'On our way',
    'Meet us by the big tree after this set?',
    'Food first?',
    'Back left of Tripolee by the sound booth',
    'Heading to camp for a jacket. Need anything?',
    '👍',
    'We’re at the water station across from the entrance. See you in ten!',
    'Can everyone check in?',
  ],
  dm: [
    'Here',
    'Where are you?',
    'I’m near the east end of our row',
    'Are you still at Honeycomb?',
    'Stay there, I’ll come find you',
    'ok',
    'My battery is getting low. Meet at the car after the last set?',
    '💚',
  ],
};
const sizes = Object.fromEntries(
  Object.entries(examples).map(([kind, list]) => [kind, list.map((text) => textFrame(text, kind === 'dm'))]),
);

// Expected new user texts per hour. No retries, surges, GPS or relays.
// A single sender is either active in their squad (1) or inactive (0).
// The UI uses the configured probability before groups are sampled.
export const hourlyTexts = activeShare => 0.4 + 0.4 * activeShare;

// Retain the offer rates from efsim/firmware.py. The first 0.15 per
// hour goes to a peer, 0.25 to shared channels, and a squad-active
// sender offers an additional 0.4 to the private channel. These are
// planning assumptions. Keep the same time, sender and destination draws
// when changing a modem or switching to a controlled audience.
export function routineMessage(c, squad, draw, sizeDraw) {
  const rate = hourlyTexts(Number(squad));
  const dm = draw < 0.15 / rate;
  if (!c.mixedTraffic) return { kind: dm ? 'dm' : 'text', size: c.packetSize + (dm ? 12 : 0) };
  const kind = dm ? 'dm' : squad && draw >= 0.4 / rate ? 'group' : 'public';
  const choices = sizes[kind];
  return { kind: kind === 'public' ? 'text' : kind, size: choices[Math.floor(sizeDraw() * choices.length)] };
}

// A PKI contact must already be known. Choose a groupmate for active
// squad users, keeping the same one random draw per offered message.
export function peer(users, from, draw, ids) {
  if (!ids || ids.length < 2) return (from + 1 + Math.floor(draw * (users - 1))) % users;
  const i = Math.floor(draw * (ids.length - 1));
  return ids[i] === from ? ids.at(-1) : ids[i];
}
