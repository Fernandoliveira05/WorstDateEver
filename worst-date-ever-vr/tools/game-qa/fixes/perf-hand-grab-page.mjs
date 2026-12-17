// In-page half of tools/game-qa/fixes/perf-hand-grab.mjs: instrumentation of
// the venue frame (physics step / solver / narrowphase / hand + grasp code /
// render) and a small driver that puppeteers the IWER hands and controllers.
// It is serialised with `.toString()` and evaluated in the game page, so it
// must stay self-contained (no imports, no closures over module scope).

export function installPerfPage() {
  const T = AFRAME.THREE;
  const P = window.P = { frames: [], recording: false, phase: 'idle', log: [] };
  const stage = () => __wde.date.active();
  const world = () => stage().npcPhysics.world;
  const now = () => performance.now();
  const sleep = ms => new Promise(done => setTimeout(done, ms));
  P.sleep = sleep;

  // ---- instrumentation --------------------------------------------------
  let cur = null;
  const handStats = () => globalThis.__wdeHandStats ?? { solves: 0, solveMs: 0, updates: 0, updateMs: 0 };
  let statsBefore = { solves: 0, solveMs: 0, updates: 0, updateMs: 0 };
  const fresh = () => ({ avatar: 0, solveMs: 0, solves: 0, step: 0, solve: 0, narrow: 0, broad: 0, hand: 0, handPose: 0, tick: 0, render: 0,
    eq: 0, contacts: 0, iters: 0, substeps: 0, impacts: 0, detail: {} });
  cur = fresh();
  const timed = (object, name, key, detail = false, after = null) => {
    const original = object[name];
    if (!original || original.__timed) return;
    const wrapped = function (...args) {
      const start = now();
      try { return original.apply(this, args); }
      finally {
        const spent = now() - start;
        cur[key] += spent;
        if (detail) cur.detail[name] = (cur.detail[name] ?? 0) + spent;
        after?.(this, args);
      }
    };
    wrapped.__timed = true;
    object[name] = wrapped;
  };
  P.install = () => {
    statsBefore = { ...handStats() };
    Object.defineProperty(P, 'eye', { configurable: true, get() {
      const point = new T.Vector3();
      __wde.camera.object3D.getWorldPosition(point);
      return point;
    } });
    const w = world();
    timed(w, 'step', 'step');
    timed(w.narrowphase, 'getContacts', 'narrow');
    timed(w.broadphase, 'collisionPairs', 'broad');
    // Experiment hook: P.forceIterations pins the solver iteration count (the
    // game's adaptive 12/28 switch runs in preStep, before this wrapper).
    const solve = w.solver.solve;
    w.solver.solve = function (...args) {
      if (P.forceIterations) this.iterations = P.forceIterations;
      return solve.apply(this, args);
    };
    timed(w.solver, 'solve', 'solve', false, solver => {
      cur.substeps++;
      cur.eq = Math.max(cur.eq, solver.equations.length);
      cur.contacts = Math.max(cur.contacts, w.contacts.length);
      cur.iters = Math.max(cur.iters, solver.iterations);
    });
    // Everything the hand / grasp code does inside the venue stage API.
    for (const name of ['adaptiveTarget', 'updateGrasp', 'grabAdaptive', 'grabNear', 'nearestGrabbable',
      'press', 'focus', 'move', 'handContact', 'poke', 'pokeNear', 'release'])
      timed(stage(), name, 'hand', true);
    timed(__wde.handPose, 'update', 'handPose');
    stage().events.on('impact', () => { cur.impacts++; });
    const renderer = __wde.scene.renderer;
    const render = renderer.render.bind(renderer);
    P.realRender = render;
    P.renderOn = false;
    renderer.render = (...args) => {
      if (!P.renderOn) return undefined;
      const start = now();
      try { return render(...args); } finally { cur.render += now() - start; }
    };
    const bedroom = __wde.scene.components['wde-bedroom'].bedroom;
    const tick = bedroom.tick.bind(bedroom);
    bedroom.tick = dt => {
      const start = now();
      try { tick(dt); } finally { cur.tick += now() - start; }
    };
    const scene = __wde.scene;
    let last = now();
    P.loops = 0;
    renderer.setAnimationLoop((time, frame) => {
      P.loops++;
      const start = now();
      scene.render(time, frame);
      const total = now() - start;
      const stats = handStats();
      cur.avatar = stats.updateMs - statsBefore.updateMs;
      cur.solveMs = stats.solveMs - statsBefore.solveMs;
      cur.solves = stats.solves - statsBefore.solves;
      statsBefore = { ...stats };
      const gap = start - last;
      last = start;
      if (P.recording) {
        const bodies = world().bodies;
        let awake = 0;
        for (const body of bodies) if (body.type === 1 && body.sleepState !== 2) awake++;
        P.frames.push({ ...cur, total, gap, awake, bodies: bodies.length, phase: P.phase });
      }
      cur = fresh();
    });
    return true;
  };

  // ---- hands / controllers ----------------------------------------------
  const device = () => __xrDevice;
  const rig = () => __wde.rig.object3D;
  const inputOf = (mode, side) => mode === 'hand' ? device().hands[side] : device().controllers[side];
  const target = (mode, side) => mode === 'hand' ? side : 'controller-' + side;
  P.target = target;
  const palmOf = side => {
    const hand = __wde.handPose.getHand(side);
    const knuckle = new T.Vector3().setFromMatrixPosition(hand.worldMatrices[11]);
    return hand.wristPosition.clone().lerp(knuckle, .66);
  };
  // IWER Quest Touch Plus right grip offset in target-ray space.
  const GRIP = new T.Vector3(0.003979838453233242, -0.015857869759202003, 0.04964182525873184);
  const toLocal = world => { rig().updateMatrixWorld(true); return rig().worldToLocal(world.clone()); };
  const bodyPoint = id => {
    const qa = stage().propQA();
    for (const body of world().bodies) if (qa.labelOf(body) === id) return new T.Vector3().copy(body.position);
    return null;
  };
  P.bodyPoint = bodyPoint;
  // Put the grabbing point (palm centre / controller grip) of `side` at a world point.
  P.at = {};
  P.moveTo = (mode, side, point) => {
    const world = new T.Vector3(point.x, point.y, point.z);
    P.at[mode + side] = { x: point.x, y: point.y, z: point.z };
    const input = inputOf(mode, side);
    if (mode === 'hand') {
      const delta = toLocal(world).sub(toLocal(palmOf(side)));
      input.position.set(input.position.x + delta.x, input.position.y + delta.y, input.position.z + delta.z);
    } else {
      const local = toLocal(world);
      input.position.set(local.x - GRIP.x, local.y - GRIP.y, local.z - GRIP.z);
      input.quaternion.set(0, 0, 0, 1);
    }
  };
  P.setGrip = (mode, side, closed, kind = 'fist') => {
    const input = inputOf(mode, side);
    if (mode === 'hand') input.poseId = closed ? kind : 'default';
    else input.updateButtonValue('squeeze', closed ? 1 : 0);
  };
  P.holding = (mode, side) => Boolean(stage().holding(target(mode, side)));
  P.lerpPoint = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });

  // Run `fn(t, dt)` every ~16 ms for `seconds`; fn moves hands via P.moveTo.
  P.run = async (seconds, fn) => {
    const start = now();
    let t = 0;
    while (t < seconds) {
      await sleep(14);
      const next = (now() - start) / 1000;
      fn(next, next - t);
      t = next;
    }
  };
  P.mark = phase => { P.phase = phase; };

  // Reach `point`, close the grip, retry until held (like a player would).
  P.grab = async (mode, side, id, { kind = 'fist', lift = 0, maxPasses = 8, aim = null } = {}) => {
    for (let pass = 0; pass < maxPasses; pass++) {
      const at = bodyPoint(id);
      if (!at) return false;
      at.y += lift;
      if (aim) at.add(aim);
      P.moveTo(mode, side, at);
      if (pass >= 1) P.setGrip(mode, side, true, kind);
      await sleep(pass === 0 ? 350 : 320);
      if (P.holding(mode, side)) return true;
      // The hand is closed on nothing: reopen between attempts so the grab edge fires again.
      if (pass >= 3 && pass % 2 === 1) { P.setGrip(mode, side, false); await sleep(150); }
    }
    return false;
  };
  P.release = async (mode, side, settle = 400) => {
    P.setGrip(mode, side, false);
    await sleep(settle);
  };

  // ---- reports ----------------------------------------------------------
  const pct = (sorted, q) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] : null;
  const stat = values => {
    const sorted = values.slice().sort((a, b) => a - b);
    const mean = sorted.reduce((s, v) => s + v, 0) / Math.max(1, sorted.length);
    return { mean: +mean.toFixed(3), p95: pct(sorted, .95) == null ? null : +pct(sorted, .95).toFixed(3),
      max: sorted.length ? +sorted.at(-1).toFixed(3) : null };
  };
  P.summarise = frames => {
    if (!frames.length) return { frames: 0 };
    const seconds = frames.reduce((s, f) => s + f.gap, 0) / 1000;
    const detail = {};
    for (const frame of frames) for (const [key, value] of Object.entries(frame.detail))
      detail[key] = (detail[key] ?? 0) + value / frames.length;
    const worst = frames.reduce((a, b) => (b.total > a.total ? b : a));
    const round = value => +value.toFixed(2);
    return {
      frames: frames.length, seconds: +seconds.toFixed(2),
      worst: { total: round(worst.total), step: round(worst.step), solve: round(worst.solve), narrow: round(worst.narrow),
        broad: round(worst.broad), avatar: round(worst.avatar), fingerSolve: round(worst.solveMs), solves: worst.solves, hand: round(worst.hand + worst.handPose), render: round(worst.render),
        contacts: worst.contacts, equations: worst.eq, iterations: worst.iters, substeps: worst.substeps,
        impacts: worst.impacts, detail: Object.fromEntries(Object.entries(worst.detail).map(([k, v]) => [k, round(v)])) },
      total: stat(frames.map(f => f.total)), tick: stat(frames.map(f => f.tick)),
      step: stat(frames.map(f => f.step)), solve: stat(frames.map(f => f.solve)),
      narrow: stat(frames.map(f => f.narrow)), broad: stat(frames.map(f => f.broad)),
      avatar: stat(frames.map(f => f.avatar)), fingerSolve: stat(frames.map(f => f.solveMs)),
      fingerSolvesPerSecond: +(frames.reduce((s, f) => s + f.solves, 0) / Math.max(.001, seconds)).toFixed(1),
      hand: stat(frames.map(f => f.hand + f.handPose)), grasp: stat(frames.map(f => f.hand)),
      render: stat(frames.map(f => f.render)),
      contacts: stat(frames.map(f => f.contacts)), equations: stat(frames.map(f => f.eq)),
      iterations: stat(frames.map(f => f.iters)), substeps: stat(frames.map(f => f.substeps)),
      awake: stat(frames.map(f => f.awake)),
      impactsPerSecond: +(frames.reduce((s, f) => s + f.impacts, 0) / Math.max(.001, seconds)).toFixed(2),
      handDetail: Object.fromEntries(Object.entries(detail).map(([k, v]) => [k, +v.toFixed(4)]))
    };
  };
  // Summaries of every phase marked during a case, plus the pooled frames.
  P.collect = () => {
    const phases = {};
    for (const frame of P.frames) (phases[frame.phase] ??= []).push(frame);
    return { all: P.summarise(P.frames), phases: Object.fromEntries(
      Object.entries(phases).map(([phase, frames]) => [phase, P.summarise(frames)])) };
  };
  P.begin = phase => { P.frames = []; P.phase = phase; P.recording = true; };
  P.end = () => { P.recording = false; const result = P.collect(); P.frames = []; return result; };

  // The stage's props: id, mass, position and whether it is a free table prop.
  P.props = () => stage().propQA().bodies().filter(b => b.mass > 0 && b.type === 1 && !b.id.startsWith('chair-'))
    .map(b => ({ id: b.id, mass: b.mass, position: b.position }));
  P.piles = () => {
    const groups = {};
    for (const prop of P.props()) {
      const key = prop.id.replace(/[-_]?\d+$/, '');
      (groups[key] ??= []).push(prop);
    }
    return Object.entries(groups).filter(([, list]) => list.length >= 3).map(([key, list]) => ({
      key, ids: list.map(p => p.id),
      centre: list.reduce((c, p) => ({ x: c.x + p.position[0] / list.length, y: c.y + p.position[1] / list.length,
        z: c.z + p.position[2] / list.length }), { x: 0, y: 0, z: 0 })
    }));
  };
  P.reset = () => {
    const active = stage();
    for (const side of ['left', 'right']) {
      active.release?.(side, false);
      active.release?.('controller-' + side, false);
    }
  };

  // ---- home poses -------------------------------------------------------
  P.snapshotHome = () => {
    P.home = new Map();
    P.expected = new Set();
    const qa = stage().propQA();
    for (const body of world().bodies) {
      const id = qa.labelOf(body);
      if (!id || id === 'dyn' || id === 'static') continue;
      P.home.set(id, { p: body.position.clone(), q: body.quaternion.clone() });
      if (body.type === 1) P.expected.add(id);
    }
  };
  // Dynamic props that left the world (broken or eaten) since the snapshot.
  P.missing = () => {
    const qa = stage().propQA();
    const present = new Set(world().bodies.map(body => qa.labelOf(body)));
    return [...P.expected].filter(id => !present.has(id));
  };
  P.restoreHome = async () => {
    P.reset();
    for (const id of P.missing()) stage().propQA().revive(id);
    P.setGrip('hand', 'left', false); P.setGrip('hand', 'right', false);
    for (const side of ['left', 'right']) {
      try { P.setGrip('controller', side, false); } catch { /* controller absent */ }
    }
    const qa = stage().propQA();
    for (const body of world().bodies) {
      const home = P.home.get(qa.labelOf(body));
      if (!home || body.type === 2) continue;
      // Only put back what a case moved: waking the whole table at once breaks glassware.
      const moved = body.position.distanceTo(home.p) > .004 || body.quaternion.w < home.q.w - .002 ||
        body.type === 4 || body.sleepState === 0 && body.velocity.lengthSquared() > .01;
      if (!moved) continue;
      if (body.type === 4) stageRelease(body);
      body.position.copy(home.p); body.quaternion.copy(home.q);
      body.previousPosition.copy(home.p); body.interpolatedPosition.copy(home.p);
      body.velocity.setZero(); body.angularVelocity.setZero();
      body.aabbNeedsUpdate = true; body.wakeUp();
    }
    await sleep(900);
  };
  const stageRelease = body => stage().propQA().placeProp(stage().propQA().labelOf(body),
    [body.position.x, body.position.y, body.position.z], false);

  // ---- cases ------------------------------------------------------------
  const offset = (base, t, amp = .015) => ({ x: base.x + Math.sin(t * 2.4) * amp,
    y: base.y + Math.cos(t * 1.9) * amp * .67, z: base.z });
  const park = (mode, side) => {
    // Move the idle hand clear of the table so it touches nothing.
    P.moveTo(mode, side, { x: P.eye.x + (side === 'left' ? -.25 : .25), y: P.eye.y - .55, z: P.eye.z - .35 });
  };
  P.cases = {};
  // Take a prop and hold it with a gentle hand tremor.
  P.cases.hold = async (mode, id, { side = 'right', kind = 'fist', seconds = 1.6 } = {}) => {
    P.begin('grab');
    const ok = await P.grab(mode, side, id, { kind });
    if (!ok) { const out = P.end(); await P.release(mode, side); return { ok: false, ...out }; }
    P.mark('hold');
    const base = { ...P.at[mode + side] };
    await P.run(seconds, t => P.moveTo(mode, side, offset(base, t)));
    const held = P.holding(mode, side);
    P.mark('release');
    await P.release(mode, side, 700);
    return { ok: true, held, ...P.end() };
  };
  // Grab, then press the held prop down into the table.
  P.cases.pushTable = async (mode, id, { side = 'right' } = {}) => {
    P.begin('grab');
    if (!(await P.grab(mode, side, id))) { const out = P.end(); await P.release(mode, side); return { ok: false, ...out }; }
    const base = { ...P.at[mode + side] };
    P.mark('push');
    await P.run(2.0, t => P.moveTo(mode, side, { x: base.x, y: base.y - Math.min(1, t / .3) * .12, z: base.z }));
    const held = P.holding(mode, side);
    P.mark('release');
    await P.release(mode, side, 700);
    return { ok: true, held, ...P.end() };
  };
  // Drive the held prop into another prop (the plate / the biggest neighbour).
  P.cases.pushProp = async (mode, id, otherId, { side = 'right' } = {}) => {
    P.begin('grab');
    if (!(await P.grab(mode, side, id))) { const out = P.end(); await P.release(mode, side); return { ok: false, ...out }; }
    const from = { ...P.at[mode + side] };
    const to = P.bodyPoint(otherId);
    if (!to) { const out = P.end(); await P.release(mode, side); return { ok: false, ...out }; }
    P.mark('push');
    await P.run(2.2, t => P.moveTo(mode, side, P.lerpPoint(from, { x: to.x, y: from.y + .01, z: to.z }, Math.min(1, t / .5))));
    const held = P.holding(mode, side);
    P.mark('release');
    await P.release(mode, side, 700);
    return { ok: true, held, ...P.end() };
  };
  // Shake the held prop hard (about 3 m/s peak).
  P.cases.shake = async (mode, id, { side = 'right' } = {}) => {
    P.begin('grab');
    if (!(await P.grab(mode, side, id))) { const out = P.end(); await P.release(mode, side); return { ok: false, ...out }; }
    const base = { ...P.at[mode + side] };
    P.mark('shake');
    await P.run(1.8, t => P.moveTo(mode, side, { x: base.x + Math.sin(t * 25) * .12 * Math.min(1, t / .2),
      y: base.y + Math.abs(Math.sin(t * 12.5)) * .04, z: base.z }));
    const held = P.holding(mode, side);
    P.mark('release');
    await P.release(mode, side, 700);
    return { ok: true, held, ...P.end() };
  };
  // Drag the held prop through a pile of small props at table height.
  P.cases.dragPile = async (mode, id, pile, { side = 'right' } = {}) => {
    P.begin('grab');
    if (!(await P.grab(mode, side, id))) { const out = P.end(); await P.release(mode, side); return { ok: false, ...out }; }
    const from = { ...P.at[mode + side] };
    const y = pile.centre.y + .03;
    P.mark('drag');
    await P.run(3.0, t => {
      const lead = Math.min(1, t / .6);
      const sweep = Math.sin(Math.max(0, t - .6) * 3.2) * .13;
      P.moveTo(mode, side, { x: from.x + (pile.centre.x - from.x) * lead + sweep, y: from.y + (y - from.y) * lead,
        z: from.z + (pile.centre.z - from.z) * lead + Math.cos(Math.max(0, t - .6) * 2.1) * .05 });
    });
    const held = P.holding(mode, side);
    P.mark('release');
    await P.release(mode, side, 700);
    return { ok: true, held, ...P.end() };
  };
  // Open hand through the pile (finger colliders touching many props, no grab).
  P.cases.sweepPile = async (mode, pile, { side = 'right' } = {}) => {
    P.begin('sweep');
    P.setGrip(mode, side, false);
    const y = pile.centre.y + .02;
    await P.run(2.5, t => P.moveTo(mode, side, { x: pile.centre.x + Math.sin(t * 3.4) * .13, y,
      z: pile.centre.z + Math.cos(t * 2.3) * .06 }));
    await P.release(mode, side, 500);
    return { ok: true, ...P.end() };
  };
  // Grab / release / grab again, six times.
  P.cases.regrab = async (mode, id, { side = 'right', cycles = 6 } = {}) => {
    P.begin('regrab');
    let grabbed = 0;
    for (let i = 0; i < cycles; i++) {
      if (await P.grab(mode, side, id, { maxPasses: 5 })) grabbed++;
      await P.sleep(180);
      await P.release(mode, side, 220);
    }
    return { ok: grabbed > 0, grabbed, ...P.end() };
  };
  // Right hand takes the prop, hands it to the left hand, right lets go.
  P.cases.pass = async (mode, id) => {
    P.begin('grab');
    if (!(await P.grab(mode, 'right', id))) { const out = P.end(); await P.release(mode, 'right'); return { ok: false, ...out }; }
    P.mark('pass');
    const from = { ...P.at[mode + 'right'] };
    await P.run(.5, t => P.moveTo(mode, 'right', P.lerpPoint(from, { x: from.x - .05, y: from.y + .05, z: from.z }, Math.min(1, t / .4))));
    const meet = { ...P.at[mode + 'right'] };
    P.moveTo(mode, 'left', { x: meet.x - .03, y: meet.y, z: meet.z });
    await sleep(300);
    P.setGrip(mode, 'left', true);
    await sleep(500);
    P.setGrip(mode, 'right', false);
    await sleep(700);
    const leftHolds = P.holding(mode, 'left');
    await P.release(mode, 'left', 700);
    return { ok: true, held: leftHolds, ...P.end() };
  };
  // Both hands on one heavy prop.
  P.cases.twoHand = async (mode, id) => {
    P.begin('grab');
    const a = await P.grab(mode, 'right', id);
    const b = a && await P.grab(mode, 'left', id, { aim: new T.Vector3(.02, 0, 0) });
    if (!b) { const out = P.end(); await P.release(mode, 'right'); await P.release(mode, 'left'); return { ok: false, ...out }; }
    const right = { ...P.at[mode + 'right'] }, left = { ...P.at[mode + 'left'] };
    P.mark('lift');
    await P.run(2.2, t => {
      const up = Math.min(1, t / .8) * .12 + Math.sin(t * 2.2) * .01;
      P.moveTo(mode, 'right', { ...right, y: right.y + up });
      P.moveTo(mode, 'left', { ...left, y: left.y + up });
    });
    const held = P.holding(mode, 'right') && P.holding(mode, 'left');
    P.mark('release');
    await P.release(mode, 'right', 100); await P.release(mode, 'left', 700);
    return { ok: true, held, ...P.end() };
  };
  // Pick up, then throw into a pile and watch the aftermath.
  P.cases.throwPile = async (mode, id, pile, { side = 'right' } = {}) => {
    P.begin('grab');
    if (!(await P.grab(mode, side, id))) { const out = P.end(); await P.release(mode, side); return { ok: false, ...out }; }
    const from = { ...P.at[mode + side] };
    P.mark('throw');
    const reach = Math.hypot(pile.centre.x - from.x, pile.centre.z - from.z) || .3;
    await P.run(.30, t => P.moveTo(mode, side, P.lerpPoint(from,
      { x: from.x + (pile.centre.x - from.x) * 1.15, y: pile.centre.y + .06, z: from.z + (pile.centre.z - from.z) * 1.15 }, Math.min(1, t / .30))));
    P.mark('aftermath');
    P.setGrip(mode, side, false);
    await sleep(2200);
    return { ok: true, reach: +reach.toFixed(3), ...P.end() };
  };
  // Nothing held: both hands tracked and idle near the table (hand / grasp baseline).
  P.cases.idle = async mode => {
    P.begin('idle');
    await P.run(1.6, t => {
      const centre = P.piles()[0]?.centre ?? { x: P.eye.x, y: P.eye.y - .55, z: P.eye.z - .5 };
      P.moveTo(mode, 'right', { x: centre.x + .02 * Math.sin(t * 2), y: centre.y + .12, z: centre.z });
      P.moveTo(mode, 'left', { x: centre.x - .25, y: centre.y + .15, z: centre.z + .1 });
    });
    return { ok: true, ...P.end() };
  };
  return true;
}
