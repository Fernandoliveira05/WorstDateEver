import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { assetMechanisms, assetsForScene } from '../asset-registry.mjs';
import { fitSourced } from './sourced.js';
import { buildParkSky } from './park-sky.js';
import { bakeParkWind, createParkWind, updateParkWind } from './park-wind.mjs';
import skyPalette from '../../content/shared/sky.json' with { type: 'json' };

export { updateParkWind };

export async function loadPicnicSpread() {
  const loader = new GLTFLoader();
  return Promise.all(assetsForScene('picnic').map(async ([id, asset]) => {
    const { scene: model } = await loader.loadAsync(asset.modelUrl);
    model.name = id;
    model.position.fromArray(asset.position);
    model.traverse(object => {
      if (object.isMesh) object.castShadow = object.receiveShadow = true;
    });
    return { ...asset, id, model, ...assetMechanisms(model, asset) };
  }));
}

// The park is dressed from the sourced CC0 set. These tables are kept as data
// so the physics colliders and the visual build cannot drift apart, and so
// tests can check the classification without loading GLBs.
export const PARK_TREE_LAYOUT = [
  [-2.80, -.95, 1.17, false], [3.25, -2, 1.25, true], [-4.7, -5.1, 1.15, true],
  [.2, -6.9, .96, false], [-2.65, -7.4, .9, false], [2.35, -7.45, .9, true],
  [5.8, -5.2, 1.15, false], [-5, 1.1, 1.0, false], [4.8, 5.1, .86, true],
  [-4.9, 5.4, .82, false], [.4, 7.2, .78, false], [8, 4.4, .72, false]
];

export const PARK_BENCH_LAYOUT = [
  [-3, -4.75], [2.6, -4.75], [1.0, 5.1], [-3.6, 5.6]
];

export const PARK_GARDEN_LAYOUT = [
  [-7.5, -5.5], [-5.7, -6.8], [-4.0, -7.7], [-1.3, -6.7], [1.1, -7.1],
  [3.7, -7.7], [7.0, -5.4], [8.2, -4.1], [5.9, 2.7], [7.2, 4.1],
  [4.3, 6.6], [-2.0, 6.2], [-5.0, 5.5], [-6.0, 2.5], [-7.1, .7]
];

export const PARK_CURB_LAYOUT = [
  [-6.5, -2.58], [-2.2, -2.58], [2.1, -2.58], [5.5, -2.58],
  [-5.2, -4.20], [-1.4, -4.20]
];

// Grabbable park items, classified with the same material vocabulary the
// venue impact/audio systems already understand. Glass bottles shatter above
// 3 m/s; produce, mushrooms and the paper lantern only bump and thud.
// Rest heights come from the market-stand top: its box spans y .915..1.005, so
// a prop sits at 1.005 + half its height. The rows are separated in x so no
// two bodies (and no bottle/produce pair) start inside another collider.
export const PARK_PROP_TABLE = [
  { id: 'park-produce-0', model: 'picnic-produce', position: [3.98, 1.090, -5.86], size: [.35, .17, .29], mass: .22, material: 'cloth', grip: 'picnic-produce' },
  { id: 'park-produce-1', model: 'picnic-produce', position: [5.52, 1.090, -5.86], size: [.35, .17, .29], mass: .22, material: 'cloth', grip: 'picnic-produce' },
  { id: 'park-bottle-0', model: 'bar-bottle', position: [4.42, 1.135, -5.86], size: [.07, .26, .07], mass: .31, material: 'glass', breakSpeed: 3.0, grip: 'bar-bottle' },
  { id: 'park-bottle-1', model: 'bar-bottle', position: [4.75, 1.135, -5.86], size: [.07, .26, .07], mass: .31, material: 'glass', breakSpeed: 3.0, grip: 'bar-bottle' },
  { id: 'park-bottle-2', model: 'bar-bottle', position: [5.08, 1.135, -5.86], size: [.07, .26, .07], mass: .31, material: 'glass', breakSpeed: 3.0, grip: 'bar-bottle' },
  { id: 'park-lantern', model: 'paper-lantern', position: [3.64, 1.175, -5.67], size: [.20, .34, .20], mass: .12, material: 'paper', grip: 'paper-lantern' },
  { id: 'park-mushroom-0', model: 'mushrooms', position: [-2.20, .065, 2.05], size: [.22, .13, .22], mass: .07, material: 'cloth', grip: 'mushrooms' },
  { id: 'park-mushroom-1', model: 'mushrooms', position: [2.05, .065, -2.05], size: [.22, .13, .22], mass: .07, material: 'cloth', grip: 'mushrooms' }
];

