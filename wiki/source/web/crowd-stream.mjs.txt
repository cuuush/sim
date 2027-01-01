// Display samples use the same clock and physical poses as the link model.
// Never transfer the RF cache's own arrays (including the starting layout).
import { setMovement, festivalItineraries } from './set-motion.mjs';
import { checkInGrace, checkInOutcome, resetCheckIn } from './meetup-plan.mjs';

const step = 5;
const bucket = t => Math.max(0, Math.floor(t / step)) * step;
const peopleAt = (base, c, time) => time ? setMovement(base, c, time).people : base.people.slice();

// Only one future endpoint survives a Live pull. A changed meeting plan,
// backwards clock or seek invalidates that endpoint.
export function liveCrowd(base, c) {
  let last, end, revision;
  return sample => {
    if (!sample.row.movement || (!sample.walk && !sample.row.walking)) return;
    const start = bucket(sample.walk);
    if (revision !== sample.row.movement.changes) last = end = undefined;
    if (last === start) return;
    revision = sample.row.movement.changes;
    const first = last + step === start ? end : peopleAt(base, c, start);
    end = peopleAt(base, c, start + step);
    last = start;
    return { start, step, people: [first, end.slice()] };
  };
}

// Seek directly into a short interval, even after an hours-long queue.
// A saved opening plays without constructing the full itinerary. Restore
// its recorded check-in decision only if the viewer continues or scrubs.
export function replayCrowd(base, c, trial, seconds, saved = false) {
  if (saved && base.festivalProgram === 'friday-meet' && trial.checkIn) {
    const plan = festivalItineraries(base, c);
    if (!trial.checkIn.delay) resetCheckIn(plan, []);
    else if (!plan.changed) checkInOutcome(plan, [], base.festivalMeetup.people[1],
      trial.at + checkInGrace, trial.checkIn.reason === 'unnoticed', true);
  }
  const start = bucket(seconds);
  const people = Array.from({ length: 4 }, (_, i) => peopleAt(base, c, start + step * i));
  return { start, step, people };
}

// The opening recording only needs people who left their original spot.
// Keep exact Float32 coordinates and encode both components under one index.
export function packCrowd(segment, original) {
  const changes = segment.people.map(frame => {
    const values = [];
    for (let j = 0; j < original.length; j += 2)
      if (original[j] !== frame[j] || original[j + 1] !== frame[j + 1])
        values.push(j, frame[j], frame[j + 1]);
    return Float32Array.from(values);
  });
  return { start: segment.start, step: segment.step, changes };
}

export function unpackCrowd({ start, step, changes }, original) {
  const people = changes.map(values => {
    const frame = original.slice();
    for (let j = 0; j < values.length; j += 3) {
      const i = values[j];
      frame[i] = values[j + 1];
      frame[i + 1] = values[j + 2];
    }
    return frame;
  });
  return { start, step, people };
}
