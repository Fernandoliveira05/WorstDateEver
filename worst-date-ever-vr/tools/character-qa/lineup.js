// Headless character QA renders (driven by tools/character-qa/render.mjs).
//   ?mode=lineup&fit=bbox|native&names=A,B      front orthographic lineup
//   ?mode=walk&fit=...&names=A,B&frames=6        side view of the Walk cycle,
//     one row per character, one column per phase, feet on a marked floor
// The placement mirrors the venue: shareSkeletons + mergeCharacterSkins, and
// either the old bounding-box fit to 1.68 m or the GLB's native scale.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { shareSkeletons } from '/src/date/skeleton-share.mjs';
import { mergeCharacterSkins } from '/src/date/character-merge.mjs';
import { createNpcAnimation } from '/src/date/npc-animation.js';

const query = new URLSearchParams(location.search);
const mode = query.get('mode') ?? 'lineup';
const fit = query.get('fit') ?? 'bbox';
const names = (query.get('names') ?? 'Topete,Bia,Cowgirl,Roxo,Tiago,BiaWaitress,Kenji,Yuki,BarGuest,BarBlond,ParkRedhead,ParkCap').split(',');
const frames = +(query.get('frames') ?? 6);
const clipName = query.get('clip') ?? 'Walk';
const width = innerWidth, height = innerHeight;

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(width, height);
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xe9e6df);
scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8170, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(2, 4, 5);
scene.add(sun);

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
// ?dir= renders another copy of the GLBs (e.g. a git checkout of the old ones).
const directory = query.get('dir') ?? '/public/assets/bedroom/Characters';
const load = name => loader.loadAsync(`${directory}/${name}.glb?${Date.now()}`);

function place(model) {
  model.updateWorldMatrix(true, true);
  if (fit === 'bbox') {
    // Pre-fix venue placement: bedroom-scenery.js fitCharacter(…, 1.68).
    let bounds = new THREE.Box3().setFromObject(model, true);
    model.scale.multiplyScalar(1.68 / Math.max(bounds.max.y - bounds.min.y, .1));
    model.updateWorldMatrix(true, true);
    bounds = new THREE.Box3().setFromObject(model, true);
    const centre = bounds.getCenter(new THREE.Vector3());
    model.position.sub(new THREE.Vector3(centre.x, bounds.min.y, centre.z));
  }
  model.updateWorldMatrix(true, true);
}

function label(text, x, y, size = .09) {
  const canvas = Object.assign(document.createElement('canvas'), { width: 512, height: 96 });
  const context = canvas.getContext('2d');
  context.font = 'bold 54px sans-serif';
  context.fillStyle = '#2d2a26';
  context.textAlign = 'center';
  context.fillText(text, 256, 66);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size * 5.33, size),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true }));
  mesh.position.set(x, y, .5);
  scene.add(mesh);
}

function line(x0, x1, y, color, z = -.6) {
  const geometry = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(x0, y, z), new THREE.Vector3(x1, y, z)]);
  scene.add(new THREE.Line(geometry, new THREE.LineBasicMaterial({ color })));
}

async function lineup() {
  const spacing = .78;
  const span = spacing * names.length;
  for (const [index, name] of names.entries()) {
    const { scene: model, animations } = await load(name);
    place(model);
    shareSkeletons(model);
    mergeCharacterSkins(THREE, model, { name });
    const mixer = new THREE.AnimationMixer(model);
    const idle = animations.find(clip => clip.name.split('|').at(-1) === 'Idle');
    if (idle) { mixer.clipAction(idle).play(); mixer.setTime(.5); }
    const holder = new THREE.Group();
    holder.position.x = -span / 2 + spacing * (index + .5);
    holder.add(model);
    scene.add(holder);
    label(name, holder.position.x, -.12);
  }
  for (const [y, color] of [[0, 0x2d2a26], [1.6, 0xc0504d], [1.7, 0x4f81bd], [1.8, 0x9bbb59]]) line(-span / 2, span / 2, y, color);
  for (const y of [1.6, 1.7, 1.8]) label(y.toFixed(1) + ' m', -span / 2 - .25, y, .06);
  // Fit the whole row (plus the metre labels on the left) into the frame.
  const viewHeight = Math.max(2.3, (span + .6) * height / width);
  const viewWidth = viewHeight * width / height;
  const centre = -.2;
  const camera = new THREE.OrthographicCamera(centre - viewWidth / 2, centre + viewWidth / 2,
    2.0, 2.0 - viewHeight, -10, 10);
  camera.position.set(0, 0, 5);
  renderer.render(scene, camera);
}

