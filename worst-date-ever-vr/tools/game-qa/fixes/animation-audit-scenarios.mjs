// Scenario captures for tools/game-qa/fixes/animation-audit.mjs.
// Events, dog-poop, bird heist, arrival/seat transition, wedding (+horse),
// opening cinematic, procedural gestures and player hand poses.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';

const EPS = 1e-4;

const cloneTimes = (duration, minFrames = 10, fps = 5) => {
  const d = Math.max(.05, duration);
  const n = Math.max(minFrames, Math.ceil(d * fps) + 1);
  const out = [];
  for (let i = 0; i < n; i++) out.push(+Math.min(d - EPS, d * i / (n - 1)).toFixed(3));
  return out;
};

const OPEN_ORDER = ['CITY_ESTABLISHING', 'BIRD_FOLLOW', 'BIRD_POV_TRANSITION', 'CITY_DESCENT',
  'HOUSE_APPROACH', 'BRAKING', 'WINDOW_LANDING', 'LOOKING_INSIDE', 'WINDOW_ENTRY', 'BED_REVEAL',
  'PHONE_FOCUS', 'FIRST_PHONE_RING'];
function openingStateAt(durations, t) {
  let left = t;
  for (const state of OPEN_ORDER) {
    const d = durations[state] ?? 0;
    if (left < d) return { state, clock: +left.toFixed(3) };
    left -= d;
  }
  const last = OPEN_ORDER.at(-1);
  return { state: last, clock: +(durations[last] ?? 0 - 1e-3).toFixed(3) };
}

async function saveSingleScenario({ dir, phase, frames, buildSheet, label, onFrames }) {
  await mkdir(dir, { recursive: true });
  if (onFrames) await onFrames();
  for (let i = 0; i < frames.length; i++) {
    await writeFile(join(dir, `${phase}-${String(i).padStart(2, '0')}-eye.png`), frames[i].eye);
    if (frames[i].close) await writeFile(join(dir, `${phase}-${String(i).padStart(2, '0')}-close.png`), frames[i].close);
  }
  const sheetBytes = await buildSheet({ frames, dir, phaseName: phase });
  console.log(`[scenario] ${label}: ${frames.length} frames, sheet ${Math.round(sheetBytes / 1024)}KB`);
}

async function captureFrames(page, { times, pose, eyeTarget, closeAim, cropEyePNG, settle }) {
  const frames = [];
  for (const t of times) {
    const state = JSON.parse(await page.evaluate(pose(t)));
    if (state.error) throw new Error(state.error);
    const eyeTargetPos = typeof eyeTarget === 'function' ? eyeTarget(state) : state.center;
    await page.evaluate(`(() => { const a = window.__audit; a.aim(a.cam0, ${JSON.stringify(eyeTargetPos)}); return true; })()`);
    await settle(page);
    const eye = await cropEyePNG(await page.screenshot());
    let close;
    if (closeAim) {
      const aim = await page.evaluate(closeAim(state));
      await page.evaluate(`(() => { const a = window.__audit; a.aim(${JSON.stringify(aim.cam)}, ${JSON.stringify(aim.target)}); return true; })()`);
      await settle(page);
      close = await cropEyePNG(await page.screenshot());
    }
    frames.push({ time: t, eye, close });
  }
  return frames;
}

