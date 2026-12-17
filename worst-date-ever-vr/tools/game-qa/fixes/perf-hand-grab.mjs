#!/usr/bin/env node
// Frame-cost matrix for grabbing, holding, pushing and throwing venue props
// with tracked hands and with controllers (IWER Quest 3, headless Chromium).
//
//   npm run build
//   node tools/game-qa/fixes/perf-hand-grab.mjs [--dist dist] [--label after]
//     [--out docs/fixes/perf-hand-grab] [--venues bar,sushi,bistro,picnic]
//     [--modes hand,controller] [--cases hold,pushTable,pushProp,shake,dragPile,
//      sweepPile,regrab,pass,twoHand,throwPile,idle] [--props cup,plate]
//     [--throttle 4] [--render] [--profile <caseKey>] [--quick]
//
// Per case it reports the venue-frame cost split into: total A-Frame frame
// (scene.render incl. bedroom tick, mean/p95/max), physics world.step and its
// solver / narrowphase / broadphase parts, the hand + grasp code (handPose.update
// and every stage hand/grasp API: adaptiveTarget, updateGrasp, grabAdaptive,
// nearestGrabbable, press, focus, move, handContact ...), and the renderer's
// JS-side cost (with --render; off by default because a headless software
// rasteriser says nothing about the headset GPU). It also reports contacts /
// equations / solver iterations per step, awake dynamic bodies and impact
// events per second. CDP CPU throttling (default 4x) approximates the Quest CPU.
//
// One headless Chromium at a time; it is always closed in `finally`.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { freePort } from '../lib/harness.mjs';
import { launchChromium, openPage, serveDist, sleep } from '../../perf/cdp-session.mjs';
import { installPerfPage } from './perf-hand-grab-page.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf('--' + name);
  return index >= 0 ? args[index + 1] : fallback;
};
const flag = name => args.includes('--' + name);
const root = resolve(new URL('../../../', import.meta.url).pathname);
const dist = resolve(root, option('dist', 'dist'));
const out = resolve(root, option('out', 'docs/fixes/perf-hand-grab'));
const label = option('label', 'run');
const venues = option('venues', 'bar,sushi,bistro,picnic').split(',').filter(Boolean);
const modes = option('modes', 'hand,controller').split(',').filter(Boolean);
const wanted = option('cases', 'hold,pushTable,pushProp,shake,dragPile,sweepPile,regrab,pass,twoHand,throwPile,idle')
  .split(',').filter(Boolean);
const onlyProps = option('props', '').split(',').filter(Boolean);
const throttle = Number(option('throttle', 4));
const withRender = flag('render');
const profileKey = option('profile', '');
const quick = flag('quick');
const forceIterations = Number(option('iterations', 0));
if (!existsSync(resolve(dist, 'index.html'))) {
  console.error(`${dist}/index.html is missing. Run \`npm run build\` first.`);
  process.exit(1);
}
mkdirSync(out, { recursive: true });

const server = await serveDist(dist, 0);
const browser = await launchChromium(await freePort(), { gpu: process.env.GPU ?? 'gl', width: 960, height: 600 });
const results = { label, throttle, render: withRender, venues: {} };
let failed = false;

