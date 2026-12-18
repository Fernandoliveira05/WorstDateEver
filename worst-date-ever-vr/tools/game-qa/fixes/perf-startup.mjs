#!/usr/bin/env node
// Startup / date-entry hitch probe (IWER Quest 3 emulator, headless Chromium).
//
//   npm run build
//   node tools/game-qa/fixes/perf-startup.mjs --label before
//   node tools/game-qa/fixes/perf-startup.mjs --label before --scenarios opening,bar
//   node tools/game-qa/fixes/perf-startup.mjs --label before --venues sushi,bar,bistro,picnic,wedding
//   --profile        collect a CDP CPU profile and attribute the worst frames
//   --throttle 4     CDP CPU throttling rate (default 4 ≈ Quest CPU vs desktop)
//   --dist dist      dist directory to serve
//   --out dir        output directory (default docs/fixes/perf-startup)
//
// Scenarios:
//   opening   first 10 s of the opening cinematic (from the gate click)
//   <venue>   the 10 s-ish around entering a date: date.start() call through
//             5 s after the venue is visible (bar, sushi, bistro, picnic)
//   wedding   wedding preview (loadWeddingAssets + createWedding + mount)
//   bar-again second date entry on the same page (cache / repeated entry)
//
// Per scenario it records every frame (rAF/XR gap, tick/render cpu, renderer
// info programs/textures/geometries + new ones that frame, wrapped WebGL
// link/status/tex/buf call time), long tasks + long-animation-frame, a CPU
// profile (with --profile) and GC pauses from a trace. Frames are tagged with
// the scenario phase (opening state, or load / fadeout / hold / fadein /
// visible for a date) so stalls attribute to what was happening.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { serveDist, launchChromium, openPage, sleep } from '../../perf/cdp-session.mjs';

const ROOT = resolve(new URL('../../../', import.meta.url).pathname);
const args = process.argv.slice(2);
const option = (name, fallback) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : fallback; };
const LABEL = option('--label', 'run');
const THROTTLE = Number(option('--throttle', 4));
const DIST = resolve(ROOT, option('--dist', 'dist'));
const OUT = resolve(ROOT, option('--out', 'docs/fixes/perf-startup'));
const PROFILE = args.includes('--profile');
const SETTLE = Number(option('--settle', 6000));
const VENUES = {
  bar: 'luiza', bistro: 'bia', picnic: 'caio', sushi: 'rafa'
};
const scenarioArg = option('--scenarios', '');
const venueArg = option('--venues', 'bar,sushi,bistro,picnic,wedding');
const SCENARIOS = scenarioArg
  ? scenarioArg.split(',').filter(Boolean)
  : ['opening', ...venueArg.split(',').filter(Boolean)];

if (!existsSync(join(DIST, 'index.html'))) { console.error(`${DIST}/index.html missing: run npm run build`); process.exit(2); }
mkdirSync(OUT, { recursive: true });

// Before any page script: wrap the WebGL calls that stall the main thread
// (program links, texture/buffer uploads), record long tasks and long
// animation frames, and wrap decodeAudioData so audio decode stalls show up.
const PRELOAD = `(() => {
  const acc = window.__glt = { fn: {}, link: 0, status: 0, tex: 0, buf: 0, compile: 0, linkCount: 0, texCount: 0, bufCount: 0 };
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
    wrap(proto, 'texImage2D', 'tex', () => { acc.texCount++; });
    wrap(proto, 'texSubImage2D', 'tex', () => { acc.texCount++; });
    wrap(proto, 'texImage3D', 'tex', () => { acc.texCount++; });
    wrap(proto, 'compressedTexImage2D', 'tex', a => { acc.texCount++; });
    wrap(proto, 'compressedTexSubImage2D', 'tex');
    wrap(proto, 'generateMipmap', 'tex');
    wrap(proto, 'bufferData', 'buf', () => { acc.bufCount++; });
    wrap(proto, 'bufferSubData', 'buf');
  }
  const audio = { decodeMs: 0, decodeCount: 0 };
  window.__audioDecode = audio;
  if (typeof BaseAudioContext !== 'undefined' && BaseAudioContext.prototype.decodeAudioData) {
    const orig = BaseAudioContext.prototype.decodeAudioData;
    BaseAudioContext.prototype.decodeAudioData = function (...a) {
      const t = performance.now();
      return orig.apply(this, a).finally(() => { audio.decodeMs += performance.now() - t; audio.decodeCount++; });
    };
  }
  window.__longTasks = [];
  try {
    new PerformanceObserver(list => { for (const e of list.getEntries()) window.__longTasks.push({ start: e.startTime, dur: e.duration }); })
      .observe({ type: 'longtask', buffered: true });
  } catch {}
  window.__loaf = [];
  try {
    new PerformanceObserver(list => { for (const e of list.getEntries()) window.__loaf.push({ start: e.startTime, dur: e.duration, blocking: e.blockingDuration,
      renderStart: e.renderStart, styleAndLayoutStart: e.styleAndLayoutStart,
      scripts: (e.scripts || []).map(s => ({ fn: s.sourceFunctionName, url: (s.sourceURL || '').split('/').pop(), line: s.sourceCharPosition, dur: s.duration, invoker: s.invoker, invokerType: s.invokerType })) }); })
      .observe({ type: 'long-animation-frame', buffered: true });
  } catch {}
})()`;

