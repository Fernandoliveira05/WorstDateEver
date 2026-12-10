// Horizon skirt geometry for the city (pure: no THREE, testable in Node).
//
// The city ground stops at a ~±146 m square and the blocks at ±95 m, while the
// opening flight starts 136 m out and looks everywhere. The skirt closes the
// world in one flat-shaded, vertex-coloured triangle soup (~740 triangles,
// one draw call):
//
//   • outer ground: a ring from the city ground's square edge (shared edge, no
//     overlap, no z-fighting) out to well past the ridges;
//   • two rings of low hills/mountains around the route centre, low rolling
//     hills in front and taller slate ridges behind.
//
// Everything is placed in city space at its real distance; the shader squeezes
// whatever lies past the camera's far plane back inside it (city-materials.js,
// CITY_HORIZON), and the city fog fades the feet into the sky's horizon colour.

export const HORIZON_DEFAULTS = {
  // Roughly the middle of the opening route (66,118) → (1.6,3.7), so the ring
  // is about equally far from every flight point.
  centre: [20, 35],
  outer: 460,
  groundSegments: 40,
  // Radial rows of the outer ground (fractions from the city edge to `outer`):
  // short triangles keep the far-plane squeeze from skewing their shading.
  groundRows: [0, .12, .3, .6, 1],
  rings: [
    // Rolling hills: foot, crest, back (radius, height factor of the crest).
    { radius: 290, segments: 56, foot: -30, back: 40, backHeight: .45, min: 7, max: 26, seed: 3,
      color: [.1, .15, .055], jitter: .1 },
    // Slate mountains behind them.
    { radius: 370, segments: 40, foot: -45, back: 60, backHeight: .5, min: 34, max: 92, seed: 11,
      color: [.075, .1, .16], crestColor: [.12, .15, .22], jitter: .08 }
  ]
};

/** Radial wobble of the ridges, ± this fraction of the ring radius. */
export const WOBBLE = .04;

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; };
}

/** Periodic ridge profile in [0, 1] for angle a (closes at 2π). */
export function ridgeProfile(seed) {
  const random = rng(seed);
  const waves = [[2, .9], [3, .7], [5, .5], [8, .35], [13, .22]].map(([f, amp]) => [f, amp, random() * Math.PI * 2]);
  const total = waves.reduce((sum, [, amp]) => sum + amp, 0);
  return a => {
    let v = 0;
    for (const [f, amp, phase] of waves) v += amp * Math.sin(a * f + phase);
    // Sharpen the peaks a little: mountains, not sine waves.
    const n = (v / total) * .5 + .5;
    return Math.min(1, Math.max(0, n * n * (3 - 2 * n)));
  };
}

/** Distance from (cx,cz) along angle a to the edge of the box. The centre must be inside it. */
export function rayToBox([cx, cz], a, box) {
  const dx = Math.cos(a), dz = Math.sin(a);
  const tx = dx > 1e-9 ? (box.maxX - cx) / dx : dx < -1e-9 ? (box.minX - cx) / dx : Infinity;
  const tz = dz > 1e-9 ? (box.maxZ - cz) / dz : dz < -1e-9 ? (box.minZ - cz) / dz : Infinity;
  return Math.min(tx, tz);
}

/**
 * @param {object} ground the city ground square {minX, maxX, minZ, maxZ, y}
 * @param {number[]} groundColor linear rgb of the city ground
 * @returns {{positions: Float32Array, colors: Float32Array, triangles: number}}
 */
export function buildHorizonGeometry(ground, groundColor, options = {}) {
  const { centre, outer, groundSegments, groundRows, rings } = { ...HORIZON_DEFAULTS, ...options };
  const [cx, cz] = centre;
  const positions = [], colors = [];
  const y0 = ground.y;

  // Triangle with an "up/inward" facing check: the camera is always inside the
  // ring and above the ground, so every face must look toward the centre or up.
  function triangle(a, b, c, color) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const mx = (a[0] + b[0] + c[0]) / 3, mz = (a[2] + b[2] + c[2]) / 3;
    const facing = ny * 50 + nx * (cx - mx) + nz * (cz - mz);
    const tri = facing >= 0 ? [a, b, c] : [a, c, b];
    for (const p of tri) { positions.push(p[0], p[1], p[2]); colors.push(color[0], color[1], color[2]); }
  }

  // Outer ground: the box corners are vertices so the inner edge is exactly the
  // city ground's square.
  const angles = [];
  for (let i = 0; i < groundSegments; i++) angles.push(i / groundSegments * Math.PI * 2);
  for (const [x, z] of [[ground.minX, ground.minZ], [ground.maxX, ground.minZ], [ground.maxX, ground.maxZ], [ground.minX, ground.maxZ]]) {
    angles.push((Math.atan2(z - cz, x - cx) + Math.PI * 2) % (Math.PI * 2));
  }
  angles.sort((p, q) => p - q);
  const at = (a, r, y) => [cx + Math.cos(a) * r, y, cz + Math.sin(a) * r];
  for (let i = 0; i < angles.length; i++) {
    const a = angles[i], b = angles[(i + 1) % angles.length];
    const ra = rayToBox(centre, a, ground), rb = rayToBox(centre, b, ground);
    for (let k = 0; k + 1 < groundRows.length; k++) {
      const [t0, t1] = [groundRows[k], groundRows[k + 1]];
      const ia = at(a, ra + (outer - ra) * t0, y0), ib = at(b, rb + (outer - rb) * t0, y0);
      const oa = at(a, ra + (outer - ra) * t1, y0), ob = at(b, rb + (outer - rb) * t1, y0);
      triangle(ia, oa, ob, groundColor);
      triangle(ia, ob, ib, groundColor);
    }
  }

  for (const ring of rings) {
    const profile = ridgeProfile(ring.seed);
    const random = rng(ring.seed * 7 + 1);
    const rows = [];
    for (let i = 0; i < ring.segments; i++) {
      // A little radial wobble so the ring does not read as a circle.
      const a = (i + (random() - .5) * .5) / ring.segments * Math.PI * 2;
      const wobble = (random() - .5) * ring.radius * WOBBLE * 2;
      const h = ring.min + (ring.max - ring.min) * profile(a);
      rows.push([
        at(a, ring.radius + ring.foot + wobble, y0),
        at(a, ring.radius + wobble, y0 + h),
        at(a, ring.radius + ring.back + wobble, y0 + h * ring.backHeight)
      ]);
    }
    for (let i = 0; i < rows.length; i++) {
      const p = rows[i], q = rows[(i + 1) % rows.length];
      const shade = 1 + (random() - .5) * 2 * ring.jitter;
      const face = ring.color.map(c => c * shade);
      const crest = (ring.crestColor ?? ring.color).map(c => c * shade);
      triangle(p[0], q[0], q[1], face);
      triangle(p[0], q[1], p[1], face);
      triangle(p[1], q[1], q[2], crest);
      triangle(p[1], q[2], p[2], crest);
    }
  }
  return { positions: new Float32Array(positions), colors: new Float32Array(colors), triangles: positions.length / 9 };
}
