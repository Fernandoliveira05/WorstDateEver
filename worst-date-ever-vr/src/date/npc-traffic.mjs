import layout from '../../content/shared/park-layout.json' with { type: 'json' };

const point = (x, z) => [x, 0, z];

/** The authored park layout is the single source of truth for NPC traffic. */
export const parkWalkerRoutes = [
  layout.routes.walkerLanes,
  layout.routes.walkerReturn
];
export const parkVendor = layout.routes.vendor;
export const parkGuest = layout.routes.guest;
export const parkChatPair = layout.routes.chatPair;
export const parkJoggerLanes = layout.routes.joggerLanes;
/**
 * Foreground jogging circuit on the open lawn in front of the picnic. The
 * distant track ellipses were hidden behind the date/hair and tree canopies
 * from the seated camera (VISUAL-QA §7), so one jogger loops here instead:
 * 6.3–11.0 m from the player seat, within ±38.3° of forward, 4.94 m from the
 * date and 4.6 m clear of the blanket. Closed polyline, 28.64 m per lap.
 */
export const parkJoggerCircuit = layout.routes.joggerCircuit;

/**
 * The dog walker loops over both pedestrian lanes instead of despawning at the
 * end of a straight, so the dalmatian never teleports. The closing point makes
 * it a continuous circuit.
 */
export const parkDogWalkRoute = [
  ...layout.routes.walkerLanes,
  ...layout.routes.walkerReturn,
  layout.routes.walkerLanes[0]
];
/** Fraction of the circuit where the dog walker starts (near the picnic). */
export const parkDogWalkStart = .22;
export const parkDogWalkSpeed = 1.15;

export function parkNavigationObstacles(colliders) {
  // Ground supports still collide with props in the physics world.
  return colliders.filter(({ position: [x, , z], walkable }) => !walkable && Math.hypot(x, z) <= 14)
    .map(collider => {
      const [x, , z] = collider.position;
      const [width, , depth] = collider.shape === 'cylinder' ?
        [collider.radius * 2, 1, collider.radius * 2] : collider.size;
      return { position: [x, .5, z], size: [width, 1, depth] };
    });
}

/** Cumulative lengths of a polyline route (metres). */
export function routeLength(route) {
  let total = 0;
  for (let i = 1; i < route.length; i++)
    total += Math.hypot(route[i][0] - route[i - 1][0], route[i][2] - route[i - 1][2]);
  return total;
}

/** Point at a 0..1 amount along a polyline, interpolating within a segment. */
export function routePointAt(route, amount) {
  const total = routeLength(route);
  let distance = Math.max(0, Math.min(1, amount)) * total;
  let index = 0;
  while (index < route.length - 2) {
    const length = Math.hypot(route[index + 1][0] - route[index][0],
      route[index + 1][2] - route[index][2]);
    if (distance <= length) break;
    distance -= length;
    index++;
  }
  const from = route[index], to = route[index + 1] ?? from;
  const length = Math.hypot(to[0] - from[0], to[2] - from[2]);
  const blend = length ? distance / length : 0;
  return [from[0] + (to[0] - from[0]) * blend, from[1] ?? 0,
    from[2] + (to[2] - from[2]) * blend];
}

/**
 * A jogger's pose on the running-track ellipse. `angle` 0 points east; the
 * tangent gives the facing. Kept pure so the tests can prove the whole loop
 * stays on the red band (layout.routes.track).
 */
export function joggerPose(lane, angle) {
  const [cx, , cz] = lane.center;
  const [rx, rz] = lane.radius;
  const x = cx + Math.cos(angle) * rx;
  const z = cz + Math.sin(angle) * rz;
  const nextX = cx + Math.cos(angle + 1e-3) * rx;
  const nextZ = cz + Math.sin(angle + 1e-3) * rz;
  return { position: [x, 0, z], yaw: Math.atan2(nextX - x, nextZ - z) };
}

/** Pose on a closed polyline after `distance` metres from its first point. */
export function closedRoutePose(route, distance) {
  const total = Math.max(1e-6, routeLength(route));
  const wrapped = ((distance % total) + total) % total;
  const sample = value => routePointAt(route, (value % total) / total);
  const position = sample(wrapped);
  const ahead = sample(wrapped + .08);
  return { position, yaw: Math.atan2(ahead[0] - position[0], ahead[2] - position[2]) };
}

