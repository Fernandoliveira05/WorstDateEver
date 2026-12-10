// Deterministic, allocation-free traffic simulation over the city lane graph.
//
// Car following uses the Intelligent Driver Model (smooth accelerations, a
// safe time headway, never closer than `minGap`). A car may only enter a
// junction connector when no conflicting connector is occupied and the exit
// lane has room for it, so cars never overlap inside a junction and never
// block it. Cars reaching a city-edge sink reappear at a spawn lane that has
// space (out of sight at the edge of the map).
//
// Poses are written to `poses` (Float32Array, stride 4: x, z, yaw, wheel
// angle) for the renderer; no objects are created per frame.

import { sampleEdge } from './city-roads.mjs';

export const VEHICLE_TYPES = Object.freeze({
  hatch_teal: { length: 3.9, weight: 3 },
  hatch_rosa: { length: 3.9, weight: 2 },
  hatch_cream: { length: 3.9, weight: 3 },
  hatch_plum: { length: 3.9, weight: 2 },
  hatch_olive: { length: 3.9, weight: 2 },
  hatch_silver: { length: 3.9, weight: 3 },
  taxi: { length: 4.6, weight: 2 },
  van: { length: 5.1, weight: 1 },
  bus: { length: 10.7, weight: 1 }
});

/** Defaults shared by loadCity() and tools/city/anchors.mjs (which checks traffic under the flight). */
export const TRAFFIC_DEFAULTS = Object.freeze({ count: 22, seed: 7, warm: 25 });

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * @param {ReturnType<import('./city-roads.mjs').buildLaneGraph>} graph
 * @param {object} [options]
 */
