import { BufferGeometry, Float32BufferAttribute, Vector3, Vector4 } from 'three';

/**
 * Bake a SkinnedMesh's current pose into a static BufferGeometry in the mesh's
 * own local frame, so a plain `Mesh` dropped at the same parent/transform
 * renders pixel-identically to the skinned draw.
 *
 * Reuses three's own skinning math (`SkinnedMesh.applyBoneTransform`), so the
 * bind matrix, per-bone matrixWorld and inverse-bind handling stay identical to
 * the shader. Only the vertex positions and normals change; every other
 * attribute (uv, color, …) is shared with the source geometry.
 */

/** The attributes the skinning itself owns; they must not be copied verbatim. */
const SKIN_ATTRIBUTES = new Set(['skinIndex', 'skinWeight']);

/**
 * @param {import('three').SkinnedMesh} skinned mesh whose bones' matrixWorld is
 *   already up to date (the garment is at rest when this runs).
 * @returns {import('three').BufferGeometry}
 */
export function bakeSkinnedGeometry(skinned) {
  const geometry = skinned.geometry;
  const source = geometry.attributes.position;
  const sourceNormal = geometry.attributes.normal;
  const count = source.count;

  const positions = new Float32Array(count * 3);
  const normals = sourceNormal ? new Float32Array(count * 3) : null;
  const point = new Vector3();
  const direction = new Vector4();

  for (let v = 0; v < count; v++) {
    point.fromBufferAttribute(source, v);
    skinned.applyBoneTransform(v, point);
    positions[v * 3] = point.x;
    positions[v * 3 + 1] = point.y;
    positions[v * 3 + 2] = point.z;

    if (normals) {
      direction.fromBufferAttribute(sourceNormal, v).setW(0);
      skinned.applyBoneTransform(v, direction);
      const length = Math.hypot(direction.x, direction.y, direction.z) || 1;
      normals[v * 3] = direction.x / length;
      normals[v * 3 + 1] = direction.y / length;
      normals[v * 3 + 2] = direction.z / length;
    }
  }

  const out = new BufferGeometry();
  out.setAttribute('position', new Float32BufferAttribute(positions, 3));
  if (normals) out.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  for (const [name, attribute] of Object.entries(geometry.attributes)) {
    if (name === 'position' || name === 'normal' || SKIN_ATTRIBUTES.has(name)) continue;
    out.setAttribute(name, attribute);
  }
  if (geometry.index) out.setIndex(geometry.index);
  out.computeBoundingSphere();
  out.computeBoundingBox();
  return out;
}
