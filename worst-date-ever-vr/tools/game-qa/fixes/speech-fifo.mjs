#!/usr/bin/env node
// Regression probe: date speech is a FIFO queue, never repeats and never
// overlaps (IWER Quest 3, ?xremu=1&perf&venue=bar).
//
//   npm run build
//   node tools/game-qa/fixes/speech-fifo.mjs [--dist dist]
//
// Opens the bar date, reaches dialogue, then drives two world events in a
// row through `eventQA().start()/choose()` while the real-time main tick is
// frozen. The event lines are requested while the previous line is still
// playing, so the queue must serialise them in order. Audio playback is
// instrumented on HTMLMediaElement.prototype.play: every started clip is
// recorded and checked for duplicates or overlap. Prints PASS/FAIL lines.
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import clipsByPersona from '../../../content/shared/speech-clips.json' with { type: 'json' };
import { freePort } from '../lib/harness.mjs';
import { launchChromium, openPage, serveDist, sleep } from '../../perf/cdp-session.mjs';

const args = process.argv.slice(2);
const option = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const dist = resolve(option('--dist') ?? 'dist');
if (!existsSync(resolve(dist, 'index.html'))) {
  console.error(`${dist}/index.html is missing. Run \`npm run build\` first.`);
  process.exit(1);
}

