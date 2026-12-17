#!/usr/bin/env node
// Opening-cutscene performance probe: frame time per opening state, with the
// causes of every hitch (shader links, texture/geometry uploads, GC, long
// tasks) attributed to the state they happened in.
//
//   npm run build
//   node tools/game-qa/fixes/perf-opening.mjs --label after              # timing run (emulated Quest 3 VR)
//   node tools/game-qa/fixes/perf-opening.mjs --label after --profile    # CPU-profile run (function attribution)
//   node tools/game-qa/fixes/perf-opening.mjs --label after --shots      # screenshots at fixed opening times
//   --desktop          drive the browser path (no IWER headset)
//   --throttle 4       CDP CPU throttling rate (default 4 ≈ Quest CPU vs a desktop)
//   --dist dist        build to serve
//
// The harness reports, per state: frames, mean/p95/max frame ms (tick + render
// + tock), long frames (> 13.9 ms = 72 Hz, > 11.1 ms = 90 Hz), draw calls,
// triangles, programs/textures/geometries (renderer.info) and how many of each
// were created *during* the state, the WebGL time spent linking programs /
// uploading textures / buffers, JS long tasks and GC time (from a trace).
//
// Headless desktop Chromium is not a Quest. Absolute milliseconds only mean
// something relative to another run with the same flags; the counters (draw
// calls, programs created mid-cutscene, uploads) do not depend on the GPU.
//
// Outputs in docs/fixes/perf-opening: <label>-timing.json, <label>-profile.json,
// <label>-<t>.png (--shots).
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { serveDist, launchChromium, openPage, sleep } from '../../perf/cdp-session.mjs';

const ROOT = resolve(new URL('../../../', import.meta.url).pathname);
const args = process.argv.slice(2);
const option = (name, fallback) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : fallback; };
const LABEL = option('--label', 'run');
const THROTTLE = Number(option('--throttle', 4));
const DIST = resolve(ROOT, option('--dist', 'dist'));
const DESKTOP = args.includes('--desktop');
const PROFILE = args.includes('--profile');
const SHOTS = args.includes('--shots');
const CULL_AB = args.includes('--cull-ab');
const OUT = join(ROOT, 'docs/fixes/perf-opening');
const LONG_72 = 13.9, LONG_90 = 11.1;
const TIMED_ORDER = ['CITY_ESTABLISHING', 'BIRD_FOLLOW', 'BIRD_POV_TRANSITION', 'CITY_DESCENT', 'HOUSE_APPROACH', 'BRAKING',
  'WINDOW_LANDING', 'LOOKING_INSIDE', 'WINDOW_ENTRY', 'BED_REVEAL', 'PHONE_FOCUS', 'FIRST_PHONE_RING'];

if (!existsSync(join(DIST, 'index.html'))) { console.error(`${DIST}/index.html missing: run npm run build`); process.exit(2); }
mkdirSync(OUT, { recursive: true });

