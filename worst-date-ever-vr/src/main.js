import { createDateTimerHud } from './date/venue.js';
import { DATE_HUD, hudViewBounds, peripheralPlacement, placeHudCorner } from './date/hud-layout.mjs';
import { profiles } from './profiles.mjs';
import './xr-emulation.js';
import { bufferedGrip } from './interaction/grab-motion.mjs';
import { outputContext } from './game-audio.js';
import { hapticPulse } from './interaction/events.mjs';
import { candyAtmosphere, candyById } from './candies.mjs';
import { currentXrFrame, controllerSpaces, createXRWeddingShortcut, nativeControllerButtons, physicalProbe, pointRay, sampleSpace, sampleViewerPose } from './xr-input.js';
import { wireVrEntry } from './vr-entry.js';
import { wireMicPermission } from './mic-permission.js';
import { createVrLoadingScreen, prepareVrLoadingScreen } from './vr-loading.js';
import { UI_LAYER } from './ui-layout.mjs';
import { createVrCompatibilityMaterials } from './vr-compat.js';
import { createVrTrace } from './vr-trace.js';
import AFRAME from 'aframe';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { createHandVisibility, drawnHandPose, getHandPosePipeline, HAND_TRACKING_GRACE } from './hand-pose.mjs';
import { HAND_ACTION_THRESHOLDS } from './hand-actions.mjs';
import { HAND_GRAB, approachPoint, createHandGrabState, palmCenter, resetHandGrab, updateHandGrab } from './hand-grab.mjs';
import { GRASP, evaluateGrips, updateGraspHold } from './grasp.mjs';
import { HAND_AIM_LIMITS, createAimFilter, createTeleportGesture, resolveTeleportLanding, shoulderAim } from './hand-aim.mjs';
import { addBedAndShelf, styleBedroom } from './bedroom-style.js';
import { bindWardrobeControls, createWardrobe } from './bedroom-wardrobe.js';
import { upgradeBedroom } from './bedroom-upgrade.js';
import { createBedroomPhysics } from './bedroom-physics.js';
import { createCandyHints } from './bedroom-candy-hints.js';
import { SECRET_STASH, hideSecretStash } from './bedroom-secret-stash.js';
import { storyTime, PHASES } from './game-machine.mjs';
import { createPhone, stylePhoneCase, EXPLORATION_SECONDS } from './bedroom-phone.js';
import { installInteractionAudio } from './interaction/audio-wiring.mjs';
import { loadBrandArt } from './brand-art.js';
import { createGameMenu } from './game-menu.js';
import { createScenery } from './bedroom-scenery.js';
import { dressBedroomStreet, STREET_MODELS } from './bedroom-street.js';
import { loadSourcedSet } from './date/sourced.js';
import { createAvatar } from './bedroom-avatar.js';
import { createXrHands } from './xr-hands.mjs';
import { trackedHandBasis } from './avatar-hands.js';
import { palmSign, phoneGrip } from './grip-pose.mjs';
import { createFingerFilter, readControllerFingerInput, updateControllerFingers } from './controller-fingers.mjs';
import { phonePokeCrossing } from './phone-interaction.mjs';
import { organizeBedroomObjects } from './scene-objects.js';
import { createCurtain } from './bedroom-curtain.js';
import { createVenueMetrics } from './date/metrics.js';
import { snapshotCrockery } from './date/crockery.js';
import { advanceSpatialVoices, cameraListenerPose, createAudioDesign, createSpatialEmitter,
  disposeSpatialContext, layerBus, setListenerPose, VENUE_AUDIO_ROOM, venueAudioRoom } from './audio-design.mjs';
import { CHARACTER_FALL_BANK, CHARACTER_RECOVERY_BANK } from './date/character-hit-audio.mjs';
import { createDateCoordinator, isDateEnding } from './date/coordinator.js';
import { createShhGesture } from './date/mute-gesture.mjs';
import { palmFacingViewer, palmMenuGesture } from './hand-menu-gesture.mjs';
import { createPalmMenuAffordance } from './hand-menu-affordance.js';
import { handPointerPose, pickPointerSource } from './hand-pointer.mjs';
import { createOpeningSelectEdge, openingSkipHeld, palmGestureAllowed } from './cinematic/opening-hand-input.mjs';
import { walkBedroom } from './bedroom-locomotion.js';
import { phoneLocksMovement, resetBedroomOnReturn } from './bedroom-return.mjs';
import { createTeleportPreview } from './bedroom-teleport.js';
import { createVenueOcclusion } from './date/venue-occlusion.js';
import { createHeightCheck } from './vr-height.mjs';
import { createCrumbBurst, medianColor, mouthPoint, playEatSound } from './food-eating.js';
import { freezeStaticTransforms } from './static-matrices.mjs';
import { batchBedroomStatics, shareIdenticalMaterials, STATIC_BEDROOM_GROUPS } from './bedroom-batching.mjs';
import { createPropBatches, BATCHED_SOURCE_LAYER } from './bedroom-prop-batching.mjs';
import { mergePropMaterials } from './bedroom-material-merge.mjs';
import { createContainerHiding, containerOpening } from './bedroom-container-hiding.mjs';
import { runtimeCounts } from './render-budget.mjs';
import { HOLD_LAYER, precompileScene, warmVenue } from './date/venue-warmup.mjs';
import { BEDROOM_LIGHT_CAPS, MIRROR_LAYER, createLightBudget } from './light-budget.mjs';
import { installVertexLights } from './vertex-lights.mjs';
import { applyBackfaceCulling } from './backface-culling.mjs';
import { openingMode, OPENING_STATES, S as OPENING } from './cinematic/opening-states.mjs';
import { createOpeningSequence } from './cinematic/opening-sequence-controller.js';
import { createAnchorRegistry, registerSceneAnchorComponent } from './cinematic/scene-anchor.js';
import { computeBedroomAnchors } from './cinematic/bedroom-anchors.mjs';
import { findBedroomWindow, cityBoundsToBedroom, CITY_PLACEMENT } from './city/bedroom-window.mjs';
import { createPhoneScreenMenu } from './cinematic/phone-screen-menu.js';
import { createPhoneVibration } from './cinematic/phone-vibration.js';
import { createOpeningAudio } from './cinematic/opening-audio.js';
import { createEyelids } from './cinematic/wake-up-transition.js';
import { createSleepingBedRelief } from './cinematic/sleeping-bed-relief.js';
import { createCurtainAirflow } from './cinematic/curtain-reactive.js';
import { createOpeningUi } from './cinematic/opening-ui.js';
import { loadBird } from './cinematic/bird-controller.js';
import { planOpeningFlight } from './cinematic/opening-shots-plan.mjs';
import { installOpeningShots, findInnerPerch } from './cinematic/opening-shots.js';
import { OPENING_SHOTS } from './cinematic/opening-shots.config.mjs';
import { createOpeningCityAudio } from './cinematic/opening-city-audio.js';
import { createOpeningMusic, prefetchOpeningMusic } from './cinematic/opening-music.js';
import { OPENING_MUSIC } from './opening-music-config.js';
import { OPENING_TIMELINE } from './cinematic/opening-timeline.mjs';
import { colliderBoxes } from './cinematic/opening-clearance.mjs';
import { createXrCinematicRig, XR_COMFORT } from './cinematic/xr-cinematic-rig.js';

// The microphone permission is requested while the start gate's click is still
// the user gesture. If it were left to the first speech detection it appears
// mid-date, and in an immersive session that prompt is invisible: the game
// looks frozen. The tracks are released immediately; the origin keeps the grant.
let microphoneWarmup = null;
function warmMicrophonePermission() {
  if (microphoneWarmup || !globalThis.navigator?.mediaDevices?.getUserMedia) return microphoneWarmup;
  microphoneWarmup = navigator.mediaDevices.getUserMedia({ audio: true })
    .then(stream => { stream.getTracks().forEach(track => track.stop()); return true; })
    .catch(error => {
      console.warn('[mic] permission not granted at start:', error?.name ?? error);
      return false;
    });
  return microphoneWarmup;
}

const THREE = AFRAME.THREE;
// Before any lit material compiles: one real-time light, the rest per vertex.
const vertexLightSlots = installVertexLights(THREE);
const startupOptions = new URLSearchParams(location.search);
// The opening song (~5 MB) downloads ahead of the scene so it is ready when the cutscene starts.
if (OPENING_MUSIC.dropTime != null) prefetchOpeningMusic(`${import.meta.env.BASE_URL}${OPENING_MUSIC.src}`);
const VR_WEDDING_SHORTCUT = import.meta.env.DEV || startupOptions.get('weddingDev') === '1';
const DATE_SHADOWS = startupOptions.has('dateShadows');
const compatibilityMode = startupOptions.get('vr') === 'compat';
const vrTrace = createVrTrace(startupOptions);
// ?opening=off|phone|menu|<STATE>; QA harness URLs (?perf, ?venue, …) default to off.
const OPENING_MODE = openingMode(startupOptions);
if (OPENING_MODE.enabled) document.body.classList.add('opening');
registerSceneAnchorComponent(AFRAME);
const vrEntry = wireVrEntry(document.getElementById('scene'), {
  button: document.getElementById('enter-vr'),
  status: document.getElementById('vr-status'),
  trace: vrTrace,
  createLoadingScreen: scene => createVrLoadingScreen(THREE, scene, compatibilityMode, vrTrace)
});
wireMicPermission(document.getElementById('mic-permission'), document.getElementById('vr-status'), window, {
  button: document.getElementById('opening-mic-permission'), status: document.getElementById('opening-gate-status')
});
// Bump with the scene's ?v when `npm run assets:optimize` rewrites the GLBs,
// so the Quest does not reuse a cached pre-optimisation model.
const ASSET_VERSION = 5; // 5: lossless meshopt re-encode (docs/perf-lossless-2026-12-07.md)
const assets = name => `${import.meta.env.BASE_URL}assets/bedroom/${name}` + (name.endsWith('.glb') ? '?v=' + ASSET_VERSION : '');
const brandArt = loadBrandArt(assets('BrandBoard.png'));
async function loadScene(signal, report) {
  // Bump this when the scene bytes or transport encoding changes so a cached
  // old payload is never reused by the browser.
  const response = await fetch(assets('scene.glb.gz') + '?v=' + ASSET_VERSION, { signal });
  if (!response.ok) throw new Error('Bedroom geometry ' + response.status);
  // Caddy/Cloudflare may or may not expose Content-Encoding after transport
  // decompression, so detect the gzip magic bytes from the actual payload.
  let bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    report('Descompactando o quarto…');
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  }
  signal.throwIfAborted();
  report('Carregando modelos e texturas…');
  return loader.parseAsync(bytes.buffer,
    new URL(assets(''), window.location.href).href);
}
const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
// The opening's bird (Shots 01–07) downloads while the bedroom loads.
const openingBird = OPENING_MODE.enabled
  ? loadBird(THREE, loader).catch(error => { console.error('[opening] bird unavailable', error); return null; })
  : Promise.resolve(null);
// The sleeper's blanket: a cloth simulation over an in-game character, baked
// (tools/sleeper/build-sleeper.py).
const sleeperBlanket = OPENING_MODE.enabled
  ? loader.loadAsync(`${import.meta.env.BASE_URL}assets/bedroom/sleeper-blanket.glb`)
    .catch(error => { console.warn('[opening] sleeper blanket unavailable', error); return null; })
  : Promise.resolve(null);
const openingBounds = OPENING_MODE.enabled && (import.meta.env.DEV || startupOptions.has('openingQA'))
  ? fetch(`${import.meta.env.BASE_URL}assets/city/city-bounds.json`).then(r => r.ok ? r.json() : null).catch(() => null)
  : Promise.resolve(null);
const clone = vector => vector.clone();
const up = new THREE.Vector3(0, 1, 0);
// A single exception inside the XR animation loop makes A-Frame stop
// requesting frames and freezes the headset. Log each distinct message at
// most once per 5 s (with a running count) and keep the loop alive.
const loopErrors = new Map();
function reportLoopError(where, error) {
  const message = `${where}: ${error?.message ?? error}`;
  const now = globalThis.performance?.now?.() ?? Date.now();
  const entry = loopErrors.get(message) ?? { at: -Infinity, count: 0 };
  entry.count++;
  loopErrors.set(message, entry);
  if (now - entry.at < 5000) return;
  entry.at = now;
  console.error(`[wde-bedroom] ${message} (${entry.count}x)`, error);
}
AFRAME.registerComponent('wde-bedroom', {
  init() {
    if (this.el.hasLoaded) this.load();
    else this.el.addEventListener('loaded', () => this.load(), { once: true });
  },
  async load() {
    const scene = this.el;
    const loading = document.getElementById('loading');
    const status = loading.querySelector('span');
    const retry = document.getElementById('retry-load');
    const progress = document.getElementById('load-progress');
    const controller = new AbortController();
    const { signal } = controller;
    const report = message => { if (!signal.aborted) status.textContent = message; };
    let timer;
    retry?.addEventListener('click', () => location.reload(), { once: true });
    try {
      const loaded = Promise.all([
        fetch(assets('scene.json'), { signal }).then(response => {
          if (!response.ok) throw new Error('Bedroom scene metadata ' + response.status);
          return response.json();
        }),
        loadScene(signal, report),
        loader.loadAsync(assets('wardrobe_2door.glb')),
        loadSourcedSet([...STREET_MODELS, 'wood-panel-door', 'bedroom-fan', 'bedroom-headphones', 'bedroom-shelf-plant'])
      ]);
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('O carregamento demorou demais.')), 120000);
      });
      const [metadata, model, wardrobe, imported] = await Promise.race([loaded, timeout]);
      report('Preparando o quarto…');
      let benchmark;
      if (import.meta.env.DEV) {
        const asset = new URLSearchParams(location.search).get('assetQA');
        if (asset) {
          const { prepareBenchmark } = await import('../tools/hand-qa/stage.js');
          benchmark = await prepareBenchmark(loader, model.scene, metadata, asset);
        }
      }
      signal.throwIfAborted();
      this.bedroom = await setup(scene, model.scene, metadata, benchmark, wardrobe, imported);
      report('Preparando a imagem…');
      const firstFrame = new Promise(resolve => { this.firstFrame = resolve; });
      await Promise.race([firstFrame, timeout]);
      // Link the programs of content that is still hidden (night corridor,
      // shop, fracture pieces, mirror variants) while the loading screen is
      // still up. Running this in the background after load made its compile
      // slices hitch the opening, date entries and the bedroom return.
      report('Aquecendo os shaders…');
      try { await this.bedroom.precompile(); } catch { /* keep loading */ }
      loading.hidden = true;
      scene.emit('bedroom-ready');
    } catch (error) {
      controller.abort();
      console.error('Não foi possível carregar o quarto.', error);
      status.textContent = error.message === 'O carregamento demorou demais.'
        ? error.message : 'Não foi possível carregar o quarto. Tente novamente.';
      progress.hidden = true;
      retry.hidden = false;
      const vrStatus = document.getElementById('vr-status');
      vrStatus.textContent = 'O quarto precisa carregar antes de entrar em VR. Use Recarregar.';
      vrStatus.hidden = false;
    } finally {
      clearTimeout(timer);
      this.firstFrame = null;
    }
  },
  tick(_, milliseconds) {
    if (vrTrace?.active && this.el.renderer?.xr.isPresenting) vrTrace.mark('tick');
    if (milliseconds > 0 && !vrEntry?.loading) {
      try { this.bedroom?.tick(milliseconds / 1000); }
      catch (error) { reportLoopError('tick', error); }
    }
  },
  tock() {
    if (vrTrace?.active && this.el.renderer?.xr.isPresenting) vrTrace.mark('tock');
    try {
      this.firstFrame?.();
      vrEntry?.tock();
    } catch (error) { reportLoopError('tock', error); }
  }
});

