// Controlled vibration of the real iClona while it lies on the bedside table.
// The offset is a pure, bounded function of time around the phone's rest pose:
// it can never accumulate drift, slide off the table or fall. The physics body
// is moved (not just the mesh) so batching/visibility stay in sync, and the
// exact rest pose is restored on stop.

export const VIBRATION_PROFILES = Object.freeze({
  // First ring: gentle, short bursts.
  soft: Object.freeze({ on: .62, off: .5, slide: .0017, lift: .0006, yaw: .03, tilt: .008, buzz: 31, ramp: .06 }),
  // Second ring: insistent alarm, longer bursts, small pauses.
  strong: Object.freeze({ on: .95, off: .28, slide: .0034, lift: .0011, yaw: .06, tilt: .016, buzz: 37, ramp: .04 })
});

/** Burst envelope 0..1 for time t (seconds) — 0 between bursts. */
export function burstEnvelope(t, profile) {
  const period = profile.on + profile.off;
  const local = ((t % period) + period) % period;
  if (local >= profile.on) return 0;
  const ramp = profile.ramp;
  const rise = Math.min(1, local / ramp);
  const fall = Math.min(1, (profile.on - local) / ramp);
  return Math.min(rise, fall);
}

/** Bounded pose offset { x, z, y, yaw, roll, pitch, envelope } in the table plane. */
export function vibrationOffset(t, profile, gain = 1) {
  const e = burstEnvelope(t, profile) * gain;
  if (e <= 0) return { x: 0, y: 0, z: 0, yaw: 0, roll: 0, pitch: 0, envelope: 0 };
  const w = profile.buzz * Math.PI * 2;
  // Incommensurate partials read as a motor buzz instead of a clean sine.
  const a = Math.sin(w * t), b = Math.sin(w * 1.37 * t + 1.1), c = Math.sin(w * .71 * t + 2.3);
  // A slow wander inside each burst — still bounded by `slide`.
  const wander = Math.sin(t * 5.3) * .5;
  return {
    x: profile.slide * e * (.55 * a + .25 * c + .2 * wander),
    z: profile.slide * e * (.5 * b + .3 * a - .2 * wander),
    y: profile.lift * e * Math.max(0, b),
    yaw: profile.yaw * e * (.6 * c + .4 * wander),
    roll: profile.tilt * e * a,
    pitch: profile.tilt * e * b,
    envelope: e
  };
}

/**
 * @param THREE
 * @param {{ prop }} target  the phone's physics prop (scenePhysics.props.get(id))
 * @param {{ onBurst?: (strength:number, profileName:string) => void }} [hooks]
 */
export function createPhoneVibration(THREE, { prop }, hooks = {}) {
  const rest = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  const spin = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const position = new THREE.Vector3();
  let profileName = null, profile = null, clock = 0, gain = 0, target = 0, lastEnvelope = 0;
  let captured = false;
  let settleFrames = 0;
  const ZERO = Object.freeze({ x: 0, y: 0, z: 0, yaw: 0, roll: 0, pitch: 0, envelope: 0 });

  /** Back to the exact rest pose; the body sleeps once the mesh has synced. */
  function settle() {
    if (prop.held) return;
    apply(ZERO);
    settleFrames = 2;
  }

  function capture() {
    // The settled pose on the table (the authored pose floats a few mm above
    // it and would drop on release), captured before the first buzz.
    rest.position.copy(prop.body.position);
    rest.quaternion.copy(prop.body.quaternion);
    captured = true;
  }

  function apply(offset) {
    const { body } = prop;
    position.set(offset.x, offset.y, offset.z).add(rest.position);
    euler.set(offset.pitch, offset.yaw, offset.roll, 'YXZ');
    spin.setFromEuler(euler);
    body.position.set(position.x, position.y, position.z);
    const q = spin.multiply(rest.quaternion);
    body.quaternion.set(q.x, q.y, q.z, q.w);
    body.velocity?.setZero?.();
    body.angularVelocity?.setZero?.();
    body.aabbNeedsUpdate = true;
    body.wakeUp?.();
  }

  return {
    get active() { return Boolean(profile) && (target > 0 || gain > .001); },
    get profile() { return profileName; },
    start(name = 'soft') {
      if (prop.held) return false;
      if (!captured || (!profile && settleFrames === 0)) capture();
      profileName = name;
      profile = VIBRATION_PROFILES[name] ?? VIBRATION_PROFILES.soft;
      clock = 0;
      target = 1;
      return true;
    },
    stop() { target = 0; },
    /** Ends immediately and snaps back to the exact rest pose. */
    reset() {
      target = gain = 0;
      profile = profileName = null;
      if (!captured || prop.held) return;
      settle();
    },
    get rest() { return { position: rest.position.toArray(), quaternion: rest.quaternion.toArray() }; },
    tick(delta) {
      if (settleFrames > 0 && !profile) {
        if (prop.held) settleFrames = 0;
        else if (--settleFrames === 0) {
          apply(ZERO);
          prop.body.velocity?.setZero?.();
          prop.body.angularVelocity?.setZero?.();
          prop.body.sleep?.();
        } else apply(ZERO);
      }
      if (!profile) return null;
      if (prop.held) { profile = profileName = null; target = gain = 0; return null; }
      clock += delta;
      gain += (target - gain) * Math.min(1, delta * (target > gain ? 18 : 10));
      const offset = vibrationOffset(clock, profile, gain);
      if (offset.envelope > .5 && lastEnvelope <= .5) hooks.onBurst?.(gain, profileName);
      lastEnvelope = offset.envelope;
      apply(offset);
      if (target === 0 && gain < .002) {
        const stopped = profileName;
        profile = profileName = null;
        gain = 0;
        settle();
        hooks.onStop?.(stopped);
      }
      return offset;
    }
  };
}
