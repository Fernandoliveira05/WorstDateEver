#!/usr/bin/env node
// Whole-game stress/perf harness against the production build.
//
//   npm run perf                      # build + all scenarios, exit 1 on budget violations
//   node tools/perf/run.mjs [options] # reuse an existing build
//
// Options:
//   --dist <dir>         production build to serve (default dist/)
//   --venue <id>         date to open: rafa (sushi), bia (bistro), luiza (bar), caio (picnic); repeatable or comma list
//   --date-seconds <n>   length of the "date running" window (default 30)
//   --gpu gl|vulkan|swiftshader   (default gl; see cdp-session.mjs)
//   --json <file>        write the full report as JSON
//   --screenshots <dir>  save a PNG per scenario for visual checks
//   --no-fail            report only, exit 0
//
// Scenarios (one page, in game order): bedroom idle → bedroom stress (30+
// thrown/dropped props, slammed fragile props, tipped liquids) → night
// (switch + steady) → date entry (transition) → date running → return to the
// bedroom. Budgets live in budgets.mjs.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serveDist, launchChromium, openPage, sleep } from './cdp-session.mjs';
import { BUDGETS, checkBudget, QUEST2_CPU_FACTOR } from './budgets.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const values = args.flatMap((arg, index) => (arg === name ? [args[index + 1]] : []));
  return values.length ? values.join(',') : fallback;
};
const dist = resolve(root, option('--dist', 'dist'));
const venues = option('--venue', 'rafa').split(',').filter(Boolean);
const dateSeconds = Number(option('--date-seconds', 30));
const gpu = option('--gpu', 'gl');
const jsonOut = option('--json', null);
const shotDir = option('--screenshots', null);
const noFail = args.includes('--no-fail');
const verbose = args.includes('--verbose');