// ---------------------------------------------------------------------------
export async function runScenarios(ctx) {
  const { page, server, framesRoot, phase, openVenue, cropEyePNG, buildSheet, settle, sleep, DT,
    metrics, writeMetrics, venueFilter, charFilter, scenarioFilter } = ctx;
  const scRoot = join(framesRoot, 'scenarios');
  const want = name => !scenarioFilter?.length || scenarioFilter.includes(name);
  const wantVenue = v => !venueFilter.length || venueFilter.includes(v);

  // --- 1. Procedural gestures on Cowgirl (shared npc-animation.js library) ---
  if (want('gestures') && wantVenue('bar')) {
    const info = await openVenue(page, server, 'bar');
    const date = info.actors.find(a => a.key === 'cowgirl');
    if (date) {
      const kinds = ['nod', 'laugh', 'startle', 'look_away', 'wave', 'sip', 'eat', 'shrug', 'reach', 'clap', 'impact'];
      for (const kind of kinds) {
        const times = cloneTimes(1.5, 10, 5);
        const mid = JSON.parse(await page.evaluate(
          `window.__audit.poseClip(${date.index}, 'Idle', ${times[2]}, {"seat":true,"gesture":${JSON.stringify(kind)},"age":${times[2]},"amount":1,"dir":${kind === 'impact' ? 1 : 0}})`));
        const close = await page.evaluate(`window.__audit.pickClose(${date.index}, ${JSON.stringify(mid.center)})`);
        const frames = await captureFrames(page, {
          times,
          pose: t => `window.__audit.poseClip(${date.index}, 'Idle', ${t}, {"seat":true,"gesture":${JSON.stringify(kind)},"age":${t},"amount":1,"dir":${kind === 'impact' ? 1 : 0}})`,
          eyeTarget: st => st.center,
          closeAim: () => `({ cam: ${JSON.stringify(close.cam)}, target: ${JSON.stringify(close.target)} })`,
          cropEyePNG, settle
        });
        const dir = join(scRoot, `gesture-${kind}`);
        await saveSingleScenario({ dir, phase, frames, buildSheet, label: `gesture-${kind}` });
        metrics[`scenarios/gesture-${kind}`] = { character: 'cowgirl', clip: `gesture-${kind}`, source: 'procedural',
          phase, times, frames: frames.length, sheet: `${phase}-sheet.jpg` };
      }
      // Dance overlay (minigame) on the same date.
      const times = cloneTimes(1.5, 10, 5);
      const mid = JSON.parse(await page.evaluate(
        `window.__audit.poseClip(${date.index}, 'Idle', ${times[2]}, {"seat":true,"dance":true,"age":${times[2]},"amount":.9})`));
      const close = await page.evaluate(`window.__audit.pickClose(${date.index}, ${JSON.stringify(mid.center)})`);
      const frames = await captureFrames(page, {
        times,
        pose: t => `window.__audit.poseClip(${date.index}, 'Idle', ${t}, {"seat":true,"dance":true,"age":${t},"amount":.9})`,
        eyeTarget: st => st.center,
        closeAim: () => `({ cam: ${JSON.stringify(close.cam)}, target: ${JSON.stringify(close.target)} })`,
        cropEyePNG, settle
      });
      await saveSingleScenario({ dir: join(scRoot, 'gesture-dance'), phase, frames, buildSheet, label: 'gesture-dance' });
      metrics['scenarios/gesture-dance'] = { character: 'cowgirl', clip: 'gesture-dance', source: 'procedural',
        phase, times, frames: frames.length, sheet: `${phase}-sheet.jpg` };
    }
  }

  // --- 2. Arrival / seating transition (bar and picnic) ---
  for (const venue of ['bar', 'picnic']) {
    if (!want('arrival') || !wantVenue(venue)) continue;
    const info = await openArrival(page, server, venue, sleep, DT, openVenue);
    if (!info) continue;
    const times = [];
    for (let t = 0; t <= 9.01; t += .6) times.push(+t.toFixed(2));
    const totalSeconds = 9;
    const steps = Math.round(totalSeconds / DT);
    // Pre-step and capture in one page-side loop handing screenshots is not
    // possible; tick incrementally between screenshots.
    const frames = [];
    let elapsed = 0;
    let startTime = await page.evaluate(`window.__wde.date.getView().time`);
    for (const t of times) {
      while (elapsed < t - 1e-6) {
        const chunk = Math.min(Math.round(.1 / DT), Math.round((t - elapsed) / DT));
        if (chunk <= 0) break;
        await page.evaluate(`(() => { const w = window.__wde, d = w.date; for (let i = 0; i < ${chunk}; i++) d.tick(${DT}); return true; })()`);
        elapsed += chunk * DT;
      }
      const target = JSON.parse(await page.evaluate(`(() => {
        const w = window.__wde, active = w.date.active(), qa = active?.animationQA?.();
        const rec = qa?.date; const T = AFRAME.THREE;
        const head = rec?.bones?.Head?.getWorldPosition(new T.Vector3());
        const chest = rec?.bones?.Chest?.getWorldPosition(new T.Vector3());
        const c = chest && head ? chest.clone().lerp(head, .55) : (head ?? new T.Vector3(0, 1, -1));
        return JSON.stringify({ center: c.toArray(), phase: w.date.getView()?.session?.phase, pos: rec?.actor?.position?.toArray() });
      })()`));
      await page.evaluate(`(() => { const a = window.__audit; a.aim(a.cam0, ${JSON.stringify(target.center)}); return true; })()`);
      await settle(page);
      const eye = await cropEyePNG(await page.screenshot());
      // Fixed close camera looking at the table/seat area from the side
      const closeCam = venue === 'bar' ? [1.15, 1.2, -0.1] : [1.1, 1.0, 0.35];
      const closeTarget = venue === 'bar' ? [0, 0.75, -0.75] : [0, 0.45, -0.66];
      await page.evaluate(`(() => { const a = window.__audit; a.aim(${JSON.stringify(closeCam)}, ${JSON.stringify(closeTarget)}); return true; })()`);
      await settle(page);
      const close = await cropEyePNG(await page.screenshot());
      frames.push({ time: t, eye, close });
    }
    await saveSingleScenario({ dir: join(scRoot, `arrival-${venue}`), phase, frames, buildSheet, label: `arrival-${venue}` });
    metrics[`scenarios/arrival-${venue}`] = { character: 'date', clip: `arrival-${venue}`, source: 'runtime',
      phase, times, frames: frames.length, sheet: `${phase}-sheet.jpg` };
    await page.evaluate('window.__audit?.restoreStaged?.(); true');
  }

  // --- 3. Event causes (key events per venue; fresh page per event) ---
  const eventMatrix = {
    bar: ['water_spill', 'loud_guest', 'awkward_friend'],
    sushi: ['wrong_order', 'water_spill'],
    bistro: ['wrong_order', 'bathroom_mishap'],
    picnic: ['water_spill', 'awkward_friend']
  };
  const eventOnly = (scenarioFilter ?? []).filter(x => x.startsWith('event-')).map(x => x.slice(6));
  for (const [venue, ids] of Object.entries(eventMatrix)) {
    if (!(want('events') || eventOnly.length) || !wantVenue(venue)) continue;
    for (const eventId of ids) {
      if (eventOnly.length && !eventOnly.some(x => x === eventId || x === `${venue}-${eventId}`)) continue;
      const info = await openVenue(page, server, venue);
      const started = await page.evaluate(`(() => { const eq = __wde.date.active().eventQA(); return eq.start(${JSON.stringify(eventId)}); })()`);
      if (!started) { console.log(`[scenario] ${venue}/${eventId}: could not start`); continue; }
      const times = [0, .5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6, 7];
      const frames = [];
      let elapsed = 0;
      for (const t of times) {
        while (elapsed < t - 1e-6) {
          const chunk = Math.min(Math.round(.1 / DT), Math.round((t - elapsed) / DT));
          if (chunk <= 0) break;
          await page.evaluate(`(() => { const d = __wde.date; for (let i = 0; i < ${chunk}; i++) d.tick(${DT}); return true; })()`);
          elapsed += chunk * DT;
        }
        const target = JSON.parse(await page.evaluate(`(() => {
          const T = AFRAME.THREE, active = __wde.date.active();
          const eq = active.eventQA(); const s = eq.state();
          const date = s.actors.find(a => a.name === 'date');
          const causeName = s.event?.causeActor === 'waiter' ? 'waiter' : s.event?.causeActor === 'visitor' ? 'visitor' : 'diner';
          const cause = s.actors.find(a => a.name === causeName && a.visible);
          const dateHead = date?.head ? new T.Vector3(...date.head) : new T.Vector3(0, 1, -0.8);
          let target = dateHead.clone().add(new T.Vector3(0, -.28, 0));
          if (cause?.head) {
            const ph = new T.Vector3(...cause.head);
            target.lerp(ph.add(new T.Vector3(0, -.35, 0)), .55);
          } else if (s.event?.propId && s.props[s.event.propId]) {
            const p = s.props[s.event.propId].position;
            target.lerp(new T.Vector3(p[0], p[1] + .05, p[2]), .4);
          }
          return JSON.stringify({ target: target.toArray() });
        })()`));
        await page.evaluate(`(() => { const a = window.__audit; a.aim(a.cam0, ${JSON.stringify(target.target)}); return true; })()`);
        await settle(page);
        const eye = await cropEyePNG(await page.screenshot());
        frames.push({ time: t, eye });
      }
      await saveSingleScenario({ dir: join(scRoot, `event-${venue}-${eventId}`), phase, frames, buildSheet,
        label: `event-${venue}-${eventId}` });
      metrics[`scenarios/event-${venue}-${eventId}`] = { character: 'event', clip: `${venue}/${eventId}`,
        source: 'runtime', phase, times, frames: frames.length, sheet: `${phase}-sheet.jpg` };
    }
  }

  // --- 4. Dog poop sequence (picnic) ---
  if (want('dog') && wantVenue('picnic')) {
    const info = await openVenue(page, server, 'picnic');
    const times = [0, .4, .8, 1.2, 1.6, 2, 2.4, 2.8, 3.2, 3.6, 4, 4.5, 5];
    let elapsed = 0;
    const frames = [];
    for (const t of times) {
      const steps = Math.max(0, Math.round((t - elapsed) / DT));
      await page.evaluate(`(() => {
        const active = __wde.date.active(), qa = active.dogEventQA();
        for (let i = 0; i < ${steps}; i++) {
          qa.force(${elapsed} + i * ${DT});
          __wde.date.tick(${DT});
        }
        return true;
      })()`);
      elapsed += steps * DT;
      const dog = JSON.parse(await page.evaluate(`(() => {
        const T = AFRAME.THREE, active = __wde.date.active();
        const dog = active.dogEventQA().dog();
        const p = dog.actor.position; const box = new T.Box3().setFromObject(dog.actor);
        const c = box.getCenter(new T.Vector3());
        const poop = active.dogEventQA().poop?.();
        return JSON.stringify({ center: [p.x, c.y, p.z], pos: p.toArray(), clip: dog.state.clip,
          poopVisible: Boolean(poop?.mesh?.visible), poop: poop ? [poop.body.position.x, poop.body.position.y, poop.body.position.z] : null });
      })()`));
      const eyeTarget = dog.poopVisible ? dog.poop.map((v, i) => i === 1 ? v + .05 : v) : dog.center;
      await page.evaluate(`(() => { const a = window.__audit; a.aim(a.cam0, ${JSON.stringify(eyeTarget)}); return true; })()`);
      await settle(page);
      const eye = await cropEyePNG(await page.screenshot());
      const dxp = 0 - dog.center[0], dzp = .72 - dog.center[2];
      const Lp = Math.hypot(dxp, dzp) || 1;
      const closeCam = [dog.center[0] + dxp / Lp * 1.5 - dzp / Lp * .45, dog.center[1] + .45,
        dog.center[2] + dzp / Lp * 1.5 + dxp / Lp * .45];
      await page.evaluate(`(() => { const a = window.__audit; a.aim(${JSON.stringify(closeCam)}, ${JSON.stringify(dog.center)}); return true; })()`);
      await settle(page);
      const close = await cropEyePNG(await page.screenshot());
      frames.push({ time: t, eye, close });
    }
    await saveSingleScenario({ dir: join(scRoot, 'dog-poop'), phase, frames, buildSheet, label: 'dog-poop' });
    metrics['scenarios/dog-poop'] = { character: 'dalmatian', clip: 'dog_poop', source: 'runtime', phase,
      times, frames: frames.length, sheet: `${phase}-sheet.jpg` };
  }

  // --- 5. Bird heist + ambient birds (bar) ---
  if (want('birds') && wantVenue('bar')) {
    const info = await openVenue(page, server, 'bar');
    // Ambient birds sheet (three birds on their planters).
    const ambientFrames = [];
    for (const t of [0, 2, 4, 6]) {
      if (t > 0) await page.evaluate(`(() => { const d = __wde.date; for (let i = 0; i < ${Math.round(2 / DT)}; i++) d.tick(${DT}); return true; })()`);
      const bird = JSON.parse(await page.evaluate(`(() => {
        const a = __audit.qa.birdActors?.[0]; if (!a) return 'null';
        const T = AFRAME.THREE; const b = a.object3D;
        const box = new T.Box3().setFromObject(b); const c = box.getCenter(new T.Vector3());
        return JSON.stringify({ center: c.toArray(), pos: b.position.toArray() });
      })()`));
      if (!bird) break;
      const eyeTarget = [0.9, .68, -.55];
      await page.evaluate(`(() => { const a = window.__audit; a.aim(a.cam0, ${JSON.stringify(eyeTarget)}); return true; })()`);
      await settle(page);
      const eye = await cropEyePNG(await page.screenshot());
      const dxb = info.cam[0] - bird.center[0], dzb = info.cam[2] - bird.center[2];
      const Lb = Math.hypot(dxb, dzb) || 1;
      const closeCam = [bird.center[0] + dxb / Lb * .45, bird.center[1] + .10, bird.center[2] + dzb / Lb * .45];
      await page.evaluate(`(() => { const a = window.__audit; a.aim(${JSON.stringify(closeCam)}, ${JSON.stringify(bird.center)}); return true; })()`);
      await settle(page);
      const close = await cropEyePNG(await page.screenshot());
      ambientFrames.push({ time: t, eye, close });
    }
    if (ambientFrames.length) {
      await saveSingleScenario({ dir: join(scRoot, 'birds-ambient'), phase, frames: ambientFrames, buildSheet, label: 'birds-ambient' });
      metrics['scenarios/birds-ambient'] = { character: 'bird', clip: 'ambient', source: 'runtime', phase,
        times: ambientFrames.map(f => f.time), frames: ambientFrames.length, sheet: `${phase}-sheet.jpg` };
    }
    // Heist.
    const started = await page.evaluate(`__wde.date.active().birdHeistQA().start()`);
    if (started) {
      const startTime = await page.evaluate(`__wde.date.getView().time`);
      const relTimes = [0, .6, 1.2, 1.8, 2.4, 3, 3.6, 4.2, 4.8, 5.4, 6, 6.6, 7.2, 8.4, 10, 12, 16.5, 18, 22, 26, 30, 34];
      const frames = [];
      for (const rt of relTimes) {
        const targetTime = startTime + rt;
        const now = await page.evaluate(`__wde.date.getView().time`);
        let steps = Math.max(0, Math.round((targetTime - now) / DT));
        // Tick in chunks so an exception can be located.
        let left = steps;
        while (left > 0) {
          const chunk = Math.min(left, 60);
          await page.evaluate(`(() => { const d = __wde.date; for (let i = 0; i < ${chunk}; i++) d.tick(${DT}); return true; })()`);
          left -= chunk;
        }
        const st = JSON.parse(await page.evaluate(`(() => {
          const w = __wde, active = w.date.active(); const qa = active.birdHeistQA(); const s = qa.state();
          const T = AFRAME.THREE;
          const thief = s.thief?.position ? new T.Vector3(...s.thief.position) : null;
          const bird = active.animationQA?.().birdActors?.[0];
          const pos = thief ?? (bird ? bird.object3D.position.clone() : new T.Vector3(1, .7, -.9));
          return JSON.stringify({ phase: s.phase, thief: pos.toArray(), clip: s.flock?.[0]?.clip ?? null, outcome: s.outcome });
        })()`));
        await page.evaluate(`(() => { const a = window.__audit; a.aim(a.cam0, ${JSON.stringify(st.thief)}); return true; })()`);
        await settle(page);
        const eye = await cropEyePNG(await page.screenshot());
        // Close follow 3/4 camera around the thief.
        const viewDir = [0.30, 0.20, 0.34];
        const closeCam = [st.thief[0] + viewDir[0], st.thief[1] + viewDir[1], st.thief[2] + viewDir[2]];
        await page.evaluate(`(() => { const a = window.__audit; a.aim(${JSON.stringify(closeCam)}, ${JSON.stringify(st.thief)}); return true; })()`);
        await settle(page);
        const close = await cropEyePNG(await page.screenshot());
        frames.push({ time: rt, eye, close });
      }
      await saveSingleScenario({ dir: join(scRoot, 'bird-heist'), phase, frames, buildSheet, label: 'bird-heist' });
      metrics['scenarios/bird-heist'] = { character: 'bird', clip: 'heist', source: 'runtime', phase,
        times: relTimes, frames: frames.length, sheet: `${phase}-sheet.jpg` };
    } else console.log('[scenario] bird heist did not start');
  }

  // --- 6. Wedding (+ horse) for all four partners ---
  if (want('wedding')) {
    for (const matchId of ['luiza', 'bia', 'rafa', 'caio']) {
      const ok = await openWedding(page, server, matchId, sleep, DT);
      if (!ok) { console.log(`[scenario] wedding ${matchId}: could not open`); continue; }
      const times = matchId === 'luiza'
        ? [0, .5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6, 7, 8]
        : [0, 1.5, 3, 5, 7];
      const frames = [];
      let elapsed = 0;
      for (const t of times) {
        const steps = Math.max(0, Math.round((t - elapsed) / DT));
        if (steps) await page.evaluate(`(() => { const s = __wde.date.active(); for (let i = 0; i < ${steps}; i++) s.tick(${DT}); return true; })()`);
        elapsed += steps * DT;
        const target = JSON.parse(await page.evaluate(`(() => {
          const T = AFRAME.THREE, stage = __wde.date.active();
          const qa = stage.animationQA();
          const box = new T.Box3().setFromObject(qa.group);
          // focus on the couple / horse, not the whole altar shell
          const subject = qa.mounted ? (qa.horseModel ?? qa.group) : qa.group.getObjectByName('Match in wedding attire');
          const sb = subject ? new T.Box3().setFromObject(subject) : box;
          const c = sb.getCenter(new T.Vector3());
          const cam = __wde.camera.object3D.getWorldPosition(new T.Vector3());
          return JSON.stringify({ center: c.toArray(), size: sb.getSize(new T.Vector3()).toArray(), cam: cam.toArray() });
        })()`));
        await page.evaluate(`(() => { const a = window.__audit; a.aim(a.cam0, ${JSON.stringify(target.center)}); return true; })()`);
        await settle(page);
        const eye = await cropEyePNG(await page.screenshot());
        // Close side view of the couple/horse from a point between player and subject.
        const c = target.center;
        const dirx = target.cam[0] - c[0], dirz = target.cam[2] - c[2];
        const L = Math.hypot(dirx, dirz) || 1;
        const closeCam = [c[0] + dirx / L * 1.4 + dirz / L * 1.0, Math.max(1.2, c[1] + .45), c[2] + dirz / L * 1.4 - dirx / L * 1.0];
        await page.evaluate(`(() => { const a = window.__audit; a.aim(${JSON.stringify(closeCam)}, ${JSON.stringify(c)}); return true; })()`);
        await settle(page);
        const close = await cropEyePNG(await page.screenshot());
        frames.push({ time: t, eye, close });
      }
      await saveSingleScenario({ dir: join(scRoot, `wedding-${matchId}`), phase, frames, buildSheet, label: `wedding-${matchId}` });
      metrics[`scenarios/wedding-${matchId}`] = { character: matchId, clip: 'wedding', source: 'runtime', phase,
        times, frames: frames.length, sheet: `${phase}-sheet.jpg` };
    }
  }

  // --- 7. Opening cinematic (bird flight, landing, sleeper, wake-up) ---
  if (want('opening')) {
    const ok = await openOpening(page, server, sleep);
    if (ok) {
      const meta = JSON.parse(await page.evaluate(`JSON.stringify({
        durations: __wde.opening.timeline.durations
      })`));
      const total = OPEN_ORDER.reduce((sum, s) => sum + (meta.durations[s] ?? 0), 0);
      const times = [];
      for (let t = 2.4; t < total - .4; t += 2.2) times.push(+t.toFixed(2));
      // Add dense sleep/wake moments.
      for (const extra of [47.2, 49.5, 52.5, 55.5, 60, 66, 70, 72]) if (extra < total) times.push(extra);
      // Explicit XR comfort-dip moments (they must read as a full-screen fade).
      let acc = 0;
      for (const st of OPEN_ORDER) {
        const d = meta.durations[st] ?? 0;
        if (st === 'BIRD_POV_TRANSITION') times.push(+(acc + 4.9).toFixed(2));
        if (st === 'HOUSE_APPROACH') times.push(+(acc + 1.2).toFixed(2));
        acc += d;
      }
      const sorted = [...new Set(times)].filter(t => t < total).sort((a, b) => a - b);
      const frames = [];
      for (const t of sorted) {
        const { state, clock } = openingStateAt(meta.durations, t);
        await page.evaluate(`(() => {
          const o = __wde.opening;
          const target = window.__vrTarget = { state: ${JSON.stringify(state)}, clock: ${clock} };
          if (o.state !== target.state) o.jump(target.state, target.clock);
          // Step the shot/blink logic deterministically at the fixed clock so a
          // state jump's cut blink settles instead of leaving black frames.
          for (let i = 0; i < 24; i++) { o.seek(target.clock); window.__vrOrigTick(1 / 60); }
          return true;
        })()`);
        await sleep(180);
        await settle(page);
        const eye = await cropEyePNG(await page.screenshot());
        frames.push({ time: t, eye });
      }
      await saveSingleScenario({ dir: join(scRoot, 'opening'), phase, frames, buildSheet, label: 'opening' });
      metrics['scenarios/opening'] = { character: 'opening', clip: 'cinematic', source: 'runtime', phase,
        times: sorted, frames: frames.length, sheet: `${phase}-sheet.jpg` };
    } else console.log('[scenario] opening could not start');
  }

  // --- 7b. Runtime check_phone action on the picnic date (datePhone prop) ---
  if (want('phone')) {
    const info = await openVenue(page, server, 'picnic');
    const date = info.actors.find(a => a.key === 'roxo');
    if (date) {
      const t0 = await page.evaluate(`__wde.date.getView().time`);
      await page.evaluate(`(() => {
        const active = __wde.date.active();
        active.reactionQA().dateActions.play('check_phone', { source: 'scripted', at: __wde.date.getView().time });
        return true;
      })()`);
      const times = [0, .2, .4, .6, .8, 1, 1.2, 1.4, 1.6, 1.8, 2, 2.2, 2.4, 2.6, 2.8, 3];
      const frames = [];
      let elapsed = 0;
      let close = null;
      for (const t of times) {
        const steps = Math.max(0, Math.round((t - elapsed) / DT));
        if (steps) await page.evaluate(`(() => { const d = __wde.date; for (let i = 0; i < ${steps}; i++) d.tick(${DT}); return true; })()`);
        elapsed += steps * DT;
        const st = JSON.parse(await page.evaluate(`(() => {
          const T = AFRAME.THREE, rec = __wde.date.active().animationQA().date;
          const h = rec.bones.Head?.getWorldPosition(new T.Vector3());
          const c = rec.bones.Chest?.getWorldPosition(new T.Vector3());
          const centre = c && h ? c.clone().lerp(h, .55) : (h ?? new T.Vector3(0, .75, -.66));
          const phone = __wde.date.active().group.getObjectByName('Date phone');
          return JSON.stringify({ center: centre.toArray(), phoneVisible: Boolean(phone?.visible),
            phone: phone?.visible ? phone.getWorldPosition(new T.Vector3()).toArray() : null });
        })()`));
        if (!close) close = await page.evaluate(`window.__audit.pickClose(${date.index}, ${JSON.stringify(st.center)})`);
        await page.evaluate(`(() => { const a = window.__audit; a.aim(a.cam0, ${JSON.stringify(st.center)}); return true; })()`);
        await settle(page);
        const eye = await cropEyePNG(await page.screenshot());
        await page.evaluate(`(() => { const a = window.__audit; a.aim(${JSON.stringify(close.cam)}, ${JSON.stringify(close.target)}); return true; })()`);
        await settle(page);
        const closeBuf = await cropEyePNG(await page.screenshot());
        frames.push({ time: t, eye, close: closeBuf });
      }
      await saveSingleScenario({ dir: join(scRoot, 'phone-action'), phase, frames, buildSheet, label: 'phone-action' });
      metrics['scenarios/phone-action'] = { character: 'roxo', clip: 'check_phone', source: 'runtime', phase,
        times, frames: frames.length, sheet: `${phase}-sheet.jpg` };
    }
  }

  // --- 8. Player first-person hand poses (open/fist/point/pinch) ---
  if (want('hands')) {
    await openVenue(page, server, 'bar');
    const posesList = [
      { name: 'open', squeeze: 0, trigger: 0 },
      { name: 'fist', squeeze: 1, trigger: 1 },
      { name: 'point', squeeze: 0, trigger: 0, pointing: true },
      { name: 'pinch', squeeze: 1, trigger: 1, preset: 'pinch' }
    ];
    const frames = [];
    let i = 0;
    for (const p of posesList) {
      const data = await page.evaluate(`(() => {
        const T = AFRAME.THREE, w = __wde;
        const a = window.__audit;
        const camP = new T.Vector3(...a.cam0);
        const fwd = new T.Vector3(...a.eyeFwd);
        const right = new T.Vector3(...a.eyeRight);
        const up = new T.Vector3(...a.eyeUp);
        const worldQ = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(right, up, fwd.clone().negate()));
        // Reset the camera to its seat pose before evaluating the next pose.
        __xrDevice.position.set(a.dev0[0], a.dev0[1], a.dev0[2]);
        __xrDevice.quaternion.set(0, 0, 0, 1);
        const mk = (side, sign) => {
          const pos = camP.clone().addScaledVector(fwd, .42).addScaledVector(right, sign * .17)
            .addScaledVector(up, -.13 - (${i} === 2 ? .02 : 0));
          return { position: pos, orientation: worldQ.clone().multiply(new T.Quaternion().setFromEuler(new T.Euler(0, sign * .24, 0, 'YXZ'))),
            squeeze: ${p.squeeze}, trigger: ${p.trigger}, pointing: ${Boolean(p.pointing)}, preset: ${p.preset ? JSON.stringify(p.preset) : 'undefined'} };
        };
        const grips = { left: mk('left', -1), right: mk('right', 1) };
        window.__keepAvatar = true;
        w.avatar.tick(w.camera.object3D, grips, 1/60, true);
        const c = camP.clone().addScaledVector(fwd, .42).addScaledVector(up, -.13);
        return JSON.stringify({ center: c.toArray(), cam: camP.toArray(),
          visibleHands: (() => { let n = 0; w.scene.object3D.traverse(o => { if (o.visible && /First-person hand/.test(o.name ?? '')) n++; }); return n; })() });
      })()`).then(JSON.parse);
      await page.evaluate(`(() => { const a = window.__audit; a.aim(a.cam0, ${JSON.stringify(data.center)}); return true; })()`);
      await settle(page);
      const eye = await cropEyePNG(await page.screenshot());
      await page.evaluate(`(() => { const a = window.__audit; a.aim([${data.center[0] + .55}, ${data.center[1] + .12}, ${data.center[2] + .35}], ${JSON.stringify(data.center)}); return true; })()`);
      await settle(page);
      const close = await cropEyePNG(await page.screenshot());
      frames.push({ time: i, eye, close });
      i++;
    }
    await saveSingleScenario({ dir: join(scRoot, 'hands'), phase, frames: frames.map((f, idx) => ({ ...f, time: idx })), buildSheet, label: 'hands' });
    metrics['scenarios/hands'] = { character: 'player', clip: 'hand-poses', source: 'runtime', phase,
      times: frames.map((_, idx) => idx), frames: frames.length, sheet: `${phase}-sheet.jpg` };
  }

  await writeMetrics?.();
}

