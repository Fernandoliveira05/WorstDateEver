// Modular loader for the shared outdoor city (Rua das Acácias neighbourhood).
//
// The same city serves the bedroom window view, the opening cinematic and any
// later exterior scene (exploration, picnic): load it once, attach `group`
// wherever it belongs, call `tick(dt)` every frame and `setTime(0|1|2)` with
// the story time. City origin = bedroom origin (game metres, x east, y up, z
// toward the street in front of the bedroom window).
//
//   const city = await loadCity(THREE, { loader });        // GLTFLoader with MeshoptDecoder
//   scene.add(city.group);
//   city.anchors['opening.window_landing']                 // {position, normal, width, ...}
//
// Assets (public/assets/city/): city.glb (static, merged per 48 m chunk),
// city-vehicles.glb (instanced traffic models), city-roads.json (street graph),
// city-anchors.json (cinematic anchors), bedroom-window.json (window geometry).

import { buildLaneGraph } from './city-roads.mjs';
import { createCityMaterials } from './city-materials.js';
import { createCityTraffic } from './city-traffic.js';
import { TRAFFIC_DEFAULTS } from './city-traffic-core.mjs';
import { createCityLod } from './city-lod.js';
import { createCityHorizon } from './city-horizon.js';
import { createCitySky } from './city-sky.js';
import { createCityInstances } from './city-instances.js';
import { createCityImpostors } from './city-impostors.js';
import { impostorCorridors } from './city-impostors.mjs';

const DEFAULT_BASE = `${import.meta.env?.BASE_URL ?? '/'}assets/city/`;
const VERSION = '2';

const json = (url, signal) => fetch(url, { signal }).then(response => {
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response.json();
});

/** Start downloading every city file; resolves to the raw parsed assets. */
export function fetchCityAssets(loader, { base = DEFAULT_BASE, signal } = {}) {
  const optional = promise => promise.catch(error => { console.warn('[city]', error.message); return null; });
  return Promise.all([
    loader.loadAsync(`${base}city.glb?v=${VERSION}`),
    loader.loadAsync(`${base}city-vehicles.glb?v=${VERSION}`),
    optional(loader.loadAsync(`${base}city-instances.glb?v=${VERSION}`)),
    json(`${base}city-roads.json`, signal),
    optional(json(`${base}city-instances.json`, signal)),
    optional(json(`${base}city-anchors.json`, signal)),
    optional(json(`${base}bedroom-window.json`, signal))
  ]).then(([city, vehicles, instances, roads, instanceData, anchors, window]) =>
    ({ city, vehicles, instances, roads, instanceData, anchors, window }));
}

/** Index the anchors file by id: {id: {position, ...}} (route samples kept as arrays). */
export function indexAnchors(file) {
  const anchors = {};
  for (const anchor of file?.anchors ?? []) anchors[anchor.id] = anchor;
  return anchors;
}

/**
 * Build the city scene graph from fetched assets.
 * @param {typeof import('three')} THREE
 * @param {object} options
 * @param {object} [options.assets] result of fetchCityAssets (else fetched with options.loader)
 * @param {object} [options.loader] GLTFLoader (with MeshoptDecoder) used when assets are not given
 * @param {boolean|number} [options.traffic=true] false, or the number of vehicles
 * @param {number} [options.seed] traffic seed (deterministic, TRAFFIC_DEFAULTS)
 * @param {number} [options.warm] seconds of traffic simulated up front, so the street starts busy
 */
