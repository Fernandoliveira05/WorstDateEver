// Verify the EXPORTED Roxo.glb clips (post-normalize) animate correctly.
// Loads the GLB with the same three.js GLTFLoader the game uses (via
// tools/character-audit.mjs) and samples each new clip's joints.
//
//   node tools/blender/verify-roxo-glb.mjs

import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { parseGlb } from '../character-audit.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const GLB = join(ROOT, 'public/assets/bedroom/Characters/Roxo.glb');

const NEW_CLIPS = [
  'Seated_Idle_Shift', 'Seated_CrossArms', 'Seated_LookAway', 'Seated_Laugh',
  'Seated_Shrug', 'Seated_Point', 'Seated_CheckPhone', 'Seated_Wave',
  'Seated_Disgust', 'Seated_Pain_Head', 'Seated_Dizzy', 'Seated_LeanBack',
  'Stand_Up_From_Floor', 'Sit_Down_To_Floor', 'GetUp_From_Back',
  'GetUp_From_Front', 'Stand_Dizzy', 'Stand_StepBack', 'Stand_Disgust_Leave',
];

const SEATED = new Set(NEW_CLIPS.filter(n => n.startsWith('Seated_')));
const TRANS = new Set(['Stand_Up_From_Floor', 'Sit_Down_To_Floor', 'GetUp_From_Back',
  'GetUp_From_Front', 'Stand_StepBack']);

const named = (scene, name) =>
  scene.getObjectByName(name) ?? scene.getObjectByName(name.replace(/[.:/[\]]/g, ''));

const bytes = await import('node:fs').then(fs => fs.readFileSync(GLB));
const { scene, animations } = await parseGlb(bytes);
const library = new Map(animations.map(c => [c.name.split('|').at(-1), c]));

function makeSampler(clip) {
  const mixer = new THREE.AnimationMixer(scene);
  const action = mixer.clipAction(clip);
  action.play();
  const at = name => named(scene, name)?.getWorldPosition(new THREE.Vector3());
  return t => {
    mixer.setTime(t);
    scene.updateMatrixWorld(true);
    return {
      hips: at('Hips'), head: at('Head'), footL: at('Foot.L'), footR: at('Foot.R'),
      wristL: at('Wrist.L'), wristR: at('Wrist.R'),
    };
  };
}

const missing = NEW_CLIPS.filter(n => !library.has(n));
if (missing.length) {
  console.log('MISSING CLIPS:', missing.join(' '));
  process.exit(1);
}

let failures = 0;
for (const name of NEW_CLIPS) {
  const clip = library.get(name);
  const sampler = makeSampler(clip);
  const a = sampler(0);
  const b = sampler(clip.duration * 0.5);
  const c = sampler(clip.duration - 1e-3);

  const seated = SEATED.has(name);
  const hipA = a.hips.y, hipC = c.hips.y;
  const problems = [];

  if (seated) {
    // Seated: hips noticeably below the standing hip height (~0.84 m in GLB).
    if (hipA > 0.75) problems.push(`hips too high at start (${hipA.toFixed(2)})`);
    // feet near the floor (y ~ 0).
    const footY = Math.min(a.footL.y, a.footR.y);
    if (footY < -0.06) problems.push(`feet sink (${footY.toFixed(3)})`);
  } else {
    // Standing/transition: feet should end near the floor (y ~ 0).
    const footY = Math.min(c.footL.y, c.footR.y);
    if (footY < -0.06) problems.push(`feet sink at end (${footY.toFixed(3)})`);
    if (footY > 0.10 && name !== 'Stand_Dizzy') problems.push(`feet float at end (${footY.toFixed(3)})`);
  }

  // Root translation (hips move) only for transition clips. Check the MIDDLE
  // height, since step-back returns to origin (net travel ~0).
  const travel = Math.hypot(b.hips.x - a.hips.x, b.hips.y - a.hips.y, b.hips.z - a.hips.z);
  const hipDrop = hipA - hipC;
  if (TRANS.has(name)) {
    if (Math.abs(b.hips.y - a.hips.y) < 0.03 && Math.abs(travel) < 0.03)
      problems.push(`expected root translation, got ${travel.toFixed(2)} m`);
  } else if (seated) {
    if (Math.abs(hipDrop) > 0.05) problems.push(`seated hips drift (${hipDrop.toFixed(2)} m)`);
  }

  // Motion present: max joint displacement across several sample times.
  const times = [0, 0.25, 0.5, 0.75].map(p => clip.duration * p);
  const samples = times.map(t => sampler(t));
  let moved = 0;
  for (const s of samples) {
    for (const k of ['head', 'wristL', 'wristR', 'footL']) {
      if (!samples[0][k] || !s[k]) continue;
      moved = Math.max(moved, s[k].distanceTo(samples[0][k]));
    }
  }
  if (name !== 'Seated_CrossArms' && moved < 0.01 && clip.duration > 1.0)
    problems.push(`no visible motion (${moved.toFixed(3)} m)`);

  const status = problems.length ? 'FAIL' : 'ok';
  if (problems.length) failures++;
  console.log('%-3s %-22s dur=%s hip0=%s hipEnd=%s hipDrop=%s travel=%s %s',
    status, name, clip.duration.toFixed(2), hipA.toFixed(2), hipC.toFixed(2),
    hipDrop.toFixed(2), travel.toFixed(2), problems.length ? '| ' + problems.join(' | ') : '');
}

console.log(`\n${failures} clip(s) with issues, ${NEW_CLIPS.length} new clips checked, ${animations.length} total animations.`);
process.exit(failures ? 1 : 0);
