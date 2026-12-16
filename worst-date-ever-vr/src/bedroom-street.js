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
import { CITY_PLACEMENT, cityAnchorToBedroom, cityWalkToBedroom, cityWindowToBedroom } from './city/bedroom-window.mjs';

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
 * The house shell's window reveal (from the bedroom wall's outer face out to
 * the facade frame) is built from two boxes per side, the facade wall and the
 * wooden frame, whose faces coincide on the opening planes and flicker. Line
 * the jambs and the head 2 mm inside the opening with the frame's wood, the
 * same colour the frame shows there, so only the lining is ever drawn.
 */
const REVEAL_LINING_INSET = .002;
const REVEAL_LINING_THICKNESS = .003;
const REVEAL_FRAME_PROUD = .03;   // the shell frame stands 3 cm proud of the facade
export function lineWindowReveal(THREE, parent, window) {
  const op = window?.opening, wall = window?.wall, sill = window?.sill;
  if (!op || !wall || !Number.isFinite(sill?.facade)) return null;
  const zInner = wall.outer + Math.sign(wall.normal?.[2] || -1) * .001;
  const zOuter = sill.facade + Math.sign(wall.normal?.[2] || -1) * REVEAL_FRAME_PROUD;
  const z0 = Math.min(zInner, zOuter), z1 = Math.max(zInner, zOuter);
  const depth = z1 - z0, midZ = (z0 + z1) / 2;
  const material = new THREE.MeshStandardMaterial({ name: 'Janela_Revestimento', color: 0x6b5440, roughness: .8 });
  const group = new THREE.Group();
  group.name = 'Janela_Revestimento';
  const t = REVEAL_LINING_THICKNESS, i = REVEAL_LINING_INSET;
  const height = op.yMax - op.yMin;
  const add = (size, x, y) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], depth), material);
    mesh.position.set(x, y, midZ);
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  add([t, height], op.xMin + i - t / 2, op.yMin + height / 2);
  add([t, height], op.xMax - i + t / 2, op.yMin + height / 2);
  add([op.xMax - op.xMin - 2 * i, t], (op.xMin + op.xMax) / 2, op.yMax - i + t / 2);
  parent.updateWorldMatrix(true, false);
  group.applyMatrix4(new THREE.Matrix4().copy(parent.matrixWorld).invert());
  parent.add(group);
  return group;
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

// The city house shell was authored around the old room footprint. After the
// new bedroom swap its west facade sits at x = -2.225, 2.5 cm inside the new
// interior face (x = -2.25), painting a dark plane over Parede_Oeste. Clip only
// city fragments inside the bedroom volume while the camera is itself in the
// room: the facade stays intact for the opening flight and for the view out
// of the window.
const ROOM_CLIP_MIN = Object.freeze([-2.26, -0.06, -2.52]);
const ROOM_CLIP_MAX = Object.freeze([2.26, 2.82, 2.52]);
const GLSL_ROOM_MIN = ROOM_CLIP_MIN.map(value => value.toFixed(2)).join(', ');
const GLSL_ROOM_MAX = ROOM_CLIP_MAX.map(value => value.toFixed(2)).join(', ');
// The house shell's window reveals (sill, head and jambs) run on through the
// bedroom's own north wall slab (z -2.50 .. -2.62) on the very same planes and
// flicker against it from both sides of the window. Inside the slab the
// bedroom wall is always the surface to show, so city fragments there are
// clipped whatever the camera position; the shell's outer 14 cm (to the
// facade at z -2.76) stays.
const WINDOW_WALL_CLIP_Z = -2.625;

function clipCityInsideRoom(city) {
  if (!city?.group) return 0;
  const materials = new Set();
  city.group.traverse(object => {
    if (!object.isMesh) return;
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      if (material && typeof material.onBeforeCompile === 'function') materials.add(material);
    }
  });
  let wrapped = 0;
  for (const material of materials) {
    if (material.userData.wdeRoomClip) continue;
    const previous = material.onBeforeCompile;
    const previousKey = material.customProgramCacheKey;
    material.onBeforeCompile = shader => {
      previous(shader);
      // Only wrap shaders built on the standard vertex/fragment chunks (the sky
      // globe is a raw ShaderMaterial with its own vertex shader).
      if (!shader.vertexShader.includes('#include <common>') ||
          !shader.vertexShader.includes('#include <project_vertex>') ||
          !shader.fragmentShader.includes('#include <common>') ||
          !shader.fragmentShader.includes('void main() {')) return;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          varying vec3 vWdeCityWorld;`)
        .replace('#include <project_vertex>', `#include <project_vertex>
          vec4 wdeCityWorld = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            wdeCityWorld = instanceMatrix * wdeCityWorld;
          #endif
          vWdeCityWorld = (modelMatrix * wdeCityWorld).xyz;`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec3 vWdeCityWorld;`)
        .replace('void main() {', `void main() {
          if (all(greaterThan(vWdeCityWorld, vec3(${GLSL_ROOM_MIN.split(', ').slice(0, 2).join(', ')}, ${WINDOW_WALL_CLIP_Z.toFixed(3)}))) &&
              all(lessThan(vWdeCityWorld, vec3(${GLSL_ROOM_MAX}))) &&
              (vWdeCityWorld.z < ${ROOM_CLIP_MIN[2].toFixed(3)} ||
               (cameraPosition.x > ${ROOM_CLIP_MIN[0]} && cameraPosition.x < ${ROOM_CLIP_MAX[0]} &&
                cameraPosition.y > ${ROOM_CLIP_MIN[1]} && cameraPosition.y < ${ROOM_CLIP_MAX[1]} &&
                cameraPosition.z > ${ROOM_CLIP_MIN[2]} && cameraPosition.z < ${ROOM_CLIP_MAX[2]}))) discard;`);
    };
    material.customProgramCacheKey = () =>
      (previousKey ? previousKey.call(material) : '') + ':roomclip';
    material.userData.wdeRoomClip = true;
    material.needsUpdate = true;
    wrapped++;
  }
  return wrapped;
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
  // The city was authored around the old south-facing window. Rotate it 180°
  // about Y and shift it so the same street is seen through the new north
  // window (Janela_Vidro at (-1, 1.6, -2.55)).
  city.group.rotation.y = CITY_PLACEMENT.rotationY;
  city.group.position.set(CITY_PLACEMENT.x, CITY_PLACEMENT.y, CITY_PLACEMENT.z);
  exterior.add(city.group);
  city.group.updateMatrixWorld(true);
  clipCityInsideRoom(city);
  // The generated anchors, walk lines and window box live in the city's
  // authored legacy frame; expose them in the bedroom/world frame so the
  // opening shots, interior cull, walkers and clearance guard all agree.
  const placement = { x: city.group.position.x, y: city.group.position.y, z: city.group.position.z };
  for (const [id, anchor] of Object.entries(city.anchors ?? {})) city.anchors[id] = cityAnchorToBedroom(anchor, placement);
  city.walks = (city.walks ?? []).map(points => cityWalkToBedroom(points, placement));
  city.window = cityWindowToBedroom(city.window, placement);
  lineWindowReveal(THREE, exterior, city.window);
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