// Runs before any page script: times the WebGL calls that stall the main
// thread (program links, texture/buffer uploads) and records long tasks.
const PRELOAD = `(() => {
  const acc = window.__glt = { fn: {}, link: 0, status: 0, tex: 0, buf: 0, compile: 0, linkCount: 0, texCount: 0, texBytes: 0, bufCount: 0 };
  const wrap = (proto, name, key, extra) => {
    const original = proto[name];
    if (!original) return;
    proto[name] = function (...a) {
      const t = performance.now();
      const r = original.apply(this, a);
      const dt = performance.now() - t;
      acc[key] += dt;
      const e = acc.fn[name] ??= { n: 0, ms: 0 }; e.n++; e.ms += dt;
      if (extra) extra(a);
      return r;
    };
  };
  for (const proto of [WebGL2RenderingContext.prototype, WebGLRenderingContext.prototype]) {
    wrap(proto, 'linkProgram', 'link', () => { acc.linkCount++; });
    wrap(proto, 'compileShader', 'compile');
    wrap(proto, 'getProgramParameter', 'status');
    wrap(proto, 'getShaderParameter', 'status');
    wrap(proto, 'getProgramInfoLog', 'status');
    wrap(proto, 'texImage2D', 'tex', a => { acc.texCount++; });
    wrap(proto, 'texSubImage2D', 'tex', () => { acc.texCount++; });
    wrap(proto, 'texImage3D', 'tex', () => { acc.texCount++; });
    wrap(proto, 'compressedTexImage2D', 'tex', a => { acc.texCount++; });
    wrap(proto, 'compressedTexSubImage2D', 'tex');
    wrap(proto, 'generateMipmap', 'tex');
    wrap(proto, 'bufferData', 'buf', () => { acc.bufCount++; });
    wrap(proto, 'bufferSubData', 'buf');
  }
  window.__longTasks = [];
  try {
    new PerformanceObserver(list => { for (const e of list.getEntries()) window.__longTasks.push({ start: e.startTime, dur: e.duration }); })
      .observe({ type: 'longtask', buffered: true });
  } catch {}
  window.__loaf = [];
  try {
    new PerformanceObserver(list => { for (const e of list.getEntries()) window.__loaf.push({ start: e.startTime, dur: e.duration, blocking: e.blockingDuration,
      scripts: (e.scripts || []).map(s => ({ fn: s.sourceFunctionName, url: (s.sourceURL || '').split('/').pop(), line: s.sourceCharPosition, dur: s.duration, invoker: s.invoker })) }); })
      .observe({ type: 'long-animation-frame', buffered: true });
  } catch {}
})()`;

// Installed once the bedroom is ready, before the opening starts.
const INSTRUMENT = `(() => {
  const w = window.__wde, sceneEl = w.scene, r = sceneEl.renderer;
  const P = window.__perf = { frames: [], marks: [], lastState: null };
  const info = r.info, acc = window.__glt;
  // Everything before this point is page load, not the cutscene.
  for (const k of Object.keys(acc)) acc[k] = k === 'fn' ? {} : 0;
  const snap = () => ({ link: acc.link, status: acc.status, compile: acc.compile, tex: acc.tex, buf: acc.buf });
  let frame = null, lastStart = null, renderMs = 0, tickMs = 0, prev = snap(), prevCounts = null;
  const origTick = sceneEl.tick.bind(sceneEl), origTock = sceneEl.tock.bind(sceneEl);
  const origRender = r.render.bind(r);
  let depth = 0;
  // GPU time of the whole frame (outermost render only: timer queries do not nest).
  const gl = r.getContext(), timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const pending = [];
  P.gpuTimer = Boolean(timer);
  const pollGpu = () => {
    while (pending.length) {
      const q = pending[0];
      if (!gl.getQueryParameter(q.query, gl.QUERY_RESULT_AVAILABLE)) break;
      pending.shift();
      if (!gl.getParameter(timer.GPU_DISJOINT_EXT)) q.frame.gpu = gl.getQueryParameter(q.query, gl.QUERY_RESULT) / 1e6;
      gl.deleteQuery(q.query);
    }
  };
  r.render = (...a) => {
    if (depth++ !== 0) { try { return origRender(...a); } finally { depth--; } }
    const t = performance.now();
    let query = null;
    if (timer && frame) { query = gl.createQuery(); gl.beginQuery(timer.TIME_ELAPSED_EXT, query); }
    try { return origRender(...a); }
    finally {
      if (query) { gl.endQuery(timer.TIME_ELAPSED_EXT); pending.push({ query, frame }); }
      renderMs += performance.now() - t; depth--;
    }
  };
  P.pollGpu = pollGpu;
  sceneEl.tick = (time, dt) => {
    const t = performance.now();
    frame = { t, gap: lastStart == null ? 0 : t - lastStart, state: w.opening?.state ?? 'none', clock: w.opening?.clock ?? 0 };
    lastStart = t; renderMs = 0;
    if (frame.state !== P.lastState) { P.lastState = frame.state; P.marks.push([frame.state, t]); performance.mark('wde-state:' + frame.state); }
    prev = snap();
    const progs = r.info.programs?.length ?? 0;
    prevCounts = { programs: progs, textures: info.memory.textures, geometries: info.memory.geometries };
    origTick(time, dt);
    tickMs = performance.now() - t;
  };
  sceneEl.tock = (...a) => {
    origTock(...a);
    if (!frame) return;
    pollGpu();
    const now = performance.now(), cur = snap();
    const progs = r.info.programs?.length ?? 0;
    Object.assign(frame, {
      cpu: now - frame.t, tick: tickMs - renderMs > 0 ? tickMs : tickMs, render: renderMs,
      dc: info.render.calls, tri: info.render.triangles,
      programs: progs, textures: info.memory.textures, geometries: info.memory.geometries,
      newPrograms: progs - prevCounts.programs, newTextures: info.memory.textures - prevCounts.textures,
      newGeometries: info.memory.geometries - prevCounts.geometries,
      glLink: cur.link - prev.link + cur.compile - prev.compile, glStatus: cur.status - prev.status,
      glTex: cur.tex - prev.tex, glBuf: cur.buf - prev.buf, gpu: null
    });
    P.frames.push(frame); frame = null;
  };
  return true;
})()`;

