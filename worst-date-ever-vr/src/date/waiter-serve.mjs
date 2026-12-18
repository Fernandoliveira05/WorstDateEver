/**
 * Pure math and data for the waiters' serving cycle.
 *
 * Nothing here imports three.js, cannon-es or the DOM:
 *   - `SERVING_PROP_MAP` maps every restaurant menu item to the game's
 *     existing interactable tableware props (the waiter moves the real prop,
 *     never a decorative copy);
 *   - placement math computes the rest pose on the real tabletop collider,
 *     inside its edges and clear of the other props;
 *   - facing math orients the waiter toward the table centre so the place
 *     animation is never performed with their back to the diners;
 *   - timings are shared by the table service and the wrong-order event.
 */

export const PLACE_MARGIN = 0.006;
// At least 2 cm clear of the menu and every other prop (real bounds).
export const PLACE_CLEARANCE = 0.02;
// Maximum gap between the serving wrist point and the prop bounds (the probe
// requires < 4 cm throughout carry/release). The wrist grips the dish at its
// rim: horizontally just outside the narrowest half-extent, vertically inside
// the dish's height bounds.
export const HAND_BOUNDS_GAP = 0.038;

/** Horizontal wrist-to-prop-centre offset for a dish gripped at its rim. */
export function handOutDistance(size = [.1, .05, .1]) {
  return Math.min(size[0], size[2]) / 2 + HAND_BOUNDS_GAP;
}

/** Vertical wrist offset above the prop centre for a rim-height grip. */
export function handHeightOffset(size = [.1, .05, .1]) {
  return size[1] / 2 + 0.006;
}

/** Milliseconds-like seconds of the table-service place animation. */
export const SERVE_TIMING = Object.freeze({
  walkSpeed: 1.67,
  turnMaxSeconds: 0.55,
  turnMinDot: 0.88,
  reachStart: 0.04,
  placeEnd: 0.84,
  releaseAt: 0.92,
  retractStart: 0.98,
  retractEnd: 1.58,
  leaveAt: 1.82,
  wrongTurnSeconds: 0.50,
  wrongPlaceSeconds: 0.80,
  wrongRetractSeconds: 0.50,
  wrongHoldSeconds: 2.05,
  arcHeight: 0,
  // The server stays upright and reaches with the serving arm only (2-bone
  // IK); no torso bend is used for reach. Hard limit below is 25 degrees.
  lean: 0,
  maxLean: 0,
  trayLift: 0.012
});

/** Maximum allowed total spine/chest bend for the serving waiter (25 deg). */
export const MAX_SERVE_BEND = 25 * Math.PI / 180;

/**
 * Centre of the player's place-setting area on the main table per venue, in
 * venue-local [x, z] metres. The waiter serves the player (the diner), so the
 * delivered object lands here, centred in front of the player's seat and clear
 * of the menu/tableware:
 *  - sushi: the soy-dish/hash i setting immediately left of the centre menu;
 *  - bistro: the player's dinner-plate setting directly in front of the seat;
 *  - bar: the centre of the clear front plate strip to the right of the menu
 *    and in front of the player's cup.
 */
export const PLAYER_PLACE_SETTING = Object.freeze({
  sushi: Object.freeze([-0.35, -0.075]),
  bistro: Object.freeze([-3.48, 1.45]),
  bar: Object.freeze([0.22, -0.03])
});

export function playerPlaceSetting(venueKey) {
  const anchor = PLAYER_PLACE_SETTING[venueKey];
  return anchor ? { x: anchor[0], z: anchor[1] } : null;
}

/**
 * Menu item -> ordered list of existing interactable props to bring.
 * The first available prop (unbroken, not held, no riders on top) is moved
 * from its current spot to the tray and then placed on the table.
 * No cafe/picnic entry: the picnic has no ordering flow.
 */
