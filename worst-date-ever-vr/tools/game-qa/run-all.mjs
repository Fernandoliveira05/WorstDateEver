#!/usr/bin/env node
// Run every runtime game QA scenario against the production build in
// dist-qa/. Each scenario is a separate process with its own headless
// Chromium, so a crash in one does not hide the others.

import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const scenarios = readdirSync(here)
  .filter(name => /^\d\d-.*\.mjs$/.test(name))
  .sort();
if (!scenarios.length) {
  console.error('No game QA scenarios found.');
  process.exit(1);
}

const results = [];
for (const scenario of scenarios) {
  const started = Date.now();
  const run = spawnSync(process.execPath, [join(here, scenario)], { stdio: 'inherit' });
  results.push({ scenario, pass: run.status === 0, seconds: +((Date.now() - started) / 1000).toFixed(1) });
}

console.log('\n' + JSON.stringify({ scenarios: results,
  passed: results.filter(result => result.pass).length, total: results.length }, null, 2));
if (results.some(result => !result.pass)) process.exitCode = 1;
