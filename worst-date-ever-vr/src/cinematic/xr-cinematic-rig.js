// Immersive (WebXR) presentation of the opening cinematic: a comfortable VR
// cutscene. The headset pose is never overridden, so the user can look around
// freely the whole time. Each shot pose { position, target } drives only the
// player RIG (the parent of the tracked camera):
//
//   rig yaw      = heading(shot target − shot position) − head yaw (captured)
//   rig position = shot position − R(rig yaw) · head offset (captured)
//
// The head yaw and offset are captured when the rig engages and again at each
// shot (state) entry. The shot's look direction then lies in front of where
// the user is facing, and the head lands on the shot position. A new capture
// never snaps what the user sees: under black (gate, dips, blinks) it applies
// at once, otherwise the yaw and the offset blend in slowly.
//
// Comfort rules:
// - yaw only: no rig pitch or roll, so the horizon stays level. The shot FOV is ignored.
// - rig yaw changes only through slow, eased, rate-capped blends.
// - the rig never turns while the user is turning their head.
// - rig position follows the shot through a light low-pass, so speed changes stay gentle.
// - cuts longer than `cutDistance` blink to black. Short dips mark the two
//   perspective changes (into the bird's eyes, and back out to the house).
// - no vignette or tunnelling: the full field of view stays visible.
//
// Head-locked helpers render in both eyes: a black fade sphere centred on the
// eyes, the radial skip indicator and a text prompt.

export const XR_COMFORT = Object.freeze({
  /** Rig turn rate cap (rad/s) and smoothing time constant (s). At .3 rad/s
   *  the rig could not follow the city descent's turns (~.67 rad/s) and the
   *  bird slid out of the left edge of the view; 40°/s is still a gentle
   *  smooth turn. */
  maxYawRate: .7,
  yawSmoothing: .5,
  /** Head yaw rate (rad/s) above which the user counts as turning: the rig holds still. */
  headTurnHold: .35,
  /** Low-pass time constant (s) of the rig position; keeps speed changes gentle. */
  positionSmoothing: .3,
  /** Time constant (s) for blending a newly captured head offset in, while visible. */
  offsetBlend: .6,
  /** A single-frame shot jump larger than this is a cut: blink to black. */
  cutDistance: 1.2,
  /** Dip-to-black at perspective changes (state, centre in s, total length). */
  dips: Object.freeze([
    Object.freeze({ state: 'BIRD_POV_TRANSITION', at: 4.9, length: .45 }),   // into the bird's eyes
    Object.freeze({ state: 'HOUSE_APPROACH', at: 1.2, length: .45 })         // out to the house
  ]),
  /** Blink used when the rig engages mid-sequence or after a cut. */
  engageDip: .45,
  cutDip: .32,
  /** Phone menu viewpoint: head distance out from and above the phone (m). */
  phone: Object.freeze({ out: .42, up: .38 }),
  /** Seconds a skip button / pinch must be held. */
  skipHold: 1.5
});

const TAU = Math.PI * 2;

/** Heading of a horizontal direction: R_y(θ)·(0,0,1) has heading θ. */
export function headingOf(x, z) { return Math.atan2(x, z); }

export function wrapAngle(angle) {
  let a = (angle + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
}

/**
 * Smoothed, rate-capped step of the rig yaw toward `target`. It holds still
 * while the head turns faster than `headTurnHold` (rad/s).
 */
export function stepYaw(current, target, dt, { maxYawRate = XR_COMFORT.maxYawRate, yawSmoothing = XR_COMFORT.yawSmoothing,
  headTurnHold = XR_COMFORT.headTurnHold } = {}, headRate = 0) {
  if (dt <= 0 || Math.abs(headRate) > headTurnHold) return current;
  const error = wrapAngle(target - current);
  const wanted = error * (1 - Math.exp(-dt / Math.max(1e-3, yawSmoothing)));
  const cap = maxYawRate * dt;
  return wrapAngle(current + Math.max(-cap, Math.min(cap, wanted)));
}

/** Head yaw (heading of the view direction) from a local orientation quaternion. */
export function headYawOf(q) {
  // forward = q · (0, 0, −1)
  const { x, y, z, w } = q;
  const fx = -(2 * (x * z + w * y));
  const fz = -(1 - 2 * (x * x + y * y));
  return Math.hypot(fx, fz) < 1e-4 ? 0 : headingOf(fx, fz);
}

/** Rig yaw that turns the captured head forward onto the shot heading (or null). */
export function rigYawFor(shot, headYaw) {
  const dx = shot.tx - shot.px, dz = shot.tz - shot.pz;
  if (Math.hypot(dx, dz) < .05) return null;
  return wrapAngle(headingOf(dx, dz) - headYaw);
}

/** Rig position that puts the captured head offset exactly at the shot position. */
export function rigPositionFor(shot, offset, yaw, out = { x: 0, y: 0, z: 0 }) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  // R_y(θ)·(ox, oz): x' = ox·cos + oz·sin, z' = −ox·sin + oz·cos
  out.x = shot.px - (offset.x * c + offset.z * s);
  out.y = shot.py - offset.y;
  out.z = shot.pz - (-offset.x * s + offset.z * c);
  return out;
}