function stats(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const q = p => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] : 0;
  const sum = values.reduce((a, b) => a + b, 0);
  return { mean: values.length ? sum / values.length : 0, p50: q(.5), p95: q(.95), p99: q(.99), max: sorted.at(-1) ?? 0 };
}
const round = (v, d = 2) => Number(v.toFixed(d));

function summarize(frames, longTasks, gcByState, loaf) {
  const byState = {};
  for (const f of frames) (byState[f.state] ??= []).push(f);
  const out = {};
  for (const [state, list] of Object.entries(byState)) {
    const gpuList = list.map(f => f.gpu).filter(v => v != null);
    const cpu = stats(list.map(f => f.cpu)), gap = stats(list.map(f => f.gap).filter(g => g > 0));
    const t0 = list[0].t, t1 = list.at(-1).t;
    const sumOf = key => list.reduce((s, f) => s + (f[key] || 0), 0);
    const first = list[0], last = list.at(-1);
    out[state] = {
      frames: list.length, seconds: round((t1 - t0) / 1000, 1),
      cpuMs: { mean: round(cpu.mean), p95: round(cpu.p95), p99: round(cpu.p99), max: round(cpu.max) },
      frameGapMs: { mean: round(gap.mean), p95: round(gap.p95), max: round(gap.max) },
      gpuMs: (g => ({ mean: round(g.mean), p95: round(g.p95), max: round(g.max), frames: gpuList.length }))(stats(gpuList)),
      long72: list.filter(f => f.cpu > LONG_72).length, long90: list.filter(f => f.cpu > LONG_90).length,
      gapOver2x: list.filter(f => f.gap > 2 * 13.9).length,
      drawCalls: { mean: round(sumOf('dc') / list.length, 0), max: Math.max(...list.map(f => f.dc)) },
      triangles: { mean: round(sumOf('tri') / list.length, 0), max: Math.max(...list.map(f => f.tri)) },
      programs: last.programs, textures: last.textures, geometries: last.geometries,
      createdDuringState: { programs: last.programs - first.programs, textures: last.textures - first.textures, geometries: last.geometries - first.geometries },
      framesWithNewPrograms: list.filter(f => f.newPrograms > 0).length,
      framesWithNewTextures: list.filter(f => f.newTextures > 0).length,
      glMs: { link: round(sumOf('glLink')), status: round(sumOf('glStatus')), texUpload: round(sumOf('glTex')), bufUpload: round(sumOf('glBuf')) },
      jsLongTasks: longTasks.filter(l => l.start >= t0 && l.start <= t1).length,
      gcMs: round(gcByState[state] ?? 0, 1)
    };
  }
  return out;
}