async function bootVenue(venue, mode) {
  const page = await openPage(browser.cdpPort, 'about:blank', {
    onLog: text => { if (/^EXCEPTION|TypeError|ReferenceError/.test(text)) console.log(`[${venue}/${mode}]`, text.slice(0, 400)); }
  });
  const gesture = expression => page.send('Runtime.evaluate', {
    expression, userGesture: true, awaitPromise: true, returnByValue: true });
  const input = mode === 'hand' ? '&xrinput=hand' : '';
  await page.send('Page.navigate', { url: `${server.url}?xremu=1${input}&perf&opening=off&venue=${venue}&v=${Date.now()}` });
  await page.waitFor('!!window.__xrDevice && !!window.__wde?.scene?.renderer', 240000, 'IWER + scene');
  await page.evaluate(`(() => {
    const renderer = __wde.scene.renderer; window.__render = renderer.render; renderer.render = () => {};
    const fastForward = () => {
      if (__wde.date.starting()) __wde.date.tick(.1);
      if (!__wde.date.active()) requestAnimationFrame(fastForward);
    };
    fastForward();
    return true;
  })()`);
  await page.waitFor('Boolean(__wde.date.active())', 300000, 'venue active');
  // The XR session only starts delivering frames while the real renderer submits them.
  await page.evaluate('__wde.scene.renderer.render = window.__render; true');
  await gesture(`document.getElementById('enter-vr')?.click()`);
  await page.waitFor('!!__wde.scene.xrSession', 30000, 'immersive session');
  await sleep(1500);
  await page.evaluate('(() => { try { __wde.menu.close?.() ?? __wde.menu.hide?.(); } catch {} return true; })()');
  await sleep(1500);
  if (mode === 'hand') {
    try {
      await page.waitFor(`(() => { const h = __wde.handPose.getHand('right'), l = __wde.handPose.getHand('left');
        return h.active && h.jointCount === 25 && l.active && l.jointCount === 25; })()`, 30000, 'tracked hands');
    } catch (error) {
      console.log('hand state', await page.evaluate(`JSON.stringify((() => { const s = __wde.scene.xrSession;
        return { r: __wde.handPose.getHand('right').active, l: __wde.handPose.getHand('left').active,
        rj: __wde.handPose.getHand('right').jointCount, lj: __wde.handPose.getHand('left').jointCount,
        sources: s ? [...s.inputSources].map(x => x.handedness + (x.hand ? 'H' : 'C')) : [] }; })())`));
      throw error;
    }
  }
  await page.evaluate(`(${installPerfPage.toString()})()`);
  await page.evaluate('P.install()');
  await page.evaluate('P.snapshotHome()');
  if (forceIterations) await page.evaluate(`P.forceIterations = ${forceIterations}; true`);
  // Let the venue's own chairs and props settle before the first case: entering
  // VR during boot can leave them awake for a few steps, which is not the case
  // a player grabs in.
  await page.waitFor(`(() => { const scene = __wde.scene, stage = __wde.date.active();
    if (!stage) return false;
    const w = stage.npcPhysics.world;
    for (const body of w.bodies)
      if (body.type === 1 && body.sleepState !== 2 && !body.userData?.hand) return false;
    return true; })()`, 12000, 'venue props and chairs settled').catch(() => {});
  await sleep(200);
  if (throttle > 1) await page.send('Emulation.setCPUThrottlingRate', { rate: throttle });
  return page;
}

// Pick the props worth a dedicated hold: every free prop of the venue, capped in --quick mode.
function pickProps(props) {
  const ids = props.map(prop => prop.id);
  const chosen = onlyProps.length ? ids.filter(id => onlyProps.includes(id)) : ids;
  return quick ? chosen.slice(0, 4) : chosen;
}

async function runCase(page, key, expression) {
  const profile = profileKey && key.includes(profileKey);
  if (profile) {
    await page.send('Profiler.enable');
    await page.send('Profiler.setSamplingInterval', { interval: 200 });
    await page.send('Profiler.start');
  }
  let value;
  try {
    value = JSON.parse(await page.evaluate(`(async () => { try { return JSON.stringify(await ${expression}); }
      catch (error) { return JSON.stringify({ ok: false, error: String(error?.stack ?? error).slice(0, 400) }); } })()`));
  } catch (error) {
    value = { ok: false, error: String(error.message).slice(0, 300) };
  }
  if (profile) {
    const { profile: cpu } = await page.send('Profiler.stop');
    writeFileSync(resolve(out, `${label}-${key.replace(/[^\w.-]+/g, '_')}.cpuprofile`), JSON.stringify(cpu));
    value.profile = topFunctions(cpu);
  }
  value.missing = JSON.parse(await page.evaluate('JSON.stringify(P.missing())'));
  await page.evaluate('P.recording = false; P.restoreHome()');
  if (process.env.DEBUG_LOOP) console.log(await page.evaluate(`JSON.stringify({ loops: P.loops, plate: P.bodyPoint('plate'), cup: P.bodyPoint('cup'), n: __wde.date.active().npcPhysics.world.bodies.length, labels: __wde.date.active().npcPhysics.world.bodies.map(b => __wde.date.active().propQA().labelOf(b)).join(','), homeCup: P.home.get('cup'), props: P.props().map(p => p.id) })`));
  return value;
}

function topFunctions(profile, count = 22) {
  const byId = new Map(profile.nodes.map(node => [node.id, node]));
  const parent = new Map();
  for (const node of profile.nodes) for (const child of node.children ?? []) parent.set(child, node.id);
  const keyOf = node => {
    const frame = node.callFrame;
    return `${frame.functionName || '(anon)'} ${frame.url.split('/').pop()}:${frame.lineNumber + 1}`;
  };
  const self = new Map(), inclusive = new Map();
  const total = profile.timeDeltas.reduce((s, d) => s + d, 0) || 1;
  profile.samples.forEach((id, index) => {
    const delta = profile.timeDeltas[index];
    const key = keyOf(byId.get(id));
    self.set(key, (self.get(key) ?? 0) + delta);
    const seen = new Set();
    for (let at = id; at != null; at = parent.get(at)) {
      const name = keyOf(byId.get(at));
      if (seen.has(name)) continue;
      seen.add(name);
      inclusive.set(name, (inclusive.get(name) ?? 0) + delta);
    }
  });
  const rows = map => [...map].sort((a, b) => b[1] - a[1]).slice(0, count)
    .map(([name, micro]) => ({ name, ms: +(micro / 1000).toFixed(1), percent: +(100 * micro / total).toFixed(1) }));
  return { self: rows(self), inclusive: rows(inclusive) };
}

