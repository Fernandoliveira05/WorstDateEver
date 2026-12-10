// Pure flight-path math for the opening bird (no three.js; plain [x, y, z]).
//
// Conventions (match public/assets/bird/bird.glb and three.js):
//   world Y is up; the bird model faces +Z with its left wing on +X.
//   Orientation is returned as Euler angles for order 'YXZ':
//     yaw   about +Y, 0 = facing +Z
//     pitch about +X, positive = nose DOWN (three.js Rx convention)
//     roll  about +Z, positive = LEFT wing UP
//
// The route is a centripetal Catmull-Rom spline re-parameterised by arc
// length, so speeds are in m/s and positions do not bunch at control points.

export const DEG = Math.PI / 180;
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = a => Math.hypot(a[0], a[1], a[2]);
const norm = a => { const l = len(a) || 1; return mul(a, 1 / l); };
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const smoothstep = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
export const lerp = (a, b, t) => a + (b - a) * t;
export const lerp3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

/** Rotate a bird-local vector by yaw (about +Y). */
export function yawRotate(v, yaw) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c];
}

/** Yaw that turns the model's +Z toward a direction (ignores its Y). */
export const yawOf = dir => Math.atan2(dir[0], dir[2]);

function catmull(p0, p1, p2, p3, alpha) {
  // Centripetal Catmull-Rom (Barry-Goldman), t in [0, 1] between p1 and p2.
  const knot = (a, b, t) => t + Math.max(1e-6, len(sub(b, a)) ** alpha);
  const t0 = 0, t1 = knot(p0, p1, t0), t2 = knot(p1, p2, t1), t3 = knot(p2, p3, t2);
  return u => {
    const t = lerp(t1, t2, u);
    const A1 = add(mul(p0, (t1 - t) / (t1 - t0)), mul(p1, (t - t0) / (t1 - t0)));
    const A2 = add(mul(p1, (t2 - t) / (t2 - t1)), mul(p2, (t - t1) / (t2 - t1)));
    const A3 = add(mul(p2, (t3 - t) / (t3 - t2)), mul(p3, (t - t2) / (t3 - t2)));
    const B1 = add(mul(A1, (t2 - t) / (t2 - t0)), mul(A2, (t - t0) / (t2 - t0)));
    const B2 = add(mul(A2, (t3 - t) / (t3 - t1)), mul(A3, (t - t1) / (t3 - t1)));
    return add(mul(B1, (t2 - t) / (t2 - t1)), mul(B2, (t - t1) / (t2 - t1)));
  };
}

/**
 * @param {number[][]} points  >= 2 control points the curve passes through
 * @param {{alpha?: number, samplesPerSegment?: number}} [options]
 */
export function createFlightPath(points, { alpha = .5, samplesPerSegment = 48 } = {}) {
  if (!Array.isArray(points) || points.length < 2) throw new Error('flight path needs at least two points');
  const pts = points.map(p => [+p[0], +p[1], +p[2]]);
  // Phantom end points continue the first/last segment straight.
  const first = sub(mul(pts[0], 2), pts[1]);
  const last = sub(mul(pts[pts.length - 1], 2), pts[pts.length - 2]);
  const ext = [first, ...pts, last];
  const table = [];               // [s, position]
  let s = 0, prev = null;
  for (let i = 1; i < ext.length - 2; i++) {
    const seg = catmull(ext[i - 1], ext[i], ext[i + 1], ext[i + 2], alpha);
    for (let k = i === 1 ? 0 : 1; k <= samplesPerSegment; k++) {
      const p = seg(k / samplesPerSegment);
      if (prev) s += len(sub(p, prev));
      table.push([s, p]);
      prev = p;
    }
  }
  const length = s;

  function positionAt(distance) {
    const d = clamp(distance, 0, length);
    let lo = 0, hi = table.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (table[mid][0] <= d) lo = mid; else hi = mid; }
    const [s0, a] = table[lo], [s1, b] = table[hi];
    return lerp3(a, b, s1 > s0 ? (d - s0) / (s1 - s0) : 0);
  }

  function tangentAt(distance, h = .05) {
    const d = clamp(distance, 0, length);
    const a = positionAt(Math.max(0, d - h)), b = positionAt(Math.min(length, d + h));
    return norm(sub(b, a));
  }

  /** Signed horizontal curvature (1/m); positive turns toward the bird's left. */
  function turnRateAt(distance, window = .8) {
    const t0 = tangentAt(distance - window / 2), t1 = tangentAt(distance + window / 2);
    const y0 = yawOf(t0), y1 = yawOf(t1);
    let dy = y1 - y0;
    while (dy > Math.PI) dy -= 2 * Math.PI;
    while (dy < -Math.PI) dy += 2 * Math.PI;
    // Increasing yaw turns +Z toward +X, i.e. toward the bird's left.
    return dy / window;
  }

  return { points: pts, length, positionAt, tangentAt, turnRateAt };
}

