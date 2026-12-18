/**
 * Venue warm-up: make the first visible frame of a date cheap.
 *
 * Measured cause of the "game freezes when the date starts" report: the venue
 * was mounted and rendered in the same frame, so three.js linked every new
 * shader program synchronously (`getProgramInfoLog` waits for the driver) and
 * uploaded every texture inside that one frame — 0.8–3 s on desktop, several
 * times that on a Quest 2.
 *
 * While the coordinator holds the fade at black, this module:
 *   1. compiles every program the mounted scene needs with `compileAsync`
 *      (KHR_parallel_shader_compile: the driver links on its own threads and
 *      the main thread only polls), with the scene in its final light setup so
 *      the program cache keys match the real frames;
 *   2. renders only the fade layer meanwhile, so no frame touches a program
 *      that is still linking (the headset keeps head tracking on the fade);
 *   3. uploads textures a few milliseconds per frame.
 *
 * Kept free of three.js imports so it can be unit tested with plain objects.
 */

/** Camera layer that only the loading fade lives on while the venue warms. */
export const HOLD_LAYER = 31;

const TEXTURE_SLOTS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap',
  'alphaMap', 'bumpMap', 'lightMap', 'displacementMap', 'specularMap', 'envMap', 'matcap', 'gradientMap',
  'clearcoatMap', 'clearcoatNormalMap', 'clearcoatRoughnessMap', 'sheenColorMap', 'sheenRoughnessMap',
  'transmissionMap', 'thicknessMap', 'iridescenceMap', 'anisotropyMap', 'specularColorMap', 'specularIntensityMap'];

/** Every texture a subtree samples (material slots, shader uniforms and skeleton bone maps). */
export function collectTextures(root, filter = null) {
  const textures = new Set();
  const add = value => {
    if (value?.isTexture && !value.isRenderTargetTexture && !value.isVideoTexture) textures.add(value);
  };
  root?.traverse?.(object => {
    if (filter && !filter(object)) return;
    const materials = Array.isArray(object.material) ? object.material : object.material ? [object.material] : [];
    for (const material of materials) {
      for (const slot of TEXTURE_SLOTS) add(material[slot]);
      for (const uniform of Object.values(material.uniforms ?? {})) add(uniform?.value);
    }
    if (object.isSkinnedMesh && object.skeleton) {
      // three allocates and uploads the bone matrix DataTexture on the first
      // rendered frame of every skinned mesh.
      try {
        if (!object.skeleton.boneTexture) object.skeleton.computeBoneTexture?.();
      } catch { /* computed on the first frame */ }
      add(object.skeleton.boneTexture);
    }
  });
  return [...textures];
}

const renderable = object => Boolean(object && (object.isMesh || object.isPoints || object.isLine || object.isSprite));

function materialSignature(material) {
  if (!material) return '';
  // Custom shaders have their own source; keep them distinct by identity.
  if (material.isShaderMaterial || material.isRawShaderMaterial) return 'shader:' + material.uuid;
  const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
  const custom = hasOwn(material, 'onBeforeCompile') || hasOwn(material, 'customProgramCacheKey')
    ? String(material.customProgramCacheKey?.() ?? material.onBeforeCompile ?? '') : '';
  const slots = TEXTURE_SLOTS.map(slot => material[slot] ? String(material[slot].channel ?? 0) : 'x').join('');
  return [
    material.type, slots,
    material.defines ? JSON.stringify(material.defines) : '',
    material.vertexColors ? 1 : 0, material.flatShading ? 1 : 0, material.side,
    material.transparent ? 1 : 0, material.forceSinglePass ? 1 : 0,
    material.alphaTest > 0 ? 1 : 0, material.alphaHash ? 1 : 0, material.alphaToCoverage ? 1 : 0,
    material.wireframe ? 1 : 0, material.fog !== false ? 1 : 0, material.toneMapped !== false ? 1 : 0,
    material.depthWrite !== false ? 1 : 0, material.depthTest !== false ? 1 : 0, material.blending,
    material.premultipliedAlpha ? 1 : 0, material.normalMapType ?? 0,
    (material.transmission ?? 0) > 0 ? 1 : 0, (material.thickness ?? 0) > 0 ? 1 : 0,
    (material.attenuationDistance ?? 0) > 0 ? 1 : 0,
    (material.sheen ?? 0) > 0 ? 1 : 0, (material.clearcoat ?? 0) > 0 ? 1 : 0,
    (material.iridescence ?? 0) > 0 ? 1 : 0, (material.anisotropy ?? 0) > 0 ? 1 : 0,
    material.displacementScale ? 1 : 0, material.displacementBias ? 1 : 0,
    custom
  ].join('|');
}

