import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import layout from '../../content/shared/cantina-layout.json' with { type: 'json' };

/**
 * Isa's authored Cantina da Nonna.
 *
 * The Blender build tool already merged the static room down to a handful of
 * vertex-coloured materials and split out the cloth/curtain/fan pieces.  This
 * module only loads the two GLBs, swaps the one shared wind clock, and hands
 * back the layout metadata used by the venue.
 */

const base = `${import.meta.env?.BASE_URL ?? '/'}assets/cantina/`;
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
let roomPromise;
let propPromise;

function load(file) {
  // ?v busts the headset cache after the lossless rebuild.
  return loader.loadAsync(base + file + '.glb?v=2').then(gltf => gltf.scene);
}

export function cantinaLayout() {
  return layout;
}

export function loadCantinaRoom() {
  roomPromise ??= load('cantina-room');
  return roomPromise;
}

export function loadCantinaProps() {
  propPromise ??= load('cantina-props');
  return propPromise;
}

const WIND_VERTEX = `#include <begin_vertex>
  float cantinaWave = sin(uWindTime * swaySpeed + swayPhase);
  float cantinaCross = cos(uWindTime * swaySpeed * 0.71 + swayPhase + 0.8);
  transformed.x += cantinaWave * swayWeight;
  transformed.z += cantinaCross * swayWeight * 0.45;
`;

function patchSway(material, uniform) {
  if (!material || material.userData.cantinaSway) return material;
  material.userData.cantinaSway = true;
  material.onBeforeCompile = shader => {
    shader.uniforms.uWindTime = uniform;
    shader.vertexShader = `uniform float uWindTime;
      attribute float swayWeight;
      attribute float swayPhase;
      attribute float swaySpeed;
    ` + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', WIND_VERTEX);
  };
  material.customProgramCacheKey = () => 'cantina-sway-v1';
  material.needsUpdate = true;
  return material;
}

function swayAttributes(THREE, mesh, kind, amplitude) {
  const geometry = mesh.geometry;
  if (!geometry || !geometry.attributes.position || geometry.userData.cantinaSway) return;
  mesh.updateWorldMatrix(true, true);
  const position = geometry.attributes.position;
  const count = position.count;
  const weights = new Float32Array(count);
  const phases = new Float32Array(count);
  const speeds = new Float32Array(count);
  const point = new THREE.Vector3();
  const top = kind === 'curtain' ? 2.78 : .767;
  const span = kind === 'curtain' ? .80 : .42;
  for (let i = 0; i < count; i++) {
    point.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
    const below = THREE.MathUtils.clamp((top - point.y) / span, 0, 1);
    weights[i] = below * below * amplitude;
    phases[i] = point.x * (kind === 'curtain' ? 1.2 : 2.6) +
      point.z * (kind === 'curtain' ? .8 : 1.7) + .35;
    speeds[i] = kind === 'curtain' ? .42 + (point.x + point.z) * .015 : .30;
  }
  geometry.setAttribute('swayWeight', new THREE.BufferAttribute(weights, 1));
  geometry.setAttribute('swayPhase', new THREE.BufferAttribute(phases, 1));
  geometry.setAttribute('swaySpeed', new THREE.BufferAttribute(speeds, 1));
  geometry.userData.cantinaSway = true;
}

