// Shots 01–07 of the opening: the bird over the city, its landing on the real
// bedroom sill and the camera's way in through the window. Registered on the
// opening controller with registerShot(); the bedroom shots after that
// (BED_REVEAL → phone) stay the controller's own.
//
//   const plan = planOpeningFlight({ route, landing, meta, config, sequence: bird.sequence });
//   const opening = createOpeningSequence({ ..., timeline: { durations: plan.durations } });
//   const shots = installOpeningShots({ THREE, opening, bird, plan, city, ... });
//   shots.tick(dt)            // every frame, after opening.tick(dt)
//
// The bird clock equals the opening clock (0 = CITY_ESTABLISHING starts), so
// any jump/seek of the opening poses the bird deterministically.
// Camera offsets live in opening-shots.config.mjs. See docs/opening-cinematic/README.md.

import { OPENING_STATES, S } from './opening-states.mjs';
import { scheduleOf, durationOf } from './opening-timeline.mjs';
import { ease } from './cinematic-camera-rail.js';
import { checkCameraClearance } from './opening-clearance.mjs';
import { createInteriorCull, shouldDrawInterior } from './opening-interior-cull.js';
import { installOpeningCredits } from './opening-credits.js';

const at = state => OPENING_STATES.indexOf(state);
const smooth = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

/**
 * Finds a free spot on the inner window sill for the bird to hop onto: the
 * point (near the landing pane) with the most room around a bird-sized
 * footprint, among the real props standing on the sill.
 */
export function findInnerPerch(THREE, root, { opening, landing, config, exclude = [] }) {
  const sillY = opening.sillY;
  // Prefer the live inner sill board bounds (the new north window has a deep
  // interior sill; the wall faces alone would put the bird inside the frame).
  const sill = opening.sill;
  const alongX = !sill || (sill.max[0] - sill.min[0]) >= (sill.max[2] - sill.min[2]);
  const zIn = sill ? Math.min(sill.min[2], sill.max[2]) : Math.min(opening.faceIn, opening.faceOut);
  const zOut = sill ? Math.max(sill.min[2], sill.max[2]) : Math.max(opening.faceIn, opening.faceOut);
  const xIn = sill ? Math.min(sill.min[0], sill.max[0]) : null;
  const xOut = sill ? Math.max(sill.min[0], sill.max[0]) : null;
  // Perch on the outer half of the interior sill, clear of the desk monitor
  // that overhangs the sill's room-side edge.
  const depth = alongX ? (zIn + (zOut - zIn) * .25) : (xIn + (xOut - xIn) * .25);
  const z = alongX ? depth : (landing[2] ?? zIn);
  const x = alongX ? (landing[0] ?? xIn) : depth;
  const boxes = [];
  const box = new THREE.Box3();
  root.traverse(mesh => {
    if (!mesh.isMesh || !mesh.visible || exclude.includes(mesh)) return;
    box.setFromObject(mesh);
    if (box.isEmpty() || box.max.y <= sillY + .012 || box.min.y > sillY + .45) return;
    if (box.max.z < zIn - .05 || box.min.z > zOut + .05) return;
    // Merged batches span the whole room; the props inside them are found individually.
    if (box.max.x - box.min.x > .6 || box.max.z - box.min.z > .9) return;
    boxes.push(box.clone());
  });
  const half = alongX ? [.05, .1] : [.1, .05];
  let best = null;
  const from = alongX ? (xIn ?? x - .38) + half[0] + .02 : x;
  const to = alongX ? (xOut ?? x + .38) - half[0] - .02 : x;
  for (let px = from; px <= to + 1e-6; px += .01) {
    let clearance = Infinity;
    for (const b of boxes) {
      const dx = Math.max(b.min.x - (px + half[0]), 0, (px - half[0]) - b.max.x);
      const dz = Math.max(b.min.z - (z + half[1]), 0, (z - half[1]) - b.max.z);
      clearance = Math.min(clearance, Math.hypot(dx, dz));
    }
    const score = Math.min(clearance, .25) - Math.abs(px - landing[0]) * .05;
    if (!best || score > best.score) best = { x: px, clearance, score };
  }
  const position = alongX ? [best.x, sillY, z] : [x, sillY, best.x];
  return { position, forward: opening.inward ?? [0, 0, -1], clearance: best.clearance, ok: best.clearance >= config.clearance, obstacles: boxes.length };
}

