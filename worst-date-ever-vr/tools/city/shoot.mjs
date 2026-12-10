#!/usr/bin/env node
// Screenshot the city preview from a running vite dev server.
// node tools/city/shoot.mjs <outDir> name=query [name=query...]
// Server: npx vite --port 5181 (CITY_URL overrides http://localhost:5181/city-preview.html)
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launchChromium, openPage, sleep } from '../perf/cdp-session.mjs';

const [outDir, ...shots] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });
const base = process.env.CITY_URL ?? 'http://localhost:5181/city-preview.html';
const browser = await launchChromium(9800 + Math.floor(Math.random() * 150), { width: 1280, height: 720, gpu: process.env.GPU ?? 'gl' });
try {
  for (const shot of shots) {
    const at = shot.indexOf('=');
    const name = shot.slice(0, at), query = shot.slice(at + 1);
    const page = await openPage(browser.cdpPort, `${base}?${query}`, { onLog: text => !/\[vite\]/.test(text) && console.log("[page]", text.slice(0, 300)) });
    await page.waitFor('window.preview?.ready === true', 180000, 'preview ready');
    await sleep(Number(process.env.SETTLE ?? 2500));
    const info = await page.evaluate('document.getElementById("hud").textContent');
    writeFileSync(join(outDir, name + '.png'), await page.screenshot());
    console.log(name, '·', info);
    await page.close();
  }
} finally { browser.close(); }
