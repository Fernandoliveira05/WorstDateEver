// Table props at rest must be still and silent.
//
// Every tabletop prop is authored from its visual bounding box and placed at its
// analytic rest height, so several of them start slightly inside each other: the
// bounding boxes of neighbouring croquettes overlap by ~8 mm, the beer bottle's box
// pokes 24 mm into the ice bucket's wall, the sake flask's box 19 mm into the plate.
// The bodies are created asleep, so nothing shows until a hand, a chair or the
// date brushes the table and wakes them; then the solver pushes every overlapping
// pair apart (an "impact" with a real approach speed), the separation kicks the
// small boxes into rocking, the rocking wakes the neighbours and the group never
// settles: jitter and impact sounds/haptics/reactions over and over.
//
// Three small, general tools fix that:
//   relieveSpawnOverlaps  trims the colliders (not the visuals) of single-box props
//                         so the authored pose has no interpenetration;
//   installRestClamp      puts a free prop that has been slow for a while back to
//                         sleep (the discrete box-on-box solver leaves a residual
//                         rocking that never trips cannon's combined sleep test);
//   createImpactGate      only lets an impact through when it is a real strike
//                         (speed above the venue floor, debounced per pair).

import * as CANNON from 'cannon-es';
import { authorBodyMass } from '../physics-world.mjs';

export const SPAWN_CLEARANCE = 0.0005;   // gap left between trimmed colliders
export const LATERAL_MARGIN = 0.003;     // side gap kept between neighbours and plate rims: a box
                                         // a hair off a rim ticks against it forever
export const REST_SURFACE_SPEED = 0.15;  // m/s of surface motion (smoothed) that counts as "at rest"
export const SLOW_SURFACE_SPEED = 0.5;   // m/s: slow enough that a heap may be put to sleep ...
export const SLOW_REST_SECONDS = 1.5;    // ... once it has stayed that slow this long
export const REST_DAMPING_BELOW = 0.4;   // m/s: below this smoothed surface speed ...
export const REST_DAMPING = 16;          // ... velocities decay with this rate (1/s)
export const REST_SECONDS = 0.4;         // ... for this long before the island is put to sleep
export const IMPACT_FLOOR_SPEED = 0.5;   // m/s: a gentle set-down is not an impact
export const IMPACT_FLOOR_IMPULSE = 0.012; // N*s: a strawberry settling in its crate is not worth a sound
export const IMPACT_PAIR_COOLDOWN = 0.2; // s between events of one pair

const MAX_TRIM_FRACTION = 0.4;

// Shape-level collision groups (cannon-es checks them per shape pair in the
// narrowphase). The raised rim of a plate is a ring of eight small boxes; a
// croquette resting near the middle of a plate straddles that 4 mm step, tips
// onto one corner and ticks against it forever. Food therefore only touches
// the plate's base; everything else still collides with the rim.
export const FOOD_SHAPE_GROUP = 8;

/** Food shapes join the food group (still collide with everything else). */
export function markFood(body) {
  for (const shape of body.shapes) {
    shape.collisionFilterGroup = FOOD_SHAPE_GROUP;
    shape.collisionFilterMask = -1;
  }
}

/** The plate's rim shapes (every shape but the base) ignore food. */
export function exemptRimFromFood(body) {
  body.shapes.forEach((shape, index) => {
    if (index === 0) return;
    shape.collisionFilterMask = -1 & ~FOOD_SHAPE_GROUP;
  });
}

const scratchResult = [];
const scratchFriction = [];
const scratchPool = [];
const scratchLocal = new CANNON.Vec3();
const inverse = new CANNON.Quaternion();

function isSingleBox(body) {
  return body.shapes.length === 1 && body.shapes[0] instanceof CANNON.Box;
}

/** Deepest interpenetration of two bodies with its contact normal (bi -> bj). */
function deepestOverlap(world, a, b) {
  scratchResult.length = 0;
  scratchFriction.length = 0;
  a.updateAABB();
  b.updateAABB();
  if (!a.aabb.overlaps(b.aabb)) return null;
  world.narrowphase.getContacts([a], [b], world, scratchResult, [], scratchFriction, scratchPool);
  let best = null;
  const pa = new CANNON.Vec3();
  const pb = new CANNON.Vec3();
  for (const contact of scratchResult) {
    contact.bi.position.vadd(contact.ri, pa);
    contact.bj.position.vadd(contact.rj, pb);
    const depth = pa.vsub(pb).dot(contact.ni);
    if (!best || depth > best.depth) best = { depth, bi: contact.bi, bj: contact.bj, normal: contact.ni.clone() };
  }
  return best;
}

