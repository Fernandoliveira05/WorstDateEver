// Regenerate public/assets/city/city-anchors.json (opening cinematic anchors)
//   node tools/city/anchors.mjs            write + validate
//   node tools/city/anchors.mjs --check    validate only (exit 1 on failure)
//
// Everything is derived from data, not hand-placed in a scene:
//   * window anchors from the bedroom colliders (bedroom-window.mjs, the same
//     extractor tools/city/window-anchors.mjs uses for bedroom-window.json);
//   * the flight route from the street graph (city-roads.json): rooftops over
//     Avenida Brasil, a low pass above the westbound lane of Rua das Acácias
//     (one left turn at the C4 junction), then the approach to the sill;
//   * clearance against every footprint the city builder exported
//     (city-bounds.json), and traffic under the low pass from the traffic sim.
import { readFileSync, writeFileSync } from 'node:fs';
import { findStreetWindow, exteriorSill } from '../../src/city/bedroom-window.mjs';
import { sampleRoute, routeClearance, boxDistance } from '../../src/city/city-route.mjs';
import { buildLaneGraph } from '../../src/city/city-roads.mjs';
import { createTrafficSim, TRAFFIC_DEFAULTS } from '../../src/city/city-traffic-core.mjs';

const ROOT = new URL('../..', import.meta.url).pathname;
const read = path => JSON.parse(readFileSync(ROOT + path, 'utf8'));
const check = process.argv.includes('--check');
const r = (v, d = 3) => Math.round(v * 10 ** d) / 10 ** d;
const rv = v => v.map(x => r(x));
const norm = v => { const n = Math.hypot(...v) || 1; return v.map(x => x / n); };
const sub = (a, b) => a.map((v, k) => v - b[k]);
const add = (a, b) => a.map((v, k) => v + b[k]);
const scale = (a, s) => a.map(v => v * s);

const roads = read('public/assets/city/city-roads.json');
const bounds = read('public/assets/city/city-bounds.json');
const window = findStreetWindow(read('public/assets/bedroom/scene.json'));
const sill = exteriorSill(window);

// ---------------------------------------------------------------- route
const node = id => roads.nodes[id];
const acacias = roads.streets.find(street => street.id === 'rua-acacias');
const avenue = roads.streets.find(street => street.id === 'avenida-brasil');
const [ax] = node('C4');                          // avenue centre line x
const [, sz] = node('C3');                        // Rua das Acácias centre line z
const westLane = sz - (acacias.laneOffset ?? roads.laneOffset);   // westbound lane (drives -x)
const curb = sz - acacias.width / 2;              // house-side curb
const landing = sill.landing;
const lowHeight = 4.4;                            // above the westbound cars (bus roof ~3.2 m)

const control = [
  [ax + 26, 27, 118],                 // lead-in: high above the north-east blocks
  [ax + 19, 24, 99],
  [ax + 12, 21, 80],                  // rooftop height, north-east of the avenue
  [ax + 5, 17.5, 62],
  [ax + .6, 11.5, 44],
  [ax, 7, 28],                        // descending over the avenue median
  [ax - .4, lowHeight + .8, sz + 5],  // into the junction
  [ax - 6, lowHeight + .2, westLane + .4], // the one turn: left onto Rua das Acácias
  [ax - 16, lowHeight, westLane],     // low pass over the westbound lane
  [ax - 26, lowHeight - .1, westLane],
  [landing[0] + 6.2, lowHeight - .5, westLane - .4],
  [landing[0] + 2.2, 3.35, curb - 1.4], // curving toward the house, over the sidewalk
  [landing[0] + .25, 3.05, 6.5],      // above the front wall (muro)
  [landing[0], 2.1, landing[2] + .95],
  [landing[0], landing[1] + .22, landing[2] + .32],
  landing.slice()
];
const route = sampleRoute(control, .5);

// Named stretches, by arc length.
const nearest = point => {
  let best = 0, bestD = Infinity;
  route.samples.forEach((p, i) => { const d = Math.hypot(...sub(p, point)); if (d < bestD) { bestD = d; best = i; } });
  return route.s[best];
};
const segments = [
  { name: 'rooftops', from: 0, to: nearest(control[4]) },
  { name: 'avenue-descent', from: nearest(control[4]), to: nearest(control[6]) },
  { name: 'turn', from: nearest(control[6]), to: nearest(control[7]) },
  { name: 'street-low', from: nearest(control[7]), to: nearest(control[10]) },
  { name: 'house-approach', from: nearest(control[10]), to: nearest(control[13]) },
  { name: 'landing', from: nearest(control[13]), to: route.length }
].map(segment => ({ ...segment, from: r(segment.from, 2), to: r(segment.to, 2) }));
const segment = name => segments.find(item => item.name === name);