// Installed on the bed-loaded page, before a scenario is triggered.
const INSTRUMENT = `(() => {
  const w = window.__wde, sceneEl = w.scene, r = sceneEl.renderer;
  const P = window.__perf = { active: false, frames: [], phase: 'idle', scenario: null, marks: [], start: 0 };
  const info = r.info, acc = window.__glt;
  const resetGl = () => { for (const k of Object.keys(acc)) acc[k] = k === 'fn' ? {} : 0; };
  const snap = () => ({ link: acc.link, status: acc.status, compile: acc.compile, tex: acc.tex, buf: acc.buf });
  let frame = null, lastStart = null, renderMs = 0, tickMs = 0, prev = snap(), prevCounts = null;
  let seenPrograms = new Set();
  const origTick = sceneEl.tick.bind(sceneEl), origTock = sceneEl.tock.bind(sceneEl);
  const origRender = r.render.bind(r);
  let depth = 0;
  r.render = (...a) => {
    if (depth++ !== 0) { try { return origRender(...a); } finally { depth--; } }
    const t = performance.now();
    try { return origRender(...a); } finally { renderMs += performance.now() - t; depth--; }
  };
  // Counters from the previous frame's end: timer/async work between frames
  // (warm-up slices, GLB parse continuations) must show up in the next frame.
  const counts = () => ({ programs: r.info.programs?.length ?? 0, textures: info.memory.textures, geometries: info.memory.geometries });
  const phaseOf = () => {
    if (P.scenario === 'opening') {
      const o = w.opening;
      return (o?.state ?? 'none') + (o?.state === 'INITIALIZING' ? '' : '@' + (o?.clock ?? 0).toFixed(1));
    }
    const d = w.date?.debugState?.();
    if (!d) return 'none';
    if (P.scenario === 'return') {
      if (!d.cut) return 'bedroom-visible';
      if (d.cut.time < .3) return 'return-fadeout';
      return d.cut.hold ? 'return-hold' : 'return-fadein';
    }
    if (P.scenario?.startsWith('wedding')) {
      if (d.stage && d.wedding) return d.cut ? 'wedding-hold' : 'wedding-visible';
      if (d.cut) return d.cut.loading && d.cut.time >= .3 ? 'wedding-load' : 'wedding-fade';
      return 'wedding-load';
    }
    if (!d.stage) {
      if (d.cut) {
        if (d.cut.loading) return d.cut.time < .3 ? 'date-fadeout' : 'date-load';
        return d.cut.time < .3 ? 'date-fadeout' : (d.cut.hold ? 'date-hold' : 'date-swap');
      }
      return 'date-load';
    }
    if (d.cut) return d.cut.hold ? 'date-hold' : (d.cut.time < .3 ? 'date-fadeout' : 'date-fadein');
    return 'date-visible';
  };
  // Coarse phase label (no clock) for grouping.
  const groupOf = raw => raw.split('@')[0];
  P.phaseOf = phaseOf;
  P.groupOf = groupOf;
  P.reset = (scenario) => {
    P.active = false; P.frames = []; P.marks = []; P.scenario = scenario;
    P.start = performance.now(); resetGl(); lastStart = null; frame = null;
    prev = snap(); prevCounts = counts();
    seenPrograms = new Set((r.info.programs ?? []).map(p => p.id));
    window.__longTasks.length = 0; window.__loaf.length = 0;
    window.__audioDecode.decodeMs = 0; window.__audioDecode.decodeCount = 0;
    P.phase = phaseOf();
    P.marks.push([P.phase, performance.now()]);
    P.active = true;
  };
  P.stop = () => { P.active = false; P.end = performance.now(); };
  P.snapshotInfo = () => ({ t: performance.now() - P.start, programs: r.info.programs?.length ?? 0,
    textures: info.memory.textures, geometries: info.memory.geometries,
    render: { calls: info.render.calls, triangles: info.render.triangles } });
  sceneEl.tick = (time, dt) => {
    const t = performance.now();
    if (P.active) {
      const raw = phaseOf();
      frame = { t, gap: lastStart == null ? 0 : t - lastStart, phase: groupOf(raw), raw, clock: w.opening?.clock ?? 0 };
      if (frame.phase !== P.phase) { P.phase = frame.phase; P.marks.push([frame.phase, t, raw]); performance.mark('wde-phase:' + frame.phase); }
      lastStart = t; renderMs = 0;
    } else frame = null;
    origTick(time, dt);
    if (P.active) tickMs = performance.now() - t;
  };
  sceneEl.tock = (...a) => {
    origTock(...a);
    if (!P.active || !frame) return;
    const now = performance.now(), cur = snap();
    const progs = r.info.programs?.length ?? 0;
    const newProgramNames = [], newProgramIds = [];
    for (const p of r.info.programs ?? []) if (!seenPrograms.has(p.id)) { seenPrograms.add(p.id); newProgramNames.push(p.name || String(p.id)); newProgramIds.push(p.id); }
    Object.assign(frame, {
      cpu: now - frame.t, tick: tickMs, render: renderMs,
      dc: info.render.calls, tri: info.render.triangles,
      programs: progs, textures: info.memory.textures, geometries: info.memory.geometries,
      newPrograms: Math.max(0, progs - prevCounts.programs), newTextures: Math.max(0, info.memory.textures - prevCounts.textures),
      newGeometries: Math.max(0, info.memory.geometries - prevCounts.geometries),
      newProgramNames, newProgramIds,
      glLink: cur.link - prev.link + cur.compile - prev.compile, glStatus: cur.status - prev.status,
      glTex: cur.tex - prev.tex, glBuf: cur.buf - prev.buf
    });
    prev = cur; prevCounts = { programs: progs, textures: info.memory.textures, geometries: info.memory.geometries };
    P.frames.push(frame); frame = null;
  };
  return true;
})()`;

