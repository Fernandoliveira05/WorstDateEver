import { UI_LAYER } from './ui-layout.mjs';

const loadingLayer = 3;
const warmupLayer = 4;
const meshesPerFrame = 12;
// The IWER emulator (?xremu) renders in software at a few frames per second:
// warm up in bigger batches there so QA does not wait minutes for the room.
const emulatedBatch = typeof location !== 'undefined' && new URLSearchParams(location.search).has('xremu') ? 400 : 0;

const assetCache = new Map();

function buildVrLoadingAssets(THREE, compatibilityMode) {
  const key = compatibilityMode ? 'compat' : 'normal';
  if (assetCache.has(key)) return assetCache.get(key);
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 280;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#32243e';
  ctx.beginPath();
  ctx.roundRect(12, 12, 744, 256, 28);
  ctx.fill();
  ctx.fillStyle = '#fff4ea';
  ctx.textAlign = 'center';
  ctx.font = '700 50px system-ui, sans-serif';
  ctx.fillText('Worst Date Ever VR', 384, 115);
  ctx.font = '36px system-ui, sans-serif';
  ctx.fillText(compatibilityMode ? 'Preparando o quarto · modo compatível' : 'Preparando o quarto…',
    384, 175, 714);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const overlay = {
    transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false
  };
  const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(24, 24),
    new THREE.MeshBasicMaterial({ ...overlay, color: 0x211628 }));
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(1.28, .467),
    new THREE.MeshBasicMaterial({ ...overlay, map: texture }));
  const spinner = new THREE.Mesh(new THREE.RingGeometry(.018, .024, 24, 1, 0, Math.PI * 1.5),
    new THREE.MeshBasicMaterial({ ...overlay, color: 0xf6dcdf }));
  backdrop.position.z = -2;
  panel.position.z = -1.45;
  spinner.position.set(0, -.16, -1.44);
  backdrop.renderOrder = UI_LAYER.transition;
  panel.renderOrder = UI_LAYER.transition + 1;
  spinner.renderOrder = UI_LAYER.transition + 2;
  const assets = { texture, loadingMeshes: [backdrop, panel, spinner], panel, spinner };
  assetCache.set(key, assets);
  return assets;
}

/**
 * Build (once) the VR startup panel's meshes/texture so a loading-screen
 * warm-up can upload them before the headset presents. `createVrLoadingScreen`
 * reuses the same objects when the session starts.
 */
export function prepareVrLoadingScreen(THREE, compatibilityMode = false) {
  return buildVrLoadingAssets(THREE, compatibilityMode);
}

export function createVrLoadingScreen(THREE, scene, compatibilityMode, trace) {
  const { camera, renderer, object3D } = scene;
  const { texture, loadingMeshes, panel, spinner } = buildVrLoadingAssets(THREE, compatibilityMode);
  for (const mesh of loadingMeshes) {
    mesh.visible = true;
    mesh.layers.set(loadingLayer);
    mesh.frustumCulled = false;
    if (mesh.parent !== camera) camera.add(mesh);
  }

  const originalLayers = camera.layers.mask;
  camera.layers.set(loadingLayer);
  const lights = [];
  let pending;
  let nextMesh = 0;
  let batch = [];
  let drawn = false;
  let roomVisible = false;
  panel.onAfterRender = () => { drawn = true; };

  function collectVisibleMeshes() {
    trace?.mark('collect');
    const view = renderer.xr.getCamera();
    const clip = new THREE.Matrix4().multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse);
    const frustum = new THREE.Frustum().setFromProjectionMatrix(clip);
    pending = [];
    object3D.traverseVisible(object => {
      if (!(object.layers.mask & originalLayers)) return;
      if (object.isLight) lights.push(object);
      if (object.isMesh && (!object.frustumCulled || frustum.intersectsObject(object))) pending.push(object);
    });
    for (const light of lights) light.layers.enable(warmupLayer);
    camera.layers.enable(warmupLayer);
    trace?.mark('collected', pending.length);
  }

  function clearBatch() {
    for (const mesh of batch) mesh.layers.disable(warmupLayer);
    batch = [];
  }

  function revealRoom() {
    for (const light of lights) light.layers.disable(warmupLayer);
    camera.layers.mask = originalLayers;
    for (const mesh of loadingMeshes) mesh.visible = false;
    roomVisible = true;
  }

  return {
    // Submit a few real meshes per headset frame so the first complete room
    // draw doesn't have to compile all its shaders and upload textures at once.
    tock(now) {
      if (roomVisible) return true;
      if (!drawn) return false;
      drawn = false;
      spinner.rotation.z = -now * .007;
      if (!pending) collectVisibleMeshes();
      clearBatch();
      if (nextMesh === pending.length) {
        trace?.mark('reveal');
        revealRoom();
        return false;
      }
      batch = pending.slice(nextMesh, nextMesh + (emulatedBatch || meshesPerFrame));
      nextMesh += batch.length;
      for (const mesh of batch) mesh.layers.enable(warmupLayer);
      trace?.mark('batch', nextMesh);
      return false;
    },
    dispose() {
      clearBatch();
      revealRoom();
      for (const mesh of loadingMeshes) mesh.removeFromParent();
      // Assets are cached and reused on the next VR entry; the panel's
      // texture/programs/geometry are already warm and must stay valid.
    }
  };
}
