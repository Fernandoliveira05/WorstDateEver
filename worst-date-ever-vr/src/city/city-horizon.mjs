// Horizon skirt geometry for the city (pure: no THREE, testable in Node).
//
// The city ground stops at a ~±146 m square and the blocks at ±95 m, while the
// opening flight starts 136 m out and looks everywhere. The skirt closes the
// world in one flat-shaded, vertex-coloured triangle soup (~2.3k triangles,
// one draw call):
//
//   • outer ground: a ring from the city ground's square edge (shared edge, no
//     overlap, no z-fighting) out to well past the ridges;
//   • a low green foothill ring;
//   • a ring of clustered low-poly alpine mountains: each mountain is an
//     irregular faceted cone (jittered sides, rings and apex, plus smaller
//     companion peaks) with dark slate / rose / ochre rock faces and ragged
//     warm-white snow caps.
//
// Everything is placed in city space at its real distance; the shader squeezes
// whatever lies past the camera's far plane back inside it (city-materials.js,
// CITY_HORIZON), and height-based horizon fog fades the feet into the sky.

export const HORIZON_DEFAULTS = {
  // Roughly the middle of the opening route (66,118) → (1.6,3.7), so the ring
  // is about equally far from every flight point.
  centre: [20, 35],
  outer: 460,
  groundSegments: 26,
  // Radial rows of the outer ground (fractions from the city edge to `outer`):
  // short triangles keep the far-plane squeeze from skewing their shading.
  groundRows: [0, .12, .3, .6, 1],
  rings: [
    // Low green foothills in front of the mountains.
    { kind: 'foothills', radius: 300, segments: 28, foot: -40, back: 38, backHeight: .45,
      min: 5, max: 16, seed: 3, color: [.11, .155, .055], crestColor: [.135, .18, .065], jitter: .12 },
    // Clustered alpine mountains: base ring of peaks + smaller companions.
    // Each peak gets 9 sides, 4 tiers and an off-centre apex (~63 triangles).
    {
      kind: 'alpine', radius: 366, depth: 12, count: 18, companions: .78,
      min: 26, max: 82, seed: 11, segments: 12,
      aspect: [.95, 1.30], snowline: .57, snowMin: 11,
      foot: -52, back: 50, backHeight: .42
    }
  ]
};

/** Radial wobble of the ridges, ± this fraction of the ring radius. */
export const WOBBLE = .04;

// Linear-ish vertex colours, lit per facet by the shared city material (warm
// sun + cool sky/ground ambient). Neutral snow + rock ramps let the sun paint
// bright faces cream-pink and shadow faces deep slate/plum.
const ROCK = {
  green: [[.035, .052, .026], [.050, .068, .030]],
  low: [[.024, .020, .034], [.036, .030, .046], [.048, .036, .052], [.032, .026, .040]],
  mid: [[.070, .043, .057], [.108, .060, .074], [.043, .035, .053], [.150, .078, .078], [.240, .105, .045]],
  high: [[.175, .100, .112], [.125, .080, .096], [.225, .128, .130], [.165, .098, .108], [.330, .145, .055]]
};
const SNOW = [[.930, .800, .760], [.860, .745, .745], [.780, .770, .830], [.945, .845, .800]];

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