async function setup(scene, root, data, benchmark, wardrobeGltf, imported) {
  const room = document.getElementById('room');
  const camera = document.getElementById('camera');
  const rig = document.getElementById('rig');
  const loaderModels = path => loader.loadAsync(assets(path));
  const named = new Map();
  const handPokes = new Map();
  const phoneRays = new Map();
  const phoneTips = new Map();
  const trackedHands = new Map();
  const handGrabs = new Map();
  const shhGestures = new Map();
  const handVisibility = createHandVisibility();
  const controls = {};
  const inputs = new Map();
  let wardrobeDrag = null;
  const previous = new Map();
  const pickable = [];
  const curtainMeshes = [];
  const narrator = document.getElementById('narrator');
  const sound = makeBedroomSound({ onStart: () => {
    // During the opening the film has its own city/music mix; skip building
    // the bedroom's interaction synths and ambience on the gate click.
    if (!mountedVenueController && (!opening || openingDone)) startBedroomAmbience();
  } });
  document.addEventListener('pointerdown', sound.unlock, { once: true, capture: true });
  let lastLampTouch = -Infinity;
  let lastBuzzLevel = -1;
  const look = camera.components['look-controls'];
  let narrationUntil = 0;
  let elapsed = 0;
  const skillKeys = { left: false, right: false, up: false, down: false };
  const danceHands = { left: false, right: false };
  const danceCuts = { up: false, down: false, left: false, right: false };
  let immersive = false;
  let desktopGesture;
  let desktopMenuPress;
  let menuHover;
  let lastMenuAction = -Infinity;
  let pauseButtonHeld = false;
  let pausePinchTime = 0;
  let pausePinchHeld = false;
  let palmGestureLatch = false;
  let handObjectivesOpen = false;
  let phase;
  let remaining = 0;
  const roomTimer = createDateTimerHud(THREE, EXPLORATION_SECONDS, 'TEMPO ATÉ O DATE');
  roomTimer.scale.setScalar(DATE_HUD.timerScale);
  roomTimer.visible = false;
  scene.camera.add(roomTimer);

  // Set when a date returns the player to the bedroom: the intro screen then
  // lets them walk (see bedroom-return.mjs); cleared on a new game.
  let freeRoam = false;
  function choosingMatch() {
    return phoneLocksMovement(phase, phone.hasOverlay(), freeRoam);
  }

  function tickExploration(seconds) {
    if (phase !== PHASES.PREP || phone.hasOverlay()) return;
    remaining = phone.tickExploration(seconds);
    roomTimer.visible = remaining > 0;
    if (!remaining) return;
    const bounds = hudViewBounds({ fovDeg: scene.camera.fov, aspect: scene.camera.aspect, isVr: immersive });
    const { width, height } = roomTimer.geometry.parameters;
    const pos = placeHudCorner(bounds, { width: width * roomTimer.scale.x, height: height * roomTimer.scale.y }, 'top-left');
    roomTimer.position.set(pos.x, pos.y, -DATE_HUD.depth);
    roomTimer.userData.draw(remaining);
  }
  let dispensed;
  let mouthTime = 0;
  let candyCrumbs;
  let lastCandyOwner;
  let requestedTime = 0, requestedReduced = false;
  const forceHaunt = new URLSearchParams(location.search).get('haunt') === '1';
  let canvas;
  let monitorOn = true;
  const readButton = document.getElementById('readPhone');
  const actor = new THREE.PerspectiveCamera();
  const desktopLast = new THREE.Vector3(...data.start);
  let readFrom;
  let lastHead;
  let snapHeld = false;
  let lastMonitorTouch = -10;
  let teleportSide = null;
  let vrEnteredAt = -Infinity;
  let handStatusShown = false;
  let date;
  const dateKeys = new Set();
  let venueAudio;
  let bedroomAudio;
  let bedroomAmbience = null;
  let bedroomNightLevel = null;
  let venueAmbience;
  let venueOcclusion = null;
  let horrorAudio = null;
  let creatureThreat = 0;
  let unrestLevel = 0;
  let pendingSeat = false;
  const heightCheck = createHeightCheck();
  let venueMetrics;
  let middleFingerUntil = 0;
  const roomControls = document.getElementById('controls');
  // Opening cinematic (src/cinematic). Null when ?opening=off or a QA URL.
  let opening = null;
  let openingShots = null;
  let openingMusic = null;
  let openingRoomLevel = 1;
  let openingDone = !OPENING_MODE.enabled;
  let bedroomSamplesPreloaded = false;

  function viewer() {
    const reference = scene.renderer?.xr.getReferenceSpace();
    const pose = immersive ? sampleViewerPose(currentXrFrame(scene), reference, scene.time) : null;
    if (!pose) return scene.camera;
    const { position, orientation } = pose.transform;
    actor.position.set(position.x, position.y, position.z);
    rig.object3D.localToWorld(actor.position);
    actor.quaternion.set(orientation.x, orientation.y, orientation.z, orientation.w);
    actor.quaternion.premultiply(rig.object3D.getWorldQuaternion(new THREE.Quaternion()));
    actor.updateMatrixWorld(true);
    return actor;
  }

  organizeBedroomObjects(THREE, root, data);
  room.object3D.add(root);
  const prepared = new Set();
  root.traverse(object => {
    if (object.name) {
      if (!named.has(object.name) || object.name.startsWith('wde_')) named.set(object.name, object);
    }
    if (!object.isMesh) return;
    const objectMaterials = Array.isArray(object.material) ? object.material : [object.material];
    // Transparent glass/screens/curtains never cast shadows; the window glass
    // in particular must let the sun/moon spot into the room.
    const glassy = objectMaterials.some(material => material && (material.transparent ||
      material.transmission > 0 || /Vidro|Espelho|Cortina|Tela/.test(material.name ?? '')));
    object.castShadow = !glassy && (!object.name.startsWith('street_') || !/Asphalt|Concrete/.test(object.name));
    object.receiveShadow = true;
    for (const material of objectMaterials) {
      if (prepared.has(material)) continue;
      prepared.add(material);
      // The new export marks the window pane with KHR_materials_transmission.
      // Three's transmissive pass renders the whole opaque scene a second time
      // (including the city) every frame; a cheap alpha-blended pane looks the
      // same through the window and keeps the bedroom inside the draw budget.
      if (material.transmission > 0) {
        material.transmission = 0;
        material.transparent = true;
        material.opacity = Math.min(material.opacity ?? 1, .2);
        material.depthWrite = false;
        material.needsUpdate = true;
      }
      const [kind, , tint, , , strength] = material.name.split('-');
      if (kind !== 'Surface' || !material.map) continue;
      material.color.set('#' + tint);
      // One program for every surface strength: the amount moves to a uniform
      // so the program cache key no longer forks per paint finish. The value is
      // updated per material in `onBeforeRender` (see also applySurfaceTexture).
      const value = Number(strength);
      material.wdeSurfaceStrength = value;
      let strengthUniform = null;
      material.customProgramCacheKey = () => 'bedroomSurface';
      material.onBeforeCompile = program => {
        strengthUniform = { value };
        program.uniforms.wdeSurfaceStrength = strengthUniform;
        program.fragmentShader = 'uniform float wdeSurfaceStrength;\n' + program.fragmentShader.replace('#include <map_fragment>', `
          vec4 sampleColor = texture2D(map, vMapUv);
          diffuseColor *= mix(vec4(1.), sampleColor, wdeSurfaceStrength);`);
      };
      const previousOnBeforeRender = material.onBeforeRender;
      material.onBeforeRender = function (renderer, ...rest) {
        if (strengthUniform) strengthUniform.value = value;
        if (previousOnBeforeRender) return previousOnBeforeRender.call(this, renderer, ...rest);
      };
    }
  });
  // GLTFLoader sanitizes authored node names (spaces become underscores), so
  // fall back to the sanitized key for ids such as 'Luminária de lava'.
  const sanitizedNodeId = id => typeof id === 'string' ? id.replace(/\s+/g, '_') : id;
  function node(id) { return named.get(id) ?? named.get(sanitizedNodeId(id)); }
  root.updateMatrixWorld(true);
  // Freeze the authored bedroom geometry. The listed ids are the nodes whose
  // local transform is animated later (physics props, drawers, garments,
  // phones, curtains, mirror, street traffic, clouds and birds). Everything
  // else can keep its matrix cached for the life of the session.
  const dynamicBedroomIds = new Set([
    ...data.props.map(prop => prop.id),
    ...data.props.flatMap(prop => (prop.fractures ?? []).flat().map(fragment => fragment.id)),
    data.door.id, data.door.handle,
    ...data.drawers.map(drawer => drawer.id),
    ...data.pulls.map(pull => pull.id),
    ...(data.soft ?? []).flatMap(soft => [soft.core, ...soft.ends]),
    ...(data.garments ?? []).flatMap(garment => [garment.core, ...garment.bones]),
    ...data.curtains, data.mirror,
    ...data.window.clouds,
    ...data.window.birds.flatMap(bird => [bird.body, bird.left, bird.right]),
    ...data.cars.flatMap(car => [car.id, ...(car.wheels ?? [])]),
    // New-room nodes that are animated by physics/upgrades after setup.
    'Cadeira_Escritorio', 'Monitor', 'Ventilador_Pas',
    'picture-1', 'picture-2', 'picture-3', 'picture-4', 'picture-5',
    'Guarda_Roupa_Porta_Esq', 'Guarda_Roupa_Porta_Dir', 'Guarda_Roupa_Gaveta',
    'Guarda_Roupa_Porta_Esq_Handle', 'Guarda_Roupa_Porta_Dir_Handle',
    'wardrobe-shirt-1', 'wardrobe-shirt-2', 'wardrobe-shirt-3',
    'wardrobe-hanging-shirt-1', 'wardrobe-hanging-shirt-2', 'wardrobe-hanging-shirt-3',
    'wardrobe-shoe-box', 'wardrobe-hat', 'wardrobe-scarf',
    'wardrobe-storage-box-1', 'wardrobe-storage-box-2'
  ]);
  const dynamicBedroomObjects = [...dynamicBedroomIds].map(node).filter(Boolean);
  freezeStaticTransforms(root, { dynamic: dynamicBedroomObjects, skipSubtrees: false });
  const streetLights = await dressBedroomStreet(THREE, root, imported, { loader, data });
  const upgrade = upgradeBedroom(THREE, root, data, node, imported);
  data = upgrade.data;
  for (const [id, object] of upgrade.objects) named.set(id, object);
  for (const [id, object] of addBedAndShelf(THREE, root, data, imported['bedroom-shelf-plant'])) named.set(id, object);
  const wardrobe = createWardrobe(THREE, root, data, wardrobeGltf);
  for (const [id, object] of hideSecretStash(THREE, root, data, node)) named.set(id, object);

  stylePhoneCase(THREE, node(data.phone.id), data.phone);
  const crockery = snapshotCrockery(THREE, data.props, node);
  const scenePhysics = createBedroomPhysics(THREE, root, data, node, propEvent,
    () => viewer().getWorldPosition(new THREE.Vector3()), { strict: true, seedContents: true, wardrobe });
  // Corridor doors publish their hinge/latch events on their own local bus
  // (they live in a separate cannon world); forward them to the shared bus so
  // the same audio subscriber hears the corridor mechanisms.
  for (const type of ['joint', 'impact']) {
    upgrade.corridorEvents?.on(type, event => scenePhysics.events.emit(type, { ...event, sourceRoom: 'corridor' }));
  }
  bindWardrobeControls(wardrobe, scenePhysics.wardrobeMechanisms);
  const pulseHand = (id, pulse) => haptic(id.split('-').at(-1), pulse.amount, pulse.duration);
  scenePhysics.events.on('hand-impact', ({ hand, pulse }) => pulseHand(hand, pulse));
  scenePhysics.events.on('catch', ({ hand, profile }) => pulseHand(hand, hapticPulse(profile, 'touch', .75)));
  scenePhysics.events.on('strain', ({ hand, profile, amount }) =>
    pulseHand(hand, hapticPulse(profile, 'resistance', .6 + amount)));
  scenePhysics.events.on('drop', ({ hand, profile, reason }) => {
    inputs.delete(hand);
    if (reason === 'overload' || reason === 'slip') pulseHand(hand, hapticPulse(profile, 'resistance', 1.6));
  });
  // Style first: styleBedroom re-tints the door pull, so the hints must clone
  // the final material or their glow lands on a material nobody renders.
  styleBedroom(THREE, root, data, node);
  const candyHints = createCandyHints(THREE, root, { handle: node(data.door.handle), shop: upgrade.shop, roomPoint: data.start });
  for (const prop of scenePhysics.props.values()) pickable.push(prop.object);
  pickable.push(...wardrobe.pickables);
  pickable.push(scenePhysics.doorObject, upgrade.bedside.switchMesh, ...upgrade.frames,
    ...upgrade.additions.switches, ...upgrade.shop.buttons, ...upgrade.lockedHandles);

  const scenery = createScenery(THREE, root, data, node, loaderModels, streetLights, viewer, scene.renderer);
  // The story loop and saved-state restores both call `scenery.setTime`
  // directly, so the recorded night bed follows the scenery, not only the
  // frame loop's `applyRoomTime`.
  const applySceneryTime = scenery.setTime.bind(scenery);
  scenery.setTime = (time, reduced) => {
    const result = applySceneryTime(time, reduced);
    setBedroomNight(time === 2);
    return result;
  };
  // The benchmark drives the Quest budget: use the headset's flat stereo mirror
  // instead of the desktop Reflector, which renders the whole room a second
  // time and is not part of the XR frame.
  if (startupOptions.has('benchmark')) scenery.setImmersive(true);
  // Quest 2 draw-call budget: share identical scenery materials and merge the
  // static scenery groups into one mesh per material. Everything that moves,
  // toggles or is picked keeps its own mesh (see bedroom-batching.mjs).
  {
    const keep = new Set([...dynamicBedroomObjects, ...pickable, scenePhysics.doorObject,
      ...[...scenePhysics.props.values()].map(prop => prop.object),
      ...[data.window.fixtures, data.window.beams, ...data.window.panes, ...data.signals.flat()].map(node)]
      .filter(Boolean));
    const moving = mesh => { for (let o = mesh; o && o !== root; o = o.parent) if (keep.has(o)) return true; return false; };
    for (const name of STATIC_BEDROOM_GROUPS) shareIdenticalMaterials(root.getObjectByName(name), { skip: moving });
    const batched = batchBedroomStatics(THREE, root, keep);
    if (startupOptions.has('perf')) console.info('[wde perf] static batching', batched);
  }
  // Closed containers: a drawer whose front moved less than ~3.5 cm and the
  // wardrobe with both doors shut hide their contents. The props keep their
  // bodies; only their meshes leave the render list (see bedroom-container-hiding).
  const wardrobeInterior = root.getObjectByName('Interior do armário');
  const wardrobeDoors = scenePhysics.wardrobeMechanisms.filter(item => item.kind === 'hinge');
  const wardrobeOpen = () => wardrobeDoors.some(item => Math.abs(item.mech.open()) > .02);
  const containers = [...scenePhysics.trays].map(([id, tray]) => ({
    id, object: tray.object, isOpen: containerOpening('slider', tray.mechanism)
  }));
  if (wardrobeInterior) containers.push({ id: 'wardrobe', object: wardrobeInterior, isOpen: wardrobeOpen });
  const containerHiding = createContainerHiding(THREE, {
    containers,
    objects: [...scenePhysics.props.values()].filter(prop => !prop.pull).map(prop => ({
      object: prop.object, isActive: () => prop.active, isHeld: () => Boolean(prop.held)
    })),
    extras: wardrobeInterior ? [{ object: wardrobeInterior, isOpen: wardrobeOpen }] : []
  });
  if (startupOptions.has('perf')) console.info('[wde perf] closed containers hide', containerHiding.hidden, 'of', containerHiding.total);
  // Opaque meshes are drawn through a BatchedMesh per material. The source
  // meshes stay in the graph for physics, grasping and ray picking.
  const excludeFromBatching = mesh => {
    for (let object = mesh; object && object !== root; object = object.parent) {
      const userData = object.userData;
      if (userData?.screen || userData?.monitor || userData?.mirror || userData?.curtain || userData?.frame) return true;
      if (object.name === 'Dica do doce no corredor') return true;
      // The corridor monster animates each material's opacity per frame, so it
      // cannot share a canonical batched material.
      if (object.name === 'Corredor' || object.name === 'Figura na curva' || object.name === 'Fallback da figura') return true;
    }
    return false;
  };
  // Audited double-sided materials whose back faces are never visible
  // (content/shared/backface-culling.json); before batching groups by side.
  applyBackfaceCulling(THREE, root, 'bedroom');
  const propBatches = compatibilityMode ? null
    : (() => {
      // Fold the many single-colour prop materials into a vertex-colour palette
      // before batching, so the per-material batches collapse to a handful.
      const merged = mergePropMaterials(THREE, root, { exclude: excludeFromBatching });
      if (startupOptions.has('perf')) console.info('[wde perf] prop material merge', merged);
      return createPropBatches(THREE, root, { exclude: excludeFromBatching });
    })();
  if (propBatches && startupOptions.has('perf')) console.info('[wde perf] prop batches', {
    batches: propBatches.batches, instances: propBatches.instances, meshes: propBatches.meshes
  });
  const compatibility = compatibilityMode ? createVrCompatibilityMaterials(THREE) : null;
  // Constant per-kind light counts in the bedroom/corridor: day/night and
  // lamp switches never recompile programs (see light-budget.mjs). Venues pick
  // their own few lights, so the budget is off during a date.
  // Bedroom caps at home; a date's venue plans its own lights. In both, only
  // the shadowed light stays per fragment, the rest go to the vertex slots.
  const lightBudget = createLightBudget({ caps: () => (date?.active() ? {} : BEDROOM_LIGHT_CAPS), vertexLights: vertexLightSlots });
  // Own the per-frame render statistics: the desktop mirror performs a nested
  // renderer.render(), and three resets renderer.info at every render call. A
  // benchmark reading the counter after a frame would then only see the draws
  // queued after the mirror. Reset once per frame in `tick` instead.
  scene.renderer.info.autoReset = false;
  scene.object3D.onBeforeRender = (renderer, graph, view) => {
    // Three has updated both eye poses here, even on the first full XR frame.
    if (scenery.updateExterior(renderer.xr.isPresenting ? view : null)) propBatches?.syncVisibility();
    // Use the same materials in the pre-entry preview to warm their shaders
    // before the headset starts presenting at its full frame rate.
    if (compatibility && !date?.active()) compatibility.apply(graph, view);
    lightBudget.apply(graph, view);
  };
  scene.object3D.onAfterRender = (...args) => {
    lightBudget.restore();
    compatibility?.restore(...args);
  };
  // A-Frame also injects a daylight fill. Mute it at night so the authored
  // moonlight and bedside lamp determine the bedroom contrast. Intensity, not
  // visibility: a hidden light changes the light count and with it every
  // program's cache key.
  const defaultFill = scene.querySelectorAll('[data-aframe-default-light]');
  function setDefaultFill(visible) {
    // Mute only the injected DIRECTIONAL daylight: it pushes the bedroom over
    // the 4-light budget and is redundant with the authored sun + room fill.
    // The injected ambient is free (not counted) and left to setDefaultAmbient.
    for (const light of defaultFill) {
      const source = light.getObject3D?.('light');
      if (!source) { light.object3D.visible = visible; continue; }
      if (source.isAmbientLight) continue;
      source.userData.fillIntensity ??= source.intensity;
      source.intensity = visible ? source.userData.fillIntensity : 0;
    }
  }
  function setDefaultAmbient(visible) {
    for (const light of defaultFill) {
      const source = light.getObject3D?.('light');
      if (!source) continue;
      if (!source.isAmbientLight) continue;
      source.userData.ambientIntensity ??= source.intensity;
      source.intensity = visible ? source.userData.ambientIntensity : 0;
    }
  }
  // The bedroom's authored lights carry the room; mute the injected daylight
  // from frame one (`applyRoomTime` re-enables the directional while a date is
  // up, and the ambient only at night).
  setDefaultFill(false);
  setDefaultAmbient(true);
  const avatar = createAvatar(THREE, scene.object3D, loaderModels,
    side => loader.loadAsync(`${import.meta.env.BASE_URL}assets/hand/${side}.glb`));
  const xrHands = createXrHands(THREE, loader, rig.object3D,
    `${import.meta.env.BASE_URL}assets/hand/`, { enabled: startupOptions.get('hands') === 'xr', uniformSkinning: compatibilityMode, trace: vrTrace });
  const phone = createPhone(THREE, node(data.phone.id), data.phone, assets, updateStory, brandArt, async state => {
    await date.start(state);
    return Boolean(date.starting() || date.active());
  });
  const menu = createGameMenu(THREE, scene, brandArt, {
    cycleWindow: phone.cycleWindow, toggleEffects: phone.toggleEffects,
    quit: () => { void scene.xrSession?.end().catch(console.warn); },
    setPaused: setGamePaused,
    restart: () => date?.restart({ newGame: true }),
    inDate: () => Boolean(date?.active()),
    recenter: () => date?.recenter(),
    canPreviewEnding,
    endingCharacters: profiles,
    lastPartner: () => date?.lastWeddingPartner(),
    previewEnding,
    dateActions: () => date?.active()?.pauseActions?.() ?? [],
    blocked: () => Boolean(opening?.capturesInput || isDateEnding(date?.active()))
  });
  // Quest can reuse XRFrame data for bulk fillPoses while getJointPose still
  // advances. Correctness is the default; bulk sampling is an explicit opt-in.
  const handPose = getHandPosePipeline(scene, { individualJoints: startupOptions.get('joints') !== 'bulk' });
  const palmAffordance = createPalmMenuAffordance(THREE);
  scene.object3D.add(palmAffordance);
  pickable.push(phone.screen);
  phone.screen.layers.enable(27);

  const captions = makeCaption(THREE, camera.object3D);
  const mirror = node(data.mirror);
  let mirrorBaseZ = 0, mirrorTilt = 0;
  if (mirror) {
    mirrorBaseZ = mirror.rotation.z;
    mirror.traverse(mesh => { if (mesh.isMesh) mesh.userData.mirror = true; });
    pickable.push(mirror);
  }
  const monitor = node(data.monitor);
  const monitorTextures = new THREE.TextureLoader();
  const monitorTexture = monitorTextures.load(assets('Desktop.png'));
  monitorTexture.colorSpace = THREE.SRGBColorSpace;
  monitorTexture.flipY = false;
  const monitorMaterial = new THREE.MeshBasicMaterial({ map: monitorTexture, toneMapped: false, color: 0xfdf4e5 });
  const monitorOff = new THREE.MeshBasicMaterial({ color: 0x15171d, toneMapped: false });
  monitor?.traverse(mesh => {
    if (!mesh.isMesh) return;
    mesh.material = monitorMaterial;
    mesh.userData.monitor = true;
  });
  if (monitor) pickable.push(monitor);
  const screenPoint = new THREE.Vector3();
  function monitorContact(point) {
    if (!monitor) return null;
    monitor.worldToLocal(screenPoint.copy(point));
    if (Math.abs(screenPoint.x) > .50 || Math.abs(screenPoint.y) > .50) return null;
    return screenPoint.z;
  }
  for (const id of data.curtains) {
    const owner = node(id);
    owner.traverse(mesh => {
      if (!mesh.isMesh || curtainMeshes.some(item => item.mesh === mesh)) return;
      const previous = mesh.material;
      mesh.material = previous.clone();
      mesh.material.onBeforeCompile = previous.onBeforeCompile;
      mesh.material.customProgramCacheKey = previous.customProgramCacheKey;
      mesh.material.side = THREE.DoubleSide;
      mesh.userData.curtain = true;
      mesh.castShadow = false;
      curtainMeshes.push({ mesh, ...createCurtain(mesh) });
      pickable.push(mesh);
    });
  }

  function show(line, duration = 4) {
    narrator.textContent = line;
    captions.draw(line, immersive);
    narrationUntil = elapsed + duration;
  }

  function toggleBedsideLamp() {
    if (elapsed - lastLampTouch < .27) return;
    lastLampTouch = elapsed;
    upgrade.bedside.toggleLamp();
    sound.play(false, .047);
  }

  let lastCorridorLatch = -Infinity;
  function tryCorridorLatch(handle, side) {
    if (elapsed - lastCorridorLatch < .5) return;
    lastCorridorLatch = elapsed;
    handle.userData.corridorDoor?.rattle();
    propEvent('locked-rattle', handle.getWorldPosition(new THREE.Vector3()));
    haptic(side, .16);
    show('Está trancada.', 2);
  }

  function propEvent(kind, value) {
    if (kind === 'fan') {
      const running = upgrade.toggleFan();
      sound.play(false, .05);
      show(running ? 'Ventilador ligado.' : 'Ventilador desligado.');
    }
    if (kind === 'key') sound.play(false, .055);
    if (kind === 'keyboard-break') show('Quebrou bem no meio.');
    if (kind === 'prep') phone.selectItem(value);
    if (kind === 'frog') {
      const eye = viewer();
      const world = value.getWorldPosition(new THREE.Vector3());
      const relative = world.clone().sub(eye.getWorldPosition(new THREE.Vector3()));
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(eye.getWorldQuaternion(new THREE.Quaternion()));
      playDesignEvent('frog_call', relative, { pan: relative.normalize().dot(right), position: world });
      show('O sapo está pronto para o encontro. Eu ainda não.');
    }
    if (kind === 'drawer' && elapsed > narrationUntil) show('Pra que eu guardei tudo isso?');
    if (kind === 'latch') {
      const eye = viewer();
      const world = value.clone();
      const offset = value.sub(eye.getWorldPosition(new THREE.Vector3()));
      offset.applyQuaternion(eye.getWorldQuaternion(new THREE.Quaternion()).invert());
      playDesignEvent('door_latch', offset, { objectId: 'door', position: world });
    }
    if (kind === 'locked-rattle') {
      const eye = viewer();
      const world = value.clone();
      const offset = value.sub(eye.getWorldPosition(new THREE.Vector3()));
      offset.applyQuaternion(eye.getWorldQuaternion(new THREE.Quaternion()).invert());
      playDesignEvent('door_locked', offset, { objectId: 'door', position: world });
    }
    if (kind === 'door-locked') show('Não quero sair antes de procurar um date', 3);
    if (kind === 'door') {
      upgrade.scare(elapsed, forceHaunt);
      show(['wait', 'prep', 'exit'].includes(phase) ?
        'O corredor está aberto. A máquina de doces fica no fim dele.' :
        'Tem alguma coisa estranha nesse corredor.');
    }
    if (kind === 'outfit') {
      phone.appearance(value);
      show(['Camiseta.','Jaqueta.','Traje social.'][value] + ' Parece que tenho a vida em ordem.');
    }
    if (kind === 'break') {
      show('Isso ficou bem pior do que eu esperava.');
    }
  }

  let appliedTime = null, appliedNight = null, appliedReduced = null;
  function applyRoomTime(position) {
    // The corridor is always night. Every other room follows the story, so a
    // saved windowTime can only change the look before the night hub begins.
    const story = opening?.forcesDay ? 1 : phase === PHASES.PREP ? 0 : requestedTime;
    const next = story !== 2 && upgrade.corridorContains(position) ? 2 : story;
    if (scenery.time !== next || scenery.reduced !== requestedReduced) {
      scenery.setTime(next, requestedReduced);
      setDefaultFill(Boolean(date?.active()));
      setDefaultAmbient(next !== 2 || Boolean(date?.active()));
    }
    if (phase === PHASES.PREP && next === 0) scenery.setDusk(1 - remaining / EXPLORATION_SECONDS);
    if (appliedTime !== next) {
      upgrade.bedside.setClockTime(next);
      appliedTime = next;
    }
    const night = next === 2;
    setBedroomNight(night);
    const accessible = night || phase === PHASES.PREP;
    if (appliedNight !== accessible) {
      appliedNight = accessible;
      scenePhysics.setDoorAvailable(accessible);
      upgrade.setCorridorAvailable(accessible);
    }
    if (appliedReduced !== requestedReduced) {
      appliedReduced = requestedReduced;
      upgrade.setReducedEffects(requestedReduced);
    }
  }

  function updateStory(state, reply) {
    const previousPhase = phase;
    phase = state.phase;
    if (phase !== previousPhase) {
      roomTimer.visible = false;
      if (phase === PHASES.PREP) remaining = EXPLORATION_SECONDS;
    }
    if (state.phase !== 'exit') date?.cancelStart();
    menu.settings({ windowTime: phone.windowTime(), reducedIntensity: state.reducedIntensity });
    requestedTime = forceHaunt ? 2 : storyTime(state.phase, state.windowTime);
    requestedReduced = Boolean(state.reducedIntensity);
    applyRoomTime(viewer().getWorldPosition(new THREE.Vector3()));
    scenery.setCandy(state.candy);
    sound.setEcho(candyAtmosphere(state.candy, requestedReduced).echo);
    ensureBedroomAudio()?.setEcho(candyAtmosphere(state.candy, requestedReduced).echo);
    scenery.setAftermath(state.phase === 'aftermath');
    avatar.activate(state.avatarGender, state.appearance || 0);
    if (reply) show(reply);
    if (state.phase !== previousPhase) {
      if (previousPhase && state.phase === 'intro') {
        clearCandy();
        scenePhysics.setPropActive(scenePhysics.props.get(SECRET_STASH.id), true);
      }
      if (state.phase === 'match') {
        playDesignEvent('match');
      }
      if (phase === PHASES.PREP) {
        queueMicrotask(leavePhone);
        show('Explore o quarto. O date começa em ' + EXPLORATION_SECONDS + ' segundos.', 4);
      }
      if (phase === PHASES.EXIT) show('Indo para o date…', 3);
      if (state.phase === 'aftermath') show('A noite saiu do plano.');
    }
  }

  function clearCandy() {
    if (!dispensed) return;
    // The drawer stash is only consumed once eaten; otherwise it stays where it is.
    if (dispensed.def.id === SECRET_STASH.id && phone.getState().candy !== SECRET_STASH.candy) {
      dispensed = lastCandyOwner = undefined;
      mouthTime = 0;
      return;
    }
    if (dispensed.held) finish(dispensed.held, false, false);
    scenePhysics.setPropActive(dispensed, false);
    dispensed = lastCandyOwner = undefined;
    mouthTime = 0;
  }

  function shopAction(action) {
    const position = viewer().getWorldPosition(new THREE.Vector3());
    const state = phone.getState();
    if (!upgrade.atCandyMachine(position) || scenery.time !== 2) return false;
    const candy = candyById(action);
    if (!candy) return false;
    if (state.candy) {
      show(candyById(state.candy).name + ' já escolhida para este encontro.', 4);
      return true;
    }
    clearCandy();
    dispensed = scenePhysics.props.get('candy-' + action);
    scenePhysics.setPropActive(dispensed, true);
    sound.play(false, .09);
    show(candy.name + ' caiu na bandeja.', 3);
    return true;
  }

  function eatCandy() {
    if (!dispensed?.held || !phone.eatCandy(dispensed.def.candy)) return false;
    const id = dispensed.def.candy;
    const candy = candyById(id);
    const color = medianColor(THREE, dispensed.object);
    const head = viewer();
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(head.getWorldQuaternion(new THREE.Quaternion()));
    candyCrumbs ??= createCrumbBurst(THREE, root, { reduced: () => requestedReduced });
    candyCrumbs.burst(mouthPoint(THREE, head.getWorldPosition(new THREE.Vector3()), forward), color, forward);
    clearCandy();
    sound.eat(requestedReduced);
    if (id === 'hortela') playDesignEvent('candy_kicks_in');
    show(candy.secret ? candy.name + '. Por enquanto você não sente nada.' : candy.name + ' escolhida. O encontro ainda não começou.', 4);
    return true;
  }

  function tickCandy(delta, head) {
    // Easter egg: the Pitizinha from the nightstand drawer is eaten through the
    // same mouth check as a machine candy while it is in a hand.
    const stash = scenePhysics.props.get(SECRET_STASH.id);
    if (stash?.active && stash.held && !dispensed && !phone.getState().candy) dispensed = stash;
    else if (dispensed === stash && !stash?.held) dispensed = lastCandyOwner = undefined;
    const owner = dispensed?.held;
    if (owner !== lastCandyOwner) {
      mouthTime = 0;
      lastCandyOwner = owner;
      if (owner) show(immersive ? 'Leve o doce à boca para comer.' : 'Segure o doce e pressione E para comer.', 4);
    }
    if (!owner || !immersive) return;
    const q = head.getWorldQuaternion(new THREE.Quaternion());
    const mouth = new THREE.Vector3(0, -.094, -.083).applyQuaternion(q)
      .add(head.getWorldPosition(new THREE.Vector3()));
    if (mouth.distanceToSquared(new THREE.Vector3().copy(dispensed.body.position)) > .082 ** 2) mouthTime = 0;
    else if ((mouthTime += delta) >= .34) eatCandy();
  }

  function toggleMonitor() {
    monitorOn = !monitorOn;
    monitor?.traverse(mesh => { if (mesh.isMesh) mesh.material = monitorOn ? monitorMaterial : monitorOff; });
  }

  function disturb(point, force) {
    for (const cloth of curtainMeshes) cloth.touch(point, force);
  }

  function locateDesktop(position, direction) {
    camera.object3D.position.copy(position);
    const yaw = Math.atan2(-direction.x, -direction.z);
    const pitch = Math.asin(THREE.MathUtils.clamp(direction.y, -1, 1));
    camera.object3D.rotation.set(pitch, yaw, 0, 'YXZ');
    if (look) {
      look.yawObject.rotation.y = yaw;
      look.pitchObject.rotation.x = pitch;
    }
    scene.camera.updateWorldMatrix(true, false);
  }

  function leavePhone() {
    if (!readFrom) return;
    const { position, direction } = readFrom;
    readFrom = null;
    camera.setAttribute('look-controls', 'enabled', true);
    finish('mouse', false, false);
    scenePhysics.release('reader', false);
    locateDesktop(position, direction);
    desktopLast.copy(position);
    readButton.textContent = 'Ler celular';
    readButton.setAttribute('aria-pressed', 'false');
  }

  function readPhone() {
    sound.unlock();
    if (immersive) return;
    if (readFrom) { leavePhone(); return; }
    const prop = scenePhysics.props.get(data.phone.id);
    const position = new THREE.Vector3().copy(prop.body.position);
    const rotation = new THREE.Quaternion().copy(prop.body.quaternion);
    if (!scenePhysics.grab('reader', position, rotation, prop)) return;
    readFrom = {
      position: camera.object3D.position.clone(),
      direction: scene.camera.getWorldDirection(new THREE.Vector3())
    };
    camera.setAttribute('look-controls', 'enabled', false);
    readButton.textContent = 'Voltar ao quarto';
    readButton.setAttribute('aria-pressed', 'true');
    const face = new THREE.Vector3(0, 0, 1);
    const at = phone.screen.getWorldPosition(new THREE.Vector3());
    const screenRotation = phone.screen.getWorldQuaternion(new THREE.Quaternion());
    const normal = face.applyQuaternion(screenRotation);
    const near = at.clone().addScaledVector(normal, .40);
    // A phone lying flat is read from its bottom edge so the screen is upright,
    // whichever way it lies on the nightstand (or wherever it was dropped).
    if (Math.abs(normal.y) > .8) {
      const screenUp = new THREE.Vector3(0, 1, 0).applyQuaternion(screenRotation).setY(0);
      if (screenUp.lengthSq() > 1e-6) near.addScaledVector(screenUp.normalize(), -.10);
    }
    locateDesktop(near, at.sub(near).normalize());
  }

  const ray = new THREE.Raycaster();
  // Batched props keep their source meshes on a private layer: invisible to
  // every camera but still hittable by the picker (see bedroom-prop-batching).
  ray.layers.enable(BATCHED_SOURCE_LAYER);
  const plane = new THREE.Plane();
  function canTouchPhone(id) {
    const owner = scenePhysics.props.get(data.phone.id)?.held;
    if (id === 'mouse') return owner === 'reader';
    return Boolean(owner && owner !== 'reader' && owner !== 'mouse' && !scenePhysics.hand.get(owner)?.remote &&
      owner.endsWith('left') !== id.endsWith('left') && !scenePhysics.hand.has(id));
  }

  function pointOnScreen() {
    const at = phone.screen.getWorldPosition(new THREE.Vector3());
    const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(phone.screen.getWorldQuaternion(new THREE.Quaternion()));
    if (normal.dot(ray.ray.direction) >= -.0001) return null;
    plane.setFromNormalAndCoplanarPoint(normal, at);
    return ray.ray.intersectPlane(plane, new THREE.Vector3());
  }

  function phoneTarget(id, point) {
    if (!canTouchPhone(id)) return phone.guide(id, null);
    const at = phone.position(point);
    const close = at.z >= -.025 && at.z <= .21;
    const direct = close && !id.startsWith('controller-');
    const project = () => phone.screen.localToWorld(phone.screen.worldToLocal(point.clone()).setZ(0));
    if (direct && at.inside) return phone.guide(id, at) ?? project();
    const aimed = pointOnScreen();
    if (direct) {
      const guided = phone.guide(id, at);
      if (guided) return guided;
    }
    if (aimed && aimed.distanceTo(ray.ray.origin) < .88) {
      const aim = phone.position(aimed);
      const guided = phone.guide(id, aim);
      if (guided || aim.inside) return guided ?? aimed;
    }
    return close && at.inside ? phone.guide(id, at) ?? project() : phone.guide(id, null);
  }

  function samplePhoneTip(id, tip) {
    if (!tip || !canTouchPhone(id) || phoneRays.has(id)) {
      phoneTips.delete(id);
      if (handPokes.delete(id)) phone.release(id, { inside: false }, false);
      return;
    }
    const at = phone.position(tip);
    const prior = phoneTips.get(id);
    const armed = at.z > .034 || Boolean(prior?.armed);
    phoneTips.set(id, { point: tip.clone(), at, armed });
    if (handPokes.has(id)) {
      if (at.z > .027 || at.z < -.075) {
        phone.release(id, handPokes.get(id), at.z > .027);
        handPokes.delete(id);
      } else if (at.inside) {
        phone.drag(id, at);
        handPokes.set(id, at);
      }
      return;
    }
    if (!prior?.armed || at.z > .014 || prior.point.distanceToSquared(tip) > .18 ** 2) return;
    const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(phone.screen.getWorldQuaternion(new THREE.Quaternion()));
    const contact = phonePokeCrossing(prior.at, at, prior.point.clone().sub(tip).dot(normal));
    if (contact) {
      phoneTips.get(id).armed = false;
      const target = phone.pokeTarget(id, contact);
      if (phone.touch(id, target)) handPokes.set(id, target);
    }
  }

  function pressPhoneRay(id, point) {
    if (!point || !canTouchPhone(id)) return false;
    const at = phone.position(point);
    if (!phone.press(id, at)) return false;
    phoneRays.set(id, at);
    return true;
  }

  function movePhoneRay(id, point) {
    if (!phoneRays.has(id) || !point) return;
    const at = phone.position(point);
    phone.drag(id, at);
    phoneRays.set(id, at);
  }

  function targets(max) {
    ray.far = max;
    return ray.intersectObjects(pickable, true).filter(hit => {
      for (let item = hit.object; item; item = item.parent) if (!item.visible) return false;
      const frame = hit.object.userData.frame;
      return hit.object.userData.screen || hit.object.userData.curtain || hit.object.userData.monitor ||
        hit.object.userData.mirror || hit.object.userData.lampSwitch || hit.object.userData.wardrobeDoor ||
        hit.object.userData.roomAction ||
        hit.object.userData.shopAction ||
        hit.object.userData.lockedDoorSide ||
        (frame && !frame.detached) ||
        hit.object.userData.prop?.active || hasParent(hit.object, scenePhysics.doorObject);
    });
  }

  function hasParent(object, parent) {
    for (; object; object = object.parent) if (object === parent) return true;
    return false;
  }

  function aimedAtPickup() {
    const object = targets(4.7)[0]?.object;
    const prop = object?.userData.screen ? scenePhysics.props.get(data.phone.id) : object?.userData.prop;
    return prop && !prop.held && (prop.def.id === data.phone.id || prop.def.candy);
  }

  const HAND_MECHANISM_REACH = .3;
  function handMechanism(hit) {
    const info = hit.object.userData;
    const prop = info.prop;
    return Boolean(info.wardrobeDoor || info.lockedDoorSide || prop?.pull ||
      hasParent(hit.object, scenePhysics.doorObject));
  }

  function pressAt(id, isGrab, orientation, { allowPropGrab = true } = {}) {
    sound.unlock();
    const venue = date?.active();
    if (venue) return venue.press?.(id, ray, orientation, null, isGrab) ?? false;
    if (!isGrab && id === 'mouse' && canTouchPhone(id))
      return pressPhoneRay(id, pointOnScreen());
    const hit = targets(4.7)[0];
    if (!hit) return false;
    const { screen, curtain, monitor, mirror: mirrorHit, frame, lampSwitch, roomAction,
      lockedDoorSide, shopAction: action } = hit.object.userData;
    if (action) return shopAction(action);
    // Knobs, levers, drawer pulls, wardrobe doors, the door leaf and pull
    // cords are worked by hand: in VR they answer only to a hand that is at
    // them (the grip-button physical grab), never to the pointer from across
    // the room. The desktop mouse keeps its ray.
    if (id !== 'mouse' && handMechanism(hit) && ray.ray.origin.distanceTo(hit.point) > HAND_MECHANISM_REACH) return false;
    if (hit.object.userData.wardrobeDoor) {
      const door = hit.object.userData.wardrobeDoor;
      door.begin(hit.point);
      wardrobeDrag = { door, distance: hit.distance };
      return true;
    }
    if (lockedDoorSide) {
      const head = viewer().getWorldPosition(new THREE.Vector3());
      if (!upgrade.corridorContains(head) || !scenePhysics.canReachPoint(ray.ray.origin, hit.point)) return false;
      tryCorridorLatch(hit.object, id);
      return true;
    }
    if (roomAction) { roomAction(); return true; }
    if (lampSwitch) { toggleBedsideLamp(); return true; }
    if (mirrorHit) {
      mirrorTilt = .12 * Math.sign(hit.point.x - (mirror?.getWorldPosition(new THREE.Vector3()).x ?? 0) || 1);
      show('O espelho balança. Ainda dá tempo de arrumar o cabelo.', 3);
      return true;
    }
    if (frame) {
      const normal = (frame.normal ?? new THREE.Vector3(0, 0, 1).transformDirection(hit.object.matrixWorld)).clone();
      const before = hit.point.clone().addScaledVector(normal, isGrab ? .12 : .044);
      const after = hit.point.clone().addScaledVector(normal, -.014);
      return upgrade.strike(before, after, .045, scenePhysics.dropFrame);
    }
    if (!isGrab && scenePhysics.pressKey(hit.object)) return true;
    const prop = screen ? scenePhysics.props.get(data.phone.id) : hit.object.userData.prop;
    if (screen && !isGrab) return false;
    if (curtain) { disturb(hit.point, Math.sign(ray.ray.direction.z) * .28); return true; }
    if (monitor && !isGrab) { toggleMonitor(); return true; }
    if (prop?.pull && !isGrab) return scenePhysics.canReach(prop, ray.ray.origin, hit.point) &&
      scenePhysics.click(prop, ray.ray.origin);
    if (allowPropGrab && prop && scenePhysics.canReach(prop, ray.ray.origin, hit.point)) {
      const distance = hit.distance;
      const selected = scenePhysics.gripAt(prop, hit.point);
      const pullToHand = (prop.def.id === data.phone.id || prop.def.candy) && id !== 'mouse' && immersive;
      if (scenePhysics.grab(id, hit.point, orientation, selected,
        { contact: hit.point, from: ray.ray.origin, remote: !pullToHand })) {
        inputs.set(id, { distance: pullToHand ? 0 : distance });
        return true;
      }
    }
    if (hasParent(hit.object, scenePhysics.doorObject)) {
      const before = hit.point.clone().addScaledVector(ray.ray.direction, -.065);
      scenePhysics.pushDoor(hit.point, before);
      return true;
    }
    return false;
  }

  function setDesktopRay(event) {
    const view = scene.camera;
    const box = canvas.getBoundingClientRect();
    const pointer = new THREE.Vector2((event.clientX - box.left) / box.width * 2 - 1, 1 - (event.clientY - box.top) / box.height * 2);
    view.updateWorldMatrix(true, false);
    ray.far = 4.7;
    ray.setFromCamera(pointer, view);
    return view.getWorldQuaternion(new THREE.Quaternion());
  }

  function finish(id, useRay, commit = true) {
    if (wardrobeDrag) {
      wardrobeDrag.door.end();
      wardrobeDrag = null;
    }
    if (date?.active()) { date.active().release?.(id, commit); return; }
    const touch = phoneRays.get(id);
    if (phoneRays.delete(id)) {
      const point = useRay && id === 'mouse' && pointOnScreen();
      phone.release(id, point ? phone.position(point) : touch, commit && canTouchPhone(id));
    }
    if (id === 'mouse' && inputs.has(id)) {
      inputs.delete(id);
      scenePhysics.release(id, commit);
    } else if (inputs.delete(id) || scenePhysics.hand.has(id)) scenePhysics.release(id, commit);
  }

  // During the opening the canvas only talks to the phone's screen menu: the
  // pointer ray is hit-tested against the real screen mesh, in screen pixels.
  function openingPointer(kind, event) {
    if (kind === 'down') sound.unlock();
    setDesktopRay(event);
    const hit = ray.intersectObject(phone.screen, false)[0];
    const result = opening.pointer(kind, hit ? phone.position(hit.point) : null);
    if (kind === 'move') canvas.style.cursor = result ? 'pointer' : '';
    return result;
  }

  function wireDesktop() {
    canvas = scene.canvas;
    canvas.addEventListener('contextmenu', event => event.preventDefault());
    canvas.addEventListener('pointerdown', event => {
      if (!immersive && opening?.capturesInput) { if (event.button === 0) openingPointer('down', event); return; }
      if (immersive || event.button === 1) return;
      const stage = date?.active();
      if (isDateEnding(stage)) return;
      if (!menu.visible && event.button === 0 && stage?.exitResult()) return;
      if (event.button === 2 && dispensed?.held === 'mouse') {
        finish('mouse', false);
        return;
      }
      const id = 'mouse';
      const orientation = setDesktopRay(event);
      const hit = event.button === 0 && menu.hit(ray);
      if (menu.visible) {
        if (hit) desktopMenuPress = { object: hit.object, x: event.clientX, y: event.clientY };
        return;
      }
      const grabbed = pressAt(id, event.button === 2, orientation) ||
        (event.button === 2 && date?.active()?.beginSwipe(id, ray));
      if (!grabbed) return;
      desktopGesture = event.pointerId;
      canvas.setPointerCapture(event.pointerId);
      if (look) look.mouseDown = false;
    });
    canvas.addEventListener('pointermove', event => {
      if (!immersive && opening?.capturesInput) { openingPointer('move', event); return; }
      if (immersive || isDateEnding(date?.active())) return;
      const orientation = setDesktopRay(event);
      if (menu.visible) { menu.hover(menu.hit(ray)); return; }
      date?.active()?.focus(ray);
      if (desktopGesture !== event.pointerId && dispensed?.held !== 'mouse') return;
      if (date?.active()) { date.active().move('mouse', ray, orientation); return; }
      if (wardrobeDrag) {
        wardrobeDrag.door.drag(ray.ray.at(wardrobeDrag.distance, new THREE.Vector3()));
        return;
      }
      const held = inputs.get('mouse');
      if (held) scenePhysics.updateGrab('mouse', ray.ray.at(held.distance, new THREE.Vector3()), orientation);
      if (phoneRays.has('mouse')) movePhoneRay('mouse', pointOnScreen());
    });
    canvas.addEventListener('pointerup', event => {
      if (!immersive && opening?.capturesInput) {
        if (event.button === 0) openingPointer('up', event);
        canvas.style.cursor = '';
        return;
      }
      if (desktopMenuPress && event.button === 0) {
        const start = desktopMenuPress;
        desktopMenuPress = undefined;
        setDesktopRay(event);
        const hit = menu.hit(ray);
        if (hit?.object === start.object && Math.hypot(event.clientX - start.x, event.clientY - start.y) < 8) menu.activate(hit);
        return;
      }
      if (desktopGesture !== event.pointerId) return;
      setDesktopRay(event);
      if (dispensed?.held !== 'mouse') finish('mouse', true);
      desktopGesture = undefined;
    });
    canvas.addEventListener('pointercancel', event => {
      desktopMenuPress = undefined;
      if (desktopGesture !== event.pointerId) return;
      finish('mouse', false, false);
      desktopGesture = undefined;
    });
  }

  const xrVisuals = new THREE.Group();
  scene.object3D.add(xrVisuals);
  const teleport = createTeleportPreview(THREE, scene.object3D);
  const pointerGeometry = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0,0,0), new THREE.Vector3(0,0,-1)
  ]);
  for (const side of ['left', 'right']) {
    const line = new THREE.Line(pointerGeometry,
      new THREE.LineBasicMaterial({ color: 0xefbae7, transparent: true, opacity: .48, depthWrite: false }));
    const marker = new THREE.Mesh(new THREE.RingGeometry(.073, .082, 32),
      new THREE.MeshBasicMaterial({ color: 0xefbae7, side: THREE.DoubleSide }));
    marker.rotateX(-Math.PI / 2);
    xrVisuals.add(line, marker);
    line.visible = marker.visible = false;
    line.name = 'XR pointer ' + side;
    controls[side] = { line, marker, stick: new THREE.Vector2(), buttons: [false, false],
      aim: createAimFilter(), teleport: createTeleportGesture(),
      fingers: createFingerFilter(), fingerInput: {}, fingerAt: null };
  }

  let controllerButtons;

  // The laser of the avatar hand drawn for `pose`: from the extended index
  // fingertip along the finger (avatar-hands.js pointerRay).
  function fingerLaser(side, pose) {
    const finger = pose && avatar.pointerRay(side, pose);
    return finger && { position: finger.origin,
      orientation: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, -1), finger.direction) };
  }

  function displayRay(control, pose, length) {
    control.line.visible = Boolean(pose);
    if (!pose) return;
    control.line.position.copy(pose.position);
    control.line.quaternion.copy(pose.orientation);
    control.line.scale.z = length;
    control.line.material.depthTest = !menu.visible;
    control.line.material.opacity = control.menuPoint ? .95 : menu.visible ? .65 : .48;
    control.line.renderOrder = menu.visible ? UI_LAYER.menuPointer : 0;
  }

  function activateXrMenu(hit) {
    if (!hit) return false;
    const now = performance.now();
    if (now - lastMenuAction >= 250 && menu.activate(hit)) lastMenuAction = now;
    return true;
  }

  function xrSources() {
    return currentXrFrame(scene)?.session?.inputSources ??
      scene.xrSession?.inputSources ?? scene.renderer.xr.getSession()?.inputSources ?? [];
  }

  function controllerInput(side, venue, useHandRay) {
    const control = controls[side];
    const id = 'controller-' + side;
    const sources = Array.from(xrSources());
    const source = sources.find(item => item.handedness === side && !item.hand &&
      item.targetRayMode !== 'gaze' && (item.gripSpace || item.targetRaySpace)) ??
      (useHandRay ? sources.find(item => item.hand && item.handedness === side) : undefined);
    // Sample in the scene tick. Three's optional controller groups would also
    // sample these same spaces before the tick, with no guard on getPose.
    const sampled = controllerSpaces(THREE, scene, rig.object3D, source, side);
    if (source !== control.source) {
      control.lastPose = null;
      control.buttons = [false, false];
      if (control.action != null) finish(id, false, false);
      control.action = null;
      control.gripStartedAt = -Infinity;
    }
    control.source = source;
    if (sampled) {
      control.lastPose = sampled;
      control.lastPoseAt = elapsed;
    }
    const grip = sampled ?? (elapsed - control.lastPoseAt < .12 ? control.lastPose : null);
    const aim = grip?.aim;
    const gamepad = source?.gamepad;
    // xr-standard Touch/Index layout: [0] trigger, [1] squeeze, [3] thumbstick,
    // [4] A/X, [5] B/Y, [6] thumbrest (optional). Capacitive touch drives the
    // free hand fingers; grabbing still uses the squeeze threshold below.
    readControllerFingerInput(gamepad, control.fingerInput);
    if (side === 'left' && venue) {
      const held = Boolean(gamepad?.buttons[5]?.pressed); // Y on Quest Touch
      venue.setObjectivesHeld('controller', held);
      if (held && !control.objectivesHeld) haptic('left', .24);
      control.objectivesHeld = held;
    }
    const trigger = gamepad?.buttons[0]?.pressed ? Math.max(.6, gamepad.buttons[0].value ?? 0) : gamepad?.buttons[0]?.value ?? 0;
    const squeeze = gamepad?.buttons[1]?.pressed ? Math.max(.6, gamepad.buttons[1].value ?? 0) : gamepad?.buttons[1]?.value ?? 0;
    const fingerInput = control.fingerInput;
    const fingerDt = control.fingerAt == null ? 1 / 72 : elapsed - control.fingerAt;
    control.fingerAt = elapsed;
    updateControllerFingers(control.fingers, fingerInput, fingerDt);
    const useFingerMapping = Boolean(gamepad) && !source?.hand;
    const avatarPose = grip ? { position: grip.position, orientation: grip.orientation, trigger, squeeze,
      anchored: grip.hasGrip && !source?.hand, triggerTouch: fingerInput.triggerTouch,
      thumbTouch: fingerInput.thumbTouch, thumbPress: fingerInput.thumbPress } : null;
    if (avatarPose && useFingerMapping) {
      avatarPose.fingerCurls = control.fingers.curls;
      avatarPose.thumbRaise = control.fingers.thumbRaise;
    }
    control.avatarPose = avatarPose;
    control.pointerTarget = control.menuPoint = null;
    if (!aim || !grip) {
      phone.clearGuide(id);
      displayRay(control, null);
      if (control.action != null) {
        if (!venue && !scenePhysics.hand.get(id)?.remote) scenePhysics.release(id, false, 'tracking-lost');
        finish(id, false, false);
      }
      venue?.handContact(id, null);
      control.action = null;
      control.contactPoint = null;
      control.doorPoint = null;
      if (!source) control.buttons = [false, false];
      control.stick.set(0,0);
      control.voiceHeld = control.muteHeld = false;
      return null;
    }

    control.stick.set(gamepad?.axes[2] ?? 0, gamepad?.axes[3] ?? 0);
    // The laser leaves the avatar's extended index fingertip along the finger.
    // Hit-testing and the drawn beam use this one ray.
    const laser = fingerLaser(side, avatarPose) ?? aim;
    pointRay(THREE, ray, laser);
    ray.far = 4.7;
    const menuHit = menu.hit(ray);
    if (!menu.visible) venue?.focus(ray);
    if (menuHit) {
      menuHover ??= menuHit;
      control.menuPoint = menuHit.point;
    }
    if (menuHit || venue) phone.clearGuide(id);
    const screenHit = !menuHit && !venue && phoneTarget(id, laser.position);
    let laserLength = menuHit?.distance ?? 2.2;
    if (screenHit) {
      // The beam stays on the finger and stops on the glass; the guided
      // button is only the logical target.
      const glass = pointOnScreen();
      laserLength = (glass ?? screenHit).distanceTo(laser.position);
      control.pointerTarget = phone.screen.worldToLocal(screenHit.clone());
    }
    displayRay(control, laser, laserLength);
    control.avatarPose.pointDirection = ray.ray.direction.clone();
    control.avatarPose.pointing = Boolean(menuHit || screenHit);
    if (wardrobeDrag) wardrobeDrag.door.drag(grip.contact ?? ray.ray.at(1.2, new THREE.Vector3()));
    const events = controllerButtons?.read(source) ?? [false,false];
    const pressed = [trigger > .55 || events[0], squeeze > .55 || events[1]];
    const previous = control.buttons ?? [false, false];
    const physical = !venue && useHandRay && !source?.hand && scenePhysics.physicalHands.setPose(
      id, grip.position, grip.orientation, elapsed, viewer().getWorldPosition(new THREE.Vector3()),
      { open: !pressed[1] });
    if (pressed[1] && !previous[1]) control.gripStartedAt = elapsed;
    const nearby = physical && !menuHit && !screenHit && !scenePhysics.hand.has(id)
      ? scenePhysics.catchTarget(id, grip.contact, grip.position) : null;
    if (phoneRays.has(id)) movePhoneRay(id, screenHit);
    if (control.action != null && !pressed[control.action]) {
      finish(id, false);
      control.action = null;
    }
    if (source?.hand && control.avatarPose) control.avatarPose.trigger = Number(pressed[0]);
    if (control.action == null) {
      let grabbed;
      const gripEdge = pressed[1] && !previous[1];
      if (gripEdge || (nearby && bufferedGrip(pressed[1], elapsed, control.gripStartedAt))) {
        if (venue) grabbed = venue.press(id, ray, grip.orientation, grip.contact, true, grip.position);
        else if (nearby && scenePhysics.grab(id, grip.contact, grip.orientation, nearby,
          { from: grip.position, wrist: grip.position })) {
          inputs.set(id, { distance: 0 });
          grabbed = true;
        } else if (gripEdge) grabbed = pressAt(id, true, grip.orientation, {
          allowPropGrab: !physical || aimedAtPickup()
        });
        if (grabbed) control.action = 1;
      } else if (pressed[0] && !previous[0]) {
        if (venue?.exitResult() || activateXrMenu(menuHit)) {
          control.action = 0;
        } else if (venue?.skillPlaying() && !venue.dancePlaying()) venue.skillInput(side);
        else {
          const handPickup = !venue && !screenHit && source?.hand && aimedAtPickup();
          if (screenHit ? pressPhoneRay(id, screenHit) : pressAt(id, Boolean(handPickup), grip.orientation))
            control.action = 0;
        }
      }
      if (venue?.dancePlaying() && grip) {
        const previousGrip = control.skillGripPosition;
        if (pressed[0] && previous[0] && previousGrip) {
          const delta = grip.position.clone().sub(previousGrip);
          venue.skillSlash(side, delta.x, delta.y, delta.z);
        }
        control.skillGripPosition = grip.position.clone();
      } else control.skillGripPosition = null;
    }
    control.buttons = pressed;
    if (venue) {
      venue.move(id, ray, grip.orientation, grip.contact);
      venue.handContact(id, grip.contact);
    }
    else {
      const current = physical ? physicalProbe(THREE, physical, grip.contact) : grip.contact;
      let doorContact;
      if (control.contactPoint && !scenePhysics.hand.has(id)) {
        const touched = contactBedroom(control.contactPoint, current, control.contactTime, .035, false, 0, id);
        doorContact = scenePhysics.pushDoor(current, control.doorPoint ?? control.contactPoint, .042, Boolean(control.doorPoint));
        if (touched && !doorContact && !control.avatarPose.anchored)
          control.avatarPose.position = grip.position.clone().add(touched.sub(current));
      }
      control.doorPoint = doorContact;
      if (doorContact && !control.avatarPose.anchored)
        control.avatarPose.position = grip.position.clone().add(doorContact.clone().sub(current));
      control.contactPoint = current;
      control.contactTime = elapsed;
      const hold = inputs.get(id);
      if (hold) scenePhysics.updateGrab(id, hold.distance ? ray.ray.at(hold.distance, new THREE.Vector3()) :
        grip.contact, grip.orientation);
    }
    if (side === 'right' && venue) {
      const held = Boolean(gamepad?.buttons[4]?.pressed);
      if (held && !control.voiceHeld && !venue.isInteracting()) {
        date.voice().toggle();
        haptic('right', .38);
      }
      control.voiceHeld = held;
      const gestureHeld = Boolean(gamepad?.buttons[3]?.pressed);
      if (gestureHeld && !control.gestureHeld && !venue.isInteracting()) performDateGesture();
      control.gestureHeld = gestureHeld;
    }
    if (side === 'left' && venue) {
      const held = Boolean(gamepad?.buttons[4]?.pressed);
      if (held && !control.muteHeld) {
        date.voice().toggle();
        haptic('left', .38);
      }
      control.muteHeld = held;
    }
    return grip.contact;
  }

  // `wantLanding` keeps the floor search (path sweeps against the room's
  // obstacles) off the frame budget unless the hand is pointing, pinching or
  // already aiming a teleport.
  function handAim(origin, control, screenHit, direction, menuHit, wantLanding = true) {
    if (direction.lengthSq() < .5) return null;
    const aim = { position: origin.clone(), orientation: new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 0, -1), direction.clone()) };
    ray.set(origin, direction);
    ray.far = 4.7;
    const hit = menuHit ?? targets(4.7)[0];
    const spot = wantLanding && !screenHit && !hit ? resolveTeleportLanding(origin, direction, reachableFloor) : null;
    const teleporting = Boolean(control.teleport?.aiming);
    control.marker.visible = Boolean(spot) && !teleporting;
    if (spot) control.marker.position.copy(spot).setY(.013);
    control.avatarPose.pointDirection = direction.clone();
    control.pointerTarget = screenHit && phone.screen.worldToLocal(screenHit.clone());
    const length = screenHit ? origin.distanceTo(screenHit) :
      hit?.distance ?? (teleporting ? .24 : spot ? origin.distanceTo(spot) : .72);
    displayRay(control, aim, length);
    return { aim, spot };
  }

  function reachableFloor(landing) {
    if (choosingMatch()) return null;
    const head = viewer().getWorldPosition(new THREE.Vector3());
    const inRoom = Math.abs(landing.x) <= 2.2 && landing.z >= -2.45 && landing.z <= 2.45;
    if ((!inRoom && !upgrade.corridorContains(landing)) ||
      Math.hypot(head.x - landing.x, head.z - landing.z) > HAND_ACTION_THRESHOLDS.teleport.maxDistance) return null;
    const goal = landing.clone().setY(head.y);
    const safe = walkBedroom(head, goal, scenePhysics.playerObstacles(), THREE.MathUtils.clamp(head.y, .55, 2.1));
    return safe.distanceTo(goal) < .06 ? safe : null;
  }

  function stepToFloor(landing) {
    const safe = reachableFloor(landing);
    if (!safe) return null;
    const head = viewer().getWorldPosition(new THREE.Vector3());
    rig.object3D.position.x += safe.x - head.x;
    rig.object3D.position.z += safe.z - head.z;
    lastHead = safe;
    scenePhysics.physicalHands.clear();
    return safe;
  }

  // A pinch starts a teleport-aim gesture before a floor spot is necessarily
  // valid. While pinched the preview follows the best landing; releasing the
  // pinch commits the last valid spot after a short debounce.
  function updateHandTeleport(side, hand, control, aiming) {
    const gesture = control.teleport;
    const hide = () => {
      if (teleportSide === side) {
        teleport.hide();
        teleportSide = null;
      }
    };
    if (!gesture.aiming) {
      hide();
      return false;
    }
    const blocked = scenePhysics.hand.has(side) || inputs.has(side) ||
      phoneRays.has(side) || handPokes.has(side);
    if (blocked) {
      gesture.cancel();
      control.landing = null;
      hide();
      return false;
    }
    if (hand.pinched) {
      gesture.press(elapsed);
      if (aiming?.spot) {
        gesture.target(aiming.spot);
        control.landing = aiming.spot;
      }
      if (gesture.spot) {
        teleport.show(gesture.spot, hand.pinchPosition, Boolean(aiming?.spot));
        teleportSide = side;
      } else hide();
      control.marker.visible = false;
      return false;
    }

    gesture.release(elapsed);
    const result = gesture.update(elapsed);
    if (result) {
      hide();
      control.landing = null;
      if (!result.fire || !result.spot) return false;
      const landed = stepToFloor(result.spot);
      if (landed) {
        haptic(side, .32);
        playDesignEvent('teleport');
      }
      return Boolean(landed);
    }

    // Release debounce is still pending: keep the last valid landing visible
    // but red, so a tracking flicker does not make the target disappear.
    if (gesture.spot) {
      teleport.show(gesture.spot, hand.pinchPosition, true);
      teleportSide = side;
    } else hide();
    control.marker.visible = false;
    return false;
  }

  function contactBedroom(from, to, previousTime, radius, fingertip = false, minPropSpeed = 0, side = 'right') {
    if (from.distanceToSquared(to) > .12 * .12) return null;
    const seconds = elapsed - previousTime;
    scenePhysics.hitCord(from, to, seconds);
    upgrade.strike(from, to, seconds, scenePhysics.dropFrame, radius);
    if (fingertip) {
      scenePhysics.tapKeyboard(from, to);
      upgrade.additions.touch(from, to, elapsed);
      const action = upgrade.shop.touch(from, to, elapsed);
      if (action) shopAction(action);
      const handle = upgrade.touchLockedDoor(from, to);
      if (handle) tryCorridorLatch(handle, side);
    }
    if (upgrade.bedside.touchesSwitch(from, to)) toggleBedsideLamp();
    const curtainForce = THREE.MathUtils.clamp((to.z - from.z) * 3.2, -.11, .11);
    if (Math.abs(curtainForce) > .006) disturb(to, curtainForce);
    const physical = scenePhysics.physicalHands.get(side) ?? scenePhysics.physicalHands.get('controller-' + side);
    return physical ? null : scenePhysics.bumpProp(from, to, seconds, radius, elapsed, minPropSpeed);
  }

  function handGrabTarget(side, palm, fingertip, assist) {
    // The palm is the primary contact probe. A fingertip can rescue a small
    // object that sits just outside the palm radius.
    return assist ?? scenePhysics.nearest(palm, HAND_GRAB.palmRadius, palm, side, { palmProbe: true }) ??
      scenePhysics.nearest(fingertip, HAND_GRAB.fingertipRadius, fingertip, side, { palmProbe: true });
  }

  // Reusable adaptive-grasp sample/evaluation. Only props within the broad
  // phase around the hand are tested; the proxy boxes were cached at load.
  const graspSample = {
    proxy: null,
    palm: new THREE.Vector3(),
    palmNormal: new THREE.Vector3(),
    orientation: new THREE.Quaternion(),
    tips: {
      thumb: new THREE.Vector3(), index: new THREE.Vector3(), middle: new THREE.Vector3(),
      ring: new THREE.Vector3(), pinky: new THREE.Vector3()
    },
    curls: null,
    pinched: false,
    closing: false,
    closed: false,
    holdType: null,
    side: 'right'
  };
  const graspEval = { point: new THREE.Vector3(), normal: new THREE.Vector3() };

  function fillGraspSample(side, webHand, palm, orientation, actions, holdType = null) {
    const matrices = webHand.worldMatrices;
    graspSample.tips.thumb.setFromMatrixPosition(matrices[4]);
    graspSample.tips.index.setFromMatrixPosition(matrices[9]);
    graspSample.tips.middle.setFromMatrixPosition(matrices[14]);
    graspSample.tips.ring.setFromMatrixPosition(matrices[19]);
    graspSample.tips.pinky.setFromMatrixPosition(matrices[24]);
    graspSample.palm.copy(palm);
    graspSample.orientation.copy(orientation);
    graspSample.palmNormal.set(0, palmSign(side), 0).applyQuaternion(orientation);
    graspSample.curls = actions.curls ?? {};
    graspSample.pinched = Boolean(webHand.pinched);
    graspSample.side = side;
    graspSample.holdType = holdType;
    return graspSample;
  }

  function findAdaptiveGrab(side, webHand, palm, orientation, actions, {
    types = null, closing = false, closed = false, holdType = null
  } = {}) {
    const sample = fillGraspSample(side, webHand, palm, orientation, actions, holdType);
    sample.closing = closing;
    sample.closed = closed;
    let best = null;
    let bestScore = 0;
    for (const prop of scenePhysics.props.values()) {
      if (!prop.active || prop.held || !prop.object.visible || !prop.grasp ||
          (prop.profile && !prop.profile.modules.GrabProfile)) continue;
      const body = prop.body;
      if (body.position.distanceTo(palm) > GRASP.broadPhase + body.boundingRadius) continue;
      prop.grasp.setPose(body.position, body.quaternion);
      sample.proxy = prop.grasp;
      evaluateGrips(sample, graspEval);
      if (!graspEval.contact || !graspEval.type) continue;
      if (types && !types.includes(graspEval.type)) continue;
      if (graspEval.score <= bestScore || !scenePhysics.canReach(prop, palm, graspEval.point)) continue;
      bestScore = graspEval.score;
      best = {
        prop, type: graspEval.type, profile: graspEval.profile, score: graspEval.score,
        thickness: graspEval.thickness, gap: graspEval.gap,
        point: graspEval.point.clone()
      };
    }
    sample.proxy = null;
    return best;
  }

  function updateAdaptiveHold(side, webHand, palm, orientation, actions, grabState) {
    const prop = grabState.target;
    if (!prop?.grasp) return null;
    const sample = fillGraspSample(side, webHand, palm, orientation, actions, grabState.mode);
    prop.grasp.setPose(prop.body.position, prop.body.quaternion);
    sample.proxy = prop.grasp;
    sample.closing = true;
    sample.closed = Boolean(actions.grab);
    const result = updateGraspHold(grabState, sample);
    sample.proxy = null;
    if (result.switched || result.type) {
      grabState.mode = result.switched ?? grabState.mode;
      grabState.profile = result.profile ?? grabState.profile;
      grabState.thickness = result.thickness ?? grabState.thickness;
    }
    return result;
  }

  function handInteractions() {
    if (vrTrace?.active) vrTrace.mark('hand-sample');
    handPose.update();
    if (vrTrace?.active) {
      const left = handPose.getHand('left');
      const right = handPose.getHand('right');
      vrTrace.mark('hand-sampled', Number(left.active) + Number(right.active));
      if (left.rejected || right.rejected) vrTrace.mark('hand-rejected', Number(left.rejected) + Number(right.rejected));
    }
    for (const side of ['left', 'right']) {
      const webHand = handPose.getHand(side);
      const control = controls[side];
      control.marker.visible = false;
      controllerInput(side, null, !webHand.active);
      if (!webHand.active) {
        phone.clearGuide(side);
        const grabState = handGrabs.get(side);
        if (grabState) {
          // Brief tracking dropouts keep the object in hand; a longer gap
          // releases it through the normal throw path.
          const step = updateHandGrab(grabState, { active: false });
          if (step.release) {
            // Lost tracking drops the object; it must not fling it with the
            // last palm velocity.
            finish(side, false, false);
            handGrabs.delete(side);
          }
        }
        const seen = trackedHands.get(side);
        if (seen !== undefined && elapsed - seen > HAND_TRACKING_GRACE) {
          if (inputs.has(side) || phoneRays.has(side)) finish(side, false, false);
          scenePhysics.release(side, false, 'tracking-lost');
          control.landing = null;
          control.teleport.cancel();
          control.aim.reset();
          if (teleportSide === side) {
            teleport.hide();
            teleportSide = null;
          }
          if (handPokes.has(side)) phone.release(side, handPokes.get(side), false);
          handPokes.delete(side);
          phoneTips.delete(side);
          trackedHands.delete(side);
          handGrabs.delete(side);
          handPose.resetPinch(side);
          previous.delete(side);
        }
        continue;
      }
      if (vrTrace?.active) vrTrace.mark('hand-interact');
      trackedHands.set(side, elapsed);
      const { wristWorld, pinchPosition, indexTipWorld, wristPosition } = webHand;
      const actions = webHand.actions ?? {};
      const palmSuppressed = side === 'left' && palmGestureLatch;
      const basis = trackedHandBasis(THREE, webHand);
      const orientation = basis ?? new THREE.Quaternion().setFromRotationMatrix(wristWorld);
      const physical = scenePhysics.physicalHands.setPose(side, wristPosition, orientation, elapsed,
        viewer().getWorldPosition(new THREE.Vector3()), { open: !actions.grab && !webHand.pinched });
      control.avatarPose = physical ? { position: wristPosition, orientation, tracked: webHand } : null;
      if (!physical) continue;
      const grabPalm = palmCenter(wristPosition,
        new THREE.Vector3().setFromMatrixPosition(webHand.worldMatrices[11]));
      const grabState = handGrabs.get(side) ?? createHandGrabState();
      handGrabs.set(side, grabState);
      if (grabState.holding && !scenePhysics.hand.has(side)) resetHandGrab(grabState);
      const physicalTip = physicalProbe(THREE, physical, indexTipWorld);
      const at = phone.position(physicalTip);
      // Aim from the headset's native hand target ray whenever possible; the
      // index-finger joint ray swings badly while the fingers curl for a pinch.
      const nativeAim = webHand.source?.targetRaySpace &&
        sampleSpace(THREE, scene, rig.object3D, webHand.source.targetRaySpace);
      const palmPoint = wristPosition.clone().lerp(pinchPosition, .6);
      let rawOrigin;
      let rawDirection;
      if (nativeAim) {
        rawOrigin = nativeAim.position;
        rawDirection = new THREE.Vector3(0, 0, -1).applyQuaternion(nativeAim.orientation);
      } else {
        const head = viewer();
        const fallback = shoulderAim(
          head.getWorldPosition(new THREE.Vector3()),
          palmPoint,
          side,
          head.getWorldQuaternion(new THREE.Quaternion())
        );
        rawOrigin = fallback.position;
        rawDirection = fallback.direction;
      }
      const aimDelta = Math.min(.1, Math.max(.001, elapsed - (control.aimAt ?? elapsed)));
      control.aimAt = elapsed;
      if (webHand.justPinched || webHand.justReleased) control.aim.freeze(elapsed);
      const smoothed = control.aim.update(rawOrigin, rawDirection, aimDelta, elapsed);
      // The beam starts at the index fingertip; its direction stays on the
      // stable native target ray (the index joints swing while pinching).
      const origin = physicalTip.clone();
      const direction = smoothed.direction;
      ray.set(origin, direction);
      ray.far = 4.7;
      const menuHit = menu.hit(ray);
      if (menuHit) menuHover ??= menuHit;
      if (menuHit) phone.clearGuide(side);
      control.menuPoint = menuHit?.point;
      const screenHit = menuHit ? null : phoneTarget(side, physicalTip);
      const wantLanding = Boolean(actions.point || webHand.pinched || webHand.justPinched || control.teleport.aiming);
      const aiming = handAim(origin, control, screenHit, direction, menuHit, wantLanding);
      // Floor targeting is a point/pinch action, not a side effect of letting
      // the hand hang downward while making a fist.
      if (!actions.point && !webHand.pinched && !control.teleport.aiming) control.marker.visible = false;
      const nativeSelect = controllerButtons?.read(webHand.source)[0] ?? false;
      const selectEdge = nativeSelect && !control.handSelect;
      control.handSelect = nativeSelect;
      // Wrapping the fingers around an object also brings thumb and index
      // together. That contact is part of the grab, not a pinch, so it must not
      // select, start a teleport or release what the hand is holding. A pinch
      // that is actually touching a thin prop is a grab, not a menu/teleport.
      const propFree = !handPokes.has(side) && !phoneRays.has(side) && !inputs.has(side) &&
        !scenePhysics.hand.has(side);
      const assist = propFree && !menuHit && !screenHit ? scenePhysics.catchTarget(side, grabPalm) : null;
      const pinchReady = (webHand.justPinched || bufferedGrip(webHand.pinched, elapsed, grabState.pinchedAt)) &&
        !palmSuppressed;
      const pinchCandidate = pinchReady && !actions.grab && !grabState.holding && propFree && !menuHit && !screenHit
        ? findAdaptiveGrab(side, webHand, grabPalm, orientation, actions,
          { types: ['pinch', 'tripod', 'lateral'], closing: true })
        : null;
      const grabbing = Boolean(actions.grab) || grabState.holding || Boolean(pinchCandidate);
      const pinchStart = webHand.justPinched && !grabbing && !palmSuppressed;
      const menuSelected = (selectEdge || pinchStart) && activateXrMenu(menuHit);
      if (handPokes.has(side) && !canTouchPhone(side)) {
        phone.release(side, at, false);
        handPokes.delete(side);
      }
      if (!menuSelected && (selectEdge || pinchStart) && !handPokes.has(side) && !scenePhysics.hand.has(side) &&
        !phoneRays.has(side) && !inputs.has(side)) {
        if (screenHit) pressPhoneRay(side, screenHit);
        // Teleport aiming belongs to one hand at a time, never starts while the
        // menu or the phone screen owns the pinch, and needs the ray to point
        // at least a little toward the floor.
        else if (pinchStart && aiming &&
          !pressAt(side, true, orientation, { allowPropGrab: false }) &&
          !menu.visible && !canTouchPhone(side) && (teleportSide === null || teleportSide === side) &&
          !controls[side === 'left' ? 'right' : 'left'].teleport.aiming &&
          direction.y < HAND_AIM_LIMITS.beginMinDown) {
          // Enter teleport aim even when this frame has no landing yet; the
          // last valid spot is kept while the pinch is held.
          control.teleport.begin(elapsed);
          if (aiming.spot) {
            control.teleport.target(aiming.spot);
            control.landing = aiming.spot;
          }
        }
      }
      const canStartGrab = !menuSelected && propFree;
      // While held, re-score the grip against the same proxy. A pinch can
      // upgrade to a power wrap (or a wrap open back onto a pinch) without
      // dropping the object.
      let adaptiveHold = null;
      if (grabState.holding && scenePhysics.hand.get(side)?.adaptive && grabState.target?.grasp) {
        adaptiveHold = updateAdaptiveHold(side, webHand, grabPalm, orientation, actions, grabState);
        if (adaptiveHold?.switched) scenePhysics.setGripMode(side, adaptiveHold.switched);
        if (adaptiveHold?.release) {
          finish(side, false, false);
          resetHandGrab(grabState);
          adaptiveHold = null;
        }
      }
      const precisionHold = grabState.mode === 'pinch' || grabState.mode === 'tripod';
      const holdPoint = precisionHold ? pinchPosition : grabPalm;
      const closingGrab = Boolean(actions.grab) && !grabState.closed;
      let grabInfo = pinchCandidate;
      const grabStep = updateHandGrab(grabState, {
        active: true,
        closed: Boolean(actions.grab),
        open: Boolean(actions.open),
        palm: grabPalm,
        now: elapsed,
        pinched: Boolean(webHand.pinched && !palmSuppressed),
        pinchHeld: precisionHold ? Boolean(adaptiveHold ? !adaptiveHold.release : webHand.pinched && !palmSuppressed) : null,
        findPinchTarget: canStartGrab && !screenHit && !menuHit && pinchCandidate ? () => pinchCandidate.prop : null,
        pinchTarget: pinchCandidate?.prop ?? null,
        pinchThickness: pinchCandidate?.thickness ?? 0,
        pinchProfile: pinchCandidate?.profile ?? null,
        holdPoint,
        findTarget: canStartGrab ? () => {
          const hit = findAdaptiveGrab(side, webHand, grabPalm, orientation, actions,
            { types: ['power', 'hook', 'lateral'], closed: true });
          if (hit) grabInfo = hit;
          return hit?.prop ?? handGrabTarget(side, grabPalm, indexTipWorld, assist);
        } : null
      });
      if (grabStep.grab) {
        const info = grabInfo && grabInfo.prop === grabStep.grab ? grabInfo : null;
        const grabbed = scenePhysics.grab(side, info?.point ?? grabPalm, orientation, grabStep.grab, {
          contact: info?.point ?? grabPalm,
          from: approachPoint(grabPalm, orientation, side),
          wrist: wristPosition,
          adaptive: Boolean(info),
          gripType: info?.type ?? null
        });
        if (!grabbed) resetHandGrab(grabState);
        else if (info) {
          grabState.mode = info.type;
          grabState.profile = info.profile;
          grabState.thickness = info.thickness;
          grabState.score = info.score;
        }
      } else if (grabStep.hold && scenePhysics.hand.has(side)) {
        scenePhysics.updateGrab(side, grabStep.hold, orientation, adaptiveHold?.type ?? grabState.mode);
      }
      if (!grabStep.grab && !grabStep.hold && closingGrab) {
        // A closed hand around a corridor knob rattles it even though the knob
        // is part of the animated door rather than a loose physics prop.
        const knob = upgrade.nearestLockedKnob?.(grabPalm, .115);
        if (knob) tryCorridorLatch(knob, side);
      }
      if (grabStep.release) finish(side, false);
      if (actions.justOpen && !webHand.pinched && scenePhysics.hand.has(side))
        finish(side, false);
      if (phoneRays.has(side)) {
        if (!canTouchPhone(side)) finish(side, false, false);
        else {
          movePhoneRay(side, screenHit);
          if (!nativeSelect && !webHand.pinched) finish(side, false);
        }
      }
      if (webHand.pinched && !palmSuppressed) {
        if (handPokes.has(side) && at.inside) {
          phone.drag(side, at);
          handPokes.set(side, at);
        }
        // Hand-held props are driven by the closed-hand palm pose above. Only
        // a ray/controller hold still follows the pinch point.
        const hold = inputs.get(side);
        if (hold) {
          const goal = hold.distance && aiming ? ray.ray.at(hold.distance, new THREE.Vector3()) : pinchPosition;
          scenePhysics.updateGrab(side, goal, orientation);
        }
      } else if (webHand.justReleased) {
        if (handPokes.has(side)) {
          phone.release(side, handPokes.get(side), true);
          handPokes.delete(side);
        }
        // A closed-hand hold ends when the hand opens, not when a pinch that
        // happened inside the fist lets go.
        if (!grabState.holding) finish(side, false);
        // The teleport is committed by updateHandTeleport after the release
        // debounce, using the last valid landing spot.
      }
      updateHandTeleport(side, webHand, control, aiming);
      const was = previous.get(side);
      if (!webHand.pinched && !scenePhysics.hand.has(side)) {
        samplePhoneTip(side, physicalTip);
        if (was) {
          contactBedroom(was.physicalTip, physicalTip, was.time, .014, true, HAND_GRAB.reachSpeed, side);
          const monitorDepth = monitorContact(physicalTip);
          if (monitorDepth !== null && monitorDepth < .018 && monitorDepth > -.025) {
            const previousDepth = monitorContact(was.physicalTip);
            if (previousDepth !== null && previousDepth <= -.027 && elapsed - lastMonitorTouch > .32) {
              toggleMonitor();
              lastMonitorTouch = elapsed;
            }
          }
        }
      }
      const middle = new THREE.Vector3().setFromMatrixPosition(webHand.worldMatrices[11]);
      const palm = physicalProbe(THREE, physical, wristPosition.clone().lerp(middle, .72));
      let doorPalm, doorTip;
      if (was && !scenePhysics.hand.has(side)) {
        contactBedroom(was.palm, palm, was.time, .039, false, HAND_GRAB.reachSpeed, side);
        doorPalm = scenePhysics.pushDoor(palm, was.doorPalm ?? was.palm, .046, Boolean(was.doorPalm));
        if (!doorPalm && !webHand.pinched)
          doorTip = scenePhysics.pushDoor(physicalTip, was.doorTip ?? was.physicalTip, .028, Boolean(was.doorTip));
      }
      previous.set(side, { point: clone(indexTipWorld), physicalTip, wrist: wristPosition.clone(), palm,
        doorPalm, doorTip, time: elapsed });
    }
    if (vrTrace?.active) vrTrace.mark('hand-return');
  }

  function moveXR(delta) {
    const head = viewer();
    const point = head.getWorldPosition(new THREE.Vector3());
    if (lastHead && lastHead.distanceToSquared(point) > 20 ** 2) return;
    const direction = head.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
    const right = direction.clone().cross(up);
    const { stick } = controls.left;
    const goal = point.clone();
    if (!choosingMatch() && stick.lengthSq() > .045) {
      goal.addScaledVector(direction, -stick.y * delta * 1.1);
      goal.addScaledVector(right, stick.x * delta * 1.1);
    }
    const height = THREE.MathUtils.clamp(point.y, .55, 2.1);
    const end = walkBedroom(lastHead ?? point, goal, scenePhysics.playerObstacles(), height);
    rig.object3D.position.x += end.x - point.x;
    rig.object3D.position.z += end.z - point.z;
    lastHead = end;

    const turn = controls.right.stick.x;
    if (Math.abs(turn) > .66 && !snapHeld) {
      snapHeld = true;
      const pivot = new THREE.Vector3(end.x, 0, end.z);
      const offset = rig.object3D.position.clone().sub(pivot);
      const angle = -Math.sign(turn) * Math.PI / 6;
      offset.applyAxisAngle(up, angle);
      rig.object3D.position.copy(pivot.add(offset));
      rig.object3D.rotateY(angle);
    } else if (Math.abs(turn) < .26) snapHeld = false;
  }

  let seatedSkillTime;
  function seatedInput(stage) {
    handPose.update();
    const head = viewer();
    const mouth = mouthPoint(THREE, head.getWorldPosition(new THREE.Vector3()),
      new THREE.Vector3(0, 0, -1).applyQuaternion(head.getWorldQuaternion(new THREE.Quaternion())));
    stage.skillAxis(controls.left.stick.x, controls.left.stick.y,
      Math.min(.05, Math.max(.001, elapsed - (seatedSkillTime ?? elapsed))));
    seatedSkillTime = elapsed;
    for (const side of ['left', 'right']) {
      const hand = handPose.getHand(side);
      controllerInput(side, stage, !hand.active);
      const control = controls[side];
      control.marker.visible = false;
      const grabState = handGrabs.get(side) ?? createHandGrabState();
      handGrabs.set(side, grabState);
      if (!hand.active) {
        // Short tracking dropouts keep the prop; a longer gap drops it.
        if (grabState.holding && updateHandGrab(grabState, { active: false }).release) stage.release(side, false);
        const seen = trackedHands.get(side);
        if (seen !== undefined && elapsed - seen > HAND_TRACKING_GRACE) {
          stage.release(side, false);
          resetHandGrab(grabState);
          trackedHands.delete(side);
          handPose.resetPinch(side);
          dateKeys.delete(side);
        }
        shhGestures.get(side)?.reset();
        stage.handContact(side, null);
        continue;
      }
      trackedHands.set(side, elapsed);
      // Index fingertip held to the lips ("shh") toggles the microphone. It
      // re-arms only after the hand leaves the mouth, so it cannot flutter.
      const shh = shhGestures.get(side) ?? createShhGesture();
      shhGestures.set(side, shh);
      if (stage.holding?.(side)) shh.reset();
      else if (shh.update(hand.indexTipWorld, mouth, elapsed).toggle) {
        const nowMuted = date.voice().toggleMute();
        haptic(side, nowMuted ? .5 : .35);
      }
      // The venue may drop the hold on its own (exit, restart, a new venue).
      if (grabState.holding && !stage.holding?.(side)) resetHandGrab(grabState);
      // Grips use the hand basis (+X thumb, +Z toward the wrist), the same
      // convention as controllers and the bedroom.
      const rotation = trackedHandBasis(THREE, hand) ?? new THREE.Quaternion().setFromRotationMatrix(hand.wristWorld);
      control.avatarPose = { position: hand.wristPosition, orientation: rotation, tracked: hand };
      const native = hand.source?.targetRaySpace && sampleSpace(THREE, scene, rig.object3D, hand.source.targetRaySpace);
      // As in the bedroom, the beam starts at the index fingertip and follows
      // the hand (native target ray, or a shoulder-through-palm estimate).
      const head = viewer();
      const aim = handPointerPose(hand, native?.orientation, head.getWorldPosition(new THREE.Vector3()),
        head.getWorldQuaternion(new THREE.Quaternion()), side);
      pointRay(THREE, ray, aim);
      ray.far = 4.7;
      const menuHit = menu.hit(ray);
      if (!menu.visible) stage.focus(ray);
      if (menuHit) menuHover ??= menuHit;
      control.menuPoint = menuHit?.point;
      displayRay(control, aim, menuHit?.distance ?? 1.4);
      const actions = hand.actions ?? {};
      const palmSuppressed = side === 'left' && palmGestureLatch;
      const palm = palmCenter(hand.wristPosition, new THREE.Vector3().setFromMatrixPosition(hand.worldMatrices[11]));
      // A pinch that actually touches a thin prop is a grab, not a button,
      // menu or teleport press. The contact scorer decides which props fit.
      const propFree = !dateKeys.has(side) && !stage.holding?.(side) && !stage.isInteracting?.();
      const pinchSample = fillGraspSample(side, hand, palm, rotation, actions);
      pinchSample.closing = true;
      pinchSample.closed = false;
      const pinchHit = hand.justPinched && !actions.grab && propFree && !menuHit && !palmSuppressed
        ? stage.adaptiveTarget?.(pinchSample, ['pinch', 'tripod', 'lateral']) ?? null
        : null;
      // Thumb and index meet inside a closing fist; that is part of the grab,
      // not a pinch.
      const grabbing = Boolean(actions.grab) || grabState.holding || Boolean(pinchHit);
      const pinchStart = hand.justPinched && !grabbing && !palmSuppressed;
      const nativeSelect = controllerButtons?.read(hand.source)[0] ?? false;
      const selectHeld = (hand.pinched && !palmSuppressed) || nativeSelect;
      const selectStart = !grabbing && !control.handSelect && (pinchStart || nativeSelect);
      const menuSelected = selectStart && activateXrMenu(menuHit);
      control.handSelect = selectHeld;
      // Pinch: buttons, cards, lids, doors and far props along the ray.
      if (!menuSelected && selectStart && !dateKeys.has(side) && !stage.holding?.(side))
        stage.press(side, ray, rotation, hand.pinchPosition, false, hand.wristPosition);
      let adaptiveHold = null;
      if (grabState.holding && stage.updateGrasp) {
        const sample = fillGraspSample(side, hand, palm, rotation, actions, grabState.mode);
        sample.closing = true;
        sample.closed = Boolean(actions.grab);
        adaptiveHold = stage.updateGrasp(side, sample);
        if (adaptiveHold?.switched) stage.setGripMode?.(side, adaptiveHold.switched);
        if (adaptiveHold?.release) {
          stage.release(side);
          resetHandGrab(grabState);
          adaptiveHold = null;
        }
      }
      const precisionHold = grabState.mode === 'pinch' || grabState.mode === 'tripod';
      const holdPoint = precisionHold ? hand.pinchPosition : palm;
      let grabInfo = pinchHit;
      // Closed hand: take the prop under the palm; a pinch can also start a
      // precision hold on a thin prop.
      const grabStep = updateHandGrab(grabState, {
        active: true, closed: Boolean(actions.grab), open: Boolean(actions.open), palm, now: elapsed,
        pinched: Boolean(hand.pinched && !palmSuppressed),
        pinchHeld: precisionHold ? Boolean(adaptiveHold ? !adaptiveHold.release : hand.pinched && !palmSuppressed) : null,
        pinchTarget: pinchHit?.prop ?? null,
        pinchThickness: pinchHit?.thickness ?? 0,
        pinchProfile: pinchHit?.profile ?? null,
        holdPoint,
        findTarget: menuSelected || stage.holding?.(side) ? null : () => {
          const sample = fillGraspSample(side, hand, palm, rotation, actions);
          sample.closing = true;
          sample.closed = true;
          const hit = stage.adaptiveTarget?.(sample, ['power', 'hook', 'lateral']);
          if (hit) {
            grabInfo = hit;
            return hit.prop;
          }
          return stage.nearestGrabbable?.(palm, HAND_GRAB.palmRadius);
        }
      });
      if (grabStep.grab) {
        const info = grabInfo && grabInfo.prop === grabStep.grab ? grabInfo : null;
        const grabbed = info
          ? stage.grabAdaptive(side, pinchSample, approachPoint(palm, rotation, side), hand.wristPosition, info)
          : stage.grabNear(side, palm, rotation, approachPoint(palm, rotation, side), hand.wristPosition);
        if (!grabbed) resetHandGrab(grabState);
        else if (info) {
          grabState.mode = info.type;
          grabState.profile = info.profile;
          grabState.thickness = info.thickness;
          grabState.score = info.score;
          stage.setGripMode?.(side, info.type);
        }
      }
      if (grabStep.release) stage.release(side);
      // A prop picked up by a pinch that then closes into a fist stays held
      // while the hand is closed, and drops when it opens.
      else if (!grabState.holding && actions.grab && stage.holding?.(side)) {
        grabState.holding = true;
        grabState.closed = true;
        grabState.adopted = true;
      }
      if (!grabState.holding) grabState.adopted = false;
      // An adopted/precision hold keeps following the pinch point it was
      // taken with, so the prop does not jump to the palm.
      const heldPrecision = grabState.mode === 'pinch' || grabState.mode === 'tripod';
      if (grabState.holding) stage.move(side, ray, rotation,
        heldPrecision || grabState.adopted ? hand.pinchPosition : palm);
      else if (hand.pinched && !palmSuppressed) stage.move(side, ray, rotation, hand.pinchPosition);
      else if (!palmSuppressed) {
        stage.release(side);
        if (!dateKeys.has(side) && stage.poke(hand.indexTipWorld)) dateKeys.add(side);
        else if (dateKeys.has(side) && !stage.pokeNear(hand.indexTipWorld)) dateKeys.delete(side);
      }
      stage.handContact(side, hand.wristPosition.clone().lerp(hand.indexTipWorld, .43));
    }
  }

  function haptic(side, amount, duration = 70) {
    if (!immersive || amount <= 0 || !['left', 'right'].includes(side)) return;
    const source = Array.from(xrSources()).find(item => item.handedness === side && item.gamepad);
    const actuator = source?.gamepad?.hapticActuators?.[0];
    if (actuator?.pulse) {
      try { void actuator.pulse(Math.max(.025, Math.min(1, amount)), duration).catch(() => {}); }
      catch { /* actuator is optional */ }
    }
  }

  function ensureVenueAudio(context) {
    if (!venueAudio) venueAudio = createAudioDesign({ context });
    else venueAudio.setContext(context);
    return venueAudio;
  }

  function venueAudioContext() {
    sound.unlock();
    return sound.context ?? null;
  }

  function beginVenueAmbience(root, venueId) {
    if (!venueId) return null;
    const context = venueAudioContext();
    if (!context) return null;
    const point = new THREE.Vector3();
    const anchors = new Map();
    const resolveAnchor = name => {
      if (!anchors.has(name)) anchors.set(name, root.getObjectByName(name));
      return anchors.get(name)?.getWorldPosition(point) ?? null;
    };
    return ensureVenueAudio(context).startAmbience(venueId, { resolveAnchor });
  }

  let bedroomSynthsReady = false;
  function ensureBedroomAudio() {
    const context = sound.context;
    if (!context) return null;
    if (!bedroomAudio) bedroomAudio = createAudioDesign({ context });
    else bedroomAudio.setContext(context);
    if (bedroomSynthsReady) return bedroomAudio;
    bedroomSynthsReady = true;
    bedroomAudio.registerSynth('bedroom-match', () => sound.play(true, .19));
    bedroomAudio.registerSynth('bedroom-tone', () => sound.play(false, .05));
    bedroomAudio.registerSynth('bedroom-room-tone', () => true);
    bedroomAudio.registerSynth('bedroom-hall-tone', () => true);
    bedroomAudio.registerSynth('bedroom-buzz', () => { sound.buzz(1); return true; });
    bedroomAudio.registerSynth('bedroom-mint', () => sound.play(true, requestedReduced ? .038 : .075));
    bedroomAudio.registerSynth('bedroom-latch', (_context, offset) => sound.latch(offset));
    bedroomAudio.registerSynth('bedroom-locked-rattle', (_context, offset) => sound.lockedRattle(offset));
    bedroomAudio.registerSynth('bedroom-shatter', (_context, offset, options) =>
      sound.shatter(offset, options?.impact ?? .6));
    bedroomAudio.registerSynth('bedroom-creature-sting', () => sound.creatureSting(requestedReduced));
    bedroomAudio.registerSynth('bedroom-teleport', () => sound.teleport());
    bedroomAudio.registerSynth('bedroom-croak', (_context, offset, options) => {
      const distance = offset.length();
      const pan = options?.pan ?? (distance > .001 ? offset.x / distance : 0);
      sound.croak(pan);
    });
    return bedroomAudio;
  }

  // Bedroom ambience beds (room tone + night crickets + street/wind) live in
  // the catalog, not in the procedural room tone. Start them with the room
  // tone, fade the night cue with the window time, and park them during dates.
  function startBedroomAmbience() {
    const design = ensureBedroomAudio();
    if (!design || design.context?.state === 'closed') return null;
    if (bedroomAmbience) return bedroomAmbience;
    bedroomAmbience = design.startAmbience('bedroom', {
      volume: 1,
      scaleFor: cue => cue.sample === 'ambience.night' ? (bedroomNightLevel ? 1 : 0) : 1
    });
    return bedroomAmbience;
  }

  function stopBedroomAmbience() {
    bedroomAmbience?.stop();
    bedroomAmbience = null;
  }

  function setBedroomNight(night) {
    const level = night ? 1 : 0;
    if (bedroomNightLevel === level) return;
    bedroomNightLevel = level;
    bedroomAmbience?.setGroupScale('ambience.night', level, 1.6);
  }

  function playDesignEvent(event, offset, options = {}) {
    const design = ensureBedroomAudio();
    return design ? design.playEvent(event, offset, options) : false;
  }

  // Map the story phase to the horror director's narrative phase (approach →
  // isolation → revelation) so the ambient-event phase filters line up with
  // the game's own progression.
  function horrorPhase(phase) {
    if (phase === PHASES.AFTERMATH) return 'revelation';
    if (phase === PHASES.WAIT || phase === PHASES.PREP || phase === PHASES.EXIT) return 'isolation';
    return 'approach';
  }

  // The director's directional events (behind/left/right/…) need the listener
  // basis. `cameraListenerPose` returns position/forward/up; derive `right`.
  function headListenerPose() {
    const pose = cameraListenerPose(viewer());
    if (!pose) return null;
    const [fx, fy, fz] = pose.forward;
    const [ux, uy, uz] = pose.up;
    pose.right = [fy * uz - fz * uy, fz * ux - fx * uz, fx * uy - fy * ux];
    return pose;
  }

  let mountedVenueController = null;
  const activeVenueRoom = () => VENUE_AUDIO_ROOM[date?.getView()?.session?.venueId] ?? 'bistro';

  // Installed lazily: the AudioContext only exists after the first unlock, and
  // the install is a silent no-op until then. Exactly one install per session.
  function ensureHorrorAudio() {
    const context = sound.context;
    if (!context) return null;
    if (horrorAudio) return horrorAudio;
    horrorAudio = installInteractionAudio({
      events: scenePhysics.events,
      context,
      design: ensureBedroomAudio(),
      listener: headListenerPose,
      room: mountedVenueController ? activeVenueRoom() : 'bedroom',
      venueMusic: mountedVenueController?.music,
      doorOpen: () => scenePhysics.doorOpenFraction(),
      bedroomAudio: sound,
      reduced: requestedReduced,
      // During the opening cinematic the bedroom interaction sample bank is
      // not needed yet; preloading 180 clips on the gate click was a long
      // task in the first seconds of the film. It loads after the opening.
      preloadSamples: !OPENING_MODE.enabled
    });
    if (mountedVenueController?.events) horrorAudio.attachBus(mountedVenueController.events);
    // Recent breakage feeds the director's `unrest` term.
    scenePhysics.events.on('break', () => { unrestLevel = 1; });
    scenePhysics.events.on('damage', () => { unrestLevel = Math.max(unrestLevel, .6); });
    return horrorAudio;
  }

  // One director update per frame with real game state. The creature's strike
  // is the peak threat; it decays after a few seconds.
  function updateHorrorAudio(delta, inCorridor, doorOpen, creatureCue) {
    const horror = ensureHorrorAudio();
    if (!horror) return;
    if (creatureCue) creatureThreat = 1;
    creatureThreat = Math.max(0, creatureThreat - delta / 3);
    unrestLevel = Math.max(0, unrestLevel - delta / 6);
    const night = scenery.time === 2;
    const candy = phone.getState().candy;
    const atmosphere = candyAtmosphere(candy, requestedReduced);
    const lamp = upgrade.lampLevel;
    const danger = night ? (inCorridor ? .85 : doorOpen * .55) : 0;
    const darkness = night
      ? THREE.MathUtils.clamp(atmosphere.darkness * .55 + (1 - lamp) * .5, 0, 1)
      : 0;
    horror.update(delta, {
      threatProximity: creatureThreat,
      environmentalDanger: danger,
      playerIsolation: inCorridor ? 1 : doorOpen * .4,
      darkness,
      unrest: unrestLevel,
      narrativePhase: horrorPhase(phase),
      relationship: date?.getView()?.session?.relationship ?? null
    });
  }

  function venueSound(kind, from, effect = {}) {
    if (date?.voice()?.state().recording) return;
    try {
      const context = sound.context;
      if (context?.state !== 'running') return;
      const ear = viewer();
      const position = from.clone();
      const runtime = ensureVenueAudio(context);
      // Character hits and ragdoll falls/recovery are routed by the
      // authoritative ImpactEvent (region + severity) or a named bank, never by
      // the generic prop knock. They keep the same HRTF head-relative path.
      if (kind === 'impact' && effect.event && typeof effect.event === 'object') {
        runtime.playCharacterHit(effect.event, {
          position, reduced: requestedReduced
        });
        return;
      }
      if (kind === 'ragdoll_fall' || kind === 'ragdoll_recovery') {
        runtime.playCharacterCue(kind === 'ragdoll_fall' ? CHARACTER_FALL_BANK : CHARACTER_RECOVERY_BANK, {
          position, volume: kind === 'ragdoll_fall' ? 1 : .9, reduced: requestedReduced
        });
        return;
      }
      const offset = position.clone().sub(ear.getWorldPosition(new THREE.Vector3()));
      offset.applyQuaternion(ear.getWorldQuaternion(new THREE.Quaternion()).invert());
      runtime.playLegacy(kind, offset, {
        ...effect,
        position,
        reduced: requestedReduced
      });
    } catch { /* The room is still playable with audio disabled. */ }
  }

  function hasXRPointer() {
    return controls.left.line.visible || controls.right.line.visible;
  }

  let shadowRefreshDue = 0;
  function updateShadowBudget() {
    const maps = scene.renderer?.shadowMap;
    if (!maps) return;
    if (date?.active()) {
      if (maps.autoUpdate) {
        // One shadow map, refreshed at a low cadence. Characters and tableware
        // keep moving, so a 8 Hz refresh reads as normal soft shadows while
        // removing ~90% of the shadow pass work.
        maps.autoUpdate = false;
        maps.needsUpdate = true;
        shadowRefreshDue = elapsed;
      } else if (elapsed >= shadowRefreshDue) {
        maps.needsUpdate = true;
        shadowRefreshDue = elapsed + (immersive ? .12 : .05);
      }
    } else if (!maps.autoUpdate) {
      maps.autoUpdate = true;
    }
  }

  let perfNext = 5;
  function logRuntimeBudget(label) {
    if (!scene.renderer) return;
    console.info('[wde perf]', label, runtimeCounts(scene.object3D), {
      drawCalls: scene.renderer.info.render.calls,
      triangles: scene.renderer.info.render.triangles,
      shadowMap: scene.renderer.shadowMap.enabled,
      shadowAutoUpdate: scene.renderer.shadowMap.autoUpdate
    });
  }

  function setGamePaused(value) {
    date?.setPaused(value);
    if (value) {
      date?.active()?.setObjectivesHeld?.('hand', false);
      handObjectivesOpen = false;
    }
    captions.setHidden(Boolean(value));
    sound.setPaused(value);
    if (!date?.active() && !opening?.capturesInput) {
      const movement = camera.components['wasd-controls'];
      if (value) movement?.pause();
      else movement?.play();
    }
    if (!immersive && !opening?.capturesInput) camera.setAttribute('look-controls', 'enabled', !value && !readFrom);
    if (!value) {
      for (const control of Object.values(controls)) displayRay(control, null);
      return;
    }
    desktopMenuPress = desktopGesture = undefined;
    if (look) look.mouseDown = false;
    const stage = date?.active();
    for (const id of ['mouse', 'left', 'right', 'controller-left', 'controller-right']) finish(id, false, false);
    for (const id of handPokes.keys()) phone.release(id, { inside: false }, false);
    handPokes.clear();
    for (const side of ['left', 'right']) {
      stage?.handContact?.(side, null);
      const control = controls[side];
      control.marker.visible = false;
      control.teleport.cancel();
      control.action = null;
    }
    handGrabs.clear();
    dateKeys.clear();
    scenePhysics.physicalHands.clear();
    teleport.hide();
    teleportSide = null;
    menu.follow(viewer(), immersive);
  }

  function performDateGesture() {
    middleFingerUntil = elapsed + 1.25;
    date.voice().choose('middle_finger');
  }

  const updateXRWeddingShortcut = createXRWeddingShortcut();

  function triggerPalmMenuGesture() {
    // The palm-up gesture never opens the menu or objectives during the opening.
    if (!palmGestureAllowed({ openingCapturesInput: Boolean(opening?.capturesInput) })) return;
    const stage = date?.active();
    if (menu.visible) {
      menu.close();
      haptic('left', .18);
      return;
    }
    if (stage?.setObjectivesHeld) {
      handObjectivesOpen = !handObjectivesOpen;
      stage.setObjectivesHeld('hand', handObjectivesOpen);
      haptic('left', handObjectivesOpen ? .24 : .14);
      return;
    }
    menu.show();
    haptic('left', .2);
  }

  function updatePalmAffordance() {
    const hand = handPose.getHand('left');
    const pose = immersive && !opening?.capturesInput && !isDateEnding(date.active())
      ? palmFacingViewer(hand, 'left', viewer().getWorldPosition(new THREE.Vector3()))
      : null;
    const visible = Boolean(pose?.faces) && avatar.object.visible;
    palmAffordance.visible = visible;
    if (visible) palmAffordance.position.copy(pose.wrist).addScaledVector(pose.normal, .018);
  }

  function updatePauseShortcut(delta, sources) {
    const right = sources.find(source => source.handedness === 'right' && !source.hand);
    const pressed = Boolean(right?.gamepad?.buttons[5]?.pressed);
    if (pressed && !pauseButtonHeld) menu.toggle();
    pauseButtonHeld = pressed;
    handPose.update();
    const leftHand = handPose.getHand('left'), rightHand = handPose.getHand('right');
    if (!leftHand.pinched) palmGestureLatch = false;
    const holdingLeft = scenePhysics.hand.has('left') ||
      Boolean(date?.active()?.holding?.('left')) || Boolean(handGrabs.get('left')?.holding);
    if (!palmGestureLatch && palmGestureAllowed({ openingCapturesInput: Boolean(opening?.capturesInput) }) &&
        palmMenuGesture(leftHand, 'left',
        viewer().getWorldPosition(new THREE.Vector3()), { holding: holdingLeft })) {
      palmGestureLatch = true;
      triggerPalmMenuGesture();
    }
    const bothPinched = leftHand.active && leftHand.pinched && rightHand.active && rightHand.pinched;
    if (!bothPinched || palmGestureLatch) {
      pausePinchTime = 0;
      pausePinchHeld = false;
    } else if (!menu.visible && !pausePinchHeld && !date?.active()?.holding('left') &&
        !date?.active()?.holding('right') && !scenePhysics.hand.has('left') && !scenePhysics.hand.has('right')) {
      pausePinchTime += delta;
      if (pausePinchTime >= .7) {
        pausePinchHeld = true;
        menu.show();
      }
    }
  }

  function updatePausedMenu(delta, sources) {
    menu.follow(viewer(), immersive, delta);
    if (!immersive) return;
    let hovered = null, hasPointer = false;
    for (const side of ['left', 'right']) {
      const control = controls[side];
      const hand = handPose.getHand(side);
      // A tracked hand drives the pointer whenever it is tracked.
      const source = pickPointerSource(sources, side, hand.active);
      const suppressed = side === 'left' && palmGestureLatch;
      const native = sampleSpace(THREE, scene, rig.object3D, source?.targetRaySpace);
      const trackedPointer = source?.hand && hand.active;
      const head = viewer();
      const aim = trackedPointer
        ? handPointerPose(hand, native?.orientation, head.getWorldPosition(new THREE.Vector3()),
          head.getWorldQuaternion(new THREE.Quaternion()), side)
        : native;
      const nativeSelect = source && controllerButtons?.read(source)[0];
      const held = suppressed ? false : source?.hand ? hand.pinched || nativeSelect : Boolean(source?.gamepad?.buttons[0]?.pressed || nativeSelect);
      const select = suppressed ? false : source?.hand ? hand.justPinched || nativeSelect && !control.handSelect : held && !control.buttons[0];
      control.handSelect = Boolean(held && source?.hand);
      control.buttons[0] = Boolean(held && !source?.hand);
      if (aim) pointRay(THREE, ray, aim);
      if (trackedPointer) {
        const orientation = trackedHandBasis(THREE, hand) ??
          new THREE.Quaternion().setFromRotationMatrix(hand.wristWorld);
        control.avatarPose = { position: hand.wristPosition, orientation, tracked: hand };
      } else if (source && !source.hand) {
        const grip = controllerSpaces(THREE, scene, rig.object3D, source, side);
        control.avatarPose = grip ? { position: grip.position, orientation: grip.orientation,
          anchored: grip.hasGrip } : null;
      } else control.avatarPose = null;
      const hit = aim ? menu.hit(ray) : null;
      control.menuPoint = hit?.point;
      displayRay(control, aim, hit?.distance ?? 1.4);
      hasPointer ||= Boolean(aim);
      hovered ??= hit;
      if (select && !pausePinchHeld && activateXrMenu(hit) && !menu.visible) return;
    }
    const gaze = menu.gaze(viewer(), hasPointer, delta);
    menu.hover(hovered ?? gaze);
    poseAvatar(delta);
  }

  function tick(delta) {
    const seconds = delta;
    delta = Math.min(delta, .05);
    // Background precompile yields whenever opening/date content needs frames.
    const openingState = opening?.state;
    const openingBusy = Boolean(opening) && openingState !== 'MAIN_MENU_IDLE' && openingState !== 'FIRST_PERSON_GAMEPLAY';
    const dateBusyNow = Boolean(date?.starting?.() || date?.active?.());
    if (openingBusy || dateBusyNow) abortPrecompile();
    else ensurePrecompile();
    if (openingDone && sound.context && !dateBusyNow) {
      if (!bedroomAmbience && !mountedVenueController) startBedroomAmbience();
      if (!bedroomSamplesPreloaded) {
        bedroomSamplesPreloaded = true;
        ensureBedroomAudio()?.preloadSamples?.('bedroom');
      }
    }
    scene.renderer.info.reset();
    const menuSources = immersive && !opening?.capturesInput ? Array.from(xrSources()) : [];
    if (immersive && !opening?.capturesInput && !isDateEnding(date.active()))
      updatePauseShortcut(delta, menuSources);
    updatePalmAffordance();
    if (VR_WEDDING_SHORTCUT && updateXRWeddingShortcut(menuSources, delta, canPreviewEnding())) {
      menu.show('wedding-characters');
      haptic('left', .28);
      haptic('right', .28);
    }
    if (menu.visible) {
      updatePausedMenu(delta, menuSources);
      return;
    }
    elapsed += delta;
    // One spatial pass per frame: desktop and XR both read the same camera/head
    // pose, so panners follow the ears exactly like the renderer follows the eyes.
    const listenerPose = cameraListenerPose(viewer());
    if (listenerPose) setListenerPose(listenerPose);
    advanceSpatialVoices();
    if (venueOcclusion && listenerPose) venueOcclusion.update(listenerPose.position, delta);
    updateShadowBudget();
    if (startupOptions.has('perf') && elapsed >= perfNext) {
      perfNext = elapsed + 5;
      logRuntimeBudget(date?.active() ? 'date' : 'bedroom');
    }
    menuHover = null;
    // Before the physics step: the phone's vibration moves its body this frame.
    // When the music is drop-synced, the opening clock follows AudioContext time
    // so the bird's feet contact cannot drift from the musical drop.
    const openingDelta = openingMusic?.clockDelta(delta) ?? delta;
    opening?.tick(openingDelta);
    openingShots?.tick(openingDelta);
    tickExploration(seconds);
    date.tick(delta);
    if (date.active()) {
      scenePhysics.physicalHands.clear();
      teleport.hide();
      teleportSide = null;
      controls.left.teleport.cancel();
      controls.right.teleport.cancel();
      venueMetrics?.collect(performance.now());
      const active = date.active();
      if (isDateEnding(active)) {
        if (immersive) {
          if (pendingSeat && scene.frame) { pendingSeat = false; date.recenter(); }
          handPose.update();
          const held = menuSources.some(source => source.gamepad?.buttons[0]?.pressed ||
            controllerButtons?.read(source)[0]);
          const pinched = ['left', 'right'].some(side => {
            const hand = handPose.getHand(side);
            return hand.active && hand.pinched;
          });
          active.hold('xr', held || pinched);
        }
        return;
      }
      if (!immersive) active.skillAxis(Number(skillKeys.right) - Number(skillKeys.left),
        Number(skillKeys.down) - Number(skillKeys.up), delta, false);
      if (immersive) {
        if (pendingSeat && scene.frame) { pendingSeat = false; date.recenter(); }
        menu.follow(viewer(), true, delta);
        seatedInput(date.active());
        const gaze = menu.gaze(viewer(), hasXRPointer(), delta);
        menu.hover(menuHover ?? gaze);
      } else menu.follow(viewer(), false);
      updateHorrorAudio(delta, false, 0, false);
      poseAvatar(delta);
      return;
    }
    // While the opening runs in the headset, controllers and hands only talk
    // to the film (gate, skip) and the phone menu: no locomotion or grabbing.
    const openingXr = immersive && Boolean(opening?.capturesInput);
    if (immersive && !openingXr) moveXR(delta);
    else if (!immersive && !readFrom && !opening?.ownsCamera) {
      const goal = choosingMatch() ? desktopLast : camera.object3D.position;
      const end = walkBedroom(desktopLast, goal, scenePhysics.playerObstacles(), data.start[1]);
      camera.object3D.position.copy(end);
      const held = dispensed?.held === 'mouse' && scenePhysics.hand.get('mouse');
      if (held) scenePhysics.updateGrab('mouse', held.point.clone().add(end.clone().sub(desktopLast)), held.orientation);
      desktopLast.copy(end);
    }
    menu.follow(viewer(), immersive, delta);
    if (opening && !openingXr && fingertipMarkers.left.visible | fingertipMarkers.right.visible)
      fingertipMarkers.left.visible = fingertipMarkers.right.visible = false;
    if (openingXr) openingXrInput(delta);
    else if (immersive) {
      // Headsets with a broken floor put the eyes near the ground; lift the rig
      // once so the player stands at a normal height.
      if (!heightCheck.done) {
        const headPose = sampleViewerPose(currentXrFrame(scene), scene.renderer?.xr.getReferenceSpace(), scene.time);
        const lift = headPose ? heightCheck.update(elapsed, headPose.transform.position.y) : null;
        if (lift) {
          rig.object3D.position.y += lift;
          console.info('VR floor corrected by', lift.toFixed(2), 'm');
        }
      }
      handInteractions();
      teleport.tick(delta);
      if (!handStatusShown && elapsed - vrEnteredAt > 2.2) {
        handStatusShown = true;
        const session = scene.xrSession ?? scene.renderer?.xr?.getSession?.();
        const features = session?.enabledFeatures ?? [];
        const handSources = Array.from(xrSources()).filter(source => source.hand);
        const left = handPose.getHand('left');
        const right = handPose.getHand('right');
        const leftJoints = left.jointCount;
        const rightJoints = right.jointCount;
        const tracked = left.active || right.active || leftJoints || rightJoints;
        // The source/joint counts are a diagnostic: shown only with the VR
        // trace on, never as a caption to players holding controllers.
        if (tracked) show('Mãos rastreadas: os dedos devem acompanhar sua mão.', 10);
        else if (vrTrace?.active) show(`Mãos ${features.includes('hand-tracking') ? 'habilitadas' : 'desabilitadas'}; ` +
          `fontes ${handSources.length}; juntas L${leftJoints} R${rightJoints}.`, 10);
      }
      const gaze = menu.gaze(viewer(), hasXRPointer(), delta);
      menu.hover(menuHover ?? gaze);
    }
    applyPhoneGrip();
    const eye = viewer();
    const mouth = new THREE.Vector3(0, -.094, -.083).applyQuaternion(eye.getWorldQuaternion(new THREE.Quaternion()))
      .add(eye.getWorldPosition(new THREE.Vector3()));
    // While the film flies over the city and the room cannot be seen, a world
    // whose bodies are all asleep has nothing to simulate: skip the 120 Hz
    // broadphase/narrowphase (3-6 ms per frame on a Quest-class CPU).
    if (!(opening?.active && openingShots?.interiorHidden && scenePhysics.settled())) scenePhysics.tick(delta, mouth);
    benchmark?.tick?.(scenePhysics, delta);
    scenery.tick(delta);
    // Street actors (cars, birds, clouds) move every frame outside the physics
    // world; their batched source meshes must be re-synced too.
    for (const car of scenery.cars) {
      scenePhysics.movedObjects.add(car.object);
      for (const wheel of car.wheels) scenePhysics.movedObjects.add(wheel);
    }
    for (const bird of scenery.birds) {
      scenePhysics.movedObjects.add(bird.object);
      scenePhysics.movedObjects.add(bird.left);
      scenePhysics.movedObjects.add(bird.right);
    }
    for (const cloud of scenery.clouds) scenePhysics.movedObjects.add(cloud.object);
    const position = viewer().getWorldPosition(new THREE.Vector3());
    // Always reconcile: crossing the corridor boundary and the story reaching
    // night must both open the door immediately, wherever the player stands.
    applyRoomTime(position);
    // The candy errand led through the retired corridor: no hint toward it.
    candyHints.setActive(false);
    candyHints.update(elapsed);
    if (upgrade.tick(delta, elapsed, phase === 'intro' && !scenePhysics.props.get(data.phone.id)?.held, position, scenePhysics.doorBlocks)) {
      playDesignEvent('monster_sting');
      creatureThreat = 1;
    }
    const lampLevel = upgrade.lampLevel;
    if (Math.abs(lampLevel - lastBuzzLevel) > .02) {
      lastBuzzLevel = lampLevel;
      sound.buzz(lampLevel);
    }
    wardrobe.tick(delta);
    const containerChanged = containerHiding.update();
    if (scenePhysics.consumeVisibilityChange?.() | containerChanged) {
      propBatches?.syncVisibility();
      scenePhysics.garmentBatches?.syncVisibility();
    }
    propBatches?.syncObjects(scenePhysics.movedObjects);
    scenePhysics.garmentBatches?.syncObjects(scenePhysics.movedObjects);
    if (mirror) {
      mirrorTilt = THREE.MathUtils.damp(mirrorTilt, 0, 6, delta);
      mirror.rotation.z = mirrorBaseZ + mirrorTilt;
    }
    const inCorridor = upgrade.corridorContains(position);
    scenery.setCorridor(inCorridor);
    sound.setCorridor(inCorridor);
    if (bedroomAudio) {
      bedroomAudio.setRoomGain('bedroom', inCorridor ? 0 : openingRoomLevel);
      bedroomAudio.setRoomGain('corridor', inCorridor ? 1 : 0);
    }
    // The bedroom horror/ambience graph is not used during the opening film:
    // installing it on the first frame after the gate click built the audio
    // runtime (noise/impulse buffers) in one ~90 ms long task in the first
    // seconds of the cutscene. Install it once gameplay starts.
    if (openingDone) {
      ensureHorrorAudio()?.setRoom(inCorridor ? 'corridor' : 'bedroom');
      updateHorrorAudio(delta, inCorridor, scenePhysics.doorOpenFraction(), false);
    }
    tickCandy(delta, viewer());
    candyCrumbs?.tick(delta);
    for (const prop of scenePhysics.props.values()) {
      const { position, velocity } = prop.body;
      if (prop.active && position.z < -2.05 && position.y > .9 && position.y < 2.4 && velocity.lengthSquared() > .45) {
        const force = THREE.MathUtils.clamp(velocity.z * delta * 1.3, -.07, .07);
        disturb(new THREE.Vector3(position.x, position.y, position.z), force);
      }
    }
    for (const cloth of curtainMeshes) cloth.tick(delta);
    if (!openingXr) poseAvatar(delta);
    if (narrationUntil && elapsed > narrationUntil) {
      narrationUntil = 0;
      narrator.textContent = '';
      captions.draw('', false);
    }
  }

  // The held phone sits at one fixed, mirrored hold in the hand (grip-pose.mjs
  // phoneHold): no eye tracking, no grab-time offset.
  function applyPhoneGrip() {
    const phone = scenePhysics.props.get(data.phone.id);
    if (!phone?.held) return;
    for (const [id, hold] of scenePhysics.hand) {
      if (hold.prop !== phone || hold.remote || id === 'reader') continue;
      const side = id.endsWith('left') ? 'left' : 'right';
      const pose = controls[side].avatarPose;
      if (!pose) continue;
      const basis = pose.tracked ? trackedHandBasis(THREE, pose.tracked) : pose.orientation;
      if (!basis) continue;
      const fixed = phoneGrip(THREE, pose.position, basis, side, avatar.handRig.getWorldScale(new THREE.Vector3()).x);
      scenePhysics.fixGrip(id, fixed.position, fixed.orientation, fixed.hold);
    }
  }

  function poseAvatar(delta) {
    const venue = date.active();
    const menuHands = venue?.menuHands();
    if (menuHands) {
      xrHands.hide();
      avatar.tick(viewer(), menuHands, delta, true);
      return;
    }
    const poses = {}, rayTargets = {}, showAvatarHands = {};
    for (const side of ['left', 'right']) {
      const current = controls[side].avatarPose;
      // Real time: `elapsed` stands still while the pause menu is open, which would
      // keep a lost hand's last pose on screen for as long as the menu stays up.
      const pose = handVisibility.pose(side, current, performance.now() / 1000);
      if (!pose) { xrHands.update(side, null); continue; }
      const id = pose.tracked ? side : 'controller-' + side;
      const gesture = side === 'right' && elapsed < middleFingerUntil ? 'middle_finger' : null;
      // A tracked hand holding a date prop is drawn like a controller hand,
      // snapped to the prop's grip.
      poses[side] = venue ? venue.heldPose(id, pose.tracked && venue.holding?.(id) ?
        { ...pose, tracked: null, squeeze: 1, gesture, handHeld: true } : { ...pose, gesture }) :
        drawnHandPose(pose, { aimingAtPhone: Boolean(controls[side].pointerTarget), holding: scenePhysics.hand.has(id) },
          value => scenePhysics.handOnObject(id, value));
      const correction = poses[side].trackingCorrection;
      const debugVisible = xrHands.update(side, pose.tracked, immersive &&
        (venue ? !venue.holding?.(id) : Boolean(correction)), correction);
      showAvatarHands[side] = !debugVisible;
      if (!venue && poses[side].heldBody && pose.tracked && poses[side].preset)
        poses[side] = { ...poses[side], tracked: null, squeeze: 1 };
      if (!venue && !poses[side].heldBody) {
        const phoneHit = controls[side].pointerTarget;
        const phonePoint = Boolean(canTouchPhone(id) && pose.pointDirection?.lengthSq() > .5);
        if (phonePoint) poses[side] = { ...poses[side], phonePoint };
        const rayGrip = scenePhysics.rayTarget(id);
        const endpoint = rayGrip ?? controls[side].menuPoint ??
          (phoneHit && phone.screen.localToWorld(phoneHit.clone()));
        if (endpoint) {
          // A UI hit is on the laser itself (the finger ray). Only a remote
          // hold tethers the beam to the held object.
          if (rayGrip) rayTargets[side] = rayGrip.clone();
          const start = pose.position.clone().addScaledVector(pose.pointDirection ?? new THREE.Vector3(), .12);
          poses[side] = { ...poses[side], rayHold: Boolean(rayGrip), phonePoint, pointing: true,
            phoneTip: !scenePhysics.physicalHands.get(id) && phoneHit && current?.tracked?.indexTipWorld,
            pointDirection: rayGrip ? endpoint.clone().sub(start).normalize() : pose.pointDirection };
        }
      }
    }
    const fingertips = avatar.tick(viewer(), immersive ? poses : {}, delta,
      immersive ? showAvatarHands : false);
    if (venue || !immersive || !fingertips) return;
    for (const side of ['left', 'right']) {
      const control = controls[side];
      const origin = fingertips[side];
      if (!control.avatarPose?.tracked)
        samplePhoneTip('controller-' + side, control.avatarPose ? origin : null);
      if (!origin || !control.line.visible) continue;
      if (poses[side]?.heldBody) { displayRay(control, null); continue; }
      // Controller beams are already the drawn finger's ray. A tracked hand's
      // beam keeps its stable direction but starts at the drawn fingertip.
      if (control.avatarPose?.tracked) control.line.position.copy(origin);
      if (!rayTargets[side]) continue;
      const direction = rayTargets[side].sub(control.line.position);
      control.line.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), direction.clone().normalize());
      control.line.scale.z = direction.length();
    }
  }

  let desktopPose;
  scene.addEventListener('enter-vr', () => {
    sound.unlock();
    immersive = Boolean(scene.xrSession || scene.renderer?.xr.getSession());
    if (!immersive) return;
    date.voice()?.resumeInput();
    leavePhone();
    desktopPose = { pos: clone(camera.object3D.position), direction: scene.camera.getWorldDirection(new THREE.Vector3()) };
    lastHead = null;
    lastMenuAction = -Infinity;
    pauseButtonHeld = pausePinchHeld = false;
    pausePinchTime = 0;
    palmGestureLatch = false;
    handObjectivesOpen = false;
    palmAffordance.visible = false;
    updateXRWeddingShortcut([], 0, false);
    snapHeld = false;
    document.body.classList.add('immersive');
    // Entered through COMEÇAR: the opening keeps the eyes shut and wakes the
    // player up beside the phone; the pause menu stays closed.
    const openingWake = Boolean(opening?.capturesInput);
    opening?.setImmersive(true);
    if (!openingWake && !isDateEnding(date.active())) menu.show();
    scenery.setImmersive(true);
    avatar.setImmersive(true);
    controllerButtons = nativeControllerButtons(scene.xrSession ?? scene.renderer.xr.getSession());
    vrEnteredAt = elapsed;
    handStatusShown = false;
    teleportSide = null;
    teleport.hide();
    for (const side of ['left', 'right']) { controls[side].teleport.cancel(); controls[side].aim.reset(); }
    if (openingWake) { /* the opening speaks for itself */ }
    else if (!isDateEnding(date.active())) show(
      VR_WEDDING_SHORTCUT && canPreviewEnding() ?
        'Casamento: pressione e segure os dois analógicos.' :
        'Pausa: pressione B no controle direito, mantenha uma pinça com as duas mãos ou faça uma pinça com a palma esquerda para cima.', 9);
    // The room keeps its authored lighting, including the window and lamp.
    // Skip the extra full-scene shadow pass in immersive bedroom frames.
    scene.renderer.shadowMap.enabled = DATE_SHADOWS && Boolean(date.active()) && !isDateEnding(date.active());
    scene.renderer.shadowMap.autoUpdate = !scene.renderer.shadowMap.enabled;
    scene.renderer.shadowMap.needsUpdate = scene.renderer.shadowMap.enabled;
    rig.object3D.position.set(0, 0, .15);
    heightCheck.reset();
    if (date.active()) pendingSeat = true;
  });
  scene.addEventListener('exit-vr', () => {
    compatibility?.restore();
    immersive = false;
    opening?.setImmersive(false);
    scenePhysics.physicalHands.clear();
    scene.renderer.shadowMap.enabled = false;
    scene.renderer.shadowMap.autoUpdate = true;
    teleport.hide();
    teleportSide = null;
    for (const side of ['left', 'right']) { controls[side].teleport.cancel(); controls[side].aim.reset(); }
    xrHands.hide();
    palmAffordance.visible = false;
    palmGestureLatch = false;
    date.active()?.setObjectivesHeld?.('hand', false);
    handObjectivesOpen = false;
    scenery.setImmersive(false);
    avatar.setImmersive(false);
    if (openingXrState.handsShown) {
      openingXrState.handsShown = false;
      if (opening?.capturesInput) avatar.object.visible = false;
    }
    menu.resetGaze();
    controllerButtons?.dispose();
    controllerButtons = null;
    trackedHands.clear();
    handGrabs.clear();
    handVisibility.clear();
    for (const side of ['left','right']) {
      const control = controls[side];
      handPose.resetPinch(side);
      control.avatarPose = control.lastPose = null;
      control.line.visible = control.marker.visible = false;
      control.landing = control.action = null;
      control.buttons = [false, false];
      control.voiceHeld = control.muteHeld = control.gestureHeld = control.handSelect = false;
      control.objectivesHeld = false;
      date.active()?.setObjectivesHeld?.('controller', false);
      control.stick.set(0,0);
    }
    date.voice()?.suspendInput();
    date.active()?.hold?.('xr', false);
    if (date.active()) for (const id of ['left', 'right', 'controller-left', 'controller-right']) date.active().release?.(id);
    document.body.classList.remove('immersive');
    captions.draw('', false);
    rig.object3D.position.set(0, 0, 0);
    rig.object3D.rotation.set(0, 0, 0);
    for (const id of [...scenePhysics.hand.keys()]) finish(id, false, false);
    for (const id of phoneRays.keys()) phone.release(id, { inside: false }, false);
    phoneRays.clear();
    phoneTips.clear();
    phone.clearGuide();
    for (const id of handPokes.keys()) phone.release(id, { inside: false }, false);
    handPokes.clear();
    if (!menu.visible && !opening?.capturesInput) camera.setAttribute('look-controls', 'enabled', !readFrom && date.active()?.kind !== 'rejection');
    if (date.active()) date.recenter();
    else if (desktopPose) {
      locateDesktop(desktopPose.pos, desktopPose.direction);
      desktopLast.copy(desktopPose.pos);
    }
  });
  function canPreviewEnding() {
    return Boolean(date && !date.active() && !date.starting() && !opening?.capturesInput);
  }

  function previewEnding(kind, matchId) {
    if (!canPreviewEnding()) return;
    sound.unlock();
    if (kind === 'rejection') void date.previewRejection(matchId);
    else void date.previewWedding(matchId, phone.getState().avatarGender ?? undefined);
  }

  readButton.addEventListener('click', readPhone);
  document.getElementById('changeTime').addEventListener('click', phone.cycleWindow);
  window.addEventListener('keydown', event => {
    if (event.defaultPrevented) return;
    if (opening?.capturesInput) {
      if (!event.repeat && opening.key(event.code)) event.preventDefault();
      return;
    }
    const stage = date.active();
    if (isDateEnding(stage)) {
      if (['Space', 'Enter', 'NumpadEnter'].includes(event.code)) {
        stage.hold(event.code, true);
        event.preventDefault();
      }
      return;
    }
    const weddingShortcut = event.code === 'KeyC' && (event.shiftKey || event.ctrlKey) &&
      !event.metaKey && !window.getSelection()?.toString() &&
      !event.target?.closest?.('input, textarea, [contenteditable]');
    if (!event.repeat && weddingShortcut && canPreviewEnding()) {
      menu.show('wedding-characters');
      event.preventDefault();
      return;
    }
    if (menu.visible) return;
    const handKey = { KeyA: 'left', KeyD: 'right' }[event.code];
    const cutKey = { KeyW: 'up', KeyS: 'down', ArrowUp: 'up', ArrowDown: 'down',
      ArrowLeft: 'left', ArrowRight: 'right' }[event.code];
    if (handKey) danceHands[handKey] = true;
    if (cutKey) danceCuts[cutKey] = true;
    if (date.active() && ['KeyA','ArrowLeft','KeyD','ArrowRight','KeyW','ArrowUp','KeyS','ArrowDown'].includes(event.code)) {
      if (['KeyA','ArrowLeft'].includes(event.code)) skillKeys.left = true;
      else if (['KeyD','ArrowRight'].includes(event.code)) skillKeys.right = true;
      else if (['KeyW','ArrowUp'].includes(event.code)) skillKeys.up = true;
      else skillKeys.down = true;
    }
    if (event.repeat) return;
    if (stage) {
      if (['Enter', 'NumpadEnter', 'Space', 'Escape'].includes(event.code) && date.active().exitResult()) {
        event.preventDefault();
        return;
      }
      if (['PageUp', 'PageDown'].includes(event.code) &&
          date.active().turnMenuPage(event.code === 'PageDown' ? 1 : -1)) event.preventDefault();
      if (date.getView()?.qte && ['Digit1','Digit2','Digit3'].includes(event.code)) {
        const choice = date.getView().choices[Number(event.code.at(-1)) - 1];
        if (choice) date.voice().choose(choice.id);
      }
      if (event.code === 'Escape' && date.active().isInteracting()) date.active().cancelInteraction();
      if (event.code === 'Enter') date.active().skillConfirm();
      if (event.code === 'KeyH') date.active().skillHelp();
      if (date.active().dancePlaying?.() && (handKey || cutKey)) {
        const side = danceHands.left ? 'left' : danceHands.right ? 'right' : null;
        const cut = cutKey ?? (danceCuts.up ? 'up' : danceCuts.down ? 'down' :
          danceCuts.left ? 'left' : danceCuts.right ? 'right' : null);
        if (side && cut) date.active().skillInput(side, cut);
      }

      if (event.code === 'KeyR') date.recenter();
      if (event.code === 'KeyV' || event.code === 'KeyM') date.voice().toggle();
      if (event.code === 'KeyG' && !date.active().isInteracting()) performDateGesture();
      if (event.code === 'KeyT') date.active().replaySpeech();
      if (event.code === 'KeyO') date.active().setObjectivesHeld('keyboard', true);
      return;
    }
    if (readFrom && ['Escape', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight'].includes(event.code)) {
      leavePhone();
    }
    if (event.code === 'KeyE' && !immersive && dispensed?.held === 'mouse') eatCandy();
    if (event.code === 'KeyN') phone.cycleWindow();
    if (event.code === 'KeyL') propEvent('fan');
    if (event.code === 'KeyM') toggleMonitor();
    if (event.code === 'KeyR') scenePhysics.recover(scenePhysics.props.get(data.phone.id));
    if (event.code === 'KeyQ') readPhone();
  });
  function clearEndingHolds() {
    const stage = date.active();
    for (const source of ['Space', 'Enter', 'NumpadEnter', 'xr']) stage?.hold?.(source, false);
  }
  window.addEventListener('blur', () => {
    date.active()?.setObjectivesHeld?.('keyboard', false);
    clearEndingHolds();
  });
  window.addEventListener('keyup', event => {
    date.active()?.hold?.(event.code, false);
    if (event.code === 'KeyO') date.active()?.setObjectivesHeld?.('keyboard', false);
    const handKey = { KeyA: 'left', KeyD: 'right' }[event.code];
    const cutKey = { KeyW: 'up', KeyS: 'down', ArrowUp: 'up', ArrowDown: 'down',
      ArrowLeft: 'left', ArrowRight: 'right' }[event.code];
    if (handKey) danceHands[handKey] = false;
    if (cutKey) danceCuts[cutKey] = false;
    if (['KeyA','ArrowLeft'].includes(event.code)) skillKeys.left = false;
    if (['KeyD','ArrowRight'].includes(event.code)) skillKeys.right = false;
    if (['KeyW','ArrowUp'].includes(event.code)) skillKeys.up = false;
    if (['KeyS','ArrowDown'].includes(event.code)) skillKeys.down = false;
  });
  window.addEventListener('pagehide', event => {
    if (event.persisted) return;
    venueAmbience?.dispose?.();
    venueAmbience = null;
    venueAudio?.dispose();
    bedroomAmbience?.stop?.();
    bedroomAmbience = null;
    mountedVenueController?.dispose();
    horrorAudio?.dispose();
    bedroomAudio?.dispose();
    disposeSpatialContext(sound.context);
    void sound.context?.close().catch(() => {});
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      clearEndingHolds();
      date.active()?.cancelInteraction?.();
      date.voice()?.cancel();
      leavePhone();
      for (const id of [...scenePhysics.hand.keys()]) finish(id, false, false);
    }
  });
  if (scene.canvas) wireDesktop();
  else scene.addEventListener('render-target-loaded', wireDesktop, { once: true });
  locateDesktop(new THREE.Vector3(...data.start), new THREE.Vector3(...data.forward));
  let lastPlace, mountedVenue, visibleBeforeEnding;
  let loadingCameraMask = null;
  date = createDateCoordinator(THREE, {
    camera: camera.object3D, load: loaderModels, crockery,
    bedroomMaterial: prefix => [...prepared].find(material => material.name.startsWith(prefix) && material.map), show, announce: venueSound,
    audioContext: venueAudioContext,
    onObjectiveComplete: () => sound.play(true, .035),
    duckAudio(level) { if (sound.context) ensureVenueAudio(sound.context).duck(level); },
    reset(newGame) {
      freeRoam = resetBedroomOnReturn({
        newGame, leavePhone, phone,
        recoverPhone: () => scenePhysics.recover(scenePhysics.props.get(data.phone.id)),
        reposition: () => {
          const start = new THREE.Vector3(...data.start);
          if (immersive) {
            const head = viewer().getWorldPosition(new THREE.Vector3());
            rig.object3D.position.x += start.x - head.x;
            rig.object3D.position.z += start.z - head.z;
            lastHead = null;
          } else {
            locateDesktop(start, new THREE.Vector3(...data.forward));
            desktopLast.copy(start);
          }
        }
      });
    },
    reducedEffects: () => requestedReduced,
    isVr() { return immersive; },
    haptic,
    onGesture: performDateGesture,
    getViewer: viewer,
    viewerPosition() { return viewer().getWorldPosition(new THREE.Vector3()); },
    viewerDirection() { return new THREE.Vector3(0, 0, -1).applyQuaternion(viewer().getWorldQuaternion(new THREE.Quaternion())); },
    warm(options) {
      lightBudget.invalidate();
      // Returning to the bedroom has no new scene to warm: its programs,
      // textures and geometry are already uploaded from before the date, and
      // compiling hidden content here held the fade black for seconds. The
      // background precompile handles hidden content in small slices once
      // the bedroom is visible/idle again.
      if (!options?.stage) return Promise.resolve({ skipped: true });
      return warmVenue({ renderer: scene.renderer, scene: scene.object3D, camera: scene.camera,
        around: fn => lightBudget.around(scene.object3D, scene.camera, fn), ...options });
    },
    // While the date loading fade is fully black (before the venue is ready)
    // the renderer only needs to present the fade layer; this keeps the
    // bedroom graph out of the loading frames and head tracking cheap.
    holdLoading(active) {
      const view = scene.camera;
      if (!view?.layers) return;
      if (active) {
        if (loadingCameraMask == null) {
          loadingCameraMask = view.layers.mask;
          view.layers.mask = 1 << HOLD_LAYER;
        }
      } else if (loadingCameraMask != null) {
        view.layers.mask = loadingCameraMask;
        loadingCameraMask = null;
      }
    },
    change(controller) {
      const stage = controller?.group;
      // Not `previous`: that name is the controller-button Map cleared below.
      const previousController = mountedVenueController;
      mountedVenueController = controller;
      handObjectivesOpen = false;
      const ending = isDateEnding(controller);
      if (ending) {
        visibleBeforeEnding = avatar.object.visible;
        avatar.object.visible = false;
        avatar.poseHands({}, false);
        xrHands.hide();
        for (const side of ['left', 'right']) {
          controls[side].marker.visible = false;
          displayRay(controls[side], null);
          fingertipMarkers[side].visible = false;
        }
      } else if (isDateEnding(previousController)) {
        avatar.object.visible = visibleBeforeEnding;
      }
      venueAmbience?.stop();
      venueAmbience = null;
      venueOcclusion = null;
      venueAudio?.duck(0).dispose();
      mountedVenue?.removeFromParent();
      mountedVenue = stage;
      // Built one task later: its audio graph is ~60 ms that the swap frame
      // (already mounting the venue) does not need to carry.
      if (stage && !ending) setTimeout(() => {
        if (mountedVenue === stage && !venueAmbience) {
          venueAmbience = beginVenueAmbience(stage, venueAudioRoom(date?.getView()?.session?.venueId));
          venueOcclusion = venueAmbience ? createVenueOcclusion({
            ambience: venueAmbience, architecture: stage.getObjectByName('Venue architecture')
          }) : null;
        }
      }, 0);
      setDefaultFill(Boolean(stage) && !ending);
      setDefaultAmbient(!ending && (Boolean(stage) || scenery.time !== 2));
      if (stage) {
        leavePhone();
        if (!immersive && controller.kind === 'rejection') camera.setAttribute('look-controls', 'enabled', false);
        for (const id of [...scenePhysics.hand.keys()]) scenePhysics.release(id, false);
        for (const id of phoneRays.keys()) phone.release(id, { inside: false }, false);
        for (const id of handPokes.keys()) phone.release(id, { inside: false }, false);
        phoneRays.clear();
        phoneTips.clear();
        phone.clearGuide();
        inputs.clear();
        handPokes.clear();
        previous.clear();
        dateKeys.clear();
        if (!previousController) lastPlace = { camera: clone(camera.object3D.position), rig: clone(rig.object3D.position),
          rotation: rig.object3D.rotation.clone(), shadow: scene.renderer.shadowMap.enabled, forward: scene.camera.getWorldDirection(new THREE.Vector3()) };
        root.removeFromParent();
        if (new URLSearchParams(location.search).has('venueMetrics')) {
          venueMetrics = createVenueMetrics(scene.renderer);
          window.firstDateMetrics = venueMetrics.report;
        }
        // Quest 2 budget: no real-time shadow pass in a date (it re-skinned every
        // character into the map and compiled a depth program per variant).
        // `?dateShadows` brings the 512 px map back for desktop comparisons.
        scene.renderer.shadowMap.enabled = DATE_SHADOWS && !ending;
        roomControls.hidden = true;
        roomControls.style.display = 'none';
        show('', 0);
        camera.components['wasd-controls']?.pause();
        scene.object3D.add(stage);
      } else {
        room.object3D.add(root);
        if (!immersive && previousController?.kind === 'rejection') camera.setAttribute('look-controls', 'enabled', true);
        venueMetrics = null;
        scene.renderer.shadowMap.enabled = !immersive && lastPlace.shadow;
        roomControls.hidden = false;
        roomControls.style.display = '';
        camera.components['wasd-controls']?.play();
        rig.object3D.position.copy(lastPlace.rig);
        rig.object3D.rotation.copy(lastPlace.rotation);
        locateDesktop(lastPlace.camera, lastPlace.forward);
        desktopLast.copy(lastPlace.camera);
        lastHead = null;
      }
      sound.setRoomActive(!stage);
      // The recorded bedroom beds must not play under a venue, and the room
      // tone they belong to comes back when the date ends.
      if (stage) stopBedroomAmbience(); else startBedroomAmbience();
      horrorAudio?.detachBus(previousController?.events);
      const audio = ensureHorrorAudio();
      audio?.setRoom(stage && !ending ? activeVenueRoom() : 'bedroom');
      audio?.setVenueMusic(controller?.music);
      if (controller?.events) audio?.attachBus(controller.events);
      document.body.classList.toggle('first-date', Boolean(stage));
    },
    seat(position, height, facing) {
      if (!immersive) {
        locateDesktop(position.clone().setY(height), facing ?? new THREE.Vector3(0, height < 1 ? -.21 : -.10, -1).normalize());
        return;
      }
      const head = viewer();
      const rigObject = rig.object3D;
      const headLocal = rigObject.worldToLocal(head.getWorldPosition(new THREE.Vector3()));
      const forward = head.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
      if (forward.lengthSq() > .01) {
        const targetYaw = facing ? Math.atan2(facing.x, -facing.z) : 0;
        rigObject.rotateY(Math.atan2(forward.x, -forward.z) - targetYaw);
      }
      // Tracking remains native. Calibrate the parent rig around the viewer.
      const goal = position.clone().setY(height);
      rigObject.position.add(goal.sub(rigObject.localToWorld(headLocal)));
    }
  });

  // --- opening in the headset ----------------------------------------------
  // While the opening captures input in XR, the controllers and hands only
  // start the film (gate), hold-to-skip, and use the phone's screen menu:
  // controller laser + trigger, hand pinch-ray, or a direct index-finger poke
  // on the real screen. No locomotion, teleport or grabbing until gameplay.
  const openingXrState = {
    skipHeld: 0,
    handsShown: false,
    left: { select: false, down: null, poke: null, hoverId: null, edge: createOpeningSelectEdge() },
    right: { select: false, down: null, poke: null, hoverId: null, edge: createOpeningSelectEdge() }
  };
  const fingertipMarkers = {};
  for (const side of ['left', 'right']) {
    const marker = new THREE.Mesh(new THREE.SphereGeometry(.0075, 12, 8),
      new THREE.MeshBasicMaterial({ color: 0xf6dcdf, transparent: true, opacity: .9, depthTest: false, toneMapped: false }));
    marker.renderOrder = 120;
    marker.visible = false;
    marker.name = 'Abertura · ponta do dedo ' + side;
    xrVisuals.add(marker);
    fingertipMarkers[side] = marker;
  }
  const openingIndex = state => OPENING_STATES.indexOf(state);

  function openingXrInput(delta) {
    handPose.update();
    // The hand-tracking diagnostic toast belongs to a plain VR entry, not to
    // the film (it would cover "O celular está tocando" at the wake-up).
    handStatusShown = true;
    const state = opening.state;
    const gate = state === OPENING.INITIALIZING;
    const menuOpen = state === OPENING.MAIN_MENU_IDLE;
    const sources = Array.from(xrSources());
    let skipping = false;
    let hover = null, hoverSide = null;
    const handPoses = {};
    for (const side of ['left', 'right']) {
      const control = controls[side];
      const memory = openingXrState[side];
      const webHand = handPose.getHand(side);
      control.marker.visible = false;
      let aim = null, select = false, skipButton = false, tip = null;
      if (webHand.active) {
        const native = webHand.source?.targetRaySpace ? sampleSpace(THREE, scene, rig.object3D, webHand.source.targetRaySpace) : null;
        select = Boolean(webHand.pinched);
        tip = webHand.indexTipWorld;
        // The beam starts at the index fingertip, along the native target ray
        // (or a shoulder-through-palm estimate): it always follows the hand.
        const head = viewer();
        aim = handPointerPose(webHand, native?.orientation, head.getWorldPosition(new THREE.Vector3()),
          head.getWorldQuaternion(new THREE.Quaternion()), side);
        const basis = trackedHandBasis(THREE, webHand);
        if (basis) handPoses[side] = { position: webHand.wristPosition, orientation: basis, tracked: webHand };
        xrHands.update(side, webHand, menuOpen);
      } else {
        xrHands.update(side, null);
        const source = sources.find(item => item.handedness === side && !item.hand && item.targetRayMode !== 'gaze');
        const sampled = source ? controllerSpaces(THREE, scene, rig.object3D, source, side) : null;
        const buttons = source?.gamepad?.buttons ?? [];
        select = Boolean(buttons[0]?.pressed);
        skipButton = Boolean(buttons[5]?.pressed);
        if (sampled) {
          // The menu hand points; the laser leaves its index fingertip.
          handPoses[side] = { position: sampled.position, orientation: sampled.orientation,
            anchored: sampled.hasGrip, pointing: true, squeeze: buttons[1]?.value ?? 0 };
          aim = fingerLaser(side, handPoses[side]) ?? sampled.aim;
        }
      }
      let pressed, released;
      if (webHand.active) ({ pressed, released } = memory.edge.update({ active: true, select }));
      else {
        memory.edge.update({ active: false });
        pressed = select && !memory.select;
        released = !select && memory.select;
      }
      memory.select = select;
      if (gate && pressed) { opening.begin(); haptic(side, .35, 50); }
      // Only a controller's skip button counts. A tracked hand never skips the
      // film, whether it pinches, rests pinched or appears mid-gesture.
      if (openingSkipHeld({ state, controllerSkipButton: !webHand.active && skipButton })) skipping = true;
      fingertipMarkers[side].visible = Boolean(menuOpen && tip);
      if (tip) fingertipMarkers[side].position.copy(tip);
      if (!menuOpen || !aim) {
        displayRay(control, null);
        memory.down = memory.poke = null;
        continue;
      }
      // Ray (controller laser or hand pinch-ray) against the real screen.
      pointRay(THREE, ray, aim);
      ray.far = 3;
      const hit = ray.intersectObject(phone.screen, false)[0];
      const at = hit ? phone.position(hit.point) : null;
      displayRay(control, aim, hit ? hit.distance : 1.1);
      control.line.material.depthTest = false;
      control.line.renderOrder = 110;
      control.line.material.opacity = at?.inside ? .95 : .6;
      if (at?.inside) { hover ??= at; hoverSide ??= side; }
      if (pressed && at?.inside) { memory.down = at; opening.pointer('down', at); haptic(side, .45, 45); }
      if (released && memory.down) { opening.pointer('up', at?.inside ? at : memory.down); memory.down = null; }
      // Direct index-finger poke on the glass.
      if (tip) {
        const touch = phone.position(tip);
        const near = touch.inside && touch.z < .05 && touch.z > -.04;
        if (near && !memory.down) { hover = touch; hoverSide = side; }
        if (!memory.poke && near && touch.z < .008) { memory.poke = touch; opening.pointer('down', touch); }
        else if (memory.poke && (touch.z > .02 || !touch.inside)) {
          opening.pointer('up', touch.inside ? touch : memory.poke);
          memory.poke = null;
        }
      }
    }
    // The avatar hands are drawn only while the phone menu takes input.
    if (menuOpen || openingXrState.handsShown) {
      if (menuOpen) avatar.object.visible = true;
      else if (opening.capturesInput) avatar.object.visible = false;
      avatar.poseHands(menuOpen ? handPoses : null, menuOpen);
      openingXrState.handsShown = menuOpen;
    }
    if (menuOpen) {
      const id = opening.pointer('move', hover);
      for (const side of ['left', 'right']) {
        const memory = openingXrState[side];
        const mine = side === hoverSide ? id ?? null : null;
        if (mine && mine !== memory.hoverId) haptic(side, .18, 25);
        memory.hoverId = mine;
      }
    }
    // Hold B/Y on a controller to skip to the phone menu (hands never skip).
    openingXrState.skipHeld = skipping ? openingXrState.skipHeld + delta : 0;
    const hold = XR_COMFORT.skipHold;
    opening.setSkipProgress(openingXrState.skipHeld > .2 ? (openingXrState.skipHeld - .2) / (hold - .2) : 0);
    if (openingXrState.skipHeld >= hold) {
      openingXrState.skipHeld = 0;
      opening.setSkipProgress(0);
      if (opening.skip()) for (const side of ['left', 'right']) haptic(side, .5, 80);
    }
  }

  // --- opening cinematic ---------------------------------------------------
  // The real bedroom (window, bed, nightstand, phone) is measured into named
  // anchors; the controller plays the shots, rings the real iClona and shows
  // the main menu on its screen, then wakes the player up beside it.
  function measureBedroomAnchors() {
    const boxOf = object => {
      const box = new THREE.Box3().setFromObject(object);
      return { min: box.min.toArray(), max: box.max.toArray() };
    };
    const curtains = data.curtains.map(node).filter(Boolean).map(boxOf);
    // The new room's window/sill are measured from the authored colliders
    // (the static batcher merges the Peitoril mesh before the opening starts).
    let measuredWindow = null;
    try { measuredWindow = findBedroomWindow(data); } catch (error) { console.warn('[opening] window measure', error?.message ?? error); }
    const curtainBox = new THREE.Box3();
    for (const box of curtains) curtainBox.union(new THREE.Box3(new THREE.Vector3(...box.min), new THREE.Vector3(...box.max)));
    let windowSill = measuredWindow?.sill ?? null;
    if (!windowSill) {
      // Legacy fallback: the widest horizontal board just under the curtains.
      let best = 0;
      root.traverse(mesh => {
        if (!mesh.isMesh || !mesh.geometry) return;
        const box = new THREE.Box3().setFromObject(mesh);
        const size = box.getSize(new THREE.Vector3());
        const thin = Math.min(size.x, size.z), wide = Math.max(size.x, size.z);
        if (size.y > .14 || wide < .8 || wide > 3.2 || thin < .12 || thin > .7) return;
        if (box.max.y < curtainBox.min.y - .05 || box.min.y > curtainBox.min.y + .4) return;
        const center = box.getCenter(new THREE.Vector3());
        if (Math.abs(center.z - (curtainBox.min.z + curtainBox.max.z) / 2) > .45 &&
          Math.abs(center.x - (curtainBox.min.x + curtainBox.max.x) / 2) > .45) return;
        if (wide > best) { best = wide; windowSill = { min: box.min.toArray(), max: box.max.toArray() }; }
      });
      windowSill ??= { min: [curtainBox.min.x + .1, curtainBox.min.y + .06, curtainBox.min.z], max: [curtainBox.max.x - .1, curtainBox.min.y + .15, curtainBox.max.z + .25] };
    }
    // Bed: the new mattress/cover (the authored bed sits on the south wall).
    const mattress = root.getObjectByName('Colchao') ?? root.getObjectByName('Cama');
    const bedBox = new THREE.Box3().setFromObject(mattress);
    const cover = new THREE.Box3();
    for (const name of ['Edredom', 'Manta_Rosa']) {
      const object = root.getObjectByName(name);
      if (object) cover.union(new THREE.Box3().setFromObject(object));
    }
    const bed = { min: bedBox.min.toArray(), max: bedBox.max.toArray() };
    if (!cover.isEmpty()) bed.max[1] = cover.max.y;
    const phoneScreen = phone.screen;
    phoneScreen.updateWorldMatrix(true, false);
    const rotation = phoneScreen.getWorldQuaternion(new THREE.Quaternion());
    return {
      measured: { windowSill, windowOpening: measuredWindow?.opening ?? null, wall: measuredWindow?.wall ?? null, curtains, bed, bedBox },
      anchors: computeBedroomAnchors({
        windowSill, windowOpening: measuredWindow?.opening ?? null, wall: measuredWindow?.wall ?? null, curtains, bed,
        phone: {
          position: phoneScreen.getWorldPosition(new THREE.Vector3()).toArray(),
          normal: new THREE.Vector3(0, 0, 1).applyQuaternion(rotation).toArray(),
          up: new THREE.Vector3(0, 1, 0).applyQuaternion(rotation).toArray()
        },
        roomPoint: data.start, standHeight: data.start[1]
      })
    };
  }

  // Hide everything of the bedroom except the city/exterior chain (the opening
  // flight never sees the room while the window is out of view). The previous
  // visibility of each object is restored exactly.
  let interiorHidden = null;
  function setBedroomInteriorVisible(visible) {
    if (visible) {
      for (const [object, was] of interiorHidden ?? []) object.visible = was;
      interiorHidden = null;
      return;
    }
    if (interiorHidden) return;
    interiorHidden = new Map();
    const keep = new Set();
    const exterior = root.userData.city?.group;
    for (let a = exterior; a; a = a.parent) keep.add(a);
    const walk = parent => {
      for (const child of parent.children) {
        if (keep.has(child)) { walk(child); continue; }
        if (/Exterior|Street|street_/.test(child.name) || child === exterior) continue;
        interiorHidden.set(child, child.visible);
        child.visible = false;
      }
    };
    walk(room.object3D);
  }

  async function setupOpening() {
    const { anchors: bedroomAnchors, measured } = measureBedroomAnchors();
    const anchors = createAnchorRegistry(THREE).setAll(bedroomAnchors);
    // One source of truth for the window: the city's generator derives the
    // exterior sill and the landing from the bedroom colliders
    // (tools/city/anchors.mjs); it replaces the room-side estimate, which only
    // sees the inner sill board. The bedroom keeps the pane/interior anchors.
    const city = root.userData.city ?? null;
    for (const [id, anchor] of Object.entries(city?.anchors ?? {})) {
      if (id.startsWith('opening.') && id !== 'opening.window_exterior') anchors.set(id, anchor);
    }
    const pane = anchors.get('opening.window_opening');
    const cityLanding = city?.anchors?.['opening.window_landing'];
    if (cityLanding && pane && Math.abs(cityLanding.position[0] - pane.position[0]) > .12) {
      console.warn('[opening] the city landing and the bedroom pane disagree', cityLanding.position, pane.position);
    }
    // Mattress top area for the sleeper (the long axis runs to the headboard).
    const mattress = { min: [...measured.bed.min], max: [...measured.bed.max] };
    const longZ = (mattress.max[2] - mattress.min[2]) >= (mattress.max[0] - mattress.min[0]);
    const roomSide = longZ ? data.start[2] > (mattress.min[2] + mattress.max[2]) / 2 : data.start[0] > (mattress.min[0] + mattress.max[0]) / 2;
    if (longZ) { if (roomSide) mattress.min[2] += .12; else mattress.max[2] -= .12; }
    const coverMaterial = (() => {
      let found = null;
      root.traverse(mesh => { if (!found && mesh.isMesh && mesh.name === 'Colcha acolchoada') found = mesh.material; });
      return found;
    })();
    const relief = createSleepingBedRelief(THREE, {
      parent: scene.object3D, bed: mattress, headAtMin: roomSide, material: coverMaterial, blanket: await sleeperBlanket,
      // The sleeper faces away from the room (the camera side of the bed).
      faceAcross: longZ ? (data.start[0] < (mattress.min[0] + mattress.max[0]) / 2 ? 1 : -1) : 1,
      props: [...scenePhysics.props.values()].filter(prop => prop.def.id !== data.phone.id),
      onVisibilityChange() { propBatches?.syncVisibility(); scenePhysics.garmentBatches?.syncVisibility(); }
    });
    const airflow = createCurtainAirflow(THREE, { disturb, curtains: curtainMeshes.map(item => item.mesh),
      inward: anchors.get('opening.window_opening').inward });
    const phoneProp = scenePhysics.props.get(data.phone.id);
    const audio = createOpeningAudio({
      getContext: () => sound.context ?? null,
      phonePosition: () => node(data.phone.id).getWorldPosition(new THREE.Vector3()).toArray(),
      base: `${import.meta.env.BASE_URL}assets/audio/opening/`
    });
    const vibration = createPhoneVibration(THREE, { prop: phoneProp, scenePhysics }, {
      onBurst: (strength, profile) => audio.buzz(profile, strength)
    });
    const screenMenu = createPhoneScreenMenu({ phone, artwork: brandArt, onStart: () => controller.start(),
      onFeedback: id => { if (id !== 'start') audio.tap(); } });
    // Head-locked on the render camera: in XR that is the tracked head.
    const eyelids = createEyelids(THREE, scene.camera);
    const xrRig = createXrCinematicRig(THREE, {
      rig: rig.object3D, cameraEntity: camera.object3D, viewCamera: scene.camera, promptParent: scene.object3D,
      headPose: () => sampleViewerPose(currentXrFrame(scene), scene.renderer?.xr.getReferenceSpace(), scene.time)
    });
    const wasd = () => camera.components['wasd-controls'];
    let ui = null;
    // Shots 01–07: the bird's real route sets the flight states' durations.
    const bird = await openingBird;
    let plan = null;
    if (bird && city?.anchors?.['opening.flight_route'] && cityLanding) {
      try {
        plan = planOpeningFlight({ route: city.anchors['opening.flight_route'], landing: cityLanding,
          meta: bird.meta, config: OPENING_SHOTS, sequence: bird.sequence });
        if (plan.warnings.length) console.warn('[opening] flight plan', plan.warnings);
      } catch (error) { console.error('[opening] flight plan failed', error); plan = null; }
    }
    const controller = createOpeningSequence({
      THREE, cameraObject: camera.object3D, threeCamera: scene.camera, anchors, menu: screenMenu, vibration, audio,
      eyelids, relief, airflow, startAt: OPENING_MODE.startAt,
      xr: xrRig, rig: rig.object3D, viewCamera: scene.camera,
      timeline: plan ? { durations: plan.durations } : undefined,
      vr: { supported: () => vrEntry?.supported?.() ?? Promise.resolve(false), request: () => vrEntry?.request?.() ?? false },
      ui: { state: (...args) => ui?.state(...args), tick: (...args) => ui?.tick(...args) },
      hooks: {
        unlockAudio() { sound.unlock(); },
        onState(state) {
          if (state === OPENING.WINDOW_ENTRY) openingRoomLevel = 1;
        },
        onPerspectiveSwitch() {
          // Eyes shut: the room returns to the story's own time of day.
          applyRoomTime(viewer().getWorldPosition(new THREE.Vector3()));
        },
        placePlayer(spawn, { immersive: inHeadset } = {}) {
          if (!spawn) return;
          const goal = new THREE.Vector3().fromArray(spawn.position);
          const target = new THREE.Vector3().fromArray(spawn.target);
          if (!inHeadset) { locateDesktop(goal, target.clone().sub(goal).normalize()); desktopLast.copy(goal); return; }
          // Tracking stays native: turn and shift the rig around the viewer once.
          const head = viewer();
          const rigObject = rig.object3D;
          const headLocal = rigObject.worldToLocal(head.getWorldPosition(new THREE.Vector3()));
          const forward = head.getWorldDirection(new THREE.Vector3()).setY(0);
          const want = target.clone().sub(goal).setY(0);
          if (forward.lengthSq() > .01 && want.lengthSq() > .01) {
            // getWorldDirection on a camera is its view direction.
            const turn = Math.atan2(forward.x, forward.z) - Math.atan2(want.x, want.z);
            rigObject.rotateY(-turn);
          }
          rigObject.updateMatrixWorld(true);
          const now = rigObject.localToWorld(headLocal.clone());
          rigObject.position.x += goal.x - now.x;
          rigObject.position.z += goal.z - now.z;
        },
        releaseCamera(desktopPose, spawn) {
          if (desktopPose) {
            const goal = new THREE.Vector3().fromArray(spawn?.position ?? desktopPose.position.toArray());
            goal.y = data.start[1];
            locateDesktop(goal, desktopPose.direction);
            desktopLast.copy(goal);
          }
          camera.setAttribute('look-controls', 'enabled', true);
          wasd()?.play();
          avatar.object.visible = true;
        },
        onGameplay() {
          openingRoomLevel = 1;
          updateStory(phone.getState());
          if (phone.getState().phase === 'intro') show('O celular está tocando. Pegue-o na mesa de cabeceira.', 8);
        },
        phoneHeld: () => Boolean(phoneProp?.held),
        onFinished() {
          if (phone.getState().phase === 'intro') show('Toque em Entrar para escolher seu date.', 9);
        }
      }
    });
    // Opening music: config-driven (see src/opening-music-config.js). With
    // dropTime null it keeps the legacy element stream; with dropTime set the
    // drop is scheduled onto plan.openingMarks()[syncMark] (feet contact by
    // default, in absolute opening clock seconds after the title pre-roll).
    const planMarks = plan?.openingMarks?.() ?? plan?.marks?.() ?? null;
    const landingAt = planMarks && Number.isFinite(planMarks[OPENING_MUSIC.syncMark])
      ? planMarks[OPENING_MUSIC.syncMark] : null;
    const music = createOpeningMusic({
      getContext: () => sound.context ?? null,
      src: `${import.meta.env.BASE_URL}${OPENING_MUSIC.src}`,
      durations: OPENING_TIMELINE.durations,
      dropTime: OPENING_MUSIC.dropTime,
      syncMark: OPENING_MUSIC.syncMark,
      landingAt,
      volume: OPENING_MUSIC.volume,
      fadeIn: OPENING_MUSIC.fadeIn,
      fadeOut: OPENING_MUSIC.fadeOut
    });
    openingMusic = music;
    controller.on('state', detail => {
      music.onState(detail);
      if (detail.state === OPENING.FIRST_PERSON_GAMEPLAY) openingDone = true;
    });
    controller.on('done', () => { openingDone = true; });
    if (import.meta.env.DEV || startupOptions.has('openingQA') || startupOptions.has('xremu')) {
      window.__openingMusicDebug = {
        config: OPENING_MUSIC,
        get debug() { return music.debug(); },
        get schedule() { return music.debug().schedule; },
        get audioPosition() { return music.audioPosition(); },
        get measuredAtContact() { return music.debug().measuredAtMark; },
        get measuredAtMark() { return music.debug().measuredAtMark; }
      };
    }
    if (plan) {
      const cityAudio = createOpeningCityAudio({ getContext: () => sound.context ?? null,
        base: `${import.meta.env.BASE_URL}assets/audio/`, config: OPENING_SHOTS.audio });
      const unlock = controller.on('state', () => { if (sound.context) void cityAudio.load(); });
      void unlock;
      const innerPerch = findInnerPerch(THREE, root, { opening: anchors.get('opening.window_opening'),
        landing: plan.landing.contact, config: OPENING_SHOTS.perch.innerPerch });
      if (!innerPerch.ok) console.warn('[opening] tight inner perch', JSON.stringify(innerPerch));
      const ambientBirds = scenery.birds.map(item => ({ item, y: item.origin.y }));
      const bounds = await openingBounds;
      const worldBounds = bounds ? cityBoundsToBedroom(bounds, CITY_PLACEMENT) : null;
      openingShots = installOpeningShots({
        THREE, opening: controller, bird, plan, city, threeCamera: scene.camera, parent: scene.object3D, anchors,
        config: OPENING_SHOTS, audio: cityAudio, airflow, innerPerch,
        hooks: {
          ambientBirds(visible) { for (const { item, y } of ambientBirds) item.origin.y = visible ? y : y - 400; },
          interior(visible) { setBedroomInteriorVisible(visible); },
          interiorChanged() { propBatches?.syncVisibility(); scenePhysics.garmentBatches?.syncVisibility(); }
        },
        clearance: worldBounds ? { cityBounds: worldBounds, colliders: colliderBoxes(data), opening: city.window?.opening } : null
      });
    }
    // Credits build asynchronously (font + brand canvas); finish them while
    // the loading screen is still up so their first draw cannot hitch inside
    // the cinematic (and so the opening warm-up can include them).
    await openingShots?.credits?.whenReady;
    await Promise.resolve();
    ui = createOpeningUi(document, { onBegin: () => { warmMicrophonePermission(); controller.begin(); },
      onBeginVr: () => { warmMicrophonePermission(); controller.beginVr(); },
      onSkip: () => controller.skip(), vrSupported: () => vrEntry?.supported?.() ?? Promise.resolve(false) });
    ui?.state(controller.state);
    // The cinematic owns the desktop camera and hides the player's body.
    camera.setAttribute('look-controls', 'enabled', false);
    wasd()?.pause();
    avatar.object.visible = false;
    // The room tone only fades in once the camera comes through the window.
    const startIndex = OPENING_STATES.indexOf(OPENING_MODE.startAt ?? OPENING.INITIALIZING);
    openingRoomLevel = startIndex < OPENING_STATES.indexOf(OPENING.WINDOW_ENTRY) ? 0 : 1;
    return controller;
  }
  // Exposed for the QA/benchmark harness (`?perf` / `?benchmark`) and for the
  // dev console. The headless perf benchmark reads `scenePhysics` and the scene
  // renderer through this object on a production build.
  if (import.meta.env.DEV || startupOptions.has('perf') || startupOptions.has('benchmark') || startupOptions.has('openingQA') || startupOptions.has('xremu')) {
    window.__wde = { wardrobe, scenePhysics, date, phone, scene, camera, rig, node, menu, teleport, handPose, controls, avatar,
      get opening() { return opening; },
      get openingShots() { return openingShots; },
      syncBatchVisibility() { propBatches?.syncVisibility(); scenePhysics.garmentBatches?.syncVisibility(); },
      xrHands, handActionThresholds: HAND_ACTION_THRESHOLDS,
      audio: {
        design: () => venueAudio,
        bedroom: () => bedroomAudio,
        bedroomAmbience: () => bedroomAmbience,
        ambience: () => venueAmbience,
        occlusion: () => venueOcclusion,
        music: () => mountedVenueController?.music,
        impact: position => venueAudio?.playLegacy('prop_impact',
          viewer().worldToLocal(position.clone()), {
            objectId: 'wine-glass', material: 'glass', speed: 2.2, surface: 'wood', position
          }) ?? false
      } };
  }
  const debugVenue = new URLSearchParams(location.search).get('venue');
  if (debugVenue) {
    const matchId = ({ sushi: 'rafa', bistro: 'bia', bar: 'luiza', picnic: 'caio' })[debugVenue] ?? debugVenue;
    const debugCandy = new URLSearchParams(location.search).get('candy') || undefined;
    queueMicrotask(() => date.start({ schemaVersion: 1, phase: 'exit', avatarGender: 'male',
      preference: 'all', matchId, substance: 'none', ...(debugCandy ? { candy: debugCandy } : {}) }));
  }
  updateStory(phone.getState());
  if (OPENING_MODE.enabled) opening = await setupOpening();
  if (!opening) {
    addEventListener('pointerdown', () => warmMicrophonePermission(), { once: true });
    addEventListener('keydown', () => warmMicrophonePermission(), { once: true });
  }
  if (!opening && !debugVenue) {
    menu.show();
    menu.follow(viewer(), false);
  }
  if (new URLSearchParams(location.search).has('simple')) {
    room.object3D.visible = false;
    menu.close();
    const menuObject = scene.object3D.getObjectByName('Menu 3D');
    if (menuObject) menuObject.visible = false;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(12, 12),
      new THREE.MeshBasicMaterial({ color: 0x2ecc71 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0, -2);
    const cube = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial({ color: 0xff2d55 }));
    cube.position.set(0, 1.35, -2.2);
    cube.name = 'VR simple cube';
    scene.object3D.add(floor, cube);
  }
  if (!opening && phone.getState().phase === 'intro') show('Toque em Entrar para escolher seu date.', 9);
  if (startupOptions.has('perf')) logRuntimeBudget('bedroom');
  // One pass per kind the real-time light slot can take (sun by day, moon
  // spot by night), so the time-of-day switch finds its programs linked.
  // The mirror renders inside the main pass into a render target (no tone
  // mapping, linear output) with only MIRROR_LAYER lights (three filters
  // lights by camera layer): different program keys, warmed here too with
  // the main camera's light plan, as in the real nested pass.
  const mirrorCamera = new THREE.PerspectiveCamera();
  mirrorCamera.layers.set(MIRROR_LAYER);
  const mirrorTarget = new THREE.WebGLRenderTarget(1, 1);
  // Background precompile runs in tiny slices between frames. Pause it while
  // the opening cinematic or a date is loading/visible so its compile slices
  // never share a frame with the content the player is waiting for; resume
  // when the bedroom is idle again.
  let precompileState = null;
  let precompileDone = false;
  function abortPrecompile() {
    if (precompileState) precompileState.aborted = true;
  }
  function ensurePrecompile() {
    if (precompileDone || precompileState) return;
    const state = precompileState = { aborted: false };
    const shouldStop = () => state.aborted;
    state.promise = (async () => {
      const renderer = scene.renderer;
      const kinds = lightBudget.realtimeVariants(scene.object3D);
      const variants = kinds.length ? kinds : [null];
      // Only meshes the mirror camera can see (three's compile ignores layers
      // for materials, so the chunks are filtered here).
      const reflected = [];
      scene.object3D.traverse(object => {
        if ((object.isMesh || object.isPoints || object.isLine) && !object.isLight && object.layers.test(mirrorCamera.layers)) reflected.push(object);
      });
      try {
        for (const mirror of [false, true]) {
          for (const kind of variants) {
            if (shouldStop()) return;
            const result = await precompileScene({ renderer, scene: scene.object3D, camera: mirror ? mirrorCamera : scene.camera,
              chunks: mirror ? reflected : null, shouldStop,
              around: fn => {
                const target = renderer.getRenderTarget();
                if (mirror) renderer.setRenderTarget(mirrorTarget);
                try { return lightBudget.around(scene.object3D, scene.camera, fn, kind); }
                finally { if (mirror) renderer.setRenderTarget(target); }
              } });
            if (result?.aborted) return;
          }
        }
        mirrorTarget.dispose();
        if (!state.aborted) precompileDone = true;
      } finally {
        if (precompileState === state) precompileState = null;
      }
    })();
  }
  const precompile = () => {
    if (precompileDone) return Promise.resolve();
    if (!precompileState) ensurePrecompile();
    return precompileState?.promise ?? Promise.resolve();
  };
  // Opening warm-up: while the loading screen still covers the canvas, link,
  // upload textures and upload geometry for the objects the first shots draw
  // (interior culled, city/credits/bird/sleeper visible). Nothing compiles or
  // uploads on the gate click or in the first seconds of the cutscene then.
  if (OPENING_MODE.enabled && opening) {
    // Warm every renderable the opening can draw (room, city, credits, bird,
    // sleeper, camera UI) with the scene's real light counts while the loading
    // screen still covers the canvas. The opening's interior cull only hides
    // meshes, never lights, so the normal scene light setup is the one every
    // opening frame uses; compiling the whole day set covers all shots.
    const openingObjects = new Set();
    const isRenderable = object => object.isMesh || object.isPoints || object.isLine || object.isSprite;
    // The VR startup panel is created when the session starts (after the gate
    // click); warm its cached meshes/texture here so entering VR compiles
    // nothing and uploads nothing on the first headset frame.
    const loadingAssets = prepareVrLoadingScreen(THREE, compatibilityMode);
    const loadingGroup = new THREE.Group();
    loadingGroup.name = 'VR loading warm-up';
    for (const mesh of loadingAssets.loadingMeshes) {
      mesh.layers.set(0);
      mesh.visible = true;
      mesh.frustumCulled = false;
      loadingGroup.add(mesh);
    }
    scene.object3D.add(loadingGroup);
    // The opening's selective interior cull hides room meshes only (lights and
    // the outdoor world stay), matching the lights the cutscene renders with.
    openingShots?.interiorCull?.set(false);
    // The cull releases later in the flight (window in view): warm the room
    // meshes it hides too so that reveal does not compile or upload anything.
    for (const mesh of openingShots?.interiorCull?.objects ?? []) {
      if (isRenderable(mesh)) openingObjects.add(mesh);
    }
    const inTree = object => {
      for (let node = object; node; node = node.parent) if (node.visible === false) return false;
      return true;
    };
    scene.object3D.traverse(object => { if (isRenderable(object) && inTree(object)) openingObjects.add(object); });
    for (const mesh of loadingAssets.loadingMeshes) openingObjects.add(mesh);
    for (const extra of [openingShots?.credits?.group, scene.object3D.getObjectByName('Opening bird'),
      root.userData.city?.group]) {
      extra?.traverse?.(object => { if (isRenderable(object)) openingObjects.add(object); });
    }
    scene.object3D.traverse(object => {
      if (isRenderable(object) && /^Abertura ·/.test(object.name || '')) openingObjects.add(object);
    });
    scene.camera?.traverse?.(object => { if (isRenderable(object) && inTree(object)) openingObjects.add(object); });
    const list = [...openingObjects];
    try {
      await warmVenue({
        renderer: scene.renderer, scene: scene.object3D, camera: scene.camera, stage: scene.camera,
        hold: false, timeoutMs: 30000, chunks: list,
        uploadGeometry: true, uploadGeometryRoot: scene.object3D,
        uploadFilter: object => openingObjects.has(object),
        textureFilter: object => openingObjects.has(object),
        uploadBudgetBytes: 1024 * 1024, uploadMaxObjects: 16,
        around: fn => lightBudget.around(scene.object3D, scene.camera, fn)
      });
    } finally {
      openingShots?.interiorCull?.set(true);
      loadingGroup.removeFromParent();
      for (const mesh of loadingAssets.loadingMeshes) mesh.removeFromParent();
    }
  }
  return { tick, phone, scenery, scenePhysics, root, node, date, avatar, menu, benchmark, wardrobe, lightBudget, precompile,
    propBatches, containerHiding };
}

