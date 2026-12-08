#!/usr/bin/env node
// Carry/stack metrics with a physical (controller) hand.
//
// For the laundry basket (empty and loaded), the dessert plate with its
// biscuits, and stacked pairs (book on book, box on box; plus singles as a
// control) this scenario lets the scene settle so resting bodies fall asleep,
// grabs the bottom object the way a controller does (physicalHands.setPose +
// grab + updateGrab every frame) and records:
//   reach      time for the body to land within 1 cm / 5 deg of the hold target
//   lift       0.4 m eased lift (peak ~1 m/s), settle time afterwards, steady vertical sag
//   follow     steady lag while the hand moves at 0.5 and 1.5 m/s (0.7 m, eased ends)
//   handGap    how far the rendered (physical) hand is pulled off the controller
//   glitches   NaN, per-frame jumps > 5 cm, releases (slip/overload), cargo lost
//
// WDE_QA_DIST=dist-carry node tools/game-qa/qa-carry-stack.mjs

import { runScenario } from './lib/runtime-harness.mjs';
import { installPageApi } from './lib/runtime-page-api.mjs';

const cases = process.argv.slice(2).filter(arg => arg !== '--trace');
const trace = process.argv.includes('--trace');
const forceZone = process.env.QA_ZONE || '';

await runScenario('carry-stack', async ({ evaluate }) => {
  await evaluate(installPageApi);
  return evaluate(`(() => {
    const only = ${JSON.stringify(cases)};
    const tracing = ${trace};
    const forceZone = ${JSON.stringify(forceZone)};
    const q = window.__qa;
    const THREE = q.THREE;
    const physics = q.physics;
    const hands = physics.physicalHands;
    const dt = 1 / 72;
    let clock = 0;
    let cases = 0;
    const eye = q.camera.getWorldPosition(new THREE.Vector3());
    // Clear floor patch in front of the spawn point for the stacks.
    // (Open floor beside the spawn point; the bed corner is at x < -0.23, z < -0.09.)
    const spot = new THREE.Vector3(eye.x + .4, 0, eye.z - .35);
    const parked = new THREE.Vector3(eye.x + 1.6, 0, eye.z + .4);

    function settle(seconds) { q.tick(Math.round(seconds / dt)); clock += seconds; }
    function aabb(prop) { prop.body.aabbNeedsUpdate = true; prop.body.updateAABB(); return prop.body.aabb; }
    // Rest a prop on the floor at (x, z), or congruently on top of another
    // (same body origin xz and orientation, so identical props stack flush).
    function restOn(prop, below, x, z, rotation = new THREE.Quaternion()) {
      const turn = below ? new THREE.Quaternion().copy(below.body.quaternion) : rotation;
      const lift = below ? aabb(below).upperBound.y : 0;
      if (below) { x = below.body.position.x; z = below.body.position.z; }
      q.place(prop, new THREE.Vector3(x, 0, z), turn);
      const box = aabb(prop);
      q.place(prop, new THREE.Vector3(x, prop.body.position.y - box.lowerBound.y + lift + .002, z), turn);
    }
    function holdTarget(held) {
      const offset = held.seat?.offset ?? held.gripOffset ?? held.offset;
      const rotationTarget = held.orientation.clone().multiply(held.seat?.rotation ?? held.rotation);
      return { p: offset.clone().applyQuaternion(held.orientation).add(held.point), q: rotationTarget };
    }

    function run(name, { grabId, setup, cargo = [] }) {
      physics.release('right', false, 'input');
      hands.clear();
      const out = { name };
      setup();
      settle(3);
      const prop = q.prop(grabId);
      const sleeping = [grabId, ...cargo].filter(id => q.prop(id).body.sleepState === 2);
      out.sleepingBeforeGrab = sleeping;
      // Cargo really resting on/in the grabbed body before the grab.
      const settled = aabb(prop);
      out.cargoInPlace = cargo.filter(id => {
        const { x, y, z } = q.prop(id).body.position;
        return x >= settled.lowerBound.x && x <= settled.upperBound.x && z >= settled.lowerBound.z &&
          z <= settled.upperBound.z && y > prop.body.position.y;
      }).length;
      if (tracing) out.setupDebug = { lower: [settled.lowerBound, settled.upperBound].map(v => [v.x, v.y, v.z].map(n => +n.toFixed(3))),
        cargo: cargo.map(id => { const b = q.prop(id).body; b.updateAABB();
          return [b.position, b.aabb.lowerBound, b.aabb.upperBound].map(v => [v.x, v.y, v.z].map(n => +n.toFixed(3))); }) };
      // Controller grab on an authored zone that faces the player or up:
      // contact on the zone, wrist 9 cm out along its normal (plus a little up).
      const bodyRotation = new THREE.Quaternion().copy(prop.body.quaternion);
      const bodyPosition = new THREE.Vector3().copy(prop.body.position);
      const zones = (prop.def.gripZones ?? []).filter(zone => zone.right_hand_allowed)
        .map(zone => ({ zone, normal: new THREE.Vector3(...zone.local_normal).normalize().applyQuaternion(bodyRotation),
          anchor: new THREE.Vector3(...zone.local_position_m).applyQuaternion(bodyRotation).add(bodyPosition) }))
        .sort((a, b) => (b.normal.z + b.normal.y * .5) - (a.normal.z + a.normal.y * .5))
        .filter(entry => !forceZone || entry.zone.zone_id === forceZone);
      let contact, wrist, grabbed = false;
      let rotation = new THREE.Quaternion();
      const pose = () => { hands.setPose('right', wrist, rotation, clock, wrist, { open: false }); };
      for (const { zone, normal, anchor } of zones) {
        contact = anchor.clone();
        // Dry grab (no physical hand) reads the authored wrist pose for this
        // zone; the real approach then arrives in that pose, as a player whose
        // hand is lined up with the handle does.
        hands.clear();
        rotation = new THREE.Quaternion();
        const probe = anchor.clone().addScaledVector(normal, .09);
        if (!physics.grab('right', contact, rotation, prop, { from: probe, wrist: probe })) continue;
        const dry = physics.hand.get('right');
        const authoredWrist = dry.grip.position.clone().applyQuaternion(bodyRotation).add(bodyPosition);
        const authoredRotation = bodyRotation.clone().multiply(dry.grip.orientation);
        physics.release('right', false, 'input');
        q.place(prop, bodyPosition, bodyRotation);
        // Restore the pre-grab sleep state the dry grab woke.
        for (const id of [grabId, ...cargo]) if (sleeping.includes(id)) q.prop(id).body.sleep();
        rotation = authoredRotation;
        wrist = authoredWrist.clone();
        // The tracked hand exists before it reaches the object: spawn it away
        // and sweep it in, as a real approach does.
        const goal = wrist.clone();
        const away = goal.clone().addScaledVector(normal, .25).add(new THREE.Vector3(0, .25, 0));
        for (let i = 0; i <= 24; i++) { clock += dt; wrist = away.clone().lerp(goal, Math.min(1, i / 18)); pose(); q.tick(1); }
        out.physicalHand = Boolean(hands.get('right'));
        out.approachGapCm = hands.get('right') ? +(hands.get('right').body.position.distanceTo(goal) * 100).toFixed(2) : null;
        grabbed = physics.grab('right', contact, rotation, prop, { from: wrist, wrist });
        (out.attempts ??= []).push([zone.zone_id, out.physicalHand, grabbed,
          grabbed ? null : physics.canReachPoint(wrist, contact, new Set([prop.body]))]);
        if (grabbed) { out.zone = zone.zone_id; break; }
      }
      out.grabbed = grabbed;
      if (!grabbed) { out.zones = zones.length; return out; }
      const held = physics.hand.get('right');
      q.clearLog();
      const startLocal = new Map(cargo.map(id => {
        const b = q.prop(id).body;
        const l = prop.body.pointToLocalFrame(q.cv(b.position.x, b.position.y, b.position.z));
        return [id, new THREE.Vector3(l.x, l.y, l.z)];
      }));
      let last = prop.body.position.clone();
      let frameIndex = 0;
      let maxJump = 0, nan = false, maxGap = 0, maxCargoDrift = 0, maxCargoSpeed = 0;
      const frame = point => {
        clock += dt;
        wrist = point;
        pose();
        physics.updateGrab('right', contactBase.clone().add(point.clone().sub(wristStart)), rotation);
        q.tick(1);
        const p = prop.body.position;
        if (![p.x, p.y, p.z].every(Number.isFinite)) nan = true;
        maxJump = Math.max(maxJump, p.distanceTo(last));
        last = p.clone();
        const hand = hands.get('right');
        if (hand) maxGap = Math.max(maxGap, hand.body.position.distanceTo(hand.position));
        for (const id of cargo) {
          const b = q.prop(id).body;
          const l = prop.body.pointToLocalFrame(q.cv(b.position.x, b.position.y, b.position.z));
          maxCargoDrift = Math.max(maxCargoDrift, new THREE.Vector3(l.x, l.y, l.z).distanceTo(startLocal.get(id)));
          maxCargoSpeed = Math.max(maxCargoSpeed, b.velocity.length());
        }
        if (!physics.hand.get('right')) return null;
        const target = holdTarget(held);
        if (tracing && (frameIndex++ % 4 === 0)) {
          const r = v => v ? [+v.x.toFixed(3), +v.y.toFixed(3), +v.z.toFixed(3)] : null;
          out.trace ??= [];
          out.trace.push({ f: frameIndex, wrist: r(point), handBody: r(hand?.body.position), prop: r(p), target: r(target.p),
            vel: +prop.body.velocity.length().toFixed(2),
            cargoOut: cargo.filter(id => new THREE.Vector3().copy(q.prop(id).body.position).distanceTo(new THREE.Vector3().copy(p)) > .3).length,
            asleep: cargo.filter(id => q.prop(id).body.sleepState === 2).length,
            touching: physics.world.contacts.filter(c => c.bi === prop.body || c.bj === prop.body)
              .map(c => (c.bi === prop.body ? c.bj : c.bi)).map(b => b.userData?.interactionId ?? b.type).join(',') });
        }
        return { error: target.p.distanceTo(new THREE.Vector3().copy(p)),
          angle: THREE.MathUtils.radToDeg(target.q.angleTo(new THREE.Quaternion().copy(prop.body.quaternion))),
          sag: target.p.y - p.y };
      };
      const wristStart = wrist.clone();
      const contactBase = contact.clone();
      // 1. Reach: wrist still, time until within 1 cm / 5 deg for 6 frames.
      const reach = (frames, at) => {
        let streak = 0, first = null, sample;
        for (let i = 0; i < frames; i++) {
          sample = frame(at);
          if (!sample) return { lost: true };
          streak = sample.error < .01 && sample.angle < 5 ? streak + 1 : 0;
          if (streak === 6 && first === null) first = (i - 5) * dt;
        }
        return { seconds: first === null ? null : +first.toFixed(3), finalErrorCm: +(sample.error * 100).toFixed(2),
          finalAngleDeg: +sample.angle.toFixed(1), sagCm: +(sample.sag * 100).toFixed(2) };
      };
      // Natural pickup: the wrist rises 15 cm in 0.25 s (cosine ease, peak 1.2 g), then holds still.
      const pickup = wristStart.clone().add(new THREE.Vector3(0, .15, 0));
      const pickupFrames = Math.round(.25 / dt);
      const ease = t => .5 - Math.cos(Math.PI * Math.min(1, t)) * .5;
      let streak = 0, reached = null, sample = null;
      for (let i = 1; i <= 216 && physics.hand.get('right'); i++) {
        sample = frame(i <= pickupFrames ? wristStart.clone().lerp(pickup, ease(i / pickupFrames)) : pickup.clone());
        if (!sample) break;
        streak = i > pickupFrames && sample.error < .01 && sample.angle < 5 ? streak + 1 : 0;
        if (streak === 6 && reached === null) reached = (i - 5) * dt;
      }
      out.reach = sample ? { seconds: reached === null ? null : +reached.toFixed(3),
        finalErrorCm: +(sample.error * 100).toFixed(2), finalAngleDeg: +sample.angle.toFixed(1),
        sagCm: +(sample.sag * 100).toFixed(2) } : { lost: true };
      wristStart.copy(pickup);
      contactBase.add(new THREE.Vector3(0, .15, 0));
      // 2. Lift 0.4 m with a cosine ease over 0.6 s (peak ~1 m/s), then hold.
      const liftFrames = Math.round(.6 / dt);
      let liftLag = 0;
      for (let i = 1; i <= liftFrames && physics.hand.get('right'); i++) {
        const s = frame(wristStart.clone().add(new THREE.Vector3(0, .4 * ease(i / liftFrames), 0)));
        if (s) liftLag = Math.max(liftLag, s.error);
      }
      const lifted = wristStart.clone().add(new THREE.Vector3(0, .4, 0));
      out.lift = physics.hand.get('right') ? { maxLagCm: +(liftLag * 100).toFixed(2), settle: reach(108, lifted) } : { lost: true };
      // 3. Follow at 0.5 and 1.5 m/s over 0.6 m sideways and back.
      out.follow = {};
      let base = lifted.clone();
      for (const speed of [.5, 1.5]) {
        if (!physics.hand.get('right')) break;
        // 0.15 s ease-in, cruise, 0.15 s ease-out over 0.7 m; lag is sampled
        // over the cruise only. Out toward the player (free space) at 0.5 m/s,
        // back to the start at 1.5 m/s.
        const ramp = .15, rampDistance = speed * ramp / 2, length = .7;
        const cruise = (length - 2 * rampDistance) / speed, total = cruise + 2 * ramp;
        const travel = t => t < ramp ? speed * t * t / (2 * ramp)
          : t < ramp + cruise ? rampDistance + speed * (t - ramp)
          : rampDistance + speed * cruise + speed * (t - ramp - cruise) - speed * (t - ramp - cruise) ** 2 / (2 * ramp);
        const frames = Math.round(total / dt);
        const lags = [];
        const towardPlayer = new THREE.Vector3(eye.x - lifted.x, 0, eye.z - lifted.z).normalize();
        const direction = towardPlayer.multiplyScalar(speed === .5 ? 1 : -1);
        for (let i = 1; i <= frames; i++) {
          const t = Math.min(total, i * dt);
          const s = frame(base.clone().addScaledVector(direction, travel(t)));
          if (!s) break;
          if (t > ramp + .1 && t <= ramp + cruise) lags.push(s.error);
        }
        base = base.clone().addScaledVector(direction, length);
        const steady = lags;
        out.follow[speed] = physics.hand.get('right') ? {
          meanLagCm: +(steady.reduce((a, b) => a + b, 0) / Math.max(1, steady.length) * 100).toFixed(2),
          maxLagCm: +(Math.max(...lags) * 100).toFixed(2), settle: reach(108, base.clone()) } : { lost: true };
      }
      out.glitches = { nan, maxJumpCm: +(maxJump * 100).toFixed(2), maxHandGapCm: +(maxGap * 100).toFixed(2),
        releases: q.events('release').map(e => e.reason ?? 'release'),
        stillHeld: Boolean(physics.hand.get('right')) };
      if (cargo.length) {
        const bodyY = prop.body.position.y;
        out.glitches.cargoMaxDriftCm = +(maxCargoDrift * 100).toFixed(2);
        out.glitches.cargoMaxSpeed = +maxCargoSpeed.toFixed(2);
        out.glitches.cargoLost = cargo.filter(id => {
          const b = q.prop(id).body;
          return b.position.distanceTo(prop.body.position) > .35 || b.position.y < bodyY - .12;
        });
      }
      physics.release('right', false, 'input');
      hands.clear();
      settle(1);
      // Clear the floor patch for the next case.
      [grabId, ...cargo].forEach((id, i) => q.place(q.prop(id),
        new THREE.Vector3(eye.x + ((cases % 6) - 2.5) * .35, .3, eye.z + .55 + i * .35)));
      cases++;
      settle(.5);
      return out;
    }

    const results = [];
    const basket = q.prop('laundry-basket');
    const blocks = basket.profile.modules.Container.contents;
    const basketPose = q.bodyPose(basket);
    const blockPoses = new Map(blocks.map(id => [id, q.bodyPose(q.prop(id))]));
    const resetBasket = full => {
      q.place(basket, basketPose.p, basketPose.q);
      blocks.forEach((id, i) => full ? q.place(q.prop(id), blockPoses.get(id).p, blockPoses.get(id).q)
        : q.place(q.prop(id), parked.clone().add(new THREE.Vector3(i * .09, .05, 0))));
    };
    const plate = q.prop('wde_106');
    const biscuits = plate.profile.modules.Container.contents;
    const want = name => !only.length || only.includes(name);
    const platePose = q.bodyPose(plate);
    const biscuitPoses = new Map(biscuits.map(id => [id, q.bodyPose(q.prop(id))]));
    // The plate (and its biscuits, same relative layout) on the clear floor patch.
    const plateSetup = () => {
      const lift = new THREE.Vector3(spot.x - platePose.p.x, 0, spot.z - platePose.p.z);
      restOn(plate, null, spot.x, spot.z, new THREE.Quaternion().copy(plate.body.quaternion));
      lift.y = plate.body.position.y - platePose.p.y;
      for (const id of biscuits) q.place(q.prop(id), biscuitPoses.get(id).p.clone().add(lift).add(new THREE.Vector3(0, .004, 0)), biscuitPoses.get(id).q);
    };
    if (want('plate-biscuits')) results.push(run('plate-biscuits', { grabId: 'wde_106', setup: plateSetup, cargo: biscuits }));
    if (want('basket-full')) results.push(run('basket-full', { grabId: 'laundry-basket', setup: () => resetBasket(true), cargo: blocks }));
    if (want('basket-empty')) results.push(run('basket-empty', { grabId: 'laundry-basket', setup: () => resetBasket(false) }));
    const pair = (name, lower, upper, rotation) => {
      if (want(name + '-stack')) results.push(run(name + '-stack', { grabId: lower, cargo: [upper], setup: () => {
        restOn(q.prop(lower), null, spot.x, spot.z, rotation);
        settle(.5);
        restOn(q.prop(upper), q.prop(lower));
      } }));
      if (want(name + '-single')) results.push(run(name + '-single', { grabId: lower, setup: () => {
        restOn(q.prop(upper), null, parked.x, parked.z - .5, rotation);
        restOn(q.prop(lower), null, spot.x, spot.z, rotation);
      } }));
    };
    // Books lie flat (their thin side is local x).
    const flat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
    pair('book', 'shelf-book-4', 'shelf-book-3', flat);
    pair('box', 'wardrobe-storage-box-1', 'wardrobe-storage-box-2', new THREE.Quaternion());
    return { pass: true, spot: spot.toArray().map(v => +v.toFixed(2)), results };
  })()`);
});
