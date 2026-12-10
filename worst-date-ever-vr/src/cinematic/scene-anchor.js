// Named scene anchors for the opening. Shots read anchors by name
// ("opening.window_landing", "gameplay.wake_spawn", …) instead of hard-coded
// world coordinates, so the city or bedroom can be replaced by re-measuring.
//
// Three ways to provide an anchor:
//   registry.set(name, { position:[x,y,z], target?:[x,y,z], ...extra })  // static data
//   registry.track(name, object3D, { offset?, target? })                  // live transform
//   <a-entity scene-anchor="name: opening.city_start; target: 0 0 -10">    // markup
// Overrides (e.g. from a JSON config) win over measured values:
//   registry.override({ 'opening.window_exterior': { position: [...] } })

export const OPENING_ANCHOR_NAMES = Object.freeze([
  'opening.city_start',
  'opening.bird_follow_start',
  'opening.bird_pov_start',
  'opening.flight_route',
  'opening.house_approach',
  'opening.window_exterior',
  'opening.window_landing',
  'opening.window_interior',
  'opening.bed_focus',
  'opening.phone_focus',
  'gameplay.wake_spawn'
]);

const registries = new Set();
const markup = new Set();

export function createAnchorRegistry(THREE) {
  const statics = new Map();
  const tracked = new Map();
  const overrides = new Map();
  const listeners = new Set();
  const scratch = new THREE.Vector3();
  const registry = {
    set(name, value) {
      statics.set(name, Object.freeze({ ...value }));
      for (const listener of listeners) listener(name);
      return registry;
    },
    setAll(entries) {
      for (const [name, value] of Object.entries(entries)) registry.set(name, value);
      return registry;
    },
    /** Live anchor following an Object3D's world transform. */
    track(name, object, { offset = null, target = null, extra = {} } = {}) {
      tracked.set(name, { object, offset, target, extra });
      for (const listener of listeners) listener(name);
      return registry;
    },
    override(entries = {}) {
      for (const [name, value] of Object.entries(entries)) overrides.set(name, value);
      for (const listener of listeners) for (const name of Object.keys(entries)) listener(name);
      return registry;
    },
    has(name) { return statics.has(name) || tracked.has(name) || overrides.has(name); },
    /** Plain `{ position:[...], target?:[...], ... }` or null. */
    get(name) {
      let value = null;
      const live = tracked.get(name);
      if (live) {
        live.object.updateWorldMatrix(true, false);
        const position = live.object.localToWorld(scratch.set(...(live.offset ?? [0, 0, 0]))).toArray();
        const target = Array.isArray(live.target) ? live.target
          : live.target ? live.object.localToWorld(scratch.set(...live.target.local)).toArray() : undefined;
        value = { position, ...(target ? { target } : {}), ...live.extra };
      } else if (statics.has(name)) value = statics.get(name);
      const override = overrides.get(name);
      return override ? { ...(value ?? {}), ...override } : value;
    },
    vector(name, field = 'position') {
      const value = registry.get(name)?.[field];
      return value ? new THREE.Vector3().fromArray(value) : null;
    },
    names() { return [...new Set([...statics.keys(), ...tracked.keys(), ...overrides.keys()])].sort(); },
    missing(required = OPENING_ANCHOR_NAMES) { return required.filter(name => !registry.has(name)); },
    onChange(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    snapshot() { return Object.fromEntries(registry.names().map(name => [name, registry.get(name)])); },
    dispose() { registries.delete(registry); listeners.clear(); }
  };
  registries.add(registry);
  for (const component of markup) component.publish();
  return registry;
}

/** Registers the `scene-anchor` A-Frame component (markup anchors). */
export function registerSceneAnchorComponent(AFRAME) {
  if (AFRAME.components['scene-anchor']) return;
  AFRAME.registerComponent('scene-anchor', {
    schema: { name: { type: 'string' }, target: { type: 'vec3', default: null } },
    init() { markup.add(this); this.publish(); },
    remove() { markup.delete(this); },
    update() { this.publish(); },
    publish() {
      const { name, target } = this.data;
      if (!name) return;
      for (const registry of registries) {
        registry.track(name, this.el.object3D, target ? { target: { local: [target.x, target.y, target.z] } } : {});
      }
    }
  });
}