const round = (v, d = 2) => Number(v.toFixed(d));
function stats(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const q = p => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] : 0;
  const sum = values.reduce((a, b) => a + b, 0);
  return { mean: values.length ? sum / values.length : 0, p50: q(.5), p95: q(.95), p99: q(.99), max: sorted.at(-1) ?? 0 };
}

function topFunctions(profile, count = 20) {
  if (!profile?.nodes) return null;
  const byId = new Map(profile.nodes.map(n => [n.id, n]));
  const parent = new Map();
  for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const keyOf = id => { const f = byId.get(id).callFrame; return `${f.functionName || '(anon)'} ${(f.url || '').split('/').pop()}:${f.lineNumber + 1}`; };
  const self = new Map(), incl = new Map();
  const total = profile.timeDeltas.reduce((s, d) => s + d, 0) || 1;
  profile.samples.forEach((id, index) => {
    const delta = profile.timeDeltas[index] ?? 0;
    const k = keyOf(id);
    self.set(k, (self.get(k) ?? 0) + delta);
    const seen = new Set();
    for (let at = id; at != null; at = parent.get(at)) {
      const n = keyOf(at);
      if (seen.has(n)) continue; seen.add(n);
      incl.set(n, (incl.get(n) ?? 0) + delta);
    }
  });
  const rows = map => [...map].sort((a, b) => b[1] - a[1]).slice(0, count)
    .map(([name, us]) => ({ name, ms: round(us / 1000, 1), pct: round(100 * us / total, 1) }));
  return { self: rows(self), inclusive: rows(incl) };
}

function summarizeFrames(frames) {
  const gaps = frames.map(f => f.gap).filter(g => g > 0);
  const cpus = frames.map(f => f.cpu);
  const render = frames.map(f => f.render);
  return {
    frames: frames.length,
    gapMs: Object.fromEntries(Object.entries(stats(gaps)).map(([k, v]) => [k, round(v)])),
    cpuMs: Object.fromEntries(Object.entries(stats(cpus)).map(([k, v]) => [k, round(v)])),
    renderMs: Object.fromEntries(Object.entries(stats(render)).map(([k, v]) => [k, round(v)])),
    gapOver50: gaps.filter(g => g > 50).length,
    gapOver100: gaps.filter(g => g > 100).length,
    cpuOver50: cpus.filter(g => g > 50).length,
    cpuOver100: cpus.filter(g => g > 100).length,
    newPrograms: frames.reduce((s, f) => s + Math.max(0, f.newPrograms), 0),
    newTextures: frames.reduce((s, f) => s + Math.max(0, f.newTextures), 0),
    newGeometries: frames.reduce((s, f) => s + Math.max(0, f.newGeometries), 0),
    framesWithNewPrograms: frames.filter(f => f.newPrograms > 0).length,
    framesWithNewTextures: frames.filter(f => f.newTextures > 0).length,
    glMs: {
      link: round(frames.reduce((s, f) => s + f.glLink, 0)),
      status: round(frames.reduce((s, f) => s + f.glStatus, 0)),
      tex: round(frames.reduce((s, f) => s + f.glTex, 0)),
      buf: round(frames.reduce((s, f) => s + f.glBuf, 0))
    },
    programs: frames.at(-1)?.programs ?? 0,
    textures: frames.at(-1)?.textures ?? 0,
    geometries: frames.at(-1)?.geometries ?? 0,
    maxDrawCalls: Math.max(0, ...frames.map(f => f.dc || 0))
  };
}

