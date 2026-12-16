// Standalone city preview (city-preview.html): the bedroom export with its old
// street removed, the modular city with live traffic, and the opening anchors.
//   ?cam=<anchor id | preset | x,y,z:tx,ty,tz>   presets: aerial, window-out, avenue, street, house
//   ?follow=<s>     chase camera on the flight route at arc length s (metres)
//   ?time=0|1|2     golden afternoon / day / night
//   ?route=0        hide the route and anchor markers
//   ?traffic=<n>    vehicle count (0 = none)
//   ?pause=1        freeze traffic (stable screenshots)
//   ?detail=window  the bedroom's reduced far detail (default full)
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { hideLegacyStreet, preloadCity } from '../bedroom-street.js';
import { loadCity } from './city.js';

const params = new URLSearchParams(location.search);
const hud = document.getElementById('hud');
const time = Number(params.get('time') ?? 0);
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const skyColors = ['#e9c9ab', '#bcd6e6', '#1d2444'];
scene.background = new THREE.Color(skyColors[time] ?? skyColors[0]);
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, .05, 600);
camera.position.set(30, 40, 70);
const controls = new OrbitControls(camera, renderer.domElement);
const hemi = new THREE.HemisphereLight('#fff3df', '#6d6a5c', time === 2 ? .35 : 1.6);
scene.add(hemi);
const sun = new THREE.DirectionalLight(time === 2 ? '#8ea2d6' : '#ffe7c4', time === 2 ? .4 : 2.4);
sun.position.set(-20, 30, 25);
scene.add(sun);
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
async function loadBedroom() {
  const response = await fetch('/assets/bedroom/scene.glb.gz');
  let bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  }
  return loader.parseAsync(bytes.buffer, new URL('/assets/bedroom/', location.href).href);
}

const [gltf, data] = await Promise.all([loadBedroom(), fetch('/assets/bedroom/scene.json').then(r => r.json())]);
const removed = hideLegacyStreet(gltf.scene, data);
gltf.scene.getObjectByName(data.window.sky)?.removeFromParent();
scene.add(gltf.scene);
const trafficCount = params.has('traffic') ? Number(params.get('traffic')) : true;
const city = await loadCity(THREE, { assets: await preloadCity(loader), traffic: trafficCount || false });
city.setTime(time);
const lodStats = params.get('detail') === 'window' ? await city.setDetail('window') : null;
if (lodStats) console.log('city LOD', JSON.stringify(lodStats));
scene.add(city.group);

// ---------------------------------------------------------------- debug overlay
const debug = new THREE.Group();
debug.name = 'debug';
scene.add(debug);
const route = city.anchors['opening.flight_route'];
if (route) {
  const points = route.samples.map(p => new THREE.Vector3(...p));
  debug.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color: 0xff2d8a, depthTest: false })));
  const colors = { rooftops: 0xffd166, 'avenue-descent': 0xef8354, turn: 0x06d6a0, 'street-low': 0x118ab2, 'house-approach': 0x9b5de5, landing: 0xff006e };
  for (const segment of route.segments) {
    const i = route.samples.findIndex((_, k) => k * route.length / (route.samples.length - 1) >= segment.from);
    const dot = new THREE.Mesh(new THREE.SphereGeometry(.35, 12, 8), new THREE.MeshBasicMaterial({ color: colors[segment.name] ?? 0xffffff, depthTest: false }));
    dot.position.fromArray(route.samples[Math.max(0, i)]);
    dot.renderOrder = 10;
    debug.add(dot);
  }
  // Drop lines every 6 m to read the height above the street.
  const drops = [];
  for (let i = 0; i < route.samples.length; i += 12) {
    const [x, y, z] = route.samples[i];
    drops.push(new THREE.Vector3(x, y, z), new THREE.Vector3(x, -.2, z));
  }
  debug.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(drops), new THREE.LineBasicMaterial({ color: 0xff2d8a, transparent: true, opacity: .35 })));
}
for (const anchor of Object.values(city.anchors)) {
  if (!anchor.position) continue;
  const marker = new THREE.AxesHelper(anchor.kind === 'surface' ? .25 : 1.2);
  marker.position.fromArray(anchor.position);
  const forward = anchor.forward ?? anchor.facing ?? (anchor.target && new THREE.Vector3(...anchor.target).sub(marker.position).normalize().toArray());
  if (forward) marker.lookAt(marker.position.clone().add(new THREE.Vector3(...forward)));
  debug.add(marker);
}
const landing = city.anchors['opening.window_landing'];
if (landing) {
  const pad = new THREE.Mesh(new THREE.PlaneGeometry(landing.width, .12).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x00e5ff, transparent: true, opacity: .55, depthTest: false }));
  pad.position.fromArray(landing.position).add(new THREE.Vector3(0, .004, 0));
  debug.add(pad);
}
debug.visible = params.get('route') !== '0';

// ---------------------------------------------------------------- cameras
const presets = {
  aerial: '20,70,95:6,0,10',
  'window-out': '1.2,1.6,2.2:1.2,1.3,14',
  avenue: '36,3,40:40,4,10',
  street: '30,1.7,10.4:0,2,10',
  house: '6,2.2,13:1.2,1.6,3.5'
};
function setCam(spec) {
  const anchor = city.anchors[spec];
  if (anchor?.position) {
    camera.position.fromArray(anchor.position);
    const target = anchor.target ?? anchor.position.map((v, k) => v + (anchor.forward ?? anchor.facing ?? [0, 0, -1])[k] * 6);
    controls.target.fromArray(target);
    if (anchor.kind === 'surface') camera.position.add(new THREE.Vector3(1.2, .8, 2.2));
    if (anchor.fov) { camera.fov = anchor.fov; camera.updateProjectionMatrix(); }
  } else {
    const [a, b] = (presets[spec] ?? spec).split(':');
    camera.position.fromArray(a.split(',').map(Number));
    controls.target.fromArray((b ?? '0,0,0').split(',').map(Number));
  }
  controls.update();
}
function follow(s) {
  const step = route.length / (route.samples.length - 1);
  const i = Math.min(route.samples.length - 1, Math.max(0, Math.round(s / step)));
  const p = new THREE.Vector3(...route.samples[i]), f = new THREE.Vector3(...route.tangents[i]);
  camera.position.copy(p).addScaledVector(f, -4.5).add(new THREE.Vector3(0, 1.2, 0));
  controls.target.copy(p).addScaledVector(f, 6);
  controls.update();
}
if (params.get('cam')) setCam(params.get('cam'));
else if (params.has('follow')) follow(Number(params.get('follow')));
else setCam('aerial');

window.preview = { THREE, scene, camera, renderer, controls, root: gltf.scene, city, setCam, follow, ready: false };
const clock = new THREE.Clock();
const paused = params.get('pause') === '1';
renderer.setAnimationLoop(() => {
  const dt = clock.getDelta();
  if (!paused) city.tick(dt);
  controls.update();
  renderer.render(scene, camera);
  hud.textContent = `draw ${renderer.info.render.calls} · tri ${renderer.info.render.triangles} · city ${city.stats.meshes} meshes / ${city.stats.triangles} tri + ${city.stats.instanceMeshes} instanced (${city.stats.instanceTriangles} tri) + ${city.stats.impostorTriangles} impostor tri · old street objects removed ${removed}`;
});
window.preview.ready = true;
