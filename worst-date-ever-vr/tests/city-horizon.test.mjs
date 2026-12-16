import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildHorizonGeometry, rayToBox, HORIZON_DEFAULTS, WOBBLE } from '../src/city/city-horizon.mjs';
import { CITY_TIMES } from '../src/city/city-materials.js';

const ground = { minX: -146.3, maxX: 146.1, minZ: -142.2, maxZ: 150.4, y: -.16 };
const geometry = buildHorizonGeometry(ground, [.16, .2, .07]);
const anchors = JSON.parse(readFileSync(new URL('../public/assets/city/city-anchors.json', import.meta.url)));
const route = anchors.anchors.find(anchor => anchor.id === 'opening.flight_route');

test('horizon skirt stays lightweight: a few thousand triangles, one draw call', () => {
  assert.ok(geometry.triangles > 1500 && geometry.triangles < 3600, `${geometry.triangles} triangles`);
  assert.equal(geometry.positions.length, geometry.triangles * 9);
  assert.equal(geometry.colors.length, geometry.positions.length);
});

test('outer ground starts exactly on the city ground square and never below it', () => {
  const corners = [[ground.minX, ground.minZ], [ground.maxX, ground.minZ], [ground.maxX, ground.maxZ], [ground.minX, ground.maxZ]];
  const p = geometry.positions;
  for (const [x, z] of corners) {
    let found = false;
    for (let i = 0; i < p.length; i += 3) if (Math.abs(p[i] - x) < 1e-3 && Math.abs(p[i + 2] - z) < 1e-3) found = true;
    assert.ok(found, `corner ${x},${z} is a skirt vertex`);
  }
  let minY = Infinity;
  for (let i = 1; i < p.length; i += 3) minY = Math.min(minY, p[i]);
  assert.ok(minY >= ground.y - 1e-6, 'no skirt vertex below the city ground');
  // No skirt triangle overlaps the city ground (strictly inside the square).
  for (let t = 0; t < p.length; t += 9) {
    const cx = (p[t] + p[t + 3] + p[t + 6]) / 3, cz = (p[t + 2] + p[t + 5] + p[t + 8]) / 3;
    const inside = cx > ground.minX + .5 && cx < ground.maxX - .5 && cz > ground.minZ + .5 && cz < ground.maxZ - .5;
    assert.ok(!inside, `triangle ${t / 9} sits on the city ground`);
  }
});

test('every face looks up or toward the ring centre (front faces seen from the route)', () => {
  const p = geometry.positions;
  const [cx, cz] = HORIZON_DEFAULTS.centre;
  for (let t = 0; t < p.length; t += 9) {
    const u = [p[t + 3] - p[t], p[t + 4] - p[t + 1], p[t + 5] - p[t + 2]];
    const v = [p[t + 6] - p[t], p[t + 7] - p[t + 1], p[t + 8] - p[t + 2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const mx = (p[t] + p[t + 3] + p[t + 6]) / 3, mz = (p[t + 2] + p[t + 5] + p[t + 8]) / 3;
    assert.ok(n[1] * 50 + n[0] * (cx - mx) + n[2] * (cz - mz) >= -1e-6, `triangle ${t / 9} faces away`);
  }
});

test('the ridges ring the whole flight route, beyond the city ground', () => {
  const [cx, cz] = HORIZON_DEFAULTS.centre;
  const inner = Math.min(...HORIZON_DEFAULTS.rings.map(ring => ring.radius * (1 - WOBBLE) + ring.foot));
  for (const [x, , z] of route.samples) assert.ok(Math.hypot(x - cx, z - cz) < inner - 60, `route point ${x},${z} too close to the hills`);
  for (let a = 0; a < Math.PI * 2; a += .05) assert.ok(rayToBox(HORIZON_DEFAULTS.centre, a, ground) < inner, 'hills start past the ground square');
});

test('city fog fades to the sky horizon colour before the edge, for every time of day', () => {
  const sky = JSON.parse(readFileSync(new URL('../content/shared/sky.json', import.meta.url)));
  assert.equal(CITY_TIMES[0].fog, sky.golden.horizon);
  assert.equal(CITY_TIMES[1].fog, sky.day.horizon);
  assert.equal(CITY_TIMES[2].fog, sky.night.horizon);
  for (const preset of Object.values(CITY_TIMES)) assert.ok(preset.fogNear > 80 && preset.fogFar <= 250 && preset.fogNear < preset.fogFar);
});