function profileWindows(profile, profileStart, windows) {
  if (!profile?.nodes || !profileStart) return null;
  const byId = new Map(profile.nodes.map(n => [n.id, n]));
  const parent = new Map();
  for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const keyOf = id => { const f = byId.get(id).callFrame; return `${f.functionName || '(anon)'} ${(f.url || '').split('/').pop()}:${f.lineNumber + 1}`; };
  const times = []; let t = profileStart;
  for (const d of profile.timeDeltas) { t += d / 1000; times.push(t); }
  const IGNORE = /^(\(root\)|\(program\)|\(idle\)|\(garbage collector\)|onDeviceFrame)/;
  return windows.map(([a, b]) => {
    const self = new Map(), incl = new Map(); let total = 0;
    for (let i = 0; i < profile.samples.length; i++) {
      if (times[i] < a || times[i] > b) continue;
      const dt = (profile.timeDeltas[i + 1] ?? profile.timeDeltas[i]) / 1000;
      total += dt;
      const id = profile.samples[i];
      const k = keyOf(id);
      self.set(k, (self.get(k) ?? 0) + dt);
      const seen = new Set();
      for (let at = id; at != null; at = parent.get(at)) {
        const n = keyOf(at);
        if (IGNORE.test(n) || seen.has(n)) continue;
        seen.add(n); incl.set(n, (incl.get(n) ?? 0) + dt);
      }
    }
    const top = (map, n) => [...map].sort((x, y) => y[1] - x[1]).slice(0, n).map(([k, v]) => `${k} ${round(v, 1)}ms`);
    return { ms: round(b - a, 1), totalMs: round(total, 1), self: top(self, 5), incl: top(incl, 6) };
  });
}

async function programOwners(ev, frames) {
  const ids = [...new Set(frames.flatMap(f => f.newProgramIds ?? []))];
  if (!ids.length) return {};
  try {
    return JSON.parse(await ev(`(() => {
      const r = __wde.scene?.renderer, scene = __wde.scene?.object3D;
      const out = {};
      const want = new Set(${JSON.stringify(ids)});
      const describe = o => o.name || o.type;
      scene?.traverse?.(o => {
        const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
        for (const m of mats) {
          const p = r.properties?.get?.(m)?.currentProgram;
          if (p && want.has(p.id)) (out[p.id] ??= { program: p.name, materials: [], objects: [] }).objects.push(describe(o) + (m.name ? ' [' + m.name + ':' + m.type + ']' : ' [' + m.type + ']'));
        }
      });
      return JSON.stringify(out);
    })()`));
  } catch { return {}; }
}