// ---------------------------------------------------------------- clearance
const solid = bounds.items.filter(item => !['street', 'reserved', 'plant', 'sill'].includes(item.kind) || item.tag?.startsWith('kit_'));
const landingStart = route.s.findIndex(s => s >= segment('landing').from);
const flight = routeClearance(route.samples, solid, { to: landingStart });
// In the landing flare only the house itself is allowed close (the bird lands
// on its sill); everything else keeps the same margin.
const flare = routeClearance(route.samples, solid.filter(item => item.tag !== 'player_house'), { from: landingStart });
const groundClear = Math.min(...route.samples.slice(0, landingStart).map(p => p[1] - (roads.levels?.sidewalk ?? 0)));
// The landing must come straight in through the window's footprint.
const opening = window.opening;
const flareInsideOpening = route.samples.slice(landingStart).every(p => p[0] > opening.xMin && p[0] < opening.xMax);

// ---------------------------------------------------------------- traffic under the low pass
const low = segment('street-low');
const lowSamples = route.samples.filter((_, i) => route.s[i] >= low.from && route.s[i] <= low.to);
const lowX = [Math.min(...lowSamples.map(p => p[0])), Math.max(...lowSamples.map(p => p[0]))];
const graph = buildLaneGraph(roads);
const sim = createTrafficSim(graph, TRAFFIC_DEFAULTS);
sim.warm(TRAFFIC_DEFAULTS.warm);                    // same start state as loadCity()
let framesWithCar = 0, frames = 0, under = 0, maxRoof = 0;
for (let t = 0; t < 90; t += 1 / 30) {
  sim.step(1 / 30);
  frames++;
  let any = false;
  for (let i = 0; i < sim.vehicles.length; i++) {
    const x = sim.poses[i * 4], z = sim.poses[i * 4 + 1];
    if (x < lowX[0] || x > lowX[1] || Math.abs(z - sz) > acacias.width / 2) continue;
    any = true;
    // Height of the route above this car.
    let best = Infinity, y = 0;
    for (const p of lowSamples) { const d = Math.hypot(p[0] - x, p[2] - z); if (d < best) { best = d; y = p[1]; } }
    const roof = sim.vehicles[i].typeName === 'bus' ? 3.2 : sim.vehicles[i].typeName === 'van' ? 2.2 : 1.6;
    maxRoof = Math.max(maxRoof, roof);
    if (y - roof < 1) under++;
  }
  if (any) framesWithCar++;
}
const trafficShare = framesWithCar / frames;

// ---------------------------------------------------------------- sidewalk walks
// Straight pedestrian lines along both sidewalks of Rua das Acácias (seen from
// the window), at the building side of each sidewalk, clear of street furniture.
const walkY = roads.levels?.sidewalk ?? -.12;
const lotEdge = curb - roads.sidewalk;                      // house-side building line
const farEdge = sz + acacias.width / 2 + roads.sidewalk;   // opposite building line
const walks = [
  { id: 'city.walk.acacias_north', from: [-24, walkY, lotEdge + .6], to: [24, walkY, lotEdge + .6] },
  { id: 'city.walk.acacias_south', from: [26, walkY, farEdge - 1.1], to: [-17.5, walkY, farEdge - 1.1] }
];
const furniture = bounds.items.filter(item => ['pole', 'lamp', 'street', 'wall', 'building'].includes(item.kind));
for (const walk of walks) {
  const n = Math.ceil(Math.hypot(...sub(walk.to, walk.from)) / .25);
  let worst = { distance: Infinity };
  for (let i = 0; i <= n; i++) {
    const p = walk.from.map((v, k) => v + (walk.to[k] - v) * i / n);
    for (const box of furniture) {
      const d = boxDistance([p[0], 0, p[2]], { min: [box.min[0], 0, box.min[2]], max: [box.max[0], 0, box.max[2]] });
      if (d < worst.distance) worst = { distance: d, tag: box.tag };
    }
  }
  walk.clearance = r(worst.distance, 2);
  walk.nearest = worst.tag;
}

// ---------------------------------------------------------------- anchors
const at = s => {
  let i = route.s.findIndex(v => v >= s);
  if (i < 0) i = route.s.length - 1;
  return { position: route.samples[i], forward: route.tangents[i] };
};
const start = at(0);
const followStart = add(add(start.position, scale(start.forward, -7)), [0, 2.2, 0]);
const pov = at(segment('avenue-descent').from + 4);
const approach = at(segment('house-approach').from);
const windowExterior = [opening.center[0] + .15, opening.center[1] + .1, sill.facade + 1.6];