const server = await serveDist(DIST, 0);
const port = 9500 + Math.floor(Math.random() * 300);
const browser = await launchChromium(port, { gpu: process.env.GPU ?? 'gl', width: 1600, height: 800 });
const errors = [];
const page = await openPage(port, server.url + '?openingQA&xremu=1', {
  preload: PRELOAD, onLog: text => { if (/^EXCEPTION/.test(text)) errors.push(text.slice(0, 300)); }
});
const ev = expression => page.evaluate(expression);

async function clickGate(id) {
  const gate = JSON.parse(await ev(`(() => { const r = document.getElementById('${id}').getBoundingClientRect();
    return JSON.stringify({ x: r.left + r.width / 2, y: r.top + r.height / 2 }); })()`));
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased'])
    await page.send('Input.dispatchMouseEvent', { type, ...gate, button: 'left', clickCount: 1 });
}

let traceEvents = [];
let tracing = false;
const loadStart = Date.now();
try {
  await page.waitFor(`document.getElementById('loading')?.hidden === true && !!window.__wde?.openingShots?.credits && ${DESKTOP ? 'true' : '!!window.__xrDevice'}`, 240000, 'ready');
  const loadSeconds = (Date.now() - loadStart) / 1000;
  await page.waitFor(`window.__wde.openingShots.credits.ready === true`, 30000, 'credits');
  // Let any background warm-up (bedroom.precompile) finish: it is not part of the cutscene.
  await sleep(Number(option('--settle', 6000)));

  if (CULL_AB) {
    await runCullAb();
  } else if (SHOTS) {
    await runShots();
  } else {
    await ev(INSTRUMENT);
    if (THROTTLE > 1) await page.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
    if (PROFILE) {
      await page.send('Profiler.enable');
      await page.send('Profiler.setSamplingInterval', { interval: 250 });
    }
    // Trace for GC pauses.
    page.on(message => {
      if (message.method === 'Tracing.dataCollected') traceEvents.push(...message.params.value);
    });
    await page.send('Tracing.start', { traceConfig: { includedCategories: ['v8.gc', 'devtools.timeline', 'blink.user_timing', 'v8'] }, transferMode: 'ReportEvents' });
    tracing = true;
    let profileStartMs = 0;
    if (PROFILE) {
      await page.send('Profiler.start');
      profileStartMs = Number(await ev('performance.now()'));
    }
    const runStart = Number(await ev('performance.now()'));
    if (DESKTOP) await clickGate('opening-begin');
    else await clickGate('opening-begin-vr');
    // Real time through the cutscene up to the phone menu (+ a few frames of it).
    await page.waitFor(`window.__wde.opening.state === 'MAIN_MENU_IDLE'`, 240000, 'opening finished');
    await sleep(2000);
    const runEnd = Number(await ev('performance.now()'));
    let profile = null;
    if (PROFILE) profile = (await page.send('Profiler.stop')).profile;
    const done = new Promise(resolveDone => page.on(m => { if (m.method === 'Tracing.tracingComplete') resolveDone(); }));
    await page.send('Tracing.end');
    await done;
    tracing = false;
    await page.send('Emulation.setCPUThrottlingRate', { rate: 1 });

    await ev(`(async () => { for (let i = 0; i < 20; i++) { window.__perf.pollGpu(); await new Promise(r => setTimeout(r, 30)); } })()`);
    const data = JSON.parse(await ev(`JSON.stringify({ frames: window.__perf.frames, marks: window.__perf.marks,
      longTasks: window.__longTasks, loaf: window.__loaf, gl: window.__glt, timeOrigin: performance.timeOrigin })`));

    // GC pauses per state from the trace: map user-timing marks to trace time.
    const marks = traceEvents.filter(e => e.cat?.includes('blink.user_timing') && /^wde-state:/.test(e.name ?? '') && e.ph !== 'e')
      .map(e => ({ state: e.name.slice(10), ts: e.ts })).sort((a, b) => a.ts - b.ts);
    const gc = traceEvents.filter(e => e.ph === 'X' && /^(MinorGC|MajorGC)$/.test(e.name));
    const gcByState = {}; let gcTotal = 0; const gcEvents = [];
    for (const e of gc) {
      const mark = [...marks].reverse().find(m => m.ts <= e.ts);
      const state = mark?.state ?? 'before';
      gcByState[state] = (gcByState[state] ?? 0) + e.dur / 1000; gcTotal += e.dur / 1000;
      gcEvents.push({ kind: e.name, ms: round(e.dur / 1000, 2), state });
    }
    const rendererTasks = traceEvents.filter(e => e.ph === 'X' && e.name === 'RunTask' && e.dur / 1000 > 50)
      .map(e => ({ ms: round(e.dur / 1000, 1) })).length;

    const states = summarize(data.frames, data.longTasks, gcByState, data.loaf);
    const all = stats(data.frames.map(f => f.cpu));
    const report = {
      label: LABEL, mode: DESKTOP ? 'desktop' : 'xremu-vr', throttle: THROTTLE, dist: DIST, startedAt: new Date().toISOString(),
      loadSeconds: round(loadSeconds, 1), runSeconds: round((runEnd - runStart) / 1000, 1),
      total: { frames: data.frames.length, cpuMs: { mean: round(all.mean), p95: round(all.p95), p99: round(all.p99), max: round(all.max) },
        long72: data.frames.filter(f => f.cpu > LONG_72).length, long90: data.frames.filter(f => f.cpu > LONG_90).length,
        over50ms: data.frames.filter(f => f.cpu > 50).length, jsLongTasks: data.longTasks.length, gcMs: round(gcTotal, 1), gcCount: gcEvents.length,
        glMs: Object.fromEntries(Object.entries(data.gl).filter(([k]) => k !== 'fn').map(([k, v]) => [k, round(v, 1)])),
        glCalls: Object.fromEntries(Object.entries(data.gl.fn).map(([k, v]) => [k, { n: v.n, ms: round(v.ms, 1) }])), traceTasksOver50ms: rendererTasks },
      states,
      worstFrames: [...data.frames].sort((a, b) => b.cpu - a.cpu).slice(0, 15).map(f => ({
        state: f.state, clock: round(f.clock, 2), cpu: round(f.cpu), tick: round(f.tick), render: round(f.render), dc: f.dc,
        newPrograms: f.newPrograms, newTextures: f.newTextures, newGeometries: f.newGeometries,
        glLink: round(f.glLink), glStatus: round(f.glStatus), glTex: round(f.glTex), glBuf: round(f.glBuf), at: round(f.t - runStart, 0) })),
      gcEvents: gcEvents.filter(g => g.ms > 2).slice(0, 40),
      errors
    };
    if (!PROFILE) {
      writeFileSync(join(OUT, `${LABEL}-timing.json`), JSON.stringify(report, null, 2));
      writeFileSync(join(OUT, `${LABEL}-frames.json`), JSON.stringify(data.frames.map(f => [f.state, round(f.clock, 3), round(f.cpu), round(f.render), f.dc, f.tri, f.newPrograms, f.newTextures, f.newGeometries, round(f.glLink), round(f.glTex), round(f.glBuf), f.gpu == null ? null : round(f.gpu)])));
      printReport(report);
    } else {
      writeProfile(profile, profileStartMs, data.frames);
    }
  }
} catch (error) {
  console.error('FAILED:', error.stack ?? error.message);
  process.exitCode = 1;
} finally {
  await page.close().catch(() => {});
  browser.close();
  server.close();
  await sleep(100);
}

