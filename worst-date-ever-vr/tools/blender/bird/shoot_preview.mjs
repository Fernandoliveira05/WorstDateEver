#!/usr/bin/env node
// Screenshots + in-engine contact check of bird-preview.html (three.js runtime,
// the shipped bird.glb). Needs the preview server:
//   npx vite --port 5182 &
//   node tools/blender/bird/shoot_preview.mjs [outDir]
import { mkdirSync, writeFileSync } from 'node:fs';
import { launchChromium, openPage, sleep } from '../../perf/cdp-session.mjs';

const root = new URL('../../../', import.meta.url).pathname;
const out = process.argv[2] || root + 'docs/opening-cinematic/evidence/bird';
const base = process.env.BIRD_PREVIEW_URL || 'http://localhost:5182/bird-preview.html';
mkdirSync(out, { recursive: true });

const clipShots = [
  ['01-glide-wings-open-behind', 'Fly_Glide', 'back', .5],
  ['02-glide-three-quarter', 'Fly_Glide', 'q', 1.2],
  ['03-flap-downstroke', 'Fly_Flap', 'q', .12],
  ['04-flap-upstroke', 'Fly_Flap', 'q', .45],
  ['05-bank-left-behind', 'Bank_Left', 'back', .5],
  ['06-descend-behind', 'Descend', 'back', .5],
  ['07-brake-flare-three-quarter', 'Brake_Flare', 'q', .2],
  ['08-brake-flare-side', 'Brake_Flare', 'side', .2]
];
// [name, cam, mark, offset]
const seqShots = [
  ['10-seq-follow-behind', 'follow', null, 1.0],
  ['11-seq-pov', 'pov', null, 4.2],
  ['12-seq-pov-low', 'pov', 'brakeStart', -1.2],
  ['13-seq-brake-wings-spread', 'track', 'brakeStart', .45],
  ['14-seq-legs-reach', 'track', 'contact', -.25],
  ['14b-seq-approach-wide', 'sillwide', 'contact', -.35],
  ['15-seq-foot-contact', 'sill', 'contact', .02],
  ['16-seq-stabilise', 'sill', 'contact', .45],
  ['17-seq-wings-fold', 'sill', 'contact', .85],
  ['18-seq-perch', 'sill', 'landed', .35],
  ['18b-seq-toe-grip-macro', 'feet', 'landed', .35],
  ['18c-seq-toe-contact-macro', 'feet', 'contact', .1],
  ['19-seq-head-left', 'inside', 'headTurnStart', .9],
  ['20-seq-head-right', 'inside', 'headTurnStart', 1.9],
  ['21-seq-head-inside-tilt', 'inside', 'headTurnStart', 3.4],
  ['22-seq-hop-airborne', 'inside', 'hopLift', .5],
  ['23-seq-hop-landed', 'room', 'hopEnd', .4]
];

const browser = await launchChromium(9700 + Math.floor(Math.random() * 200), { width: 1280, height: 720, gpu: process.env.BIRD_GPU || 'gl' });
const report = { shots: [], contact: null, errors: [] };
try {
  async function open(query) {
    const page = await openPage(browser.cdpPort, `${base}?${query}&shot=1`, { onLog: text => { if (/EXCEPTION|error/i.test(text)) report.errors.push(text); } });
    await page.waitFor('window.preview?.ready === true', 60000, 'preview');
    await sleep(500);
    return page;
  }
  for (const [name, clip, cam, t] of clipShots) {
    const page = await open(`clip=${clip}&cam=${cam}&t=${t}`);
    await page.evaluate(`window.preview.set(${JSON.stringify({ cam, t })})`);
    await sleep(150);
    writeFileSync(`${out}/${name}.png`, await page.screenshot());
    report.shots.push(name);
    await page.close();
  }
  const page = await open('seq=1&cam=follow&t=0');
  const marks = await page.evaluate('window.preview.marks');
  for (const [name, cam, mark, offset] of seqShots) {
    const t = (mark ? marks[mark] : 0) + offset;
    const state = await page.evaluate(`window.preview.set(${JSON.stringify({ cam, t })})`);
    await sleep(150);
    writeFileSync(`${out}/${name}.png`, await page.screenshot());
    report.shots.push({ name, t: +t.toFixed(3), phase: state.phase });
  }
  // In-engine contact check: CPU-skin every vertex (bones + morph) at perched
  // times; toes must not go below the sill top, and anything below it must be
  // outside the wall (the tail hanging over the outer edge).
  report.contact = await page.evaluate(`(() => {
    const { bird, marks } = window.preview;
    const mesh = bird.model.getObjectByProperty('isSkinnedMesh', true);
    const skin = mesh.skeleton;
    const footJoints = new Set(skin.bones.map((b, i) => /^(Toe|Thumb|Foot)/.test(b.name) ? i : -1).filter(i => i >= 0));
    const pos = mesh.geometry.attributes.position, joints = mesh.geometry.attributes.skinIndex, weights = mesh.geometry.attributes.skinWeight;
    const v = new mesh.position.constructor();
    const times = [marks.contact + .05, marks.contact + .4, marks.landed + .2, marks.headTurnStart + 2, marks.hopStart - .1];
    const rows = [];
    for (const t of times) {
      window.preview.set({ t });
      bird.object3D.updateMatrixWorld(true);
      let toe = Infinity, insideLow = Infinity;
      for (let i = 0; i < pos.count; i++) {
        mesh.getVertexPosition(i, v); v.applyMatrix4(mesh.matrixWorld);
        let foot = 0; for (let k = 0; k < 4; k++) if (footJoints.has(joints.getComponent(i, k))) foot += weights.getComponent(i, k);
        if (foot > .5) toe = Math.min(toe, v.y);
        if (v.z > -0.12) insideLow = Math.min(insideLow, v.y);
      }
      rows.push({ t: +t.toFixed(3), toeMinAboveSill_mm: +((toe - 3) * 1000).toFixed(2), anyOverSillMin_mm: +((insideLow - 3) * 1000).toFixed(2) });
    }
    return rows;
  })()`);
  await page.close();
} catch (error) {
  report.errors.push(String(error.stack || error));
  process.exitCode = 1;
} finally {
  browser.close();
}
writeFileSync(`${out}/report.json`, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