/** Signature that separates three program variants of the same material. */
export function programSignature(object) {
  const material = object?.material;
  const materials = Array.isArray(material) ? material : material ? [material] : [];
  if (!materials.length) return null;
  const geometry = object.geometry;
  const attributes = geometry?.attributes ?? {};
  const morph = geometry?.morphAttributes ?? {};
  const kind = object.isSprite ? 'sprite' : object.isPoints ? 'points' : object.isLine ? 'line' : 'mesh';
  const colorAlpha = materials.some(m => m.vertexColors) && attributes.color?.itemSize === 4 ? 1 : 0;
  const tangents = attributes.tangent && materials.some(m => m.normalMap || m.anisotropy > 0) ? 1 : 0;
  return [
    materials.map(materialSignature).join(','), kind,
    attributes.uv ? 1 : 0,
    object.isSkinnedMesh ? 1 : 0, object.isInstancedMesh ? 1 : 0, object.isBatchedMesh ? 1 : 0,
    object.isInstancedMesh && object.instanceColor ? 1 : 0,
    morph.position?.length ?? 0, morph.normal?.length ?? 0, morph.color?.length ?? 0,
    colorAlpha, tangents
  ].join('|');
}

/**
 * Split light-free subtrees into individual renderable objects (one material
 * variant each). Linking a whole subtree in one renderer.compile() call is a
 * single unyielding task: a venue subtree holds 10-30 new programs and took
 * 200-400 ms on the transition frame. One mesh per call lets the warm-up yield
 * between programs.
 */
export function compileUnits(chunks) {
  const units = [];
  const seen = new Set();
  const visit = object => {
    if (!object || object.isLight) return;
    if (renderable(object)) {
      const key = programSignature(object);
      if (key && !seen.has(key)) {
        seen.add(key);
        units.push(object);
      }
      // A renderable parent still has traversable children (rare).
    }
    for (const child of object.children ?? []) visit(child);
  };
  for (const chunk of chunks ?? []) {
    if (!chunk) continue;
    if (renderable(chunk)) visit(chunk);
    else visit(chunk);
  }
  return units;
}

function geometryBytes(geometry) {
  let bytes = 0;
  for (const attribute of Object.values(geometry?.attributes ?? {})) {
    const array = attribute?.data?.array ?? attribute?.array;
    if (array?.byteLength) bytes += array.byteLength;
  }
  const index = geometry?.index?.array;
  if (index?.byteLength) bytes += index.byteLength;
  return bytes;
}

/**
 * Group one representative mesh per unique geometry into frame-sized upload
 * batches. Rendering a mesh is what makes three upload its buffers (there is
 * no public initGeometry); the caller renders one batch per real frame behind
 * the fade, so geometry never lands on the first visible frame.
 */
export function uploadBatches(root, { budgetBytes = 1024 * 1024, maxObjects = 16, exclude = null } = {}) {
  const seen = new Set();
  const batches = [];
  let current = [], bytes = 0;
  root?.traverse?.(object => {
    if (!renderable(object) || !object.geometry || exclude?.(object)) return;
    const geometry = object.geometry;
    if (seen.has(geometry.uuid)) return;
    seen.add(geometry.uuid);
    const size = geometryBytes(geometry);
    if (current.length && (bytes + size > budgetBytes || current.length >= maxObjects)) {
      batches.push(current);
      current = []; bytes = 0;
    }
    current.push(object);
    bytes += size;
  });
  if (current.length) batches.push(current);
  return batches;
}

