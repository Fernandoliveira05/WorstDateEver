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
  'alphaMap', 'bumpMap', 'lightMap', 'displacementMap', 'specularMap', 'envMap', 'matcap',
  'clearcoatMap', 'clearcoatNormalMap', 'clearcoatRoughnessMap', 'sheenColorMap', 'sheenRoughnessMap',
  'transmissionMap', 'thicknessMap', 'iridescenceMap', 'anisotropyMap', 'specularColorMap', 'specularIntensityMap'];

/** Every texture a subtree samples (material slots and shader uniforms). */
export function collectTextures(root) {
  const textures = new Set();
  const add = value => {
    if (value?.isTexture && !value.isRenderTargetTexture && !value.isVideoTexture) textures.add(value);
  };
  root?.traverse?.(object => {
    const materials = Array.isArray(object.material) ? object.material : object.material ? [object.material] : [];
    for (const material of materials) {
      for (const slot of TEXTURE_SLOTS) add(material[slot]);
      for (const uniform of Object.values(material.uniforms ?? {})) add(uniform?.value);
    }
  });
  return [...textures];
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
  now = defaultNow, nextSlice = defaultYield, around = fn => fn(), hold = true, maxTextureSize = 0, chunks = null
}) {
  if (!renderer || !scene || !camera) return { compiled: false, textures: 0, programs: 0, ms: 0 };
  const started = now();
  const savedMask = camera.layers.mask;
  // Only a holding warm-up owns the camera mask. A background precompile
  // (hold: false) must never write it: the VR loading screen switches the
  // same camera to its own layer meanwhile, and restoring a stale mask hid
  // the loading panel so the immersive start never confirmed.
  const restore = () => { if (hold) camera.layers.mask = savedMask; };
  const late = () => now() - started > timeoutMs;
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
  const result = { compiled: false, timedOut: false, textures: 0, resized: 0, bounds: 0, programs: 0, ms: 0 };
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
    for (const texture of collectTextures(stage)) {
      if (maxTextureSize && await capTexture(texture, maxTextureSize)) result.resized++;
      try { renderer.initTexture?.(texture); } catch { /* the first real frame uploads it */ }
      result.textures++;
      if (late()) break;
      await pace();
    }
    // Frustum culling computes a skinned mesh's bounding sphere on its first
    // visible frame by skinning every vertex on the CPU; do it here instead.
    const skinned = [];
    stage.traverse?.(object => { if (object.isSkinnedMesh && !object.boundingSphere) skinned.push(object); });
    for (const mesh of skinned) {
      try { mesh.computeBoundingSphere(); result.bounds++; } catch { /* computed on the first frame */ }
      if (late()) break;
      await pace();
    }
    // Light counts are part of every program's cache key: gather them with the
    // camera's real layers, then go back to the fade-only mask.
    restore();
    for (const chunk of chunks ?? lightFreeChunks(scene)) {
      // `around` applies the same per-frame light selection the real frames
      // use (light-budget.mjs), so the compiled cache keys match them.
      try { around(() => renderer.compile?.(chunk, camera, scene)); } catch (error) { console.warn('Venue warm-up: compile failed', error); }
      if (now() - sliceStart >= sliceMs) {
        hide();
        await nextSlice();
        sliceStart = now();
        restore();
      }
    }
    hide();
    const programs = () => renderer.info?.programs ?? [];
    while (!late() && programs().some(program => !program.isReady?.())) {
      await nextSlice();
      sliceStart = now();
    }
    result.compiled = !late();
    for (const program of programs()) {
      if (late()) break;
      try { program.getUniforms?.(); program.getAttributes?.(); } catch { /* reported on the real frame */ }
      result.programs++;
      await pace();
    }
    result.timedOut = late();
    result.ms = Math.round(now() - started);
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
