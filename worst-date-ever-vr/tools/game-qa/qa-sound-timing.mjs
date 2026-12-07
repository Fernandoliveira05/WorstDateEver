#!/usr/bin/env node
// Sound-timing QA: measure event -> AudioBufferSourceNode start latency for the
// interaction sounds on the real production build.
//
// Boots the bedroom, unlocks the Web Audio context, installs the interaction
// audio graph, then wraps `AudioBufferSourceNode#start` / `OscillatorNode#start`
// and the physics event bus. Real physics interactions (impact, break,
// grab/release) plus the remaining sound categories driven through the real
// event bus (joint latch/end-stop, liquid pour, keyboard touch) each report the
// scheduling lookahead (`when - ctx.currentTime`) and the hardware
// `outputLatency`/`baseLatency`. A sound that schedules far ahead — or whose
// sample still leads with silence (caught by tests/audio-sample-onset.test.mjs)
// — shows up here as a large latency.
//
//   npm run build
//   node tools/game-qa/qa-sound-timing.mjs
//
// Set WDE_QA_BASE_URL to reuse an already-running `vite preview`.

import { runScenario } from './lib/runtime-harness.mjs';
import { installPageApi } from './lib/runtime-page-api.mjs';

const installSoundTiming = String.raw`
(() => {
  if (window.__soundTiming) return true;
  const rec = { sources: [], events: [], contextState: null };
  const AC = window.AudioContext || window.webkitAudioContext;
  const startOrig = {};
  if (AC && AudioBufferSourceNode) {
    startOrig.source = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (when) {
      const ctx = this.context;
      rec.contextState = ctx && ctx.state;
      rec.sources.push({
        kind: 'source',
        when: typeof when === 'number' ? when : (ctx ? ctx.currentTime : 0),
        now: ctx ? ctx.currentTime : 0,
        outputLatencyMs: ctx && Number.isFinite(ctx.outputLatency) ? ctx.outputLatency * 1000 : null,
        baseLatencyMs: ctx && Number.isFinite(ctx.baseLatency) ? ctx.baseLatency * 1000 : null,
        loop: Boolean(this.loop),
        perf: performance.now()
      });
      return arguments.length ? startOrig.source.apply(this, arguments) : startOrig.source.call(this);
    };
  }
  if (window.OscillatorNode) {
    startOrig.osc = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (when) {
      const ctx = this.context;
      rec.sources.push({
        kind: 'osc',
        when: typeof when === 'number' ? when : (ctx ? ctx.currentTime : 0),
        now: ctx ? ctx.currentTime : 0,
        outputLatencyMs: ctx && Number.isFinite(ctx.outputLatency) ? ctx.outputLatency * 1000 : null,
        baseLatencyMs: ctx && Number.isFinite(ctx.baseLatency) ? ctx.baseLatency * 1000 : null,
        loop: false,
        perf: performance.now()
      });
      return arguments.length ? startOrig.osc.apply(this, arguments) : startOrig.osc.call(this);
    };
  }
  const bedroom = document.querySelector('a-scene').components['wde-bedroom'].bedroom;
  const bus = bedroom.scenePhysics.events;
  const emitOrig = bus.emit.bind(bus);
  bus.emit = function (type, detail) {
    const ctx = window.__wdeInteractionAudio?.runtime?.context ?? null;
    rec.events.push({ type, perf: performance.now(), ctx: ctx ? ctx.currentTime : null });
    return emitOrig(type, detail);
  };
  rec.reset = () => { rec.sources.length = 0; rec.events.length = 0; };
  rec.unlock = () => { document.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); return true; };
  window.__soundTiming = rec;
  return true;
})()
`;