export const SERVING_PROP_MAP = Object.freeze({
  sushi: Object.freeze({
    'sushi-edamame': ['shoyu-dish', 'sushi-ramen'],
    'sushi-sunomono': ['shoyu-dish', 'sushi-maki-1'],
    'sushi-cha-verde': ['cup', 'sake-cup'],
    'sushi-limonada': ['sake-cup', 'cup'],
    'sushi-omakase': ['sushi-nigiri', 'sushi-nigiri-2', 'sushi-nigiri-3'],
    'sushi-combinado': ['plate', 'side-plate Prato_Mesa0_2', 'sushi-maki-1'],
    'sushi-mochi': ['sushi-onigiri', 'sushi-maki-1'],
    'sushi-tempura-doce': ['sushi-maki-2', 'sushi-nigiri-2']
  }),
  bistro: Object.freeze({
    'bistro-bruschetta': ['cantina-bruschetta', 'cantina-parmegiana'],
    'bistro-caprese': ['cantina-parmegiana', 'cantina-caprese'],
    'bistro-limonada': ['cantina-lemonade-glass-1', 'cantina-bar-glass'],
    'bistro-cha': ['cantina-lemonade-glass-2', 'cantina-bar-glass'],
    'bistro-risoto': ['cantina-parmegiana', 'cantina-pizza-slice'],
    'bistro-massa': ['cantina-spaghetti', 'cantina-parmegiana'],
    'bistro-tiramisu': ['cantina-tiramisu', 'cantina-bruschetta'],
    'bistro-panna': ['cantina-tiramisu', 'cantina-bruschetta']
  }),
  bar: Object.freeze({
    'bar-mandioca': ['boteco-coxinha-1', 'shoyu-dish'],
    'bar-pastel': ['boteco-coxinha-2', 'shoyu-dish'],
    'bar-cerveja': ['cup', 'bar-bottle'],
    'bar-soda': ['water-glass'],
    'bar-espetinho': ['boteco-coxinha-3', 'shoyu-dish'],
    'bar-queijo-coalho': ['boteco-coxinha-4', 'shoyu-dish'],
    'bar-pudim': ['boteco-coxinha-5', 'shoyu-dish'],
    'bar-doce-leite': ['boteco-coxinha-6', 'shoyu-dish']
  })
});

/** Existing interactable prop brought by the wrong-order event waiter. */
export const WRONG_ORDER_PROPS = Object.freeze({
  sushi: Object.freeze(['sushi-nigiri', 'shoyu-dish', 'sushi-ramen']),
  bistro: Object.freeze(['cantina-parmegiana', 'cantina-pizza-slice', 'cantina-bruschetta']),
  bar: Object.freeze(['shoyu-dish', 'boteco-coxinha-1'])
});

export function servingCandidates(venueKey, itemId) {
  return SERVING_PROP_MAP[venueKey]?.[itemId] ?? null;
}

export function wrongOrderCandidates(venueKey) {
  return WRONG_ORDER_PROPS[venueKey] ?? null;
}

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const lerp = (a, b, t) => a + (b - a) * t;
const xOf = point => Array.isArray(point) ? point[0] : point.x;
const zOf = point => Array.isArray(point) ? (point.length === 3 ? point[2] : point[1]) : point.z;

/** Tabletop surface and footprint from the authored physics collider. */
export function tableSurfaceFromCollider(collider) {
  const [cx, cy, cz] = collider.position;
  const [width, height, depth] = collider.size;
  const y = collider.top ?? cy + height / 2;
  return {
    minX: cx - width / 2, maxX: cx + width / 2,
    minZ: cz - depth / 2, maxZ: cz + depth / 2,
    y, cx, cz, width, depth
  };
}

export function tableFocus(surface) {
  return {
    x: surface.cx ?? (surface.minX + surface.maxX) / 2,
    z: surface.cz ?? (surface.minZ + surface.maxZ) / 2
  };
}

/** Rest height of a prop whose body origin is the centre of its bounds. */
export function restHeightOnSurface(surface, size) {
  return surface.y + size[1] / 2;
}

/** In-front-of-diner preference, clamped so the whole prop stays on the table. */
export function dinerPreference(surface, seat, size, margin = PLACE_MARGIN) {
  const halfW = size[0] / 2 + margin;
  const halfD = size[2] / 2 + margin;
  const minX = surface.minX + halfW, maxX = surface.maxX - halfW;
  const minZ = surface.minZ + halfD, maxZ = surface.maxZ - halfD;
  if (minX > maxX || minZ > maxZ) return null;
  return [clamp(xOf(seat), minX, maxX), clamp(zOf(seat), minZ, maxZ)];
}

/** Pull a wanted point toward the waiter when it lies beyond arm's reach. */
export function reachablePreference(wanted, around, maxDistance) {
  if (!around || !(maxDistance > 0)) return wanted;
  const ax = xOf(around), az = zOf(around);
  const dx = wanted[0] - ax, dz = wanted[1] - az;
  const distance = Math.hypot(dx, dz);
  if (distance <= maxDistance || distance < 1e-9) return wanted;
  const k = maxDistance / distance;
  return [ax + dx * k, az + dz * k];
}

