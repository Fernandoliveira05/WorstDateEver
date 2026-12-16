// Camera clearance for the opening (pure). Checks sampled camera positions
// against the city footprints (city-bounds.json) and the bedroom's own
// colliders (scene.json), so no shot clips into architecture.
//
//   const report = checkCameraClearance(samples, { cityBounds, colliders });
//   report.ok, report.worst, report.violations
//
// `samples`: [{ t, state, position: [x, y, z] }]. Used by the dev-time guard in
// opening-shots.js (console.error) and by tools/opening-qa/capture-full.mjs,
// which fails the run loudly.

export const CLEARANCE_MARGINS = Object.freeze({
  building: .35, wall: .3, pole: .3, lamp: .3, wire: .12, tree: .05, plant: .05, sill: .06, skyline: 1, collider: .07
});

function boxDistance(p, box) {
  let sum = 0;
  for (let k = 0; k < 3; k++) {
    const d = Math.max(box.min[k] - p[k], 0, p[k] - box.max[k]);
    sum += d * d;
  }
  return Math.sqrt(sum);
}
const inside = (p, box, pad = 0) => p.every((v, k) => v >= box.min[k] - pad && v <= box.max[k] + pad);

/** Unrotated bedroom colliders from scene.json as world boxes. */
export function colliderBoxes(scene) {
  return (scene?.colliders ?? []).filter(collider => {
    const [x, y, z, w] = collider.rotation;
    // Glass panes (the window the camera enters through and the mirror on the
    // wall) are transparent; walls/frames behind them carry the solid checks.
    return Math.abs(x) < 1e-6 && Math.abs(y) < 1e-6 && Math.abs(z) < 1e-6 &&
      Math.abs(Math.abs(w) - 1) < 1e-6 && !collider.shape.sphere && collider.profileId !== 'room-glass';
  }).map(collider => {
    const c = collider.position.map((v, k) => v + collider.shape.position[k]);
    const s = collider.shape.size;
    return { min: c.map((v, k) => v - s[k] / 2), max: c.map((v, k) => v + s[k] / 2), tag: 'collider' };
  });
}

/**
 * @param {{t?:number, state?:string, position:number[]}[]} samples
 * @param {{cityBounds?: {items: object[]}, colliders?: {min:number[],max:number[]}[], opening?: {xMin,xMax,yMin,yMax}, margins?: object}} world
 *   opening: the window gap (bedroom-window.json `opening`); the house shell is
 *   only passable inside it.
 */
export function checkCameraClearance(samples, { cityBounds, colliders = [], opening = null, margins = CLEARANCE_MARGINS } = {}) {
  const items = (cityBounds?.items ?? []).filter(item => !['street', 'reserved'].includes(item.kind));
  const house = items.find(item => item.tag === 'player_house');
  // The bedroom interior: the union of the floor slab footprint up to the ceiling.
  const room = colliders.length ? {
    min: [Math.min(...colliders.map(b => b.min[0])), 0, Math.min(...colliders.map(b => b.min[2]))],
    max: [Math.max(...colliders.map(b => b.max[0])), Math.max(...colliders.map(b => b.max[1])), Math.max(...colliders.map(b => b.max[2]))]
  } : null;
  const violations = [];
  let worst = { distance: Infinity };
  for (const sample of samples) {
    const p = sample.position;
    for (const item of items) {
      if (item === house || item.tag === 'player_house') continue;
      const margin = margins[item.kind] ?? .3;
      const d = boxDistance(p, item) - margin;
      if (d < worst.distance) worst = { distance: d, tag: item.tag, kind: item.kind, t: sample.t, state: sample.state, position: p };
      if (d < 0) violations.push({ t: sample.t, state: sample.state, tag: item.tag, kind: item.kind, distance: +(d + margin).toFixed(3), position: p });
    }
    // The player's house is a solid shell except for the room behind the open window.
    if (house && inside(p, house) && !(room && inside(p, room, .02))) {
      // Allowed only through the window opening, which the colliders leave open.
      const blocked = colliders.some(box => inside(p, box, margins.collider));
      const pad = .06;
      const inGap = opening && p[0] > opening.xMin + pad && p[0] < opening.xMax - pad && p[1] > opening.yMin + pad && p[1] < opening.yMax - pad;
      if (blocked || !inGap) violations.push({ t: sample.t, state: sample.state, tag: 'player_house', kind: 'building', distance: 0, position: p });
    }
    for (const box of colliders) {
      const d = boxDistance(p, box) - margins.collider;
      if (d < worst.distance) worst = { distance: d, tag: 'bedroom collider', kind: 'collider', t: sample.t, state: sample.state, position: p };
      if (d < 0) violations.push({ t: sample.t, state: sample.state, tag: 'bedroom collider', kind: 'collider', distance: +(d + margins.collider).toFixed(3), position: p, box });
    }
  }
  return { ok: violations.length === 0, samples: samples.length, worst, violations };
}
