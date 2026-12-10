import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildLaneGraph, sampleEdge } from '../src/city/city-roads.mjs';
import { createTrafficSim } from '../src/city/city-traffic-core.mjs';
import { findStreetWindow, exteriorSill } from '../src/city/bedroom-window.mjs';

const roads = JSON.parse(readFileSync(new URL('../public/assets/city/city-roads.json', import.meta.url)));
const graph = buildLaneGraph(roads);

test('lane graph: one lane per direction, right-hand offset, connectors at every junction', () => {
  const segments = roads.streets.reduce((n, street) => n + street.path.length - 1, 0);
  assert.equal(graph.lanes.length, segments * 2);
  // Eastbound lane on Rua das Acácias (z = 12) drives on the south (+z) side in Brazil.
  const east = graph.lanes.find(lane => lane.street === 'rua-acacias' && lane.from === 'C3' && lane.to === 'C4');
  assert.ok(east.points[0][1] > 12, 'eastbound lane is on the +z side');
  const west = graph.lanes.find(lane => lane.street === 'rua-acacias' && lane.from === 'C4' && lane.to === 'C3');
  assert.ok(west.points[0][1] < 12, 'westbound lane is on the -z side');
  // A four-way junction: 4 incoming × 3 movements (no U-turns).
  assert.equal(graph.connectors.filter(c => c.node === 'C4').length, 12);
  for (const connector of graph.connectors) {
    const from = graph.edges[connector.from], to = graph.edges[connector.to];
    assert.ok(Math.hypot(connector.points[0][0] - from.points.at(-1)[0], connector.points[0][1] - from.points.at(-1)[1]) < 1e-9);
    assert.ok(Math.hypot(connector.points.at(-1)[0] - to.points[0][0], connector.points.at(-1)[1] - to.points[0][1]) < 1e-9);
  }
  assert.ok(graph.spawns.length >= 6);
  assert.ok(graph.lanes.every(lane => lane.next.length || lane.sink), 'every lane leads somewhere or leaves the map');
});

test('lane graph: crossing movements conflict, parallel right turns do not', () => {
  const at = graph.connectors.filter(c => c.node === 'C4');
  const straightNS = at.find(c => c.turn === 'straight' && graph.edges[c.from].street === 'avenida-brasil');
  const straightEW = at.find(c => c.turn === 'straight' && graph.edges[c.from].street === 'rua-acacias');
  assert.ok(straightNS.conflicts.includes(straightEW.id));
  const rights = at.filter(c => c.turn === 'right');
  assert.equal(rights.length, 4);
  for (const a of rights) for (const b of rights) if (a !== b) assert.ok(!a.conflicts.includes(b.id));
});

test('sampleEdge returns heading along travel', () => {
  const east = graph.lanes.find(lane => lane.street === 'rua-acacias' && lane.from === 'C3' && lane.to === 'C4');
  const out = new Float64Array(3);
  sampleEdge(east, east.length / 2, out);
  assert.ok(Math.abs(out[2] - Math.PI / 2) < 1e-6, 'eastbound yaw = +π/2');
});

function footprintsOverlap(sim, graph) {
  // Oriented-rectangle check using poses (centre, yaw) and vehicle length/width.
  const width = 1.9;
  const { poses, vehicles } = sim;
  for (let i = 0; i < vehicles.length; i++) {
    for (let j = i + 1; j < vehicles.length; j++) {
      const dx = poses[j * 4] - poses[i * 4], dz = poses[j * 4 + 1] - poses[i * 4 + 1];
      const reach = (vehicles[i].length + vehicles[j].length) / 2;
      if (dx * dx + dz * dz > reach * reach + width * width) continue;
      // Separating axis test on the two rectangles.
      const axes = [];
      for (const k of [i, j]) { const yaw = poses[k * 4 + 2]; axes.push([Math.sin(yaw), Math.cos(yaw)], [Math.cos(yaw), -Math.sin(yaw)]); }
      const corners = k => {
        const yaw = poses[k * 4 + 2], f = [Math.sin(yaw), Math.cos(yaw)], r = [Math.cos(yaw), -Math.sin(yaw)];
        const hl = vehicles[k].length / 2 - .1, hw = width / 2 - .1;
        return [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) => [poses[k * 4] + f[0] * hl * a + r[0] * hw * b, poses[k * 4 + 1] + f[1] * hl * a + r[1] * hw * b]);
      };
      const A = corners(i), B = corners(j);
      const separated = axes.some(([ax, az]) => {
        const pa = A.map(([x, z]) => x * ax + z * az), pb = B.map(([x, z]) => x * ax + z * az);
        return Math.max(...pa) < Math.min(...pb) || Math.max(...pb) < Math.min(...pa);
      });
      if (!separated) return [vehicles[i], vehicles[j], graph.edges[vehicles[i].edge], graph.edges[vehicles[j].edge]];
    }
  }
  return null;
}

