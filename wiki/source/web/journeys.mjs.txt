import { invalidateMotion } from './set-motion.mjs';
import { gatePosition } from './entrance.mjs';
import { waitingGate } from './walk-queues.mjs';
import { onWalkway } from './walkway-membership.mjs';
import { campAt } from './camping.mjs';
import { fridayPrograms, programCrowd } from './festival-program.mjs';
import { squadPeers, squadRosters } from './squads.mjs';
import { scenarios, festivalScenarios, generate, distribution, distance, stages, LOW, W } from './scene.mjs';

// Scripts always start with the current fleet, mast layout seed and radio settings.
export const messages = {
  'friday-meet': 'On my way to Ranch. Still meeting there at 4:25?',
  'friday-arrival': 'At the main gate. Are you still at Tripolee?',
  'friday-break': 'Back at camp. Are you staying at Ranch for the rest of the set?',
  back40: 'Just got to Back 40. Are you still in GA?',
  cars: 'Which row are you in? I’m by the blue flag.',
  gate: 'Made it through the gate. Meet at Tripolee in 15?',
  woods: 'Still at Honeycomb. Where did you go?',
  jacket: 'Can you bring my jacket? I’m at Sherwood Court.',
  return: 'Got your jacket. Meet me at the back of Sherwood?',
  exit: 'Leaving Ranch now. Are you still at Tripolee?',
};
export const journeys = [
  ['friday-meet', 'walk', 'Meet before the Ranch set', 'Two friends walk to their agreed meeting point before the 4:30 set.'],
  ['friday-arrival', 'sun', 'Friday gate check-in', 'Send a DM from the main entrance to Tripolee at 4 pm.'],
  ['friday-break', 'moon', 'After midnight at Ranch', 'Send a DM from Kilowatt to Ranch during the Sherwood Court break.'],
  [
    'back40',
    'route',
    'Back 40 to GA',
    'Send a DM from Back 40 to a friend in Kilowatt in the afternoon. Test a camp beacon and check the reply path.',
  ],
  [
    'cars',
    'tent',
    'Find the car',
    'Two friends are in different parts of Kilowatt. Find out if the parked rows block their backpack radios.',
  ],
  [
    'gate',
    'people',
    'Meet at the gate',
    'One afternoon broadcast to four friends at Tripolee, Honeycomb, the Observatory and GA camping.',
  ],
  [
    'woods',
    'moon',
    'Split up in the forest',
    'Send a DM from Honeycomb to Tripolee. Look for a relay out of the trees and an ACK back.',
  ],
  [
    'jacket',
    'radio',
    'Left my jacket at camp',
    'Message a friend in Kilowatt from the middle of the Sherwood Court crowd.',
  ],
  [
    'return',
    'route',
    'Back from camp',
    'Reverse the jacket trip. The same two radios trade places as sender and receiver.',
  ],
  [
    'exit',
    'walk',
    'Ranch lets out',
    'Only Ranch heads toward Sherwood. One in five departing radios texts over the first minute. Reach a friend staying at Tripolee.',
  ],
  [
    'group',
    'people',
    'Find your group',
    'Broadcast from Ranch Arena to your regular squad. See who receives it.',
  ],
  [
    'lone',
    'tent',
    'Lone camper',
    'Broadcast from Ranch Arena to a friend at Camp AC. Every other handheld starts at Ranch.',
  ],
  [
    'back',
    'radio',
    'Can camp reply?',
    'Send a direct message from that camper back to the stage. Wait for an acknowledgment.',
  ],
  [
    'across',
    'route',
    'Opposite corners',
    'Try a direct message from the far side of GA camping to Good Life across the grounds.',
  ],
  [
    'stages',
    'moon',
    'Sherwood to Tripolee',
    'Send a DM between stages while the three headliners draw most of the night crowd.',
  ],
  [
    'turnover',
    'walk',
    'Walk between stages',
    'All sets end together. Two minutes in, a friend from Sherwood broadcasts to one from Tripolee.',
  ],
  ['lane', 'route', 'Down a camp lane', 'Try a 108 m broadcast along a clear aisle in Camp Kilowatt.'],
  [
    'rows',
    'route',
    'Across parked rows',
    'Turn 90° and check roof obstruction over the same 108 m distance.',
  ],
  [
    'day',
    'sun',
    'Afternoon broadcast',
    'Test a message to everyone from the entrance with people spread across seven stages, paths and camps.',
  ],
];

