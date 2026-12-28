import { movementKeys } from './load-controls.mjs';

// Live edits become the shared setup. Timed experiments have their own
// draft until explicitly applied. Clocks, queues and measurements never
// cross between runs. Preserve the original selection if nothing changed.
export function loadSession(c, base, selection) {
  const map = { settings: { ...c }, base, selection };
  const drafts = new Map();
  const layout = {};
  let active, shared;

  // Keep the bound object identities for the sliders and map. Optional
  // scenario fields (e.g. departingStage) must disappear on replacement.
  function replace(target, next) {
    for (const key of Object.keys(target)) if (!Object.hasOwn(next, key)) delete target[key];
    Object.assign(target, next);
  }
  function select(continuous, current) {
    if (active !== undefined) {
      drafts.set(active, { settings: { ...c }, base: { ...layout }, selection: current });
    }
    const draft = drafts.get(continuous);
    replace(c, draft?.settings ?? { ...map.settings, split: [...map.settings.split] });
    replace(
      layout,
      draft?.base ?? {
        ...base,
        nodes: base.nodes.map((node) => ({ ...node })),
        // Each view keys a separate resize history in growth.mjs. Movement
        // copies coordinates before walking, so the 50k-person buffer can
        // be shared read-only without sharing radio identities or edits.
        people: base.people.subarray(),
      },
    );
    active = continuous;
    return draft?.selection ?? map.selection;
  }
  select(true);
  return {
    base: layout,
    select,
    // Save the live radio identities too. A size change can move a beacon
    // to a new index or remove the old recipient. Never retain the binding
    // object itself: select() replaces its fields on the next tab change.
    commit(current) {
      shared = { settings: { ...c }, base: { ...layout }, selection: { ...current } };
    },
    restore() {
      replace(c, shared?.settings ?? map.settings);
      drafts.clear();
      if (!shared) return { base, ...map.selection };
      return { ...map.selection, ...shared.selection, base: shared.base,
        changed: true,
        walkChanged: movementKeys.some(k => map.settings[k] !== shared.settings[k]) };
    },
  };
}