const CHECKS = [];
let failed = false;
function check(name, condition, detail = '') {
  CHECKS.push({ name, pass: Boolean(condition), detail });
  if (!condition) failed = true;
  console.log(`${condition ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}

const DT = 1 / 30;
const server = await serveDist(dist, 0);
const browser = await launchChromium(await freePort(), { gpu: process.env.GPU ?? 'gl', width: 1280, height: 720 });
let page;
try {
  page = await openPage(browser.cdpPort, 'about:blank', {
    onLog: text => { if (/^EXCEPTION|TypeError|ReferenceError/.test(text)) console.log('[page]', text.slice(0, 500)); }
  });
  const gesture = expression => page.send('Runtime.evaluate', {
    expression, userGesture: true, awaitPromise: true, returnByValue: true
  });
  await page.send('Page.navigate', { url: server.url + '?xremu=1&opening=off&perf&venue=bar' });
  await page.waitFor('!!window.__xrDevice && !!window.__wde?.scene?.renderer', 240000, 'IWER + scene');
  await page.waitFor('Boolean(window.__wde.date.active())', 240000, 'date active');
  await gesture(`document.getElementById('enter-vr')?.click(); true`);
  await page.waitFor('!!__wde.scene.xrSession', 30000, 'immersive session');
  await sleep(900);

  // Instrument every media-element play before the triggered events.
  await page.evaluate(`(() => {
    const probe = window.__speechProbe = { plays: [], overlaps: [], current: null };
    const proto = HTMLMediaElement.prototype;
    // Wrap the onended IDL attribute so the finished entry is closed before
    // the game's own handler starts the next clip from inside the event.
    let holder = proto, descriptor;
    while (holder && !(descriptor = Object.getOwnPropertyDescriptor(holder, 'onended'))) {
      holder = Object.getPrototypeOf(holder);
    }
    if (descriptor?.set && descriptor?.get) {
      Object.defineProperty(holder, 'onended', {
        configurable: true,
        get() { return descriptor.get.call(this); },
        set(fn) {
          if (typeof fn !== 'function') { descriptor.set.call(this, null); return; }
          descriptor.set.call(this, function (event) {
            const current = probe.current;
            if (current && current.endedAt == null) current.endedAt = performance.now();
            return fn.call(this, event);
          });
        }
      });
    }
    const original = proto.play;
    proto.play = function () {
      const now = performance.now();
      const previous = probe.current;
      if (previous && previous.endedAt == null) {
        probe.overlaps.push({ at: now, current: this.src, previous: previous.src });
      }
      const entry = { src: this.src, clip: this.src.split('/').pop(), at: now, endedAt: null };
      probe.plays.push(entry);
      probe.current = entry;
      const result = original.apply(this, arguments);
      Promise.resolve(result).catch(() => {
        if (entry.endedAt == null) entry.endedAt = performance.now();
      });
      return result;
    };
    return true;
  })()`);

  // Freeze the main tick and reach seated dialogue deterministically.
  const setup = await page.evaluate(`(async () => {
    const { date } = window.__wde;
    window.__wde.menu?.close?.();
    const scene = document.querySelector('a-scene');
    const component = scene.components['wde-bedroom']; if (component) component.tick = function () {};
    for (let i = 0; date.starting() && i < 600; i++) { date.tick(${DT * 2}); await new Promise(r => setTimeout(r, 30)); }
    for (let i = 0; date.getView().session.phase !== 'dialogue' && i < 3000; i++) date.tick(${DT});
    if (date.getView().session.phase !== 'dialogue') throw new Error('never reached dialogue');
    for (let i = 0; i < 30; i++) date.tick(${DT});
    return { phase: date.getView().session.phase, caption: date.getView().caption };
  })()`);
  check('bar date reaches dialogue', setup.phase === 'dialogue', setup.phase);

  // Let the opening line finish, then clear the log so only event lines count.
  for (let i = 0; i < 60; i++) {
    const busy = await page.evaluate(`window.__speechProbe.plays.some(p => p.endedAt == null)`);
    if (!busy) break;
    await sleep(300);
  }
  await sleep(400);
  await page.evaluate(`window.__speechProbe.plays.length = 0; window.__speechProbe.overlaps.length = 0; window.__speechProbe.current = null; true`);

  // Trigger two events back-to-back while the first event line is still playing.
  const triggered = await page.evaluate(`(() => {
    const date = window.__wde.date;
    const qa = date.active().eventQA();
    const out = [];
    const startAndChoose = (id, choice) => {
      const started = qa.start(id);
      if (!started) throw new Error('eventQA.start failed for ' + id + ': ' + JSON.stringify(date.getView().beat));
      for (let i = 0; i < 240; i++) {
        date.tick(${DT});
        const beat = date.getView().beat;
        if (beat && ['qte', 'animate', 'choice_window'].includes(beat.phase)) break;
      }
      const chosen = qa.choose(choice);
      if (!chosen) throw new Error('eventQA.choose failed for ' + id + ' in phase ' + date.getView().beat?.phase);
      date.tick(${DT});
      out.push({ id, choice, caption: date.getView().caption, src: null });
      return out.at(-1);
    };
    const first = startAndChoose('loud_guest', 'joke');
    // Advance the director to the event cooldown so a second event can open;
    // this is synchronous, so the first line is still playing in real time.
    for (let i = 0; i < 300; i++) {
      date.tick(${DT});
      const beat = date.getView().beat;
      if (!beat || beat.phase === 'cooldown') break;
    }
    const second = startAndChoose('water_spill', 'help');
    return JSON.stringify({ first, second, matchId: date.getView().session.matchId, time: date.getView().time });
  })()`);
  const events = JSON.parse(triggered);
  check('two events were opened and answered in a row',
    events.first.caption !== events.second.caption,
    JSON.stringify({ first: events.first.caption, second: events.second.caption }));

  // Wait for both clips to finish (or timeout).
  let result;
  for (let i = 0; i < 100; i++) {
    result = JSON.parse(await page.evaluate(`JSON.stringify({
      plays: window.__speechProbe.plays.slice(),
      overlaps: window.__speechProbe.overlaps.slice(),
      active: window.__speechProbe.plays.filter(p => p.endedAt == null).length
    })`));
    if (result.plays.length >= 2 && result.active === 0) {
      await sleep(500);
      result = JSON.parse(await page.evaluate(`JSON.stringify({
        plays: window.__speechProbe.plays.slice(),
        overlaps: window.__speechProbe.overlaps.slice(),
        active: window.__speechProbe.plays.filter(p => p.endedAt == null).length
      })`));
      if (result.active === 0) break;
    }
    await sleep(250);
  }

  const clips = result.plays.map(item => item.clip);
  check('both event lines played (2+ clips)', clips.length >= 2, clips.join(' -> '));
  check('no clip played twice (no replayed previous line)',
    new Set(clips).size === clips.length, clips.join(', '));
  check('no two clips overlapped', result.overlaps.length === 0, JSON.stringify(result.overlaps));
  const first = events.first.caption, second = events.second.caption;
  // Verify the played clips are the authored files for the two event lines,
  // in the order the events were requested.
  const files = clipsByPersona[events.matchId] ?? {};
  const expected = [first, second].map(caption => (files[caption] ?? '').split('/').pop());
  check('playback order matches event request order',
    clips.length >= 2 && clips[0] === expected[0] && clips[1] === expected[1],
    JSON.stringify({ expected, played: clips }));
  check('every played clip was a requested event line (no extra replay)',
    clips.length === 2, JSON.stringify(clips));
  console.log(JSON.stringify({ probe: 'speech-fifo', events: [first, second], plays: result.plays,
    overlaps: result.overlaps, checks: CHECKS, pass: !failed }, null, 2));
} catch (error) {
  failed = true;
  console.error('FAILED:', error.message);
} finally {
  await page?.close().catch(() => {});
  browser.close();
  server.close();
}
process.exit(failed ? 1 : 0);
