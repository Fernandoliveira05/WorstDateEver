#!/usr/bin/env node
// Run every runtime QA scenario (`qa-*.mjs`) sequentially against `dist/`
// and print a compact summary. Each scenario boots its own preview + headless
// Chromium, so this is deliberately serial.
//
//   npm run build
//   node tools/game-qa/qa-run-all.mjs
//
// Set WDE_QA_BASE_URL to reuse one already running `vite preview`.

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const scenarios = ['qa-drinking.mjs', 'qa-plate-carry.mjs', 'qa-basket-carry.mjs',
  'qa-heavy-object.mjs', 'qa-throw.mjs', 'qa-follow.mjs', 'qa-break.mjs'];
const summary = [];

for (const scenario of scenarios) {
  try {
    const { stdout } = await run(process.execPath, [new URL(scenario, import.meta.url).pathname], {
      cwd: new URL('../../', import.meta.url).pathname,
      maxBuffer: 8 * 1024 * 1024,
      env: process.env
    });
    const parsed = JSON.parse(stdout.slice(stdout.indexOf('{')));
    summary.push({ scenario, pass: parsed.pass, seconds: parsed.seconds, failedChecks: parsed.failedChecks ?? [] });
    console.log(`${parsed.pass ? 'PASS' : 'FAIL'}  ${scenario}  ${parsed.seconds}s`);
  } catch (error) {
    const stdout = error.stdout ?? '';
    let parsed = null;
    try { parsed = JSON.parse(stdout.slice(stdout.indexOf('{'))); } catch {}
    summary.push({ scenario, pass: false, error: parsed?.error ?? error.message });
    console.log(`FAIL  ${scenario}  ${parsed?.error ?? error.message}`);
  }
}

const failed = summary.filter(item => !item.pass);
console.log('\n' + JSON.stringify({ total: summary.length, passed: summary.length - failed.length, failed: failed.length, summary }, null, 2));
if (failed.length) process.exitCode = 1;
