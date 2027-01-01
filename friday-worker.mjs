// A finite replay needs the exact receiver positions and terrain for its
// packet fields. Store the changes at each requested minute, without serializing
// everyone's full four-hour itinerary. A custom run still uses the live route.
import { densityOf } from './rf.mjs';

export function captureFrames(scans, frame, trial) {
  const base = scans[0].movementBase;
  const minutes = new Set([frame, ...trial.events.map(e => e.snapshot)]);
  const frames = {};
  for (const i of minutes) {
    const { people, nodes } = scans[i];
    const changed = [];
    for (let k = 0; k < people.length; k += 2) {
      if (people[k] !== base.people[k] || people[k + 1] !== base.people[k + 1])
        changed.push(k, people[k], people[k + 1]);
    }
    const radios = [];
    nodes.forEach(({ x, y, fx, fy, name }, k) => {
      const p = base.nodes[k];
      if (p.x !== x || p.y !== y || p.fx !== fx || p.fy !== fy || p.name !== name)
        radios.push([k, { x, y, fx, fy, name }]);
    });
    frames[i] = { changed: Float32Array.from(changed), radios };
  }
  return frames;
}

// Expand only the density grids needed by coverage or a visible transmission.
// A replay may jump to the last event before asking for any earlier fields.
export function replayFrames(base, site, frames) {
  const route = [];
  for (const [minute, { changed, radios }] of Object.entries(frames)) {
    let terrain, people;
    const nodes = base.nodes.slice();
    for (const [index, pose] of radios) nodes[index] = { ...nodes[index], ...pose };
    route[minute] = {
      nodes,
      get people() {
        if (!people) {
          people = base.people.slice();
          for (let i = 0; i < changed.length; i += 3) {
            people[changed[i]] = changed[i + 1];
            people[changed[i] + 1] = changed[i + 2];
          }
        }
        return people;
      },
      get terrain() {
        return terrain ??= { ...site, density: densityOf(this.people) };
      },
    };
  }
  return route;
}
