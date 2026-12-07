/**
 * One layering and legibility scheme for every screen-space interface.
 *
 * three.js draws all opaque objects first, then the transparent queue sorted by
 * `renderOrder` and (inside one order) by distance. World props all live in the
 * default band, so an interface only has to pick a band above it. Newer props
 * can therefore never cover a HUD panel: they keep `renderOrder` 0 and the HUD
 * always draws later.
 *
 * Bands, bottom to top:
 *   world props/decal/labels → world-anchored interactables → screen dimmers →
 *   HUD panels → HUD text (the conversation input) → modal → transition fade.
 */
export const UI_LAYER = Object.freeze({
  // Physical world. Anything that is not an interface belongs here; the default
  // is 0, so props added later stay below every band below.
  worldProp: 0,
  worldLabel: 1000,       // in-world readable labels (menu cover, signage)
  worldCard: 2000,        // world-anchored interaction cards (choice menu)
  worldCardText: 2010,
  worldCue: 2200,         // world-anchored event cue above characters
  worldEffect: 2300,      // QTE cup, halo, minigame rings/particles
  // Full-screen camera overlays. They dim or flash the world but never cover
  // readable HUD text.
  screenShade: 3000,
  screenFlash: 3100,
  // Camera-attached HUD. Panels first, then the text the player is reading or
  // writing, then live meters that may sit next to it.
  hudPanel: 4000,
  hudMeter: 4050,
  hudText: 4100,
  // Blocking end-of-date screen and any future modal dialog.
  modal: 9000,
  modalText: 9010,
  // Scene cut / loading fade. The only layer above a modal.
  transition: 10000
});

/**
 * Comfort rules. Values are metres and degrees.
 * - Nothing readable is closer than `minDistance` to the eyes unless the
 *   player is holding it (phone, cup in hand).
 * - Body copy subtends at least `bodyDegrees`; secondary labels `auxDegrees`.
 * - Floating panels sit in the 1.2-2.0 m comfort band in front of the head.
 */
export const UI_VIEW = Object.freeze({
  minDistance: .5,
  comfortMin: 1.2,
  comfortMax: 2.0,
  bodyDegrees: 1.5,
  auxDegrees: 1.0,
  // A floating panel is only re-centred once the head leaves this cone, so it
  // does not swim while the player looks around.
  recenterAngle: .44,
  recenterMove: .38,
  followDamp: 5.5
});

/** Conversation caption (the text input/transcript field). */
export const CAPTION_UI = Object.freeze({
  distance: 1.48,
  width: 1.23,
  height: .235,
  canvasWidth: 1476,
  canvasHeight: 282,
  bodyMaxPx: 48,
  // A caption that has to shrink to fit three lines stays readable: at 1.48 m
  // 47 px of the 282 px texture is ~1.52 deg of angular height.
  bodyMinPx: 47,
  statusHeight: .085,
  statusCanvas: 128
});

/** End-of-date summary. Modal, spawned by yaw only, lazily re-centred. */
export const END_SCREEN = Object.freeze({
  distance: 1.6,
  width: 1.55,
  height: .60,
  canvasWidth: 1600,
  canvasHeight: 620,
  bodyPx: 61,
  bodyMinPx: 44,
  titlePx: 99,
  eyebrowPx: 34,
  cuePx: 35,
  // Centre the panel a touch below the eyes.
  drop: .04,
  background: 8
});

/** Main menu card distance; yaw-only so a tilted head does not tip the menu. */
export const MENU_UI = Object.freeze({
  distance: 1.45,
  width: .69,
  gazeAnchorDegrees: 27.5
});

/** Angular size of a physical height seen from `distance` metres, in degrees. */
export function angularDegrees(height, distance) {
  if (!(height > 0) || !(distance > 0)) return 0;
  return 2 * Math.atan(height / (2 * distance)) * 180 / Math.PI;
}

/** Physical height (metres) needed to subtend `degrees` at `distance`. */
export function physicalHeight(degrees, distance) {
  if (!(degrees > 0) || !(distance > 0)) return 0;
  return 2 * distance * Math.tan(degrees / 2 * Math.PI / 180);
}

/**
 * Canvas font pixel size that subtends `degrees` on a plane `planeHeight`
 * metres tall, `distance` metres away, painted into a `canvasHeight` px texture.
 */
export function fontPixels({ degrees, distance, planeHeight, canvasHeight }) {
  const metres = physicalHeight(degrees, distance);
  return Math.ceil(metres / planeHeight * canvasHeight);
}

/** Angular height (degrees) of a font painted into a texture on a plane. */
export function fontDegrees({ fontPx, canvasHeight, planeHeight, distance }) {
  return angularDegrees(fontPx / canvasHeight * planeHeight, distance);
}