// The park floor is 22 m across, centred at z=-3.15. Props are only reset when
// they truly leave the park, not at the indoor table's z>2.2 line (which used
// to reset the mushroom that sits at z=2.05 every single tick).
export const PARK_RESET_BOUNDS = Object.freeze({
  minX: -11, maxX: 11, minY: -.22, minZ: -13.8, maxZ: 7.5
});

// Big non-breakable scenery. Boxes match the fitted visuals; tree trunks and
// the lamp post use cylinders so thrown props slide around them.
export const PARK_COLLIDER_TABLE = [
  ...PARK_TREE_LAYOUT.map(([x, z, scale], index) => ({
    id: 'tree-trunk-' + index, shape: 'cylinder', material: 'wood',
    radius: .20 * scale, height: 2.30 * scale, position: [x, 1.15 * scale, z]
  })),
  ...PARK_BENCH_LAYOUT.map(([x, z], index) => ({
    id: 'park-bench-' + index, shape: 'box', material: 'wood',
    size: [1.65, 1.0, .72], position: [x, .5, z]
  })),
  { id: 'street-lamp', shape: 'cylinder', material: 'metal',
    radius: .095, height: 2.90, position: [-1.35, 1.45, -4.35] },
  { id: 'trash-bin', shape: 'box', material: 'metal',
    size: [.52, .95, .52], position: [1.55, .475, -4.35] },
  // Moved out from under the west bench; the rack now stands between the two
  // benches, clear of the lamp post and the bin.
  { id: 'bike-rack', shape: 'box', material: 'metal',
    size: [1.70, 1.0, .80], position: [.30, .5, -4.85] },
  { id: 'park-sign', shape: 'box', material: 'wood',
    size: [.90, 1.50, .14], position: [-4.55, .78, -4.10] },
  { id: 'tree-planter', shape: 'box', material: 'wood',
    size: [1.10, .70, 1.10], position: [.20, .35, 3.75] },
  { id: 'hedge-east', shape: 'box', material: 'cloth',
    size: [2.20, 1.00, .65], position: [2.6, .50, 3.9] },
  { id: 'bush-south', shape: 'box', material: 'cloth',
    size: [1.40, 1.05, 1.15], position: [-2.7, .52, 4.2] },
  // At the sourced stand's real back (the model spans z -7.35..-5.75); the old
  // board at z=-6.35 was an invisible wall in the middle of the stall.
  { id: 'market-stand-back', shape: 'box', material: 'wood',
    size: [2.80, 2.20, .30], position: [4.75, 1.10, -7.20] },
  { id: 'market-stand-counter', shape: 'box', material: 'wood',
    size: [2.35, .92, .42], position: [4.75, .46, -5.80] },
  { id: 'market-stand-top', shape: 'box', material: 'wood',
    size: [2.45, .09, .50], position: [4.75, .96, -5.80] },
  { id: 'kiosk', shape: 'box', material: 'wood',
    size: [2.20, 2.90, 1.80], position: [-5.55, 1.45, -6.55] },
  ...PARK_CURB_LAYOUT.map(([x, z], index) => ({
    id: 'curb-' + index, shape: 'box', material: 'metal',
    size: [3.50, .12, .16], position: [x, .06, z]
  }))
];