function summarizeScenario(raw, profile, gcEvents, traceAvailable, profileStart = 0) {
  const { frames, marks, start, end, snapshot, longTasks, loaf, audio, timeOrigin, programOwners = {}, startSync } = raw;
  const byPhase = {};
  for (const f of frames) (byPhase[f.phase] ??= []).push(f);
  const phases = {};
  for (const [phase, list] of Object.entries(byPhase)) {
    const t0 = list[0].t, t1 = list.at(-1).t;
    const gcInPhase = gcEvents.filter(g => {
      const at = g.ts ? g.ts / 1000 - timeOrigin : -1;
      return at >= t0 && at <= t1;
    });
    const lts = longTasks.filter(l => l.start >= t0 && l.start <= t1);
    phases[phase] = {
      ...summarizeFrames(list),
      startOffset: round((t0 - start) / 1000, 2),
      seconds: round((t1 - t0) / 1000, 2),
      longTasks: lts.length,
      longTaskMs: round(lts.reduce((s, l) => s + l.dur, 0), 1),
      gcMs: round(gcInPhase.reduce((s, g) => s + g.ms, 0), 1),
      // renderer.info programs/textures at the start and end of the phase
      programsStart: list[0].programs, texturesStart: list[0].textures,
      programsEnd: list.at(-1).programs, texturesEnd: list.at(-1).textures
    };
  }
  const allFrames = frames;
  const f0 = allFrames[0]?.t ?? start, f1 = allFrames.at(-1)?.t ?? end;
  const relevantLong = longTasks.filter(l => l.start + l.dur >= f0 && l.start <= f1);
  // Attribute every long task (>20 ms) to the phase active when it started
  // (from the phase marks) and the next frame / timer slice that carries it.
  const phaseAt = t => {
    let phase = marks[0]?.[0] ?? '?';
    for (const [p, at] of marks) { if (at <= t) phase = p; else break; }
    return phase;
  };
  const attributed = relevantLong.filter(l => l.dur >= 20).sort((a, b) => b.dur - a.dur).map(l => {
    const frame = allFrames.find(f => f.t >= l.start && f.t - f.gap <= l.start)
      ?? allFrames.reduce((best, f) => Math.abs(f.t - l.start) < Math.abs(best.t - l.start) ? f : best, allFrames[0] ?? {});
    const causes = [];
    if (frame?.newPrograms > 0 || frame?.glLink > 5) causes.push('shader-link');
    if (frame?.newTextures > 0 || frame?.glTex > 5) causes.push('texture-upload');
    if (frame?.newGeometries > 0 || frame?.glBuf > 5) causes.push('geometry/buffer');
    if (l.dur > 80 && !causes.length) causes.push('script/main-thread');
    return {
      startOffset: round((l.start - start) / 1000, 2), dur: round(l.dur, 1),
      phase: phaseAt(l.start), causes,
      newPrograms: frame?.newPrograms ?? 0, newTextures: frame?.newTextures ?? 0, newGeometries: frame?.newGeometries ?? 0,
      glLink: round(frame?.glLink ?? 0, 1), glTex: round(frame?.glTex ?? 0, 1), glBuf: round(frame?.glBuf ?? 0, 1),
      cpu: round(frame?.cpu ?? 0, 1), gap: round(frame?.gap ?? 0, 1)
    };
  });
  if (profile && profileStart) {
    const top = profileWindows(profile, profileStart, attributed.slice(0, 12).map(l => [start + l.startOffset * 1000, start + l.startOffset * 1000 + l.dur]));
    attributed.slice(0, 12).forEach((l, i) => { if (top?.[i]) l.profile = top[i]; });
  }
  const loafTop = (loaf ?? []).filter(e => e.start + e.dur >= f0 && e.start <= f1)
    .sort((a, b) => b.dur - a.dur).slice(0, 10).map(e => ({
      startOffset: round((e.start - start) / 1000, 2), dur: round(e.dur, 1), blocking: round(e.blocking ?? 0, 1),
      scripts: (e.scripts ?? []).filter(s => s.dur > 2).sort((a, b) => b.dur - a.dur).slice(0, 4)
        .map(s => `${s.fn || '(anon)'} ${s.url}:${s.line} ${round(s.dur, 1)}ms`)
    }));
  // Timeline samples of programs / textures every ~0.5 s.
  const timeline = [];
  let nextSample = 0;
  for (const f of frames) {
    const rel = (f.t - start) / 1000;
    if (rel >= nextSample) {
      timeline.push({ t: round(rel, 2), phase: f.phase, programs: f.programs, textures: f.textures, geometries: f.geometries });
      nextSample += .5;
    }
  }
  const worst = [...allFrames].sort((a, b) => b.gap - a.gap).slice(0, 12).map(f => ({
    at: round((f.t - start) / 1000, 2), phase: f.phase, raw: f.raw, gap: round(f.gap), cpu: round(f.cpu), tick: round(f.tick), render: round(f.render),
    newPrograms: f.newPrograms, newTextures: f.newTextures, newGeometries: f.newGeometries,
    glLink: round(f.glLink), glStatus: round(f.glStatus), glTex: round(f.glTex), glBuf: round(f.glBuf), dc: f.dc, tri: f.tri,
    newProgramNames: f.newProgramNames, newProgramIds: f.newProgramIds
  }));
  return {
    startOffset: round((f0 - start) / 1000, 2),
    startSyncMs: startSync == null ? undefined : round(startSync, 1),
    totalSeconds: round((f1 - f0) / 1000, 2),
    overall: summarizeFrames(allFrames),
    phases,
    timeline,
    programOwners,
    worstFrames: worst,
    longTasks: attributed.slice(0, 25),
    longTaskCount: relevantLong.length,
    topLoaf: loafTop,
    gc: { count: gcEvents.length, ms: round(gcEvents.reduce((s, g) => s + g.ms, 0), 1),
      top: gcEvents.sort((a, b) => b.ms - a.ms).slice(0, 10), traceAvailable },
    audioDecode: { count: audio.decodeCount, ms: round(audio.decodeMs, 1) },
    marks: marks.map(([phase, t, raw]) => ({ phase, raw: raw ?? phase, at: round((t - start) / 1000, 2) })),
    snapshotAtEnd: snapshot,
    profile: profile ? topFunctions(profile, 25) : null
  };
}

async function clickGate(page, id) {
  const gate = JSON.parse(await page.evaluate(`(() => { const r = document.getElementById('${id}').getBoundingClientRect();
    return JSON.stringify({ x: r.left + r.width / 2, y: r.top + r.height / 2 }); })()`));
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased'])
    await page.send('Input.dispatchMouseEvent', { type, ...gate, button: 'left', clickCount: 1 });
}