function makeCaption(THREE, camera) {
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 180;
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const caption = new THREE.Mesh(new THREE.PlaneGeometry(1.02, .153), new THREE.MeshBasicMaterial({
    map: texture, transparent: true, depthTest: false, depthWrite: false, fog: false,
    opacity: DATE_HUD.peripheral.hint.opacity
  }));
  caption.name = 'VR pause hint';
  // VR pause hint: small, low-opacity tag in the upper-left periphery.
  const hint = DATE_HUD.peripheral.hint;
  const hintPlacement = peripheralPlacement({ az: hint.az, el: hint.el, depth: DATE_HUD.depth });
  caption.position.set(hintPlacement.x, hintPlacement.y, hintPlacement.z);
  caption.scale.setScalar(hint.scale);
  caption.renderOrder = UI_LAYER.hudText;
  caption.visible = false;
  camera.add(caption);
  let currentVisible = false, hiddenForMenu = false;
  return {
    setHidden(hidden) {
      hiddenForMenu = Boolean(hidden);
      caption.visible = !hiddenForMenu && currentVisible;
    },
    draw(text, visible) {
      currentVisible = Boolean(visible && text);
      caption.visible = !hiddenForMenu && currentVisible;
      if (!currentVisible) return;
      ctx.clearRect(0, 0, 1200, 180);
      ctx.fillStyle = '#211628df';
      ctx.beginPath();
      ctx.roundRect(16, 18, 1168, 152, 25);
      ctx.fill();
      ctx.fillStyle = '#fff4ea';
      ctx.font = '600 40px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const lines = [''];
      for (const word of text.split(/\s+/)) {
        const line = lines.at(-1);
        const token = line ? line + ' ' + word : word;
        if (line && ctx.measureText(token).width > 1050) lines.push(word);
        else lines[lines.length - 1] = token;
      }
      const visibleLines = lines.slice(0, 3);
      if (lines.length > 3) {
        while (ctx.measureText(visibleLines[2] + '…').width > 1050)
          visibleLines[2] = visibleLines[2].slice(0, -1);
        visibleLines[2] += '…';
      }
      visibleLines.forEach((line, index) =>
        ctx.fillText(line, 600, 94 + (index - (visibleLines.length - 1) / 2) * 46, 1050));
      texture.needsUpdate = true;
    }
  };
}