function renderOnNextFrame(renderer, before, after) {
  return new Promise(resolve => {
    const original = renderer.render;
    if (typeof original !== 'function') { resolve(false); return; }
    let settled = false;
    let timer = null;
    const wrapped = function (...args) {
      if (settled) return original.apply(this, args);
      settled = true;
      if (timer) clearTimeout(timer);
      if (renderer.render === wrapped) renderer.render = original;
      let result;
      try {
        before?.();
      } catch { /* keep rendering */ }
      try { result = original.apply(this, args); }
      finally {
        try { after?.(); } catch { /* restore best effort */ }
        resolve(true);
      }
      return result;
    };
    renderer.render = wrapped;
    timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      if (renderer.render === wrapped) renderer.render = original;
      resolve(false);
    }, 1500);
  });
}

/**
 * Largest texture edge a venue uploads. A 2048² map with mipmaps is ~22 MB
 * of GPU memory and one ~50 ms upload call the main thread cannot split; at
 * the Quest 2's per-eye resolution a tabletop prop never shows more than
 * ~1000 texels across.
 */
export const MAX_TEXTURE_SIZE = 1024;

/** Size of a texture's image source, or null when it is not a plain image. */
export function textureSize(texture) {
  const image = texture?.image;
  if (!image || texture.isCompressedTexture || texture.isDataTexture || texture.isCubeTexture) return null;
  const width = image.width ?? image.naturalWidth;
  const height = image.height ?? image.naturalHeight;
  return width && height ? { width, height } : null;
}

