/**
 * Vertex-driven park wind.
 *
 * The first version of the park wrapped every tree, bush and patch of grass in
 * its own Group and rotated that group every frame. That looked fine but cost
 * a draw call per material per pivot (50 calls at the picnic venue). Here the
 * sway is baked into the geometry instead:
 *
 *  - every foliage vertex gets `swayWeight` (height above the object base,
 *    scaled by that object's amplitude), `swayPhase` and `swaySpeed`;
 *  - every foliage mesh uses one of two shared vertex-coloured materials whose
 *    `onBeforeCompile` displaces vertices by the shared `uWindTime` uniform;
 *  - because the geometries now have identical attribute sets, the normal
 *    static batching pass can merge all the foliage per material.
 *
 * Nothing in the scene graph moves, so the merged mesh can also be frozen like
 * the rest of the architecture.
 */

export const PARK_WIND_ATTRIBUTES = ['swayWeight', 'swayPhase', 'swaySpeed'];

const SWAY_VERTEX = `#include <begin_vertex>
  float parkWave = sin(uWindTime * swaySpeed + swayPhase);
  float parkCross = cos(uWindTime * swaySpeed * 0.73 + swayPhase + 0.9);
  transformed.x += parkWave * swayWeight;
  transformed.z += parkCross * swayWeight * 0.45;
`;

function patchWind(material, uniform) {
  // A single uniform object is shared by every wind material, so the venue
  // updates the clock once per frame instead of walking dozens of pivots.
  material.onBeforeCompile = shader => {
    shader.uniforms.uWindTime = uniform;
    shader.vertexShader = `uniform float uWindTime;
      attribute float swayWeight;
      attribute float swayPhase;
      attribute float swaySpeed;
    ` + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', SWAY_VERTEX);
  };
  material.customProgramCacheKey = () => 'park-wind-v1';
  return material;
}

function windMaterial(THREE, uniform, { roughness, metalness, name }) {
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness, metalness, vertexColors: true
  });
  material.name = name;
  return patchWind(material, uniform);
}

/**
 * Textured sources (bark, leaf atlases) keep their own material and UVs: the
 * shared vertex-colour material has no map, and baking only the base colour
 * turned every trunk flat beige. One patched clone per source material (and
 * tint) keeps those meshes mergeable with each other.
 */
function texturedWindMaterial(THREE, wind, source, tint) {
  wind.textured ??= new Map();
  const key = source.uuid + '|' + (tint ? tint.getHexString() : '');
  let material = wind.textured.get(key);
  if (!material) {
    material = source.clone();
    material.name = (source.name || 'material') + ' (park wind)';
    if (tint && material.color) material.color.copy(tint);
    patchWind(material, wind.uniform);
    wind.textured.set(key, material);
  }
  return material;
}

export function createParkWind(THREE) {
  const uniform = { value: 0 };
  return {
    uniform,
    foliage: windMaterial(THREE, uniform, { roughness: .9, metalness: 0, name: 'Park wind foliage' }),
    metal: windMaterial(THREE, uniform, { roughness: .33, metalness: .75, name: 'Park wind metal' })
  };
}

/**
 * Copy a mesh geometry into the compact attribute set the merged wind pass
 * uses, bake the source colour (and an optional pink tint) into vertex colours,
 * and add the per-vertex sway weights. The geometry is rebuilt as non-indexed
 * with only position/normal/colour/sway so every foliage mesh is mergeable no
 * matter which source GLB produced it.
 */
export function bakeParkWind(THREE, object, wind, {
  amplitude = .015, speed = .8, phase = 0
} = {}) {
  if (!object) return object;
  object.updateWorldMatrix(true, true);
  const bounds = new THREE.Box3().setFromObject(object);
  if (bounds.isEmpty()) return object;
  const baseY = bounds.min.y;
  const height = Math.max(.05, bounds.max.y - baseY);
  const vertex = new THREE.Vector3();
  const tint = new THREE.Color();
  object.traverse(mesh => {
    if (!mesh.isMesh || mesh.isSkinnedMesh) return;
    const source = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    if (!source) return;
    const base = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    const position = base.getAttribute('position');
    if (!position) { base.dispose(); return; }
    const normal = base.getAttribute('normal');
    const uv = base.getAttribute('uv');
    const textured = Boolean(source.map && uv);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', position.clone());
    if (normal) geometry.setAttribute('normal', normal.clone());
    if (textured) geometry.setAttribute('uv', uv.clone());

    const count = position.count;
    const colours = new Float32Array(count * 3);
    const weights = new Float32Array(count);
    const phases = new Float32Array(count);
    const speeds = new Float32Array(count);
    if (mesh.userData.parkWindColor != null) tint.set(mesh.userData.parkWindColor);
    else tint.copy(source.color ?? new THREE.Color(0xffffff));
    for (let i = 0; i < count; i++) {
      vertex.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
      const above = THREE.MathUtils.clamp((vertex.y - baseY) / height, 0, 1);
      // Quadratic falloff keeps trunks and the base of a bush still while the
      // canopy moves; the amplitude is baked in, so materials can be shared.
      weights[i] = above * above * amplitude;
      phases[i] = phase;
      speeds[i] = speed;
      colours[i * 3] = tint.r;
      colours[i * 3 + 1] = tint.g;
      colours[i * 3 + 2] = tint.b;
    }
    if (!textured) geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
    geometry.setAttribute('swayWeight', new THREE.BufferAttribute(weights, 1));
    geometry.setAttribute('swayPhase', new THREE.BufferAttribute(phases, 1));
    geometry.setAttribute('swaySpeed', new THREE.BufferAttribute(speeds, 1));
    base.dispose();

    mesh.geometry = geometry;
    mesh.material = textured
      ? texturedWindMaterial(THREE, wind, source, mesh.userData.parkWindColor != null ? tint : null)
      : (source.metalness ?? 0) > .5 ? wind.metal : wind.foliage;
    mesh.castShadow = false;
  });
  object.userData.parkWind = { amplitude, speed, phase };
  return object;
}

/** Update the single shared clock; every wind material reads it. */
export function updateParkWind(wind, time) {
  if (wind?.uniform) wind.uniform.value = time;
}
