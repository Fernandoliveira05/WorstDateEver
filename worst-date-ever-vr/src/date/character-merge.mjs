/**
 * Merge a character's flat-colour skinned primitives into one draw call.
 *
 * The Quaternius GLBs split each character into 9-17 primitives (one per
 * material): body, head, hair, eyes, feet, clothes. Every primitive is its own
 * SkinnedMesh, so a venue with seven characters submitted ~70 skinned draws and
 * updated the same skeleton once per piece (see skeleton-share.mjs).
 *
 * This module bakes each primitive's material colour into a COLOR_0 attribute
 * and concatenates position/normal/uv/skinIndex/skinWeight/index into one
 * geometry. The merged mesh keeps the original skeleton and bind matrix, so
 * animation is unchanged. Each source primitive is recorded in
 * `mesh.userData.regions`, which face-rig.js and the candy tinting use instead
 * of looking meshes up by material name.
 *
 * Kept free of three.js imports: the namespace is injected so the merge can be
 * unit tested headlessly.
 */

const EMPTY_REGION = Object.freeze({
  mesh: '', material: '', vertexStart: 0, vertexCount: 0, indexStart: 0, indexCount: 0, color: 0xffffff
});

function materialOf(mesh) {
  return Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
}

function sameBones(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function sourceColor(THREE, mesh, material, attribute, index) {
  const color = material?.color?.clone?.() ?? new THREE.Color(0xffffff);
  if (!attribute) return color;
  const multiply = attribute.itemSize === 4
    ? new THREE.Color(attribute.getX(index), attribute.getY(index), attribute.getZ(index)).multiplyScalar(attribute.getW(index))
    : new THREE.Color(attribute.getX(index), attribute.getY(index), attribute.getZ(index));
  return color.multiply(multiply);
}

/**
 * Merge every visible SkinnedMesh bound to the same skeleton as the first one.
 * Returns `{ mesh, regions, originals }`; the original meshes are removed from
 * the graph but their geometry/material objects are left intact for rollback.
 */
export function mergeCharacterSkins(THREE, root, { name = 'Character', material: materialOverride = null } = {}) {
  const candidates = [];
  root?.traverse?.(object => {
    if (object.isSkinnedMesh && object.visible !== false && object.skeleton && object.geometry) candidates.push(object);
  });
  if (candidates.length < 2) {
    const only = candidates[0] ?? null;
    return { mesh: only, regions: only?.userData?.regions ?? [], originals: [] };
  }

  const skeleton = candidates[0].skeleton;
  // GLTF exporters can emit a separate Skeleton object per primitive with the
  // same bone objects but inverse-bind matrices that differ by float noise
  // (~6e-5 on Caio). The joint order is what the skinIndex attribute means, so
  // those pieces can share the first skeleton safely.
  const sources = candidates.filter(mesh => mesh.bindMatrix.equals(candidates[0].bindMatrix) &&
    (mesh.skeleton === skeleton || sameBones(mesh.skeleton.bones, skeleton.bones)));
  if (sources.length < 2) return { mesh: sources[0] ?? null, regions: sources[0]?.userData?.regions ?? [], originals: [] };

  let vertexCount = 0;
  let indexCount = 0;
  for (const mesh of sources) {
    const geometry = mesh.geometry;
    vertexCount += geometry.attributes.position.count;
    indexCount += geometry.index ? geometry.index.count : geometry.attributes.position.count;
  }

  const position = new Float32Array(vertexCount * 3);
  const normal = new Float32Array(vertexCount * 3);
  const uv = new Float32Array(vertexCount * 2);
  const color = new Float32Array(vertexCount * 3);
  const skinIndex = new Uint16Array(vertexCount * 4);
  const skinWeight = new Float32Array(vertexCount * 4);
  const index = new Uint32Array(indexCount);
  const regions = [];

  let vertexOffset = 0;
  let indexOffset = 0;
  const baked = new THREE.Color();
  for (const mesh of sources) {
    const geometry = mesh.geometry;
    const attributes = geometry.attributes;
    const count = attributes.position.count;
    const material = materialOf(mesh);
    const colorAttribute = attributes.color ?? null;
    const region = {
      mesh: mesh.name || 'Skinned mesh',
      material: material?.name || '',
      vertexStart: vertexOffset,
      vertexCount: count,
      indexStart: indexOffset,
      indexCount: geometry.index ? geometry.index.count : count,
      color: material?.color?.getHex?.() ?? 0xffffff
    };
    regions.push(region);

    if (attributes.position) position.set(attributes.position.array.subarray(0, count * 3), vertexOffset * 3);
    if (attributes.normal) normal.set(attributes.normal.array.subarray(0, count * 3), vertexOffset * 3);
    else {
      geometry.computeVertexNormals?.();
      if (geometry.attributes.normal) normal.set(geometry.attributes.normal.array.subarray(0, count * 3), vertexOffset * 3);
    }
    if (attributes.uv) uv.set(attributes.uv.array.subarray(0, count * 2), vertexOffset * 2);
    for (let i = 0; i < count; i++) {
      baked.copy(sourceColor(THREE, mesh, material, colorAttribute, i));
      color[(vertexOffset + i) * 3] = baked.r;
      color[(vertexOffset + i) * 3 + 1] = baked.g;
      color[(vertexOffset + i) * 3 + 2] = baked.b;
      const sk = attributes.skinIndex;
      const sw = attributes.skinWeight;
      for (let j = 0; j < 4; j++) {
        skinIndex[(vertexOffset + i) * 4 + j] = sk?.getComponent?.(i, j) ??
          sk?.getX?.(i) ?? 0;
        skinWeight[(vertexOffset + i) * 4 + j] = sw?.getComponent?.(i, j) ??
          sw?.getX?.(i) ?? (j === 0 ? 1 : 0);
      }
    }
    if (geometry.index) {
      const sourceIndex = geometry.index;
      for (let i = 0; i < sourceIndex.count; i++) index[indexOffset + i] = sourceIndex.getX(i) + vertexOffset;
    } else {
      for (let i = 0; i < count; i++) index[indexOffset + i] = vertexOffset + i;
    }
    vertexOffset += count;
    indexOffset += region.indexCount;
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(position, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  merged.setAttribute('color', new THREE.BufferAttribute(color, 3));
  merged.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
  merged.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));
  merged.setIndex(new THREE.BufferAttribute(index, 1));
  merged.computeBoundingSphere();
  merged.computeBoundingBox();

  let material = materialOverride;
  if (!material) {
    const first = materialOf(sources[0]);
    material = first?.clone?.() ?? new THREE.MeshStandardMaterial();
    material.name = `${name} palette`;
    if (material.color) material.color.setHex(0xffffff);
    material.vertexColors = true;
    if (material.map) { material.map = null; material.needsUpdate = true; }
  }

  const first = sources[0];
  const parent = first.parent ?? root;
  const mesh = new THREE.SkinnedMesh(merged, material);
  mesh.name = name;
  mesh.position.copy(first.position);
  mesh.quaternion.copy(first.quaternion);
  mesh.scale.copy(first.scale);
  mesh.castShadow = sources.some(source => source.castShadow);
  mesh.receiveShadow = sources.some(source => source.receiveShadow);
  mesh.frustumCulled = first.frustumCulled;
  mesh.renderOrder = first.renderOrder;
  mesh.bind(skeleton, first.bindMatrix.clone());
  mesh.userData.regions = regions;
  mesh.userData.mergedCharacter = true;
  mesh.userData.sourceNames = regions.map(region => region.mesh);

  for (const source of sources) source.removeFromParent();
  parent.add(mesh);
  return { mesh, regions, originals: sources };
}

/** Region addressed by material and/or source mesh name. */
export function findRegion(regions, matcher) {
  if (!regions) return null;
  for (const region of regions) if (matcher(region.material, region.mesh, region)) return region;
  return null;
}

/**
 * Desaturate a merged character's baked region colours in place. The merged
 * palette material is white, so `material.color` can no longer carry the QTE
 * / candy tint: the authored hue lives in the COLOR_0 attribute, per region.
 * `original` is a copy of that attribute before any tint (see venue.js
 * tintWorld); passing amount 0 restores the authored colours.
 */
export function tintRegionColors(mesh, original, amount) {
  const attribute = mesh?.geometry?.attributes?.color;
  if (!attribute || !original || original.length !== attribute.array.length) return false;
  const weight = Math.max(0, Math.min(1, Number(amount) || 0));
  const array = attribute.array;
  for (let i = 0; i < array.length; i += 3) {
    const r = original[i], g = original[i + 1], b = original[i + 2];
    const luminance = r * .2126 + g * .7152 + b * .0722;
    array[i] = r + (luminance - r) * weight;
    array[i + 1] = g + (luminance - g) * weight;
    array[i + 2] = b + (luminance - b) * weight;
  }
  attribute.needsUpdate = true;
  return true;
}
