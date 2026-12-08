/**
 * GLTFLoader gives every skinned primitive its own THREE.Skeleton, even when a
 * character's ten-odd pieces (body, head, hair, eyes…) are bound to the same
 * bones. Each Skeleton recomputes its bone matrices and re-uploads its bone
 * texture every frame: a date had 28 skeletons for 7 distinct bone sets.
 *
 * Rebinding pieces that share bones *and* inverse bind matrices to one
 * Skeleton is invisible (the shader reads identical matrices) and makes that
 * per-frame work proportional to characters, not to pieces.
 *
 * Kept free of three.js imports: it only uses SkinnedMesh/Skeleton methods.
 */

const EPSILON = 1e-6;

function sameInverses(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i].elements, y = b[i].elements;
    for (let j = 0; j < 16; j++) if (Math.abs(x[j] - y[j]) > EPSILON) return false;
  }
  return true;
}

function sameBones(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** Returns how many SkinnedMeshes were rebound to an existing skeleton. */
export function shareSkeletons(root) {
  const shared = [];
  let rebound = 0;
  root?.traverse?.(object => {
    if (!object.isSkinnedMesh || !object.skeleton) return;
    const skeleton = object.skeleton;
    const match = shared.find(candidate => candidate !== skeleton &&
      sameBones(candidate.bones, skeleton.bones) && sameInverses(candidate.boneInverses, skeleton.boneInverses));
    if (!match) {
      if (!shared.includes(skeleton)) shared.push(skeleton);
      return;
    }
    object.bind(match, object.bindMatrix);
    rebound++;
  });
  return rebound;
}