await runScenario('sound-timing', async ({ evaluate }) => {
  await evaluate(installPageApi);
  await evaluate(installSoundTiming);

  const installed = await evaluate(`(async () => {
    const q = window.__qa;
    window.__soundTiming.unlock();
    for (let i = 0; i < 6; i++) q.bedroom.tick(1 / 72);
    await new Promise(resolve => setTimeout(resolve, 1200)); // sample preload
    for (let i = 0; i < 3; i++) q.bedroom.tick(1 / 72);
    const ctrl = window.__wdeInteractionAudio;
    return {
      audio: Boolean(ctrl),
      context: ctrl?.runtime?.context?.state ?? null,
      baseLatencyMs: ctrl?.runtime?.context?.baseLatency ? +(ctrl.runtime.context.baseLatency * 1000).toFixed(1) : null,
      outputLatencyMs: ctrl?.runtime?.context?.outputLatency ? +(ctrl.runtime.context.outputLatency * 1000).toFixed(1) : null
    };
  })()`, { awaitPromise: true });

  const scenarios = await evaluate(`(() => {
    const q = window.__qa;
    const THREE = q.THREE;
    const rec = window.__soundTiming;
    const bus = q.physics.events;
    const out = {};

    const snapshot = (label) => {
      const sources = rec.sources.map(s => ({
        kind: s.kind,
        lookaheadMs: +((s.when - s.now) * 1000).toFixed(2),
        outputLatencyMs: s.outputLatencyMs == null ? null : +s.outputLatencyMs.toFixed(1),
        loop: s.loop
      }));
      const lookaheads = sources.map(s => s.lookaheadMs);
      out[label] = {
        events: rec.events.map(e => e.type),
        sourceCount: sources.length,
        onsetMs: sources.length ? +Math.min(...lookaheads).toFixed(2) : null,
        spreadMs: sources.length > 1 ? +Math.max(...lookaheads).toFixed(2) : null,
        outputLatencyMs: sources[0]?.outputLatencyMs ?? null,
        sources
      };
      rec.reset();
    };

    // --- real physics: impact (ball dropped onto the desk) ---
    const ball = q.prop('wde_57');
    q.place(ball, q.v3(1.0, 1.2, 2.6));
    rec.reset();
    for (let i = 0; i < 70; i++) q.tick(1);
    snapshot('impact-ball');

    // --- real physics: break (ceramic mug dropped onto the floor) ---
    const mug = q.prop('wde_78');
    mug.liquid.fillL = mug.profile.modules.LiquidContainer.fillL;
    q.place(mug, q.v3(0, 1.55, 0));
    mug.body.velocity.setZero(); mug.body.angularVelocity.setZero(); mug.body.wakeUp();
    rec.reset();
    for (let i = 0; i < 130 && !q.events('break').some(e => e.objectId === 'wde_78'); i++) q.tick(1);
    snapshot('break-mug');

    // --- real physics: grab then release a ball ---
    const ball2 = q.prop('wde_58');
    q.place(ball2, q.v3(0.9, 0.9, 2.5));
    for (let i = 0; i < 30; i++) q.tick(1);
    rec.reset();
    q.grabMouse(ball2.def.id, ball2, { hand: 'mouse' });
    q.tick(2);
    q.physics.release('mouse', false);
    q.tick(8);
    snapshot('grab-release');

    // --- real bus: hinge end-stop (door/drawer) one-shot ---
    rec.reset();
    bus.emit('joint', { objectId: 'door', kind: 'hinge', value: -1.9, velocity: 1.1,
      limitHit: true, latched: false, material: 'wood', point: q.v3(0, 1, -2) });
    snapshot('joint-end-stop');

    // --- real bus: knob latch click ---
    rec.reset();
    bus.emit('joint', { objectId: 'door-handle', kind: 'knob', value: 0.3, velocity: 0.4,
      latched: true, previousLatched: false, material: 'metal', point: q.v3(0, 1, -2) });
    snapshot('joint-latch');

    // --- real bus: liquid pour ---
    rec.reset();
    bus.emit('liquid', { objectId: 'mug', kind: 'pour', rate: 1.2, fill: 0.6, point: q.v3(0, 1, 0) });
    snapshot('liquid-pour');

    // --- real bus: keyboard key touch ---
    rec.reset();
    bus.emit('touch', { objectId: 'laptop', kind: 'key', material: 'plastic',
      speed: 1.0, point: q.v3(0, 1, 0), position: q.v3(0, 1, 0) });
    snapshot('keyboard-touch');

    return out;
  })()`);

  const result = { checks: {}, detail: { install: installed, scenarios } };

  const labels = ['impact-ball', 'break-mug', 'grab-release', 'joint-end-stop', 'joint-latch', 'liquid-pour', 'keyboard-touch'];
  const latencies = {};
  for (const label of labels) {
    const s = scenarios[label];
    latencies[label] = s?.sourceCount ? s.onsetMs : null;
  }
  result.detail.onsetMs = latencies;

  const measured = Object.entries(latencies).filter(([, value]) => value != null);
  const offenders = measured.filter(([, value]) => value > 14);
  result.checks.schedulingWithinOneFrame = offenders.length === 0;
  result.checks.sourcesWereScheduled = measured.length >= 4;
  result.failedChecks = offenders.map(([label]) => `${label}: ${latencies[label]}ms`);
  result.pass = result.checks.schedulingWithinOneFrame && result.checks.sourcesWereScheduled;
  return result;
});