// --- page-side instrumentation ----------------------------------------------
const INSTRUMENT = `(() => {
  const sceneEl = document.querySelector('a-scene');
  const renderer = sceneEl.renderer;
  const P = window.__perf = { frames: [], longtasks: [], gpu: [] };
  // GPU time per frame (all passes) from timer queries, when the driver exposes them.
  const gl = renderer.getContext();
  const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const queries = [];
  P.gpuTimer = Boolean(timer);
  new PerformanceObserver(list => {
    for (const entry of list.getEntries()) P.longtasks.push([entry.startTime, entry.duration]);
  }).observe({ type: 'longtask' });
  // One frame = A-Frame tick + every render pass (shadow map, mirror, main).
  // Counters are reset per frame, not per render() call, so nested passes
  // (the bedroom mirror renders inside the main pass) are all counted.
  renderer.info.autoReset = false;
  renderer.setAnimationLoop((time, frame) => {
    renderer.info.reset();
    const start = performance.now();
    let query = null;
    if (timer) { query = gl.createQuery(); gl.beginQuery(timer.TIME_ELAPSED_EXT, query); }
    sceneEl.render(time, frame);
    if (query) { gl.endQuery(timer.TIME_ELAPSED_EXT); queries.push([start, query]); }
    while (queries.length && gl.getQueryParameter(queries[0][1], gl.QUERY_RESULT_AVAILABLE)) {
      const [at, done] = queries.shift();
      if (!gl.getParameter(timer.GPU_DISJOINT_EXT)) P.gpu.push([at, gl.getQueryParameter(done, gl.QUERY_RESULT) / 1e6]);
      gl.deleteQuery(done);
    }
    if (P.gpu.length > 20000) P.gpu.splice(0, 10000);
    P.frames.push([start, performance.now() - start, renderer.info.render.calls, renderer.info.render.triangles]);
    if (P.frames.length > 20000) P.frames.splice(0, 10000);
  });
  P.bedroom = () => sceneEl.components['wde-bedroom'].bedroom;
  P.now = () => performance.now();
  P.counts = () => {
    const bedroom = P.bedroom();
    const programs = new Set();
    let meshes = 0, skinnedMeshes = 0, lights = 0, shadowLights = 0;
    // Count what a frame renders: apply the bedroom light budget like the
    // scene's onBeforeRender does, then undo it.
    bedroom.lightBudget?.apply(sceneEl.object3D, sceneEl.camera);
    try { sceneEl.object3D.traverseVisible(object => {
      if (object.isLight) {
        if (!object.isAmbientLight && !object.isHemisphereLight && object.intensity > 0) lights++;
        if (object.castShadow && renderer.shadowMap.enabled) shadowLights++;
      }
      if (!object.isMesh) return;
      meshes++;
      if (object.isSkinnedMesh) skinnedMeshes++;
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        const program = material && renderer.properties.get(material).currentProgram;
        if (program) programs.add(program);
      }
    }); } finally { bedroom.lightBudget?.restore(); }
    let awakeBodies = 0;
    for (const body of bedroom.scenePhysics.world.bodies) if (body.type === 1 && body.sleepState !== 2) awakeBodies++;
    // Memory: JS heap plus an estimate of GPU-resident geometry and textures
    // (unique buffers / images in the rendered graph, textures with mips).
    const geometries = new Set(), textures = new Set();
    sceneEl.object3D.traverse(object => {
      if (object.geometry) geometries.add(object.geometry);
      for (const material of Array.isArray(object.material) ? object.material : object.material ? [object.material] : []) {
        for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
        for (const uniform of Object.values(material.uniforms ?? {})) if (uniform?.value?.isTexture) textures.add(uniform.value);
      }
    });
    let geometryBytes = 0, textureBytes = 0;
    for (const geometry of geometries) {
      for (const attribute of Object.values(geometry.attributes ?? {})) geometryBytes += attribute.array?.byteLength ?? 0;
      geometryBytes += geometry.index?.array?.byteLength ?? 0;
    }
    for (const texture of textures) {
      const image = texture.image;
      const w = image?.width ?? image?.videoWidth ?? 0, h = image?.height ?? image?.videoHeight ?? 0;
      textureBytes += w * h * 4 * (texture.generateMipmaps === false ? 1 : 4 / 3);
    }
    return { jsHeapMB: Math.round((performance.memory?.usedJSHeapSize ?? 0) / 1e5) / 10,
      geometryMB: Math.round(geometryBytes / 1e5) / 10, textureMB: Math.round(textureBytes / 1e5) / 10,
      vertexLights: bedroom.lightBudget?.stats?.vertexLights ?? 0,
      meshes, skinnedMeshes, lights, shadowLights, programs: programs.size,
      programsCompiled: renderer.info.programs?.length ?? 0, awakeBodies,
      bedroomMounted: bedroom.root.parent ? 1 : 0,
      bedroomWorldTime: bedroom.scenePhysics.world.time,
      fragments: bedroom.scenePhysics.fragments.length,
      shadowMap: renderer.shadowMap.enabled ? 1 : 0 };
  };
  P.window = (from, to) => {
    const frames = P.frames.filter(([start]) => start >= from && start <= to);
    const cpu = frames.map(frame => frame[1]).sort((a, b) => a - b);
    const longtasks = P.longtasks.filter(([start, duration]) => start + duration >= from && start <= to);
    const pick = q => cpu.length ? cpu[Math.min(cpu.length - 1, Math.floor(q * cpu.length))] : 0;
    const gpu = P.gpu.filter(([start]) => start >= from && start <= to).map(([, ms]) => ms).sort((a, b) => a - b);
    return {
      frames: frames.length,
      seconds: (to - from) / 1000,
      frameCpuAvgMs: cpu.length ? cpu.reduce((a, b) => a + b, 0) / cpu.length : 0,
      frameCpuP95Ms: pick(.95),
      frameCpuMaxMs: cpu.at(-1) ?? 0,
      fps: frames.length / Math.max(.001, (to - from) / 1000),
      frameGpuAvgMs: gpu.length ? gpu.reduce((a, b) => a + b, 0) / gpu.length : null,
      frameGpuP95Ms: gpu.length ? gpu[Math.min(gpu.length - 1, Math.floor(.95 * gpu.length))] : null,
      drawCalls: frames.length ? Math.max(...frames.map(frame => frame[2])) : 0,
      triangles: frames.length ? Math.max(...frames.map(frame => frame[3])) : 0,
      longTasks: longtasks.length,
      maxLongTaskMs: longtasks.reduce((max, [, duration]) => Math.max(max, duration), 0),
      totalBlockingMs: longtasks.reduce((sum, [, duration]) => sum + Math.max(0, duration - 50), 0)
    };
  };
  return true;
})()`;

