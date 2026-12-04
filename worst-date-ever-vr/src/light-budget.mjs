/**
 * Per-frame light budget for the bedroom and the corridor.
 *
 * three.js bakes the number of lights of each kind (point, spot, directional,
 * with/without shadow) into every shader program's cache key. The night story
 * turned on two street spots and three corridor/shop points, so switching to
 * night changed the counts and recompiled every bedroom material in one frame
 * (5.4 s on a desktop GPU, the "night lags" report). It also left eight lights
 * in every lit fragment's loop, which the Quest 2 GPU pays per pixel.
 *
 * The budget keeps, per kind, only the `cap` most influential lights for the
 * frame (intensity over squared distance to the viewer, with hysteresis so
 * two similar lights do not flicker), hides the rest just for the render and
 * restores them afterwards. With every capped kind authored to have at least
 * `cap` candidates day and night, the per-kind counts never change, so no
 * program recompiles when the time of day or a lamp switches.
 *
 * Kept free of three.js imports so the selection can be unit tested.
 */

/**
 * Caps per light kind for the bedroom/corridor (kinds without an entry are
 * not touched). Directional lights (room fill + A-Frame's default fill) and
 * the shadowed window spot are the same day and night.
 *  - PointLight 2: the most influential of the phone glow, the cold room fill,
 *    the bedside/lava lamps, the corridor lamps and the candy-shop light.
 *  - SpotLight 0: the two night street lamps only light the road outside the
 *    window; the emissive lanterns carry that look for free.
 */
export const BEDROOM_LIGHT_CAPS = Object.freeze({ PointLight: 2, SpotLight: 0 });

/** The bedroom mirror renders only this layer (bedroom-scenery.js). */
export const MIRROR_LAYER = 27;

/**
 * Venue date caps. A date scene already has two directional lights (the
 * authored key plus A-Frame's fill); the budget is four per-fragment lights, so
 * at most two local lights may survive.
 *  - sushi/bistro/picnic: the two nearest point lights by the table; the
 *    emissive lamps and neon carry the rest of the room.
 *  - bar: the table spotlight is part of the authored look, plus one neon/shelf
 *    point. The other neon tubes stay emissive.
 */
export function venueLightCaps(venueId) {
  return venueId === 'bar'
    ? { PointLight: 1, SpotLight: 1 }
    : { PointLight: 2, SpotLight: 0 };
}

/** Hysteresis: a selected light keeps its slot until another beats it by this factor. */
export const KEEP_BIAS = 1.35;

export function lightKind(light) {
  return light.castShadow ? light.type + '+shadow' : light.type;
}

function influence(light, anchor, selected) {
  const position = light.userData?.budgetPosition ?? light.position ?? {};
  const x = (position.x ?? 0) - anchor.x;
  const y = (position.y ?? 0) - anchor.y;
  const z = (position.z ?? 0) - anchor.z;
  const value = Math.max(0, Number(light.intensity ?? 1)) / (1 + x * x + y * y + z * z);
  return selected?.has(light) ? value * KEEP_BIAS : value;
}

/**
 * Pick the lights to keep. `lights` are the candidates three would render
 * this frame (visible ancestors, layer enabled). Returns the kept set and the
 * lights to hide; `previous` (the last kept set) provides hysteresis.
 */
export function planLightBudget(lights, anchor, caps = BEDROOM_LIGHT_CAPS, previous = null) {
  const byKind = new Map();
  for (const light of lights) {
    const kind = lightKind(light);
    if (!byKind.has(kind)) byKind.set(kind, []);
    byKind.get(kind).push(light);
  }
  const keep = new Set();
  const drop = [];
  const counts = {};
  for (const [kind, group] of byKind) {
    const cap = caps[kind];
    if (cap === undefined || group.length <= cap) {
      for (const light of group) keep.add(light);
      counts[kind] = group.length;
      continue;
    }
    group.sort((a, b) => influence(b, anchor, previous) - influence(a, anchor, previous));
    group.forEach((light, index) => (index < cap ? keep.add(light) : drop.push(light)));
    counts[kind] = cap;
  }
  return { keep, drop, counts };
}

function chainVisible(object) {
  for (let node = object; node; node = node.parent) if (node.visible === false) return false;
  return true;
}

/**
 * Runtime wrapper: call `apply(scene, camera)` from the scene's
 * onBeforeRender and `restore()` from its onAfterRender. Nested renders (the
 * bedroom mirror renders the scene inside the main pass) reuse the outer
 * frame's selection so both passes share the same programs.
 */
export function createLightBudget({ caps = BEDROOM_LIGHT_CAPS, enabled = () => true, refreshFrames = 30, sharedLayer = MIRROR_LAYER } = {}) {
  let depth = 0;
  let frame = 0;
  let lights = [];
  let previous = null;
  const hidden = [];
  const stats = { active: false, counts: {}, hidden: 0 };
  const anchor = { x: 0, y: 0, z: 0 };

  function refresh(scene) {
    lights = [];
    scene.traverse(object => {
      if (!object.isLight || object.isAmbientLight || object.isHemisphereLight) return;
      lights.push(object);
      // Every pass must see the same kept lights, or the per-pass counts (and
      // program keys) differ: the mirror camera only sees `sharedLayer`.
      if (sharedLayer !== null && caps[lightKind(object)] !== undefined) object.layers?.enable(sharedLayer);
    });
  }

  return {
    stats,
    apply(scene, camera) {
      if (depth++ > 0) return;
      stats.active = false;
      if (!scene || !enabled()) return;
      if (frame++ % refreshFrames === 0 || !lights.length) refresh(scene);
      const elements = camera?.matrixWorld?.elements;
      if (elements) { anchor.x = elements[12]; anchor.y = elements[13]; anchor.z = elements[14]; }
      const candidates = [];
      for (const light of lights) {
        if (!light.parent || !chainVisible(light)) continue;
        if (camera?.layers && light.layers && !light.layers.test(camera.layers)) continue;
        const world = light.matrixWorld?.elements;
        if (world && light.userData) light.userData.budgetPosition = { x: world[12], y: world[13], z: world[14] };
        candidates.push(light);
      }
      const plan = planLightBudget(candidates, anchor, caps, previous);
      previous = plan.keep;
      for (const light of plan.drop) { light.visible = false; hidden.push(light); }
      stats.active = true;
      stats.counts = plan.counts;
      stats.hidden = plan.drop.length;
    },
    restore() {
      if (depth === 0) return;
      if (--depth > 0) return;
      for (const light of hidden) light.visible = true;
      hidden.length = 0;
    },
    /** Run `fn` with the budget applied (e.g. around renderer.compile). */
    around(scene, camera, fn) {
      this.apply(scene, camera);
      try { return fn(); } finally { this.restore(); }
    },
    invalidate() { lights = []; }
  };
}