export function venueNpcRoutes(picnic) {
  const serviceHome = point(3.65, -3.30);
  const serviceEnd = point(.98, -.44);
  const service = [serviceHome, point(2.5, -3.16), point(1.10, -2.18), serviceEnd];
  const entry = [point(4.19, -8.10), point(4.19, -6.00), point(.64, -5.76), point(.64, -4.04)];
  const dateAisle = [point(1.13, -3.68), point(1.13, -1.27)];
  return {
    // The picnic has no table server, so it has no service route either.
    ...(picnic ? {} : { service, serviceHome, serviceEnd }),
    arrival: picnic ?
      [point(5.80, -1.10), point(1.50, -1.10), point(.35, -.90), point(0, -.66)] :
      [...entry, ...dateAisle, point(0, -1.27)],
    guest: picnic ?
      [point(7.0, -2.0), point(2.0, -2.0), point(1.6, -4.9), point(1.35, -4.9)] :
      [...entry.slice(0, -1), point(.64, -4.9), point(1.35, -4.9)],
    visitor: picnic ? [point(-5.60, -1.15), point(-1.55, -1.15), point(-1.30, -.85)] :
      [...entry, ...dateAisle.slice(0, 1), point(1.13, -1.38)],
    restroom: picnic ?
      [point(-3.88, -4.60), point(-4.24, -4.60), point(-4.24, -3.20), point(-6.00, -3.20)] :
      [point(-3.88, -4.60), point(-4.24, -4.60), point(-4.24, -6.49), point(-5.86, -6.49)]
  };
}

// Straight, speed-bounded approach (no obstacle test): the last few
// centimetres onto a seat, whose own chair is one of the stepper's obstacles.
export function approachPoint(x, z, targetX, targetZ, maxStep) {
  const dx = targetX - x, dz = targetZ - z;
  const length = Math.hypot(dx, dz);
  if (length <= maxStep || length < 1e-6) return [targetX, targetZ];
  return [x + dx / length * maxStep, z + dz / length * maxStep];
}

const defaultRadius = .235;
const actorSpacing = .54;

function clearance(x, z, ox, oz, w, d) {
  return Math.hypot(Math.max(0, Math.abs(x - ox) - w / 2),
    Math.max(0, Math.abs(z - oz) - d / 2));
}

function safe(x, z, stationary, occupied, radius = defaultRadius) {
  return stationary.every(({ position: [ox, , oz], size: [w, , d] }) =>
    clearance(x, z, ox, oz, w, d) >= radius) &&
    occupied.every(other => Math.hypot(x - other.x, z - other.z) >= actorSpacing);
}

function clear(x, z, x0, z0, stationary, occupied, radius = defaultRadius) {
  for (const { position: [ox, , oz], size: [w, , d] } of stationary) {
    const next = clearance(x, z, ox, oz, w, d);
    if (next < radius && next < clearance(x0, z0, ox, oz, w, d) + .0001) return false;
  }
  return occupied.every(({ x: ox, z: oz }) => {
    const next = Math.hypot(x - ox, z - oz);
    return next >= actorSpacing || next > Math.hypot(x0 - ox, z0 - oz) + .0001;
  });
}

const sideStepAngles = [0, .54, -.54, 1.08, -1.08, 1.49, -1.49];
// While passing, the free tangent around the other actor often lies between
// the coarse angles; a finer fan on the committed side finds it before the
// stepper falls back to the opposite side (and walks backwards).
const sideStepsPositive = [0, .27, .54, .81, 1.08, 1.29, 1.49, -.54, -1.08, -1.49];
const sideStepsNegative = sideStepsPositive.map(angle => -angle);
export const sideStepMinDistance = .12;