/** Clamp `[x, y, z]` to be at least `min` metres from `viewer`. */
export function clampViewDistance(target, viewer, min = UI_VIEW.minDistance) {
  const dx = target[0] - viewer[0], dy = target[1] - viewer[1], dz = target[2] - viewer[2];
  const distance = Math.hypot(dx, dy, dz);
  if (distance >= min || distance === 0) return target;
  const scale = min / distance;
  return [viewer[0] + dx * scale, viewer[1] + dy * scale, viewer[2] + dz * scale];
}

export function comfortDistance(distance) {
  return Math.min(UI_VIEW.comfortMax, Math.max(UI_VIEW.comfortMin, distance));
}

/** Yaw-only copy of `source` (drops pitch and roll). */
export function yawOnlyQuaternion(THREE, source, target = new THREE.Quaternion()) {
  const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(source);
  const yaw = Math.atan2(-forward.x, -forward.z);
  return target.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
}

/** Position `distance` metres in front of the head's yaw, `drop` below the eyes. */
export function headPanelPose(THREE, headPosition, headQuaternion, { distance, drop = 0 },
  position = new THREE.Vector3(), quaternion = new THREE.Quaternion()) {
  quaternion.copy(yawOnlyQuaternion(THREE, headQuaternion));
  const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(quaternion);
  position.copy(headPosition).addScaledVector(forward, distance);
  position.y -= drop;
  return { position, quaternion };
}

/**
 * Keeps a floating panel in front of the head's yaw without swimming: the
 * anchor only moves when the player walks or turns past the comfort thresholds,
 * and the panel then damps towards the new pose. Pitch/roll never move it.
 */
export function createPanelFollow(THREE, options = {}) {
  const distance = comfortDistance(options.distance ?? UI_VIEW.comfortMin);
  const drop = options.drop ?? 0;
  const recenterAngle = options.recenterAngle ?? UI_VIEW.recenterAngle;
  const recenterMove = options.recenterMove ?? UI_VIEW.recenterMove;
  const damp = options.damp ?? UI_VIEW.followDamp;
  const anchor = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), head: new THREE.Vector3() };
  const pose = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  let placed = false;

  function targetFor(headPosition, headQuaternion) {
    return headPanelPose(THREE, headPosition, headQuaternion, { distance, drop },
      pose.position, pose.quaternion);
  }

  function forwardDot(headQuaternion) {
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(headQuaternion);
    const toPanel = anchor.position.clone().sub(anchor.head);
    toPanel.y = 0;
    if (toPanel.lengthSq() < 1e-8) return 1;
    toPanel.normalize();
    forward.y = 0;
    if (forward.lengthSq() < 1e-8) return 1;
    forward.normalize();
    return forward.dot(toPanel);
  }

  return {
    get placed() { return placed; },
    get distance() { return distance; },
    /** Latest anchor pose (useful for tests and layout assertions). */
    get anchor() { return anchor; },
    /** Re-centre immediately; call when the panel first appears. */
    snap(headPosition, headQuaternion) {
      placed = true;
      anchor.head.copy(headPosition);
      targetFor(headPosition, headQuaternion);
      anchor.position.copy(pose.position);
      anchor.quaternion.copy(pose.quaternion);
      return anchor;
    },
    /**
     * Move `object` towards the anchored pose. The anchor itself only moves
     * once the head walks away or turns outside the cone.
     */
    update(object, headPosition, headQuaternion, dt = null, { snap = false } = {}) {
      if (!placed || snap) {
        this.snap(headPosition, headQuaternion);
        object.position.copy(anchor.position);
        object.quaternion.copy(anchor.quaternion);
        return anchor;
      }
      const moved = anchor.head.distanceTo(headPosition) > recenterMove;
      if (moved || forwardDot(headQuaternion) < Math.cos(recenterAngle)) {
        anchor.head.copy(headPosition);
        targetFor(headPosition, headQuaternion);
        anchor.position.copy(pose.position);
        anchor.quaternion.copy(pose.quaternion);
      }
      // No timestep means "this caller is not animating": apply the anchored
      // pose immediately (the dead zone still prevents swimming).
      const alpha = dt == null || dt < 0 ? 1 :
        damp <= 0 ? 1 : 1 - Math.exp(-damp * Math.max(0, dt));
      object.position.lerp(anchor.position, alpha);
      object.quaternion.slerp(anchor.quaternion, alpha);
      return anchor;
    },
    reset() { placed = false; }
  };
}

/**
 * Put a mesh into a HUD band: no depth test/write (so props can never cut it),
 * transparent and sorted at `layer`.
 */
export function applyUiLayer(mesh, layer, { depthTest = false, transparent = true } = {}) {
  mesh.renderOrder = layer;
  const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
  for (const material of materials) {
    material.depthTest = depthTest;
    material.depthWrite = false;
    if (transparent) material.transparent = true;
  }
  return mesh;
}