function scaleColor(color, factor) {
  return [color[0] * factor, color[1] * factor, color[2] * factor];
}
function pick(palette, random) {
  return palette[Math.min(palette.length - 1, Math.floor(random() * palette.length))];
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

  // Triangle with an "inward/up" facing check. The camera is always inside the
  // ring and above the ground, so every face looks toward the local axis
  // (mx,mz) or up, and the BackSide never faces the camera.
  function triangle(a, b, c, color) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const tx = (a[0] + b[0] + c[0]) / 3, tz = (a[2] + b[2] + c[2]) / 3;
    const facing = ny * 50 + nx * (cx - tx) + nz * (cz - tz);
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

  function buildFoothills(ring) {
    const random = rng(ring.seed * 7 + 1);
    const profile = ridgeProfile(ring.seed);
    const columns = [];
    for (let i = 0; i < ring.segments; i++) {
      const a = (i + (random() - .5) * .55) / ring.segments * Math.PI * 2;
      const wobble = (random() - .5) * ring.radius * WOBBLE * 2;
      const h = ring.min + (ring.max - ring.min) * profile(a);
      columns.push([
        at(a, ring.radius + ring.foot + wobble, y0),
        at(a, ring.radius + wobble, y0 + h),
        at(a, ring.radius + ring.back + wobble, y0 + h * ring.backHeight)
      ]);
    }
    for (let i = 0; i < columns.length; i++) {
      const p = columns[i], q = columns[(i + 1) % columns.length];
      const shade = 1 + (random() - .5) * 2 * ring.jitter;
      const face = ring.color.map(c => c * shade);
      const crest = (ring.crestColor ?? ring.color).map(c => c * shade);
      triangle(p[0], q[0], q[1], face);
      triangle(p[0], q[1], p[1], face);
      triangle(p[1], q[1], q[2], crest);
      triangle(p[1], q[2], p[2], crest);
    }
  }

  function buildAlpine(ring) {
    const random = rng(ring.seed * 17 + 5);
    // Low-frequency height rhythm gives natural clusters of tall and smaller peaks.
    const waves = [[2, .55, random() * 6.283], [3, .30, random() * 6.283], [5, .15, random() * 6.283]];
    const rhythm = a => {
      let v = 0;
      for (const [f, amp, phase] of waves) v += amp * Math.sin(a * f + phase);
      return .5 + .5 * v;   // 0..1
    };

    const mountains = [];
    const count = ring.count ?? 22;
    for (let i = 0; i < count; i++) {
      const a = (i + (random() - .45) * .72) / count * Math.PI * 2;
      const h = ring.min + (ring.max - ring.min) * (.28 + .72 * Math.min(1, Math.max(0, rhythm(a) * 1.05 + (random() - .5) * .18)));
      const r = ring.radius + (random() - .5) * 2 * ring.depth;
      const aspect = ring.aspect[0] + random() * (ring.aspect[1] - ring.aspect[0]);
      const baseRadius = Math.max(18, h * aspect);
      mountains.push({ a, r, h, baseRadius, seed: Math.floor(random() * 1e9) });
      if (random() < (ring.companions ?? 0)) {
        const side = random() < .5 ? -1 : 1;
        const ca = a + side * (.048 + random() * .070);
        const cr = r + (random() - .45) * ring.depth * 1.8;
        const ch = h * (.50 + random() * .28);
        const cbr = baseRadius * (.58 + random() * .24);
        mountains.push({ a: ca, r: cr, h: ch, baseRadius: cbr, seed: Math.floor(random() * 1e9), companion: true });
      }
    }

    const heroTiers = [0, .20, .40, .60, .80];
    const heroRadii = [1, .78, .58, .40, .22];
    const minorTiers = [0, .26, .52, .76];
    const minorRadii = [1, .68, .44, .24];

    function faceColor(a, b, c, h, mountain, rr) {
      const avgY = (a[1] + b[1] + c[1]) / 3 - y0;
      const rel = avgY / Math.max(1, h);
      const ragged = (rr() - .5) * .26;
      let snow = avgY > ring.snowMin && rel > mountain.snowline + ragged;
      // Ragged snow tongues / hanging patches below the main snowline.
      if (!snow && avgY > ring.snowMin * .9 && rel > mountain.snowline - .14 && rr() < .14) snow = true;
      // Exposed rock outcrops poking through the snow cap.
      if (snow && rel < mountain.snowline + .25 && rr() < .07) snow = false;
      if (snow) return scaleColor(pick(SNOW, rr), .92 + rr() * .14);
      if (rel < .11 && rr() < .60) return scaleColor(pick(ROCK.green, rr), .88 + rr() * .20);
      const band = rel < .30 ? ROCK.low : rel < mountain.snowline + .02 ? ROCK.mid : ROCK.high;
      return scaleColor(pick(band, rr), .88 + rr() * .20);
    }

    function addMountain(mountain) {
      const rr = rng(mountain.seed);
      const { a, r, h, baseRadius } = mountain;
      const mx = cx + Math.cos(a) * r, mz = cz + Math.sin(a) * r;
      const tiers = mountain.companion ? minorTiers : heroTiers;
      const radii = mountain.companion ? minorRadii : heroRadii;
      const N = mountain.companion ? 9 : ring.segments ?? 12;
      const sectorAngle = [], sectorScale = [];
      for (let i = 0; i < N; i++) {
        sectorAngle.push(i / N * Math.PI * 2 + (rr() - .5) * .36);
        // Some sectors bulge out as long spurs, others cut in as gullies.
        sectorScale.push(.66 + rr() * .70);
      }
      // Off-centre summit makes the peak lean like a real ridge.
      const offX = (rr() - .5) * baseRadius * .42;
      const offZ = (rr() - .5) * baseRadius * .42;
      const summitY = y0 + h * (.94 + rr() * .12);
      const tierVary = tiers.map((t, k) => k === 0 ? 0 : t * (.92 + rr() * .16));
      const rows = [];
      for (let k = 0; k < tiers.length; k++) {
        const row = [];
        for (let i = 0; i < N; i++) {
          const ang = sectorAngle[i] + (k ? (rr() - .5) * .14 : (rr() - .5) * .06);
          const ringScale = 1 + (k ? (rr() - .5) * .34 : (rr() - .5) * .16);
          const radius = baseRadius * radii[k] * sectorScale[i] * ringScale;
          const t = tiers[k];
          const x = mx + offX * t + Math.cos(ang) * radius;
          const z = mz + offZ * t + Math.sin(ang) * radius;
          const y = k === 0 ? y0 : y0 + h * tierVary[k] * (1 + (rr() - .5) * .20);
          row.push([x, y, z]);
        }
        rows.push(row);
      }
      const summit = [mx + offX, summitY, mz + offZ];
      const snowline = ring.snowline + (rr() - .5) * .12;
      const palette = { snowline };
      for (let k = 0; k < rows.length - 1; k++) {
        const p = rows[k], q = rows[k + 1];
        for (let i = 0; i < N; i++) {
          const j = (i + 1) % N;
          const p0 = p[i], p1 = p[j], q0 = q[i], q1 = q[j];
          if ((i + k) & 1) {
            triangle(p0, p1, q1, faceColor(p0, p1, q1, h, palette, rr));
            triangle(p0, q1, q0, faceColor(p0, q1, q0, h, palette, rr));
          } else {
            triangle(p0, p1, q0, faceColor(p0, p1, q0, h, palette, rr));
            triangle(p1, q1, q0, faceColor(p1, q1, q0, h, palette, rr));
          }
        }
      }
      const top = rows[rows.length - 1];
      for (let i = 0; i < N; i++) {
        const j = (i + 1) % N;
        triangle(top[i], top[j], summit, faceColor(top[i], top[j], summit, h, palette, rr));
      }
    }

    for (const mountain of mountains) addMountain(mountain);
  }

  for (const ring of rings) {
    if (ring.kind === 'alpine') buildAlpine(ring);
    else buildFoothills(ring);
  }
  return { positions: new Float32Array(positions), colors: new Float32Array(colors), triangles: positions.length / 9 };
}