/**
 * Nearest free spot on the tabletop for a prop with `size` [w,h,d].
 * `blockers` are absolute XZ rectangles ({minX,maxX,minZ,maxZ}) of the other
 * props; `wanted` is [x,z]. When `around`/`maxDistance` are given, a spot
 * within arm's reach is preferred, falling back to the nearest free spot.
 * Returns null when the prop cannot fit inside the table edges.
 */
export function findTableSpot({ wanted, size, surface, blockers = [],
  margin = PLACE_MARGIN, clearance = PLACE_CLEARANCE, around = null, maxDistance = Infinity,
  filter = null }) {
  const halfW = size[0] / 2, halfD = size[2] / 2;
  const minX = surface.minX + halfW + margin, maxX = surface.maxX - halfW - margin;
  const minZ = surface.minZ + halfD + margin, maxZ = surface.maxZ - halfD - margin;
  if (minX > maxX + 1e-9 || minZ > maxZ + 1e-9) return null;
  const forbidden = [];
  for (const blocker of blockers) {
    if (!blocker) continue;
    const b = Array.isArray(blocker)
      ? { minX: blocker[0], maxX: blocker[1], minZ: blocker[2], maxZ: blocker[3] }
      : blocker;
    forbidden.push([
      b.minX - halfW - clearance, b.maxX + halfW + clearance,
      b.minZ - halfD - clearance, b.maxZ + halfD + clearance
    ]);
  }
  const wx = clamp(wanted[0], minX, maxX);
  const wz = clamp(wanted[1], minZ, maxZ);
  const xs = new Set([wx, minX, maxX, ...forbidden.flatMap(f => [f[0], f[1]])]
    .filter(x => x >= minX - 1e-9 && x <= maxX + 1e-9)
    .map(x => clamp(x, minX, maxX)));
  const zs = new Set([wz, minZ, maxZ, ...forbidden.flatMap(f => [f[2], f[3]])]
    .filter(z => z >= minZ - 1e-9 && z <= maxZ + 1e-9)
    .map(z => clamp(z, minZ, maxZ)));
  // Also sample a regular grid over the table so a free pocket behind a
  // blocker (not aligned with any blocker edge) is still found.
  const steps = 48;
  for (let i = 0; i <= steps; i++) {
    xs.add(lerp(minX, maxX, i / steps));
    zs.add(lerp(minZ, maxZ, i / steps));
  }
  const free = (x, z) => !forbidden.some(([left, right, near, far]) =>
    x > left + 1e-9 && x < right - 1e-9 && z > near + 1e-9 && z < far - 1e-9);
  const search = restrictReach => {
    let best = null, bestScore = Infinity;
    for (const x of xs) for (const z of zs) {
      if (!free(x, z)) continue;
      if (filter && !filter(x, z)) continue;
      if (restrictReach && around && Math.hypot(x - xOf(around), z - zOf(around)) > maxDistance + 1e-9) continue;
      const score = (x - wanted[0]) ** 2 + (z - wanted[1]) ** 2;
      if (score < bestScore - 1e-12) { best = { x, z }; bestScore = score; }
    }
    return best;
  };
  const spot = (around && Number.isFinite(maxDistance) ? search(true) : null) ?? search(false);
  if (!spot) return null;
  return {
    x: spot.x, y: surface.y + size[1] / 2, z: spot.z,
    bottom: surface.y, surfaceY: surface.y, size: [...size]
  };
}

export function placementInside(surface, x, z, size, margin = PLACE_MARGIN) {
  const halfW = size[0] / 2, halfD = size[2] / 2;
  return x - halfW >= surface.minX + margin - 1e-9 && x + halfW <= surface.maxX - margin + 1e-9 &&
    z - halfD >= surface.minZ + margin - 1e-9 && z + halfD <= surface.maxZ - margin + 1e-9;
}

/** Yaw whose +Z forward points from `from` toward `to`. */
export function yawToward(from, to) {
  return Math.atan2(xOf(to) - xOf(from), zOf(to) - zOf(from));
}

export function forwardFromYaw(yaw) {
  return { x: Math.sin(yaw), z: Math.cos(yaw) };
}

/** Dot product of the actor's forward (+Z) with the direction to `to`. */
export function facingDot(yaw, from, to) {
  const dx = xOf(to) - xOf(from), dz = zOf(to) - zOf(from);
  const length = Math.hypot(dx, dz);
  if (length < 1e-9) return 0;
  const forward = forwardFromYaw(yaw);
  return (forward.x * dx + forward.z * dz) / length;
}