async function walk() {
  // One horizontal band per character, legs only (0-0.75 m), side view from
  // +X: the character faces +Z, which is screen-left. A dark floor line and a
  // vertical tick at the actor origin show grounding and root-motion drift.
  renderer.setScissorTest(true);
  renderer.setClearColor(0xe9e6df);
  const band = Math.floor(height / names.length);
  const cell = .95;
  const span = cell * frames;
  for (const [row, name] of names.entries()) {
    const rowScene = new THREE.Scene();
    rowScene.background = new THREE.Color(row % 2 ? 0xe2ded5 : 0xe9e6df);
    rowScene.add(new THREE.HemisphereLight(0xffffff, 0x8a8170, 1.6));
    const light = new THREE.DirectionalLight(0xffffff, 1.6);
    light.position.set(5, 4, 2);
    rowScene.add(light);
    for (let column = 0; column < frames; column++) {
      const { scene: model, animations } = await load(name);
      place(model);
      shareSkeletons(model);
      mergeCharacterSkins(THREE, model, { name });
      const clip = animations.find(item => item.name.split('|').at(-1) === clipName);
      const mixer = new THREE.AnimationMixer(model);
      mixer.clipAction(clip).play();
      mixer.setTime(clip.duration * column / frames);
      const z = span / 2 - cell * (column + .5);
      const holder = new THREE.Group();
      holder.position.z = z;
      holder.add(model);
      rowScene.add(holder);
      const floor = new THREE.Mesh(new THREE.BoxGeometry(.02, .006, cell * .92),
        new THREE.MeshBasicMaterial({ color: 0x2d2a26 }));
      floor.position.set(.4, -.003, z);
      rowScene.add(floor);
      const tick = new THREE.Mesh(new THREE.BoxGeometry(.02, .08, .006),
        new THREE.MeshBasicMaterial({ color: 0xc0504d }));
      tick.position.set(.4, -.04, z);
      rowScene.add(tick);
    }
    const viewHeight = .85, viewWidth = viewHeight * width / band;
    const camera = new THREE.OrthographicCamera(-viewWidth / 2, viewWidth / 2, .75, .75 - viewHeight, -10, 10);
    camera.zoom = Math.min(1, viewWidth / (span + .1));
    camera.position.set(5, 0, 0);
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
    const y = height - band * (row + 1);
    renderer.setViewport(0, y, width, band);
    renderer.setScissor(0, y, width, band);
    renderer.render(rowScene, camera);
  }
}

async function tray() {
  // venue.js poseWaiter's carry pose, reproduced per staff rig: reach the left
  // wrist to (.27, 1.06, .28) in actor space, align the hand palm-up with the
  // fingers forward (unless &align=0), and hang the 0.176 m tray off the wrist.
  const align = query.get('align') !== '0';
  const spacing = .9;
  for (const [index, name] of names.entries()) {
    const { scene: model, animations } = await load(name);
    place(model);
    const actor = new THREE.Group();
    actor.position.x = (index - (names.length - 1) / 2) * spacing;
    actor.add(model);
    scene.add(actor);
    shareSkeletons(model);
    mergeCharacterSkins(THREE, model, { name });
    const mixer = new THREE.AnimationMixer(model);
    const idle = animations.find(clip => clip.name.split('|').at(-1) === 'Idle');
    mixer.clipAction(idle).play();
    mixer.setTime(0);
    actor.updateMatrixWorld(true);
    const bones = {};
    model.traverse(node => { if (node.isBone) bones[node.name.replace(/[^a-zA-Z0-9]/g, '')] = node; });
    const animation = createNpcAnimation(THREE, actor, bones);
    animation.reach('L', actor.localToWorld(new THREE.Vector3(.27, 1.06, .28)));
    if (align) animation.alignHand('L', new THREE.Vector3(.02, 0, 1), new THREE.Vector3(0, 1, 0));
    actor.updateMatrixWorld(true);
    const wrist = actor.worldToLocal(bones.WristL.getWorldPosition(new THREE.Vector3()));
    const trayDisc = new THREE.Mesh(new THREE.CylinderGeometry(.176, .176, .022, 28),
      new THREE.MeshStandardMaterial({ color: 0xb08d57, metalness: .6, roughness: .35 }));
    trayDisc.position.copy(wrist).add(new THREE.Vector3(0, .036, .105));
    actor.add(trayDisc);
    label(name, actor.position.x, -.12);
  }
  // Three-quarter view from the front-left, framing the upper bodies.
  const camera = new THREE.PerspectiveCamera(30, width / height, .05, 50);
  // Slightly below the tray, from the character's left, so the palm shows.
  camera.position.set(3.2, .85, 3.0);
  camera.lookAt(0, 1.0, .2);
  renderer.render(scene, camera);
}

try {
  await (mode === 'walk' ? walk() : mode === 'tray' ? tray() : lineup());
  window.__ready = true;
} catch (error) {
  window.__error = String(error.stack ?? error);
  throw error;
}