/** Black level of the configured perspective dips at (state, clock). */
export function dipLevel(state, clock, dips = XR_COMFORT.dips) {
  let level = 0;
  for (const dip of dips) {
    if (dip.state !== state) continue;
    const half = dip.length / 2;
    const ramp = Math.max(1e-3, dip.length * .3);
    level = Math.max(level, Math.min(1, Math.max(0, (half - Math.abs(clock - dip.at)) / ramp)));
  }
  return level;
}

/** The menu viewpoint: above and out from the phone, looking at it. */
export function phoneViewpoint(phone, toward, { out, up } = XR_COMFORT.phone) {
  let dx = toward[0] - phone[0], dz = toward[2] - phone[2];
  const length = Math.hypot(dx, dz) || 1;
  dx /= length; dz /= length;
  return { position: [phone[0] + dx * out, phone[1] + up, phone[2] + dz * out], target: [...phone] };
}

/**
 * @param THREE
 * @param o.rig           the player rig Object3D (parent of the camera entity)
 * @param o.cameraEntity  the A-Frame camera entity object3D (identity in XR)
 * @param o.viewCamera    the render PerspectiveCamera (head-locked children)
 * @param o.headPose      () => XRPose-like { transform: { position, orientation } } in rig space, or null
 * @param o.promptParent  world-space parent for the floating prompt (the scene)
 */
