#!/usr/bin/env node
// Dev helper: open the game headless, wait for the opening, evaluate JS and/or take shots.
//   node tools/opening-qa/eval.mjs '<query>' '<js expression>' [shot.png]
import { writeFileSync } from 'node:fs';
import { launchChromium, openPage, sleep } from '../perf/cdp-session.mjs';
const [query = '?opening=window', expr = '1', shotPath] = process.argv.slice(2);
const BASE = process.env.OPENING_QA_BASE ?? 'http://localhost:5184/';
const port = 9800 + Math.floor(Math.random() * 150);
const browser = await launchChromium(port, { gpu: process.env.GPU ?? 'gl', width: 1280, height: 720 });
const errors = [];
const page = await openPage(port, BASE + query, { onLog: t => { if (/EXCEPTION|error/i.test(t)) errors.push(t.slice(0, 300)); } });
const end = Date.now() + 90000;
while (Date.now() < end && !(await page.evaluate('Boolean(window.__wde?.opening)'))) await sleep(250);
await sleep(Number(process.env.WAIT ?? 1500));
const out = await page.evaluate(`(async () => { ${expr.includes('return') ? expr : 'return (' + expr + ')'} })()`);
console.log(typeof out === 'string' ? out : JSON.stringify(out, null, 1));
if (shotPath) writeFileSync(shotPath, await page.screenshot());
if (errors.length) console.log('ERRORS', errors.slice(0, 8).join('\n'));
await browser.close?.();
process.exit(0);
