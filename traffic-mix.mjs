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
const frameSizes = messages => Object.fromEntries(
  Object.entries(messages).map(([kind, list]) => [kind, list.map((text) => textFrame(text, kind === 'dm'))]),
);
const sizes = frameSizes(examples);
const brief = frameSizes({
  public: ['Found keys', 'Happy Forest!', 'Water?', 'Gate open?', 'Line at GA?', 'Lost phone', 'Rain?', 'Thanks!'],
  group: ['where u at', 'Ranch left', 'omw', 'meet at camp?', 'back right', '👍', 'by the tree', 'anyone here?'],
  dm: ['here', 'where u at', 'near sound', 'u good?', 'on my way', 'ok', 'see u soon', '💚'],
});

// Expected new user texts per hour. No retries, surges, GPS or relays.
// A single sender is either active in their squad (1) or inactive (0).
// The UI uses the configured probability before groups are sampled.
export const hourlyTexts = activeShare => 0.4 + 0.4 * activeShare;
export const maxHourly = 24000; // Former maximum at 1,000 squad-active handhelds.
export const kinds = ['public', 'group', 'dm'];
export const checkIns = {
  messagesPerHour: 150, textMix: { public: 10, group: 60, dm: 30 }, shortTexts: true,
};

// The original population model and old saved presets scale with the
// number of radios. An explicit hourly target is fixed across resizes.
export function messageRate(c) {
  return c.messagesPerHour ?? (c.users * hourlyTexts((c.squadShare ?? 65) / 100) * (c.traffic ?? 1));
}

export function textShares(c) {
  const group = 0.4 * ((c.squadShare ?? 65) / 100);
  // The controlled channel modes suspend the custom mix. Restoring Mixed
  // brings it back, even when the saved mix contained exclusively DMs.
  const shares = c.mixedTraffic && c.textMix ? c.textMix : { public: 0.25, group, dm: 0.15 };
  const total = shares.public + shares.group + shares.dm;
  const dm = shares.dm / total;
  // Controlled tests still generate the baseline fraction of DMs.
  if (!c.mixedTraffic) return c.chatSize
    ? { public: 0, group: 1 - dm, dm }
    : { public: 1 - dm, group: 0, dm };
  return { public: shares.public / total, group: shares.group / total, dm };
}

// Round for display only. Keep all the messages (or all 100 percentage
// points) even if the three fractional parts would round the same way.
export function splitTotals(total, shares) {
  const result = Object.fromEntries(kinds.map(k => [k, Math.floor(total * shares[k])]));
  const remainder = k => total * shares[k] - result[k];
  const order = [...kinds].sort((a, b) => remainder(b) - remainder(a));
  const spare = total - result.public - result.group - result.dm;
  for (let i = 0; i < spare; i++) result[order[i]]++;
  return result;
}

export function rateLabel(c) {
  return +messageRate(c).toFixed(2) + ' messages/h';
}
export function mixLabel(c) {
  const s = splitTotals(100, textShares(c));
  return s.public + '% public · ' + s.group + '% group · ' + s.dm + '% DM' +
    (c.mixedTraffic && c.shortTexts ? ' · short' : '');
}

// With baseline demand, the sender's own membership determines their
// probabilities. A custom split or total uses fleet-wide probabilities.
export function routineShares(c) {
  return (c.mixedTraffic && c.textMix) || c.messagesPerHour != null ? textShares(c) : null;
}

// Retain the offer rates from efsim/firmware.py. The first 0.15 per
// hour goes to a peer, 0.25 to shared channels, and a squad-active
// sender offers an additional 0.4 to the private channel. These are
// planning assumptions. Keep the same time, sender and destination draws
// when changing a modem or switching to a controlled audience.
export function routineMessage(c, squad, draw, sizeDraw, shares = routineShares(c)) {
  const rate = hourlyTexts(Number(squad));
  const dm = draw < (shares ? shares.dm : 0.15 / rate);
  if (!c.mixedTraffic) return { kind: dm ? 'dm' : 'text', size: c.packetSize + (dm ? 12 : 0) };
  const group = shares ? draw >= 1 - shares.group : squad && draw >= 0.4 / rate;
  const kind = dm ? 'dm' : group ? 'group' : 'public';
  const choices = (c.shortTexts ? brief : sizes)[kind];
  return { kind: kind === 'public' ? 'text' : kind, size: choices[Math.floor(sizeDraw() * choices.length)] };
}

// A PKI contact must already be known. Choose a groupmate for active
// squad users, keeping the same one random draw per offered message.
function groupPeer(from, draw, ids) {
  const i = Math.floor(draw * (ids.length - 1));
  return ids[i] === from ? ids.at(-1) : ids[i];
}
export function peer(users, from, draw, ids) {
  if (ids?.length > 1) return groupPeer(from, draw, ids);
  return (from + 1 + Math.floor(draw * (users - 1))) % users;
}

// Model an answer to a private check-in, separate from the firmware ACK.
// Choose one responder before reception so losing their copy prevents the
// follow-up. The 15–90 s handling delay and payload mix are hypotheses.
const replyTexts = ['ok', 'here', 'on my way', 'At the back left of Sherwood, by the path to the forest.'];
const answers = frameSizes({ dm: replyTexts, group: replyTexts });
export function plannedAnswer(share, from, to, members, draw, short) {
  if (!(share > 0) || (to < 0 && !(members?.length > 1)) || draw() * 100 >= share) return null;
  const responder = to >= 0 ? to : groupPeer(from, draw(), members);
  const delay = 15 + draw() * 75;
  const sizes = answers[to >= 0 ? 'dm' : 'group'];
  const size = sizes[Math.floor(draw() * (short ? 3 : sizes.length))];
  return { responder, delay, size };
}
