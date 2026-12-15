// These orders are for the transparent render queue. Physical meshes keep
// their normal depth test. Only overlays that must stay readable bypass it.
export const UI_LAYER = Object.freeze({
  worldEffect: 2000,
  screenShade: 3000,
  screenFlash: 3100,
  worldCue: 3200,
  worldCard: 3300,
  worldCardText: 3310,
  hudPanel: 4000,
  hudMeter: 4050,
  hudText: 4100,
  modal: 9000,
  modalText: 9010,
  menu: 9100,
  menuPointer: 9110,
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
  offsetY: -.74,
  width: 1.23,
  height: .235,
  canvasWidth: 1476,
  canvasHeight: 282,
  bodyMaxPx: 54,
  bodyMinPx: 52,
  statusHeight: .116,
  statusCanvas: 174
});

/** End-of-date summary. Modal, spawned by yaw only, lazily re-centred. */
export const END_SCREEN = Object.freeze({
  distance: 1.6,
  // World-space card (VR scale). Desktop scales the same card up to fill a
  // comfortable 16:9 overlay without changing the texture resolution.
  width: 1.90,
  height: .76,
  desktopScale: 1.85,
  vrScale: 1,
  canvasWidth: 1600,
  canvasHeight: 620,
  bodyPx: 61,
  bodyMinPx: 44,
  titlePx: 94,
  eyebrowPx: 38,
  cuePx: 46,
  // Centre the panel a touch below the eyes.
  drop: .04,
  backdropSize: 12
});

/** Main menu card distance; yaw-only so a tilted head does not tip the menu. */
export const MENU_UI = Object.freeze({
  distance: 1.45,
  width: .69
});

/** Angular size of a physical height seen from `distance` metres, in degrees. */
export function angularDegrees(height, distance) {
  if (!(height > 0) || !(distance > 0)) return 0;
  return 2 * Math.atan(height / (2 * distance)) * 180 / Math.PI;
}

/** Angular height (degrees) of a font painted into a texture on a plane. */
export function fontDegrees({ fontPx, canvasHeight, planeHeight, distance }) {
  return angularDegrees(fontPx / canvasHeight * planeHeight, distance);
}

/** Push the panel center far enough out to leave room for its visible surface. */
export function clampViewDistance(target, viewer, min = UI_VIEW.minDistance) {
  const x = target.x - viewer.x, y = target.y - viewer.y, z = target.z - viewer.z;
  const distance = Math.hypot(x, y, z);
  if (distance >= min) return target;
  if (distance < 1e-8) return target.copy(viewer).addScaledVector(panelForward, min);
  return target.set(viewer.x + x * min / distance, viewer.y + y * min / distance,
    viewer.z + z * min / distance);
}

const panelForward = { x: 0, y: 0, z: -1 };
const up = { x: 0, y: 1, z: 0 };

export function comfortDistance(distance) {
  return Math.min(UI_VIEW.comfortMax, Math.max(UI_VIEW.comfortMin, distance));
}

/** A level world-space panel that stays put through small head movements. */
export function createPanelFollow(THREE, options = {}) {
  const distance = comfortDistance(options.distance ?? UI_VIEW.comfortMin);
  const drop = options.drop ?? 0;
  const cosRecenter = Math.cos(options.recenterAngle ?? UI_VIEW.recenterAngle);
  const recenterMove = options.recenterMove ?? UI_VIEW.recenterMove;
  const damp = options.damp ?? UI_VIEW.followDamp;
  const headAnchor = new THREE.Vector3();
  const anchorPosition = new THREE.Vector3();
  const anchorYaw = new THREE.Quaternion();
  const yaw = new THREE.Quaternion();
  const forward = new THREE.Vector3();
  const currentOffset = new THREE.Vector3();
  const nextPosition = new THREE.Vector3();
  let placed = false;

  return {
    update(object, headPosition, headQuaternion, dt) {
      forward.copy(panelForward).applyQuaternion(headQuaternion).setY(0);
      // Keep the last usable yaw at the pole, where a forward vector cannot
      // distinguish between headings. A first placement uses neutral yaw.
      if (forward.lengthSq() > 1e-8) yaw.setFromAxisAngle(up, Math.atan2(-forward.x, -forward.z));
      forward.copy(panelForward).applyQuaternion(yaw);

      currentOffset.copy(object.position).sub(headPosition);
      const currentDistance = currentOffset.length();
      const outsideBand = currentDistance < UI_VIEW.comfortMin || currentDistance > UI_VIEW.comfortMax;
      const turned = Math.cos(yaw.angleTo(anchorYaw)) < cosRecenter;
      const moved = headPosition.distanceToSquared(headAnchor) > recenterMove ** 2;
      if (!placed || turned || moved || outsideBand) {
        headAnchor.copy(headPosition);
        anchorPosition.copy(headPosition).addScaledVector(forward, distance);
        anchorPosition.y -= drop;
        anchorYaw.copy(yaw);
      }

      const alpha = 1 - Math.exp(-damp * Math.max(0, dt));
      nextPosition.copy(object.position).lerp(anchorPosition, alpha);
      const nextDistance = nextPosition.distanceTo(headPosition);
      // A turn past the panel or a teleport can send a straight-line
      // interpolation through the player. Reposition directly in that case.
      if (!placed || outsideBand || currentOffset.dot(forward) <= 0 ||
          nextDistance < UI_VIEW.comfortMin || nextDistance > UI_VIEW.comfortMax) {
        object.position.copy(anchorPosition);
        object.quaternion.copy(anchorYaw);
      } else {
        object.position.copy(nextPosition);
        object.quaternion.slerp(anchorYaw, alpha);
      }
      placed = true;
    },
    reset() {
      placed = false;
      yaw.identity();
    }
  };
}

/**
 * Put a mesh into a HUD band: no depth test/write (so props can never cut it),
 * transparent and sorted at `layer`.
 */
export function applyUiLayer(mesh, layer, { depthTest = false } = {}) {
  mesh.renderOrder = layer;
  const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
  for (const material of materials) {
    material.depthTest = depthTest;
    material.depthWrite = false;
    material.transparent = true;
    if (!depthTest) material.fog = false;
  }
  return mesh;
}