function printReport(report) {
  const pad = (v, n) => String(v).padEnd(n);
  console.log(`\n== ${report.label} (${report.mode}, ${report.throttle}x CPU) run ${report.runSeconds}s, ${report.total.frames} frames, load ${report.loadSeconds}s`);
  console.log(pad('state', 22) + pad('frames', 7) + pad('mean', 7) + pad('p95', 7) + pad('max', 8) + pad('>13.9', 7) + pad('>11.1', 7) + pad('gpu', 7) + pad('dc', 6) + pad('tri', 8) + pad('+prog', 6) + pad('+tex', 6) + pad('+geo', 6) + pad('link', 7) + pad('stat', 7) + pad('tex', 7) + pad('buf', 7) + pad('gc', 6));
  for (const [state, s] of Object.entries(report.states)) {
    console.log(pad(state, 22) + pad(s.frames, 7) + pad(s.cpuMs.mean, 7) + pad(s.cpuMs.p95, 7) + pad(s.cpuMs.max, 8) + pad(s.long72, 7) + pad(s.long90, 7) +
      pad(s.gpuMs.mean, 7) + pad(s.drawCalls.max, 6) + pad(s.triangles.max, 8) + pad(s.createdDuringState.programs, 6) + pad(s.createdDuringState.textures, 6) + pad(s.createdDuringState.geometries, 6) +
      pad(s.glMs.link, 7) + pad(s.glMs.status, 7) + pad(s.glMs.texUpload, 7) + pad(s.glMs.bufUpload, 7) + pad(s.gcMs, 6));
  }
  console.log('total', JSON.stringify(report.total));
  console.log('worst frames', JSON.stringify(report.worstFrames.slice(0, 8)));
}