/**
 * @param {object} o
 * @param o.THREE
 * @param o.opening       opening controller (createOpeningSequence)
 * @param o.bird          bird controller (createBirdController)
 * @param o.plan          planOpeningFlight() result (uses bird.sequence)
 * @param o.city          loadCity() result (traffic, detail) or null
 * @param o.threeCamera   the render camera (far plane, fov)
 * @param o.parent        Object3D the bird is added to
 * @param o.anchors       anchor registry (opening.anchors)
 * @param o.config        OPENING_SHOTS
 * @param [o.audio]       createOpeningCityAudio() result
 * @param [o.airflow]     curtain airflow (gust when the bird hops in)
 * @param [o.hooks]       { ambientBirds(visible), interior(visible), interiorChanged(shown) }
 * @param [o.clearance]   { cityBounds, colliders, opening } — dev guard (console.error on clipping)
 */
export function installOpeningShots(o) {
  const { THREE, opening, bird, plan, city, threeCamera, parent, anchors, config, audio, airflow, hooks = {} } = o;
  const cam = config.camera;
  const seq = bird.sequence;
  const path = seq.path;
  const up = new THREE.Vector3(0, 1, 0);
  const v = () => new THREE.Vector3();
  const tmp = { a: v(), b: v(), c: v(), d: v(), t: v(), r: v(), q: new THREE.Quaternion() };
  const pose = { position: v(), target: v(), fov: null };
  const marks = plan.marks();
  const landing = anchors.get('opening.window_landing');
  const contact = new THREE.Vector3().fromArray(plan.landing.contact);
  const outward = new THREE.Vector3().fromArray(landing.normal ?? [0, 0, 1]).setY(0).normalize();
  const east = new THREE.Vector3().crossVectors(up, outward).multiplyScalar(-1);   // right-hand when facing in
  if (east.x < 0) east.negate();
  const sleeper = new THREE.Vector3().fromArray(anchors.get('opening.bed_focus').sleeper ?? anchors.get('opening.bed_focus').target);

  parent.add(bird.object3D);
  bird.object3D.visible = false;

  // Title + creator credits: world-space planes along the real flight route
  // (module owns their canvases, fades and disposal; hidden with the flight).
  const credits = installOpeningCredits({
    THREE, parent, bird, plan, config: config.credits, camera: threeCamera,
    boxes: o.clearance?.cityBounds?.items ?? []
  });

  // --- clocks --------------------------------------------------------------
  let schedule = new Map(scheduleOf(opening.timeline).map(row => [row.state, row.start]));
  const birdStart = plan.birdStart ?? 0;
  const titleCfg = config.titleIntro ?? {};
  const titleFov = titleCfg.fov ?? cam.follow.fov;

  // Title pre-roll: the hold camera sits on the title plane's normal, at the
  // title's height, so the whole logo is centred both on desktop and in VR
  // (the XR rig only turns in yaw; matching eye height keeps the level horizon
  // aimed at the title centre instead of pitching down at the bird route).
  const titleTarget = v();
  const titleNormal = v();
  const titleHoldPos = v();
  const titleDollyTarget = v();
  let titleFromCredits = false;
  function readTitlePlacement() {
    const placed = credits.placements?.find(item => item.kind === 'title') ?? null;
    if (placed) {
      titleTarget.fromArray(placed.position);
      titleNormal.fromArray(placed.normal).setY(0);
      titleFromCredits = true;
    } else {
      const spec = config.credits?.title;
      if (!spec || !path) return false;
      const arc = Math.min(1, Math.max(0, spec.fraction ?? 0)) * path.length;
      titleTarget.fromArray(path.positionAt(arc));
      titleTarget.y += spec.lift ?? 0;
      const tangent = path.tangentAt(arc);
      const flat = Math.hypot(tangent[0], tangent[2]) || 1;
      titleNormal.set(-tangent[0] / flat, 0, -tangent[2] / flat);
    }
    if (titleNormal.lengthSq() < 1e-6) titleNormal.set(0, 0, 1);
    titleNormal.normalize();
    titleHoldPos.copy(titleTarget).addScaledVector(titleNormal, titleCfg.distance ?? 8.0);
    return true;
  }
  readTitlePlacement();

  let birdTime = 0, perchClock = 0, lastSynced = null;
  /** Opening state clock (absolute since CITY_ESTABLISHING). */
  function openingClockNow() {
    const state = opening.state;
    if (state === S.INITIALIZING) return 0;
    if (schedule.has(state) && Number.isFinite(durationOf(opening.timeline, state))) return schedule.get(state) + opening.clock;
    // Menu, START_PRESSED, rings: the bird idles on its perch.
    return (schedule.get(S.MAIN_MENU_IDLE) ?? 0) + perchClock;
  }
  function sync() {
    const stamp = opening.state + ':' + opening.clock + ':' + perchClock;
    if (stamp === lastSynced) return bird.frame;
    lastSynced = stamp;
    // The title pre-roll delays the bird route: it waits at the route start
    // for `birdStart` seconds, then the rest of the flight keeps its original
    // bird-route clock.
    birdTime = Math.max(0, openingClockNow() - birdStart);
    bird.seek(birdTime);
    return bird.frame;
  }

  // --- path helpers ----------------------------------------------------------
  function pathPoint(s, out) {
    if (s < 0) {
      out.fromArray(path.positionAt(0));
      return out.addScaledVector(tmp.t.fromArray(path.tangentAt(0)), s);
    }
    return out.fromArray(path.positionAt(Math.min(s, path.length)));
  }
  function frameAxes(s) {
    const forward = tmp.t.fromArray(path.tangentAt(Math.max(0, Math.min(path.length, s))));
    const flat = tmp.r.set(forward.x, 0, forward.z).normalize();
    const right = new THREE.Vector3().crossVectors(flat, up).normalize();
    return { forward: forward.clone(), right };
  }

  /** Shot 01: on-rail chase, behind and slightly above the bird. */
  function followPose(frame, out, offset = cam.follow.offset, lookAhead = cam.follow.lookAhead, fov = cam.follow.fov) {
    const s = frame.distance ?? 0;
    const [rx, uy, back] = offset;
    const { right } = frameAxes(s - back);
    pathPoint(s - back, out.position).addScaledVector(up, uy).addScaledVector(right, rx);
    pathPoint(s + lookAhead, out.target).addScaledVector(up, .1);
    out.fov = fov;
    return out;
  }

  // --- title pre-roll --------------------------------------------------------
  // The hold camera is centered on the title (same height and plane normal),
  // then a cubic-Hermite dolly (zero start velocity, matching follow-camera end
  // velocity) moves from the hold point to the follow camera at the end of the
  // dolly, matching its position AND velocity so the hand-off into
  // BIRD_POV_TRANSITION has no snap. The look target stays on the title centre
  // until it has faded out, then eases onto the route target.
  const titleDollyDuration = titleCfg.dolly ?? 0;
  const titleBlend = titleCfg.targetBlend ?? .8;
  const titleBirdDelay = titleCfg.birdDelay ?? 0;
  let titleDollyPlan = null;
  function ensureTitlePlacement() {
    if (!titleFromCredits && credits.ready) readTitlePlacement();
  }
  function titleHoldPose(out) {
    ensureTitlePlacement();
    out.position.copy(titleHoldPos);
    out.target.copy(titleTarget);
    out.fov = titleFov;
    return out;
  }
  function followTargetFor(frame, out) {
    const s = frame.distance ?? 0;
    return pathPoint(s + cam.follow.lookAhead, out).addScaledVector(up, .1);
  }
  function ensureTitleDollyPlan() {
    if (titleDollyPlan) return titleDollyPlan;
    const endBt = Math.max(0, titleDollyDuration - titleBirdDelay);
    const endPose = { position: v(), target: v(), fov: cam.follow.fov };
    followPose(seq.evaluate(endBt), endPose);
    const eps = .01;
    const next = { position: v(), target: v(), fov: cam.follow.fov };
    followPose(seq.evaluate(endBt + eps), next);
    const velocity = next.position.clone().sub(endPose.position).divideScalar(eps);
    titleDollyPlan = {
      endPose: { position: endPose.position.clone(), target: endPose.target.clone(), fov: endPose.fov },
      velocity
    };
    return titleDollyPlan;
  }
  const easeTitleDolly = u => {
    const u2 = u * u, u3 = u2 * u;
    // Cubic Hermite with zero start velocity: smooth acceleration, then
    // matches the follow camera's velocity at the hand-off.
    return { h00: 2 * u3 - 3 * u2 + 1, h01: -2 * u3 + 3 * u2, h11: u3 - u2 };
  };
  function titleDollyPose(clock, frame, out) {
    ensureTitlePlacement();
    const planDolly = ensureTitleDollyPlan();
    const D = Math.max(1e-6, titleDollyDuration);
    const u = Math.min(1, Math.max(0, clock / D));
    const { h00, h01, h11 } = easeTitleDolly(u);
    out.position.copy(titleHoldPos).multiplyScalar(h00)
      .addScaledVector(planDolly.endPose.position, h01)
      .addScaledVector(planDolly.velocity, D * h11);
    followTargetFor(frame, titleDollyTarget);
    const w = titleBlend > 0 ? smooth(D - titleBlend, D, clock) : 1;
    // Gentle look-at bias: the title owns the aim until its fade completes,
    // then the target eases to the route ahead. In VR the rig reads this
    // horizontal aim, so the title sits straight ahead of the rig forward.
    out.target.copy(titleTarget).lerp(titleDollyTarget, w);
    out.fov = titleFov + (cam.follow.fov - titleFov) * ease('inOutSine', u);
    return out;
  }

  /** Bird's-eye pose, direction low-passed so wing beats do not shake the view. */
  const povDir = v();
  let povTime = -1;
  function povPose(frame, out) {
    if (cam.pov.mode === 'chase') {
      const chase = cam.pov.chase;
      return followPose(frame, out, chase.offset, chase.lookAhead, chase.fov);
    }
    const ok = bird.getHeadPose(out.position, tmp.q, { ahead: cam.pov.ahead, above: cam.pov.above });
    if (!ok) return followPose(frame, out);
    const head = tmp.d.set(0, 0, -1).applyQuaternion(tmp.q);
    // Blend the head's gaze with the flight direction a few metres ahead.
    const s = frame.distance ?? path.length;
    const ahead = pathPoint(s + 6, tmp.c).sub(out.position).normalize();
    head.lerp(ahead, .55).normalize();
    const dt = birdTime - povTime;
    if (povTime < 0 || dt < 0 || dt > .25) povDir.copy(head);
    else povDir.lerp(head, 1 - Math.exp(-dt / cam.pov.smoothing)).normalize();
    povTime = birdTime;
    out.target.copy(out.position).addScaledVector(povDir, 5);
    out.fov = cam.pov.fov;
    return out;
  }

  function blend(a, b, w, out) {
    out.position.lerpVectors(a.position, b.position, w);
    out.target.lerpVectors(a.target, b.target, w);
    out.fov = a.fov == null ? b.fov : b.fov == null ? a.fov : a.fov + (b.fov - a.fov) * w;
    return out;
  }
  const A = { position: v(), target: v(), fov: null };
  const B = { position: v(), target: v(), fov: null };
  const C = { position: v(), target: v(), fov: null };
  const D = { position: v(), target: v(), fov: null };
  // Root motion (Landing, Takeoff) moves the mesh away from the object's
  // origin: aim at the body bone, which is where the bird is on screen.
  const bodyBone = bird.model.getObjectByName('Body') ?? bird.model.getObjectByName('Head');
  const birdAt = () => bodyBone ? bodyBone.getWorldPosition(tmp.a) : tmp.a.copy(bird.object3D.position);
  const local = (offset, out) => out.copy(contact)
    .addScaledVector(east, offset[0]).addScaledVector(up, offset[1]).addScaledVector(outward, offset[2]);

  function trackPose(frame, out) {
    const s = frame.distance ?? path.length;
    const { right, forward } = frameAxes(s);
    const [rx, uy, back] = cam.approach.track.offset;
    const p = birdAt();
    out.position.copy(p).addScaledVector(right, rx).addScaledVector(up, uy).addScaledVector(forward, -back);
    out.target.copy(p).lerp(tmp.c.copy(contact).addScaledVector(up, .25), cam.approach.windowWeight);
    out.fov = cam.approach.track.fov;
    return out;
  }
  /**
   * Side-on dolly beside the bird's final glide: it stays a little further out
   * from the wall than the bird (so the window is always ahead of the camera,
   * never behind it) and settles at the yard offset as the bird reaches the sill.
   */
  function yardPose(out) {
    const [ex, uy, oz] = cam.approach.yard.offset;
    const rel = tmp.d.copy(birdAt()).sub(contact);
    const birdOut = rel.dot(outward), birdUp = rel.y;
    local([ex, Math.max(uy, birdUp + .45), Math.max(oz, birdOut + 1.0)], out.position);
    out.target.copy(birdAt()).lerp(tmp.c.copy(contact).addScaledVector(up, .12), cam.approach.windowWeight);
    out.fov = cam.approach.yard.fov;
    return out;
  }
  function closePose(progress, out) {
    local(cam.landing.offset, out.position);
    out.target.copy(contact).add(tmp.c.fromArray(cam.landing.look));
    out.position.lerp(out.target, cam.landing.push * ease('inOutSine', progress));
    out.fov = cam.landing.fov;
    return out;
  }
  function lookingPose(out) {
    local(cam.looking.offset, out.position);
    out.target.copy(sleeper).addScaledVector(up, .15);
    out.target.sub(out.position).normalize().multiplyScalar(cam.looking.lookInto).add(out.position);
    out.fov = cam.looking.fov;
    return out;
  }
  const entryFrom = (ctx, sample, seconds, out) => ctx.entryPose && ctx.clock < seconds
    ? blend(ctx.entryPose, sample, ease('inOutSine', ctx.clock / seconds), out) : sample;

  // --- shots -----------------------------------------------------------------
  const shots = {
    [S.CITY_ESTABLISHING]: {
      update() {
        sync();
        return titleHoldPose(pose);
      }
    },
    [S.BIRD_FOLLOW]: {
      update(ctx) {
        const frame = sync();
        if (titleDollyDuration > 0 && ctx.clock < titleDollyDuration) return titleDollyPose(ctx.clock, frame, pose);
        return followPose(frame, pose);
      }
    },
    [S.BIRD_POV_TRANSITION]: {
      update(ctx) {
        const frame = sync();
        followPose(frame, A);
        povPose(frame, B);
        const w = ease('inOutCubic', smooth(cam.pov.blendStart, cam.pov.blendEnd, ctx.clock));
        blend(A, B, w, pose);
        // Arc over the bird's back on the way to its head, never through it.
        pose.position.addScaledVector(up, cam.pov.arc * Math.sin(Math.PI * w));
        return pose;
      }
    },
    [S.CITY_DESCENT]: { update() { return povPose(sync(), pose); } },
    [S.HOUSE_APPROACH]: {
      update(ctx) {
        const frame = sync();
        const b = cam.approach.blend;
        // Leave the bird's eyes by pulling back over its tail (never through
        // the wings), then swing out to the three-quarter view of the window.
        povPose(frame, A);
        followPose(frame, B, cam.approach.pullBack);
        blend(A, B, ease('inOutSine', smooth(0, b, ctx.clock)), D);
        trackPose(frame, A);
        yardPose(B);
        blend(A, B, ease('inOutSine', smooth(.15, 1, ctx.progress)), C);
        return blend(D, C, ease('inOutSine', smooth(b * .55, cam.approach.swing, ctx.clock)), pose);
      }
    },
    [S.BRAKING]: {
      update(ctx) {
        sync();
        yardPose(A);
        closePose(0, B);
        B.target.copy(birdAt()).addScaledVector(up, .06);
        return blend(A, B, ease('inOutSine', ctx.progress) * .55, pose);
      }
    },
    [S.WINDOW_LANDING]: {
      update(ctx) {
        sync();
        yardPose(A);
        A.position.lerp(local(cam.landing.offset, tmp.c), .55);
        closePose(ctx.progress, B);
        // Follow the bird until the feet touch, then settle on the sill.
        const contactLocal = marks.contact - schedule.get(S.WINDOW_LANDING);
        const settle = smooth(0, contactLocal + .4, ctx.clock);
        B.target.lerpVectors(birdAt().clone().addScaledVector(up, .06), B.target, settle);
        return blend(A, B, ease('inOutSine', smooth(0, contactLocal + .2, ctx.clock)), pose);
      }
    },
    [S.LOOKING_INSIDE]: {
      update(ctx) {
        sync();
        lookingPose(A);
        return entryFrom(ctx, A, cam.looking.blend, pose);
      }
    },
    [S.WINDOW_ENTRY]: {
      enter(ctx) {
        const op = anchors.get('opening.window_opening');
        const interior = anchors.get('opening.window_interior');
        const inward = tmp.d.fromArray(op.inward ?? [0, 0, -1]).clone();
        const paneX = contact.x;
        const eye = op.sillY + cam.entry.passHeight;
        lookingPose(A);
        const outside = new THREE.Vector3(paneX, eye, Math.max(op.faceIn, op.faceOut)).addScaledVector(inward, -cam.entry.outside);
        const through = new THREE.Vector3(paneX, eye + .03, Math.min(op.faceIn, op.faceOut) - .08);
        const inside = new THREE.Vector3().fromArray(interior.position);
        const inTarget = new THREE.Vector3().fromArray(interior.target);
        ctx.store.set('entry-rail', ctx.rail([
          { position: A.position.clone(), target: A.target.clone(), fov: cam.looking.fov },
          { position: outside, target: through.clone().addScaledVector(inward, 2).setY(op.sillY + .05), fov: 54 },
          { position: through, target: through.clone().addScaledVector(inward, 2.6).setY(eye - .35), fov: 56 },
          { position: inside, target: inTarget, fov: 58 }
        ], { ease: 'linear' }));
      },
      update(ctx) {
        sync();
        const rail = ctx.store.get('entry-rail');
        const u = ease('inOutSine', smooth(.1, 1, ctx.progress));
        const sample = rail.sample(u, A);
        pose.position.copy(sample.position); pose.target.copy(sample.target); pose.fov = sample.fov;
        return pose;
      }
    }
  };
  const offs = Object.entries(shots).map(([state, handler]) => opening.registerShot(state, handler));

  // --- one-shot sound events on the bird clock ------------------------------
  const flapBeat = seq.meta.clips.Fly_Flap.seconds;
  const events = [];
  for (const { at: start, beats = 2 } of config.route.flaps) for (let k = 0; k < beats; k++) events.push({ t: start + k * flapBeat, kind: 'flap', strength: 1 });
  for (let t = marks.routeEnd - .02; t > marks.brakeStart; t -= seq.meta.clips.Brake_Flare.seconds) events.push({ t, kind: 'flap', strength: .8 });
  events.push({ t: marks.routeEnd + .12, kind: 'flap', strength: .9 }, { t: marks.routeEnd + .45, kind: 'flap', strength: .75 });
  events.push({ t: marks.contact, kind: 'tap' }, { t: marks.landed - .7, kind: 'rustle' });
  for (const t of config.audio.chirps) events.push({ t, kind: 'chirp', which: 'a' });
  events.push({ t: plan.headTurnAt + 3.4, kind: 'chirp', which: 'b' });
  function addHopEvents(m) {
    const hop = seq.meta.clips.Hop_In;
    for (let k = 0; k < 3; k++) events.push({ t: m.hopLift + k * .3, kind: 'flap', strength: .55 });
    events.push({ t: m.hopLift, kind: 'gust' }, { t: m.hopTouch, kind: 'tap' }, { t: m.hopTouch + .35, kind: 'rustle' });
    void hop;
  }
  events.sort((a, b) => a.t - b.t);

  // Inner perch for the hop (live bedroom measurement).
  const perch = o.innerPerch;
  if (perch) { addHopEvents(plan.scheduleHop({ position: perch.position, forward: perch.forward }, .1)); events.sort((a, b) => a.t - b.t); }

  function fireEvents(from, to) {
    if (!audio || to <= from || to - from > .5) return;
    const p = bird.object3D.position.toArray();
    for (const e of events) {
      if (e.t <= from || e.t > to) continue;
      if (e.kind === 'flap') audio.flap(p, e.strength);
      else if (e.kind === 'chirp') audio.chirp(p, e.which);
      else if (e.kind === 'tap') audio.tap(p);
      else if (e.kind === 'rustle') audio.rustle(p);
      else if (e.kind === 'gust') airflow?.gust(.1);
    }
  }

  // Cars passing near the camera during the flight.
  const carWorld = v();
  const lastPass = new Map();
  let lastAnyPass = -10;
  function carPasses(cameraPosition, now) {
    const sim = city?.traffic?.sim;
    if (!audio || !sim) return;
    const { radius, cooldown } = config.audio.carPass;
    const y = city.roads?.levels?.road ?? -.27;
    for (let i = 0; i < sim.vehicles.length; i++) {
      carWorld.set(sim.poses[i * 4], y + .6, sim.poses[i * 4 + 1]);
      city.group.localToWorld(carWorld);
      const d = carWorld.distanceTo(cameraPosition);
      if (d > radius || now - (lastPass.get(i) ?? -99) < 6 || now - lastAnyPass < cooldown) continue;
      lastPass.set(i, now);
      lastAnyPass = now;
      const index = i;
      audio.carPass(() => {
        const p = new THREE.Vector3(sim.poses[index * 4], y + .6, sim.poses[index * 4 + 1]);
        return city.group.localToWorld(p).toArray();
      });
    }
  }

  // --- outdoor setup: far plane, city detail, ambient birds -----------------
  const bedroomFar = threeCamera.far;
  const bedroomNear = threeCamera.near;
  let outdoor = null;
  function setOutdoor(on) {
    if (outdoor === on) return;
    outdoor = on;
    threeCamera.far = on ? Math.max(bedroomFar, config.outdoorFar) : bedroomFar;
    threeCamera.near = bedroomNear;
    threeCamera.updateProjectionMatrix();
    hooks.ambientBirds?.(!on);
    if (city) {
      void city.setDetail(on ? 'full' : 'window');
      city.setParkSky?.(on);
    }
  }
  const outdoorState = state => at(state) >= at(S.INITIALIZING) && at(state) < at(S.BED_REVEAL);
  setOutdoor(outdoorState(opening.state));

  // Interior cull: while the camera is outdoors and the window is not in view,
  // nothing of the bedroom can be seen (the city's house shell wraps it), so
  // the room is not drawn at all. Lossless — it returns the moment the window
  // enters the frustum.
  const windowBox = new THREE.Box3();
  {
    const op = anchors.get('opening.window_opening');
    const half = (op?.halfWidth ?? .4) * 2 + .3;
    windowBox.setFromCenterAndSize(new THREE.Vector3().fromArray(op?.position ?? contact.toArray()), new THREE.Vector3(half * 2, 1.6, 1.2));
  }
  const frustum = new THREE.Frustum();
  const clip = new THREE.Matrix4();
  // Selective: only meshes wholly inside the bedroom volume (never the sky,
  // lights, walkers or the city). `hooks.interior` is no longer used: the
  // ancestor-sibling hiding it did took the whole outdoor world with it.
  const roomVolume = city?.window?.room;
  const cull = roomVolume ? createInteriorCull(THREE, {
    root: parent, room: roomVolume, exclude: [city?.group, bird.object3D, threeCamera.parent]
  }) : null;
  let interiorShown = true;
  function setInterior(show) {
    if (interiorShown === show) return;
    interiorShown = show;
    cull?.set(show);
    // Prop and garment batches derive their instances' visibility from the
    // source meshes the cull just toggled: re-sync, or the instances keep the
    // state of the moment they last synced (props missing after the window).
    hooks.interiorChanged?.(show);
  }
  const windowCentre = windowBox.getCenter(new THREE.Vector3());
  const windowWidth = Math.max(windowBox.max.x - windowBox.min.x, windowBox.max.z - windowBox.min.z);
  const cameraPosition = new THREE.Vector3();
  function updateInterior(state) {
    if (!outdoorState(state) || at(state) >= at(S.LOOKING_INSIDE)) { setInterior(true); return; }
    threeCamera.updateMatrixWorld();
    clip.multiplyMatrices(threeCamera.projectionMatrix, threeCamera.matrixWorldInverse);
    setInterior(shouldDrawInterior({
      inFrustum: frustum.setFromProjectionMatrix(clip).intersectsBox(windowBox),
      width: windowWidth, distance: threeCamera.getWorldPosition(cameraPosition).distanceTo(windowCentre),
      minDegrees: config.interiorMinDegrees ?? 0, wasShown: interiorShown
    }));
  }

  // Depth precision outdoors. With the bedroom's 2.5 cm near plane and a
  // 420 m far plane, the road paint, kerbs and lot layers (a few mm apart)
  // z-fight from the sky shots. Nothing is ever closer to the camera than the
  // bird it frames, so the near plane follows a fraction of that distance.
  const nearBird = new THREE.Vector3();
  function updateNear(camera) {
    let near = bedroomNear;
    if (outdoor) {
      const distance = camera.distanceTo(bird.object3D.getWorldPosition(nearBird));
      near = THREE.MathUtils.clamp(distance * config.nearFraction, bedroomNear, config.outdoorNearMax);
    }
    if (Math.abs(near - threeCamera.near) < threeCamera.near * .05) return;
    threeCamera.near = near;
    threeCamera.updateProjectionMatrix();
  }

  // Dev guard: the camera must never clip into the city or the room.
  const guard = o.clearance;
  const reported = new Set();
  const samples = [];

  const unsubscribe = [
    opening.on('state', ({ state }) => {
      schedule = new Map(scheduleOf(opening.timeline).map(row => [row.state, row.start]));
      setOutdoor(outdoorState(state));
      if (!outdoorState(state)) setInterior(true);
      if (state === S.CITY_ESTABLISHING) audio?.cityIn();
      if (state === S.MAIN_MENU_IDLE) audio?.cityOut(.8);   // reached by skip: the street falls quiet
      if (state === S.WAKE_UP || state === S.FIRST_PERSON_GAMEPLAY) bird.object3D.visible = false;
    }),
    opening.on('cue', cue => {
      if (cue.kind !== 'sound') return;
      if (cue.id === 'room-bed-in') audio?.cityMuffled();
      if (cue.id === 'city-bed-out') audio?.cityOut();
    })
  ];

  return {
    plan, events, city, interiorCull: cull, credits,
    /** True while the bedroom furniture is not drawn (the room cannot be seen). */
    get interiorHidden() { return !interiorShown; },
    get birdTime() { return birdTime; },
    get samples() { return samples; },
    /** Every frame after opening.tick(dt). */
    tick(delta) {
      const state = opening.state;
      const index = at(state);
      const visible = opening.active && index > at(S.INITIALIZING) && index < at(S.WAKE_UP);
      // Keep the frozen route-start bird out of the title hold (and the small
      // pre-launch delay of the dolly); it joins in as the dolly begins.
      const birdWaiting = state === S.CITY_ESTABLISHING || (state === S.BIRD_FOLLOW && opening.clock < titleBirdDelay);
      bird.object3D.visible = visible && !birdWaiting;
      if (opening.active && index > at(S.INITIALIZING)) updateInterior(state);
      if (!visible) { credits.hide(); return; }
      const before = birdTime;
      if (!(schedule.has(state) && Number.isFinite(durationOf(opening.timeline, state)))) perchClock += delta;
      sync();
      credits.tick({ frame: bird.frame, camera: threeCamera });
      fireEvents(before, birdTime);
      const camera = threeCamera.getWorldPosition(tmp.b);
      updateNear(camera);
      if (index < at(S.WINDOW_LANDING)) {
        if (index >= at(S.BIRD_FOLLOW)) audio?.airspeed(bird.frame?.speed ?? 0);
        carPasses(camera, birdTime);
      }
      audio?.tick();
      if (outdoorState(state) && index > at(S.INITIALIZING)) {
        samples.push({ t: +birdTime.toFixed(3), state, position: camera.toArray().map(x => +x.toFixed(3)) });
        if (guard && samples.length % 3 === 0) {
          const report = checkCameraClearance([samples.at(-1)], guard);
          for (const hit of report.violations) {
            const key = state + hit.tag;
            if (reported.has(key)) continue;
            reported.add(key);
            console.error('[opening] camera clearance', JSON.stringify(hit));
          }
        }
      }
    },
    dispose() {
      offs.forEach(off => off());
      unsubscribe.forEach(off => off());
      credits.dispose();
      setOutdoor(false);
      setInterior(true);
      bird.dispose();
    }
  };
}