const server = await serveDist(DIST, 0);
const port = 9600 + Math.floor(Math.random() * 300);
const browser = await launchChromium(port, { gpu: process.env.GPU ?? 'gl', width: 1600, height: 800 });
const results = { label: LABEL, throttle: THROTTLE, gpu: process.env.GPU ?? 'gl', startedAt: new Date().toISOString(), scenarios: {} };
let failed = false;

async function runScenario(name) {
  const isOpening = name === 'opening';
  const page = await openPage(port, 'about:blank', {
    preload: PRELOAD,
    onLog: text => { if (/^EXCEPTION|error|falha|encontro|salão|Failed|missing|precompile|\[warm\]|\[openwarm\]/i.test(text)) console.log(`[${name}]`, text.slice(0, 500)); }
  });
  const ev = expression => page.evaluate(expression);
  let traceEvents = [];
  page.on(message => { if (message.method === 'Tracing.dataCollected') traceEvents.push(...message.params.value); });
  try {
    if (isOpening) {
      await page.send('Page.navigate', { url: `${server.url}?openingQA&xremu=1&v=${Date.now()}` });
      await page.waitFor(`document.getElementById('loading')?.hidden === true && !!window.__wde?.openingShots?.credits && !!window.__xrDevice`, 240000, 'ready');
      await page.waitFor(`window.__wde.openingShots.credits.ready === true`, 30000, 'credits');
      await sleep(SETTLE);
      await ev(INSTRUMENT);
      if (THROTTLE > 1) await page.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
      if (PROFILE) { await page.send('Profiler.enable'); await page.send('Profiler.setSamplingInterval', { interval: 250 }); }
      await page.send('Tracing.start', { traceConfig: { includedCategories: ['v8.gc', 'devtools.timeline', 'blink.user_timing', 'v8'], transferMode: 'ReportEvents' } });
      await ev(`__perf.reset('opening')`);
      let profileStart = 0;
      if (PROFILE) { await page.send('Profiler.start'); profileStart = Number(await ev('performance.now()')); }
      await clickGate(page, 'opening-begin-vr');
      await sleep(10000);
      const profile = PROFILE ? (await page.send('Profiler.stop')).profile : null;
      const done = new Promise(r => page.on(m => { if (m.method === 'Tracing.tracingComplete') r(); }));
      await page.send('Tracing.end'); await done;
      if (THROTTLE > 1) await page.send('Emulation.setCPUThrottlingRate', { rate: 1 });
      const raw = JSON.parse(await ev(`(() => { __perf.stop(); const s = __perf.snapshotInfo(); return JSON.stringify({
        frames: __perf.frames, marks: __perf.marks, start: __perf.start, end: __perf.end, snapshot: s,
        longTasks: window.__longTasks, loaf: window.__loaf, audio: window.__audioDecode, timeOrigin: performance.timeOrigin }); })()`));
      raw.programOwners = await programOwners(ev, raw.frames);
      return finishScenario(raw, profile, traceEvents, profileStart);
    }

    // Date scenarios: bedroom without opening, enter VR, settle, then trigger.
    const log = msg => console.log(`  [${name}] ${msg}`);
    log('navigate');
    await page.send('Page.navigate', { url: `${server.url}?xremu=1&perf&opening=off&v=${Date.now()}` });
    await page.waitFor('!!window.__xrDevice && !!window.__wde?.scene?.renderer', 240000, 'IWER + scene');
    log('scene ready');
    await page.waitFor(`document.getElementById('loading')?.hidden === true`, 240000, 'bedroom loaded');
    log('bedroom loaded');
    await sleep(1500);
    log('clicking enter-vr: ' + await ev(`JSON.stringify({ btn: !!document.getElementById('enter-vr'), hidden: document.getElementById('enter-vr')?.hidden, supported: !!navigator.xr })`));
    await page.send('Runtime.evaluate', { expression: `document.getElementById('enter-vr')?.click(); true`, userGesture: true, returnByValue: true });
    log('clicked enter-vr');
    await page.waitFor('!!__wde.scene.xrSession', 30000, 'immersive session');
    log('immersive session');
    await ev(`(() => { try { __wde.menu.close?.() ?? __wde.menu.hide?.(); } catch {} return true; })()`);
    await sleep(SETTLE);
    log('settled');

    let profileStart = 0;
    if (name === 'return') {
      await ev(INSTRUMENT);
      const barPayload = JSON.stringify({ schemaVersion: 1, phase: 'exit', avatarGender: 'male', preference: 'all',
        matchId: VENUES.bar, substance: 'none' });
      await ev(`__wde.date.start(${barPayload}); true`);
      await page.waitFor(`Boolean(__wde.date.active()) && !__wde.date.starting()`, 180000, 'return date active');
      await sleep(1200);
      if (THROTTLE > 1) await page.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
      if (PROFILE) { await page.send('Profiler.enable'); await page.send('Profiler.setSamplingInterval', { interval: 250 }); }
      await page.send('Tracing.start', { traceConfig: { includedCategories: ['v8.gc', 'devtools.timeline', 'blink.user_timing', 'v8'], transferMode: 'ReportEvents' } });
      await ev(`__perf.reset('return')`);
      if (PROFILE) { await page.send('Profiler.start'); profileStart = Number(await ev('performance.now()')); }
      await ev(`(() => { const t = performance.now(); __wde.date.restart(); window.__startSync = performance.now() - t; return true; })()`);
      await page.waitFor(`!__wde.date.active() && !__wde.date.starting()`, 60000, 'bedroom after date');
      await sleep(1200);
      const profile = PROFILE ? (await page.send('Profiler.stop')).profile : null;
      const done = new Promise(r => page.on(m => { if (m.method === 'Tracing.tracingComplete') r(); }));
      await page.send('Tracing.end'); await done;
      if (THROTTLE > 1) await page.send('Emulation.setCPUThrottlingRate', { rate: 1 });
      const raw = JSON.parse(await ev(`(() => { __perf.stop(); const s = __perf.snapshotInfo(); return JSON.stringify({
        frames: __perf.frames, marks: __perf.marks, start: __perf.start, end: __perf.end, snapshot: s,
        startSync: window.__startSync, longTasks: window.__longTasks, loaf: window.__loaf, audio: window.__audioDecode, timeOrigin: performance.timeOrigin }); })()`));
      raw.programOwners = await programOwners(ev, raw.frames);
      return finishScenario(raw, profile, traceEvents, profileStart);
    } else if (name === 'wedding') {
      await ev(INSTRUMENT);
    } else {
      await ev(INSTRUMENT);
      const payload = v => JSON.stringify({ schemaVersion: 1, phase: 'exit', avatarGender: 'male', preference: 'all',
        matchId: VENUES[v] ?? v, substance: 'none' });
      const venueName = name.replace('-again', '');
      if (THROTTLE > 1) await page.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
      if (PROFILE) { await page.send('Profiler.enable'); await page.send('Profiler.setSamplingInterval', { interval: 250 }); }
      await page.send('Tracing.start', { traceConfig: { includedCategories: ['v8.gc', 'devtools.timeline', 'blink.user_timing', 'v8'], transferMode: 'ReportEvents' } });
      // For bar-again: start bar normally first, return to bedroom, then measure the second entry.
      if (name.endsWith('-again')) {
        await ev(`__wde.date.start(${payload(venueName)}); true`);
        await page.waitFor(`Boolean(__wde.date.active()) && !__wde.date.starting()`, 120000, 'first date active');
        await sleep(1000);
        await ev(`__wde.date.restart(); true`);
        await page.waitFor(`!__wde.date.active() && !__wde.date.starting()`, 60000, 'back in bedroom');
        await sleep(1500);
        traceEvents = [];
      }
      await ev(`__perf.reset(${JSON.stringify(name)})`);
      if (PROFILE) { await page.send('Profiler.start'); profileStart = Number(await ev('performance.now()')); }
      await ev(`(() => { const t = performance.now(); __wde.date.start(${payload(venueName)}); window.__startSync = performance.now() - t; return true; })()`);
    }

    if (name === 'wedding') {
      if (THROTTLE > 1) await page.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
      if (PROFILE) { await page.send('Profiler.enable'); await page.send('Profiler.setSamplingInterval', { interval: 250 }); }
      await page.send('Tracing.start', { traceConfig: { includedCategories: ['v8.gc', 'devtools.timeline', 'blink.user_timing', 'v8'], transferMode: 'ReportEvents' } });
      await ev(`__perf.reset('wedding')`);
      if (PROFILE) { await page.send('Profiler.start'); profileStart = Number(await ev('performance.now()')); }
      await ev(`__wde.date.previewWedding('luiza', 'male'); true`);
    }

    const activeExpr = name === 'wedding'
      ? `Boolean(__wde.date.active()) && __wde.date.active().kind === 'wedding' && !__wde.date.starting()`
      : `Boolean(__wde.date.active()) && !__wde.date.starting()`;
    log('started, waiting visible');
    await page.waitFor(activeExpr, 180000, `${name} visible`).catch(async error => {
      console.log('  debugState at timeout:', await ev('JSON.stringify(__wde.date.debugState())').catch(() => 'n/a'));
      throw error;
    });
    log('visible, waiting 5s');
    await sleep(5000);
    log('stopping profile/trace');
    const profile = PROFILE ? (await page.send('Profiler.stop')).profile : null;
    const done = new Promise(r => page.on(m => { if (m.method === 'Tracing.tracingComplete') r(); }));
    await page.send('Tracing.end'); await done;
    log('trace done');
    if (THROTTLE > 1) await page.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    const raw = JSON.parse(await ev(`(() => { __perf.stop(); const s = __perf.snapshotInfo(); return JSON.stringify({
      frames: __perf.frames, marks: __perf.marks, start: __perf.start, end: __perf.end, snapshot: s,
      startSync: window.__startSync, longTasks: window.__longTasks, loaf: window.__loaf, audio: window.__audioDecode, timeOrigin: performance.timeOrigin }); })()`));
    raw.programOwners = await programOwners(ev, raw.frames);
    return finishScenario(raw, profile, traceEvents, profileStart);
  } finally {
    await page.close().catch(() => {});
  }
}

