import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { createFaceRig, createModelledFaceRig, FACE_PARAMS } from './face-rig.js';
import { emotionLayer } from './jali.mjs';
import { shareSkeletons } from '../date/skeleton-share.mjs';
import { mergeCharacterSkins } from '../date/character-merge.mjs';

const CHARACTERS = ['Bia', 'Cowgirl', 'Roxo', 'Topete', 'Kenji', 'Yuki',
  'Tiago', 'BiaWaitress', 'BarGuest', 'BarBlond', 'ParkRedhead', 'ParkCap'];
// The teammate sculpts model their own features; they get the vertex-edit rig.
const MODELLED = new Set(['cowgirl', 'roxo', 'topete']);

const PRESETS = {
  neutral: {},
  a: { jaw: .58, lipOpen: .9, lipWidth: .30 },
  m: { jaw: .02, lipOpen: 0, lipPress: .92 },
  u: { jaw: .16, lipOpen: .28, lipRound: .95 },
  f: { jaw: .10, lowerLipTuck: .95, upperLipRaise: .32, lipPress: .18 },
  smile: { smile: .95, lipWidth: .15 },
  frown: { frown: .85, browSad: .3 },
  sneer: { sneer: .9, browFurrow: .35, lipPress: .25 },
  blink: { blinkL: 1, blinkR: 1 },
  brows: { browRaise: 1 },
  mouth_open: { jaw: .7, lipOpen: .6 },
  // The pain/disgust debug presets mirror the catalog's face layers exactly so
  // the preview shows what the reaction machine will draw.
  pain: { ...emotionLayer('impact', 1) },
  disgust: { ...emotionLayer('disgust', 1) },
  angry: { ...emotionLayer('angry', 1) },
  puff: { cheekPuff: 1, lipPress: .75 }
};

// A short generic Portuguese-flavoured viseme walk for the demo button.
const VISEME_DEMO = [
  ['a', 520, { jaw: .62, lipOpen: .92, lipWidth: .22 }],
  ['e', 430, { jaw: .30, lipOpen: .42, lipWidth: .40 }],
  ['i', 380, { jaw: .16, lipOpen: .20, lipWidth: .58 }],
  ['o', 470, { jaw: .28, lipOpen: .36, lipRound: .55 }],
  ['u', 460, { jaw: .18, lipOpen: .26, lipRound: .95 }],
  ['m', 380, { jaw: .02, lipPress: .95 }],
  ['f', 300, { jaw: .14, lowerLipTuck: .95, upperLipRaise: .28 }],
  ['s', 330, { jaw: .12, lipWidth: .48, lipOpen: .16 }],
  ['l', 320, { jaw: .30, lipOpen: .4, tongueUp: .8 }],
  ['rest', 420, {}]
];
const VISEME_TOTAL = VISEME_DEMO.reduce((sum, [, ms]) => sum + ms, 0);

const query = new URLSearchParams(location.search);
const state = {
  character: (query.get('c') ?? 'Bia'),
  preset: query.get('preset') ?? 'neutral',
  showPanel: query.get('panel') !== '0',
  camera: Number(query.get('cam') ?? 0.62),
  demoStart: -1,
  demoTime: 0
};
if (!CHARACTERS.includes(state.character)) state.character = 'Bia';
if (!(state.preset in PRESETS)) state.preset = 'neutral';

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
document.getElementById('stage').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x22262b);
scene.add(new THREE.HemisphereLight(0xfff3e2, 0x4b3f36, 2.1));
const key = new THREE.DirectionalLight(0xfff0d8, 2.6);
key.position.set(1.4, 2.4, 2.8);
scene.add(key);
const fill = new THREE.DirectionalLight(0xbfd2ff, 0.8);
fill.position.set(-2.2, 1.3, -1.4);
scene.add(fill);
const rim = new THREE.DirectionalLight(0xffd9c0, 1.0);
rim.position.set(0, 2, -2.4);
scene.add(rim);

const camera = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 0.01, 30);

let rig = null;
let model = null;
let headPosition = new THREE.Vector3(0, 1.6, 0);
const lookTarget = new THREE.Vector3();

function clearModel() {
  if (rig) rig.dispose();
  rig = null;
  if (model) {
    model.removeFromParent();
    model.traverse(object => {
      if (object.geometry) object.geometry.dispose();
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) material?.dispose?.();
    });
  }
  model = null;
}