function writeProfile(profile, profileStartMs, frames) {
  // Samples -> absolute performance.now() ms. The profile clock is anchored to
  // the evaluate()d performance.now() taken right after Profiler.start.
  const nodes = new Map(profile.nodes.map(n => [n.id, n]));
  const parent = new Map();
  for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const times = []; let t = profileStartMs;
  for (const delta of profile.timeDeltas) { t += delta / 1000; times.push(t); }
  const label = id => { const c = nodes.get(id).callFrame; return `${c.functionName || '(anon)'} ${(c.url || '').split('/').pop()}:${c.lineNumber + 1}`; };
  const IGNORE = /^(\(root\)|\(program\)|\(idle\)|\(garbage collector\))/;
  // Only the time inside our own frame callback: the emulator's per-frame
  // device pump (IWER onDeviceFrame -> gl.getParameter, a GPU wait) is excluded.
  const aggregate = windows => {
    const self = new Map(), incl = new Map(), callers = new Map(); let total = 0;
    let w = 0;
    for (let i = 0; i < profile.samples.length; i++) {
      while (w < windows.length && windows[w][1] < times[i]) w++;
      if (w >= windows.length) break;
      if (times[i] < windows[w][0]) continue;
      const dt = (profile.timeDeltas[i + 1] ?? profile.timeDeltas[i]) / 1000;
      total += dt;
      const leaf = profile.samples[i];
      const k = label(leaf);
      self.set(k, (self.get(k) ?? 0) + dt);
      { const chain = []; for (let id = parent.get(leaf), n = 0; id != null && n < 4; id = parent.get(id), n++) chain.push(label(id).replace(/ [^ ]+:/, ':'));
        const ck = k + ' <- ' + chain.join(' < '); callers.set(ck, (callers.get(ck) ?? 0) + dt); }
      const seen = new Set();
      for (let id = leaf; id != null; id = parent.get(id)) {
        const l = label(id);
        if (IGNORE.test(l) || seen.has(l)) continue;
        seen.add(l); incl.set(l, (incl.get(l) ?? 0) + dt);
      }
    }
    const top = (map, n) => [...map.entries()].sort((x, y) => y[1] - x[1]).slice(0, n).map(([k, v]) => [k, round(v, 1)]);
    return { totalMs: round(total, 1), self: top(self, 12), inclusive: top(incl, 30), selfCallers: top(callers, 14) };
  };
  const sorted = [...frames].sort((x, y) => x.t - y.t);
  const windowsOf = list => list.map(f => [f.t, f.t + f.cpu]).sort((x, y) => x[0] - y[0]);
  const byState = {};
  for (const f of sorted) (byState[f.state] ??= []).push(f);
  const out = { label: LABEL, throttle: THROTTLE, all: aggregate(windowsOf(sorted)), perState: {}, worst: [] };
  for (const [state, list] of Object.entries(byState)) out.perState[state] = { frames: list.length, ...aggregate(windowsOf(list)) };
  for (const f of [...frames].sort((x, y) => y.cpu - x.cpu).slice(0, 12)) {
    out.worst.push({ state: f.state, clock: round(f.clock, 2), cpu: round(f.cpu), tick: round(f.tick), render: round(f.render), ...aggregate([[f.t, f.t + f.cpu]]) });
  }
  // State transitions: the first two frames of every state, one by one.
  out.transitions = [];
  for (const [state, list] of Object.entries(byState)) for (const f of list.slice(0, 2)) {
    out.transitions.push({ state, clock: round(f.clock, 2), cpu: round(f.cpu), tick: round(f.tick), render: round(f.render), ...aggregate([[f.t, f.t + f.cpu]]) });
  }
  writeFileSync(join(OUT, `${LABEL}-profile.json`), JSON.stringify(out, null, 2));
  const show = (title, a, n = 14) => console.log(`\n[${title}] ${a.totalMs} ms profiled in frames\n  ` + a.inclusive.slice(0, n).map(([k, v]) => `${String(v).padStart(7)} incl  ${k}`).join('\n  '));
  show('ALL', out.all, 40);
  console.log('\nSELF + callers (ALL):\n  ' + out.all.selfCallers.map(([k, v]) => `${String(v).padStart(7)} ${k}`).join('\n  '));
  for (const [state, a] of Object.entries(out.perState)) show(state, a, 12);
  for (const w of out.transitions) if (w.cpu > 40) show(`TRANSITION ${w.state}@${w.clock}s cpu ${w.cpu} tick ${w.tick} render ${w.render}`, w, 14);
  for (const w of out.worst.slice(0, 6)) show(`WORST ${w.state}@${w.clock}s cpu ${w.cpu} tick ${w.tick} render ${w.render}`, w, 10);
}

