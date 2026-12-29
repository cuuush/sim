// Read-only point probes for test planning. Run from the simulator root.
// Receiver points have no simulated owners. No pair shadow or packet traffic.
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
const root = pathToFileURL(process.cwd() + '/');
const { webDefaults, festivalScenarios, generate, M } = await import(new URL('web/scene.mjs',root));
const { pathLoss, densityOf } = await import(new URL('web/rf.mjs',root));
const { siteData } = await import(new URL('scripts/radio_audit.mjs',root));
const { structures } = await import(new URL('web/structures.mjs',root));
const { obstructed } = await import(new URL('web/venue-crowd.mjs',root));
const { sensitivities } = await import(new URL('web/receivers.mjs',root));
const site = siteData();
const clip = (x,y) => ({ x, y, carry:0, radioHeight:1.22 });
const round = v => Math.round(10*v)/10;
function front(name, back = 12) {
  const s = structures.find(r => r.name.startsWith(name) && r.kind === 'stage');
  const a = (s.angle + (name === 'Tripolee' ? 180 : 0))*Math.PI/180;
  return clip(s.x - Math.sin(a)*(s.depth/2 + back)/M, s.y + Math.cos(a)*(s.depth/2 + back)/M);
}
for(const scene of ['day','night']) {
  const c = {...webDefaults,...festivalScenarios[scene],scene,move:false};
  const {people} = generate(c,site), threshold = sensitivities(c).t1000;
  const surface = {...site,density:densityOf(people)};
  const court = front('Sherwood Court');
  assert(!obstructed(court));
  for(const name of ['Center Stage','Ranch Arena','Tripolee','The Observatory','Grand Artique','Honeycomb','Good Life Stage']) {
    const friend = front(name);
    const offsets = [];
    for(const [tx,rx] of [[court,friend],[friend,court]]) {
      for(const dx of [-3,0,3]) for(const dy of [-3,0,3]) {
        if(dx===0 && dy===0) continue;
        const pos = clip(rx.x + dx/M,rx.y + dy/M);
        if (!obstructed(pos)) offsets.push(pathLoss(surface,c,tx,pos,[]).rssi-threshold);
      }
    }
    if (obstructed(friend)) { console.log('blocked test point', name); continue; }
    const hits = [];
    const p = pathLoss(surface,c,court,friend,[],null,hits);
    console.log(JSON.stringify({scene,name,xy:[court.x,court.y,friend.x,friend.y].map(round),
      distance:round(p.d), ground:[p.za-p.ha,p.zb-p.hb].map(round),fs:round(p.fs), bounce:round(p.bounce),
      terrain:round(p.terrain), structures:round(p.structure), strongest:p.dominant,
      canopy:round(p.canopy), trees:round(p.forest), crowd:round(p.crowd), body:round(p.body),
      gain:round(p.gain), margin:round(p.rssi-threshold),
      shiftedMargins:[Math.min(...offsets),Math.max(...offsets)].map(round),
      multipleLoss: hits.filter(h=>h.excess>0).length}));
  }
}

// Compare *only* idealized edges in free space, to isolate lateral bypass.
// ITU-R P.526-16 §5.1 eq. (72) describes thin, opaque, finite-width
// screens. A real box truck, raised wall or mesh requires other terms.
const { wavelength, knife } = await import(new URL('web/rf.mjs',root));
const r = Math.sqrt(wavelength*50*50/100);
const edge = offset => knife(Math.SQRT2*offset/r);
for(const width of [2.5, 7.6, 36]) {
  const height = 3.6;
  const top = edge(height-1.22), side = edge(width/2);
  const average = -10*Math.log10(10**(-top/10) + 2*10**(-side/10));
  console.log('100 m isolated panel', { width, height, radius: round(r), top: round(top), average: round(average) });
}

// Smooth-plane contribution alone. Test the two published mast combinations
// before applying local terrain, vegetation, bodies or hardware differences.
const { reflection } = await import(new URL('web/rf.mjs',root));
for (const range of [100,300,500,1000]) {
  const low = reflection(range,1.5,1.5), high = reflection(range,3.5,2.5);
  const clip = reflection(range,1.22,1.22), mast = reflection(range,1.22,3);
  console.log('flat-ground difference', {range, bilateral: round(low-high), clipToMast: round(clip-mast)});
}