export function relocate(base, id, point, name) {
  const p = base.nodes[id];
  if (p.beacon) {
    name = campAt(point.x, point.y);
    if (!name) throw Error('Camp beacons must stay inside a campground');
  }
  Object.assign(p, point, { name, moved: true });
  if (!p.beacon) {
    invalidateMotion(base);
    base.people[2 * p.person] = point.x;
    base.people[2 * p.person + 1] = point.y;
  }
}

// Select by location before computing ANY link budgets. Prefer an existing
// wearer within the target area. If no radio is there, give a radio to an
// attendee already there. Never add a person or put a wearer on a car roof.
function casting(base, c, site, eligible) {
  const counts = distribution(c, false);
  const taken = new Set();
  const owners = new Set(base.nodes.slice(0, c.users).map((p) => p.person));
  return (group, point = stages[group], name = point.name, wooded = false, prefer) => {
    const stage = stages[group];
    const score = (p) => {
      const underTrees = site?.canopy?.[(Math.floor(p.y) - LOW) * 2 * W + Math.floor(p.x) - LOW];
      const wrongCamp = group === 7 && campAt(p.x, p.y) !== name;
      return distance(p, point) + (prefer && !prefer(p) ? 20000 : 0) + (wrongCamp || (wooded && site?.canopy && !underTrees) ? 10000 : 0);
    };
    let best = Infinity,
      chosen = -1;
    for (let i = 0; i < c.users; i++) {
      const p = base.nodes[i];
      if (p.group !== group || taken.has(i) || (eligible && !eligible.has(i))) continue;
      const d = score(p);
      if (d < best) {
        best = d;
        chosen = i;
      }
    }
    const maxDistance = stage ? 32 : 15;
    if (best > maxDistance) {
      let candidate;
      const start = counts.slice(0, group).reduce((a, b) => a + b, 0);
      for (let person = start; person < start + counts[group]; person++) {
        if (owners.has(person)) continue;
        const p = { person, x: base.people[person * 2], y: base.people[person * 2 + 1] };
        const d = score(p);
        if (d < best) {
          best = d;
          candidate = p;
        }
      }
      if (candidate) {
        if (chosen < 0) {
          // With a tiny fleet borrow from the most represented group.
          const size = Array(9).fill(0);
          for (let i = 0; i < c.users; i++) if (!taken.has(i) && (!eligible || eligible.has(i))) size[base.nodes[i].group]++;
          chosen = base.nodes.findIndex(
            (p, i) => !p.beacon && !taken.has(i) && (!eligible || eligible.has(i)) && size[p.group] === Math.max(...size),
          );
        }
        const node = base.nodes[chosen];
        owners.delete(node.person);
        owners.add(candidate.person);
        Object.assign(node, candidate, { group });
        if (stage) {
          const angle = Math.atan2(stage.front[1] - node.y, stage.front[0] - node.x);
          node.fx = Math.cos(angle);
          node.fy = Math.sin(angle);
        }
      }
    }
    if (chosen < 0) throw Error('No attendee available in the selected area');
    const radio = base.nodes[chosen];
    radio.name = group === 7 ? campAt(radio.x, radio.y) : name;
    taken.add(chosen);
    return chosen;
  };
}

// Pick people before running RF. Keep their normal squad, including when
// a sparse fleet needs two of that squad's radios cast on occupied floors.
function walkingFriends(base, c, site, program) {
  const squads = squadRosters(c, base.nodes);
  let best = -1, pair;
  for (const roster of squads) {
    for (const [index, a] of roster.entries()) {
      const left = base.nodes[a].group;
      if (left === 0 || left >= stages.length) continue;
      for (const b of roster.slice(index + 1)) {
        const right = base.nodes[b].group;
        if (left === right || right === 0 || right >= stages.length) continue;
        const score = [left, right].filter(i => program.status[stages[i].name] === 'playing').length;
        if (score > best) { best = score; pair = [a, b]; }
        if (score === 2) return pair;
      }
    }
  }
  if (pair) return pair;
  const pick = casting(base, c, site, new Set(squads.find(ids => ids.length >= 2)));
  return [pick(1), pick(5)];
}