// --- visual regression stills: deterministic seek, desktop camera ------------
async function runShots() {
  const meta = JSON.parse(await ev(`JSON.stringify({ durations: window.__wde.opening.timeline.durations })`));
  const stateAt = t => {
    let rem = t;
    for (const state of TIMED_ORDER) {
      const d = meta.durations[state] ?? 0;
      if (rem < d - 1e-9) return { state, clock: Math.max(0, rem) };
      rem -= d;
    }
    return { state: 'MAIN_MENU_IDLE', clock: 0 };
  };
  await ev(`(() => { const o = window.__wde.opening; window.__origTick = o.tick.bind(o); o.tick = () => {}; if (o.state === 'INITIALIZING') o.begin(); return o.state; })()`);
  await sleep(300);
  const times = (option('--times', '1,3,6,10,14,18,24,30,38,46')).split(',').map(Number);
  const shots = [];
  for (const t of times) {
    const { state, clock } = stateAt(t);
    await ev(`(async () => { const o = window.__wde.opening, s = window.__wde.openingShots;
      o.jump(${JSON.stringify(state)}, ${clock}); window.__origTick(0); s.tick(0);
      for (let i = 0; i < 3; i++) await new Promise(r => requestAnimationFrame(r)); return true; })()`);
    await sleep(250);
    const png = await page.screenshot();
    const file = join(OUT, `${LABEL}-t${String(t).padStart(2, '0')}.png`);
    writeFileSync(file, png);
    shots.push({ t, state, file });
    console.log('shot', t, state, file);
  }
  writeFileSync(join(OUT, `${LABEL}-shots.json`), JSON.stringify(shots, null, 2));
}

