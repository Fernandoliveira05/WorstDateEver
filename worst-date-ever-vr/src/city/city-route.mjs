// Smooth 3D routes (centripetal Catmull-Rom through control points) with
// arc-length sampling, plus box clearance helpers. Pure: used by the anchors
// tool, node tests, the preview and the cinematic.

function catmull(p0, p1, p2, p3, t, out) {
  // Centripetal parameterisation (alpha = .5): no cusps or overshoot loops.
  const d = (a, b) => Math.pow(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), .5) || 1e-4;
  const t0 = 0, t1 = t0 + d(p0, p1), t2 = t1 + d(p1, p2), t3 = t2 + d(p2, p3);
  const u = t1 + (t2 - t1) * t;
  for (let k = 0; k < 3; k++) {
    const a1 = (t1 - u) / (t1 - t0) * p0[k] + (u - t0) / (t1 - t0) * p1[k];
    const a2 = (t2 - u) / (t2 - t1) * p1[k] + (u - t1) / (t2 - t1) * p2[k];
    const a3 = (t3 - u) / (t3 - t2) * p2[k] + (u - t2) / (t3 - t2) * p3[k];
    const b1 = (t2 - u) / (t2 - t0) * a1 + (u - t0) / (t2 - t0) * a2;
    const b2 = (t3 - u) / (t3 - t1) * a2 + (u - t1) / (t3 - t1) * a3;
    out[k] = (t2 - u) / (t2 - t1) * b1 + (u - t1) / (t2 - t1) * b2;
  }
  return out;
}

/**
 * Sample a curve through `points` every `step` metres of arc length.
 * @returns {{length: number, samples: number[][], tangents: number[][], s: number[]}}
 */
export function sampleRoute(points, step = .5, density = 40) {
  const dense = [];
  const extended = [
    points[0].map((v, k) => 2 * v - points[1][k]), ...points, points.at(-1).map((v, k) => 2 * v - points.at(-2)[k])
  ];
  for (let i = 1; i < extended.length - 2; i++) {
    for (let j = 0; j < density; j++) dense.push(catmull(extended[i - 1], extended[i], extended[i + 1], extended[i + 2], j / density, [0, 0, 0]));
  }
  dense.push(points.at(-1).slice());
  const cum = [0];
  for (let i = 1; i < dense.length; i++) cum.push(cum[i - 1] + Math.hypot(...dense[i].map((v, k) => v - dense[i - 1][k])));
  const length = cum.at(-1);
  const samples = [], tangents = [], s = [];
  let j = 1;
  const count = Math.max(2, Math.ceil(length / step) + 1);
  for (let i = 0; i < count; i++) {
    const target = Math.min(length, i * length / (count - 1));
    while (j < cum.length - 1 && cum[j] < target) j++;
    const f = (target - cum[j - 1]) / ((cum[j] - cum[j - 1]) || 1);
    const p = dense[j - 1].map((v, k) => v + (dense[j][k] - v) * f);
    const dir = dense[j].map((v, k) => v - dense[j - 1][k]);
    const n = Math.hypot(...dir) || 1;
    samples.push(p);
    tangents.push(dir.map(v => v / n));
    s.push(target);
  }
  return { length, samples, tangents, s };
}

/** Distance from a point to an axis-aligned box {min, max} (0 inside). */
export function boxDistance(p, box) {
  let sum = 0;
  for (let k = 0; k < 3; k++) {
    const d = Math.max(box.min[k] - p[k], 0, p[k] - box.max[k]);
    sum += d * d;
  }
  return Math.sqrt(sum);
}

/** Smallest clearance along samples against boxes, with the culprit. */
export function routeClearance(samples, boxes, { from = 0, to = samples.length } = {}) {
  let best = { distance: Infinity, index: -1, box: null };
  for (let i = from; i < to; i++) for (const box of boxes) {
    const d = boxDistance(samples[i], box);
    if (d < best.distance) best = { distance: d, index: i, box };
  }
  return best;
}