function trim(body, normal, sign, amount) {
  const shape = body.shapes[0];
  body.quaternion.conjugate(inverse);
  inverse.vmult(normal, scratchLocal);
  const local = [scratchLocal.x, scratchLocal.y, scratchLocal.z];
  const axis = local.map(Math.abs).indexOf(Math.max(...local.map(Math.abs)));
  const key = ['x', 'y', 'z'][axis];
  const full = shape.halfExtents[key] * 2;
  const cut = Math.min(amount, full * MAX_TRIM_FRACTION);
  // Cut the face that touches the neighbour; the far face stays where it was.
  const direction = Math.sign(local[axis]) * sign || 1;
  shape.halfExtents[key] -= cut / 2;
  body.shapeOffsets[0][key] -= direction * cut / 2;
  shape.updateConvexPolyhedronRepresentation();
  shape.updateBoundingSphereRadius();
  body.updateBoundingRadius();
  body.aabbNeedsUpdate = true;
  return cut;
}

/**
 * Trim the colliders of single-box props so the authored pose is free of
 * interpenetration. Compound bodies (plates, buckets, baskets) are never
 * trimmed; they keep their authored walls and the box that touches them gives
 * way. Returns the trims that were applied (for tests and diagnostics).
 */
export function relieveSpawnOverlaps(world, bodies, { clearance = SPAWN_CLEARANCE, tolerance = 0.0004,
  lateral = LATERAL_MARGIN, ignore = [] } = {}) {
  const applied = [];
  const ignored = new Set(ignore.map(([a, b]) => a.id + ':' + b.id).concat(ignore.map(([a, b]) => b.id + ':' + a.id)));
  const trimmableOf = (a, b) => [a, b].filter(body => body.type === CANNON.Body.DYNAMIC && isSingleBox(body));
  const cutPair = (trimmable, overlap, amount) => {
    if (Math.abs(overlap.normal.y) > 0.5) {
      // Standing in its support (a plate sunk into the table, a croquette into the
      // plate): the upper body rises out of it; shaving its sole would leave the
      // visual sunk into whatever it rests on.
      const upper = overlap.normal.y > 0 ? overlap.bj : overlap.bi;
      if (upper.type !== CANNON.Body.DYNAMIC) return;
      upper.position.y += amount;
      upper.aabbNeedsUpdate = true;
      applied.push({ body: upper, lift: amount });
      return;
    }
    if (!trimmable.length) return;
    const share = amount / trimmable.length;
    for (const body of trimmable) {
      const sign = body === overlap.bi ? 1 : -1;
      const cut = trim(body, overlap.normal, sign, share);
      applied.push({ body, cut });
      authorBodyMass(body, body.mass || body.userData?.dynamicMass || 0.1, body.allowSleep);
    }
  };
  for (let pass = 0; pass < 4; pass++) {
    let changed = false;
    for (let i = 0; i < bodies.length; i++) {
      for (let j = i + 1; j < bodies.length; j++) {
        const a = bodies[i], b = bodies[j];
        if (a.type === CANNON.Body.STATIC && b.type === CANNON.Body.STATIC) continue;
        if (ignored.has(a.id + ':' + b.id)) continue;
        const trimmable = trimmableOf(a, b);
        if (!trimmable.length && a.type !== CANNON.Body.DYNAMIC && b.type !== CANNON.Body.DYNAMIC) continue;
        // 1. Real interpenetration, in any direction.
        const overlap = deepestOverlap(world, a, b);
        if (overlap && overlap.depth > tolerance) {
          cutPair(trimmable, overlap, overlap.depth + clearance);
          changed = true;
          continue;
        }
        if (!trimmable.length) continue;
        // 2. Side clearance: grow the trimmable boxes' footprints by the margin and
        // look for a horizontal contact (a vertical one is just the prop standing).
        const grown = trimmable.map(body => [body, body.shapes[0].halfExtents.clone()]);
        for (const [body] of grown) {
          const half = body.shapes[0].halfExtents;
          half.x += lateral / trimmable.length;
          half.z += lateral / trimmable.length;
          body.shapes[0].updateConvexPolyhedronRepresentation();
          body.aabbNeedsUpdate = true;
        }
        const near = deepestOverlap(world, a, b);
        for (const [body, half] of grown) {
          body.shapes[0].halfExtents.copy(half);
          body.shapes[0].updateConvexPolyhedronRepresentation();
          body.aabbNeedsUpdate = true;
        }
        if (near && near.depth > tolerance && Math.abs(near.normal.y) < 0.5) {
          cutPair(trimmable, near, near.depth);
          changed = true;
        }
      }
    }
    if (!changed) break;
  }
  return applied;
}

