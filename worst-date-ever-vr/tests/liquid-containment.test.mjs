/**
 * Liquid containment: every generated hull and cross-section cap must stay
 * inside the vessel's measured inner wall.
 *
 * The fixture stores the conservative inner radius per height, measured by
 * `tools/liquid-audit/audit.mjs` from the real runtime mesh (GLB or code-built),
 * in the same local frame as the liquid rings.  The test rebuilds the hull the
 * renderer draws (24 segments), clips it at 25/50/90 % of capacity for tilts of
 * 0/30/60/90° around eight azimuths, rebuilds the same clipped-band cap, and
 * checks every sampled point against that wall.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fixture from './fixtures/liquid-containers.json' with { type: 'json' };
import { INTERACTABLE_IDS, interactableProfile } from '../src/interaction/profiles.mjs';
import { createLiquidVolume } from '../src/interaction/liquid.mjs';

const SEGMENTS = 24;
const TOLERANCE = .00025; // 0.25 mm; the fitted inset is at least 1.5 mm
const FILLS = [.25, .5, .9];
const TILTS = [0, 30, 60, 90];
const AZIMUTHS = [0, 45, 90, 135, 180, 225, 270, 315];

const dot = (point, normal) => point[0] * normal[0] + point[1] * normal[1] + point[2] * normal[2];

function interpolate(table, y) {
  if (y <= table[0][0]) return table[0][1];
  if (y >= table.at(-1)[0]) return table.at(-1)[1];
  let low = 0, high = table.length - 1;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (table[middle][0] <= y) low = middle; else high = middle;
  }
  const [y0, r0] = table[low], [y1, r1] = table[high];
  return r0 + (r1 - r0) * (y - y0) / Math.max(1e-12, y1 - y0);
}

function buildHull(rings) {
  const slices = rings.map(([y, r]) => Array.from({ length: SEGMENTS }, (_, i) => {
    const angle = i / SEGMENTS * Math.PI * 2;
    return [Math.sin(angle) * r, y, Math.cos(angle) * r];
  }));
  const bands = [];
  for (let row = 1; row < slices.length; row++) {
    const lower = slices[row - 1], upper = slices[row];
    const triangles = [], edges = [];
    for (let i = 0; i < SEGMENTS; i++) {
      const next = (i + 1) % SEGMENTS;
      triangles.push([lower[i], lower[next], upper[i]], [lower[next], upper[next], upper[i]]);
      edges.push([lower[i], lower[next]], [upper[i], upper[next]], [lower[i], upper[i]]);
    }
    bands.push({ triangles, edges });
  }
  return { slices, bands };
}

function cut(edges, normal, height) {
  const points = [];
  for (const [a, b] of edges) {
    const da = dot(a, normal) - height, db = dot(b, normal) - height;
    if ((da < 0) === (db < 0)) continue;
    const t = da / (da - db);
    points.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
  }
  return points;
}

function centerOf(points) {
  const sum = [0, 0, 0];
  for (const point of points) for (let axis = 0; axis < 3; axis++) sum[axis] += point[axis];
  return sum.map(value => value / Math.max(1, points.length));
}

function visible(points, normal, height) {
  return points.filter(point => dot(point, normal) <= height + 1e-9);
}

function sampleHull(bands, normal, height, out) {
  for (const { triangles } of bands) for (const triangle of triangles) {
    const shown = visible(triangle, normal, height);
    if (!shown.length) continue;
    out.push(...shown);
    out.push(centerOf(shown));
    // Edge midpoints catch a chord that is outside although its vertices are in.
    for (let i = 0; i < shown.length; i++) for (let j = i + 1; j < shown.length; j++) {
      out.push([(shown[i][0] + shown[j][0]) / 2, (shown[i][1] + shown[j][1]) / 2,
        (shown[i][2] + shown[j][2]) / 2]);
    }
  }
}

function sampleCap(bands, normal, height, out) {
  // Same orthonormal basis and angular sort as liquid-shader.mjs.
  const x = Math.abs(normal[1]) > .85 ? [1, 0, 0] : [0, 1, 0];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const length = a => Math.hypot(...a) || 1;
  let basisX = cross(x, normal).map(value => value / length(cross(x, normal)));
  const basisY = cross(normal, basisX);
  for (const { edges } of bands) {
    const cutPoints = cut(edges, normal, height);
    if (cutPoints.length < 3) continue;
    const middle = centerOf(cutPoints);
    const angle = point => {
      const relative = point.map((value, axis) => value - middle[axis]);
      return Math.atan2(dot(relative, basisY), dot(relative, basisX));
    };
    const sorted = cutPoints.slice().sort((a, b) => angle(a) - angle(b));
    out.push(...sorted, middle);
    for (let i = 1; i < sorted.length - 1; i++) {
      out.push(centerOf([sorted[0], sorted[i], sorted[i + 1]]));
    }
  }
}

function sampleBottom(rings, out) {
  const [y, radius] = rings[0];
  for (let i = 0; i < SEGMENTS; i++) {
    const angle = i / SEGMENTS * Math.PI * 2;
    for (let s = 0; s <= 8; s++) {
      const r = radius * s / 8;
      out.push([Math.sin(angle) * r, y, Math.cos(angle) * r]);
    }
  }
}

function close(a, b, epsilon) {
  return Math.abs(a - b) <= epsilon;
}

for (const id of INTERACTABLE_IDS) {
  const profile = interactableProfile(id);
  const liquid = profile.modules.LiquidContainer;
  if (!liquid?.interior?.length) continue;
  const measured = fixture.vessels[id];
  assert.ok(measured, `${id}: missing measured inner-wall fixture`);

  test(`liquid stays inside ${id}`, () => {
    assert.deepEqual(liquid.center.map(v => +v.toFixed(4)),
      measured.center.map(v => +v.toFixed(4)), `${id}: center drifted from the fixture`);
    const rotation = liquid.rotation ?? null;
    if (measured.rotation === null) assert.equal(rotation, null, `${id}: unexpected rotation`);
    else {
      assert.ok(rotation, `${id}: missing rotation`);
      for (let i = 0; i < 4; i++) assert.ok(close(rotation[i], measured.rotation[i], 1e-4),
        `${id}: rotation drifted from the fixture`);
    }

    const wall = measured.wall;
    const hull = buildHull(liquid.interior);
    const model = createLiquidVolume(liquid);
    let worst = 0, worstAt = null, samples = 0;

    const check = (point, label) => {
      samples++;
      const y = point[1];
      assert.ok(y >= wall[0][0] - .0002 && y <= wall.at(-1)[0] + .0002,
        `${id}: ${label} leaves the measured height range at y=${y.toFixed(4)}`);
      const pen = Math.hypot(point[0], point[2]) - interpolate(wall, y);
      if (pen > worst) { worst = pen; worstAt = { label, y, radius: Math.hypot(point[0], point[2]) }; }
      assert.ok(pen <= TOLERANCE,
        `${id}: ${label} penetrates ${(pen * 1000).toFixed(3)} mm at y=${y.toFixed(4)}`);
    };

    for (const fill of FILLS) {
      const volume = fill * liquid.capacityL;
      for (const tilt of TILTS) {
        const azimuths = tilt === 0 ? [0] : AZIMUTHS;
        for (const azimuth of azimuths) {
          const angle = tilt * Math.PI / 180;
          const phi = azimuth * Math.PI / 180;
          const normal = [Math.sin(angle) * Math.cos(phi), Math.cos(angle), Math.sin(angle) * Math.sin(phi)];
          const height = model.section(normal).offsetFor(volume);
          const hullPoints = [], capPoints = [], bottomPoints = [];
          sampleHull(hull.bands, normal, height, hullPoints);
          sampleCap(hull.bands, normal, height, capPoints);
          if (tilt === 0 && fill === FILLS[0]) sampleBottom(liquid.interior, bottomPoints);
          const tag = `${fill * 100}% ${tilt}° ${azimuth}°`;
          for (const point of hullPoints) check(point, 'hull ' + tag);
          for (const point of capPoints) check(point, 'cap ' + tag);
          for (const point of bottomPoints) check(point, 'bottom ' + tag);
        }
      }
    }
    assert.ok(worst <= TOLERANCE,
      `${id}: worst penetration ${(worst * 1000).toFixed(3)} mm at ${JSON.stringify(worstAt)} (${samples} samples)`);
  });
}
