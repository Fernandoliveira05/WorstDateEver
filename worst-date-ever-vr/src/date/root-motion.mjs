/**
 * Root-motion extraction for authored character clips.
 *
 * Roxo's rig (and the other Blender-exported team characters) carry the
 * horizontal travel on the `Root` bone (position in the armature frame, Y up)
 * and the facing on `Hips` (a child of Root, whose own frame is Z up). A clip
 * that steps or turns (Stand_Up_From_Floor rises 0.21 m forward,
 * Stand_Disgust_Leave turns 120 degrees) therefore ends with the body away from
 * the actor origin. Cross-fading that into Walk, which is authored in place
 * facing +Z, pops the whole body back by the clip's travel.
 *
 * extractRootMotion() moves that travel onto the actor instead: it returns an
 * in-place copy of the clip (Root kept above the origin, Hips without the yaw
 * about the vertical) and a sampler for the extracted motion. Playing the copy
 * while placing the actor at `sample(t)` reproduces the authored world pose
 * exactly; at the end the body is back over the actor origin, facing +Z, so
 * it hands to Walk/Idle without a pop.
 */

/** Signed angle of the twist of `q` about the unit axis `u` (radians). */
export function twistAngle(q, u) {
  const along = q.x * u.x + q.y * u.y + q.z * u.z;
  return 2 * Math.atan2(along, q.w);
}

const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle));

/**
 * @param THREE
 * @param clip           an AnimationClip of the rig
 * @param options.root   Root bone name (horizontal travel)
 * @param options.hips   Hips bone name (yaw), a direct child of Root
 * @param options.yaw    also extract the facing (default true)
 * @param options.fps    resampling rate of the rewritten tracks
 * @returns {{ clip, duration, sample(t, out?) }|null} null if the clip has no
 *   Root position track. `sample` returns { x, z, yaw }: the actor-frame
 *   offset and the turn (about +Y) relative to the clip's first frame.
 */
export function extractRootMotion(THREE, clip, { root = 'Root', hips = 'Hips', yaw = true, fps = 60 } = {}) {
  const find = name => clip.tracks.find(track => track.name === name);
  const rootPosition = find(root + '.position');
  if (!rootPosition) return null;
  const rootRotation = find(root + '.quaternion');
  const hipsRotation = yaw ? find(hips + '.quaternion') : null;
  const positionAt = rootPosition.createInterpolant();
  const rootAt = rootRotation?.createInterpolant();
  const hipsAt = hipsRotation?.createInterpolant();
  const duration = clip.duration;
  const count = Math.max(2, Math.ceil(duration * fps) + 1);
  const times = new Float32Array(count);
  for (let i = 0; i < count; i++) times[i] = Math.min(duration, i / fps);
  times[count - 1] = duration;

  const p = new THREE.Vector3(), p0 = new THREE.Vector3();
  const r = new THREE.Quaternion(), h = new THREE.Quaternion(), twist = new THREE.Quaternion();
  const up = new THREE.Vector3();
  const motion = new Float32Array(count * 3); // x, z, yaw per sample
  const positions = new Float32Array(count * 3);
  const rotations = hipsRotation ? new Float32Array(count * 4) : null;
  p0.fromArray(positionAt.evaluate(0));
  let previous = 0, unwrapped = 0, start = 0;
  for (let i = 0; i < count; i++) {
    const t = times[i];
    p.fromArray(positionAt.evaluate(t));
    let angle = 0;
    if (hipsRotation) {
      if (rootAt) r.fromArray(rootAt.evaluate(t)); else r.identity();
      // The world vertical expressed in Root's frame (Hips' parent frame).
      up.set(0, 1, 0).applyQuaternion(r.clone().invert()).normalize();
      h.fromArray(hipsAt.evaluate(t));
      const raw = twistAngle(h, up);
      if (i === 0) { unwrapped = raw; start = raw; }
      else unwrapped += wrap(raw - previous);
      previous = raw;
      angle = unwrapped - start;
      // Hips without the turn: twist(-angle) * h, about Root's vertical.
      twist.setFromAxisAngle(up, -angle);
      h.premultiply(twist);
      rotations.set([h.x, h.y, h.z, h.w], i * 4);
    }
    // The travel since the first frame goes to the actor. Root keeps its
    // height and its first-frame horizontal offset (rotated back under the
    // extracted turn, so the composition reproduces the authored pose).
    const dx = p.x - p0.x, dz = p.z - p0.z;
    const c = Math.cos(-angle), s = Math.sin(-angle);
    positions.set([p0.x * c + p0.z * s, p.y, -p0.x * s + p0.z * c], i * 3);
    motion.set([dx, dz, angle], i * 3);
  }
  const tracks = clip.tracks.map(track => {
    if (track === rootPosition) return new THREE.VectorKeyframeTrack(track.name, times, positions);
    if (track === hipsRotation) return new THREE.QuaternionKeyframeTrack(track.name, times, rotations);
    return track.clone();
  });
  const inPlace = new THREE.AnimationClip(clip.name + '_inplace', duration, tracks);

  function sample(t, out = { x: 0, z: 0, yaw: 0 }) {
    const f = Math.max(0, Math.min(count - 1, Math.min(duration, Math.max(0, t)) * fps));
    const i = Math.min(count - 2, Math.floor(f));
    // The last interval may be shorter than 1/fps.
    const span = times[i + 1] - times[i];
    const k = span > 0 ? Math.max(0, Math.min(1, (Math.min(duration, Math.max(0, t)) - times[i]) / span)) : 0;
    out.x = motion[i * 3] + (motion[i * 3 + 3] - motion[i * 3]) * k;
    out.z = motion[i * 3 + 1] + (motion[i * 3 + 4] - motion[i * 3 + 1]) * k;
    out.yaw = motion[i * 3 + 2] + (motion[i * 3 + 5] - motion[i * 3 + 2]) * k;
    return out;
  }
  return { clip: inPlace, duration, sample };
}