function finishScenario(raw, profile, traceEvents, profileStart = 0) {
  const gc = traceEvents.filter(e => e.ph === 'X' && /^(MinorGC|MajorGC)$/.test(e.name))
    .map(e => ({ ts: e.ts, kind: e.name, ms: round(e.dur / 1000, 2) }));
  return summarizeScenario(raw, profile, gc, traceEvents.length > 0, profileStart);
}

function printScenario(name, s) {
  const pad = (v, n) => String(v).padEnd(n);
  const fmt = x => `${round(x.p50, 1)}/${round(x.p95, 1)}/${round(x.max, 1)}`;
  console.log(`\n== ${name}: ${s.totalSeconds}s, ${s.overall.frames} frames | gap p50/p95/max ${fmt(s.overall.gapMs)} ms | >50ms ${s.overall.gapOver50} | >100ms ${s.overall.gapOver100} | cpu max ${round(s.overall.cpuMs.max, 1)} | +prog ${s.overall.newPrograms} +tex ${s.overall.newTextures} +geo ${s.overall.newGeometries} | gc ${s.gc.ms} ms (${s.gc.count})`);
  console.log(pad('phase', 28) + pad('frames', 7) + pad('sec', 6) + pad('gap p50/95/max', 24) + pad('>50', 5) + pad('>100', 5) + pad('cpu max', 8) + pad('+prog', 6) + pad('+tex', 6) + pad('+geo', 6) + pad('glLink', 7) + pad('glTex', 7) + pad('glBuf', 7) + pad('LT', 4) + pad('gc', 6));
  for (const [phase, p] of Object.entries(s.phases)) {
    console.log(pad(phase, 28) + pad(p.frames, 7) + pad(p.seconds, 6) + pad(`${round(p.gapMs.p50, 1)}/${round(p.gapMs.p95, 1)}/${round(p.gapMs.max, 1)}`, 24) +
      pad(p.gapOver50, 5) + pad(p.gapOver100, 5) + pad(round(p.cpuMs.max, 1), 8) + pad(p.newPrograms, 6) + pad(p.newTextures, 6) + pad(p.newGeometries, 6) +
      pad(p.glMs.link, 7) + pad(p.glMs.tex, 7) + pad(p.glMs.buf, 7) + pad(p.longTasks, 4) + pad(p.gcMs, 6));
  }
  if (s.longTasks.length) {
    console.log('top long tasks:');
    for (const l of s.longTasks.slice(0, 8)) {
      console.log(`  +${l.startOffset}s ${l.dur}ms [${l.phase}] ${l.causes.join('+') || '-'} (+prog ${l.newPrograms} +tex ${l.newTextures} +geo ${l.newGeometries} glLink ${l.glLink} glTex ${l.glTex} glBuf ${l.glBuf})`);
      if (l.profile?.self?.length) console.log(`      ${l.profile.self.join(' | ')}`);
    }
  }
  if (s.profile) console.log('top self: ' + s.profile.self.slice(0, 8).map(f => `${f.name} ${f.ms}ms`).join(' | '));
  if (s.profile) console.log('top incl: ' + s.profile.inclusive.slice(0, 10).map(f => `${f.name} ${f.ms}ms`).join(' | '));
  console.log('worst: ' + s.worstFrames.slice(0, 4).map(f => `+${f.at}s ${f.phase} gap=${f.gap} cpu=${f.cpu} render=${f.render} +prog=${f.newPrograms} +tex=${f.newTextures} +geo=${f.newGeometries} glLink=${f.glLink} glTex=${f.glTex} glBuf=${f.glBuf}`).join(' || '));
}

try {
  for (const name of SCENARIOS) {
    console.log(`\n--- scenario ${name} ---`);
    try {
      const s = await runScenario(name);
      results.scenarios[name] = s;
      printScenario(name, s);
    } catch (error) {
      failed = true;
      results.scenarios[name] = { error: String(error?.stack ?? error).slice(0, 1500) };
      console.error(`FAILED ${name}:`, error.stack ?? error.message);
    }
  }
  writeFileSync(join(OUT, `${LABEL}.json`), JSON.stringify(results, null, 2));
  console.log(`\nwrote ${join(OUT, `${LABEL}.json`)}`);
} finally {
  browser.close();
  server.close();
  await sleep(100);
}
if (failed) process.exitCode = 1;