// The authored paths keep people in the aisles. A short step check also lets
// somebody yield or pass around another actor sharing an intersection.
// `memory` (optional, per walker) keeps the side of a pass: re-choosing the
// side every frame made a walker passing a standing actor zig-zag 3.4 cm left
// and right per frame (18 direction reversals in one pass).
export function npcStep(x, z, targetX, targetZ, maxStep, stationary, occupied, memory = null, radius = defaultRadius) {
  const dx = targetX - x, dz = targetZ - z;
  const length = Math.hypot(dx, dz);
  if (length < 1e-5 || maxStep <= 0) return [x, z];
  const step = Math.min(length, maxStep);
  const nx = dx / length, nz = dz / length;
  // Side-steps are for passing an obstacle on the way. Within a few cm of a
  // goal that is itself blocked (an endpoint inside a chair's clearance) they
  // only alternate left/right every frame, so hold position there instead.
  const side = memory?.side ?? 0;
  const angles = length < sideStepMinDistance ? [0] : side > 0 ? sideStepsPositive :
    side < 0 ? sideStepsNegative : sideStepAngles;
  for (const angle of angles) {
    const c = Math.cos(angle), s = Math.sin(angle);
    const tx = x + (nx * c - nz * s) * step;
    const tz = z + (nz * c + nx * s) * step;
    if (clear(tx, tz, x, z, stationary, occupied, radius)) {
      if (memory) memory.side = angle === 0 ? 0 : Math.sign(angle);
      return [tx, tz];
    }
  }
  return [x, z];
}

const gridSize = .35;
const directions = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];

function detour(x, z, target, stationary, occupied, radius = defaultRadius) {
  // Already beside the target with a clear line: walk straight to it. The grid
  // search below always steps out by at least one cell first, which turned a
  // few-centimetre correction into a 35 cm out-and-back loop.
  if (Math.hypot(x - target[0], z - target[1]) < gridSize &&
      clear(target[0], target[1], x, z, stationary, occupied, radius) &&
      clear((x + target[0]) / 2, (z + target[1]) / 2, x, z, stationary, occupied, radius)) return [target];
  const start = { x, z, i: 0, j: 0, cost: 0, parent: null };
  const frontier = [start];
  const costs = new Map([['0,0', 0]]);
  const distance = node => Math.hypot(node.x - target[0], node.z - target[1]);
  start.total = distance(start);
  for (let checked = 0; frontier.length && checked < 360; checked++) {
    frontier.sort((a, b) => b.total - a.total);
    const node = frontier.pop();
    if (node.cost !== costs.get(node.i + ',' + node.j)) continue;
    if (distance(node) < gridSize && node.parent &&
        safe((node.x + target[0]) / 2, (node.z + target[1]) / 2, stationary, occupied, radius)) {
      const path = [target];
      for (let step = node; step.parent; step = step.parent) path.unshift([step.x, step.z]);
      return path;
    }
    for (const [di, dj] of directions) {
      const i = node.i + di, j = node.j + dj;
      const nx = x + i * gridSize, nz = z + j * gridSize;
      const cost = node.cost + Math.hypot(di, dj) * gridSize;
      const key = i + ',' + j;
      if (cost >= (costs.get(key) ?? Infinity) || !safe(nx, nz, stationary, occupied, radius) ||
          !clear((nx + node.x) / 2, (nz + node.z) / 2, node.x, node.z, stationary, occupied, radius)) continue;
      const step = { x: nx, z: nz, i, j, cost, parent: node };
      step.total = cost + distance(step);
      costs.set(key, cost);
      frontier.push(step);
    }
  }
  return [];
}

// The nearest free stance to a blocked goal, on the walker's side of it: the
// first ring with a free point wins and, within it, the point closest to the
// walker (the old first-direction pick could send a seated NPC around its own
// chair to the far side).
function reachableGoal(x, z, stationary, occupied, fromX = x, fromZ = z, radius = defaultRadius) {
  if (safe(x, z, stationary, occupied, radius)) return [x, z];
  for (const distance of [gridSize / 2, gridSize, gridSize * 1.5, gridSize * 2]) {
    let best = null, bestDistance = Infinity;
    for (const [dx, dz] of directions) {
      const length = Math.hypot(dx, dz);
      const point = [x + dx * distance / length, z + dz * distance / length];
      if (!safe(...point, stationary, occupied, radius)) continue;
      const away = Math.hypot(point[0] - fromX, point[1] - fromZ);
      if (away < bestDistance) { best = point; bestDistance = away; }
    }
    if (best) return best;
  }
  return null;
}