export async function loadCity(THREE, { assets, loader, base, signal, traffic = true, seed = TRAFFIC_DEFAULTS.seed, warm = TRAFFIC_DEFAULTS.warm } = {}) {
  const raw = assets ?? await fetchCityAssets(loader, { base, signal });
  const materials = createCityMaterials(THREE);
  const group = new THREE.Group();
  group.name = 'City';
  const statics = raw.city.scene;
  statics.name = 'City statics';
  let triangles = 0, meshes = 0;
  statics.traverse(object => {
    object.matrixAutoUpdate = false;
    object.updateMatrix();
    if (!object.isMesh) return;
    object.material = materials.adopt(object.material);
    object.castShadow = object.receiveShadow = false;
    meshes++;
    triangles += (object.geometry.index?.count ?? object.geometry.attributes.position.count) / 3;
  });
  group.add(statics);

  const roads = raw.roads;
  const graph = buildLaneGraph(roads);
  let cityTraffic = null;
  if (traffic) {
    cityTraffic = createCityTraffic(THREE, {
      graph, vehicles: raw.vehicles, materials, seed,
      count: typeof traffic === 'number' ? traffic : TRAFFIC_DEFAULTS.count, y: roads.levels?.road ?? -.27
    });
    if (warm) cityTraffic.warm(warm);
    group.add(cityTraffic.group);
  }
  // GPU-instanced small assets (trees, poles, lamps, bins, roof equipment,
  // parked cars) and the low-poly distant neighbourhood ring beyond the blocks.
  const instances = raw.instances && raw.instanceData
    ? createCityInstances(THREE, { prototypes: raw.instances, data: raw.instanceData, materials })
    : null;
  if (instances) group.add(instances.group);
  const impostors = createCityImpostors(THREE, {
    materials, bounds: roads.bounds,
    groundY: (roads.levels?.road ?? -.27) - .04,
    corridors: impostorCorridors(roads)
  });
  group.add(impostors.mesh);
  group.updateMatrixWorld(true);
  const lod = createCityLod(THREE, statics);
  // Outer ground + hills under the city fog: the map never ends in view.
  const horizon = createCityHorizon(THREE, statics, materials);
  group.add(horizon.mesh);
  const sky = createCitySky(THREE);
  group.add(sky.mesh);
  let legacySky = null;

  return {
    group, roads, graph, materials,
    statics,
    horizon,
    sky: sky.mesh,
    traffic: cityTraffic,
    anchorsFile: raw.anchors,
    anchors: indexAnchors(raw.anchors),
    /** Sidewalk pedestrian lines ([[x,y,z], ...]) for ambient walkers. */
    walks: (raw.anchors?.anchors ?? []).filter(anchor => anchor.kind === 'walk').map(anchor => anchor.points),
    window: raw.window,
    instances,
    impostors,
    stats: {
      meshes, triangles, horizonTriangles: horizon.triangles, skyTriangles: sky.triangles,
      impostorTriangles: impostors.triangles,
      instanceMeshes: instances?.stats.meshes ?? 0,
      instances: instances?.stats.instances ?? 0,
      instanceTriangles: instances?.stats.triangles ?? 0
    },
    tick(dt) { cityTraffic?.update(dt); },
    /**
     * 'window': far chunks simplified and distant small dressing pruned (the
     * bedroom view); 'full': every chunk at full detail (the opening flight,
     * exterior scenes). Default 'full'.
     */
    async setDetail(mode) {
      const stats = await lod.set(mode);
      instances?.setWindow(mode === 'window');
      if (stats && instances) {
        stats.instances = {
          full: instances.stats.instances, window: instances.stats.windowInstances,
          trianglesFull: instances.stats.triangles, trianglesWindow: instances.stats.windowTriangles
        };
      }
      return stats;
    },
    get detail() { return lod.mode; },
    setTime(time) { materials.setTime(time); },
    /** Remember the bedroom's own sky box so the opening globe can hide it. */
    attachLegacySky(object) {
      legacySky = object;
      if (sky.mesh.visible) object.visible = false;
    },
    /** Show the park-style opening sky globe instead of the day/night sky box. */
    setParkSky(on) {
      sky.mesh.visible = Boolean(on);
      if (legacySky) legacySky.visible = !on;
      materials.setParkSky?.(on);
    },
    dispose() {
      cityTraffic?.dispose();
      instances?.dispose();
      impostors.dispose();
      horizon.dispose();
      sky.dispose();
      statics.traverse(object => object.geometry?.dispose());
      materials.dispose();
      group.removeFromParent();
    }
  };
}
