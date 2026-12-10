// The view through the bedroom window: the shared outdoor city (src/city/).
//
// The bedroom export still carries the old one-street neighbourhood (merged
// `street_*` meshes, two looping cars, traffic lights, house window panes,
// shopfront glass, lamp halos and a ring of horizon mountains). The city
// replaces all of it with Rua das Acácias and its blocks, built around the
// bedroom: the player's house wraps the room and its open window.
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { fetchCityAssets, loadCity } from './city/city.js';

// No sourced facades any more (kept for main.js' preload list).
export const STREET_MODELS = [];

let cityAssets = null;
/** Start downloading the city (idempotent). Called on import in the browser. */
export function preloadCity(loader) {
  if (!cityAssets) {
    loader ??= new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    cityAssets = fetchCityAssets(loader);
    cityAssets.catch(() => {});   // surfaced by dressBedroomStreet
  }
  return cityAssets;
}
if (typeof window !== 'undefined' && typeof fetch === 'function' && !new URLSearchParams(location.search).has('legacyStreet')) preloadCity();

/** Ids in scene.json whose objects belong to the old neighbourhood. */
export function legacyExteriorIds(data) {
  const specials = Object.entries(data.specials ?? {})
    .filter(([, effect]) => ['MountainHaze', 'ShopGlass', 'StreetLampHalo', 'StreetLightPool'].includes(effect))
    .map(([id]) => id);
  return new Set([
    ...specials,
    ...(data.cars ?? []).map(car => car.id),
    ...(data.signals ?? []).flat(),
    ...(data.window?.panes ?? []),
    ...(data.window?.mountains ?? []),
    data.window?.fixtures
  ].filter(Boolean));
}

/**
 * Hide the old street. Objects are detached rather than made invisible: the
 * scenery toggles some of them every time step, and the batching/LOD passes
 * must not spend time on them.
 */
export function hideLegacyStreet(root, data) {
  const ids = legacyExteriorIds(data);
  const doomed = [];
  root.traverse(object => {
    if (object.name.startsWith('street_') || ids.has(object.name) || object.name === 'Montanhas em uma malha') doomed.push(object);
  });
  for (const object of doomed) object.removeFromParent();
  return doomed.length;
}

/**
 * Replace the bedroom's exterior with the city. Returns the scenery's street
 * light hook: `(night, time) => void`.
 */
export async function dressBedroomStreet(THREE, root, _models, { loader, data } = {}) {
  // ?legacyStreet keeps the exported street (A/B perf comparisons, fallback).
  if (new URLSearchParams(globalThis.location?.search).has('legacyStreet')) return () => {};
  if (data) hideLegacyStreet(root, data);
  let city;
  try {
    city = await loadCity(THREE, { assets: await preloadCity(loader) });
  } catch (error) {
    console.error('[wde] city unavailable', error);
    return () => {};
  }
  // Under 'Exterior effects' the city follows the window-visibility culling
  // and stays out of the static batching and street decimation passes.
  const exterior = root.getObjectByName('Exterior effects') ?? root;
  // The city is already merged per 48 m chunk with its own materials: the
  // bedroom prop batcher and palette merge must leave it alone (batched
  // instances of the chunks were culled mid-flight and the source meshes moved
  // to the hidden layer, so whole blocks vanished).
  city.group.userData.noBatch = true;
  exterior.add(city.group);
  city.group.updateMatrixWorld(true);
  root.userData.city = city;
  // Seen only through the window: far blocks at reduced detail. The opening
  // flight switches to city.setDetail('full') and back.
  try {
    const lod = await city.setDetail('window');
    if (new URLSearchParams(globalThis.location?.search).has('perf')) console.info('[wde perf] city LOD', lod);
  } catch (error) {
    console.warn('[wde] city LOD unavailable', error);
  }
  return (night, time) => city.setTime(time ?? (night ? 2 : 0));
}
