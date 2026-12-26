// Load experiments borrow the control bindings, never the map's editable
// radios. Only the selected settings and fleet survive a tab change. A
// packet clock, queued sends and measurements always belong to one run.
export function loadSession(c, base, selection) {
  const map = { settings: { ...c }, base, selection };
  const drafts = new Map();
  const layout = {};
  let active;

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
    restore() {
      replace(c, map.settings);
      drafts.clear();
      return { base, ...map.selection };
    },
  };
}
