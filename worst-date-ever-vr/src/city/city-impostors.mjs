// Cheap distant skyline / background neighbourhood (pure: no THREE).
//
// The playable city ends at bounds ±86/±90 m, its outer blocks already push
// their street walls ~10 m past that edge, and the city ground square extends
// 60 m further. This module fills that 60 m margin with one flat-shaded,
// vertex-coloured impostor ring: ~300 low-poly buildings with varied footprints,
// flat/hip/gable roofs, window strips and the odd roof tank, laid out in blocks
// separated by streets that continue the playable street grid. The whole ring
// is one mesh (one draw call) using the shared city material, so distance haze
// and the night glow (vertex alpha 0 window strips) apply for free.
//
// Everything is placed outside the playable blocks + `ring` clearance, and the
// strip under the opening flight's northern approach is height-capped so the
// bird always clears the skyline.

export const IMPOSTOR_DEFAULTS = Object.freeze({
  ring: 16,          // clear margin outside the playable bounds (outer row depth)
  expandX: 60,       // matches tools/city/build-city.py ground square
  expandZ: 60,
  seed: 20261215,
  maxTriangles: 15000
});

function hex(h) {
  const n = parseInt(h.replace('#', ''), 16);
  const srgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => v / 255);
  return srgb.map(c => c <= .04045 ? c / 12.92 : Math.pow((c + .055) / 1.055, 2.4));
}
const FACADES = ['#e6d6b8', '#d9a98c', '#b98b9e', '#a7a07a', '#c7b28a', '#9fb3a8', '#c99a73',
  '#d8c3a0', '#a98fa8', '#b7c2c4', '#d2b07a', '#c48f86', '#e8dcc8', '#cbb6a0', '#a9b7a0'].map(hex);
const ROOFS = ['#a4583b', '#8f4a34', '#b56746', '#96503c', '#7c4634', '#a97152', '#8f877d'].map(hex);
const PADS = ['#8d877b', '#7d8066', '#918a7e', '#86806f'].map(hex);
const STREET = hex('#5b5651');
const GLASS = [.058, .072, .086];
const LIT_GLASS = [.62, .45, .24];
const TANK = hex('#4d7e96');
const TANK_CONCRETE = hex('#a8a195');

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
    return ((s >>> 0) % 100000) / 100000;
  };
}
function shade(c, k) { return [c[0] * k, c[1] * k, c[2] * k]; }

/** Street centre lines from city-roads.json (used to keep grid streets open). */
export function impostorCorridors(roads) {
  const nodes = roads?.nodes ?? {};
  const horizontal = new Set(), vertical = new Set();
  for (const street of roads?.streets ?? []) {
    const a = nodes[street.path[0]], b = nodes[street.path[street.path.length - 1]];
    if (!a || !b) continue;
    if (Math.abs(a[0] - b[0]) < 1e-6) vertical.add(a[0]);
    else if (Math.abs(a[1] - b[1]) < 1e-6) horizontal.add(a[1]);
  }
  return { horizontal: [...horizontal], vertical: [...vertical] };
}

/**
 * @param {{min: number[], max: number[]}} bounds city-roads bounds ([x,z] in game metres)
 * @param {number} groundY y of the city ground square
 * @param {object} [options]
 * @returns {{positions: Float32Array, colors: Float32Array, triangles: number, buildings: number}}
 */