// ---------------------------------------------------------------------------
// Festival / wedding helpers
// ---------------------------------------------------------------------------
async function openArrival(page, server, venueKey, sleep, DT, openVenue) {
  const gesture = expression => page.send('Runtime.evaluate', {
    expression, userGesture: true, awaitPromise: true, returnByValue: true
  });
  await page.send('Page.navigate', { url: server.url + `?xremu=1&opening=off&perf&venue=${venueKey}` });
  await page.waitFor('!!window.__xrDevice && !!window.__wde?.scene?.renderer', 240000, 'IWER + scene');
  await page.waitFor('Boolean(window.__wde.date.active())', 240000, 'date active');
  await gesture(`document.getElementById('enter-vr')?.click(); true`);
  await page.waitFor('!!window.__wde.scene.xrSession', 30000, 'immersive session');
  await sleep(600);
  await page.evaluate(`(async () => {
    const { date } = window.__wde;
    window.__wde.menu?.close?.();
    const scene = document.querySelector('a-scene');
    const component = scene.components['wde-bedroom']; if (component) component.tick = function () {};
    for (let i = 0; date.starting() && i < 600; i++) { date.tick(${DT}); await new Promise(r => setTimeout(r, 20)); }
    // Let arrival begin and seat the viewer at the player seat.
    for (let a = 0; a < 3; a++) {
      date.recenter();
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      await new Promise(r => setTimeout(r, 80));
    }
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    return true;
  })()`);
  // Note: main tick's seat/recenter only runs in immersive; install audit.
  const hide = await page.evaluate(`(() => {
    const w = window.__wde;
    if (window.__hudWrap) return true;
    const renderer = w.scene.renderer; const original = renderer.render.bind(renderer);
    renderer.render = (scene, camera) => {
      const hidden = [];
      const hide = node => { if (node && node.visible && !node.isCamera) { hidden.push(node); node.visible = false; } };
      w.scene.object3D.traverseVisible(node => {
        const cc = node.parent === w.scene.camera.parent && node.material?.depthTest === false;
        const fu = node.isMesh && node.material?.depthTest === false;
        if (node.name !== 'Menu 3D' && node.renderOrder < 10000 && !cc && !fu) return;
        hide(node);
      });
      const camRoot = w.camera.object3D; if (camRoot) for (const c of [...camRoot.children]) hide(c);
      const avatar = w.scene.object3D.getObjectByName('Avatar do jogador'); if (avatar) hide(avatar);
      const xr = w.scene.object3D.getObjectByName('XR articulated hands'); if (xr) hide(xr);
      try { return original(scene, camera); } finally { for (const n of hidden) n.visible = true; }
    };
    window.__hudWrap = true; return true;
  })()`);
  void hide;
  const cam = await page.evaluate(`(() => { const T = AFRAME.THREE; const p = __wde.camera.object3D.getWorldPosition(new T.Vector3());
    const q = __wde.camera.object3D.getWorldQuaternion(new T.Quaternion()).clone();
    const rq = __wde.rig.object3D.getWorldQuaternion(new T.Quaternion()).clone();
    const d = __xrDevice.position;
    return JSON.stringify({ cam: p.toArray(), dev: [d.x, d.y, d.z], quat: q.toArray(), rigQuat: rq.toArray() }); })()`).then(JSON.parse);
  await page.evaluate(`(() => { const T = AFRAME.THREE;
    const rigQ = new T.Quaternion().fromArray(${JSON.stringify(cam.rigQuat)});
    const rigQInv = rigQ.clone().invert();
    window.__audit = { cam0: ${JSON.stringify(cam.cam)}, dev0: ${JSON.stringify(cam.dev)}, rigQ, rigQInv,
      aim(camPos, target) {
        const desired = new T.Vector3(camPos[0], camPos[1], camPos[2]);
        const delta = desired.clone().sub(new T.Vector3(this.cam0[0], this.cam0[1], this.cam0[2])).applyQuaternion(this.rigQInv);
        __xrDevice.position.set(this.dev0[0] + delta.x, this.dev0[1] + delta.y, this.dev0[2] + delta.z);
        const m = new T.Matrix4().lookAt(desired, new T.Vector3(target[0], target[1], target[2]), new T.Vector3(0, 1, 0));
        const qDev = this.rigQInv.clone().multiply(new T.Quaternion().setFromRotationMatrix(m));
        __xrDevice.quaternion.set(qDev.x, qDev.y, qDev.z, qDev.w);
      }, restoreStaged(){} };
    return true; })()`);
  return { cam };
}