/** Target size that keeps the aspect ratio with the longest edge at `max`. */
export function cappedSize({ width, height }, max = MAX_TEXTURE_SIZE) {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

async function capTexture(texture, max) {
  const size = textureSize(texture);
  if (!size || Math.max(size.width, size.height) <= max || typeof createImageBitmap !== 'function') return false;
  const image = texture.image;
  if (typeof ImageBitmap === 'undefined' || !(image instanceof ImageBitmap)) return false;
  const target = cappedSize(size, max);
  try {
    // Resized off the main thread; the original stays alive in case another
    // texture shares it.
    texture.image = await createImageBitmap(image, { resizeWidth: target.width, resizeHeight: target.height, resizeQuality: 'high' });
    texture.needsUpdate = true;
    return true;
  } catch {
    return false;
  }
}

const defaultNow = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const defaultYield = () => new Promise(resolve => setTimeout(resolve, 0));
// Programs whose first-use lookups already ran (WeakSet keyed on the program
// object, so it works for real renderers and test fakes without touching them).
const preparedPrograms = new WeakSet();

/**
 * Split a graph into subtrees that contain no light. Compiling such a subtree
 * against the whole scene (`renderer.compile(subtree, camera, scene)`) gathers
 * every light exactly once, so its programs get the same cache keys as a real
 * frame; a subtree holding a light would count that light twice.
 */
export function lightFreeChunks(root, out = []) {
  if (!root || root.isLight) return out;
  let lit = false;
  root.traverse(object => { if (object.isLight) lit = true; });
  if (!lit) out.push(root);
  else for (const child of root.children ?? []) lightFreeChunks(child, out);
  return out;
}

/**
 * Hide everything but the fade, then, a few milliseconds per frame:
 *   - upload the mounted subtree's textures (before any compile is queued:
 *     Chromium answers synchronous GL queries only after queued compiles);
 *   - queue every program of the scene for a parallel compile, chunk by chunk;
 *   - wait for the driver to finish linking without blocking;
 *   - run each program's "first use" (uniform/attribute lookup, info logs).
 * `around(fn)` wraps each compile call (e.g. to apply a light budget).
 * `chunks` overrides which subtrees are compiled (default: the whole scene).
 * Resolves once the next normal frame can render without a compile stall, or
 * after `timeoutMs` (a driver that never reports completion cannot block the
 * date). Camera layers are always restored.
 */
export async function warmVenue({
  renderer, scene, camera, fade, stage = scene, timeoutMs = 15000, sliceMs = 4,
  // Textures ship at their authored resolution (lossless asset policy), so
  // the runtime cap is off unless a caller opts in.
  now = defaultNow, nextSlice = defaultYield, around = fn => fn(), hold = true, maxTextureSize = 0, chunks = null,
  uploadBudgetBytes = 1024 * 1024, uploadMaxObjects = 16, shouldStop = null,
  uploadGeometry = false, uploadGeometryRoot = null, uploadFilter = null, textureFilter = null
}) {
  if (!renderer || !scene || !camera) return { compiled: false, textures: 0, programs: 0, ms: 0 };
  const started = now();
  const savedMask = camera.layers.mask;
  // Only a holding warm-up owns the camera mask. A background precompile
  // (hold: false) must never write it: the VR loading screen switches the
  // same camera to its own layer meanwhile, and restoring a stale mask hid
  // the loading panel so the immersive start never confirmed.
  const restore = () => { if (hold) camera.layers.mask = savedMask; };
  const stopped = () => Boolean(shouldStop?.());
  const late = () => now() - started > timeoutMs || stopped();
  let sliceStart = now();
  const pace = async () => {
    if (now() - sliceStart < sliceMs) return;
    await nextSlice();
    sliceStart = now();
  };
  // Without `hold` (background precompile) the frames keep rendering as
  // usual; only programs no visible object uses yet are being linked.
  const holdMask = 1 << HOLD_LAYER;
  const hide = () => { if (hold) camera.layers.mask = holdMask; };
  fade?.layers.enable(HOLD_LAYER);
  hide();
  const result = { compiled: false, timedOut: false, aborted: false, textures: 0, resized: 0, bounds: 0, programs: 0, uploaded: 0, uploadBatches: 0, ms: 0 };
  const timing = {}; let lapAt = started;
  const lap = name => { const t = now(); if (name) timing[name] = Math.round(t - lapAt); lapAt = t; };
  // `getUniforms()` runs three's first-use path. With the default
  // `debug.checkShaderErrors` it asks the driver for the program/shader info
  // logs even when linking succeeded: one synchronous ~70 ms stall per
  // program on the warm-up thread, which was the 64-114 ms date-entry long
  // task. The logs are only diagnostics; compile errors still reach the
  // console through the real frame path when this is restored.
  const debug = renderer.debug;
  const checkShaderErrors = debug?.checkShaderErrors;
  if (debug) debug.checkShaderErrors = false;
  try {
    // Cached by three after the first call; resolve it before the GPU process
    // has compiles queued so it costs one cheap round trip.
    renderer.capabilities?.getMaxAnisotropy?.();
    // The venue group carries the room, but the HUD lives under the camera and
    // the end screen under the scene: collect textures from both so none of
    // them uploads on the first visible frame.
    const textures = new Set();
    for (const root of [scene, stage]) for (const texture of collectTextures(root, textureFilter)) textures.add(texture);
    for (const texture of textures) {
      if (late()) break;
      if (maxTextureSize && await capTexture(texture, maxTextureSize)) result.resized++;
      try { renderer.initTexture?.(texture); } catch { /* the first real frame uploads it */ }
      result.textures++;
      if (late()) break;
      await pace();
    }
    lap('textures');
    // Frustum culling computes a skinned mesh's bounding sphere on its first
    // visible frame by skinning every vertex on the CPU; do it here instead.
    const skinned = [];
    stage.traverse?.(object => { if (object.isSkinnedMesh && !object.boundingSphere) skinned.push(object); });
    for (const mesh of skinned) {
      try { mesh.computeBoundingSphere(); result.bounds++; } catch { /* computed on the first frame */ }
      if (late()) break;
      await pace();
    }
    lap('bounds');
    // Light counts are part of every program's cache key: gather them with the
    // camera's real layers, then go back to the fade-only mask.
    restore();
    const programs = () => renderer.info?.programs ?? [];
    const units = compileUnits(chunks ?? lightFreeChunks(scene));
    for (const unit of units) {
      if (late()) break;
      const before = programs().length;
      // `around` applies the same per-frame light selection the real frames
      // use (light-budget.mjs), so the compiled cache keys match them.
      try { around(() => renderer.compile?.(unit, camera, scene)); } catch (error) { console.warn('Venue warm-up: compile failed', error); }
      // Link at most one new program per slice: yield immediately when this
      // material created a program, otherwise batch cache hits until the budget.
      const added = programs().length - before;
      if (added > 0 || now() - sliceStart >= sliceMs) {
        hide();
        await nextSlice();
        sliceStart = now();
        restore();
      }
    }
    hide();
    lap('compile');
    while (!late() && programs().some(program => !program.isReady?.())) {
      await nextSlice();
      sliceStart = now();
    }
    result.compiled = !late();
    lap('ready');
    for (const program of programs()) {
      if (late()) break;
      if (preparedPrograms.has(program)) continue;
      try { program.getUniforms?.(); program.getAttributes?.(); } catch { /* reported on the real frame */ }
      preparedPrograms.add(program);
      result.programs++;
      await pace();
    }
    lap('firstUse');
    // Geometry buffers have no public init call: three uploads them from the
    // first render that draws the mesh. Draw one representative mesh per
    // unique geometry per real frame behind the still-black fade. The normal
    // frame loop supplies camera/XR state and head tracking keeps running.
    if ((uploadGeometry || (hold && stage !== scene)) && renderer.render && typeof renderer.render === 'function') {
      const uploadRoot = uploadGeometryRoot ?? scene;
      const fadeObjects = new Set();
      fade?.traverse?.(object => fadeObjects.add(object));
      const excluded = object => fadeObjects.has(object) || (uploadFilter && !uploadFilter(object));
      const batches = uploadBatches(uploadRoot, { budgetBytes: uploadBudgetBytes, maxObjects: uploadMaxObjects,
        exclude: excluded });
      if (batches.length) {
        const renderables = [];
        uploadRoot.traverse?.(object => { if (renderable(object) && !excluded(object)) renderables.push(object); });
        for (const batch of batches) {
          if (late()) break;
          const savedVisible = new Map();
          const savedCulled = new Map();
          const setVisible = (object, value) => {
            if (!savedVisible.has(object)) savedVisible.set(object, object.visible);
            object.visible = value;
          };
          const ok = await renderOnNextFrame(renderer, () => {
            camera.layers.mask = hold ? (savedMask | holdMask) : savedMask;
            for (const object of renderables) setVisible(object, false);
            for (const object of batch) {
              for (let node = object; node; node = node.parent) {
                setVisible(node, true);
                if (node === uploadRoot) break;
              }
              // Off-screen props must still reach the draw call, otherwise
              // their geometry stays unuploaded until the player turns.
              if (!savedCulled.has(object)) savedCulled.set(object, object.frustumCulled);
              object.frustumCulled = false;
            }
          }, () => {
            for (const [object, visible] of savedVisible) object.visible = visible;
            savedVisible.clear();
            for (const [object, culled] of savedCulled) object.frustumCulled = culled;
            savedCulled.clear();
            camera.layers.mask = hold ? holdMask : savedMask;
          });
          if (ok) {
            result.uploaded += batch.length;
            result.uploadBatches++;
          }
          result.timedOut = late();
          if (late()) break;
        }
      }
      result.timedOut = late();
    }
    lap('upload');
    result.aborted = stopped();
    result.timedOut = result.timedOut || late();
    result.ms = Math.round(now() - started);
    result.timing = timing;
    return result;
  } finally {
    restore();
    if (debug) debug.checkShaderErrors = checkShaderErrors;
  }
}

/**
 * Background precompile of a whole scene, hidden content included (the night
 * corridor and shop, fracture pieces, the phone's later screens): run once
 * after load so the first time they become visible costs no compile. Frames
 * keep rendering; nothing is hidden.
 */
export function precompileScene(options) {
  return warmVenue({ sliceMs: 3, timeoutMs: 60000, ...options, hold: false });
}