export function createXrCinematicRig(THREE, { rig, cameraEntity, viewCamera, headPose, promptParent = null, comfort = XR_COMFORT }) {
  let engaged = false;
  let savedY = 0;
  let captured = false;
  const offset = { x: 0, y: 1.6, z: 0 };        // offset in use (blends toward offsetGoal)
  const offsetGoal = { x: 0, y: 1.6, z: 0 };
  let headYaw = 0;          // captured head yaw (the shot heading lands here)
  let liveYaw = null;       // this frame's head yaw, for the turn detector
  let headRate = 0;
  let yaw = 0;
  let yawGoal = null;
  let blink = 0;            // remaining seconds of an engage/cut blink
  let blinkLength = 1;
  let fade = 0;
  let hasLast = false;
  let hasPlace = false;
  const last = { x: 0, y: 0, z: 0 };
  const shot = { px: 0, py: 0, pz: 0, tx: 0, tz: 0 };
  const place = { x: 0, y: 0, z: 0 };
  const smooth = { x: 0, y: 0, z: 0 };
  const flow = { x: 0, y: 0, z: 0 };       // low-passed shot velocity (feed-forward)
  const prevPlace = { x: 0, y: 0, z: 0 };

  // --- head-locked helpers -------------------------------------------------
  const helpers = new THREE.Group();
  helpers.name = 'Abertura · XR';
  viewCamera.add(helpers);

  const overlay = { transparent: true, depthTest: false, depthWrite: false, toneMapped: false };
  const fadeMaterial = new THREE.MeshBasicMaterial({ ...overlay, color: 0x000000, opacity: 0, side: THREE.BackSide, fog: false });
  // Radius must stay beyond the largest outdoor near plane (OPENING_SHOTS
  // outdoorNearMax = .6 m), or the near plane clips the black fade sphere and
  // a cut/dip blink renders as a black polygon patch instead of a full fade.
  const fadeSphere = new THREE.Mesh(new THREE.SphereGeometry(1.2, 24, 16), fadeMaterial);
  fadeSphere.name = 'Abertura · XR fade';
  fadeSphere.renderOrder = 9990;
  fadeSphere.frustumCulled = false;
  fadeSphere.visible = false;
  helpers.add(fadeSphere);

  const SKIP_SEGMENTS = 48;
  const skipRing = new THREE.Mesh(new THREE.RingGeometry(.03, .04, SKIP_SEGMENTS, 1, 0, TAU),
    new THREE.MeshBasicMaterial({ ...overlay, color: 0xf7efdf, opacity: .92 }));
  const skipTrack = new THREE.Mesh(new THREE.RingGeometry(.03, .04, SKIP_SEGMENTS, 1, 0, TAU),
    new THREE.MeshBasicMaterial({ ...overlay, color: 0x271836, opacity: .7 }));
  const skipGroup = new THREE.Group();
  skipGroup.position.set(0, -.11, -.5);
  skipGroup.rotation.z = Math.PI / 2;
  skipRing.renderOrder = 9996; skipTrack.renderOrder = 9995;
  skipRing.frustumCulled = skipTrack.frustumCulled = false;
  skipGroup.add(skipTrack, skipRing);
  skipGroup.visible = false;
  helpers.add(skipGroup);

  const promptCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  let promptTexture = null, promptMesh = null, promptText = '';
  let promptFollow = false;
  if (promptCanvas) {
    promptCanvas.width = 1024; promptCanvas.height = 256;
    promptTexture = new THREE.CanvasTexture(promptCanvas);
    promptTexture.colorSpace = THREE.SRGBColorSpace;
    promptMesh = new THREE.Mesh(new THREE.PlaneGeometry(.64, .16), new THREE.MeshBasicMaterial({ ...overlay, map: promptTexture }));
    promptMesh.name = 'Abertura · XR prompt';
    promptMesh.renderOrder = 9998;
    promptMesh.frustumCulled = false;
    promptMesh.visible = false;
  }

  const faceTmp = { eye: new THREE.Vector3(), at: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0),
    m: new THREE.Matrix4(), q: new THREE.Quaternion(), pq: new THREE.Quaternion(),
    forward: new THREE.Vector3(), goal: new THREE.Vector3() };
  /**
   * Keeps the floating prompt turned to the current eye. A prompt without a
   * fixed spot lazily follows the gaze (1.3 m ahead, slightly low).
   */
  function facePrompt(dt = 0) {
    if (!promptMesh?.visible || !promptMesh.parent) return;
    viewCamera.getWorldPosition(faceTmp.eye);
    if (promptFollow) {
      viewCamera.getWorldDirection(faceTmp.forward).setY(0);
      if (faceTmp.forward.lengthSq() > 1e-4) {
        faceTmp.forward.normalize();
        faceTmp.goal.copy(faceTmp.eye).addScaledVector(faceTmp.forward, 1.3);
        faceTmp.goal.y -= .08;
        promptMesh.parent.worldToLocal(faceTmp.goal);
        const k = dt > 0 ? 1 - Math.exp(-dt / .45) : 1;
        promptMesh.position.lerp(faceTmp.goal, k);
      }
    }
    promptMesh.getWorldPosition(faceTmp.at);
    faceTmp.m.lookAt(faceTmp.eye, faceTmp.at, faceTmp.up);
    faceTmp.q.setFromRotationMatrix(faceTmp.m);
    promptMesh.parent.getWorldQuaternion(faceTmp.pq).invert();
    promptMesh.quaternion.copy(faceTmp.pq.multiply(faceTmp.q));
  }

  function drawPrompt(title, detail) {
    const ctx = promptCanvas.getContext('2d');
    const { width: w, height: h } = promptCanvas;
    ctx.clearRect(0, 0, w, h);
    ctx.beginPath();
    ctx.roundRect(8, 8, w - 16, h - 16, 44);
    ctx.fillStyle = '#271836e8';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#c77c93';
    ctx.stroke();
    ctx.fillStyle = '#f7efdf';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '750 62px system-ui, sans-serif';
    ctx.fillText(title, w / 2, detail ? h * .38 : h / 2, w - 60);
    if (detail) {
      ctx.globalAlpha = .7;
      ctx.font = '600 34px system-ui, sans-serif';
      ctx.fillText(detail, w / 2, h * .72, w - 60);
      ctx.globalAlpha = 1;
    }
    promptTexture.needsUpdate = true;
  }

  // --- head sampling ----------------------------------------------------------
  /** Reads this frame's head pose; updates the head turn rate. Returns the transform or null. */
  function sampleHead(dt) {
    const t = headPose?.()?.transform;
    if (!t) return null;
    const now = headYawOf(t.orientation);
    if (liveYaw != null && dt > 0) {
      const rate = Math.abs(wrapAngle(now - liveYaw)) / dt;
      headRate += (rate - headRate) * (1 - Math.exp(-dt / .08));
    }
    liveYaw = now;
    return t;
  }

  /** Captures the head yaw and offset as the new shot alignment. */
  function capture(t, instant) {
    if (!t) return;
    offsetGoal.x = t.position.x; offsetGoal.y = t.position.y; offsetGoal.z = t.position.z;
    headYaw = liveYaw ?? headYawOf(t.orientation);
    captured = true;
    if (instant) {
      offset.x = offsetGoal.x; offset.y = offsetGoal.y; offset.z = offsetGoal.z;
      if (yawGoal != null) yaw = yawGoal;
    }
  }

  let realign = false;

  function engage() {
    if (engaged) return;
    engaged = true;
    savedY = rig.position.y;
    yaw = new THREE.Euler().setFromQuaternion(rig.quaternion, 'YXZ').y;
    // A-Frame zeroes the camera entity on enter-vr; make sure a desktop shot
    // pose left on it does not offset the head.
    if (cameraEntity) {
      cameraEntity.position.set(0, 0, 0);
      cameraEntity.quaternion.identity();
      cameraEntity.updateMatrix();
      cameraEntity.updateMatrixWorld(true);
    }
    captured = false;
    hasLast = false;
    hasPlace = false;
    startBlink(comfort.engageDip);
  }

  function startBlink(length) {
    blinkLength = length;
    blink = length;
  }

  function blinkLevel() {
    if (blink <= 0) return 0;
    const u = 1 - blink / blinkLength;           // 0 → 1 across the blink
    return Math.min(1, u / .3, (1 - u) / .3);
  }

  const api = {
    get engaged() { return engaged; },
    get yaw() { return yaw; },
    get fade() { return fade; },
    get headRate() { return headRate; },
    get headOffset() { return { ...offset }; },
    engage,
    /** Puts the rig back as it was before the cinematic took it (level, same yaw). */
    release({ restore = true } = {}) {
      if (!engaged) return;
      engaged = false;
      if (restore) {
        rig.position.y = savedY;
        rig.rotation.set(0, rig.rotation.y, 0, 'YXZ');
      }
      rig.updateMatrixWorld(true);
      api.setSkipProgress(0);
    },
    /** A new shot starts: align its look direction with where the user faces now. */
    shotEntry() { realign = true; },
    /** Request a short blink (cut). */
    blink(length = comfort.engageDip) { startBlink(length); },
    /**
     * Applies a shot pose for this frame. `black` is the controller's own
     * fade (gate, fade-in, dips); the rig adds its engage/cut blinks.
     */
    apply(pose, dt, black = 0) {
      if (!engaged) engage();
      if (blink > 0) blink = Math.max(0, blink - dt);
      const head = sampleHead(dt);
      if (!pose) {
        if (!captured || realign) { capture(head, true); realign = false; }
        api.setFade(Math.max(black, blinkLevel()));
        facePrompt(dt);
        return;
      }
      shot.px = pose.position.x; shot.py = pose.position.y; shot.pz = pose.position.z;
      shot.tx = pose.target.x; shot.tz = pose.target.z;
      let cut = false;
      if (hasLast) {
        const jump = Math.hypot(shot.px - last.x, shot.py - last.y, shot.pz - last.z);
        if (jump > comfort.cutDistance) { cut = true; if (blink <= 0) startBlink(comfort.cutDip); }
      }
      last.x = shot.px; last.y = shot.py; last.z = shot.pz;
      hasLast = true;
      const level = Math.max(black, blinkLevel());
      const dark = level > .97;
      // Align on engage and at each shot entry; under black it lands at once.
      if (!captured || realign) { capture(head, dark || !captured); realign = false; }
      const goal = rigYawFor(shot, headYaw);
      if (goal != null) yawGoal = goal;
      if (yawGoal != null) yaw = dark ? yawGoal : stepYaw(yaw, yawGoal, dt, comfort, headRate);
      // The head offset blends toward the captured one (no snap while visible).
      const k = dark ? 1 : 1 - Math.exp(-dt / comfort.offsetBlend);
      offset.x += (offsetGoal.x - offset.x) * k;
      offset.y += (offsetGoal.y - offset.y) * k;
      offset.z += (offsetGoal.z - offset.z) * k;
      rigPositionFor(shot, offset, yaw, place);
      // Gentle linear motion: the shot's velocity is itself low-passed (so
      // speed changes ease in) and fed forward, and the remaining error decays
      // with the same time constant. A plain low-pass trailed a moving shot by
      // speed × τ: at the bird's ~5 m/s the follow camera hung 1.6 m further
      // back in the headset than on screen. Cuts and black frames snap.
      if (!hasPlace || cut || dark || !(dt > 0)) {
        smooth.x = place.x; smooth.y = place.y; smooth.z = place.z;
        if (!hasPlace || cut) { flow.x = flow.y = flow.z = 0; }
        hasPlace = true;
      } else {
        const a = 1 - Math.exp(-dt / comfort.positionSmoothing);
        flow.x += ((place.x - prevPlace.x) / dt - flow.x) * a;
        flow.y += ((place.y - prevPlace.y) / dt - flow.y) * a;
        flow.z += ((place.z - prevPlace.z) / dt - flow.z) * a;
        smooth.x += flow.x * dt; smooth.y += flow.y * dt; smooth.z += flow.z * dt;
        smooth.x += (place.x - smooth.x) * a;
        smooth.y += (place.y - smooth.y) * a;
        smooth.z += (place.z - smooth.z) * a;
      }
      prevPlace.x = place.x; prevPlace.y = place.y; prevPlace.z = place.z;
      rig.position.set(smooth.x, smooth.y, smooth.z);
      rig.rotation.set(0, yaw, 0, 'YXZ');
      rig.updateMatrixWorld(true);
      api.setFade(level);
      facePrompt(dt);
    },
    setFade(level) {
      fade = Math.max(0, Math.min(1, level));
      fadeMaterial.opacity = fade;
      fadeSphere.visible = fade > .002;
    },
    setSkipProgress(progress) {
      const p = Math.max(0, Math.min(1, progress));
      skipGroup.visible = p > .001;
      skipRing.geometry.setDrawRange(0, Math.round(p * SKIP_SEGMENTS) * 6);
    },
    /**
     * Shows a floating prompt. `at`: world position (Vector3) or null to keep it
     * 1.3 m in front of the gaze (lazy follow). Falsy title hides it.
     */
    setPrompt(title, detail = '', at = null, parent = null) {
      if (!promptMesh) return;
      if (!title) { promptMesh.visible = false; promptText = ''; return; }
      promptFollow = !at;
      const key = title + '|' + detail;
      if (key !== promptText) { promptText = key; drawPrompt(title, detail); }
      const host = parent ?? promptParent ?? viewCamera.parent;
      if (promptMesh.parent !== host) host?.add(promptMesh);
      viewCamera.updateMatrixWorld(true);
      const eye = viewCamera.getWorldPosition(new THREE.Vector3());
      const forward = viewCamera.getWorldDirection(new THREE.Vector3()).setY(0);
      if (forward.lengthSq() < 1e-4) forward.set(0, 0, -1);
      forward.normalize();
      const world = at ? at.clone() : eye.clone().addScaledVector(forward, 1.3);
      promptMesh.parent.updateMatrixWorld(true);
      promptMesh.position.copy(promptMesh.parent.worldToLocal(world.clone()));
      promptMesh.visible = true;
      facePrompt(0);
    },
    get promptVisible() { return Boolean(promptMesh?.visible); },
    dispose() {
      helpers.removeFromParent();
      promptMesh?.removeFromParent();
    }
  };
  return api;
}
