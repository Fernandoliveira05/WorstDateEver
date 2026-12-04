/**
 * Bedroom mirror budget. The Reflector renders the whole bedroom a second time
 * into its own target every frame; at 288x448 it cost 20-40 ms of CPU per
 * second in the night bedroom. The mirror is a small wall object, so it can
 * update less often, at a smaller resolution and only while the player is near
 * and facing it. On the headset the reflection pass is already disabled
 * (bedroom-scenery uses the static stereo plane), so this is desktop/desktop-XR
 * headroom that also keeps the pre-entry frames cheap.
 */
export const MIRROR_TEXTURE_SIZE = Object.freeze({ width: 192, height: 300 });

/** Frames between reflection updates: near/facing, mid-distance, far. */
export function mirrorRenderInterval({ distance = 0, facing = 1 } = {}) {
  if (distance > 7) return 12;
  if (distance < 3.5 && facing > .25) return 2;
  return 4;
}

/** True when `frame` is the next scheduled reflection update. */
export function mirrorFrameDue(frame, lastFrame, interval) {
  if (!Number.isFinite(frame)) return false;
  return lastFrame < 0 || frame - lastFrame >= Math.max(1, interval);
}

/** Facing factor: 1 when the view points straight at the mirror, negative behind it. */
export function mirrorFacing(cameraPosition, viewDirection, mirrorPosition) {
  if (!cameraPosition || !viewDirection || !mirrorPosition) return -1;
  const dx = mirrorPosition.x - cameraPosition.x;
  const dy = mirrorPosition.y - cameraPosition.y;
  const dz = mirrorPosition.z - cameraPosition.z;
  const length = Math.hypot(dx, dy, dz) || 1;
  return (dx * viewDirection.x + dy * viewDirection.y + dz * viewDirection.z) / length;
}