/**
 * Put resting props to sleep, island by island.
 *
 * cannon's own test adds rad/s to m/s and is reset by a single spike, and a
 * sleeping body is woken again by any awake neighbour that spikes. A pile of
 * croquettes, strawberries or a bottle in a bucket therefore rocks forever even
 * though nothing moves by more than a fraction of a millimetre. Here a body's
 * activity is the smoothed speed of its surface (linear + angular * radius). A
 * touching group sleeps together, so nothing is left awake to wake the others,
 * once every member is either calm (below `speed` for `seconds`) or has been
 * slow (below SLOW_SURFACE_SPEED) for SLOW_REST_SECONDS: a heap needs a moment to
 * stop twitching but never needs more than that. Slow props also lose their
 * residual rocking quickly. `isFree(body)` must be false for anything held or
 * scripted; anything touching such a body (or any awake non-prop) is not at rest.
 * Returns the uninstall function; `state()` exposes the smoothed speeds.
 */
export function installRestClamp(world, bodies, { isFree = () => true, seconds = REST_SECONDS,
  speed = REST_SURFACE_SPEED, tau = 0.2 } = {}) {
  const calm = new Map(bodies.map(body => [body, { ema: 1, time: 0, slow: 0 }]));
  const lastBlocked = new Set();
  // Scratch containers reused every substep: the clamp runs up to three times
  // per frame, and allocating maps/sets for every island was measurable on Quest.
  const parent = new Map();
  const blocked = lastBlocked;
  const islands = new Map();
  const groupPool = [];
  const find = body => {
    let root = body;
    while (parent.get(root) !== root) root = parent.get(root);
    while (parent.get(body) !== root) { const next = parent.get(body); parent.set(body, root); body = next; }
    return root;
  };
  const onStep = () => {
    const dt = world.dt || 1 / 72;
    const blend = 1 - Math.exp(-dt / tau);
    parent.clear();
    for (const body of bodies) {
      const entry = calm.get(body);
      const awake = body.type === CANNON.Body.DYNAMIC && body.sleepState !== CANNON.Body.SLEEPING;
      if (!awake || !isFree(body)) {
        entry.ema = 1;
        entry.time = entry.slow = 0;
        continue;
      }
      const surface = body.velocity.length() + body.angularVelocity.length() * body.boundingRadius;
      entry.ema += (surface - entry.ema) * blend;
      entry.time = entry.ema < speed ? entry.time + dt : 0;
      entry.slow = entry.ema < SLOW_SURFACE_SPEED ? entry.slow + dt : 0;
      if (entry.ema < REST_DAMPING_BELOW) {
        const keep = Math.exp(-REST_DAMPING * dt);
        body.velocity.scale(keep, body.velocity);
        body.angularVelocity.scale(keep, body.angularVelocity);
      }
      parent.set(body, body);
    }
    if (!parent.size) return;
    // A candidate touching something that is not itself a free prop (a hand, a
    // held plate, a ragdoll) is not at rest: sleeping it would make it infinite
    // mass against that body.
    blocked.clear();
    for (const contact of world.contacts) {
      if (!contact.enabled) continue;
      const a = parent.has(contact.bi), b = parent.has(contact.bj);
      if (a && b) parent.set(find(contact.bi), find(contact.bj));
      else if (a || b) {
        const other = a ? contact.bj : contact.bi;
        if (other.type === CANNON.Body.STATIC || (other.type === CANNON.Body.DYNAMIC &&
          other.sleepState === CANNON.Body.SLEEPING)) continue;
        blocked.add(a ? contact.bi : contact.bj);
      }
    }
    for (const group of islands.values()) { group.length = 0; groupPool.push(group); }
    islands.clear();
    for (const body of parent.keys()) {
      const root = find(body);
      let island = islands.get(root);
      if (!island) {
        island = groupPool.pop() ?? [];
        islands.set(root, island);
      }
      island.push(body);
    }
    for (const island of islands.values()) {
      const rested = body => { const e = calm.get(body);
        return !blocked.has(body) && (e.time >= seconds || e.slow >= SLOW_REST_SECONDS); };
      if (!island.every(rested)) continue;
      for (const body of island) {
        body.velocity.setZero();
        body.angularVelocity.setZero();
        body.sleep();
        Object.assign(calm.get(body), { ema: 0, time: 0, slow: 0 });
      }
    }
  };
  world.addEventListener('postStep', onStep);
  const off = () => world.removeEventListener('postStep', onStep);
  off.state = () => new Map([...calm].map(([body, entry]) => [body, { ...entry, blocked: lastBlocked.has(body) }]));
  return off;
}

