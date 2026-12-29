// Pipe this output to compare_itm.py. Exclude all terms except ground and
// geometry. The profile endpoints are the same ground heights used by RF.
import { pathToFileURL } from 'node:url';
const root = pathToFileURL(process.cwd() + '/');
const { webDefaults, festivalScenarios, generate, random, distance } = await import(new URL('web/scene.mjs',root));
const { pathLoss, densityOf, index } = await import(new URL('web/rf.mjs',root));
const { siteData } = await import(new URL('scripts/radio_audit.mjs',root));
const site = siteData();
for (const scene of ['day','night']) {
  const c = { ...webDefaults, ...festivalScenarios[scene], scene, move:false };
  const {people, nodes} = generate(c, site);
  const surface = {...site, density:densityOf(people)};
  const rng = random(19101), selected = new Set();
  while (selected.size < 10000) {
    const i = Math.floor(rng() * nodes.length), j = Math.floor(rng() * nodes.length);
    const key = Math.max(i,j)*nodes.length + Math.min(i,j);
    if (i===j || selected.has(key)) continue;
    selected.add(key);
    const a = nodes[i], b = nodes[j];
    if (distance(a,b) <= 1000) continue;
    const d = pathLoss(surface,c,a,b,[]);
    const intervals = Math.ceil(d.d/3);
    const profile = [intervals, d.d/intervals];
    for(let k=0; k<=intervals; k++) {
      const u = k/intervals;
      profile.push(+site.ground[index(a.x+(b.x-a.x)*u, a.y+(b.y-a.y)*u)].toFixed(1));
    }
    console.log(JSON.stringify([scene,d.ha,d.hb,d.fs+d.bounce+d.terrain,profile]));
  }
}
