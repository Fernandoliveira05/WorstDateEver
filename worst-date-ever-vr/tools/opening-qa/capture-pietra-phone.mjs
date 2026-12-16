#!/usr/bin/env node
// Pietra bedroom phone-flow QA: from the new spawn (?opening=off), reads the
// phone on the nightstand (Q / "Ler celular"), walks the dating app from the
// launcher through match and the night hub, checks the launcher settings
// (effects + window preset) and starts the date from the hub.
//
//   npx vite --port 5184                       # dev server
//   node tools/opening-qa/capture-pietra-phone.mjs [outDir]
// Env: OPENING_QA_BASE (default http://localhost:5184/), GPU=gl|swiftshader.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { launchChromium, openPage, sleep } from '../perf/cdp-session.mjs';

const ROOT = new URL('../../', import.meta.url).pathname;
const OUT = resolve(process.argv[2] ?? join(ROOT, 'docs/pietra-bedroom/evidence/opening/phone'));
const BASE = process.env.OPENING_QA_BASE ?? 'http://localhost:5184/';
mkdirSync(OUT, { recursive: true });
const report = { base: BASE, startedAt: new Date().toISOString(), steps: [], checks: {}, errors: [] };
const port = 9500 + Math.floor(Math.random() * 250);
const browser = await launchChromium(port, { gpu: process.env.GPU ?? 'gl', width: 1280, height: 720 });
const page = await openPage(port, BASE + '?opening=off', {
  onLog: text => { if (/^EXCEPTION/.test(text)) report.errors.push(text.slice(0, 400)); }
});
const ev = expression => page.evaluate(expression);
const frames = async n => { for (let i = 0; i < n; i++) await ev('new Promise(r => requestAnimationFrame(() => r(1)))'); };
async function shot(name, note = '') {
  await frames(3);
  const file = join(OUT, name + '.png');
  writeFileSync(file, await page.screenshot());
  const state = JSON.parse(await ev(`JSON.stringify({
    phase: window.__wde.phone.getState().phase,
    held: window.__wde.scenePhysics.props.get('wde_51')?.held ?? null,
    narrator: document.getElementById('narrator').textContent,
    camera: window.__wde.scene.camera.getWorldPosition(new AFRAME.THREE.Vector3()).toArray().map(v => +v.toFixed(2)),
    effects: Boolean(window.__wde.phone.getState().reducedIntensity),
    windowTime: window.__wde.phone.windowTime(),
    appOpen: window.__wde.phone.isHubOpen?.() ?? null,
    date: window.__wde.date?.debugState?.() ?? null
  })`));
  report.steps.push({ name, note, ...state });
  console.log('shot', name, JSON.stringify(state));
}
async function pixelPoint(px, py) {
  return ev(`(() => { const T = AFRAME.THREE; const w = window.__wde; const s = w.phone.screen; const W = 420, H = 800;
    const p = s.localToWorld(new T.Vector3(((${px}) / W - .5) * s.geometry.parameters.width, (.5 - (${py}) / H) * s.geometry.parameters.height, 0)).project(w.scene.camera);
    const c = w.scene.canvas.getBoundingClientRect(); return { x: c.left + (p.x + 1) / 2 * c.width, y: c.top + (1 - p.y) / 2 * c.height }; })()`);
}
const mouse = (type, p) => page.send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount: 1 });
async function click(px, py, label) {
  const p = await pixelPoint(px, py);
  await mouse('mouseMoved', p); await sleep(160);
  await mouse('mousePressed', p); await sleep(90);
  await mouse('mouseReleased', p); await sleep(420);
  const state = JSON.parse(await ev(`JSON.stringify({ phase: window.__wde.phone.getState().phase, narrator: document.getElementById('narrator').textContent, effects: Boolean(window.__wde.phone.getState().reducedIntensity), windowTime: window.__wde.phone.windowTime(), appOpen: window.__wde.phone.isHubOpen?.() ?? null })`));
  report.steps.push({ click: label, canvas: [px, py], ...state });
  console.log('click', label, JSON.stringify(state));
  return state;
}
const key = async (code, k) => {
  await page.send('Input.dispatchKeyEvent', { type: 'keyDown', code, key: k });
  await page.send('Input.dispatchKeyEvent', { type: 'keyUp', code, key: k });
};

try {
  await page.waitFor(`document.getElementById('loading')?.hidden === true && !!window.__wde?.phone`, 240000, 'bedroom');
  await sleep(1500);
  await ev('window.__wde.menu.close()');
  await frames(3);
  const rest = JSON.parse(await ev(`(() => { const b = window.__wde.scenePhysics.props.get('wde_51').body; return JSON.stringify([b.position.x, b.position.y, b.position.z]); })()`));
  report.checks.phoneRest = rest.map(v => +v.toFixed(3));
  report.checks.phoneOnNewNightstand = Math.hypot(rest[0] - .30, rest[2] - 2.21) < .08 && rest[1] > .6 && rest[1] < .75;
  await shot('01-spawn', 'new spawn facing the north desk/window');
  await key('KeyQ', 'q');
  await sleep(800);
  await shot('02-phone-picked-up', 'Q / Ler celular: camera at the nightstand, launcher readable');
  report.checks.pickup = await ev(`window.__wde.scenePhysics.props.get('wde_51')?.held === 'reader'`);
  await click(210, 477, 'abrir');
  await shot('03-dating-intro');
  await click(291, 627, 'comecar');
  await shot('04-identity');
  await click(210, 392, 'homem');
  await shot('05-preference');
  await click(210, 553, 'todos');
  await shot('06-browse');
  await click(290, 659, 'curtir');
  await shot('07-match', 'narrator points at the phone');
  report.checks.matchNarrator = (await ev(`document.getElementById('narrator').textContent`)).includes('celular');
  await click(210, 549, 'combinar');
  await sleep(1500);
  await shot('08-prep-hub', 'night falls; narrator points at the phone');
  report.checks.hub = await ev(`window.__wde.phone.isHubOpen() === true`);
  report.checks.night = await ev(`window.__wde.phone.windowTime() === 2`);
  // Launcher settings: back home, toggle effects, cycle the window preset.
  await click(50, 87, 'voltar-home');
  await shot('09-launcher');
  await click(210, 679, 'efeitos');
  await shot('10-effects-toggled');
  await click(210, 607, 'janela');
  await shot('11-window-preset');
  report.checks.settingsToggle = await ev(`Boolean(window.__wde.phone.getState().reducedIntensity)`);
  await click(210, 477, 'abrir-de-novo');
  await shot('12-app-hub');
  await click(210, 551, 'ir-ao-encontro');
  // The park venue builds asynchronously; wait for the handoff to complete.
  const deadline = Date.now() + 20000;
  let active = false;
  while (Date.now() < deadline) {
    active = await ev(`Boolean(window.__wde.date?.active?.())`);
    if (active) break;
    await sleep(300);
  }
  await sleep(1800);
  await shot('13-date-started', 'phone hub started the real date');
  report.checks.dateStarted = active;
  report.checks.dateError = (await ev(`document.getElementById('narrator').textContent`)).includes('não foi possível') ? 'handoff rejected' : null;
  report.checks.openingInactive = await ev(`!window.__wde.opening || !window.__wde.opening.active`);
} catch (error) {
  report.errors.push(error.message);
  console.error(error);
  process.exitCode = 1;
} finally {
  writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report.checks, null, 2));
  await page.close();
  browser.close();
}