// --- interior cull A/B: same frame, interior hidden by the cull vs forced on --
// Isolates the cull's visual effect exactly (traffic and birds are identical
// because the clock is paused and both shots come from the same page).
async function runCullAb() {
  const { execFileSync } = await import('node:child_process');
  const meta = JSON.parse(await ev(`JSON.stringify({ durations: window.__wde.opening.timeline.durations })`));
  const stateAt = t => {
    let rem = t;
    for (const state of TIMED_ORDER) {
      const d = meta.durations[state] ?? 0;
      if (rem < d - 1e-9) return { state, clock: Math.max(0, rem) };
      rem -= d;
    }
    return { state: 'MAIN_MENU_IDLE', clock: 0 };
  };
  await ev(`(() => { const o = window.__wde.opening; window.__origTick = o.tick.bind(o); o.tick = () => {}; if (o.state === 'INITIALIZING') o.begin(); return o.state; })()`);
  await sleep(300);
  const scratch = join(OUT, '.cull-ab');
  mkdirSync(scratch, { recursive: true });
  const rows = [];
  const step = Number(option('--step', 1));
  const end = Number(option('--until', 46));
  for (let t = Number(option('--from', 0)); t <= end; t += step) {
    const { state, clock } = stateAt(t);
    const hidden = await ev(`(async () => { const o = window.__wde.opening, s = window.__wde.openingShots;
      o.jump(${JSON.stringify(state)}, ${clock}); window.__origTick(0); s.tick(0);
      for (let i = 0; i < 3; i++) await new Promise(r => requestAnimationFrame(r));
      window.__wde.scene.pause();   // freeze traffic/birds: both shots show the identical world
      for (let i = 0; i < 2; i++) await new Promise(r => requestAnimationFrame(r));
      return s.interiorHidden; })()`);
    if (!hidden) { rows.push({ t, state, culled: false }); await ev(`window.__wde.scene.play(); true`); continue; }
    await sleep(150);
    const a = join(scratch, `a-${t}.png`), b = join(scratch, `b-${t}.png`);
    writeFileSync(a, await page.screenshot());
    // Force the whole interior back (what the game drew before the change), same frame.
    await ev(`(async () => { const s = window.__wde.openingShots; s.interiorCull.set(true); window.__wde.syncBatchVisibility();
      for (let i = 0; i < 3; i++) await new Promise(r => requestAnimationFrame(r)); return true; })()`);
    await sleep(150);
    writeFileSync(b, await page.screenshot());
    let different = -1;
    try { execFileSync('compare', ['-metric', 'AE', a, b, 'null:'], { stdio: 'pipe' }); different = 0; }
    catch (error) { different = Number(String(error.stderr).trim().split(/[ (]/)[0]) || -1; }
    rows.push({ t, state, culled: true, differingPixels: different });
    console.log(`t=${t} ${state} culled, differing pixels vs full interior: ${different}`);
    // Put the cull back the way the game has it.
    await ev(`(() => { window.__wde.openingShots.interiorCull.set(false); window.__wde.syncBatchVisibility(); window.__wde.scene.play(); return true; })()`);
  }
  if (!args.includes('--keep')) rmSync(scratch, { recursive: true, force: true });
  writeFileSync(join(OUT, `${LABEL}-cull-ab.json`), JSON.stringify(rows, null, 2));
  const culled = rows.filter(r => r.culled);
  console.log(`culled ${culled.length}/${rows.length} sampled seconds; max differing pixels ${Math.max(0, ...culled.map(r => r.differingPixels))}`);
}