export function prepareCantinaRoom(THREE, source) {
  const uniform = { value: 0 };
  const fans = [];
  const room = source.clone(true);
  room.name = 'Cantina room';
  room.position.set(0, 0, layout.transform.z);
  room.updateMatrixWorld(true);

  room.traverse(node => {
    if (!node.isMesh) return;
    node.castShadow = false;
    node.receiveShadow = true;
    let material = Array.isArray(node.material) ? node.material[0] : node.material;
    if (!material) return;
    if (node.name === 'CantinaTablecloths' || node.name === 'CantinaCurtains') {
      // Each venue load gets its own wind clock; clone the shared GLB material
      // so a restart cannot leave the cloth patched to the previous uniform.
      material = material.clone();
      node.material = material;
    }
    if (/glass/i.test(material.name) && material.transparent) {
      material.depthWrite = false;
      material.side = THREE.DoubleSide;
    }
    if (/glow/i.test(material.name)) {
      material.emissiveIntensity = 2.4;
      material.toneMapped = false;
    }
    if (node.name === 'CantinaTablecloths') {
      swayAttributes(THREE, node, 'cloth', .012);
      patchSway(material, uniform);
    } else if (node.name === 'CantinaCurtains') {
      swayAttributes(THREE, node, 'curtain', .022);
      patchSway(material, uniform);
    }
  });

  // Fans rotate as objects; keep them out of the frozen room hierarchy.  The
  // authored node names stay stable for the spatial audio emitter table.
  const fanGroup = new THREE.Group();
  fanGroup.name = 'Cantina ceiling fans';
  for (const [index, name] of ['Ventilador_1_Pas', 'Ventilador_2_Pas'].entries()) {
    const fan = room.getObjectByName('CantinaFan_' + (index + 1));
    if (!fan) continue;
    const pivot = new THREE.Group();
    pivot.name = name;
    const hub = fan.userData.rotationHub;
    if (hub) room.localToWorld(pivot.position.fromArray(hub));
    else new THREE.Box3().setFromObject(fan, true).getCenter(pivot.position);
    fanGroup.add(pivot);
    pivot.attach(fan);
    fans.push(pivot);
  }
  // Stable, invisible anchors for the room's diegetic emitters.  The audio
  // system can look these up by name and read their world transform.
  const anchors = [
    ['Caixa_Registradora', 4.25, 1.07, -6.62],
    ['Bar_Balcao_e_Adega', 2.65, 1.1, -6.95],
    ['Passa_Pratos', -1.6, 1.45, -7.9],
    ['Porta_Vaivem_Cozinha', -3.8, 1.2, -7.75],
    ['Cozinha_Sala', -2.5, 1.4, -9.4],
    ['Janela_Oeste_2', -5.0, 1.7, -2.02],
    ['Rua_e_Calcada', -8, 1.0, 0],
    // On the clock face (CantinaRoom_Tex_Relogio_Mostrador, z 6.22), in front of
    // the wall (z 6.28-6.48). It was at z 6.94: the tick came from outside.
    ['Relogio_Parede', 0, 2.55, 6.18],
    ['Radio_Cantina', .8, 1.45, -6.6]
  ];
  for (const [name, x, y, z] of anchors) {
    const anchor = new THREE.Object3D();
    anchor.name = name;
    anchor.position.set(x, y, z - layout.transform.z);
    room.add(anchor);
  }
  return {
    room,
    fans: fanGroup,
    uniform,
    update(time) {
      uniform.value = time;
      for (const fan of fans) {
        // One lazy revolution every ~5 s, the speed of the authored action.
        fan.rotation.y = time * 1.25 + (fan.name.endsWith('2') ? Math.PI : 0);
      }
    }
  };
}

/**
 * Put a live prop's geometry around its own bounding-box centre.
 *
 * The Cantina GLB keeps each prop's origin at its base, but the venue places
 * the group, the physics body and the liquid profiles around the prop centre.
 * Re-centring the visual makes the base rest on the support instead of
 * floating half a prop above it, and lines the drink up with the glass it is
 * poured into.  Exported so the geometry contract is unit-tested.
 */
export function centrePropNode(THREE, node) {
  node.position.set(0, 0, 0);
  node.quaternion.identity();
  node.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(node, true);
  if (bounds.isEmpty()) return node;
  const centre = bounds.getCenter(new THREE.Vector3());
  node.position.sub(centre);
  node.updateMatrixWorld(true);
  return node;
}

function prepareProps(THREE, source) {
  const root = source.clone(true);
  const nodes = new Map();
  const groups = new THREE.Group();
  groups.name = 'Cantina live prop models';
  for (const def of layout.props) {
    const node = root.getObjectByName(def.node);
    if (!node) {
      console.warn('Cantina prop missing from GLB: ' + def.node);
      continue;
    }
    node.removeFromParent();
    centrePropNode(THREE, node);
    nodes.set(def.id, node);
    groups.add(node);
  }
  return { root: groups, nodes };
}

export async function loadCantina(THREE) {
  const [roomSource, propSource] = await Promise.all([loadCantinaRoom(), loadCantinaProps()]);
  return {
    layout,
    ...prepareCantinaRoom(THREE, roomSource),
    ...prepareProps(THREE, propSource)
  };
}