export function servingYawAt(from, surface) {
  return yawToward(from, tableFocus(surface));
}

export function yawDelta(current, target) {
  return Math.atan2(Math.sin(target - current), Math.cos(target - current));
}

/**
 * Yaw that faces the diners/player side while still looking at the table
 * (dot to the table centre >= minDot), falling back to the table centre.
 */
export function servingYawForDiners(from, surface, seat, minDot = 0.7) {
  const tableYaw = servingYawAt(from, surface);
  if (!seat) return tableYaw;
  const seatYaw = yawToward(from, seat);
  return facingDot(seatYaw, from, tableFocus(surface)) >= minDot ? seatYaw : tableYaw;
}

/**
 * Facing yaw for a waiter standing beside a rectangular table: face straight
 * across the nearest side edge (minimises the body's footprint over the
 * table) as long as that still faces the table centre (`minDot`). Falls back
 * to the table-centre yaw when the stance is too far around a corner.
 */
export function besideTableYaw(from, surface, minDot = 0.7) {
  const fx = xOf(from), fz = zOf(from);
  const outWest = Math.max(surface.minX - fx, 0);
  const outEast = Math.max(fx - surface.maxX, 0);
  const outNorth = Math.max(surface.minZ - fz, 0);
  const outSouth = Math.max(fz - surface.maxZ, 0);
  let yaw;
  if (outWest >= outEast && outWest >= outNorth && outWest >= outSouth) yaw = Math.PI / 2;
  else if (outEast >= outNorth && outEast >= outSouth) yaw = -Math.PI / 2;
  else if (outNorth >= outSouth) yaw = 0;
  else yaw = Math.PI;
  if (facingDot(yaw, from, tableFocus(surface)) < minDot) return servingYawAt(from, surface);
  return yaw;
}

/**
 * Facing yaw used while the waiter sets the dish down. The waiter faces
 * straight across the table from beside it (so the body never leans or
 * projects over the edge) and reaches with the serving arm alone; the target
 * and shoulder-turn parameters are kept for call-site compatibility.
 */
export function placementYaw(from, target, surface, shoulderTurn = 0, minDot = 0.7, side = 'R') {
  return besideTableYaw(from, surface, minDot);
}

/**
 * Torso bend (radians) needed for the short stylised arm to reach a drop
 * point `distance` metres from the waiter root at `verticalDrop` metres below
 * the standing shoulder. The rig distributes the bend across Abdomen (52%),
 * Torso (35%) and Chest (13%), so the shoulder travels by the sum of the three
 * segment arcs (not a single 0.35 m pendulum). Searches for the smallest bend
 * whose shoulder travel plus horizontal arm reach covers the distance.
 */
const LEAN_SEGMENTS = Object.freeze([[0.272, 0.52], [0.179, 0.35], [0.107, 0.13]]);
export function leanReachGeometry(lean) {
  let forward = 0, drop = 0;
  for (const [length, weight] of LEAN_SEGMENTS) {
    const angle = lean * weight;
    forward += length * Math.sin(angle);
    drop += length * (1 - Math.cos(angle));
  }
  return { forward, drop };
}

export function servingLeanFor() {
  // Serving is arm-only: the planner chooses a spot the arm can reach from an
  // upright stance, so no torso bend is ever used to extend reach.
  return 0;
}

/**
 * Horizontal distance from the server root to a dish centre that the serving
 * arm can actually reach (conservative: includes the palm offset from prop
 * centre to wrist, the modest lean shoulder travel, and the shoulder turn
 * toward the serving side). Never relies on torso folding.
 */
export function servingReachFor({ armReach, verticalDrop, outDist = 0,
  lean = SERVE_TIMING.maxLean, shoulderTurn = 0.32, lateral = 0.072 } = {}) {
  const { forward, drop } = leanReachGeometry(Math.min(lean, MAX_SERVE_BEND));
  const dy = Math.max(0, verticalDrop - drop);
  const armHorizontal = dy < armReach ? Math.sqrt(armReach * armReach - dy * dy) : 0;
  return Math.max(0, forward + armHorizontal + outDist + lateral * Math.sin(shoulderTurn) - .012);
}

export function isFacingTable(yaw, from, surface, minDot = 0.7) {
  return facingDot(yaw, from, tableFocus(surface)) >= minDot;
}

/** Turn current yaw toward target at `rate` rad/s, bounded by dt. */
export function stepYaw(current, target, dt, rate = 8) {
  const delta = yawDelta(current, target);
  return current + clamp(delta, -rate * dt, rate * dt);
}