// A walker stalled this close to a blocked goal has arrived: it holds its
// stance instead of re-planning (and wandering) every retry interval.
const settleRadius = .5;
const reverseHoldDistance = .35;

// Track net displacement over a window so alternating steps at a corner
// count as a stall. Retain a detour while its moving waypoint stays nearby.
export function navigateNpc(state, x, z, goalX, goalZ, dt, speed, stationary, occupied, route, radius = defaultRadius, arriveRadius = .065) {
  const maxStep = dt * speed;
  state.elapsed = (state.elapsed ?? 0) + dt;
  state.window ??= [x, z];
  if (Math.hypot(x - state.window[0], z - state.window[1]) >= .15) {
    state.window = [x, z];
    state.elapsed = 0;
  }
  const goalShift = state.target ? Math.hypot(goalX - state.target[0], goalZ - state.target[1]) : 0;
  if (goalShift > .8 || goalShift > .065 && Math.hypot(x - state.goal[0], z - state.goal[1]) < .065) {
    state.target = null;
    state.path = null;
  }
  if (state.settled && (Math.hypot(goalX - state.settled[0], goalZ - state.settled[1]) > .065 ||
      Math.hypot(x - state.settled[2], z - state.settled[3]) > .065)) state.settled = null;
  if (state.settled) return { next: [x, z], snapped: false, arrived: true, settled: true };
  if (state.elapsed >= .8 && (state.retryAt ?? 0) <= state.elapsed &&
      Math.hypot(x - goalX, z - goalZ) > .06) {
    state.retryAt = state.elapsed + .8;
    const target = reachableGoal(goalX, goalZ, stationary, occupied, x, z, radius);
    const here = Math.hypot(x - goalX, z - goalZ);
    if (here < settleRadius && safe(x, z, stationary, occupied, radius) &&
        (!target || Math.hypot(target[0] - goalX, target[1] - goalZ) > here - .05)) {
      // Nothing free is meaningfully closer to the goal than where we stand.
      state.settled = [goalX, goalZ, x, z];
      state.target = null;
      state.path = null;
      return { next: [x, z], snapped: false, arrived: true, settled: true };
    }
    if (target) {
      state.target = [goalX, goalZ];
      state.goal = target;
      state.path = detour(x, z, target, stationary, occupied, radius);
    }
  }
  if (state.elapsed === 0) state.retryAt = 0;
  const recovering = state.target && state.goal && safe(...state.goal, stationary, occupied, radius);
  const goal = recovering ? state.goal : [goalX, goalZ];
  if (recovering && state.path?.length && Math.hypot(x - state.path[0][0], z - state.path[0][1]) < .045)
    state.path.shift();
  const target = (recovering && state.path?.[0]) || goal;
  let next = npcStep(x, z, ...target, maxStep, stationary, occupied, state, radius);
  // A walker that got slightly ahead of its moving goal while passing someone
  // waits for the goal to catch up rather than stepping back towards it (a
  // back-and-forth twitch); only a reversal next to the goal is suppressed.
  const stepX = next[0] - x, stepZ = next[1] - z;
  if (!recovering && state.side && state.heading &&
      stepX * state.heading[0] + stepZ * state.heading[1] < 0 &&
      Math.hypot(x - target[0], z - target[1]) < reverseHoldDistance) next = [x, z];
  else state.heading = Math.hypot(stepX, stepZ) > 1e-4 ? [stepX, stepZ] : null;
  let snapped = false;
  if (state.elapsed >= 4 && Math.hypot(x - goal[0], z - goal[1]) > .065) {
    const options = [...route.map(([rx, , rz]) => [rx, rz]), goal];
    const distance = point => Math.hypot(point[0] - goal[0], point[1] - goal[1]);
    const node = options.sort((a, b) => distance(a) - distance(b)).find(point =>
      distance(point) + .15 < distance([x, z]) && safe(...point, stationary, occupied, radius));
    if (node) {
      next = node;
      snapped = true;
      state.elapsed = 0;
      state.retryAt = 0;
      state.window = node;
      state.path = null;
    }
  }
  return { next, snapped, arrived: Math.hypot(next[0] - goal[0], next[1] - goal[1]) < arriveRadius, settled: false };
}
