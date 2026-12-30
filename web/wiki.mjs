// Use the same wiki as the main Help link, including on subpath deployments.
// Keep all in-app destinations here so the site check can verify their anchors.
export const topics = {
  messages: ['faq.html#sending-messages', 'Broadcasts, groups and DMs'],
  replay: ['faq.html#reading-a-replay', 'Hops and playback timing'],
  misses: ['faq.html#why-did-nearby-radios-miss-my-message', 'Why nearby radios can miss a message'],
  traffic: ['faq.html#network-load', 'Live traffic and map sends'],
  reach: ['live-reach.html', 'How congestion changes reach'],
  burst: ['burst-recovery.html', 'Why traffic continues after Stop'],
  relayMix: ['relay-mix.html', 'What the relay share means'],
  saving: ['faq.html#what-can-i-save', 'Presets and downloaded results'],
  firmware: ['firmware.html#which-software-is-modeled', 'EF27 and Meshtastic compared'],
  experiments: ['patches.html', 'Experimental firmware patches'],
  gps: ['demand-validation.html#why-channel-order-matters', 'How GPS sharing changes traffic'],
  demand: ['demand-validation.html', 'Traffic and GPS assumptions'],
  dynamics: ['dynamics.html', 'Movement, squads and GPS traffic'],
  squads: ['squads.html', 'Squad sizes and radio placement'],
  sherwood: ['sherwood.html', 'Test a broadcast from Sherwood Court'],
  sherwoodRF: ['sherwood-rf.html', 'Compare collisions and coverage at Sherwood'],
  cards: ['card-evidence.html', 'T1000-E and X1 radio measurements'],
  meter: ['channel-use.html#read-the-chart', 'How to read channel utilization'],
  settings: ['configuration.html', 'Choosing radio settings'],
  route: ['simulation.html#reading-a-route', 'How the simulator traces a route'],
  terrain: ['simulation.html#ground-trees-and-camps', 'Terrain, trees and parked cars'],
  waterRoad: ['water-road.html', 'Elevation near the Giving Tree'],
  battery: ['simulation.html#hardware-and-battery', 'Hardware and battery estimates'],
  beacons: ['beacons.html#why-a-beacon-can-stay-silent', 'When a beacon forwards a packet'],
  placement: ['beacons.html#choosing-camp-sites-with-optimize-placement', 'How beacon placement is tested'],
  incoming: ['beacons.html#who-can-reach-this-radio', 'Testing incoming messages'],
  buildings: ['structures.html', 'How vendor rows and buildings are modeled'],
  fences: ['structures.html#chain-link-and-black-fabric', 'Venue fences and the maze'],
  audit: ['realism.html', 'What the 2026 simulation can tell us'],
};

export function wikiLinks(...keys) {
  const root = globalThis.document?.getElementById('notes')?.getAttribute('href') ?? './wiki/';
  const links = keys.map(key => {
    const [path, label] = topics[key];
    return `<a href="${root}${path}" target="_blank" rel="noopener">${label}<span aria-hidden="true">→</span></a>`;
  });
  return `<div class="wiki-links"><b>In the wiki <small>· opens in a new tab</small></b>${links.join('')}</div>`;
}