const anchors = {
  version: 1,
  about: 'Opening cinematic anchors in game metres (x east, y up, z toward Rua das Acácias). Generated by tools/city/anchors.mjs from bedroom colliders, city-roads.json and city-bounds.json; do not edit by hand.',
  generated: { window: 'public/assets/bedroom/scene.json', roads: 'public/assets/city/city-roads.json', bounds: 'public/assets/city/city-bounds.json' },
  anchors: [
    { id: 'opening.city_start', kind: 'camera', about: 'Establishing shot: the neighbourhood from above the north-east rooftops, looking at the player\'s street.',
      position: [r(ax + 26), 31, 86], target: [r(landing[0] + 8), 2, r(sz - 2)], fov: 55 },
    { id: 'opening.bird_follow_start', kind: 'camera', about: 'Chase camera behind and above the bird at the route start.',
      position: rv(followStart), target: rv(start.position), forward: rv(norm(sub(start.position, followStart))) },
    { id: 'opening.bird_pov_start', kind: 'camera', about: 'Switch to the bird\'s point of view as it starts down Avenida Brasil.',
      position: rv(pov.position), forward: rv(pov.forward), s: r(segment('avenue-descent').from + 4, 2) },
    { id: 'opening.flight_route', kind: 'route', about: 'Bird flight path, centripetal Catmull-Rom through `control`; `samples` every ~0.5 m of arc length with unit `tangents`. Ends on opening.window_landing.',
      control: control.map(rv), length: r(route.length, 2), segments,
      samples: route.samples.map(rv), tangents: route.tangents.map(rv),
      clearance: { minimum: r(flight.distance, 2), at: r(route.s[flight.index], 1), nearest: flight.box?.tag, landingMinimum: r(flare.distance, 2), groundMinimum: r(groundClear, 2) },
      traffic: { lane: 'rua-acacias westbound', lowPassX: lowX.map(v => r(v, 1)), shareOfTimeWithCarBelow: r(trafficShare, 2), ...TRAFFIC_DEFAULTS } },
    { id: 'opening.house_approach', kind: 'pose', about: 'Where the bird leaves the street and turns toward the bedroom window.',
      position: rv(approach.position), forward: rv(approach.forward), s: segment('house-approach').from },
    { id: 'opening.window_exterior', kind: 'camera', about: 'Outside the open bedroom window, looking in at the sill.',
      position: rv(windowExterior), target: rv([opening.center[0], opening.yMin + .3, window.wall.inner]) },
    { id: 'opening.window_landing', kind: 'surface', about: 'Top of the exterior sill under the bedroom window: where the bird\'s feet land. `normal` is the outward wall normal; `up` the sill surface normal; the bird faces `facing` (into the room).',
      position: rv(landing), normal: sill.normal, up: [0, 1, 0], facing: [0, 0, -1], width: r(sill.width),
      depth: r(sill.max[2] - sill.min[2]), sillTop: r(sill.top), edge: r(sill.front), edgeInset: sill.edgeInset, pane: sill.pane,
      sill: { min: rv(sill.min), max: rv(sill.max) },
      opening: { xMin: opening.xMin, xMax: opening.xMax, yMin: opening.yMin, yMax: opening.yMax } },
    ...walks.map(walk => ({ id: walk.id, kind: 'walk', about: 'Pedestrian line on a Rua das Acácias sidewalk (bedroom window view).',
      points: [walk.from.map(v => r(v)), walk.to.map(v => r(v))], clearance: walk.clearance, nearest: walk.nearest }))
  ]
};

// ---------------------------------------------------------------- report
const failures = [];
if (flight.distance < 1) failures.push(`route clearance ${flight.distance.toFixed(2)} m near ${flight.box?.tag} at s=${route.s[flight.index].toFixed(1)}`);
if (flare.distance < .5) failures.push(`landing clearance ${flare.distance.toFixed(2)} m near ${flare.box?.tag}`);
if (!flareInsideOpening) failures.push('landing flare leaves the window opening span');
if (trafficShare < .3) failures.push(`cars under the low pass only ${(trafficShare * 100).toFixed(0)}% of the time`);
if (under) failures.push(`${under} frames with a vehicle roof within 1 m of the route`);
for (const walk of walks) if (walk.clearance < .4) failures.push(`${walk.id} passes ${walk.clearance} m from ${walk.nearest}`);
if (Math.hypot(...sub(route.samples.at(-1), landing)) > 1e-6) failures.push('route does not end on the landing point');
console.log(`route ${route.length.toFixed(1)} m, ${route.samples.length} samples; clearance ${flight.distance.toFixed(2)} m (${flight.box?.tag} @ s=${route.s[flight.index].toFixed(1)}), ` +
  `flare ${flare.distance.toFixed(2)} m, ground ${groundClear.toFixed(2)} m`);
console.log(`segments ${segments.map(s => `${s.name} ${s.from}-${s.to}`).join(', ')}`);
console.log(`walks ${walks.map(w => `${w.id} clear ${w.clearance} m (${w.nearest})`).join(', ')}`);
console.log(`low pass x ${lowX.map(v => v.toFixed(1)).join('..')}: car below ${(trafficShare * 100).toFixed(0)}% of 90 s, tallest roof ${maxRoof} m`);
if (failures.length) {
  console.error('FAIL\n  ' + failures.join('\n  '));
  process.exitCode = 1;
}
if (!check) {
  writeFileSync(ROOT + 'public/assets/city/city-anchors.json', JSON.stringify(anchors, (key, value) =>
    Array.isArray(value) && value.length <= 3 && value.every(v => typeof v === 'number') ? JSON.stringify(value) : value, 1)
    .replace(/"\[([^\]]*)\]"/g, '[$1]') + '\n');
  console.log('wrote public/assets/city/city-anchors.json');
}
