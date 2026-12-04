#!/usr/bin/env node
// CPU profile for one scenario (bedroom idle, night, or a running date),
// reported as self time per JS function. Meant to answer "what is left in the
// frame?".
//
//   node tools/perf/profile.mjs --scenario idle  [--seconds 8]
//   node tools/perf/profile.mjs --scenario night [--seconds 8]
//   node tools/perf/profile.mjs --venue rafa      [--seconds 8]   (date-running)
//   node tools/perf/profile.mjs --venue rafa --entry              (date transition)
//
// The page and the transition match tools/perf/run.mjs, so the profile is the
// steady state the budget measures. Samples come from the CDP Profiler; GPU
// time is not included.

import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serveDist, launchChromium, openPage, sleep } from './cdp-session.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : fallback;
};
const venue = option('--venue', 'rafa');
const scenario = option('--scenario', 'date');
const seconds = Number(option('--seconds', 8));
const entry = args.includes('--entry');
const top = Number(option('--top', 30));
const dist = resolve(root, option('--dist', 'dist'));

const HANDOFF = JSON.stringify({ schemaVersion: 1, phase: 'exit', avatarGender: 'male',
  preference: 'all', matchId: venue, substance: 'none' });

const server = await serveDist(dist, 0);
const browser = await launchChromium(9500 + Math.floor(Math.random() * 300), { gpu: option('--gpu', 'gl') });
const page = await openPage(browser.cdpPort, server.url + '?perf', { onLog() {} });
const B = `document.querySelector('a-scene')?.components['wde-bedroom']?.bedroom`;

try {
  await page.waitFor(`document.getElementById('loading')?.hidden === true && !!(${B})`, 240000, 'the bedroom');
  await sleep(2500);
  await page.send('Profiler.enable');
  await page.send('Profiler.setSamplingInterval', { interval: 100 });
  await page.send('Profiler.start');
  if (scenario === 'night') {
    await page.evaluate(`(() => { const phone = ${B}.phone; for (let i = 0; i < 3 && phone.windowTime() !== 2; i++) phone.cycleWindow(); return phone.windowTime(); })()`);
    await sleep(1500);
    await page.send('Profiler.stop');
    await page.send('Profiler.start');
    await sleep(seconds * 1000);
  } else if (scenario === 'idle') {
    await page.send('Profiler.stop');
    await page.send('Profiler.start');
    await sleep(seconds * 1000);
  } else if (entry) {
    // Profile the whole transition: assembly slices plus the night-bedroom
    // frames during the fade.
    await page.evaluate(`(${B}).date.start(${HANDOFF}), true`);
    await page.waitFor(`!!(${B}).date.active() && !(${B}).date.starting()`, 180000, 'the date');
    await sleep(1500);
  } else {
    await page.evaluate(`(${B}).date.start(${HANDOFF}), true`);
    await page.waitFor(`!!(${B}).date.active() && !(${B}).date.starting()`, 180000, 'the date');
    await sleep(1500);
    await page.send('Profiler.stop');
    await page.send('Profiler.start');
    await sleep(seconds * 1000);
  }
  const { profile } = await page.send('Profiler.stop');

  const byId = new Map(profile.nodes.map(node => [node.id, node]));
  const self = new Map();
  let total = 0;
  for (let i = 0; i < profile.samples.length; i++) {
    const node = byId.get(profile.samples[i]);
    const delta = profile.timeDeltas[i] ?? 0;
    total += delta;
    const frame = node.callFrame;
    const key = `${frame.functionName || '(anonymous)'} ${frame.url.replace(server.url, '')}:${frame.lineNumber + 1}`;
    self.set(key, (self.get(key) ?? 0) + delta);
  }
  // Inclusive time: every sample counts towards each function on its stack.
  const parent = new Map();
  for (const node of profile.nodes) for (const child of node.children ?? []) parent.set(child, node.id);
  const inclusive = new Map();
  for (let i = 0; i < profile.samples.length; i++) {
    const delta = profile.timeDeltas[i] ?? 0;
    let id = profile.samples[i];
    const seen = new Set();
    while (id != null) {
      const node = byId.get(id);
      if (!node) break;
      const frame = node.callFrame;
      const key = `${frame.functionName || '(anonymous)'} ${frame.url.replace(server.url, '')}:${frame.lineNumber + 1}`;
      if (!seen.has(key)) { inclusive.set(key, (inclusive.get(key) ?? 0) + delta); seen.add(key); }
      id = parent.get(id);
    }
  }
  const rows = [...self].sort((a, b) => b[1] - a[1]).slice(0, top);
  const label = scenario === 'date' ? venue : scenario;
  console.log(`${label}: ${(total / 1000).toFixed(0)} ms of samples over ${seconds} s ` +
    `(${(total / 1000 / seconds).toFixed(2)} ms/s)`);
  console.log('\nself time:');
  for (const [key, micros] of rows) {
    console.log(`${(micros / 1000).toFixed(1).padStart(8)} ms ${(100 * micros / total).toFixed(1).padStart(5)}%  ${key}`);
  }
  console.log('\ninclusive time:');
  for (const [key, micros] of [...inclusive].sort((a, b) => b[1] - a[1]).slice(0, top)) {
    console.log(`${(micros / 1000).toFixed(1).padStart(8)} ms ${(100 * micros / total).toFixed(1).padStart(5)}%  ${key}`);
  }
  // Long tasks: consecutive samples with the same JS stack and no idle gap.
  // The harness measures Long Tasks, so this points at the slice that blocks.
  const spans = [];
  let span = null;
  let clock = 0;
  for (let i = 0; i < profile.samples.length; i++) {
    const node = byId.get(profile.samples[i]);
    const delta = profile.timeDeltas[i] ?? 0;
    clock += delta;
    const idle = node.callFrame.functionName === '(idle)' || !node.callFrame.url;
    if (idle) {
      if (span && span.ms >= 40) spans.push(span);
      span = null;
      continue;
    }
    if (!span) span = { start: clock, ms: 0, self: new Map() };
    span.ms += delta;
    const frame = node.callFrame;
    const key = `${frame.functionName || '(anonymous)'} ${frame.url.replace(server.url, '')}:${frame.lineNumber + 1}`;
    span.self.set(key, (span.self.get(key) ?? 0) + delta);
  }
  if (span && span.ms >= 40) spans.push(span);
  console.log('\nlongest busy spans:');
  for (const item of spans.sort((a, b) => b.ms - a.ms).slice(0, 12)) {
    console.log(`${(item.ms / 1000).toFixed(1).padStart(8)} ms at ${(item.start / 1000).toFixed(2)}s`);
    for (const [key, micros] of [...item.self].sort((a, b) => b[1] - a[1]).slice(0, 5))
      console.log(`             ${(micros / 1000).toFixed(1)} ms ${key}`);
  }
} catch (error) {
  console.error('profile error:', error.message);
  process.exitCode = 1;
} finally {
  await page.close();
  browser.close();
  server.close();
}
