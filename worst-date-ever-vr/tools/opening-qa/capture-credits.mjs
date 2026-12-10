#!/usr/bin/env node
// Title + creator-credit QA: plays the opening flight in real time and saves a
// still every ~0.4 s so the logo pass and each name can be inspected.
//
//   npx vite --port 5198 --strictPort
//   node tools/opening-qa/capture-credits.mjs [outDir]
//
// Env: OPENING_QA_BASE (default http://localhost:5198/). Captures at 1280×720.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { launchChromium, openPage, sleep } from '../perf/cdp-session.mjs';

const ROOT = new URL('../../', import.meta.url).pathname;
const OUT = resolve(process.argv[2] ?? join(ROOT, 'docs/opening-cinematic/evidence/credits'));
const BASE = process.env.OPENING_QA_BASE ?? 'http://localhost:5198/';
mkdirSync(OUT, { recursive: true });

const O = 'window.__wde.opening';
const S = 'window.__wde.openingShots';
const report = { base: BASE, startedAt: new Date().toISOString(), shots: [], warnings: [], errors: [] };

const port = 9300 + Math.floor(Math.random() * 300);
const browser = await launchChromium(port, { gpu: process.env.GPU ?? 'gl', width: 1280, height: 720 });
const page = await openPage(port, BASE + '?openingQA', {
  onLog: text => {
    if (/^EXCEPTION/.test(text)) report.errors.push(text.slice(0, 400));
    if (/\[credits\]/.test(text)) report.warnings.push(text.slice(0, 400));
  }
});
const ev = expression => page.evaluate(expression);
const mouse = (type, { x, y }) => page.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });

try {
  await page.waitFor(`document.getElementById('loading')?.hidden === true && !!${S}?.credits`, 240000, 'bedroom + credits');
  await sleep(1200);
  await page.waitFor(`${S}.credits.ready === true`, 30000, 'credit textures');
  report.fontLoaded = await ev(`document.fonts.check('800 150px "WDE DM Sans"')`);
  report.placements = JSON.parse(await ev(`JSON.stringify(${S}.credits.placements)`));

  const gate = await ev(`(() => { const r = document.getElementById('opening-begin').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  mouse('mouseMoved', gate); mouse('mousePressed', gate); mouse('mouseReleased', gate);
  await sleep(3000);
  if (await ev(`${O}.state === 'INITIALIZING'`)) { report.gateFallback = true; await ev(`${O}.begin()`); }

  // ~0.4 s through the flight (title pass ≈ 2.5 s, names ≈ 6.2/9.2/12.2/15.1 s).
  const times = [];
  for (let t = .2; t <= 17.2; t += .4) times.push(+t.toFixed(1));
  for (const t of times) {
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
      const now = await ev(`+(${S}?.birdTime ?? 0).toFixed(2)`);
      if (now >= t) break;
      await sleep(16);
    }
    const info = JSON.parse(await ev(`JSON.stringify({
      t: +(${S}?.birdTime ?? 0).toFixed(2), state: ${O}?.state, clock: +(${O}?.clock ?? 0).toFixed(2),
      credits: ${S}?.credits?.visibility ?? []
    })`));
    const name = `t${String(t.toFixed(1)).replace('.', '-')}s`;
    writeFileSync(join(OUT, name + '.png'), await page.screenshot());
    report.shots.push({ file: name + '.png', ...info });
    console.log(name, info.state, 'bird', info.t,
      info.credits.filter(item => item.visible).map(item => `${item.text}:${item.opacity}`).join(' | '));
  }
  report.finalState = await ev(`${O}?.state`);
  console.log('placements', report.placements.map(p => `${p.kind}:${p.text}@${p.arc.toFixed(0)}${p.nudged ? ' nudged' : ''}`).join(', '));
} catch (error) {
  report.errors.push(error.message);
  console.error(error);
  process.exitCode = 1;
} finally {
  writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 2));
  await page.close();
  browser.close();
}