async function loadCharacter(name) {
  clearModel();
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(`/assets/bedroom/Characters/${name}.glb`);
  model = gltf.scene;
  scene.add(model);
  // Character GLBs ship at real-world scale with feet on the origin
  // (tools/character-spec.json), exactly as the venue places them.
  model.updateWorldMatrix(true, true);
  if (MODELLED.has(name.toLowerCase())) {
    shareSkeletons(model);
    const { mesh } = mergeCharacterSkins(THREE, model, { name: `${name} merged` });
    rig = createModelledFaceRig(THREE, model, { idleBlink: false, disgustDetail: name.toLowerCase() === 'roxo' });
    // These sculpts carry the Head bone at the neck AND a rest pose that
    // differs from the bind pose, so frame the camera on the *skinned* (what
    // actually renders) eye/mouth positions rather than the bind geometry.
    model.updateMatrixWorld(true);
    const bounds = new THREE.Box3();
    const local = new THREE.Vector3();
    for (const list of [rig.parts.eyes, rig.parts.mouth]) {
      for (const i of list) {
        local.fromBufferAttribute(mesh.geometry.attributes.position, i);
        mesh.applyBoneTransform(i, local);
        bounds.expandByPoint(local);
      }
    }
    headPosition.copy(bounds.getCenter(new THREE.Vector3()));
    const faceHeight = Math.max(0.20, bounds.max.y - bounds.min.y);
    // Fit the face plus a margin inside the 30° vertical FOV, unless the caller
    // pinned a specific camera distance (used for the 1.38 m legibility check).
    if (query.get('cam') == null)
      state.camera = (faceHeight * 1.35) / (2 * Math.tan((30 * Math.PI / 180) / 2));
  } else {
    rig = createFaceRig(THREE, model, {
      persona: name.toLowerCase(),
      idleBlink: false
    });
    headPosition = rig.head.getWorldPosition(new THREE.Vector3());
  }
  camera.position.set(headPosition.x, headPosition.y, headPosition.z + state.camera);
  camera.lookAt(headPosition.x, headPosition.y + 0.005, headPosition.z);
  applyPreset(state.preset);
  syncSliders();
  updateReadout();
  window.__FACE_DEBUG__ = {
    ready: true,
    rig,
    THREE,
    scene,
    camera,
    applyPreset,
    set: params => { rig.set(params); rig.update(0); updateReadout(); },
    metrics: () => rig.metrics()
  };
}

function setParam(name, value) {
  rig?.set({ [name]: value });
  if (rig) rig.update(0);
  updateReadout();
}

function applyPreset(name) {
  if (!rig) return;
  rig.reset();
  rig.set(PRESETS[name] ?? {});
  rig.update(0);
  state.demoStart = -1;
  state.preset = name;
  updateReadout();
}

function updateReadout() {
  const node = document.getElementById('readout');
  if (!node || !rig) return;
  const m = rig.metrics();
  node.textContent =
    `${state.character} · ${m.style} · ${m.triangles} tris · ${m.drawCalls} draw call\n` +
    `gap ${(m.mouthGap * 1000).toFixed(1)} mm · blink ${(m.lidCoverageL * 100).toFixed(0)}%\n` +
    `pupil ${(m.pupilX * 1000).toFixed(1)}, ${(m.pupilY * 1000).toFixed(1)} mm`;
}

function syncSliders() {
  if (!rig) return;
  for (const name of FACE_PARAMS) {
    const input = document.getElementById('slider-' + name);
    const value = document.getElementById('value-' + name);
    if (!input) continue;
    input.value = String(rig.params[FACE_PARAMS.indexOf(name)]);
    if (value) value.textContent = Number(input.value).toFixed(2);
  }
}

function buildPanel() {
  const panel = document.getElementById('panel');
  if (!state.showPanel) { panel.style.display = 'none'; return; }
  const picker = document.getElementById('character');
  for (const name of CHARACTERS) {
    const option = document.createElement('option');
    option.value = option.textContent = name;
    option.selected = name === state.character;
    picker.append(option);
  }
  picker.addEventListener('change', async () => {
    state.character = picker.value;
    await loadCharacter(state.character);
  });
  const sliders = document.getElementById('sliders');
  for (const name of FACE_PARAMS) {
    const row = document.createElement('label');
    row.className = 'slider';
    row.innerHTML = `<span>${name}</span><input id="slider-${name}" type="range" min="0" max="1" step="0.01"><b id="value-${name}">0.00</b>`;
    sliders.append(row);
    const input = row.querySelector('input');
    input.addEventListener('input', () => {
      document.getElementById('value-' + name).textContent = Number(input.value).toFixed(2);
      setParam(name, Number(input.value));
      state.demoStart = -1;
    });
  }
  document.getElementById('reset').addEventListener('click', () => {
    rig.reset(); rig.update(0); syncSliders(); updateReadout(); state.demoStart = -1;
  });
  document.getElementById('blink').addEventListener('click', () => {
    if (!rig) return;
    rig.reset(); rig.set({ blinkL: 1, blinkR: 1, smile: .3 }); rig.update(0); syncSliders(); updateReadout();
  });
  document.getElementById('demo').addEventListener('click', () => {
    state.demoStart = performance.now();
    state.demoTime = 0;
  });
  const presetRow = document.getElementById('presets');
  for (const name of Object.keys(PRESETS)) {
    const button = document.createElement('button');
    button.textContent = name;
    button.addEventListener('click', () => { applyPreset(name); syncSliders(); });
    presetRow.append(button);
  }
}

function updateDemo(now) {
  if (state.demoStart < 0 || !rig) return;
  const elapsed = (now - state.demoStart) % VISEME_TOTAL;
  let cursor = 0;
  for (const [label, duration, params] of VISEME_DEMO) {
    if (elapsed < cursor + duration) {
      if (label !== state.demoLabel) {
        state.demoLabel = label;
        rig.reset();
        rig.set({ smile: .12, ...params });
        syncSliders();
      }
      break;
    }
    cursor += duration;
  }
  updateReadout();
}

buildPanel();
loadCharacter(state.character).catch(error => {
  document.getElementById('readout').textContent = 'Failed to load: ' + error.message;
  console.error(error);
});

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

let lastFrame = performance.now();
renderer.setAnimationLoop(now => {
  const dt = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;
  if (rig) {
    updateDemo(now);
    // The player's eyes are the camera here: the face looks back at them.
    lookTarget.copy(camera.position);
    rig.update(dt, { lookAt: lookTarget });
  }
  renderer.render(scene, camera);
});

// Expose for the headless screenshot harness.
window.__FACE_PRESETS__ = PRESETS;
window.__FACE_CHARACTERS__ = CHARACTERS;