function line(key, entry) {
  const summary = entry.phases ? (entry.phases.hold ?? entry.phases.push ?? entry.phases.shake ?? entry.phases.drag ??
    entry.phases.sweep ?? entry.phases.regrab ?? entry.phases.lift ?? entry.phases.pass ?? entry.phases.aftermath ??
    entry.phases.idle ?? entry.all) : null;
  const grab = entry.phases?.grab;
  const f = value => value == null ? '-' : value.toFixed(1);
  const pick = stat => stat ? `${f(stat.mean)}/${f(stat.p95)}/${f(stat.max)}` : '-';
  const text = summary
    ? `total ${pick(summary.total)} step ${pick(summary.step)} hand ${pick(summary.hand)} avatar ${pick(summary.avatar)} fsolve ${f(summary.fingerSolvesPerSecond)}/s contacts ${f(summary.contacts?.max)} ` +
      `eq ${f(summary.equations?.max)} it ${f(summary.iterations?.max)} awake ${f(summary.awake?.mean)} ` +
      `imp/s ${summary.impactsPerSecond}${grab ? ` | grab-max ${f(grab.total?.max)}` : ''}`
    : entry.error ?? 'no data';
  console.log(`${entry.ok === false ? 'FAIL' : 'ok  '} ${key} ${text}${entry.missing?.length ? ' | BROKEN ' + entry.missing.join(',') : ''}`);
}

try {
  for (const venue of venues) {
    results.venues[venue] = {};
    for (const mode of modes) {
      let page;
      try {
        page = await bootVenue(venue, mode);
        const props = JSON.parse(await page.evaluate('JSON.stringify(P.props())'));
        const piles = JSON.parse(await page.evaluate('JSON.stringify(P.piles())'));
        const pile = piles[0] ?? null;
        const ids = pickProps(props);
        const plain = props.map(prop => prop.id);
        const cup = plain.find(id => /cup|glass/.test(id)) ?? ids[0];
        const plate = plain.find(id => /plate/.test(id)) ?? plain.find(id => id !== cup);
        const bottle = plain.find(id => /bottle|wine/.test(id)) ?? cup;
        const table = {};
        const run = async (name, expression) => {
          const key = `${venue}/${mode}/${name}`;
          const value = await runCase(page, key, expression);
          table[name] = value;
          line(key, value);
        };
        const want = name => wanted.includes(name);
        results.venues[venue][mode] = { props: plain, pile: pile?.key ?? null, cases: table };
        if (want('idle')) await run('idle', `P.cases.idle('${mode}')`);
        if (want('hold')) for (const id of ids) await run(`hold:${id}`, `P.cases.hold('${mode}', '${id}')`);
        if (want('pushTable')) for (const id of [cup, plate, bottle].filter((v, i, a) => v && a.indexOf(v) === i))
          await run(`pushTable:${id}`, `P.cases.pushTable('${mode}', '${id}')`);
        if (want('pushProp') && plate && cup)
          for (const [a, b] of [[cup, plate], [bottle, plate], [plate, cup]].filter(([x, y]) => x && y && x !== y))
            await run(`pushProp:${a}>${b}`, `P.cases.pushProp('${mode}', '${a}', '${b}')`);
        if (want('shake')) for (const id of [cup, plate].filter((v, i, a) => v && a.indexOf(v) === i))
          await run(`shake:${id}`, `P.cases.shake('${mode}', '${id}')`);
        if (want('dragPile') && pile) await run(`dragPile:${cup}`, `P.cases.dragPile('${mode}', '${cup}', ${JSON.stringify(pile)})`);
        if (want('sweepPile') && pile) await run('sweepPile', `P.cases.sweepPile('${mode}', ${JSON.stringify(pile)})`);
        if (want('regrab')) await run(`regrab:${cup}`, `P.cases.regrab('${mode}', '${cup}')`);
        if (want('pass')) await run(`pass:${cup}`, `P.cases.pass('${mode}', '${cup}')`);
        if (want('twoHand')) {
          const heavy = plain.find(id => /bucket|basket|tray/.test(id));
          if (heavy) await run(`twoHand:${heavy}`, `P.cases.twoHand('${mode}', '${heavy}')`);
        }
        if (want('throwPile') && pile) await run(`throwPile:${cup}`, `P.cases.throwPile('${mode}', '${cup}', ${JSON.stringify(pile)})`);
      } catch (error) {
        failed = true;
        console.error(`FAILED ${venue}/${mode}:`, error.message);
      } finally {
        await page?.close().catch(() => {});
      }
      writeFileSync(resolve(out, `${label}.json`), JSON.stringify(results, null, 2));
    }
  }
} finally {
  browser.close();
  server.close();
  await sleep(100);
}
if (failed) process.exitCode = 1;