export function createTrafficSim(graph, {
  count = TRAFFIC_DEFAULTS.count, seed = TRAFFIC_DEFAULTS.seed, types = VEHICLE_TYPES, minGap = 2.2, headway = 1.2,
  accel = 1.8, decel = 3.2, hardDecel = 7, wheelRadius = .33, lengths = {}
} = {}) {
  const random = mulberry32(seed);
  const { edges, lanes, spawns } = graph;
  const typeNames = Object.keys(types);
  const weights = typeNames.map(name => types[name].weight ?? 1);
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const pickType = () => {
    let r = random() * totalWeight;
    for (let i = 0; i < typeNames.length; i++) if ((r -= weights[i]) <= 0) return i;
    return 0;
  };
  const occupancy = new Int16Array(edges.length);   // reservations on connectors
  const vehicles = [];
  const poses = new Float32Array(count * 4);
  const sample = new Float64Array(3);
  const lengthOf = name => lengths[name] ?? types[name].length;

  // Space-filling initial placement: walk lanes round-robin.
  const order = lanes.map(lane => [lane.id, Math.pow(random(), 1 / lane.weight)])
    .sort((a, b) => b[1] - a[1]).map(([id]) => id);   // weighted shuffle
  let cursor = 0;
  for (let i = 0; i < count; i++) {
    const type = pickType();
    const length = lengthOf(typeNames[type]);
    let placed = false;
    for (let attempt = 0; attempt < order.length * 3 && !placed; attempt++) {
      const lane = edges[order[cursor++ % order.length]];
      const s = random() * Math.max(0, lane.length - length);
      const free = vehicles.every(v => v.edge !== lane.id || Math.abs(v.s - (s + length)) > Math.max(length, v.length) + 8);
      if (free && lane.length > length + 4) {
        vehicles.push({ index: i, type, typeName: typeNames[type], length, edge: lane.id, prev: -1, release: -1, s: s + length,
          v: lane.speed * (.6 + random() * .3), next: -1, reserved: -1, desired: .85 + random() * .25, wheel: random() * 6 });
        placed = true;
      }
    }
    if (!placed) break;
  }
  for (const vehicle of vehicles) {
    const lane = edges[vehicle.edge];
    vehicle.next = chooseNext(lane);
    // Never start a car faster than it could brake for the junction ahead.
    const exit = vehicle.next >= 0 ? edges[vehicle.next].speed * .9 : lane.speed;
    vehicle.v = Math.min(vehicle.v, Math.sqrt(exit * exit + 2 * decel * .6 * Math.max(0, lane.length - vehicle.s - 2)));
  }

  function chooseNext(edge) {
    if (!edge.next.length) return -1;
    if (edge.kind === 'connector') return edge.next[0];
    // Weighted by the destination street's `weight` (city-roads.json), with a
    // preference for going straight.
    let total = 0;
    for (const id of edge.next) total += movementWeight(id);
    let pick = random() * total;
    for (const id of edge.next) if ((pick -= movementWeight(id)) <= 0) return id;
    return edge.next[edge.next.length - 1];
  }
  function movementWeight(connectorId) {
    const connector = edges[connectorId];
    return edges[connector.next[0]].weight * (connector.turn === 'straight' ? 1.6 : 1);
  }

  /** Free length at the start of an edge (distance to the rearmost car's tail). */
  function freeAtStart(edgeId, except) {
    let free = edges[edgeId].length;
    for (const other of vehicles) {
      if (other === except || other.edge !== edgeId) continue;
      free = Math.min(free, other.s - other.length);
    }
    return free;
  }

  function canEnter(connectorId, vehicle) {
    const connector = edges[connectorId];
    if (occupancy[connectorId] > 0) {
      // Another car already on this connector: follow it, but only if it moves.
      for (const other of vehicles) if (other !== vehicle && other.edge === connectorId && other.s < vehicle.length + minGap) return false;
    }
    for (const id of connector.conflicts) if (occupancy[id] > 0) return false;
    const exit = connector.next[0];
    const ahead = connector.length + freeAtStart(exit, vehicle);
    // Count cars already committed to the same exit through other connectors.
    let committed = 0;
    for (const other of vehicles) if (other !== vehicle && other.reserved >= 0 && edges[other.reserved].next[0] === exit) committed += other.length + minGap;
    return ahead - committed > vehicle.length + minGap + 1;
  }

  /** Gap to whatever is ahead (car or stop line) within `horizon` metres. */
  let outGap = Infinity, outSpeed = 0;   // leaderGap results (no tuple allocation)
  function leaderGap(vehicle, horizon) {
    const edge = edges[vehicle.edge];
    let gap = Infinity, leaderSpeed = 0;
    const remaining = edge.length - vehicle.s;
    const onConnector = edge.kind === 'connector';
    for (const other of vehicles) {
      if (other === vehicle) continue;
      let g = Infinity;
      if (other.edge === vehicle.edge) {
        if (other.s > vehicle.s) g = other.s - other.length - vehicle.s;
      } else if (onConnector) {
        // A car that came from the same lane on a diverging branch is still
        // ahead of us until its tail clears the junction.
        const otherEdge = edges[other.edge];
        if (otherEdge.kind === 'connector' && otherEdge.from === edge.from && other.s > vehicle.s) g = other.s - other.length - vehicle.s;
        else if (otherEdge.kind === 'lane' && other.prev >= 0 && other.prev !== vehicle.edge && edges[other.prev].from === edge.from && other.s < other.length + 1)
          g = remaining + other.s - other.length;
      }
      if (g < gap) { gap = g; leaderSpeed = other.v; }
    }
    if (gap === Infinity && remaining < horizon) {
      const next = vehicle.next;
      if (next < 0) {
        if (!edge.sink) { gap = remaining; leaderSpeed = 0; }
      } else if (edge.kind === 'lane' && vehicle.reserved !== next && !canEnter(next, vehicle)) {
        gap = remaining; leaderSpeed = 0;                     // wait at the stop line
      } else {
        for (const other of vehicles) {
          if (other === vehicle) continue;
          // The car ahead may have just turned onto a different connector than
          // ours while its tail is still in front of us: treat every branch
          // leaving this lane (all short) as ahead.
          const ahead = other.edge === next || (edge.kind === 'lane' && edges[other.edge].kind === 'connector' && edges[other.edge].from === edge.id);
          if (!ahead) continue;
          const g = remaining + other.s - other.length;
          if (g < gap) { gap = g; leaderSpeed = other.v; }
        }
        if (edge.kind === 'lane' && vehicle.reserved !== next && gap === Infinity) {
          // Not reserved yet but clear: claim the junction when close enough.
          if (remaining < vehicle.v * vehicle.v / (2 * decel) + 3) {
            vehicle.reserved = next;
            occupancy[next]++;
          }
        }
      }
    }
    outGap = gap; outSpeed = leaderSpeed;
  }

  function respawn(vehicle) {
    let total = 0;
    for (let k = 0; k < spawns.length; k++) total += edges[spawns[k]].weight;
    let pick = random() * total, startIndex = 0;
    while (startIndex < spawns.length - 1 && (pick -= edges[spawns[startIndex]].weight) > 0) startIndex++;
    for (let k = 0; k < spawns.length; k++) {
      const lane = edges[spawns[(startIndex + k) % spawns.length]];
      if (freeAtStart(lane.id, vehicle) > vehicle.length + 10) {
        if (vehicle.release >= 0) { occupancy[vehicle.release] = Math.max(0, occupancy[vehicle.release] - 1); vehicle.release = -1; }
        vehicle.edge = lane.id;
        vehicle.prev = -1;
        vehicle.s = vehicle.length;
        vehicle.v = lane.speed * .7;
        vehicle.next = chooseNext(lane);
        return true;
      }
    }
    return false;
  }

  function idm(vehicle, gap, leaderSpeed, limit) {
    const v0 = limit * vehicle.desired;
    const dv = vehicle.v - leaderSpeed;
    const sStar = minGap + Math.max(0, vehicle.v * headway + vehicle.v * dv / (2 * Math.sqrt(accel * decel)));
    const free = 1 - Math.pow(vehicle.v / Math.max(v0, .1), 4);
    const interaction = gap === Infinity ? 0 : Math.pow(sStar / Math.max(gap, .05), 2);
    return Math.max(-hardDecel, accel * (free - interaction));
  }

  function step(dt) {
    if (dt <= 0) return;
    for (const vehicle of vehicles) {
      const edge = edges[vehicle.edge];
      let limit = edge.speed;
      // Slow down ahead of a turn.
      if (vehicle.next >= 0 && edges[vehicle.next].kind === 'connector' && edges[vehicle.next].turn !== 'straight') {
        const remaining = edge.length - vehicle.s;
        const turn = edges[vehicle.next].speed * .9;
        limit = Math.min(limit, Math.sqrt(turn * turn + 2 * decel * .6 * Math.max(0, remaining - 2)));
      }
      leaderGap(vehicle, 45);
      const gap = outGap;
      const a = idm(vehicle, gap, outSpeed, limit);
      vehicle.v = Math.max(0, vehicle.v + a * dt);
      let move = vehicle.v * dt;
      if (gap !== Infinity) move = Math.min(move, Math.max(0, gap - .3));
      vehicle.s += move;
      vehicle.wheel = (vehicle.wheel + move / wheelRadius) % (Math.PI * 2);
      if (vehicle.release >= 0 && edges[vehicle.edge].kind === 'lane' && vehicle.s - vehicle.length > .5) {
        occupancy[vehicle.release] = Math.max(0, occupancy[vehicle.release] - 1);
        vehicle.release = -1;
      }
      while (vehicle.s > edges[vehicle.edge].length) {
        const current = edges[vehicle.edge];
        if (current.kind === 'connector') vehicle.release = current.id;   // freed once the tail clears
        if (vehicle.next < 0) {
          if (!respawn(vehicle)) { vehicle.s = current.length; vehicle.v = 0; }
          break;
        }
        if (current.kind === 'lane' && vehicle.reserved !== vehicle.next) {
          // Junction not granted: hold at the line.
          if (!canEnter(vehicle.next, vehicle)) { vehicle.s = current.length; vehicle.v = 0; break; }
          vehicle.reserved = vehicle.next;
          occupancy[vehicle.next]++;
        }
        vehicle.s -= current.length;
        vehicle.prev = vehicle.edge;
        vehicle.edge = vehicle.next;
        if (edges[vehicle.edge].kind === 'lane') vehicle.reserved = -1;
        vehicle.next = chooseNext(edges[vehicle.edge]);
      }
    }
    writePoses();
  }

  const front = new Float64Array(3), rear = new Float64Array(3);
  function sampleBehind(vehicle, s, out) {
    let edge = edges[vehicle.edge];
    if (s < 0 && vehicle.prev >= 0) { edge = edges[vehicle.prev]; s += edge.length; }
    if (s < 0 && edge.previous.length === 1) { edge = edges[edge.previous[0]]; s += edge.length; }
    if (s < 0) {
      // Freshly respawned: extrapolate straight back from the lane start.
      sampleEdge(edge, 0, out);
      out[0] += Math.sin(out[2]) * s; out[1] += Math.cos(out[2]) * s;
      return out;
    }
    return sampleEdge(edge, s, out);
  }

  function writePoses() {
    for (let i = 0; i < vehicles.length; i++) {
      const vehicle = vehicles[i];
      // Axles track the path (front near the nose, rear near the tail), so a
      // long bus cuts the inside of a turn like a real one instead of
      // swinging its nose across the opposite lane.
      const overhang = Math.min(1.2, vehicle.length * .2);
      sampleBehind(vehicle, vehicle.s - overhang, front);
      sampleBehind(vehicle, vehicle.s - vehicle.length + overhang, rear);
      const dx = front[0] - rear[0], dz = front[1] - rear[1];
      poses[i * 4] = (front[0] + rear[0]) / 2;
      poses[i * 4 + 1] = (front[1] + rear[1]) / 2;
      poses[i * 4 + 2] = dx * dx + dz * dz > 1e-6 ? Math.atan2(dx, dz) : front[2];
      poses[i * 4 + 3] = vehicle.wheel;
    }
  }

  writePoses();
  return {
    vehicles, poses, step,
    get count() { return vehicles.length; },
    /** Run the simulation forward (e.g. so the cinematic starts mid-traffic). */
    warm(seconds, dt = 1 / 30) { for (let t = 0; t < seconds; t += dt) step(dt); },
    occupancy
  };
}
