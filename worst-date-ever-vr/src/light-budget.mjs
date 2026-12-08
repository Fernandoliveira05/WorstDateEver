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
 * Real-time light policy (docs/perf-lossless-2026-12-07.md): the caps below
 * still decide WHICH lights light the frame (so the picture keeps its look),
 * but at most ONE of them is evaluated per fragment: the scene's shadow caster
 * (the bedroom's window sun, the venue key). The other lit lights are demoted
 * to the vertex-light slots (vertex-lights.mjs): same Lambert term, evaluated
 * per vertex, so the fragment loop pays for a single light.
 * Hemisphere/ambient terms are not capped: three evaluates them once per
 * fragment as a constant irradiance (a light probe), not in the light loop.
 *
 * Kept free of three.js imports so the selection can be unit tested.
 */
import { VERTEX_LIGHT_SLOTS, writeVertexLights } from './vertex-lights.mjs';

/**
 * Per-fragment caps per light kind, applied to the lights that are lit this
 * frame. Only a shadow-casting directional or spot light stays real time (and
 * `MAX_REALTIME_LIGHTS` keeps one of them); every other lit light goes to the
 * vertex slots. The counts are the same day and night, so no program
 * recompiles when the time of day or a lamp switches.
 */
export const REALTIME_LIGHT_CAPS = Object.freeze({
  PointLight: 0, SpotLight: 0, DirectionalLight: 0, RectAreaLight: 0,
  'PointLight+shadow': 0, 'SpotLight+shadow': 1, 'DirectionalLight+shadow': 1
});
export const MAX_REALTIME_LIGHTS = 1;

/**
 * Which lights light the bedroom/corridor (kinds without an entry are not
 * touched). Directional lights (room fill + A-Frame's default fill) and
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
 * Which venue lights light a date: the authored key plus A-Frame's fill and at
 * most two local lights. Only the shadowed key is per fragment; the fill and
 * the locals are vertex lights. Baked lighting and emissive fixtures carry the
 * rest of the venue.
 */
export function venueLightCaps() {
  return { PointLight: 2, SpotLight: 0 };
}

/** Hysteresis: a selected light keeps its slot until another beats it by this factor. */
export const KEEP_BIAS = 1.35;

export function lightKind(light) {
  return light.castShadow ? light.type + '+shadow' : light.type;
}

function influence(light, anchor, selected) {
  // A directional light reaches every surface: no distance falloff.
  if (light.isDirectionalLight) {
    const value = Math.max(0, Number(light.intensity ?? 1));
    return selected?.has(light) ? value * KEEP_BIAS : value;
  }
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
export function planLightBudget(lights, anchor, caps = BEDROOM_LIGHT_CAPS, previous = null, { maxRealtime = Infinity, prefer = null } = {}) {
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
  // Across kinds: never more than `maxRealtime` per-fragment lights.
  const realtime = [...keep].filter(light => !light.isAmbientLight && !light.isHemisphereLight && !light.isLightProbe);
  if (realtime.length > maxRealtime) {
    // `prefer` (a lightKind) wins regardless of influence: the warm-up uses it
    // to compile the programs of every kind the real-time slot can take.
    const rank = light => (prefer && lightKind(light) === prefer ? 1e9 : 0) + influence(light, anchor, previous);
    realtime.sort((a, b) => rank(b) - rank(a));
    for (const light of realtime.slice(maxRealtime)) {
      keep.delete(light);
      drop.push(light);
      counts[lightKind(light)]--;
    }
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
/**
 * `caps` may be a function, re-read every frame (the bedroom budget does not
 * apply during a date, whose venue already planned its lights).
 */
export function createLightBudget({
  caps = BEDROOM_LIGHT_CAPS, enabled = () => true, refreshFrames = 30, sharedLayer = MIRROR_LAYER,
  realtimeCaps = REALTIME_LIGHT_CAPS, maxRealtime = MAX_REALTIME_LIGHTS, vertexLights = null
} = {}) {
  let depth = 0;
  let frame = 0;
  let lights = [];
  let previous = null;
  const hidden = [];
  const stats = { active: false, counts: {}, hidden: 0, vertexLights: 0 };
  let previousVertex = null;
  let previousRealtime = null;
  let prefer = null;
  const anchor = { x: 0, y: 0, z: 0 };

  function refresh(scene) {
    lights = [];
    const table = typeof caps === 'function' ? caps() : caps;
    scene.traverse(object => {
      if (!object.isLight || object.isAmbientLight || object.isHemisphereLight) return;
      lights.push(object);
      // Every pass must see the same kept lights, or the per-pass counts (and
      // program keys) differ: the mirror camera only sees `sharedLayer`.
      if (sharedLayer !== null && table[lightKind(object)] !== undefined) object.layers?.enable(sharedLayer);
    });
  }

  return {
    stats,
    apply(scene, camera) {
      if (depth++ > 0) return;
      stats.active = false;
      if (!scene || !enabled()) {
        // Disabled: three renders every light per fragment, so the vertex
        // slots must not add them a second time.
        if (vertexLights) { vertexLights.fill(0); stats.vertexLights = 0; }
        return;
      }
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
      // 1. Which lights light this frame (unchanged look).
      const plan = planLightBudget(candidates, anchor, typeof caps === 'function' ? caps() : caps, previous);
      previous = plan.keep;
      let counts = plan.counts;
      const off = plan.drop;
      if (vertexLights) {
        // 2. Of those, one shadow caster stays per fragment; the rest keep
        // lighting the scene through the vertex slots, most influential first.
        const realtime = planLightBudget([...plan.keep], anchor, realtimeCaps, previousRealtime, { maxRealtime, prefer });
        previousRealtime = realtime.keep;
        counts = realtime.counts;
        const ranked = realtime.drop.filter(light => Number(light.intensity ?? 1) > 0)
          .sort((a, b) => influence(b, anchor, previousVertex) - influence(a, anchor, previousVertex));
        stats.vertexLights = writeVertexLights(vertexLights, ranked);
        previousVertex = new Set(ranked.slice(0, VERTEX_LIGHT_SLOTS));
        off.push(...realtime.drop);
      }
      for (const light of off) { light.visible = false; hidden.push(light); }
      stats.active = true;
      stats.counts = counts;
      stats.hidden = off.length;
    },
    restore() {
      if (depth === 0) return;
      if (--depth > 0) return;
      for (const light of hidden) light.visible = true;
      hidden.length = 0;
    },
    /**
     * Run `fn` with the budget applied (e.g. around renderer.compile).
     * `preferKind` forces that kind into the real-time slot for this call, so
     * a warm-up can link the programs of every variant up front.
     */
    around(scene, camera, fn, preferKind = null) {
      const saved = previousRealtime;
      if (preferKind) { prefer = preferKind; previousRealtime = null; frame = 0; }
      this.apply(scene, camera);
      try { return fn(); } finally {
        this.restore();
        if (preferKind) { prefer = null; previousRealtime = saved; frame = 0; }
      }
    },
    /**
     * The kinds the single real-time slot can hold in `scene` (e.g. the
     * bedroom's sun by day and its moon spot by night). three keys programs
     * by light kind, so each is a separate program set; warming all of them
     * keeps the day/night switch from relinking every material in one frame.
     */
    realtimeVariants(scene) {
      const kinds = new Set();
      scene.traverse(object => {
        if (!object.isLight || object.isAmbientLight || object.isHemisphereLight) return;
        const kind = lightKind(object);
        if (realtimeCaps[kind] > 0) kinds.add(kind);
      });
      return [...kinds];
    },
    invalidate() { lights = []; }
  };
}