test('traffic: no overlaps, keeps moving, uses turns and respawns over 10 simulated minutes', () => {
  const sim = createTrafficSim(graph, { count: 22, seed: 3 });
  assert.equal(sim.count, 22);
  const turns = new Set();
  let respawns = 0, minSpeedSum = Infinity;
  const lastEdge = sim.vehicles.map(v => v.edge);
  const dt = 1 / 30;
  for (let frame = 0; frame < 30 * 600; frame++) {
    sim.step(dt);
    if (frame % 3 === 0) {
      const hit = footprintsOverlap(sim, graph);
      assert.equal(hit, null, hit && `overlap at frame ${frame}: ${hit[2].id}/${hit[3].id} s=${hit[0].s.toFixed(2)}/${hit[1].s.toFixed(2)}`);
    }
    sim.vehicles.forEach((v, i) => {
      if (v.edge !== lastEdge[i]) {
        const edge = graph.edges[v.edge];
        if (edge.kind === 'connector') turns.add(edge.turn);
        if (edge.kind === 'lane' && edge.spawn && graph.edges[lastEdge[i]].sink) respawns++;
        lastEdge[i] = v.edge;
      }
    });
    if (frame % 300 === 299) {
      const mean = sim.vehicles.reduce((a, v) => a + v.v, 0) / sim.vehicles.length;
      minSpeedSum = Math.min(minSpeedSum, mean);
    }
    for (const v of sim.vehicles) {
      if (v.v > graph.edges[v.edge].speed * 1.2 + .01) assert.fail(`speeding ${v.v.toFixed(2)} on ${graph.edges[v.edge].kind} ${graph.edges[v.edge].turn ?? ""} limit ${graph.edges[v.edge].speed}`);
      assert.ok(Number.isFinite(v.s));
    }
  }
  assert.deepEqual([...turns].sort(), ['left', 'right', 'straight']);
  assert.ok(respawns > 5, `cars leave the map and come back (${respawns})`);
  assert.ok(minSpeedSum > 2, `no gridlock: mean speed stays above 2 m/s (${minSpeedSum.toFixed(2)})`);
  for (let i = 0; i < sim.occupancy.length; i++) assert.ok(sim.occupancy[i] >= 0 && sim.occupancy[i] <= 3);
});

test('traffic: deterministic for a seed', () => {
  const a = createTrafficSim(graph, { count: 12, seed: 9 }), b = createTrafficSim(graph, { count: 12, seed: 9 });
  a.warm(20); b.warm(20);
  assert.deepEqual([...a.poses], [...b.poses]);
});

test('traffic: same-lane followers keep at least the minimum gap', () => {
  const sim = createTrafficSim(graph, { count: 30, seed: 11, minGap: 2.2 });
  for (let frame = 0; frame < 30 * 120; frame++) {
    sim.step(1 / 30);
    for (const a of sim.vehicles) for (const b of sim.vehicles) {
      if (a === b || a.edge !== b.edge || b.s <= a.s) continue;
      assert.ok(b.s - b.length - a.s > -.01, 'follower never inside leader');
    }
  }
});

test('window extractor finds the bedroom street window and its exterior sill', () => {
  const scene = JSON.parse(readFileSync(new URL('../public/assets/bedroom/scene.json', import.meta.url)));
  const window = findStreetWindow(scene);
  assert.ok(window.opening.xMax - window.opening.xMin > 1, 'window wider than a metre');
  assert.ok(window.opening.yMin > .7 && window.opening.yMin < 1.3);
  assert.ok(window.opening.yMax > window.opening.yMin + .8);
  assert.ok(Math.abs(window.wall.outer - window.room.max[2]) < .2);
  const sill = exteriorSill(window);
  assert.ok(sill.landing[2] > window.wall.outer, 'landing point is outside the wall');
  assert.ok(Math.abs(sill.landing[1] - sill.top) < 1e-9);
  const stored = JSON.parse(readFileSync(new URL('../public/assets/city/bedroom-window.json', import.meta.url)));
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(stored.sill.landing[i] - sill.landing[i]) < 1e-6, 'bedroom-window.json is up to date (node tools/city/window-anchors.mjs)');
});

test('city anchors: every opening anchor exists, route ends on the sill, validation passes', async () => {
  const { execFileSync } = await import('node:child_process');
  const file = JSON.parse(readFileSync(new URL('../public/assets/city/city-anchors.json', import.meta.url)));
  const ids = file.anchors.map(anchor => anchor.id);
  for (const id of ['opening.city_start', 'opening.bird_follow_start', 'opening.bird_pov_start', 'opening.flight_route',
    'opening.house_approach', 'opening.window_exterior', 'opening.window_landing']) assert.ok(ids.includes(id), id);
  const route = file.anchors.find(anchor => anchor.id === 'opening.flight_route');
  const landing = file.anchors.find(anchor => anchor.id === 'opening.window_landing');
  assert.deepEqual(route.samples.at(-1), landing.position);
  assert.ok(route.clearance.minimum >= 1);
  assert.ok(route.traffic.shareOfTimeWithCarBelow >= .3);
  assert.equal(landing.width > 1.5, true);
  // Regenerating from the current bedroom/city data must still validate.
  execFileSync(process.execPath, [new URL('../tools/city/anchors.mjs', import.meta.url).pathname, '--check'], { stdio: 'pipe' });
});

test('city LOD prunes small far pieces and keeps near or large ones', async () => {
  const { prunePieces } = await import('../src/city/city-lod.js');
  // Three flat-shaded quads (split vertices, welded by position): a small one
  // near the eye, a small one far away and a big one far away.
  const quad = (x, z, size) => [[x, 0, z], [x + size, 0, z], [x + size, size, z], [x, size, z]];
  const pieces = [quad(2, 5, .3), quad(0, 80, .3), quad(0, 90, 6)];
  const world = new Float32Array(pieces.flat(2));
  const index = [];
  pieces.forEach((_, p) => index.push(p * 4, p * 4 + 1, p * 4 + 2, p * 4, p * 4 + 2, p * 4 + 3));
  const kept = prunePieces(index, world, [0, 1.6, 0]);
  assert.deepEqual([...kept], [0, 1, 2, 0, 2, 3, 8, 9, 10, 8, 10, 11]);
});
