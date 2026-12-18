import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import sushiLayout from '../../content/shared/sushi-layout.json' with { type: 'json' };
import botecoLayout from '../../content/shared/boteco-layout.json' with { type: 'json' };

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const base = `${import.meta.env?.BASE_URL ?? '/'}assets/`;
const cache = new Map();

// The boteco room ships as one merged mesh and its restroom opening contains
// a closed double glass door baked into the shell. Drop only the triangles
// wholly inside the authored clearance box so the gameplay leaf can sit in the
// real wall recess without overlapping or z-fighting the static panel.
function clearRoomRegion(THREE, room, { min, max }) {
  const inside = (x, y, z) => x >= min[0] && x <= max[0] && y >= min[1] && y <= max[1]
    && z >= min[2] && z <= max[2];
  room.traverse(node => {
    if (!node.isMesh || node.material?.name !== 'Boteco_Flat') return;
    const geometry = node.geometry;
    const position = geometry.getAttribute('position');
    if (!position) return;
    const index = geometry.getIndex();
    const triangleCount = (index ? index.count : position.count) / 3;
    const kept = [];
    let removed = 0;
    for (let triangle = 0; triangle < triangleCount; triangle++) {
      const a = index ? index.getX(triangle * 3) : triangle * 3;
      const b = index ? index.getX(triangle * 3 + 1) : triangle * 3 + 1;
      const c = index ? index.getX(triangle * 3 + 2) : triangle * 3 + 2;
      const drop = [a, b, c].every(vertex => inside(
        position.getX(vertex), position.getY(vertex), position.getZ(vertex)));
      if (drop) { removed++; continue; }
      kept.push(a, b, c);
    }
    if (!removed) return;
    const filtered = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(geometry.attributes))
      filtered.setAttribute(name, attribute);
    filtered.setIndex(kept);
    filtered.computeBoundingBox();
    filtered.computeBoundingSphere();
    node.geometry = filtered;
  });
}

export async function loadAuthoredVenue(THREE, id) {
  const layout = id === 'sushi' ? sushiLayout : botecoLayout;
  const dir = id === 'sushi' ? 'sushi' : 'boteco';
  if (!cache.has(id)) cache.set(id, Promise.all(['room', 'props'].map(name =>
    // ?v busts the headset cache after the lossless rebuild.
    loader.loadAsync(base + dir + '/' + name + '.glb?v=2').then(gltf => gltf.scene)
  )).catch(error => { cache.delete(id); throw error; }));
  const [roomSource, propSource] = await cache.get(id);
  const room = roomSource.clone(true);
  room.name = id === 'sushi' ? 'Japanese restaurant' : 'Boteco da Esquina';
  if (layout.doors?.restroom?.clearModelGeometry)
    clearRoomRegion(THREE, room, layout.doors.restroom.clearModelGeometry);
  const materials = new Map();
  room.traverse(node => {
    if (!node.isMesh) return;
    const baked = original => {
      if (!materials.has(original)) materials.set(original, new THREE.MeshBasicMaterial({
        name: original.name, map: original.map, vertexColors: original.vertexColors,
        transparent: original.transparent, opacity: original.opacity, depthWrite: !original.transparent,
        side: original.side, toneMapped: false
      }));
      return materials.get(original);
    };
    node.material = Array.isArray(node.material) ? node.material.map(baked) : baked(node.material);
  });
  const prepare = node => {
    if (!node.isMesh) return;
    node.receiveShadow = true;
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
      if (material.transparent) material.depthWrite = false;
    }
  };
  for (const [name, position] of Object.entries(layout.anchors)) {
    const anchor = new THREE.Object3D();
    anchor.name = name;
    anchor.position.fromArray(position);
    room.add(anchor);
  }
  const nodes = new Map();
  for (const { node } of [...layout.props, ...layout.seats]) {
    // Preserve the meshopt quantization transform on the visual child.
    const source = propSource.getObjectByName(node);
    if (!source) throw new Error('Modelo ausente no restaurante japonês: ' + node);
    const visual = source.clone(true);
    visual.traverse(prepare);
    nodes.set(node, visual);
  }
  return { room, layout, nodes };
}

export function sushiRoutes(layout, seats) {
  const point = (x, z) => [x, 0, z];
  const serviceHome = point(3.63, -6.6);
  // Stand beside the west edge of the player's table, next to the player's
  // place setting: body clear of the tabletop edge, serving arm reaches in.
  const serviceEnd = point(-.75, -.075);
  const [hingeX, , wallZ] = layout.entrance;
  const entry = [point(hingeX + .47, wallZ + .34), point(hingeX + .47, 1.40), point(1.15, .80)];
  return {
    serviceHome, serviceEnd, service: [serviceHome, point(1.22, -6.6), point(-.9, -2.2),
      point(-.85, -.8), serviceEnd],
    arrival: [...entry, point(1.07, -1.12), seats.date_seat.position],
    guest: [...entry, point(1.35, -2.85), seats.entry_guest.position],
    visitor: [...entry, point(1.05, -.95)],
    restroom: [seats.restroom_guest.position, point(-4.53, -6.65),
      point(-4.61, -7.52), point(-5.55, -7.52)]
  };
}

export function botecoRoutes(layout, seats) {
  const point = (x, z) => [x, 0, z];
  const [entryX, , entryZ] = layout.entrance;
  const entry = [point(entryX, entryZ), point(-1.20, .38)];
  const serviceHome = point(-2.2, -7.7);
  // Stop adjacent to the east edge near the player's place setting (front of
  // the table, clear of the player chair), within arm reach of the drop point.
  // Stand beside the east edge of the table, clear of the tabletop footprint;
  // the serving arm reaches in to the player's front-right setting.
  const serviceEnd = point(.545, .02);
  return {
    serviceHome, serviceEnd, service: [serviceHome, point(-1.28, -7.15), point(-1.2, -1.2),
      point(.62, -1.2), point(.62, .02), serviceEnd],
    arrival: [...entry, point(-.89, -1.02), seats.date_seat.position],
    guest: [...entry, point(1.03, -2.83), seats.entry_guest.position],
    visitor: [...entry, point(-.88, -.94)],
    restroom: [seats.restroom_guest.position, point(-1.27, -3.73), point(-2.69, -4.55)]
  };
}

export function botecoSky(THREE) {
  const sky = new THREE.Mesh(new THREE.SphereGeometry(146, 24, 12), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      horizon: { value: new THREE.Color(0xd59664) },
      twilight: { value: new THREE.Color(0x966c85) },
      zenith: { value: new THREE.Color(0x3a3a64) }
    },
    vertexShader: `
      varying vec3 point;
      void main() {
        point = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 horizon, twilight, zenith;
      varying vec3 point;
      void main() {
        float y = normalize(point).y;
        vec3 color = mix(horizon, twilight, smoothstep(-0.03, 0.18, y));
        color = mix(color, zenith, smoothstep(0.08, 0.49, y));
        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
      }
    `
  }));
  sky.name = 'Boteco dusk sky';
  sky.renderOrder = -10;
  return sky;
}