export function setup(c, id, site) {
  if (messages[id]) c = { ...c, festivalLayout: true };
  const program = Object.hasOwn(fridayPrograms, id) ? fridayPrograms[id] : null;
  const scene = program?.scene ?? (['gate', 'day', 'cars', 'back40'].includes(id)
    ? 'day'
    : id === 'lone' || id === 'back'
      ? 'solo'
      : 'night');
  const { stage, camp, split } = (c.festivalLayout ? festivalScenarios : scenarios)[scene];
  const config = programCrowd({
    ...c,
    scene,
    stage,
    camp,
    split: [...split],
    focus: 0,
    move: program ? true : !!c.move || id === 'turnover' || id === 'exit',
    ...(c.setMotion && (id === 'turnover' || id === 'exit') && { setMotion: 'all' }),
    ...(program && { setMotion: 'festival', venue2026: true }),
    turnover: !program && !!c.turnover && id !== 'turnover' && id !== 'exit',
    probeText: messages[id] || '',
    departureShare: id === 'exit' ? 20 : 0,
  }, id);
  const base = generate(config, site);
  if (program) base.festivalProgram = id;
  const find = (g) => base.nodes.findIndex((p) => p.group === g);
  let source = 0,
    friend = -1,
    dm = false;
  let group = [];
  const pick = casting(base, config, site);
  const offPath = p => !onWalkway(p.x, p.y);
  const campFriend = (y = 1146) => pick(7, { x: 765, y }, 'Kilowatt');
  switch (id) {
    case 'friday-meet':
      [source, friend] = walkingFriends(base, config, site, program);
      base.festivalMeetup = { people: [base.nodes[source].person, base.nodes[friend].person], stage: 0 };
      dm = true;
      break;
    case 'friday-arrival':
      // The nearest radio to the checkpoint can already be inside.
      source = pick(8, gatePosition(-14, 0), 'Main entrance', false, p => waitingGate(p.x, p.y) === 0);
      // Choose an audience spot before computing any link. The friend
      // waits through screening, rather than leaving with a passing crew.
      friend = pick(2, stages[2], stages[2].name, false, offPath);
      base.nodes[friend].stayUntil = 30 * 60;
      base.festivalMeetup = { people: [base.nodes[source].person], stage: 2 };
      dm = true;
      break;
    case 'friday-break':
      source = pick(7, { x: 765, y: 1146 }, 'Kilowatt', false, offPath);
      friend = pick(0, stages[0], stages[0].name, false, offPath);
      base.nodes[source].stayUntil = 4 * 3600;
      base.nodes[friend].stayUntil = 30 * 60;
      dm = true;
      break;
    case 'back40':
      source = pick(7, { x: 1434, y: 1233 }, 'Back 40');
      friend = campFriend();
      dm = true;
      break;
    case 'cars':
      source = campFriend(1074);
      friend = campFriend();
      dm = true;
      break;
    case 'gate':
      source = pick(8, { x: 904, y: 968 }, 'Main entrance');
      group = [pick(2), pick(5), pick(4), campFriend()];
      break;
    case 'woods':
      source = pick(5, stages[5], stages[5].name, true);
      friend = pick(2);
      dm = true;
      break;
    case 'jacket':
    case 'return':
      source = pick(1);
      friend = campFriend();
      if (id === 'return') [source, friend] = [friend, source];
      dm = true;
      break;
    case 'exit':
      base.departingStage = 0;
      source = pick(0);
      friend = pick(2);
      dm = true;
      break;
    case 'group':
      group = squadPeers(config, base.nodes, source);
      break;
    case 'lone':
      friend = c.users - 1;
      break;
    case 'back':
      source = c.users - 1;
      friend = 0;
      dm = true;
      break;
    case 'across':
      source = c.users - 1;
      friend = c.users - 2;
      dm = true;
      relocate(base, source, { x: 175, y: 796 }, 'Camp AC');
      relocate(base, friend, { x: 1586, y: 585 }, 'Good Life');
      break;
    case 'stages':
    case 'turnover':
      source = find(1);
      friend = find(2);
      dm = id === 'stages';
      break;
    case 'lane':
    case 'rows':
      source = c.users - 1;
      friend = c.users - 2;
      relocate(base, source, { x: 765, y: 1074 }, 'Kilowatt');
      relocate(base, friend, id === 'lane' ? { x: 837, y: 1074 } : { x: 765, y: 1146 }, 'Kilowatt');
      // Match headings to isolate the change in obstruction in the link budget.
      for (const i of [source, friend]) {
        delete base.nodes[i].fx;
        delete base.nodes[i].fy;
      }
      break;
    case 'day':
      relocate(base, source, { x: 894, y: 984 }, 'Main entrance');
      break;
    default:
      throw Error('Unknown journey');
  }
  return { config, base, source, friend, dm, group };
}
