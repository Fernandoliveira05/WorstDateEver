// Lane graph for the shared city, built from public/assets/city/city-roads.json.
//
// Every street segment between two nodes gets one lane per direction, offset to
// the right of travel (Brazil drives on the right). Lanes stop short of a
// junction; turning/straight connectors (quadratic curves) join an incoming
// lane to every outgoing lane except its own reverse. Two connectors through the
// same junction conflict when their curves pass within `conflictDistance`, so
// the simulation can let non-crossing movements share a junction. A node with a
// single street is a city edge: its outgoing lane is a spawn point and its
// incoming lane a sink.
//
// Pure data, no THREE: shared by the browser, the anchors tool and node tests.

const right = ([dx, dz]) => [-dz, dx];

function polylineLength(points) {
  let length = 0;
  for (let i = 1; i < points.length; i++) length += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  return length;
}

function cumulative(points) {
  const out = new Float64Array(points.length);
  for (let i = 1; i < points.length; i++) out[i] = out[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  return out;
}

function lineIntersection([ax, az], [adx, adz], [bx, bz], [bdx, bdz]) {
  const det = adx * bdz - adz * bdx;
  if (Math.abs(det) < 1e-6) return null;
  const t = ((bx - ax) * bdz - (bz - az) * bdx) / det;
  return [ax + adx * t, az + adz * t];
}

function quadratic(a, c, b, steps) {
  const points = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, u = 1 - t;
    points.push([u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]]);
  }
  return points;
}

function segmentDistance(p, q, r, s) {
  // Minimum distance between segments pq and rs (2D).
  const d = (a, b, c) => {
    const [ax, az] = a, [bx, bz] = b, [cx, cz] = c;
    const vx = bx - ax, vz = bz - az;
    const len = vx * vx + vz * vz || 1;
    const t = Math.max(0, Math.min(1, ((cx - ax) * vx + (cz - az) * vz) / len));
    return Math.hypot(ax + vx * t - cx, az + vz * t - cz);
  };
  const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const d1 = cross(p, q, r), d2 = cross(p, q, s), d3 = cross(r, s, p), d4 = cross(r, s, q);
  if (((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0))) return 0;
  return Math.min(d(p, q, r), d(p, q, s), d(r, s, p), d(r, s, q));
}

function polylineDistance(a, b) {
  let best = Infinity;
  for (let i = 1; i < a.length; i++) for (let j = 1; j < b.length; j++)
    best = Math.min(best, segmentDistance(a[i - 1], a[i], b[j - 1], b[j]));
  return best;
}

/**
 * @param {object} roads parsed city-roads.json
 * @param {object} [options]
 * @returns {{edges: object[], lanes: object[], connectors: object[], spawns: number[], nodes: object}}
 */
export function buildLaneGraph(roads, { conflictDistance = 2.4, curveSteps = 10, stopMargin = 1.2 } = {}) {
  const nodes = {};
  for (const [id, [x, z]] of Object.entries(roads.nodes)) nodes[id] = { id, x, z, streets: [], incoming: [], outgoing: [] };
  for (const street of roads.streets) for (const id of new Set(street.path)) nodes[id].streets.push(street);
  // Half the widest crossing street plus the crosswalk: where lanes stop.
  const trimAt = (node, street) => {
    const crossing = node.streets.filter(other => other !== street);
    if (!crossing.length) return 0;
    return Math.max(...crossing.map(other => other.width / 2)) + (roads.sidewalk ?? 2.5) * .2 + stopMargin;
  };
  const edges = [];
  const lanes = [];
  for (const street of roads.streets) {
    const offset = street.laneOffset ?? roads.laneOffset ?? 1.75;
    for (let i = 1; i < street.path.length; i++) {
      for (const [from, to] of [[street.path[i - 1], street.path[i]], [street.path[i], street.path[i - 1]]]) {
        const a = nodes[from], b = nodes[to];
        const length = Math.hypot(b.x - a.x, b.z - a.z);
        const dir = [(b.x - a.x) / length, (b.z - a.z) / length];
        const [rx, rz] = right(dir);
        const start = trimAt(a, street), end = trimAt(b, street);
        const p0 = [a.x + rx * offset + dir[0] * start, a.z + rz * offset + dir[1] * start];
        const p1 = [b.x + rx * offset - dir[0] * end, b.z + rz * offset - dir[1] * end];
        const lane = {
          id: edges.length, kind: 'lane', street: street.id, from, to, dir, offset,
          points: [p0, p1], speed: street.speed ?? 8.5, weight: street.weight ?? 1, next: [], previous: [],
          spawn: a.streets.length === 1, sink: b.streets.length === 1
        };
        lane.length = polylineLength(lane.points);
        lane.cumulative = cumulative(lane.points);
        edges.push(lane);
        lanes.push(lane);
        a.outgoing.push(lane);
        b.incoming.push(lane);
      }
    }
  }
  const connectors = [];
  for (const node of Object.values(nodes)) {
    for (const incoming of node.incoming) {
      for (const outgoing of node.outgoing) {
        if (outgoing.to === incoming.from && outgoing.street === incoming.street) continue;  // no U-turns
        const a = incoming.points.at(-1), b = outgoing.points[0];
        const control = lineIntersection(a, incoming.dir, b, outgoing.dir) ?? [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const points = quadratic(a, control, b, curveSteps);
        const turn = incoming.dir[0] * outgoing.dir[1] - incoming.dir[1] * outgoing.dir[0];
        const kind = Math.abs(turn) < .3 ? 'straight' : turn > 0 ? 'right' : 'left';
        const connector = {
          id: edges.length, kind: 'connector', node: node.id, from: incoming.id, to: outgoing.id, turn: kind,
          points, speed: kind === 'straight' ? Math.min(incoming.speed, outgoing.speed) : 4.2,
          next: [outgoing.id], previous: [incoming.id], conflicts: [], occupants: 0
        };
        connector.length = polylineLength(points);
        connector.cumulative = cumulative(points);
        edges.push(connector);
        connectors.push(connector);
        incoming.next.push(connector.id);
        outgoing.previous.push(connector.id);
      }
    }
  }
  for (let i = 0; i < connectors.length; i++) {
    for (let j = i + 1; j < connectors.length; j++) {
      const a = connectors[i], b = connectors[j];
      if (a.node !== b.node || a.from === b.from) continue;
      if (a.to === b.to || polylineDistance(a.points, b.points) < conflictDistance) {
        a.conflicts.push(b.id);
        b.conflicts.push(a.id);
      }
    }
  }
  const spawns = lanes.filter(lane => lane.spawn).map(lane => lane.id);
  return { edges, lanes, connectors, spawns, nodes };
}

/** Position and heading on an edge at arc length s, written into out[0..2]. */
export function sampleEdge(edge, s, out) {
  const { points, cumulative: cum } = edge;
  const t = Math.max(0, Math.min(edge.length, s));
  let lo = 0, hi = points.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= t) lo = mid; else hi = mid;
  }
  const span = cum[hi] - cum[lo] || 1;
  const f = (t - cum[lo]) / span;
  const a = points[lo], b = points[hi];
  out[0] = a[0] + (b[0] - a[0]) * f;
  out[1] = a[1] + (b[1] - a[1]) * f;
  out[2] = Math.atan2(b[0] - a[0], b[1] - a[1]);
  return out;
}