// Throw/drop every free bedroom prop, slam the fragile ones into the floor
// and tip the liquid vessels: the worst burst a player can cause at once.
const STRESS = `(() => {
  const physics = window.__perf.bedroom().scenePhysics;
  let random = 12345;
  const rand = () => ((random = (random * 1103515245 + 12345) % 2147483648) / 2147483648);
  let thrown = 0, slammed = 0, tipped = 0;
  for (const prop of physics.props.values()) {
    const body = prop.body;
    if (!prop.active || prop.held || !body || body.type !== 1 || !body.world) continue;
    const fragile = Number(prop.def?.breakSpeed) > 0;
    body.wakeUp();
    if (fragile) {
      body.position.y += .9;
      body.velocity.set((rand() - .5) * 1.5, -7.5, (rand() - .5) * 1.5);
      slammed++;
    } else {
      body.position.y += .35 + rand() * .5;
      body.velocity.set((rand() - .5) * 5, 2 + rand() * 3, (rand() - .5) * 5);
      thrown++;
    }
    body.angularVelocity.set((rand() - .5) * 12, (rand() - .5) * 12, (rand() - .5) * 12);
    if (prop.def?.liquid || prop.liquid || prop.vessel) {
      body.quaternion.setFromEuler(Math.PI, 0, 0);
      tipped++;
    }
  }
  return { thrown, slammed, tipped };
})()`;

const HANDOFF = matchId => JSON.stringify({ schemaVersion: 1, phase: 'exit', avatarGender: 'male',
  preference: 'all', matchId, substance: 'none' });

// --- runner -----------------------------------------------------------------
const server = await serveDist(dist, 0);
const cdpPort = 9400 + Math.floor(Math.random() * 400);
const browser = await launchChromium(cdpPort, { gpu });
const page = await openPage(cdpPort, server.url + '?perf', {
  onLog: text => { if (verbose || /EXCEPTION|Uncaught/.test(text)) console.log('  page:', text.slice(0, 400)); }
});
const results = [];
const failures = [];
const evaluate = page.evaluate;
const now = () => evaluate('window.__perf.now()');

async function shot(name) {
  if (!shotDir) return;
  mkdirSync(shotDir, { recursive: true });
  writeFileSync(join(shotDir, name + '.png'), await page.screenshot());
}

async function record(name, from, extra = {}) {
  const to = await now();
  const metrics = { ...(await evaluate(`window.__perf.window(${from}, ${to})`)), ...(await evaluate('window.__perf.counts()')), ...extra };
  const broken = checkBudget(name, metrics);
  failures.push(...broken);
  results.push({ name, metrics, failures: broken });
  const m = metrics;
  console.log(`${broken.length ? 'FAIL' : 'ok  '} ${name.padEnd(20)} maxLT ${fmt(m.maxLongTaskMs)}ms TBT ${fmt(m.totalBlockingMs)}ms ` +
    `cpu avg/p95 ${fmt(m.frameCpuAvgMs)}/${fmt(m.frameCpuP95Ms)}ms dc ${m.drawCalls} tri ${m.triangles} prog ${m.programs} ` +
    `lights ${m.lights}+${m.vertexLights}v skinned ${m.skinnedMeshes} awake ${m.awakeBodies} fps ${fmt(m.fps)} ` +
    `gpu avg/p95 ${m.frameGpuAvgMs === null ? 'n/a' : fmt(m.frameGpuAvgMs) + '/' + fmt(m.frameGpuP95Ms) + 'ms'} ` +
    `mem js ${m.jsHeapMB} geo ${m.geometryMB} tex ${m.textureMB}MB` + (m.note ? ` (${m.note})` : ''));
  for (const failure of broken) console.log('       ✗ ' + failure);
  await shot(name + (extra.venue ? '-' + extra.venue : ''));
  return metrics;
}
const fmt = value => (typeof value === 'number' ? (Math.round(value * 10) / 10).toString() : String(value));