/**
 * Event filter for the shared `impact` bus: a strike must beat the floor speed
 * and a pair that just reported must wait out the cooldown unless the new hit is
 * clearly harder. Returns `accept(event, now)`.
 */
export function createImpactGate({ floor = IMPACT_FLOOR_SPEED, cooldown = IMPACT_PAIR_COOLDOWN } = {}) {
  const last = new Map();
  return function accept({ bodyA, bodyB, normalSpeed, impulse }, now) {
    if (!(normalSpeed >= floor) || impulse < IMPACT_FLOOR_IMPULSE) return false;
    const key = Math.min(bodyA.id, bodyB.id) + ':' + Math.max(bodyA.id, bodyB.id);
    const previous = last.get(key);
    if (previous && now - previous.at < cooldown && normalSpeed < previous.speed * 1.5) return false;
    last.set(key, { at: now, speed: normalSpeed });
    return true;
  };
}

/**
 * A content body that must not collide with its container while its centre is
 * inside the container's bounds (pairs are [container, content]), such as a bottle
 * standing in an ice bucket: the bottle's box is bigger than the bottle and the bucket is
 * a hollow compound, so letting them collide made the pair fight forever. The
 * pair ghosts while the content's centre is inside the bucket's box and collides
 * normally again once it is out (a bottle knocked out of the bucket, or one
 * lowered into it from above, which then slides to the table like in real life).
 * Returns { ghosted(): boolean }.
 */
export function installGhostPairs(world, pairs) {
  const ghost = pairs.map(() => false);
  const keyOf = (a, b) => (a.id < b.id ? a.id + ':' + b.id : b.id + ':' + a.id);
  const active = new Set();
  const refresh = () => {
    active.clear();
    pairs.forEach(([a, b], index) => {
      a.updateAABB();
      const { lowerBound: low, upperBound: high } = a.aabb;
      const { x, y, z } = b.position;
      ghost[index] = x > low.x && x < high.x && y > low.y && y < high.y && z > low.z && z < high.z;
      if (ghost[index]) active.add(keyOf(a, b));
    });
  };
  const needPair = world.broadphase.needBroadphaseCollision.bind(world.broadphase);
  world.broadphase.needBroadphaseCollision = (a, b) =>
    needPair(a, b) && !(active.size && active.has(keyOf(a, b)));
  world.addEventListener('preStep', refresh);
  refresh();
  return { ghosted: () => ghost.some(Boolean) };
}

/**
 * Solver iterations: few while the whole table is busy (the shared budget),
 * many once only a handful of equations are left. Boxes resting on a plate need
 * ~24 Gauss-Seidel iterations to stop ticking; with the table at rest that costs
 * a few dozen equations, far less than the 12 iterations over a busy scene.
 */
export function installAdaptiveIterations(world, { busy = 12, calm = 28, equations = 140 } = {}) {
  const onStep = () => {
    const load = world.contacts.length * 3 + world.constraints.reduce((sum, c) => sum + c.equations.length, 0);
    world.solver.iterations = load <= equations ? calm : busy;
  };
  world.addEventListener('preStep', onStep);
  return () => world.removeEventListener('preStep', onStep);
}

/**
 * Everything above, applied to a venue's table props. `entries` are
 * { body, food?, plate?, free() } records; `statics` are the solid bodies the
 * props rest on or lean against.
 */
export function calmTableProps(world, entries, { isFree = () => true, ghostPairs = [] } = {}) {
  const bodies = entries.map(entry => entry.body);
  for (const entry of entries) {
    if (entry.food) markFood(entry.body);
    if (entry.plate) exemptRimFromFood(entry.body);
  }
  // The solids the props touch are part of the audit (a prop sunk into the table).
  const nearby = [];
  for (const body of world.bodies) {
    if (body.type !== CANNON.Body.STATIC) continue;
    body.updateAABB();
    if (bodies.some(prop => { prop.updateAABB(); return prop.aabb.overlaps(body.aabb); })) nearby.push(body);
  }
  const trims = relieveSpawnOverlaps(world, [...bodies, ...nearby], { ignore: ghostPairs });
  const ghosts = ghostPairs.length ? installGhostPairs(world, ghostPairs) : null;
  const uninstallClamp = installRestClamp(world, bodies, { isFree });
  const uninstallIterations = installAdaptiveIterations(world);
  return { trims, ghosts, rest: uninstallClamp, dispose() { uninstallClamp(); uninstallIterations(); } };
}