async function openBedroom(page, server, query, sleep) {
  const gesture = expression => page.send('Runtime.evaluate', {
    expression, userGesture: true, awaitPromise: true, returnByValue: true
  });
  await page.send('Page.navigate', { url: server.url + query });
  await page.waitFor('!!window.__xrDevice && !!window.__wde?.scene?.renderer', 240000, 'IWER + scene');
  await page.waitFor('document.getElementById("loading")?.hidden !== false', 240000, 'loading done').catch(() => {});
  await sleep(1200);
  await gesture(`document.getElementById('enter-vr')?.click(); true`);
  await page.waitFor('!!window.__wde.scene.xrSession', 30000, 'immersive session');
  await sleep(900);
  return gesture;
}

async function openWedding(page, server, matchId, sleep, DT) {
  const gesture = await openBedroom(page, server, '?xremu=1&opening=off&perf', sleep);
  await page.evaluate(`(() => {
    const w = window.__wde;
    const scene = document.querySelector('a-scene');
    const component = scene.components['wde-bedroom']; if (component) component.tick = function () {};
    w.menu?.close?.();
    return true;
  })()`);
  await gesture(`window.__wde.date.previewWedding(${JSON.stringify(matchId)}, 'male')`);
  // Wait for the preview promise to create the cut, then drive date.tick.
  let ready = false;
  for (let i = 0; i < 400; i++) {
    ready = await page.evaluate(`(() => {
      const w = window.__wde, d = w.date;
      d.tick(1/30);
      const st = d.debugState();
      return st && Boolean(st.wedding) && !st.cut;
    })()`);
    if (ready) break;
    await sleep(120);
  }
  if (!ready) return false;
  await page.evaluate(`(async () => {
    const w = window.__wde, d = w.date;
    d.recenter();
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    await new Promise(r => setTimeout(r, 100));
    // Install HUD-free render + audit aim helpers.
    if (!window.__hudWrap) {
      const renderer = w.scene.renderer; const original = renderer.render.bind(renderer);
      renderer.render = (scene, camera) => {
        const hidden = [];
        const hide = node => { if (node && node.visible && !node.isCamera) { hidden.push(node); node.visible = false; } };
        w.scene.object3D.traverseVisible(node => {
          const cc = node.parent === w.scene.camera.parent && node.material?.depthTest === false;
          const fu = node.isMesh && node.material?.depthTest === false;
          if (node.name !== 'Menu 3D' && node.renderOrder < 10000 && !cc && !fu) return;
          hide(node);
        });
        const camRoot = w.camera.object3D;
        if (camRoot) for (const c of [...camRoot.children]) {
          const flat = c.material?.depthTest === false || /hud|veil/i.test(c.name ?? '');
          if (flat) hide(c);
        }
        const avatar = w.scene.object3D.getObjectByName('Avatar do jogador'); if (avatar) hide(avatar);
        try { return original(scene, camera); } finally { for (const n of hidden) n.visible = true; }
      };
      window.__hudWrap = true;
    }
    const T = AFRAME.THREE;
    const cam = w.camera.object3D.getWorldPosition(new T.Vector3());
    const dev = __xrDevice.position;
    const rigQ = w.rig.object3D.getWorldQuaternion(new T.Quaternion());
    const rigQInv = rigQ.clone().invert();
    window.__audit = { cam0: cam.toArray(), dev0: [dev.x, dev.y, dev.z], rigQ, rigQInv,
      aim(camPos, target) {
        const desired = new T.Vector3(camPos[0], camPos[1], camPos[2]);
        const delta = desired.clone().sub(new T.Vector3(this.cam0[0], this.cam0[1], this.cam0[2])).applyQuaternion(this.rigQInv);
        __xrDevice.position.set(this.dev0[0] + delta.x, this.dev0[1] + delta.y, this.dev0[2] + delta.z);
        const m = new T.Matrix4().lookAt(desired, new T.Vector3(target[0], target[1], target[2]), new T.Vector3(0, 1, 0));
        const qDev = this.rigQInv.clone().multiply(new T.Quaternion().setFromRotationMatrix(m));
        __xrDevice.quaternion.set(qDev.x, qDev.y, qDev.z, qDev.w);
      } };
    return true;
  })()`);
  return true;
}

