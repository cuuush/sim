import { firmwareConfig } from './firmware.mjs';
import { distribution, stages } from './audiences.mjs';

// Friday's published timetable, interpreted in Rothbury local time. The late
// snapshot falls on Saturday's calendar date but belongs to Friday's bill.
// https://edmidentity.com/wp-content/uploads/2026/06/Electric-Forest-2026-Friday-Set-Times-819x1024.jpeg
// "Carousel Club" is the internal stage key for the 2026 Center Stage site.
export const fridayPrograms = {
  'friday-arrival': {
    scene: 'day',
    requestMinute: 16 * 60,
    pathSet: 'friday-arrival',
    plan: 'A friend is already at Tripolee. The person coming through the main entrance checks where to look.',
    shortTime: 'Fri · 4 pm ET',
    time: 'Friday, June 26 at 4:00 pm ET',
    note: 'The timetable lists Tripolee gates at noon and venue gates at 2 pm. Ranch and the Observatory start at 4:30 pm. The starting layout assumes a quarter of their Afternoon audiences are already waiting.',
    status: {
      'Ranch Arena': 'beforeFirst',
      'Sherwood Court': 'playing',
      Tripolee: 'playing',
      'Carousel Club': 'changeover',
      'The Observatory': 'beforeFirst',
      Honeycomb: 'playing',
      'Grand Artique': 'changeover',
    },
  },
  'friday-break': {
    scene: 'night',
    requestMinute: 24 * 60 + 30,
    pathSet: 'friday-break',
    plan: 'One friend has turned in at Kilowatt. Another has stayed for the Ranch set. They check in before deciding whether to wait up.',
    shortTime: 'Sat · 12:30 am ET',
    time: 'Saturday, June 27 at 12:30 am ET (Friday night)',
    note: 'The timetable puts GRiZ at Ranch. At Sherwood Court, Passion Pit finishes at midnight and Sammy Virji starts at 2:15 am. The starting layout assumes about a tenth of its Peak night audience stays during the break.',
    status: {
      'Ranch Arena': 'playing',
      'Sherwood Court': 'longBreak',
      Tripolee: 'playing',
      'Carousel Club': 'changeover',
      'The Observatory': 'playing',
      Honeycomb: 'playing',
      'Grand Artique': 'playing',
    },
  },
};

// Same published afternoon bill, with a different cast and question.
fridayPrograms['friday-meet'] = {
  ...fridayPrograms['friday-arrival'],
  pathSet: 'friday-meet',
  plan: 'Two friends split up during the afternoon. They already agreed to meet at Ranch by 4:25 for its 4:30 start. A DM checks in while they walk.',
  deadlineMinute: 16 * 60 + 25,
};

// Dates are local to the 2026 festival. The standard single request happens
// 130 seconds into the model, after a shared radio and walking warm-up.
export const programRequestAt = 130;
export function festivalClock(program, modelSeconds, seconds = true) {
  const tick = Math.floor(program.requestMinute * 60 + modelSeconds - programRequestAt);
  const days = ['Fri', 'Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu'];
  const day = days[((Math.floor(tick / 86400) % 7) + 7) % 7];
  const local = ((tick % 86400) + 86400) % 86400;
  const hour = Math.floor(local / 3600);
  const two = n => String(n).padStart(2, '0');
  return day + ' ' + (hour % 12 || 12) + ':' + two(Math.floor(local / 60) % 60) +
    (seconds ? ':' + two(local % 60) : '') + (hour < 12 ? ' am' : ' pm') + ' ET';
}

// Community-recommended radio settings, run with the available upstream
// firmware model. Squad/GPS adoption and replies are sensitivity inputs.
export function fridayFleet(c) {
  return { ...firmwareConfig(c, 'stock'), preset: 'MediumFast', hops: 3, relay: 100,
    eventMode: false, efExperiment: false, positionProfile: 'flagsOff', positionSeconds: 3600,
    gpsSeconds: 30, smartEnabled: true, smartTime: 30, smartDistance: 100,
    privatePositionShare: 50, forestPositions: false, squadShare: 65, squadKeysByCrew: true,
    conversationReplyShare: 35, mixedTraffic: true, chatSize: 0, shortTexts: false,
    messagesPerHour: null, textMix: null, traffic: 1, burst: 0 };
}

// These factors describe a demand hypothesis, separate from the published
// program. People remaining at an idle floor are waiting or lingering.
const audienceRetention = { playing: 1, changeover: 0.5, beforeFirst: 0.25, longBreak: 0.1 };

export function programCrowd(config, id) {
  if (!Object.hasOwn(fridayPrograms, id)) return config;
  const { scene, status } = fridayPrograms[id];
  const weights = stages.map((stage, i) => config.split[i] * audienceRetention[status[stage.name]]);
  const sum = values => values.reduce((total, value) => total + value, 0);
  const stage = Math.round(config.stage * sum(weights) / sum(config.split));
  // Keep the base camp-to-public-space ratio for people away from the
  // seven floors. In an all-stage input, use public spaces for the excess.
  const camp = config.stage === 100 ? 0 : Math.round((100 - stage) * config.camp / (100 - config.stage));
  // Use the existing largest-remainder partition so the seven percentages
  // remain integers accepted by the settings form and sum to exactly 100.
  const split = distribution({ scene, users: 100, stage: 100, camp: 0, split: weights }).slice(0, stages.length);
  return { ...config, scene, stage, camp, split };
}