export function buildImpostorGeometry(bounds, groundY, options = {}) {
  const cfg = { ...IMPOSTOR_DEFAULTS, ...options };
  const corners = options.corridors ?? { horizontal: [], vertical: [] };
  const [minX, minZ] = bounds.min, [maxX, maxZ] = bounds.max;
  const inner = { minX: minX - cfg.ring, maxX: maxX + cfg.ring, minZ: minZ - cfg.ring, maxZ: maxZ + cfg.ring };
  const outer = { minX: minX - cfg.expandX, maxX: maxX + cfg.expandX, minZ: minZ - cfg.expandZ, maxZ: maxZ + cfg.expandZ };
  const rand = rng(cfg.seed);
  const positions = [], colors = [];
  let buildings = 0;

  function tri(a, b, c, color, alpha = 1) {
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    for (let i = 0; i < 3; i++) colors.push(color[0], color[1], color[2], alpha);
  }
  function quad(a, b, c, d, color, alpha = 1) {
    tri(a, b, c, color, alpha);
    tri(a, c, d, color, alpha);
  }
  function flatRect(x0, z0, x1, z1, y, color) {
    const a = [x0, y, z1], b = [x1, y, z1], c = [x1, y, z0], d = [x0, y, z0];
    quad(a, b, c, d, color);
  }
  function wallQuad(side, x0, x1, z0, z1, y0, y1, color, alpha = 1) {
    let a, b, c, d;
    if (side === '+z') { a = [x0, y0, z1]; b = [x1, y0, z1]; c = [x1, y1, z1]; d = [x0, y1, z1]; }
    else if (side === '-z') { a = [x1, y0, z0]; b = [x0, y0, z0]; c = [x0, y1, z0]; d = [x1, y1, z0]; }
    else if (side === '+x') { a = [x1, y0, z1]; b = [x1, y0, z0]; c = [x1, y1, z0]; d = [x1, y1, z1]; }
    else { a = [x0, y0, z0]; b = [x0, y0, z1]; c = [x0, y1, z1]; d = [x0, y1, z0]; }
    quad(a, b, c, d, color, alpha);
  }

  // Base street slab of the whole ring (inside the city ground square).
  const gy = groundY + .02;
  flatRect(outer.minX, outer.minZ, inner.minX, outer.maxZ, gy, STREET);
  flatRect(inner.maxX, outer.minZ, outer.maxX, outer.maxZ, gy, STREET);
  flatRect(inner.minX, outer.minZ, inner.maxX, inner.minZ, gy, STREET);
  flatRect(inner.minX, inner.maxZ, inner.maxX, outer.maxZ, gy, STREET);
  // Pavement slabs across the 16 m clearance margin so the city's exiting
  // streets and the outer-row building bases never show raw grass gaps.
  flatRect(minX - cfg.ring, outer.minZ, minX, outer.maxZ, gy, STREET);
  flatRect(maxX, outer.minZ, maxX + cfg.ring, outer.maxZ, gy, STREET);
  flatRect(minX, minZ - cfg.ring, maxX, minZ, gy, STREET);
  flatRect(minX, maxZ, maxX, maxZ + cfg.ring, gy, STREET);

  function addBuilding(x0, x1, z0, z1, height, style, facade, roofColor, lit) {
    const base = groundY + .03;
    const top = base + height;
    const sides = ['+z', '-z', '+x', '-x'];
    const trims = shade(facade, .86);
    const winY0 = base + height * .60, winY1 = base + height * .82;
    const upper = shade(facade, .9);
    for (const side of sides) {
      wallQuad(side, x0, x1, z0, z1, base, winY0, facade);
      wallQuad(side, x0, x1, z0, z1, winY0, winY1, lit ? LIT_GLASS : GLASS, lit ? 0 : 1);
      wallQuad(side, x0, x1, z0, z1, winY1, top, upper);
    }
    if (style === 'flat') {
      flatRect(x0, z0, x1, z1, top, roofColor);
      if (height > 6.5 && rand() < .26) {
        const tw = Math.min(1.25, (x1 - x0) * .24), td = Math.min(1.25, (z1 - z0) * .24);
        const tx0 = x1 - tw - .45, tz0 = z1 - td - .45;
        if (tx0 > x0 + .3 && tz0 > z0 + .3) {
          const ty0 = top - .06, ty1 = top + .85 + rand() * .35;
          const col = rand() < .6 ? TANK : TANK_CONCRETE;
          for (const side of sides) wallQuad(side, tx0, tx0 + tw, tz0, tz0 + td, ty0, ty1, col);
          flatRect(tx0, tz0, tx0 + tw, tz0 + td, ty1, shade(col, .86));
        }
      }
    } else if (style === 'hip') {
      const zc = (z0 + z1) / 2, xc = (x0 + x1) / 2;
      const dx = x1 - x0, dz = z1 - z0;
      const rise = .24 * Math.min(dx, dz) + .25;
      const ridge = top + rise;
      if (dx >= dz) {
        const half = dz / 2;
        let ra = x0 + half, rb = x1 - half;
        if (ra > rb) ra = rb = xc;
        quad([x0, top, z1], [x1, top, z1], [rb, ridge, zc], [ra, ridge, zc], roofColor);
        quad([x1, top, z0], [x0, top, z0], [ra, ridge, zc], [rb, ridge, zc], roofColor);
        tri([x1, top, z1], [x1, top, z0], [rb, ridge, zc], roofColor);
        tri([x0, top, z0], [x0, top, z1], [ra, ridge, zc], roofColor);
      } else {
        const half = dx / 2;
        let za = z0 + half, zb = z1 - half;
        if (za > zb) za = zb = zc;
        quad([x1, top, z1], [x1, top, z0], [xc, ridge, za], [xc, ridge, zb], roofColor);
        quad([x0, top, z0], [x0, top, z1], [xc, ridge, zb], [xc, ridge, za], roofColor);
        tri([x0, top, z1], [x1, top, z1], [xc, ridge, zb], roofColor);
        tri([x1, top, z0], [x0, top, z0], [xc, ridge, za], roofColor);
      }
    } else {
      const zc = (z0 + z1) / 2;
      const rise = .23 * (z1 - z0) + .2;
      const ridge = top + rise;
      quad([x0, top, z1], [x1, top, z1], [x1, ridge, zc], [x0, ridge, zc], roofColor);
      quad([x1, top, z0], [x0, top, z0], [x0, ridge, zc], [x1, ridge, zc], roofColor);
      tri([x1, top, z1], [x1, top, z0], [x1, ridge, zc], trims);
      tri([x0, top, z0], [x0, top, z1], [x0, ridge, zc], trims);
    }
    buildings++;
  }

  function fillBlock(rect, maxHeight) {
    const width = rect.x1 - rect.x0, depth = rect.z1 - rect.z0;
    flatRect(rect.x0, rect.z0, rect.x1, rect.z1, groundY + .045,
      PADS[Math.floor(rand() * PADS.length)]);
    const alongX = width >= depth;
    const longLen = alongX ? width : depth, shortLen = alongX ? depth : width;
    const cols = Math.max(2, Math.min(3, Math.round(longLen / 7.4)));
    const rows = shortLen > 12.5 ? 2 : 1;
    const cellL = longLen / cols, cellS = shortLen / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (rand() < .12) continue;   // courtyard / empty lot
        const gapL = .35 + rand() * .85, gapS = .35 + rand() * .85;
        let x0, x1, z0, z1;
        if (alongX) {
          x0 = rect.x0 + c * cellL + gapL / 2; x1 = rect.x0 + (c + 1) * cellL - gapL / 2;
          z0 = rect.z0 + r * cellS + gapS / 2; z1 = rect.z0 + (r + 1) * cellS - gapS / 2;
        } else {
          // Columns run along z, rows along x.
          x0 = rect.x0 + r * cellS + gapS / 2; x1 = rect.x0 + (r + 1) * cellS - gapS / 2;
          z0 = rect.z0 + c * cellL + gapL / 2; z1 = rect.z0 + (c + 1) * cellL - gapL / 2;
        }
        if (x1 - x0 < 2.7 || z1 - z0 < 2.7) continue;
        const rr = rand();
        let h, style;
        if (rr < .54) {
          h = 4.6 + rand() * 4.2;
          const sr = rand();
          style = sr < .42 ? 'hip' : sr < .72 ? 'gable' : 'flat';
        } else if (rr < .82) {
          h = 9.5 + rand() * 8.0; style = 'flat';
        } else if (rr < .94) {
          h = 17.5 + rand() * 7.5; style = 'flat';
        } else {
          h = 24 + rand() * 7; style = 'flat';
        }
        h = Math.max(4.2, Math.min(h, maxHeight));
        const facade = FACADES[Math.floor(rand() * FACADES.length)];
        const roofCol = style === 'flat'
          ? shade(hex(rand() < .5 ? '#b7b0a3' : '#8d867c'), .95 + rand() * .1)
          : ROOFS[Math.floor(rand() * 6)];
        const lit = rand() < .17;
        addBuilding(x0, x1, z0, z1, h, style, facade, roofCol, lit);
      }
    }
  }

  function laneBlocks(lo, hi, corridors, half) {
    const sorted = [...corridors].sort((a, b) => a - b);
    const segments = [];
    let start = lo;
    for (const c of sorted) {
      const a = c - half, b = c + half;
      if (b <= lo || a >= hi) continue;
      if (a - start > 7) segments.push([start, Math.min(a, hi)]);
      start = Math.max(start, b);
    }
    if (hi - start > 7) segments.push([start, hi]);
    const runs = [];
    for (const [s0, s1] of segments) {
      let cursor = s0;
      while (cursor < s1 - 6.5) {
        const remaining = s1 - cursor;
        let len = 13 + rand() * 11;
        if (remaining - len < 8) len = remaining;
        if (len < 7) break;
        runs.push([cursor, cursor + len]);
        cursor += len + 4 + rand() * 2;
        if (s1 - cursor < 8) break;
      }
    }
    return runs;
  }

  // Left / right strips: two lanes across x, blocks running along z. These
  // strips are well away from the flight path (x < -102 / x > 102).
  for (const [sx0, sx1] of [[outer.minX, inner.minX], [inner.maxX, outer.maxX]]) {
    const laneW = (sx1 - sx0 - 5) / 2;
    for (const [lx0, lx1] of [[sx0, sx0 + laneW], [sx0 + laneW + 5, sx1]]) {
      for (const [z0, z1] of laneBlocks(outer.minZ, outer.maxZ, corners.horizontal, 5.0)) {
        fillBlock({ x0: lx0, x1: lx1, z0, z1 }, 30);
      }
    }
  }
  // Bottom / top strips: two lanes across z, blocks running along x. The top
  // strip lies under the opening flight's northern approach (z > 106), so its
  // buildings stay low enough for the bird to clear them by ~10 m.
  for (const [sz0, sz1] of [[outer.minZ, inner.minZ], [inner.maxZ, outer.maxZ]]) {
    const laneD = (sz1 - sz0 - 5) / 2;
    const cap = (sz0 + sz1) / 2 >= inner.maxZ ? 15.5 : 30;
    for (const [lz0, lz1] of [[sz0, sz0 + laneD], [sz0 + laneD + 5, sz1]]) {
      for (const [x0, x1] of laneBlocks(inner.minX, inner.maxX, corners.vertical, 5.0)) {
        fillBlock({ x0, x1, z0: lz0, z1: lz1 }, cap);
      }
    }
  }

  return {
    positions: new Float32Array(positions),
    colors: new Float32Array(colors),
    triangles: positions.length / 9,
    buildings
  };
}