async function openOpening(page, server, sleep) {
  const gesture = expression => page.send('Runtime.evaluate', {
    expression, userGesture: true, awaitPromise: true, returnByValue: true
  });
  await page.send('Page.navigate', { url: server.url + '?openingQA&xremu=1' });
  await page.waitFor(`document.getElementById('loading')?.hidden === true && !!window.__wde?.openingShots?.credits && !!window.__xrDevice`, 240000, 'opening ready');
  await page.waitFor(`window.__wde.openingShots.credits.ready === true`, 30000, 'credits ready');
  await sleep(800);
  const gate = JSON.parse(await page.evaluate(`(() => {
    const el = document.getElementById('opening-begin-vr');
    if (!el || el.hidden) return 'null';
    const r = el.getBoundingClientRect();
    return JSON.stringify({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
  })()`));
  if (!gate) { console.log('[scenario] opening VR start button missing'); return false; }
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased'])
    await page.send('Input.dispatchMouseEvent', { type, ...gate, button: 'left', clickCount: 1 });
  await page.waitFor(`!!window.__wde.scene.xrSession && window.__wde.opening.xrFilm && window.__wde.opening.state === 'CITY_ESTABLISHING'`, 120000, 'xr film');
  await sleep(250);
  // Hide DOM overlays after the gate click; keep the 3D scene clean for review.
  await page.evaluate(`(() => {
    const style = document.createElement('style');
    style.textContent = '#opening-ui,#narrator,#controls,#vr-entry,#loading,.menu-accessibility{display:none!important}';
    document.head.appendChild(style);
    return true;
  })()`);
  await page.evaluate(`(() => {
    const o = window.__wde.opening;
    if (!window.__vrOrigTick) window.__vrOrigTick = o.tick.bind(o);
    window.__vrTarget = { state: 'CITY_ESTABLISHING', clock: 0 };
    o.tick = () => {
      const target = window.__vrTarget;
      if (!target) { window.__vrOrigTick(0); return; }
      if (o.state !== target.state) { o.jump(target.state, target.clock); return; }
      o.seek(target.clock);
      window.__vrOrigTick(1 / 60);
    };
    o.jump('CITY_ESTABLISHING', 0);
    return true;
  })()`);
  await sleep(1200);
  const T = '[0,1.3,0]';
  // Camera world pose at default head; aim helpers operate on xrDevice like venue.
  const cam = await page.evaluate(`(() => { const T = AFRAME.THREE;
    const c = __wde.scene.renderer.xr.getCamera().cameras?.[0] ?? __wde.camera.object3D;
    const p = c.matrixWorld ? new T.Vector3().setFromMatrixPosition(c.matrixWorld) : new T.Vector3();
    const d = __xrDevice.position;
    return JSON.stringify({ cam: p.toArray(), dev: [d.x, d.y, d.z] });
  })()`).then(JSON.parse);
  // The opening cinematic owns the camera, so the VR eye view is just the
  // stereo screenshot at the default tracked head; only HUD DOM is hidden.
  await page.evaluate(`(() => {
    const w = __wde;
    const renderer = w.scene.renderer; if (window.__hudWrap) return true;
    const original = renderer.render.bind(renderer);
    renderer.render = (scene, camera) => {
      const hidden = [];
      const hide = node => { if (node && node.visible && !node.isCamera) { hidden.push(node); node.visible = false; } };
      const av = w.scene.object3D.getObjectByName('Avatar do jogador'); if (av) hide(av);
      try { return original(scene, camera); } finally { for (const n of hidden) n.visible = true; }
    };
    window.__hudWrap = true; return true;
  })()`);
  return true;
}
