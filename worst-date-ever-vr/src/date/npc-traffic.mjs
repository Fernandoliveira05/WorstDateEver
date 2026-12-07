const point = (x, z) => [x, 0, z];
export const parkWalkerRoutes = [
  [point(-11, -3.08), point(11, -3.08)],
  [point(11, -3.72), point(-11, -3.72)]
];
export const parkVendor = point(4.40, -3.10);
export const parkGuest = point(-5.10, -2.80);

export function venueNpcRoutes(picnic) {
  const serviceHome = picnic ? point(4.30, -3.10) : point(3.65, -3.30);
  const serviceEnd = picnic ? point(1.15, -.72) : point(.98, -.44);
  const service = picnic ?
    [serviceHome, point(3.20, -2.40), point(1.60, -1.10), serviceEnd] :
    [serviceHome, point(2.5, -3.16), point(1.10, -2.18), serviceEnd];
  const entry = [point(4.19, -8.10), point(4.19, -6.00), point(.64, -5.76), point(.64, -4.04)];
  const dateAisle = [point(1.13, -3.68), point(1.13, -1.27)];
  return {
    service, serviceHome, serviceEnd,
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

const radius = .235;
const actorSpacing = .54;

function clearance(x, z, ox, oz, w, d) {
  return Math.hypot(Math.max(0, Math.abs(x - ox) - w / 2),
    Math.max(0, Math.abs(z - oz) - d / 2));
}

function safe(x, z, stationary, occupied) {
  return stationary.every(({ position: [ox, , oz], size: [w, , d] }) =>
    clearance(x, z, ox, oz, w, d) >= radius) &&
    occupied.every(other => Math.hypot(x - other.x, z - other.z) >= actorSpacing);
}

function clear(x, z, x0, z0, stationary, occupied) {
  for (const { position: [ox, , oz], size: [w, , d] } of stationary) {
    const next = clearance(x, z, ox, oz, w, d);
    if (next < radius && next < clearance(x0, z0, ox, oz, w, d) + .0001) return false;
  }
  return occupied.every(({ x: ox, z: oz }) => {
    const next = Math.hypot(x - ox, z - oz);
    return next >= actorSpacing || next > Math.hypot(x0 - ox, z0 - oz) + .0001;
  });
}

// The authored paths keep people in the aisles. A short step check also lets
// somebody yield or pass around another actor sharing an intersection.
export function npcStep(x, z, targetX, targetZ, maxStep, stationary, occupied) {
  const dx = targetX - x, dz = targetZ - z;
  const length = Math.hypot(dx, dz);
  if (length < 1e-5 || maxStep <= 0) return [x, z];
  const step = Math.min(length, maxStep);
  const nx = dx / length, nz = dz / length;
  for (const angle of [0, .54, -.54, 1.08, -1.08, 1.49, -1.49]) {
    const c = Math.cos(angle), s = Math.sin(angle);
    const tx = x + (nx * c - nz * s) * step;
    const tz = z + (nz * c + nx * s) * step;
    if (clear(tx, tz, x, z, stationary, occupied)) return [tx, tz];
  }
  return [x, z];
}

const gridSize = .35;
const directions = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];

function detour(x, z, target, stationary, occupied) {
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
        safe((node.x + target[0]) / 2, (node.z + target[1]) / 2, stationary, occupied)) {
      const path = [target];
      for (let step = node; step.parent; step = step.parent) path.unshift([step.x, step.z]);
      return path;
    }
    for (const [di, dj] of directions) {
      const i = node.i + di, j = node.j + dj;
      const nx = x + i * gridSize, nz = z + j * gridSize;
      const cost = node.cost + Math.hypot(di, dj) * gridSize;
      const key = i + ',' + j;
      if (cost >= (costs.get(key) ?? Infinity) || !safe(nx, nz, stationary, occupied) ||
          !clear((nx + node.x) / 2, (nz + node.z) / 2, node.x, node.z, stationary, occupied)) continue;
      const step = { x: nx, z: nz, i, j, cost, parent: node };
      step.total = cost + distance(step);
      costs.set(key, cost);
      frontier.push(step);
    }
  }
  return [];
}

function reachableGoal(x, z, stationary, occupied) {
  if (safe(x, z, stationary, occupied)) return [x, z];
  for (const distance of [gridSize / 2, gridSize, gridSize * 2]) {
    for (const [dx, dz] of directions) {
      const length = Math.hypot(dx, dz);
      const point = [x + dx * distance / length, z + dz * distance / length];
      if (safe(...point, stationary, occupied)) return point;
    }
  }
  return null;
}

// Track net displacement over a window so alternating steps at a corner
// count as a stall. Retain a detour while its moving waypoint stays nearby.
export function navigateNpc(state, x, z, goalX, goalZ, dt, speed, stationary, occupied, route) {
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
  if (state.elapsed >= .8 && (state.retryAt ?? 0) <= state.elapsed &&
      Math.hypot(x - goalX, z - goalZ) > .06) {
    state.retryAt = state.elapsed + .8;
    const target = reachableGoal(goalX, goalZ, stationary, occupied);
    if (target) {
      state.target = [goalX, goalZ];
      state.goal = target;
      state.path = detour(x, z, target, stationary, occupied);
    }
  }
  if (state.elapsed === 0) state.retryAt = 0;
  const recovering = state.target && state.goal && safe(...state.goal, stationary, occupied);
  const goal = recovering ? state.goal : [goalX, goalZ];
  if (recovering && state.path?.length && Math.hypot(x - state.path[0][0], z - state.path[0][1]) < .045)
    state.path.shift();
  const target = (recovering && state.path?.[0]) || goal;
  let next = npcStep(x, z, ...target, maxStep, stationary, occupied);
  let snapped = false;
  if (state.elapsed >= 4 && Math.hypot(x - goal[0], z - goal[1]) > .065) {
    const options = [...route.map(([rx, , rz]) => [rx, rz]), goal];
    const distance = point => Math.hypot(point[0] - goal[0], point[1] - goal[1]);
    const node = options.sort((a, b) => distance(a) - distance(b)).find(point =>
      distance(point) + .15 < distance([x, z]) && safe(...point, stationary, occupied));
    if (node) {
      next = node;
      snapped = true;
      state.elapsed = 0;
      state.retryAt = 0;
      state.window = node;
      state.path = null;
    }
  }
  return { next, snapped, arrived: Math.hypot(next[0] - goal[0], next[1] - goal[1]) < .065 };
}