/**
 * Piecewise-linear speed (m/s) along the path. `keys` are [fraction, speed]
 * pairs (fraction of path length 0..1) or a single number.
 */
export function createSpeedProfile(length, keys, { steps = 2000 } = {}) {
  const list = typeof keys === 'number' ? [[0, keys], [1, keys]] : [...keys].sort((a, b) => a[0] - b[0]);
  if (!list.length) throw new Error('speed profile needs keys');
  if (list[0][0] > 0) list.unshift([0, list[0][1]]);
  if (list[list.length - 1][0] < 1) list.push([1, list[list.length - 1][1]]);
  const speedAt = distance => {
    const f = length > 0 ? clamp(distance / length, 0, 1) : 0;
    for (let i = 1; i < list.length; i++) {
      if (f <= list[i][0]) {
        const [f0, v0] = list[i - 1], [f1, v1] = list[i];
        return Math.max(.05, lerp(v0, v1, f1 > f0 ? (f - f0) / (f1 - f0) : 1));
      }
    }
    return Math.max(.05, list[list.length - 1][1]);
  };
  // Integrate t(s) with the trapezoid rule, then invert by table lookup.
  const ts = [0], ss = [0];
  for (let i = 1; i <= steps; i++) {
    const s0 = length * (i - 1) / steps, s1 = length * i / steps;
    ts.push(ts[i - 1] + (s1 - s0) * .5 * (1 / speedAt(s0) + 1 / speedAt(s1)));
    ss.push(s1);
  }
  const duration = ts[ts.length - 1];
  function distanceAt(time) {
    const t = clamp(time, 0, duration);
    let lo = 0, hi = ts.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (ts[mid] <= t) lo = mid; else hi = mid; }
    return lerp(ss[lo], ss[hi], ts[hi] > ts[lo] ? (t - ts[lo]) / (ts[hi] - ts[lo]) : 0);
  }
  return { duration, speedAt, distanceAt };
}

/**
 * Pose of the bird on the path: position + YXZ Euler with a coordinated-turn
 * bank (tan(roll) = v^2 * curvature / g) and pitch following the climb angle.
 */
export function flightPose(path, distance, speed, { maxBank = 40 * DEG, bankScale = 1, gravity = 9.81, pitchScale = 1 } = {}) {
  const position = path.positionAt(distance);
  const tangent = path.tangentAt(distance);
  const yaw = yawOf(tangent);
  const pitch = -Math.asin(clamp(tangent[1], -1, 1)) * pitchScale;
  const turn = path.turnRateAt(distance);
  const bank = clamp(Math.atan(speed * speed * turn / gravity) * bankScale, -maxBank, maxBank);
  return { position, tangent, yaw, pitch, roll: -bank, turn, climb: tangent[1] };
}

/**
 * Where the Landing clip must start so the feet touch `contact` exactly.
 * `normal` is the wall's outward normal (window -> street). The bird lands
 * facing into the room (-normal). `edgeInset` moves `position` inward when it
 * is the sill's outer edge rather than the contact point itself.
 * @param {{position:number[], normal:number[], edgeInset?:number}} sill
 * @param {{root_start_offset_gltf:number[], entry_speed_mps:number}} landingMeta bird.clips.json Landing entry
 */
export function landingEntry({ position, normal, edgeInset = 0 }, landingMeta) {
  const out = norm([normal[0], 0, normal[2]]);
  const forward = mul(out, -1);
  const contact = add(position, mul(forward, edgeInset));
  const yaw = yawOf(forward);
  const offset = landingMeta.root_start_offset_gltf;
  const entry = add(contact, yawRotate(offset, yaw));
  // The clip's initial root velocity is 2*dy horizontally and 2.3*dz vertically
  // (ease-out curves in build_bird.py); approach along that direction.
  const local = norm([0, -offset[1] * 2.3, -offset[2] * 2]);
  const direction = yawRotate(local, yaw);
  return { contact, yaw, forward, entry, direction, speed: landingMeta.entry_speed_mps };
}

/** Ballistic hop between two perches; u in [0, 1]. */
export function hopArc(from, to, u, height = .12) {
  const e = u * u * (3 - 2 * u);
  const p = lerp3(from, to, e);
  p[1] += 4 * height * u * (1 - u);
  return p;
}

export const vec = { add, sub, mul, dot, len, norm };