function echoRoomSound(context, source, amount, output = context.destination) {
  if (!amount) return;
  const delay = context.createDelay(.25);
  const echo = context.createGain();
  delay.delayTime.value = .125;
  echo.gain.value = amount;
  source.connect(delay).connect(echo).connect(output);
  setTimeout(() => { delay.disconnect(); echo.disconnect(); }, 670);
}

function makeBedroomSound({ onStart } = {}) {
  let context, roomGain, hallGain, noise, buzzGain;
  let roomActive = true, inCorridor = false, echo = 0;
  let paused = false;

  function noiseSource() {
    if (!noise) {
      noise = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
      const samples = noise.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    }
    const source = context.createBufferSource();
    source.buffer = noise;
    return source;
  }

  function setRoomActive(active) {
    roomActive = active;
    mixAmbience();
  }

  function setCorridor(active) {
    if (inCorridor === active) return;
    inCorridor = active;
    mixAmbience();
  }

  function mixAmbience() {
    if (!roomGain) return;
    roomGain.gain.setTargetAtTime(roomActive && !inCorridor ? .075 : 0, context.currentTime, .28);
    hallGain.gain.setTargetAtTime(roomActive && inCorridor ? .024 : 0, context.currentTime, .44);
  }

  function startRoom() {
    const air = noiseSource();
    air.loop = true;
    const filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 310;
    roomGain = context.createGain();
    roomGain.gain.value = 0;
    hallGain = context.createGain();
    hallGain.gain.value = 0;
    const low = context.createBiquadFilter();
    low.type = 'bandpass';
    low.frequency.value = 86;
    low.Q.value = 2.6;
    const drone = context.createOscillator();
    drone.type = 'sine';
    drone.frequency.value = 57.5;
    const overtones = context.createOscillator();
    overtones.type = 'triangle';
    overtones.frequency.value = 63.4;
    const droneLevel = context.createGain();
    droneLevel.gain.value = .43;
    drone.connect(droneLevel);
    overtones.connect(droneLevel);
    droneLevel.connect(hallGain);
    // Faint electrical hum under the corridor lamps.
    buzzGain = context.createGain();
    buzzGain.gain.value = 0;
    const buzz = context.createOscillator();
    buzz.type = 'sawtooth';
    buzz.frequency.value = 120;
    const buzzFilter = context.createBiquadFilter();
    buzzFilter.type = 'lowpass';
    buzzFilter.frequency.value = 360;
    // The flickering lamp is a point in the corridor, not a room-wide hum:
    // route the buzz through a panner parked under the nearest lamp.
    const buzzEmitter = createSpatialEmitter(context, {
      position: [-3.25, 2.2, 5.04], mode: 'emitter',
      category: 'emitter'
    });
    buzz.connect(buzzFilter);
    buzzFilter.connect(buzzGain).connect(buzzEmitter?.panner ?? hallGain);
    if (buzzEmitter) buzzEmitter.panner.connect(hallGain);
    buzz.start();
    air.connect(low).connect(hallGain).connect(layerBus(context, 'diegetic'));
    drone.start();
    overtones.start();
    mixAmbience();
    air.connect(filter).connect(roomGain).connect(layerBus(context, 'diegetic'));
    air.start();
  }
  return {
    get context() { return context; },
    unlock() {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      if (!context) {
        context = outputContext();
        startRoom();
        onStart?.(context);
        if (paused) void context.suspend().catch(() => {});
      }
      if (!paused && context.state === 'suspended') context.resume().catch(() => {});
    },
    setPaused(value) {
      paused = value;
      if (context) void (paused ? context.suspend() : context.resume()).catch(() => {});
    },
    setRoomActive, setCorridor, setEcho(value) { echo = value; },
    buzz(level) {
      if (!buzzGain || context?.state !== 'running') return;
      buzzGain.gain.setTargetAtTime(.018 * THREE.MathUtils.clamp(level ?? 0, 0, 1),
        context.currentTime, .06);
    },
    latch(offset) {
      if (context?.state !== 'running') return;
      const now = context.currentTime;
      const distance = offset.length();
      const pan = context.createStereoPanner();
      pan.pan.value = THREE.MathUtils.clamp(offset.x / Math.max(.1, distance), -.8, .8);
      const volume = .32 / (1 + distance * .68);
      pan.connect(layerBus(context, 'diegetic'));
      const noise = noiseSource();
      const filter = context.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1800;
      filter.Q.value = .8;
      const snap = context.createGain();
      snap.gain.setValueAtTime(volume, now);
      snap.gain.exponentialRampToValueAtTime(.001, now + .065);
      noise.connect(filter).connect(snap).connect(pan);
      noise.start(now);
      noise.stop(now + .07);
      const lever = context.createOscillator();
      const tail = context.createGain();
      lever.type = 'triangle';
      lever.frequency.setValueAtTime(195, now + .018);
      lever.frequency.exponentialRampToValueAtTime(95, now + .10);
      tail.gain.setValueAtTime(volume * .28, now + .018);
      tail.gain.exponentialRampToValueAtTime(.001, now + .10);
      lever.connect(tail).connect(pan);
      lever.start(now + .018);
      lever.stop(now + .11);
      lever.onended = () => { noise.disconnect(); filter.disconnect(); snap.disconnect(); lever.disconnect(); tail.disconnect(); pan.disconnect(); };
    },
    lockedRattle(offset) {
      if (context?.state !== 'running') return;
      const now = context.currentTime;
      const distance = offset.length();
      const pan = context.createStereoPanner();
      pan.pan.value = THREE.MathUtils.clamp(offset.x / Math.max(.1, distance), -.8, .8);
      const volume = .38 / (1 + distance * .6);
      pan.connect(layerBus(context, 'diegetic'));
      const thud = context.createOscillator();
      const thudGain = context.createGain();
      thud.type = 'triangle';
      thud.frequency.setValueAtTime(118, now);
      thud.frequency.exponentialRampToValueAtTime(58, now + .13);
      thudGain.gain.setValueAtTime(volume * .5, now);
      thudGain.gain.exponentialRampToValueAtTime(.001, now + .15);
      thud.connect(thudGain).connect(pan);
      thud.start(now);
      thud.stop(now + .16);
      const sources = [];
      [0, .055, .115, .17].forEach((delay, index) => {
        const source = noiseSource();
        const filter = context.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.value = 1850 + index * 260;
        filter.Q.value = 1.35;
        const gain = context.createGain();
        const start = now + delay;
        gain.gain.setValueAtTime(volume * (.44 - index * .07), start);
        gain.gain.exponentialRampToValueAtTime(.001, start + .07);
        source.connect(filter).connect(gain).connect(pan);
        source.start(start);
        source.stop(start + .075);
        sources.push(source, filter, gain);
      });
      const ring = context.createOscillator();
      const ringGain = context.createGain();
      ring.type = 'sine';
      ring.frequency.setValueAtTime(420, now + .02);
      ring.frequency.exponentialRampToValueAtTime(355, now + .19);
      ringGain.gain.setValueAtTime(volume * .07, now + .02);
      ringGain.gain.exponentialRampToValueAtTime(.001, now + .2);
      ring.connect(ringGain).connect(pan);
      ring.start(now + .02);
      ring.stop(now + .21);
      setTimeout(() => {
        thud.disconnect(); thudGain.disconnect(); ring.disconnect(); ringGain.disconnect();
        for (const node of sources) node.disconnect();
        pan.disconnect();
      }, 420);
    },
    eat(reduced) {
      playEatSound(context, new THREE.Vector3(0, -.09, -.08),
        { reduced, output: layerBus(context, 'diegetic') });
    },
    creatureSting(reduced) {
      if (context?.state !== 'running') return;
      const now = context.currentTime;
      const bus = context.createGain();
      bus.gain.value = reduced ? .32 : .68;
      bus.connect(layerBus(context, 'metadiegetic'));
      for (const [index, note] of [65.41, 69.30, 138.59].entries()) {
        const start = now + index * .002;
        [1, 2.008, 3.028, 4.09, 6.18].forEach((partial, overtone) => {
          const string = context.createOscillator();
          const envelope = context.createGain();
          const length = .33 - overtone * .044;
          string.frequency.value = note * partial;
          envelope.gain.setValueAtTime(.0001, start);
          envelope.gain.exponentialRampToValueAtTime(.08 / (1 + overtone * 2.8), start + .006);
          envelope.gain.exponentialRampToValueAtTime(.0001, start + length);
          string.connect(envelope).connect(bus);
          string.start(start);
          string.stop(start + length);
          string.onended = () => { string.disconnect(); envelope.disconnect(); };
        });
      }
      setTimeout(() => bus.disconnect(), 450);
    },
    shatter(offset, impact) {
      if (context?.state !== 'running') return;
      const distance = offset.length();
      const speaker = context.createStereoPanner();
      speaker.pan.value = THREE.MathUtils.clamp(offset.x / Math.max(.1, distance), -1, 1);
      const volume = Math.min(.32, .09 + impact * .026) / (1 + distance * .45);
      speaker.connect(layerBus(context, 'diegetic'));

      const crack = noiseSource();
      const filter = context.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.value = 1550;
      const attack = context.createGain();
      const now = context.currentTime;
      attack.gain.setValueAtTime(volume, now);
      attack.gain.exponentialRampToValueAtTime(.001, now + .12);
      crack.connect(filter).connect(attack).connect(speaker);
      crack.start(now);
      crack.stop(now + .13);

      for (const [delay, pitch, level] of [[.012, 1130, .58], [.048, 1810, .42], [.106, 1480, .31], [.172, 2550, .2]]) {
        const start = now + delay;
        const shard = context.createOscillator();
        const ring = context.createGain();
        shard.type = 'triangle';
        shard.frequency.value = pitch;
        ring.gain.setValueAtTime(volume * level, start);
        ring.gain.exponentialRampToValueAtTime(.001, start + .11);
        shard.connect(ring).connect(speaker);
        shard.start(start);
        shard.stop(start + .12);
        shard.onended = () => { shard.disconnect(); ring.disconnect(); };
      }
      setTimeout(() => { crack.disconnect(); filter.disconnect(); attack.disconnect(); speaker.disconnect(); }, 340);
    },
    croak(pan) {
      if (context?.state !== 'running') return;
      const now = context.currentTime;
      const speaker = context.createStereoPanner();
      speaker.pan.value = THREE.MathUtils.clamp(pan, -.85, .85);
      const throat = context.createBiquadFilter();
      throat.type = 'lowpass';
      throat.frequency.value = 690;
      throat.Q.value = .85;
      throat.connect(speaker).connect(layerBus(context, 'diegetic'));
      for (const [offset, duration, pitch, volume] of [[0, .15, 146, .19], [.13, .22, 113, .24]]) {
        const start = now + offset;
        const voice = context.createOscillator();
        voice.type = 'sawtooth';
        voice.frequency.setValueAtTime(pitch, start);
        voice.frequency.linearRampToValueAtTime(pitch * 1.22, start + .045);
        voice.frequency.exponentialRampToValueAtTime(68, start + duration);
        const pulse = context.createGain();
        pulse.gain.setValueAtTime(.001, start);
        pulse.gain.linearRampToValueAtTime(volume, start + .023);
        pulse.gain.linearRampToValueAtTime(volume * .24, start + duration * .62);
        pulse.gain.exponentialRampToValueAtTime(.001, start + duration);
        voice.connect(pulse).connect(throat);
        voice.start(start);
        voice.stop(start + duration + .005);
        voice.onended = () => { voice.disconnect(); pulse.disconnect(); };
      }
      setTimeout(() => { throat.disconnect(); speaker.disconnect(); }, 500);
    },
    teleport() {
      if (context?.state !== 'running') return;
      const now = context.currentTime;
      const gain = context.createGain();
      const tone = context.createOscillator();
      tone.type = 'sine';
      tone.frequency.setValueAtTime(196, now);
      tone.frequency.exponentialRampToValueAtTime(659.25, now + .16);
      gain.gain.setValueAtTime(.0001, now);
      gain.gain.exponentialRampToValueAtTime(.045, now + .018);
      gain.gain.exponentialRampToValueAtTime(.0001, now + .21);
      tone.connect(gain).connect(layerBus(context, 'nondiegetic'));
      tone.start(now);
      tone.stop(now + .22);
      tone.onended = () => { tone.disconnect(); gain.disconnect(); };
    },
    play(match, volume) {
      if (context?.state !== 'running') return;
      const now = context.currentTime;
      const gain = context.createGain();
      const tone = context.createOscillator();
      const length = match ? .31 : .14;
      tone.frequency.setValueAtTime(match ? 523.25 : 114, now);
      if (match) tone.frequency.setValueAtTime(783.99, now + .12);
      else tone.frequency.exponentialRampToValueAtTime(42, now + length);
      gain.gain.setValueAtTime(.001, now);
      gain.gain.linearRampToValueAtTime(volume, now + .014);
      gain.gain.exponentialRampToValueAtTime(.001, now + length);
      const output = layerBus(context, match ? 'nondiegetic' : 'diegetic');
      tone.connect(gain).connect(output);
      echoRoomSound(context, gain, echo, output);
      tone.start(now);
      tone.stop(now + length);
    }
  };
}
