import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const base = `${import.meta.env?.BASE_URL ?? '/'}assets/sourced/`;
const loader = new GLTFLoader();
const cache = new Map();

// ?v busts the Quest cache after `npm run assets:optimize:sourced`.
export function sourcedUrl(id) { return base + id + '.glb?v=4'; }

export function loadSourced(id) {
  if (!cache.has(id)) {
    cache.set(id, loader.loadAsync(sourcedUrl(id)).then(gltf => {
      gltf.scene.name = id;
      return gltf.scene;
    }).catch(error => {
      cache.delete(id);
      throw error;
    }));
  }
  return cache.get(id);
}

export async function loadSourcedSet(ids) {
  const entries = await Promise.all(ids.map(async id => [id, await loadSourced(id).catch(error => {
    console.warn('Sourced model failed: ' + id, error);
    return null;
  })]));
  return Object.fromEntries(entries.filter(([, model]) => model));
}

/** Clone and fit a sourced GLB inside a metre-sized box, centred at position. */
export function fitSourced(THREE, source, size, position, rotation = [0, 0, 0]) {
  if (!source) return null;
  const fitted = new THREE.Group();
  fitted.name = source.name;
  fitted.userData.sourcedModel = source.name;
  const visual = source.clone(true);
  visual.rotation.set(...rotation);
  fitted.add(visual);
  fitted.updateMatrixWorld(true);
  const first = new THREE.Box3().setFromObject(visual, true);
  if (first.isEmpty()) return null;
  const extent = first.getSize(new THREE.Vector3());
  visual.position.sub(first.getCenter(new THREE.Vector3()));
  fitted.scale.set(...size.map((value, axis) => value / Math.max(.0001, extent.getComponent(axis))));
  fitted.position.fromArray(position);
  fitted.traverse(object => {
    if (!object.isMesh) return;
    object.castShadow = true;
    object.receiveShadow = true;
  });
  return fitted;
}

export const VENUE_MODELS = {
  table: { sushi: 'dining-table', bistro: 'bistro-table', bar: 'round-table', cafe: 'round-table' },
  chair: { sushi: 'dining-chair', bistro: 'upholstered-chair', bar: 'bar-stool', cafe: 'upholstered-chair' },
  food: {
    sushi: ['sushi-platter', 'sake-flask', 'shoyu-dish'],
    bistro: ['cake-slice', 'coffee-cup'],
    bar: ['beer-mug', 'petiscos-bowl', 'hot-sauce'],
    cafe: ['cake-slice', 'coffee-cup']
  }
};

export const PARK_MODELS = ['green-canopy-tree', 'pink-flowering-tree', 'park-bench', 'market-stand',
  'street-lamp', 'flower-patch', 'mushrooms', 'trash-bin', 'bike-rack', 'park-sign',
  'tree-planter', 'hedge', 'bush', 'grass-clump', 'wood-panel-door', 'bar-bottle', 'picnic-produce',
  'kiosk', 'curb', 'string-lights', 'paper-lantern'];