// Source model ids whose wind is baked into the shared vertex shader. Kept as
// data so tests and documentation can name the animated scenery.
export const PARK_WIND_IDS = [
  'green-canopy-tree', 'pink-flowering-tree', 'bush', 'hedge', 'flower-patch',
  'grass-clump', 'string-lights', 'paper-lantern'
];

export function buildPicnicPark(THREE, { box, cylinder, sphere, mat, architecture, upholstery, wood, models }) {
  buildParkSky(THREE, architecture, skyPalette.day);
  const path = mat(0xd6ba94);
  box([24, .026, 1.54], [0, .004, -3.40], path);
  box([1.40, .022, 4.13], [4.20, .002, -6.21], path);
  box([1.32, .018, 7.4], [-5.65, .003, .06], path);
  box([10.9, .018, 1.26], [-.20, .004, 4.35], path);
  box([1.22, .017, 7.3], [5.24, .005, .62], path);
  const trunk = mat(0x76513f);
  const leaves = [mat(0x63864a), mat(0x77984e), mat(0x93a956)];
  const blossoms = [mat(0xc9859d), mat(0xdc9db0), mat(0xaa6e88)];
  const wind = createParkWind(THREE);
  // Collider copies are fitted to the loaded visual bounds below, so the table
  // stays a useful fallback for tests while the running park cannot drift.
  const colliders = PARK_COLLIDER_TABLE.map(collider => ({
    ...collider,
    position: [...collider.position],
    ...(collider.size ? { size: [...collider.size] } : {})
  }));
  const fitCollider = (id, object) => {
    const index = colliders.findIndex(collider => collider.id === id);
    if (index < 0 || !object) return;
    object.updateWorldMatrix(true, true);
    const bounds = new THREE.Box3().setFromObject(object);
    if (bounds.isEmpty()) return;
    const size = bounds.getSize(new THREE.Vector3());
    const centre = bounds.getCenter(new THREE.Vector3());
    colliders[index] = { ...colliders[index], size: size.toArray(), position: centre.toArray() };
  };

  const windPivot = (object, at, options) => {
    const pivot = new THREE.Group();
    pivot.position.fromArray(at);
    pivot.add(object);
    architecture.add(pivot);
    bakeParkWind(THREE, pivot, wind, options);
    return pivot;
  };

  const tree = (x, z, scale, pink, index) => {
    const source = models?.[pink ? 'pink-flowering-tree' : 'green-canopy-tree'];
    const fitted = fitSourced(THREE, source, [3.9 * scale, 4.45 * scale, 3.05 * scale],
      [0, 2.22 * scale, 0]);
    if (fitted) {
      if (pink) fitted.traverse(object => {
        if (!object.isMesh) return;
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        if (materials.some(material => /leaf|foliage|canopy/i.test(material?.name ?? '')))
          object.userData.parkWindColor = 0xe98fa8;
      });
      windPivot(fitted, [x, 0, z], { amplitude: .010 + .004 * scale, speed: .55 + scale * .22, phase: x * .37 + z * .21 + index });
      return;
    }
    cylinder([.16 * scale, 2.18 * scale, .16 * scale], [x, 1.09 * scale, z], trunk);
    const canopy = new THREE.Group();
    const palette = pink ? blossoms : leaves;
    for (const [i, [dx, dy, dz]] of [[0, 2.75, 0], [-.58, 2.4, -.15], [.56, 2.52, .12],
      [.09, 2.57, -.57], [-.20, 2.26, .48]].entries()) {
      sphere([1.06 * scale, .76 * scale, .92 * scale], [dx * scale, dy * scale, dz * scale], palette[i % 3], canopy);
    }
    windPivot(canopy, [x, 0, z], { amplitude: .012 + .004 * scale, speed: .6 + scale * .2, phase: x * .37 + z * .21 + index });
  };
  PARK_TREE_LAYOUT.forEach((args, index) => tree(...args, index));

  for (const [i, [x, z]] of PARK_GARDEN_LAYOUT.entries()) {
    const width = .9 + (i % 3) * .19;
    const plant = fitSourced(THREE, models?.bush, [width, width * .66, width * .75],
      [0, width * .33, 0], [0, i * .87, 0]);
    if (plant) windPivot(plant, [x, 0, z], { amplitude: .018, speed: .7 + (i % 4) * .09, phase: i * 1.7 });
    else sphere([.38, .22, .32], [x, .12, z], leaves[i % leaves.length]);
  }
  for (const [i, [x, z]] of [[-2.30,-.28],[1.96,-.70],[3.56,-.93],[-1.98,2.43],[2.10,2.62]].entries()) {
    const edge = fitSourced(THREE, models?.['flower-patch'], [.85, .36, .63], [0, .18, 0],
      [0, i * 1.02, 0]);
    if (edge) windPivot(edge, [x, 0, z], { amplitude: .022, speed: 1.05 + (i % 3) * .12, phase: i * 2.1 });
  }
  const cushion = (x, z) => sphere([.34, .080, .28], [x, .081, z], upholstery, architecture);
  cushion(0, .72);
  cushion(0, -1.27);
  for (const [index, [x, z]] of PARK_BENCH_LAYOUT.entries()) {
    const bench = fitSourced(THREE, models?.['park-bench'], [1.65, 1.0, .72], [x, .5, z]);
    if (bench) {
      architecture.add(bench);
      fitCollider('park-bench-' + index, bench);
      continue;
    }
    box([1.15,.075,.34], [x,.43,z], wood);
    box([1.15,.31,.057], [x,.66,z-.15], wood);
    for (const dx of [-.46,.46]) box([.072,.40,.25], [x+dx,.2,z], trunk);
  }
  const extras = [
    ['trash-bin', [1.55, .45, -4.35], [.48, .9, .48]],
    // Between the benches, clear of the lamp (-1.35) and bin (1.55) x ranges.
    ['bike-rack', [.30, .5, -4.85], [1.7, 1.0, .8]],
    ['park-sign', [-4.55, .8, -4.10], [.9, 1.55, .12]],
    ['tree-planter', [.2, .35, 3.75], [1.1, .7, 1.1]],
    ['hedge', [2.6, .5, 3.9], [2.2, 1.0, .65], true],
    ['bush', [-2.7, .58, 4.2], [1.5, 1.15, 1.25], true]
  ];
  for (const [index, [id, at, size, soft]] of extras.entries()) {
    const object = fitSourced(THREE, models?.[id], size, soft ? [0, at[1], 0] : at);
    if (!object) continue;
    if (soft) windPivot(object, [at[0], 0, at[2]], { amplitude: .016, speed: .68 + index * .05, phase: index * 1.9 });
    else {
      architecture.add(object);
      if (id === 'bike-rack' || id === 'trash-bin' || id === 'park-sign' || id === 'tree-planter')
        fitCollider(id, object);
    }
  }
  for (let i = 0; i < 7; i++)
    if (models?.['grass-clump']) {
      const tuft = fitSourced(THREE, models['grass-clump'], [.55, .28, .42],
        [0, .15, 0]);
      if (tuft) windPivot(tuft, [-4.2 + i * 1.35, 0, 4.3 + (i % 2) * .55],
        { amplitude: .028, speed: 1.25 + (i % 3) * .1, phase: i * 1.3 });
    }
  const lamp = fitSourced(THREE, models?.['street-lamp'], [.5, 2.9, .5], [-1.35, 1.45, -4.35]);
  if (lamp) architecture.add(lamp);
  else {
    cylinder([.075, 2.25, .075], [-1.35, 1.125, -4.35], trunk);
    sphere([.15, .18, .15], [-1.35, 2.4, -4.35], mat(0xffe3b4));
  }
  for (const [x, z, scale] of [[2.9, -2.15, 1.05], [-2.6, -2.12, .9], [6.32, -4.95, 1.1],
    [-4.6, -4.0, 1.0]]) {
    const flower = fitSourced(THREE, models?.['flower-patch'], [1.1 * scale, .62 * scale, 1.1 * scale],
      [0, .3 * scale, 0]);
    if (flower) windPivot(flower, [x, 0, z], { amplitude: .020, speed: .95 + scale * .18, phase: x + z });
    const mushroom = fitSourced(THREE, models?.['mushrooms'], [.5, .26, .5], [x + .75, .13, z + .55]);
    if (mushroom) architecture.add(mushroom);
  }
  const stand = fitSourced(THREE, models?.['market-stand'], [2.8, 2.2, 1.6], [4.75, 1.1, -6.55], [0, Math.PI, 0]);
  if (stand) {
    architecture.add(stand);
    box([2.35, .92, .42], [4.75, .46, -5.80], mat(0x337f72), architecture);
    box([2.45, .09, .5], [4.75, .96, -5.80], mat(0xe6c99b), architecture);
    // Fit the back board to the stand's far face instead of the old board that
    // sat 0.8 m in front of it, inside the stall.
    stand.updateWorldMatrix(true, true);
    const bounds = new THREE.Box3().setFromObject(stand);
    const back = colliders.findIndex(collider => collider.id === 'market-stand-back');
    if (back >= 0 && !bounds.isEmpty()) {
      const size = bounds.getSize(new THREE.Vector3());
      colliders[back] = { ...colliders[back], size: [size.x, size.y, .30],
        position: [bounds.min.x + size.x / 2, bounds.min.y + size.y / 2, bounds.min.z + .15] };
    }
  } else {
    box([1.45,1.35,.83], [4.75,.67,-6.55], mat(0xc48c61));
    box([1.56,.13,.9], [4.75,1.38,-6.54], mat(0xe0bb8a));
    for (let i = 0; i < 8; i++)
      box([.20,.065,.55], [4.06+i*.197,1.48,-6.22], mat(i % 2 ? 0xf4d7aa : 0xaf6e79));
  }

  const props = [];
  for (const def of PARK_PROP_TABLE) {
    const visual = fitSourced(THREE, models?.[def.model], def.size, [0, 0, 0]);
    if (visual) props.push({ ...def, mesh: visual });
  }

  const kioskFallback = () => {
    const group = new THREE.Group();
    box([1.55,1.9,1.15], [-5.30,.95,-6.13], mat(0x9ea58b), group);
    box([1.67,.12,1.27], [-5.30,1.96,-6.13], mat(0x63524a), group);
    architecture.add(group);
    // The fallback is smaller than the sourced kiosk; move its collider onto
    // the visible box so a failed asset load cannot leave an invisible wall.
    fitCollider('kiosk', group);
  };
  if (models?.kiosk) {
    const kiosk = fitSourced(THREE, models.kiosk, [2.2, 2.9, 1.8], [-5.55, 1.45, -6.55]);
    if (kiosk) { architecture.add(kiosk); fitCollider('kiosk', kiosk); }
    else kioskFallback();
  } else kioskFallback();

  for (const [index, [x, z]] of PARK_CURB_LAYOUT.entries()) {
    const curb = fitSourced(THREE, models?.curb, [3.5, .12, .16], [x, .06, z]);
    if (curb) architecture.add(curb);
  }

  const stringLights = fitSourced(THREE, models?.['string-lights'], [6.0, 2.5, .35], [0, 0, 0]);
  if (stringLights) windPivot(stringLights, [-.4, 3.10, -2.8], { amplitude: .006, speed: .55, phase: 1.2 });
  if (models?.['paper-lantern']) {
    for (const [index, x] of [-2.15, 1.35].entries()) {
      const lantern = fitSourced(THREE, models['paper-lantern'], [.26, .44, .26], [0, 0, 0]);
      if (!lantern) continue;
      const pivot = new THREE.Group();
      pivot.position.set(x, 3.10, -2.8);
      cylinder([.006, .34, .006], [0, -.17, 0], mat(0x4a4038), pivot);
      lantern.position.y = -.56;
      pivot.add(lantern);
      architecture.add(pivot);
      bakeParkWind(THREE, pivot, wind, { amplitude: .045, speed: .78, phase: index * 2.4 + .6 });
    }
  }
  return { colliders, props, wind };
}