try {
  const B = `document.querySelector('a-scene')?.components['wde-bedroom']?.bedroom`;
  await page.waitFor(`document.getElementById('loading')?.hidden === true && !!(${B})`, 240000, 'the bedroom to load');
  // Navigation start -> bedroom interactive (polled every 250 ms).
  const bedroomLoadMs = Math.round(await evaluate('performance.now()'));
  console.log(`bedroom loaded in ${bedroomLoadMs} ms`);
  results.push({ name: 'bedroom-load', metrics: { loadMs: bedroomLoadMs }, failures: [] });
  await evaluate(INSTRUMENT);
  await sleep(3000); // let first-frame uploads and the settle burst pass

  // 1. Bedroom idle.
  let from = await now();
  await sleep(5000);
  await record('bedroom-idle', from);

  // 2. Bedroom stress.
  from = await now();
  const burst = await evaluate(STRESS);
  await sleep(6000);
  const stressMetrics = await record('bedroom-stress', from, { note: `thrown ${burst.thrown}, slammed ${burst.slammed}, tipped ${burst.tipped}` });
  await sleep(4000);
  const settled = await evaluate('window.__perf.counts()');
  stressMetrics.awakeBodiesAfterSettle = settled.awakeBodies;
  results.at(-1).metrics.awakeBodiesAfterSettle = settled.awakeBodies;
  const settleFailures = checkBudget('bedroom-stress', { awakeBodiesAfterSettle: settled.awakeBodies });
  failures.push(...settleFailures);
  results.at(-1).failures.push(...settleFailures);
  console.log(`     bedroom-stress after 10 s: awake ${settled.awakeBodies}, fragments ${settled.fragments}`);
  for (const failure of settleFailures) console.log('       ✗ ' + failure);

  // 3. Night: the switch itself, then a steady window.
  from = await now();
  await evaluate(`(() => { const phone = window.__perf.bedroom().phone; for (let i = 0; i < 3 && phone.windowTime() !== 2; i++) phone.cycleWindow(); return phone.windowTime(); })()`);
  await sleep(1500);
  await record('night-switch', from);
  from = await now();
  await sleep(5000);
  await record('night', from);

  for (const venue of venues) {
    // 4. Date entry: from the phone handoff to the first steady venue frame.
    from = await now();
    await evaluate(`(${B}).date.start(${HANDOFF(venue)}), true`);
    await page.waitFor(`!!(${B}).date.active() && !(${B}).date.starting()`, 180000, `the ${venue} date to open`);
    const entryMs = (await now()) - from;
    await sleep(1500);
    await record(`date-entry`, from, { venue, loadMs: Math.round(entryMs), note: `${venue}, ready in ${Math.round(entryMs)} ms` });

    // 5. Date running.
    const worldTime = await evaluate('window.__perf.counts().bedroomWorldTime');
    from = await now();
    await sleep(dateSeconds * 1000);
    const steps = Math.round(((await evaluate('window.__perf.counts().bedroomWorldTime')) - worldTime) * 1000) / 1000;
    await record(`date-running`, from, { venue, bedroomPhysicsSteps: steps, note: `${venue}, bedroom world advanced ${steps} s` });

    // 6. Back to the bedroom.
    from = await now();
    await evaluate(`(${B}).date.restart(), true`);
    await page.waitFor(`!(${B}).date.active() && !(${B}).date.starting()`, 60000, 'the bedroom to come back');
    await sleep(1500);
    await record('return-bedroom', from, { venue, note: venue });
  }
} catch (error) {
  console.error('perf harness error:', error.message);
  failures.push('harness: ' + error.message);
} finally {
  await page.close();
  browser.close();
  server.close();
}

const report = { gpu, questCpuFactor: QUEST2_CPU_FACTOR, budgets: BUDGETS, results, failures,
  exceptions: page.logs.filter(line => line.startsWith('EXCEPTION')) };
if (jsonOut) writeFileSync(resolve(root, jsonOut), JSON.stringify(report, null, 2));
if (report.exceptions.length) console.log(`page exceptions: ${report.exceptions.length}`);
console.log(failures.length ? `\n${failures.length} budget violation(s).` : '\nAll scenarios within the Quest 2 budget.');
process.exit(failures.length && !noFail ? 1 : 0);
