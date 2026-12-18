import { DATE_CHARACTER_MODELS } from './character-models.mjs';
import { candyAtmosphere } from '../candies.mjs';
import { createNpcSpeech } from './npc-speech.js';
import { createSpeechQueue } from './speech-queue.js';
import { createVenueMusic } from './venue-music.js';
import { resolveMusic } from '../audio-design.mjs';
import { createNpcPhysicalSystem } from './npc-physical.mjs';
import { createCandyEffects } from './candy-effects.mjs';
import { TRIP_DRUG, createPitizinhaTrip } from './pitizinha-trip.js';
import { impactClass } from './impact.js';
import { createNpcClocks } from './npc-clock.js';
import { animateNpc } from './npc-cadence.mjs';
import {
  approachPoint, closedRoutePose, joggerPose, navigateNpc, parkChatPair, parkDogWalkRoute,
  parkDogWalkSpeed, parkDogWalkStart, parkJoggerCircuit, parkJoggerLanes, parkNavigationObstacles, parkVendor,
  routeLength, routePointAt, venueNpcRoutes
} from './npc-traffic.mjs';
import { createNpcAnimation } from './npc-animation.js';
import { createActionController } from './action-controller.mjs';
import { createHitReactions } from './hit-reactions.mjs';
import { createSeatedRecovery } from './seated-recovery.mjs';
import { createHitVfx } from './hit-vfx.js';
import { createFaceRig, createModelledFaceRig, NEUTRAL_FACE_PARAMS } from '../face/face-rig.js';
import { createJaliTrack, emotionLayer } from '../face/jali.mjs';
import { neutralFace } from '../face/face-params.mjs';
import { createSeatPose } from './seat-ik.js';
import * as CANNON from 'cannon-es';
import { placeCharacter } from '../character-fit.mjs';
import { createPhysicsWorld, driveHeldBody, makeKinematic, releaseDynamic, releaseProp } from '../physics-world.mjs';
import { collectRiders, wakeTouching } from '../interaction/containers.mjs';
import { gripZoneDistance, preferStackIntent, rankGrabCandidates, restsOn } from '../interaction/stack-select.mjs';
import layout from '../../content/shared/venue-layout.json';
import { objectGroup } from '../scene-objects.js';
import { INTERACTION_STYLE, arcSlots, cardWidth, cardCorners, gazeShowsMenu } from './interaction-arc.mjs';
import { authoredGrip, heldGripPose, gripSurface, objectGrip } from '../grip-pose.mjs';
import { GRASP, GRIP_PROFILE, createGraspHoldState, createGraspProxy, evaluateGrips, updateGraspHold } from '../grasp.mjs';
import { seatVenueGripZones, tabletopGripZones } from './venue-grips.js';
import { venueGripSurface } from './venue-grip-surface.js';
import { fitCrockery } from './crockery.js';
import { createVenueImpacts } from './venue-impacts.js';
import { calmTableProps, createImpactGate } from './prop-calm.mjs';
import { createIceBed, splitBucketIce } from './ice-bucket.mjs';
import { drawVenueMark, venueBrands } from './venue-brand.js';
import { blanketPull } from '../asset-registry.mjs';
import { PARK_LAYOUT, PARK_RESET_BOUNDS, buildPicnicPark, loadPicnicSpread, updateParkWind } from './picnic.js';
import { authoredWalkSpeed, walkTimeScale } from '../walk-speed.mjs';
import { fitSourced, loadSourcedSet } from './sourced.js';
import { placeRoomModel } from './venue-architecture.js';
import { EVENT_PRESENTATION } from './event-presentation.mjs';
import { qteConfig, qteMenuAnchor, qteMenuSlots } from './qte.mjs';
import { friendVisitMotion } from './event-visitor.mjs';
import { EVENT_CAUSE_STAGES, eventStage, friendArrivalSeconds, stageTimeline } from './event-causes.mjs';
import { actorKeysForVenue, venueCastFor, VENUE_JOGGERS } from './venue-cast.mjs';
import {
  SERVING_PROP_MAP, SERVE_TIMING, PLACE_MARGIN, PLACE_CLEARANCE,
  servingCandidates, wrongOrderCandidates, tableSurfaceFromCollider, dinerPreference,
  reachablePreference, findTableSpot, placementInside, yawToward, facingDot,
  servingYawAt, servingYawForDiners, besideTableYaw, placementYaw, servingLeanFor, MAX_SERVE_BEND,
  handOutDistance, handHeightOffset,
  playerPlaceSetting, tableFocus, yawDelta
} from './waiter-serve.mjs';
import { SKILL_UI, actionCategories, availablePhysicalActions, fixedSkillAnchor } from './physical-interactions.mjs';
import { createPhysicalScene } from './physical-scene.js';
import { SKILL_TUTORIALS } from './skill-tutorial.mjs';
import menuCatalog from '../../content/shared/menu-items.json' with { type: 'json' };
import { menuInReadingRange } from './menu-reading.mjs';
import { seededRandom } from './event-core.mjs';
import { departureCueFor } from './departure-cue.mjs';
import { departurePlan, departureStage, endFadeProgress, exitProgress as departureExitProgress,
  parkExitRoute } from './departure-timeline.mjs';
import { createFloorDeparture } from './floor-departure.mjs';
import { freezeStaticTransforms, batchStaticMeshesAsync } from '../static-matrices.mjs';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { shareSkeletons } from './skeleton-share.mjs';
import { shareIdenticalMaterials } from '../bedroom-batching.mjs';
import { prewarmAudioContext } from '../audio-warmup.mjs';
import { mergeCharacterSkins, tintRegionColors } from './character-merge.mjs';
import { planLightBudget, venueLightCaps } from '../light-budget.mjs';
import { EAT, EDIBLE_PROPS, createCrumbBurst, createMouthTimer, medianColor, mouthPoint } from '../food-eating.js';
import { loadCantina } from './cantina.js';
import { buildParkPoop, loadParkDog } from './park-scene.js';
import { loadAuthoredVenue, sushiRoutes, botecoRoutes, botecoSky } from './authored-venue.js';
import {
  applyScenePropProfile, applyStaticSceneProfiles, createSceneEvents, createSceneLiquids,
  createSceneProfileRuntime, fitCantinaSupports, tabletopPlacement
} from './scene-profile-runtime.js';
import { profileIdForSceneObject, sceneProfile } from '../interaction/scene-coverage.mjs';
import { CAPTION_UI, END_SCREEN, UI_LAYER, UI_VIEW, applyUiLayer, clampViewDistance, createPanelFollow } from '../ui-layout.mjs';
import {
  DATE_HUD, END_SCREEN_PALETTE, SIDE_MENU_STYLE, clampPanelTopToElevation,
  hudViewBounds, objectiveHeaderLayout, peripheralPlacement, placeHudCorner
} from './hud-layout.mjs';
import { createInteractionEvents } from '../interaction/events.mjs';
import { createSceneMechanismSystem, doorDescriptor } from '../interaction/scene-mechanisms.mjs';
import { buildChairBody, createChairRig } from '../interaction/chair-runtime.mjs';
import { advanceGripLoad } from '../interaction/body-drive.mjs';
import { applyBackfaceCulling } from '../backface-culling.mjs';
import { DATE_DURATION_SECONDS, REQUIRED_OBJECTIVES, objectiveDefinition } from './objectives.mjs';
import { createVenueDoorAudioGate } from './venue-door-audio.mjs';
import { createBirdHeist, loadBirdHeistTemplate } from './bird-heist.mjs';
import { propFromHit } from './prop-from-hit.mjs';

const VOICE_HELD_IDS = new Set(['cup', 'plate', 'menu', 'cantina-lemonade-glass-1', 'cantina-spaghetti']);

// Parsed character GLBs are reused across dates: parsing + meshopt decode was
// repeated for every actor on every date entry. Each actor still gets its own
// skeleton-cloned scene so merging, face rigs and animation stay per-date.
const characterGltfCache = new Map();
async function loadCharacter(load, path) {
  let pending = characterGltfCache.get(path);
  if (!pending) {
    pending = Promise.resolve().then(() => load(path));
    characterGltfCache.set(path, pending);
  }
  try {
    const gltf = await pending;
    return { scene: cloneSkeleton(gltf.scene), animations: gltf.animations };
  } catch (error) {
    if (characterGltfCache.get(path) === pending) characterGltfCache.delete(path);
    throw error;
  }
}

// Warm the audio backend during loading. Music, speech and effects share the
// context unlocked by the game.
if (typeof globalThis !== 'undefined' && typeof setTimeout === 'function')
  setTimeout(() => prewarmAudioContext(), 0);

const hudFont = '"WDE DM Sans", "Avenir Next", Arial, sans-serif';
let hudFontReady;
function loadHudFont() {
  hudFontReady ??= (async () => {
    if (typeof FontFace === 'undefined') return;
    try {
      const face = new FontFace('WDE DM Sans', 'url(/assets/fonts/DMSans-Variable.ttf)', { weight: '100 1000' });
      document.fonts.add(await face.load());
    } catch { /* The fallback font keeps the date usable offline. */ }
  })();
  return hudFontReady;
}

const themes = {
  picnic: { wall: 0xd0ac83, seat: 0xb26b83, title: 'PIQUENIQUE NO PARQUE', sky: 0xb8d8e3 },
  sushi: { wall: 0x5b3a2d, seat: 0x963d46 },
  bistro: { wall: 0xd2ae93, seat: 0x3e6552, sky: 0x514565, ceiling: 0x6b464c },
  bar: { wall: 0x3a281e, seat: 0x64557c, sky: 0x3d4270, ceiling: 0x3a263d }
};

export async function createVenue(THREE, { venue, persona, candy, reducedEffects = () => false, load, camera, crockery, bedroomMaterial, announce, audioContext = null, duckAudio = () => {}, recenter, restart, voice, conversation = null, react, onGesture, onObjectiveComplete = () => {}, getViewer = () => camera, viewerPosition, viewerDirection, isVr = () => false, haptic = () => {} }) {
  // The venue is built while the bedroom (or headset) keeps rendering. Yield
  // to the event loop between the heavy phases so no single task holds the
  // main thread for more than a few frames (a Quest 2 drops frames past
  // ~14 ms). setTimeout, not requestAnimationFrame: window rAF does not fire
  // while an XR session presents.
  const breathe = () => new Promise(resolve => setTimeout(resolve, 0));
  const picnic = venue.sceneVariant === 'picnic';
  // The serving hand is the one on the diner/table-front side of the stance:
  // right for the west-side sushi server and for BiaWaitress (her right arm is
  // the longer one, 35 cm vs 28 cm), left for the bar server.
  const servingSide = venue.id === 'bar' ? 'L' : 'R';
  // `camera` is the A-Frame camera entity's Object3D; the real PerspectiveCamera
  // is its child. Keep its far plane so the authored city (z ~ -250 m) is not
  // clipped by the bedroom's 170 m far plane.
  const perspectiveCamera = (() => {
    let found = null;
    camera?.traverse?.(object => { if (object.isPerspectiveCamera && !found) found = object; });
    return found;
  })();
  const previousCameraFar = perspectiveCamera?.far;
  // Park grade: Isa's Eevee render uses AgX Punchy, which sits darker in the
  // midtones than ACES at exposure 1. Lower exposure while the park is up so
  // the vertex palette keeps its deep greens; restored on dispose.
  const parkGrade = (() => {
    if (!picnic) return null;
    const renderer = camera?.el?.sceneEl?.renderer;
    if (!renderer) return null;
    const exposure = renderer.toneMappingExposure;
    renderer.toneMappingExposure = .68;
    return () => { renderer.toneMappingExposure = exposure; };
  })();
  const theme = themes[venue.sceneVariant] ?? themes[venue.id];
  const brand = venueBrands[venue.id];
  const floorSurface = picnic ? 'grass' : ['bistro', 'bar'].includes(venue.id) ? 'tile' : 'wood';
  const sushi = venue.id === 'sushi';
  const boteco = venue.id === 'bar';
  const usesAuthoredFurniture = sushi || boteco;
  const venueRenderScene = camera?.el?.sceneEl?.object3D;
  const previousFog = venueRenderScene?.fog;
  const streetFog = boteco ? new THREE.Fog(0x966f76, 32, 106) : null;
  let streetFogMounted = false;
  // The baked venues carry their light in the lightmap. A-Frame's injected
  // daylight fill (ambient + directional, ~3.1 + 1.9) would wash the dynamic
  // chairs, props and characters out against the dark baked room, so it is
  // scaled while the date is up. Intensity only: the light count and every
  // program's cache key stay the same.
  const defaultFillScale = sushi ? .1 : boteco ? .3 : 1;
  const defaultFill = defaultFillScale === 1 || !venueRenderScene ? [] :
    [...camera.el.sceneEl.querySelectorAll('[data-aframe-default-light]')]
      .map(element => element.getObject3D?.('light')).filter(Boolean);
  // main.js mutes the fill (intensity 0) for the night bedroom and restores
  // userData.fillIntensity; a lit fill is held at the venue's scale.
  function dimDefaultFill(scale = defaultFillScale) {
    for (const source of defaultFill) {
      source.userData.fillIntensity ??= source.intensity;
      if (source.intensity) source.intensity = source.userData.fillIntensity * scale;
    }
  }
  // Every room is authored now; the sourced set is only the restroom door
  // and the sushi table's ramen and onigiri.
  const venueIds = picnic ? [] : sushi ? ['wood-panel-door', 'sushi-ramen', 'sushi-onigiri'] : ['wood-panel-door'];
  const [, spread, models, bistroScene, authoredFurnitureScene, parkDog, birdTemplate] = await Promise.all([loadHudFont(), picnic ? loadPicnicSpread(THREE) : [], loadSourcedSet(venueIds),
    venue.id === 'bistro' ? loadCantina(THREE) : null, usesAuthoredFurniture ? loadAuthoredVenue(THREE, venue.id) : null, picnic ? loadParkDog(THREE) : null,
    boteco ? loadBirdHeistTemplate(THREE).catch(() => null) : null]);
  await breathe();
  const authoredRoom = bistroScene ?? authoredFurnitureScene;
  const seats = Object.fromEntries((authoredRoom?.layout.seats ?? layout.seats)
    .map(seat => [seat.id, { ...seat, position: [...seat.position] }]));
  const routes = bistroScene ? bistroScene.layout.routes :
    sushi ? sushiRoutes(authoredFurnitureScene.layout, seats) :
      boteco ? botecoRoutes(authoredFurnitureScene.layout, seats) : venueNpcRoutes(picnic);
  const surfaceHeight = bistroScene ? .767 : picnic ? .012 : authoredFurnitureScene?.layout.tableHeight ?? .787;
  const cardapioCover = bistroScene ? await new Promise(resolve => {
    if (typeof Image === 'undefined') return resolve(null);
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = `${import.meta.env?.BASE_URL ?? '/'}assets/cantina/cardapio_capa.png`;
  }) : null;
  const speechHead = new THREE.Vector3();
  const speechQueue = createSpeechQueue();
  const speech = createNpcSpeech(persona.id, {
    contextFactory: audioContext, spatial: { position: () => speakerPosition(date, speechHead) },
    queue: speechQueue, role: 'date'
  });
  const musicProfile = resolveMusic(venue.sceneVariant ?? venue.id);
  const music = createVenueMusic(venue.sceneVariant ?? venue.id,
    { contextFactory: audioContext, reduced: reducedEffects(), layer: musicProfile?.layer ?? 'nondiegetic',
      spatial: musicProfile?.spatial ?? null, position: musicProfile?.position ?? null,
      anchor: musicProfile?.anchor ?? null,
      files: musicProfile?.files ?? (musicProfile?.source?.startsWith('file:') ? [musicProfile.source] : []),
      label: musicProfile?.label ?? musicProfile?.source ?? null });
  let musicStarted = false;
  let paused = false;
  const unlockMusic = () => { if (musicStarted && !paused) music.start(); };
  if (typeof window !== 'undefined') window.addEventListener('pointerdown', unlockMusic, { passive: true });
  const group = new THREE.Group();
  group.name = 'date-' + venue.id;
  const architecture = objectGroup(THREE, group, 'Venue architecture');
  const lights = objectGroup(THREE, group, 'Venue lighting');
  const furnishings = objectGroup(THREE, group, 'Venue furniture');
  const dynamicFurnishings = objectGroup(THREE, group, 'Pushable furniture');
  const tableProps = objectGroup(THREE, group, 'Table props');
  const people = objectGroup(THREE, group, 'Venue characters');
  const interfaces = objectGroup(THREE, group, 'Conversation and feedback');
  const mat = (color, roughness = .8) => new THREE.MeshStandardMaterial({ color, roughness });
  const borrowedMaterials = new Set();
  const borrowedGeometry = new Set();
  function borrow(mesh) {
    borrowedGeometry.add(mesh.geometry);
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material])
      borrowedMaterials.add(material);
  }
  for (const source of Object.values(models)) source.traverse(node => { if (node.isMesh) borrow(node); });
  if (authoredFurnitureScene) {
    // The loader caches GLB geometry, while the session owns its room materials.
    authoredFurnitureScene.room.traverse(node => { if (node.isMesh) borrowedGeometry.add(node.geometry); });
    for (const source of authoredFurnitureScene.nodes.values())
      source.traverse(node => { if (node.isMesh) borrow(node); });
  }
  const wood = mat(0x8e5b42);
  wood.map = bedroomMaterial('Surface-Walnut-')?.map ?? null;
  const brass = mat(0xc09059, .45);
  const ceramic = mat(0xf3e2c5, .37);
  const floors = { picnic: 0x7b9c55, sushi: 0x5d3b2a, bistro: 0x8f6458, bar: 0x3b2820 };
  const floor = mat(floors[venue.sceneVariant] ?? floors[venue.id] ?? 0x92695b);
  const boards = !picnic && bedroomMaterial('Surface-Floorboards-')?.map;
  if (boards) { floor.map = boards.clone(); floor.map.repeat.set(4, 5); floor.map.needsUpdate = true; }
  const upholstery = mat(theme.seat);
  upholstery.map = bedroomMaterial('Surface-Weave-')?.map ?? null;
  const wall = mat(theme.wall);
  
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  const orb = new THREE.SphereGeometry(1, 14, 10);
  const cylinderGeo = new THREE.CylinderGeometry(1, 1, 1, 20);
  const world = createPhysicsWorld();
  // Date scenes share the bedroom's interaction contract: one material/contact
  // set for the whole world and one event bus for impact/break/liquid audio.
  const events = createInteractionEvents();
  const profileRuntime = createSceneProfileRuntime(CANNON, world, { strength: 1 });
  // Resting contacts are not impacts: only real strikes reach audio/haptics/reactions.
  createSceneEvents(world, events, { accept: createImpactGate() });
  // Scripted door swings (guests passing the entrance, the bathroom trip)
  // stay silent; only doors the player touches make hinge/latch sounds.
  const doorAudio = createVenueDoorAudioGate(events, { now: () => world.time });
  const mechanisms = createSceneMechanismSystem({ world, events: doorAudio.events });
  const solids = [];
  const g = (geometry, sizes, position, material, parent = architecture) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = material.isMeshStandardMaterial;
    // Architecture and furniture only receive shadows. Casters are limited to
    // characters and tableware below, so the shadow map renders a tiny subset
    // of the venue instead of every wall and chair.
    mesh.castShadow = false;
    mesh.scale.fromArray(sizes);
    mesh.position.fromArray(position);
    parent.add(mesh);
    return mesh;
  };
  const box = (size, position, material, parent) => g(boxGeo, size, position, material, parent);
  const cylinder = (size, position, material, parent) => g(cylinderGeo, size, position, material, parent);
  const sphere = (size, position, material, parent) => g(orb, size, position, material, parent);
  const physicsBox = (size, position, mass = 0) => {
    const body = new CANNON.Body({ mass, position: new CANNON.Vec3(...position),
      shape: new CANNON.Box(new CANNON.Vec3(...size.map(value => value / 2))),
      linearDamping: .35, angularDamping: .4 });
    if (mass > 0) {
      // Idle tableware stops costing solver work. Grabbing switches the body
      // to kinematic (which disables sleep and wakes it) and releasing wakes
      // it again in releaseDynamic, so grabbed props always simulate.
      body.allowSleep = true;
      body.sleepSpeedLimit = .15;
      body.sleepTimeLimit = .55;
    }
    body.userData = { soundMaterial: !mass && position[1] < 0 ? floorSurface : 'wood' };
    world.addBody(body);
    if (!mass) solids.push({ size, position });
    return body;
  };
  // Sourced park scenery is visual-only; give the large pieces real static
  // bodies so thrown and held props collide instead of passing through.
  const addParkCollider = collider => {
    let body;
    if (collider.shape === 'cylinder') {
      body = new CANNON.Body({
        mass: 0, type: CANNON.Body.STATIC,
        shape: new CANNON.Cylinder(collider.radius, collider.radius, collider.height, 10),
        position: new CANNON.Vec3(...collider.position)
      });
      world.addBody(body);
      solids.push({ position: collider.position,
        size: [collider.radius * 2, collider.height, collider.radius * 2] });
    } else body = physicsBox(collider.size, collider.position);
    body.userData = { ...body.userData, staticProp: collider.id,
      soundMaterial: collider.material ?? 'wood' };
  };

  // Park: match Isa's Eevee render (low warm sun, AgX Punchy). A weak cool sky
  // fill keeps the faceted canopies' shaded sides dark; see parkGrade below.
  const atmosphere = picnic
    ? { sky: 0xc9cdea, ground: 0x46502c, hemi: .45, key: 0xffa860, keyIntensity: 4.4, lamp: 0xffe3b4, pendant: 0 }
    : venue.id === 'sushi'
      ? { sky: 0xffddbd, ground: 0x713a26, hemi: .24, key: 0xffbd81, keyIntensity: .34, lamp: 0xffb45d, pendant: 0 }
      : venue.id === 'bistro'
        ? { sky: 0xffd8c0, ground: 0x5a4448, hemi: 1.24, key: 0xffc18c, keyIntensity: 1.45, lamp: 0xffb676, pendant: 1.3 }
        : { sky: 0xcac1e5, ground: 0x6e4b35, hemi: .78, key: 0xff9a60, keyIntensity: 1.35, lamp: 0xff8d52, pendant: 0 };
  lights.add(new THREE.HemisphereLight(atmosphere.sky, atmosphere.ground, atmosphere.hemi));
  const light = new THREE.DirectionalLight(atmosphere.key, atmosphere.keyIntensity);
  light.position.set(-4, 5, 2);
  light.target.position.set(0, 0, -1);
  lights.add(light.target);
  light.castShadow = true;
  // One shadow map covers the table and the seated characters only. A tight
  // frustum keeps the 512px map dense enough for soft contact shadows.
  Object.assign(light.shadow.camera, { left: -3.2, right: 3.2, top: 3.4, bottom: -2.6, near: .5, far: 14 });
  if (boteco) light.position.set(5.4, 3.1, 3.8);
  if (bistroScene) {
    light.position.set(-6.8, 5.6, 3.2);
    light.target.position.set(-4.0, .8, 1.28);
    Object.assign(light.shadow.camera, { left: -2.9, right: 2.9, top: 2.9, bottom: -2.8, near: .5, far: 16 });
  }
  if (picnic) {
    // Isa's sun (Sol_Luz): ~22 degrees up, from +x and behind the player.
    light.position.set(6.1, 3.0, 4.0);
    light.target.position.set(0, 0, -.5);
    Object.assign(light.shadow.camera, { left: -3.4, right: 3.4, top: 3.0, bottom: -3.0, near: .5, far: 16 });
  }
  light.shadow.mapSize.set(512, 512);
  light.shadow.normalBias = .026;
  light.shadow.bias = -.00014;
  lights.add(light);
  light.shadow.radius = 3;
  for (const spec of authoredFurnitureScene?.layout.lights ?? []) {
    const fill = new THREE.PointLight(spec.color, spec.intensity, spec.distance, 2);
    fill.position.fromArray(spec.position);
    lights.add(fill);
  }
  if (!picnic && venue.id === 'bistro') {
    if (bistroScene) {
      // At most two point lights survive the date light budget; the rest of
      // the room is carried by the emissive lamp shades baked into the GLB.
      for (const spec of bistroScene.layout.lights) {
        const fill = new THREE.PointLight(spec.color, spec.intensity, spec.distance, 2);
        fill.position.fromArray(spec.position);
        lights.add(fill);
      }
    } else {
      const windowFill = new THREE.PointLight(0x9cb7dc, 1.15, 7.5, 2);
      windowFill.position.set(0, 2.35, -7.45);
      lights.add(windowFill);
      for (const [x, z] of [[-2.9, -2.25], [2.35, -4.9], [0, -2.55]]) {
        const tableLamp = new THREE.PointLight(0xffb676, .62, 2.2, 2);
        tableLamp.position.set(x, 1.18, z);
        lights.add(tableLamp);
      }
    }
  }
  const lampFill = [];
  let picnicPark = null;
  let cantinaColliders = [];
  if (picnic) {
    // Isa's park runs out to the authored city backdrop (z ~ -250 m); the
    // bedroom camera's 170 m far plane clipped the skyline and the outer lawn.
    if (perspectiveCamera) {
      perspectiveCamera.far = 700;
      perspectiveCamera.updateProjectionMatrix();
    }
    // The authored lawn is the visible ground; keep only an invisible physics
    // floor (grass impact material) under the play area.
    physicsBox([60, .1, 60], [0, -.05, -2], 0);
    picnicPark = buildPicnicPark(THREE, { box, cylinder, sphere, mat, architecture, upholstery, wood, models, scenery: spread.scenery });
    for (const collider of picnicPark.colliders) addParkCollider(collider);
  } else {
    if (authoredFurnitureScene) {
      architecture.add(authoredFurnitureScene.room);
      if (boteco) architecture.add(botecoSky(THREE));
      for (const collider of authoredFurnitureScene.layout.colliders) {
        const body = physicsBox(collider.size, collider.position);
        body.userData.sceneProfileId = collider.profile;
        body.userData.soundMaterial = collider.material;
      }
    } else if (bistroScene) {
      // Isa's authored Cantina da Nonna replaces the procedural shell.  The
      // static room already carries its own walls, tables, bar and decor, so
      // only the gameplay colliders are rebuilt here.
      architecture.add(bistroScene.room);
      group.add(bistroScene.fans);
      cantinaColliders = fitCantinaSupports(THREE, bistroScene);
      for (const collider of cantinaColliders) {
        if (collider.type.startsWith('chair-')) continue;
        physicsBox(collider.size, collider.position);
      }
      physicsBox([10.4, .1, 14.4], [0, -.05, -.72]);
    }
  }

  const door = (x, z, color, rotation = 0, {
    width = .94, height = 2.15, bottom = 0, leafOffsetZ = 0, handleSide = 1
  } = {}) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0, z);
    pivot.rotation.y = rotation;
    group.add(pivot);
    if (!placeRoomModel(THREE, models, 'wood-panel-door', pivot,
      [width, height, .10], [width / 2, height / 2 + bottom, leafOffsetZ], Math.PI / 2, true)) {
      box([width, height, .08], [width / 2, height / 2 + bottom, leafOffsetZ], mat(color), pivot);
      box([.78 * width / .94, .49 * height / 2.15, .093],
        [width / 2, bottom + 1.7 * height / 2.15, leafOffsetZ], wood, pivot);
    }
    // A separate grab/knob pivot at the real handle height. The authored GLB
    // already models the panel; the brass knob is the physical handle point the
    // player turns before the hinge latch releases.
    const handle = new THREE.Group();
    handle.name = 'venue-door-handle';
    handle.position.set(width * (.83 / .94), bottom + height * (1.04 / 2.15),
      leafOffsetZ + .062 * handleSide);
    pivot.add(handle);
    sphere([.038, .038, .038], [0, 0, 0], brass, handle);
    pivot.userData.handle = handle;
    pivot.userData.leaf = {
      size: [width, height, .10],
      centre: [width / 2, height / 2 + bottom, leafOffsetZ]
    };
    return pivot;
  };
  const restroomYaw = bistroScene ? -Math.PI / 2 : Math.PI / 2;
  const botecoDoor = boteco ? authoredFurnitureScene?.layout.doors?.restroom : null;
  // The cantina's east wall has no opening. Mount the scripted door on its
  // room-facing side with the leaf centred at the end of the guest route.
  const restroom = picnic ? null :
    bistroScene ? door(4.89, routes.restroom.at(-1)[2] - .47, 0x5e3947, restroomYaw) :
      authoredFurnitureScene ? (botecoDoor
        ? door(botecoDoor.hinge[0], botecoDoor.hinge[2], 0x695263,
          botecoDoor.yaw ?? restroomYaw, botecoDoor)
        : door(authoredFurnitureScene.layout.restroom[0], authoredFurnitureScene.layout.restroom[2], 0x695263, restroomYaw)) :
        door(-5.35, -6.03, 0x695263, restroomYaw);
  const restroomTarget = restroom
    ? new THREE.Vector3(restroom.userData.leaf?.centre?.[0] ?? .47, 0, 0)
      .applyQuaternion(restroom.quaternion).add(restroom.position)
    : new THREE.Vector3(...routes.restroom.at(-1));
  // The cantina's entrance is part of the static shell; the empty pivot keeps
  // the arrival animation and proximity hooks without a second door mesh.
  const entrance = picnic || boteco ? new THREE.Group() :
    bistroScene ? new THREE.Group().translateX(2.6).translateZ(6.1) :
      authoredFurnitureScene ? door(authoredFurnitureScene.layout.entrance[0], authoredFurnitureScene.layout.entrance[2], 0x70434b) :
        door(3.72, -7.72, 0x70434b);
  const roomDoors = [restroom, entrance].filter(pivot => pivot?.userData.handle);
  const venueDoorProfile = sceneProfile('venue-door');
  const venueHandleProfile = sceneProfile('venue-door-handle');
  const baseDoorJoint = venueDoorProfile?.modules.MechanicalJoint ?? {
    type: 'hinge', role: 'door', axis: [0, 1, 0], limitsDeg: [-108, 5],
    damping: .22, friction: .08, spring: .06, latch: 'knob'
  };
  function physicalDoor(pivot, objectId, { latch = 'knob', locked = false } = {}) {
    if (!pivot || !pivot.children.length) return null;
    const scale = pivot.scale.x || 1;
    const leaf = pivot.userData.leaf;
    const size = (leaf?.size ?? [.94, 2.15, .10]).map(value => value * scale);
    const centre = (leaf?.centre ?? [.47, 1.075, 0]).map(value => value * scale);
    const door = mechanisms.addHinge(doorDescriptor({
      object: pivot, objectId,
      joint: { ...baseDoorJoint, limitsDeg: [-108, 5], latch },
      size, centre,
      mass: 14, locked,
      handle: pivot.userData.handle ? {
        object: pivot.userData.handle,
        joint: venueHandleProfile?.modules.MechanicalJoint
      } : null
    }));
    pivot.userData.mechanism = door;
    return door;
  }
  const restroomMechanism = physicalDoor(restroom, 'venue-door-restroom', { latch: 'knob' });
  const entranceMechanism = entrance.children.length
    ? physicalDoor(entrance, 'venue-door-entrance', { latch: 'friction' }) : null;
  // The hinge limits already bound each door's swing. Testing the leaf
  // against the static frame and walls it sits in only made the solver fight
  // a permanent overlap: the never-sleeping door jittered and box-box SAT ran
  // every substep (~0.5 ms a frame on desktop, several ms on a Quest 2).
  const doorBodies = new Set([restroomMechanism, entranceMechanism].filter(Boolean).map(door => door.body));
  if (doorBodies.size && world.broadphase?.needBroadphaseCollision) {
    const needPair = world.broadphase.needBroadphaseCollision.bind(world.broadphase);
    world.broadphase.needBroadphaseCollision = (a, b) => needPair(a, b) &&
      !(doorBodies.has(a) && b.type === CANNON.Body.STATIC) && !(doorBodies.has(b) && a.type === CANNON.Body.STATIC);
  }
  const manualDoors = new Map();
  function manualDoorAngle(door, time) {
    const age = time - (manualDoors.get(door) ?? -10);
    return -.86 * THREE.MathUtils.smoothstep(age, 0, .6) *
      (1 - THREE.MathUtils.smoothstep(age, 2.7, 3.35));
  }
  function pressRoomDoor(door) {
    if (!current || current.session.phase === 'waiting') return false;
    if (door === restroom && current.beat?.definition.id === 'bathroom_mishap' &&
      ['qte', 'choice_window'].includes(current.beat.phase)) return voice.choose('help');
    if (current.time - (manualDoors.get(door) ?? -10) >= 3.35) {
      manualDoors.set(door, current.time);
      doorAudio.touch(door.userData.mechanism?.objectId);
      door.userData.mechanism?.unlatch();
      audioCue('door_knob', door.userData.handle ?? door, { emitterId: door.uuid });
    }
    return true;
  }
  await breathe();
  // The bar's back door is not a restroom: no WC sign there.
  if (restroom && !boteco) {
    const switchSign = textPlane(THREE, .40, .15, 'WC', 208, 72);
    switchSign.position.set(...(bistroScene ? [restroom.position.x, 2.34, routes.restroom.at(-1)[2]] :
      sushi ? [-4.95, 2.34, -7.51] : [-5.18, 2.34, -6.51]));
    switchSign.rotation.y = restroomYaw;
    group.add(switchSign);
  }

  await breathe();

  if (!authoredFurnitureScene) {
    seats.entry_guest = { ...seats.entry_guest, position: routes.guest.at(-1) };
    seats.restroom_guest = { ...seats.restroom_guest, position: routes.restroom[0] };
  }
  if (picnic) {
    // The authored cushions define the real seats: Almofada_Jogador is exactly
    // the old player anchor (z .72); Almofada_Caio sits at z -.66, so the date
    // and her arrival route move onto the authored cushion instead of the
    // indoor table's -1.27 anchor.
    const player = PARK_LAYOUT.seats.player.position;
    const date = PARK_LAYOUT.seats.date.position;
    seats.player_seat = { ...seats.player_seat, position: [player[0], 0, player[2]] };
    seats.date_seat = { ...seats.date_seat, position: [date[0], 0, date[2]] };
  }
  const playerPoint = new THREE.Vector3(...seats.player_seat.position);
  const chairProps = [];
  const chairRigs = new Map();
  if (!picnic && !bistroScene) for (const { position: [x, , z], yaw, id, node, padTop: authoredPad } of Object.values(seats)) {
    const visual = objectGroup(THREE, dynamicFurnishings, id);
    visual.position.set(x, 0, z);
    visual.rotation.y = yaw;
    const aligned = new THREE.Group();
    aligned.rotation.y = -yaw;
    aligned.add(authoredFurnitureScene.nodes.get(node));
    visual.add(aligned);
    const padTop = authoredPad ?? .5075;
    const body = buildChairBody(CANNON, world, {
      position: [x, 0, z], yaw: visual.rotation.y, padTop, mass: 7.5
    });
    body.userData.interactionId = 'chair-' + id;
    const profile = profileRuntime.resolve('venue-chair-dynamic');
    if (profile) profileRuntime.apply(body, profile);
    const rig = createChairRig({
      body, seat: seats[id], object: visual, seatId: id, mass: 7.5, CANNON
    });
    chairRigs.set(id, rig);
    chairProps.push({
      id: 'chair-' + id, mesh: visual, body, position: [x, 0, z],
      homeQuaternion: body.quaternion.clone(),
      size: [.49, .95, .51], kind: 'chair', heavy: true, seatId: id, rig,
      profile, material: 'wood', grip_zones: null
    });
  }

  // The authored cantina room is merged into one static mesh, so its chairs
  // keep the static seat/back pads the ragdoll and the seated NPCs need. The
  // procedural venue chairs above are real dynamic compound bodies instead.
  if (bistroScene) for (const { position: [x, , z], yaw, id } of Object.values(seats)) {
    if (id === 'spare_3') continue;
    const padTop = .455;
    const rotation = new CANNON.Quaternion();
    rotation.setFromAxisAngle(new CANNON.Vec3(0, 1, 0), yaw);
    const pad = new CANNON.Body({
      mass: 0, type: CANNON.Body.STATIC, quaternion: rotation,
      position: new CANNON.Vec3(x, padTop - .025, z),
      shape: new CANNON.Box(new CANNON.Vec3(.245, .025, .235))
    });
    pad.userData = { soundMaterial: 'wood', sceneProfileId: 'venue-chair', seatCollider: true };
    world.addBody(pad);
    const backX = x - Math.sin(yaw) * .215;
    const backZ = z - Math.cos(yaw) * .215;
    const back = new CANNON.Body({
      mass: 0, type: CANNON.Body.STATIC, quaternion: rotation,
      position: new CANNON.Vec3(backX, .76, backZ),
      shape: new CANNON.Box(new CANNON.Vec3(.245, .195, .040))
    });
    back.userData = { soundMaterial: 'wood', sceneProfileId: 'venue-chair', seatCollider: true };
    world.addBody(back);
  }


  // The toast cup and serving plate use the blanket's clear corners; the
  // cardápio sits beside the player's cushion, out of the fruit bowl's footprint.
  const picnicStations = { cup: [-.95,-.15], plate: [.50,.87] };
  const onSurface = (position, size, top = surfaceHeight) => [
    position[0], top + size[1] / 2, position[2]
  ];
  const snapSupport = (position, size, surfaces) => {
    const bottom = position[1] - size[1] / 2;
    let closest = .02;
    let support;
    for (const { position: [x, y, z], size: [w, h, d] } of surfaces) {
      if (Math.abs(position[0] - x) > w / 2 || Math.abs(position[2] - z) > d / 2) continue;
      const top = y + h / 2;
      const distance = Math.abs(bottom - top);
      if (distance <= closest) {
        support = top;
        closest = distance;
      }
    }
    return support === undefined ? position : onSurface(position, size, support);
  };
  function ceramicProp(kind, id, position, size, restock = false) {
    const { intact, shards, breakSpeed } = fitCrockery(THREE, crockery[kind], size, borrow);
    const mesh = objectGroup(THREE, tableProps, id);
    mesh.add(intact);
    mesh.position.fromArray(position);
    return { id, mesh, position, size, body: physicsBox(size, position, kind === 'plate' ? .34 : .24),
      material: 'ceramic', shards, breakSpeed, kind, restock,
      grip_zones: tabletopGripZones(id, size, { kind }) };
  }
  const props = [];
  props.push(...chairProps);
  if (authoredFurnitureScene) {
    const menuSize = layout.props.find(prop => prop.id === 'menu').size;
    const { menu: menuAnchor, menuYaw = 0 } = authoredFurnitureScene.layout;
    const menu = onSurface(menuAnchor, menuSize);
    const surfaces = authoredFurnitureScene.layout.colliders.filter(collider => collider.profile === 'venue-table');
    const menuMesh = objectGroup(THREE, tableProps, 'menu');
    menuMesh.position.fromArray(menu);
    menuMesh.rotation.y = menuYaw;
    const menuBody = physicsBox(menuSize, menu, .24);
    menuBody.quaternion.copy(menuMesh.quaternion);
    menuBody.aabbNeedsUpdate = true;
    props.push({ id: 'menu', mesh: menuMesh, position: menu, homeQuaternion: menuMesh.quaternion.clone(),
      size: menuSize, body: menuBody, material: 'paper',
      grip_zones: tabletopGripZones('menu', menuSize, { kind: 'menu' }) });
    for (const def of authoredFurnitureScene.layout.props) {
      const mesh = objectGroup(THREE, tableProps, def.id);
      mesh.add(authoredFurnitureScene.nodes.get(def.node));
      const position = def.edible ? def.position : snapSupport(def.position, def.size, surfaces);
      mesh.position.fromArray(position);
      const body = physicsBox(def.size, position, def.mass);
      body.sleep();
      props.push({ ...def, position, mesh, body, graspCategory: def.grip,
        grip_zones: tabletopGripZones(def.id, def.size, { kind: def.kind, grip: def.grip }) });
    }
  } else if (bistroScene) {
    // Isa's authored tableware is the interactive set.  Everything else has
    // already been merged into the static room.
    const anchor = bistroScene.layout.propAnchor;
    const menuGroup = objectGroup(THREE, tableProps, 'menu');
    const menuPosition = onSurface(anchor.menu, anchor.menuSize, anchor.top);
    const surfaces = cantinaColliders.filter(collider => ['table-top', 'bar', 'cruet-tray'].includes(collider.type));
    menuGroup.position.fromArray(menuPosition);
    props.push({ id: 'menu', mesh: menuGroup, position: menuPosition, size: [...anchor.menuSize],
      body: physicsBox(anchor.menuSize, menuPosition, .24), material: 'paper',
      grip_zones: tabletopGripZones('menu', anchor.menuSize, { kind: 'menu' }) });
    for (const def of bistroScene.layout.props) {
      const visual = bistroScene.nodes.get(def.id);
      if (!visual) continue;
      const height = def.size[1];
      const propGroup = new THREE.Group();
      propGroup.name = def.id;
      propGroup.add(visual);
      const position = [def.position[0], def.position[1] + height / 2, def.position[2]];
      propGroup.position.fromArray(snapSupport(position, def.size, surfaces));
      tableProps.add(propGroup);
      const body = physicsBox(def.size, propGroup.position.toArray(), def.mass);
      body.userData.soundMaterial = def.material;
      body.velocity.setZero();
      body.angularVelocity.setZero();
      body.aabbNeedsUpdate = true;
      body.sleep();
      props.push({ id: def.id, mesh: propGroup, position: propGroup.position.toArray(),
        size: def.size, body, material: def.material, breakSpeed: def.breakSpeed ?? undefined,
        kind: def.kind, graspCategory: def.grip,
        grip_zones: tabletopGripZones(def.id, def.size, { kind: def.kind, grip: def.grip }),
        edible: def.edible });
    }
  } else {
    // The picnic (the only venue using the generic layout) has no menu prop.
    props.push(...layout.props.filter(({ id }) => !(picnic && id === 'menu')).map(({ id, position: tablePosition, size }) => {
      const station = picnic && picnicStations[id];
      const position = onSurface(station ? [station[0], 0, station[1]] : tablePosition, size);
      if (id !== 'menu') return ceramicProp(id, id, position, size, true);
      return { id, mesh: objectGroup(THREE, tableProps, id), position, size, body: physicsBox(size, position, .24), material: 'paper',
        grip_zones: tabletopGripZones('menu', size, { kind: 'menu' }) };
    }));
  }

  // The sushi table keeps a sourced ramen bowl and onigiri beside Isa's
  // authored sushi board; every other venue's tableware is authored.
  const foodStations = sushi ? [['sushi-ramen', [-.34, 0, -.49], [.19, .12, .19], .34, 'ceramic', 3.6],
    ['sushi-onigiri', [-.32, 0, -.30], [.08, .069, .038], .11]] : [];
  const playerTable = sushi && authoredFurnitureScene.layout.colliders.find(({ position, size, profile }) =>
    profile === 'venue-table' && Math.abs(position[1] + size[1] / 2 - surfaceHeight) < 1e-6 &&
    Math.abs(position[0]) < size[0] / 2 && Math.abs(position[2]) < size[2] / 2);
  await breathe();
  for (const [id, wanted, size, mass, material = 'cloth', breakSpeed] of foodStations) {
    const position = playerTable && tabletopPlacement(wanted, size, playerTable, props);
    if (!position) continue;
    const visual = fitSourced(THREE, models[id], size, [0, 0, 0]);
    if (!visual) continue;
    const mesh = new THREE.Group();
    mesh.name = id;
    mesh.add(visual);
    mesh.position.fromArray(position);
    tableProps.add(mesh);
    props.push({ id, mesh, position, size, body: physicsBox(size, position, mass),
      grip_zones: tabletopGripZones(id, size), material, breakSpeed });
  }
  for (const model of spread) {
    const cloth = model.cloth;
    const body = new CANNON.Body({ mass: cloth ? 0 : model.mass, position: new CANNON.Vec3(...model.position),
      linearDamping: .35, angularDamping: .4 });
    // Cloth props (the picnic blanket) are scenery, not props: a static collider
    // so tableware still rests on them, but no body to grab, pull, push or open
    // an action menu on. Interacting with the blanket froze the game in VR and
    // the slice does not want it interactive.
    if (cloth) {
      body.type = CANNON.Body.STATIC;
      body.mass = 0;
      body.updateMassProperties();
    }
    for (const { size, position } of model.shapes)
      body.addShape(new CANNON.Box(new CANNON.Vec3(...size.map(value => value / 2))), new CANNON.Vec3(...position));
    body.userData = { ...body.userData, cloth: Boolean(cloth) };
    world.addBody(body);
    // Every authored prop is placed at its settled rest height. Sleeping it
    // before the first step keeps the solver from nudging a fruit pile or a
    // bottle during the load frame.
    if (body.mass > 0) {
      body.velocity.setZero();
      body.angularVelocity.setZero();
      body.aabbNeedsUpdate = true;
      body.sleep();
    }
    tableProps.add(model.model);
    if (cloth) continue;
    props.push({ ...model, mesh: model.model, body, cloth, pull: 0,
      material: model.material ?? (cloth ? 'cloth' : 'wood'),
      breakSpeed: model.breakSpeed,
      grip_zones: model.grip_zones,
      graspCategory: model.graspCategory ?? null,
      audioId: model.audioId,
      edible: Boolean(model.edible),
      lids: model.lids ?? [],
      bottom: Math.min(...model.shapes.map(shape => shape.position[1] - shape.size[1] / 2)),
      size: new THREE.Box3().setFromObject(model.model).getSize(new THREE.Vector3()).toArray() });
  }
  // Stand produce, bottles, the loose lantern and the mushrooms use the same
  // dynamic prop pipeline as tableware: physics body, grip zones, material
  // and break speed. They are outside the architecture/furnishings roots, so
  // batching and transform freezing never touch them.
  for (const def of picnicPark?.props ?? []) {
    const mesh = new THREE.Group();
    mesh.name = def.id;
    mesh.add(def.mesh);
    mesh.position.fromArray(def.position);
    tableProps.add(mesh);
    const body = physicsBox(def.size, def.position, def.mass);
    // The table places them at their analytic rest height: start them asleep
    // so the solver never resolves a spawn overlap or nudges a bottle over.
    body.velocity.setZero();
    body.angularVelocity.setZero();
    body.aabbNeedsUpdate = true;
    body.sleep();
    props.push({ ...def, mesh, body, grip_zones: tabletopGripZones(def.id, def.size, { grip: def.grip }) });
  }
  // The dog-poop event's prop (T14): a real physics prop, hidden until the
  // event. It is pre-built and profiled like every picnic prop, but lives on a
  // marker id so the ImpactEvent's `objectKind` resolves to "poop".
  let poopProp = null;
  if (picnic) {
    const poop = buildParkPoop(THREE);
    const poopId = 'poop';
    const poopMesh = new THREE.Group();
    poopMesh.name = poopId;
    poopMesh.add(poop.mesh);
    const poopPosition = [0, poop.size[1] / 2 + .005, -3.2];
    poopMesh.position.fromArray(poopPosition);
    tableProps.add(poopMesh);
    const poopBody = physicsBox(poop.size, poopPosition, poop.mass);
    poopBody.velocity.setZero();
    poopBody.angularVelocity.setZero();
    poopBody.aabbNeedsUpdate = true;
    poopBody.sleep();
    poopProp = { id: poopId, kind: 'poop', mesh: poopMesh, position: poopPosition,
      size: poop.size, body: poopBody, material: 'cloth', graspCategory: 'pinch',
      grip_zones: tabletopGripZones(poopId, poop.size, { grip: 'pinch' }) };
    props.push(poopProp);
    poopMesh.visible = false;
  }
  // Resolve the interaction catalog for every authored/realtime prop, then give
  // the static furniture the same material vocabulary (so impact audio and
  // contact friction are consistent across the whole venue).
  const missingProfiles = [];
  for (const prop of props) {
    if (prop.profile) continue; // The chair compound is profiled when its rig is built.
    const profileId = prop.profileId ?? profileIdForSceneObject(prop.id);
    const profile = profileId ? profileRuntime.resolve(profileId) : null;
    if (!profile) {
      missingProfiles.push(prop.id);
      profileRuntime.noteMissing(prop.id);
      continue;
    }
    applyScenePropProfile(prop, profile, profileRuntime, { CANNON_NS: CANNON });
  }
  applyStaticSceneProfiles(world, profileRuntime);
  // Props at rest must be still and silent (prop-calm.mjs): trim colliders that
  // start inside a neighbour, keep food off the plate rims, sleep calm groups.
  const calmProps = props.filter(prop => prop.body && !prop.seatId && !prop.cloth &&
    prop.body.mass > 0 && prop.body.type === CANNON.Body.DYNAMIC);
  const heldOwner = new Map(calmProps.map(prop => [prop.body, prop]));
  const bucketProp = props.find(prop => prop.id === 'beer-bucket');
  const bottleProp = props.find(prop => prop.id === 'bar-bottle');
  const tableCalm = calmTableProps(world, calmProps.map(prop => ({
    body: prop.body,
    food: Boolean(prop.edible) || prop.profile?.category === 'food',
    plate: ['plate', 'support'].includes(prop.container?.kind)
  })), {
    isFree: body => !heldOwner.get(body)?.owner,
    // The bottle stands in the bucket: they must never fight over that overlap.
    ghostPairs: bucketProp && bottleProp ? [[bucketProp.body, bottleProp.body]] : []
  });
  if (missingProfiles.length)
    console.warn('Venue objects without an interaction profile:', missingProfiles);
  // The ice in the bar's bucket is dressing, not physics: its cubes are split off
  // the bucket mesh, ride in the bucket's group and are shoved aside by the bottle
  // (ice-bucket.mjs). The bottle's pose is read from its body, in bucket space.
  let iceBed = null;
  if (bucketProp && bottleProp) {
    const bucketNode = bucketProp.mesh.getObjectByName('Boteco_Balde_Gelo_01');
    const ice = bucketNode?.isMesh ? splitBucketIce(THREE, bucketNode) : null;
    if (ice) {
      const bucketBody = bucketProp.body, bottleBody = bottleProp.body;
      const inverse = new CANNON.Quaternion(), local = new CANNON.Quaternion(), relative = new CANNON.Vec3(), bottleUp = new CANNON.Vec3();
      const bottlePose = { bottom: { x: 0, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 }, length: .302 };
      const up = new CANNON.Vec3(0, 1, 0);
      iceBed = createIceBed(THREE, ice, () => {
        if (!bottleBody.world || bottleProp.broken || !bottleProp.mesh.visible) return null;
        bucketBody.quaternion.conjugate(inverse);
        bottleBody.position.vsub(bucketBody.position, relative);
        inverse.vmult(relative, relative);
        inverse.mult(bottleBody.quaternion, local);
        local.vmult(up, bottleUp);
        bottlePose.up.x = bottleUp.x; bottlePose.up.y = bottleUp.y; bottlePose.up.z = bottleUp.z;
        // The mesh is centred on the body: the bottom is half the length down the axis.
        bottlePose.bottom.x = relative.x - bottleUp.x * .151;
        bottlePose.bottom.y = relative.y - bottleUp.y * .151;
        bottlePose.bottom.z = relative.z - bottleUp.z * .151;
        return bottlePose;
      });
      iceBed.settle();
    }
  }
  const liquids = createSceneLiquids(THREE, tableProps, props, events);
  // Only tableware and the meal cast a shadow inside a date. The props are a
  // few dozen small meshes; the room itself merely receives.
  tableProps.traverse(node => {
    if (!node.isMesh) return;
    const material = node.material;
    if (Array.isArray(material) || !material || material.transparent) return;
    node.castShadow = true;
  });
  // Cache a visual oriented box for every table prop. It is measured from the
  // rendered geometry in body-local space once, so tracked fingertips can be
  // tested against the real object instead of the coarse physics box.
  function bodyShapes(body) {
    return body.shapes.map((shape, index) => {
      const half = shape.halfExtents;
      if (!half) return null;
      const offset = body.shapeOffsets[index];
      const rotation = body.shapeOrientations[index];
      return {
        size: [half.x * 2, half.y * 2, half.z * 2],
        position: [offset.x, offset.y, offset.z],
        rotation: [rotation.x, rotation.y, rotation.z, rotation.w]
      };
    }).filter(Boolean);
  }
  await breathe();
  for (const prop of props) {
    if (!prop.mesh || !prop.body) continue;
    const shapes = bodyShapes(prop.body);
    prop.grasp = createGraspProxy(prop.mesh, {
      position: prop.body.position, quaternion: prop.body.quaternion
    }, {
      id: prop.id,
      category: prop.graspCategory ?? null,
      shapes,
      gripZones: prop.grip_zones,
      hasHandle: Boolean(prop.grip_zones?.some(zone => zone.finger_pose === 'handle_hook'))
    });
    // The blanket's visual bounds include the fringe/knots that stand 5 cm
    // above the sheet, so its OBB used to swallow every plate, book and fruit
    // resting on it (grabNear always picked the blanket). Keep the cloth's
    // XZ pick area but flatten Y to the real physics sheet.
    if (prop.cloth) {
      const sheet = shapes.find(shape => shape.size[1] > 0);
      if (sheet) {
        prop.grasp.primary.center.y = sheet.position[1];
        prop.grasp.primary.half.y = sheet.size[1] / 2;
      }
    }
  }
  const propsById = Object.fromEntries(props.map(prop => [prop.id, prop]));
  const byBodyId = body => props.find(prop => prop.body === body)?.id ?? body?.userData?.staticProp ?? body?.userData?.sceneProfileId ?? (body?.mass ? 'dyn' : 'static');
  const heistBottle = propsById['bar-bottle'];
  const birdHeist = boteco && birdTemplate && heistBottle ? createBirdHeist(THREE, {
    template: birdTemplate, parent: people, world, bottleProp: heistBottle, borrow,
    choose: id => Boolean(voice?.choose?.(id)),
    openBeat: id => Boolean(voice?.openBeat?.(id)),
    haptic: (side, amount) => haptic(side, amount),
    audioCue: (...args) => audioCue(...args)
  }) : null;
  const musicAnchor = musicProfile?.anchor && group.getObjectByName(musicProfile.anchor);
  if (musicAnchor) music.setEmitter(musicAnchor.getWorldPosition(new THREE.Vector3()));
  if (bistroScene) {
    // The shared event systems still speak in cup/plate/menu terms.
    propsById.cup = propsById['cantina-lemonade-glass-1'] ?? propsById.cup;
    propsById.plate = propsById['cantina-spaghetti'] ?? propsById.plate;
  }
  const menuState = { page: 0, held: false };
  const menuProp = propsById.menu ?? null;
  const menuBook = menuProp?.mesh ?? null;
  const menuHome = menuProp ? new THREE.Vector3(...menuProp.position) : new THREE.Vector3();
  const menuReadPosition = new THREE.Vector3();
  const menuReadRotation = new THREE.Quaternion();
  const menuFlat = new THREE.Quaternion();
  const menuFacing = new THREE.Matrix4();
  const menuPageRotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
  const menuOrigin = new THREE.Vector3();
  const menuOriginRotation = new THREE.Quaternion();
  let menuProgress = 0;
  let menuReturning = false;
  let menuPhysical = false;
  let menuReading = false;
  let menuOpening = 0;
  let menuPickupHeight = 0;
  let menuHinge = null;
  let menuWidth = 0, menuThickness = 0, menuHeight = 0;
  let halfMenuWidth = 0, halfMenuThickness = 0, coverThickness = 0;
  const menuPages = [];
  if (menuProp) {
    menuHinge = new THREE.Group();
    menuBook.add(menuHinge);
    [menuWidth, menuThickness, menuHeight] = menuProp.size;
    halfMenuWidth = menuWidth / 2;
    halfMenuThickness = menuThickness / 2;
    coverThickness = menuThickness / 4;
    menuHinge.name = 'Menu cover hinge';
    menuHinge.position.set(-halfMenuWidth, halfMenuThickness - coverThickness, 0);
    const binding = mat(brand ? new THREE.Color(brand.base) : 0x582840);
    const paper = mat(0xe2cdbb);
    box([.008, menuThickness, menuHeight], [-halfMenuWidth + .004, 0, 0], binding, menuBook);
    box([menuWidth, coverThickness, menuHeight], [0, -halfMenuThickness + coverThickness / 2, 0], binding, menuBook);
    box([menuWidth - .012, menuThickness / 2, menuHeight - .018], [0, 0, 0], paper, menuBook);
    box([menuWidth, coverThickness, menuHeight], [-halfMenuWidth, -coverThickness / 2, 0], binding, menuHinge);
    await breathe();
    const cover = textPlane(THREE, menuWidth, menuHeight, 'Cardápio', 432, 620);
    cover.rotation.x = Math.PI / 2;
    cover.rotateZ(Math.PI);
    cover.position.set(-halfMenuWidth, -coverThickness - .0005, 0);
    const coverCanvas = cover.material.map.image;
    const coverInk = coverCanvas.getContext('2d');
    const { width: coverWidth, height: coverHeight } = coverCanvas;
    if (cardapioCover) {
      coverInk.drawImage(cardapioCover, 0, 0, coverWidth, coverHeight);
      coverInk.fillStyle = 'rgba(56, 24, 20, .72)'; coverInk.fillRect(0, 554, coverWidth, 66);
    } else {
      coverInk.fillStyle = brand?.base ?? '#582840'; coverInk.fillRect(0, 0, coverWidth, coverHeight);
      coverInk.strokeStyle = brand?.accent ?? '#c994a7';
      coverInk.lineWidth = 4; coverInk.strokeRect(16, 16, coverWidth - 32, coverHeight - 32);
      coverInk.textAlign = 'center';
      coverInk.fillStyle = '#fff1dc'; coverInk.font = '48px Georgia';
      coverInk.fillText('Cardápio', coverWidth / 2, 390);
      if (brand) drawVenueMark(coverInk, venue.id, coverWidth / 2, 230, 243);
    }
    coverInk.textAlign = 'center';
    coverInk.fillStyle = '#fff1dc'; coverInk.font = '28px Georgia';
    coverInk.fillText('Pegue para abrir', coverWidth / 2, 581);
    cover.material.map.needsUpdate = true;
    menuHinge.add(cover);
    for (const side of [-1, 1]) {
      const canvas = document.createElement('canvas');
      canvas.width = 512; canvas.height = 1024;
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 4;
      const page = new THREE.Mesh(new THREE.PlaneGeometry(menuWidth - .02, menuHeight - .024), new THREE.MeshBasicMaterial({
        map: texture, toneMapped: false
      }));
      page.name = side < 0 ? 'Menu left page' : 'Menu right page';
      page.rotation.x = -Math.PI / 2;
      page.position.set(side < 0 ? -halfMenuWidth : 0, side < 0 ? .0005 : halfMenuThickness - coverThickness + .0005, 0);
      (side < 0 ? menuHinge : menuBook).add(page);
      menuPages.push({ canvas, texture, page, side });
    }
  }
  function renderMenuPages() {
    if (!menuProp) return;
    const spread = menuCatalog.spreads[menuState.page];
    menuPages.forEach(({ canvas, texture, side }) => {
      const category = spread.categories[side < 0 ? 0 : 1];
      const items = menuCatalog.venues[venue.id].filter(item => item.category === category);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#f4eadc'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.strokeStyle = '#b77d91'; ctx.lineWidth = 8; ctx.strokeRect(18, 18, 476, 988);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#79445d'; ctx.font = '600 26px Georgia';
      ctx.fillText((brand?.name ?? 'Piquenique').toUpperCase(), 256, 86);
      ctx.fillStyle = '#38162d'; ctx.font = 'bold 52px Georgia';
      ctx.fillText(menuCatalog.categoryLabels[category].toUpperCase(), 256, 184);
      ctx.strokeStyle = '#c89bad'; ctx.lineWidth = 3; ctx.beginPath();
      ctx.moveTo(76, 218); ctx.lineTo(436, 218); ctx.stroke();
      let y = 315;
      function wrap(text, baseline, lineHeight) {
        let line = '';
        for (const word of text.split(' ')) {
          const next = line ? line + ' ' + word : word;
          if (line && ctx.measureText(next).width > 422) {
            ctx.fillText(line, 256, baseline, 422);
            baseline += lineHeight;
            line = word;
          } else line = next;
        }
        ctx.fillText(line, 256, baseline, 422);
        return baseline + lineHeight;
      }
      for (const item of items) {
        ctx.fillStyle = '#38162d'; ctx.font = 'bold 49px Georgia';
        const descriptionY = wrap(item.name, y, 62);
        ctx.fillStyle = '#634b53'; ctx.font = '34px Georgia';
        wrap(item.description, descriptionY + 10, 44);
        y += 272;
      }
      ctx.fillStyle = '#8b6b78'; ctx.font = 'italic 23px Georgia';
      const pageControl = isVr() ? 'deslize para folhear' : 'PgUp / PgDn';
      ctx.fillText(`${menuState.page + 1} / ${menuCatalog.spreads.length} · ${pageControl}`, 256, 930);
      ctx.fillStyle = '#79445d'; ctx.font = 'bold 22px Georgia';
      ctx.fillText('DIGA O NOME DO ITEM', 256, 974);
      texture.needsUpdate = true;
    });
  }
  function setMenuOpening(opening) {
    menuOpening = opening;
    if (!menuHinge) return;
    menuHinge.rotation.z = -Math.PI * (1 - opening);
    // Keep the inner pages out of the closed stack, where the cover and page
    // planes are separated by less than the depth buffer can reliably show.
    for (const { page } of menuPages) page.visible = opening > .03;
  }
  setMenuOpening(0);
  renderMenuPages();
  function turnMenuPage(direction) {
    if (!menuProp || !menuState.held || menuOpening < .80) return false;
    menuState.page = (menuState.page + direction + menuCatalog.spreads.length) % menuCatalog.spreads.length;
    renderMenuPages();
    audioCue('menu_page', menuBook.position, { objectId: 'menu' });
    return true;
  }

  function presentMenu() {
    if (!menuProp) return;
    const eye = viewerPosition?.() ?? camera.getWorldPosition(new THREE.Vector3());
    const forward = viewerDirection?.() ?? camera.getWorldDirection(new THREE.Vector3());
    forward.y = THREE.MathUtils.clamp(forward.y, -.28, .18);
    forward.normalize();
    menuOrigin.copy(menuProp.body.position);
    menuOriginRotation.copy(menuProp.body.quaternion);
    menuReadPosition.copy(eye).addScaledVector(forward, .52);
    menuReadPosition.y -= .25;
    menuFacing.lookAt(eye, menuReadPosition, new THREE.Vector3(0, 1, 0));
    menuReadRotation.setFromRotationMatrix(menuFacing).multiply(menuPageRotation);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(menuReadRotation);
    menuReadPosition.addScaledVector(right, halfMenuWidth * 1.4);
    menuReturning = false;
  }

  function animateMenu(dt) {
    if (!menuProp) return;
    if (menuPhysical || (!menuState.held && !menuReturning && menuOpening > 0)) {
      const eye = viewerPosition?.() ?? camera.getWorldPosition(menuReadPosition);
      const forward = viewerDirection?.() ?? camera.getWorldDirection(menuOrigin);
      menuReading = menuState.held && menuInReadingRange(eye, forward, menuBook.position, menuPickupHeight, menuReading);
      setMenuOpening(THREE.MathUtils.clamp(menuOpening + (menuReading ? 1 : -1) * dt / .24, 0, 1));
      return;
    }
    if (!menuState.held && !menuReturning) return;
    const direction = menuState.held ? 1 : -1;
    menuProgress = THREE.MathUtils.clamp(menuProgress + direction * dt / .72, 0, 1);
    const lift = THREE.MathUtils.smoothstep(menuProgress, 0, 1);
    const opening = THREE.MathUtils.smoothstep(menuProgress, .30, .91);
    const start = menuReturning ? menuHome : menuOrigin;
    menuBook.position.copy(start).lerp(menuReadPosition, lift);
    menuBook.position.y += .10 * Math.sin(Math.PI * lift);
    menuBook.quaternion.copy(menuReturning ? menuProp.homeQuaternion ?? menuFlat : menuOriginRotation)
      .slerp(menuReadRotation, lift);
    setMenuOpening(opening);
    menuBook.scale.setScalar(1 + .40 * opening);
    menuProp.body.position.copy(menuBook.position);
    menuProp.body.quaternion.copy(menuBook.quaternion);
    menuProp.body.aabbNeedsUpdate = true;
    if (menuReturning && menuProgress === 0) {
      menuReturning = false;
      releaseDynamic(menuProp.body);
      resetProp(menuProp);
    }
  }
  // Slots 4 and 5 are the counter attendant and the table server (venue-cast.mjs).
  // Every character in a date is a teammate-authored model. The date (index 0)
  // is the persona's model; extras, staff and the event visitor come from the
  // venue's own cast, never reusing a staff model in another venue or a model
  // twice in one scene. The picnic has no server actor (no slot 5).
  const castKey = venue.sceneVariant ?? venue.id;
  const venueCast = venueCastFor(castKey);
  const characterNames = actorKeysForVenue(castKey);
  characterNames[0] = DATE_CHARACTER_MODELS[persona.id]?.toLowerCase() ?? persona.id;
  const visitorModel = venueCast.visitor ?? 'kenji';
  const modelledFaces = new Set(['cowgirl', 'roxo', 'topete']);
  const names = Object.fromEntries(['Bia', 'Cowgirl', 'Roxo', 'Topete', 'Tiago', 'BiaWaitress',
    'Kenji', 'Yuki', 'BarGuest', 'BarBlond', 'ParkRedhead', 'ParkCap'].map(name => [name.toLowerCase(), name]));
  const loaded = await Promise.all([...characterNames, visitorModel].map(key => loadCharacter(load, 'Characters/' + names[key] + '.glb')));
  // The teammate characters have modelled eyes/lips, so they get no overlay:
  // createModelledFaceRig blinks and opens their own sculpted features.
  // Isa's Cantina chairs: the woven pad's top, from its gameplay collider.
  const bistroPad = bistroScene?.layout.colliders.find(collider => collider.type === 'chair-pad');
  const bistroPadTop = bistroPad ? bistroPad.position[1] + bistroPad.size[1] / 2 : null;
  const makeActor = async ({ scene, animations }, index, key = characterNames[index] ?? visitorModel) => {
    const actor = new THREE.Group();
    actor.name = 'Venue actor ' + index;
    placeCharacter(actor, scene);
    scene.traverse(item => { if (item.isMesh || item.isSkinnedMesh) item.castShadow = true; });
    people.add(actor);
    const mixer = new THREE.AnimationMixer(scene);
    const clips = {};
    // Idle/Walk drive locomotion; Talk is the ambient chatting-pair loop.
    for (const [key, suffix] of [['walk','Walk'], ['idle','Idle'], ['talk','Talk']]) {
      const clip = animations.find(clip => clip.name.split('|').at(-1) === suffix);
      if (clip) clips[key] = mixer.clipAction(clip);
    }
    const bones = Object.fromEntries(collectBones(scene).map(bone => [bone.name.replaceAll(/[^a-zA-Z0-9]/g, ''), bone]));
    const seat = authoredFurnitureScene ? { seatTop: seats.date_seat.padTop } : bistroPadTop ? { seatTop: bistroPadTop } :
      picnic && index === 0 ? { seatTop: .16, floorSeat: true } : undefined;
    // Animatable face, driven by the shared 18-parameter contract: an overlay
    // on the Head bone, the authored Face* bones of Isa's sculpts, or the
    // modelled features of the teammate characters. Each idles/blinks locally
    // until the lip-sync engine writes params.
    const characterKey = key;
    // Rest arm length for the reach planner (shoulder -> elbow -> wrist),
    // measured per side because some casts have asymmetric rig arms.
    const armReachBySide = {};
    actor.updateMatrixWorld(true);
    for (const side of ['L', 'R']) {
      const upper = bones['UpperArm' + side], lower = bones['LowerArm' + side], wrist = bones['Wrist' + side];
      if (!upper || !lower || !wrist) continue;
      const shoulderPoint = upper.getWorldPosition(new THREE.Vector3());
      const elbowPoint = lower.getWorldPosition(new THREE.Vector3());
      const wristPoint = wrist.getWorldPosition(new THREE.Vector3());
      const measured = shoulderPoint.distanceTo(elbowPoint) + elbowPoint.distanceTo(wristPoint);
      if (Number.isFinite(measured) && measured > .15 && measured < .6) armReachBySide[side] = measured;
    }
    const armReach = armReachBySide[servingSide] ?? armReachBySide.R ?? armReachBySide.L ?? .34;
    // Upright shoulder joint height (actor-local) for the serving reach
    // planner; measured from the bind pose before any clip/lean is applied.
    const shoulderLocal = {};
    for (const side of ['L', 'R']) {
      const shoulderBone = bones['UpperArm' + side];
      if (!shoulderBone) continue;
      actor.updateMatrixWorld(true);
      const point = shoulderBone.getWorldPosition(new THREE.Vector3());
      shoulderLocal[side] = [point.x - actor.position.x, point.y - actor.position.y, point.z - actor.position.z];
    }
    // One Skeleton per bone set instead of one per piece (skeleton-share.mjs),
    // then one skinned draw call per character with the material colours baked
    // into the vertices (character-merge.mjs). The face rig addresses the head
    // skin by region instead of by material name.
    shareSkeletons(scene);
    await breathe();
    mergeCharacterSkins(THREE, scene, { name: `${characterKey} merged` });
    await breathe();
    // Roxo (caio) is the only date with a disgust action (the park dog event):
    // only his rig turns `sneer` into the moustache/squint/brow sneer.
    const face = modelledFaces.has(characterKey) ? createModelledFaceRig(THREE, scene,
      { disgustDetail: characterKey === 'roxo' && index === 0 }) : createFaceRig(THREE, scene, {
      persona: characterKey.toLowerCase()
    });
    face.set(NEUTRAL_FACE_PARAMS);
    return { actor, mixer, clips, bones, face, isWaiter: index === 5, armReach, armReachBySide, shoulderLocal, bodyRadius: index === 5 ? .06 : undefined, arriveRadius: index === 5 ? .015 : undefined,
      serveSide: index === 5 ? servingSide : undefined,
      seatPose: createSeatPose(THREE, actor, bones, seat),
      characterKey, animations, scene,
      walkSpeed: authoredWalkSpeed(characterKey),
      // Date and waiter every frame; extras at 30 Hz to halve mixer + seat IK.
      animationInterval: index === 0 || index === 5 ? 0 : 1 / 30,
      animation: createNpcAnimation(THREE, actor, bones) };
  };
  if (parkDog) {
    parkDog.actor.traverse(node => { if (node.isMesh) borrow(node); });
    parkDog.update(0);
    people.add(parkDog.actor);
  }
  const actors = [];
  for (let index = 0; index < characterNames.length; index++) {
    await breathe();
    actors.push(await makeActor(loaded[index], index));
  }
  if (actors[5]) actors[5].actor.position.fromArray(routes.serviceHome);
  await breathe();
  const eventVisitor = await makeActor(loaded.at(-1), characterNames.length);
  eventVisitor.actor.name = 'Event visitor for ' + persona.id;
  eventVisitor.actor.visible = false;
  await breathe();
  // Park joggers: two distant extras built from models the picnic cast does
  // not otherwise show (venue-cast.mjs), never duplicating a cast member.
  // The cyclist is intentionally omitted: the repo ships only bike-rack.glb,
  // no license-safe bicycle model, and a primitive bike plus a seated pedal
  // rig is out of scope for this pass (see the T13 report).
  const extras = [];
  if (picnic) {
    const joggerKeys = VENUE_JOGGERS.picnic ?? ['kenji', 'yuki'];
    const specs = [
      { key: joggerKeys[0], lane: parkJoggerLanes[0], angle: 0 },
      // Second jogger uses the foreground lawn circuit so the seated player
      // actually sees a runner (VISUAL-QA §7); the track lane stays authored
      // for the first jogger.
      { key: joggerKeys[1], circuit: parkJoggerCircuit, distance: 0 }
    ];
    const loadedExtras = await Promise.all(specs.map(spec =>
      loadCharacter(load, 'Characters/' + names[spec.key] + '.glb')));
    for (const [index, spec] of specs.entries()) {
      await breathe();
      const jogger = await makeActor(loadedExtras[index], characterNames.length + 1 + index, spec.key);
      jogger.actor.name = 'Park jogger ' + (index + 1);
      jogger.jogger = spec.circuit
        ? { circuit: spec.circuit, distance: spec.distance }
        : { lane: spec.lane, angle: spec.angle };
      jogger.routeSpeed = 3;
      jogger.clipTimeScale = 1.8;
      extras.push(jogger);
    }
  }
  const movingActors = [...actors, eventVisitor, ...extras];
  // Hook for the lip-sync engine / orchestration: faces.get('bia') etc.
  const faces = new Map();
  for (let index = 0; index < actors.length; index++) faces.set(characterNames[index], actors[index].face);
  faces.set('visitor', eventVisitor.face);
  // The dog walker starts on its lane near the picnic, with the dalmatian
  // snapped one leash-length behind. Slot 3 (ParkCap) leads the dog.
  if (picnic) {
    actors[3].routeSpeed = parkDogWalkSpeed;
    actors[3].actor.position.fromArray(routePointAt(parkDogWalkRoute, parkDogWalkStart));
    parkDog?.attachOwner(actors[3], people);
  }
  const npcSolids = solids.filter(({ size, position }) =>
    position[1] + size[1] / 2 > .30 && (!authoredFurnitureScene || position[1] - size[1] / 2 < 1.65));
  if (!picnic) {
    for (const seat of [seats.spare_1, seats.spare_2]) {
      const [x, , z] = seat.position;
      npcSolids.push({ position: [x,.45,z], size: [.49,.9,.51] });
    }
  } else {
    // The authored trunks, benches, bins, lamps and rocks are the real
    // obstacles; feed their fitted colliders to the pedestrian stepper.
    npcSolids.push(...parkNavigationObstacles(picnicPark?.colliders ?? []));
  }
  const date = actors[0];
  const dateHead = date.bones.Head;
  const headModelBounds = new THREE.Box3();
  if (dateHead) {
    // Measure the rendered head and hair once in the standing pose. Cache
    // the envelope in head space so it follows each model's seated pose.
    date.actor.updateWorldMatrix(true, false);
    date.actor.updateMatrixWorld(true);
    const headBones = new Set();
    dateHead.traverse(bone => headBones.add(bone));
    const inverseHead = dateHead.matrixWorld.clone().invert();
    const vertex = new THREE.Vector3();
    date.actor.traverse(mesh => {
      if (!mesh.isMesh || !mesh.geometry.attributes.position) return;
      const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
      if (!mesh.isSkinnedMesh || !skinIndex || !skinWeight) return;
      const headJoints = mesh.skeleton.bones.map(bone => headBones.has(bone));
      for (let i = 0; i < position.count; i++) {
        let headWeight = 0;
        for (let joint = 0; joint < 4; joint++) {
          if (headJoints[skinIndex.getComponent(i, joint)]) headWeight += skinWeight.getComponent(i, joint);
        }
        if (headWeight < .5) continue;
        mesh.getVertexPosition(i, vertex).applyMatrix4(mesh.matrixWorld).applyMatrix4(inverseHead);
        headModelBounds.expandByPoint(vertex);
      }
    });
  }
  const physicalScene = createPhysicalScene(THREE, { parent: tableProps, camera, date, props: propsById,
    venueId: venue.id, audio: audioCue, isVr, surfaceHeight,
    complete: (id, mechanical) => voice.physical(id, mechanical) });
  let hitReactions = null;
  let hitVfx = null;
  const npcPhysics = createNpcPhysicalSystem(THREE, {
    world, group, debugGroup: group, actors: [...actors, eventVisitor], date, props,
    profile: persona.id,
    onHaptic: haptic, onSocial: (action, speed, side, event) => {
      // A dog-poop hit is a gross-out, not a fight: it skips the pain face /
      // redness / flinch so the disgust reaction (clip recoil + face) reads
      // cleanly. The director's react() sees objectKind "poop" and leaves.
      if (!(picnic && event?.objectKind === 'poop')) hitReactions?.impact(event);
      return react(action, speed, side, event);
    },
    viewerPosition, audio: audioCue,
    onRagdollSound: (character, { kind, point, speed }) => {
      const at = new THREE.Vector3(point.x ?? point[0] ?? 0, point.y ?? point[1] ?? 0,
        point.z ?? point[2] ?? 0);
      audioCue(kind === 'fall' ? 'ragdoll_fall' : 'ragdoll_recovery', at, { speed });
    },
    debug: typeof location !== 'undefined' && /ragdoll/i.test(
      new URLSearchParams(location.search).get('debug') ?? '')
  });
  // The date's ActionController (action-controller.mjs). Every venue routes the
  // date's gestures through it; the park slice additionally gets catalog clips
  // (upper-body masked over the floor-sit IK), the head look-at, emotion faces
  // and spontaneous idle actions. Elsewhere it draws the same procedural
  // gestures the old if/else chain did.
  const dateActionsEnhanced = picnic;
  // The park date is standing once his authored stand-up is through
  // (departure-timeline.mjs): a knockdown then gets the standing get-up.
  const dateStoodUp = () => Boolean(current?.departure?.floorSeat && current.departureAt != null &&
    current.time - current.departureAt >= current.departure.standUpEnd);
  const datePosture = () => date.seatPose && current && ['seating', 'dialogue', 'ending', 'completed']
    .includes(current.session.phase) && !dateStoodUp() ? 'seated' : 'standing';
  let dateConversation = 'idle';
  let prevNpcSpeaking = false;
  const dateActions = createActionController({
    THREE, animation: date.animation, bones: date.bones, actor: date.actor, mixer: date.mixer,
    animations: loaded[0].animations, clips: dateActionsEnhanced, headLook: dateActionsEnhanced,
    posture: () => datePosture(),
    ragdollState: () => {
      const rig = npcPhysics.rigFor(date);
      return rig ? rig.downed ? 'downed' : rig.state : null;
    },
    conversation: () => dateConversation
  });
  // Hit feedback visuals (T6a) and the reaction state machine (T5). The
  // machine only decides; every visible effect below is routed through the
  // ActionController (clips + faces) and the hit-vfx module.
  hitVfx = createHitVfx(THREE, { scene: group, actor: date.actor, bones: date.bones, camera });
  const torsoUp = new THREE.Vector3(0, 1, 0);
  const torsoForward = new THREE.Vector3();
  const torsoQuat = new THREE.Quaternion();
  hitReactions = createHitReactions({
    now: () => renderedTime,
    ragdollState: () => {
      const rig = npcPhysics.rigFor(date);
      return rig ? rig.downed ? 'downed' : rig.state : null;
    },
    torsoFrontUp: () => {
      // Dot of the torso's forward (+Z) with world up (+Y): >0 lying on the back.
      if (date.bones.Chest) {
        date.bones.Chest.getWorldQuaternion(torsoQuat);
        torsoForward.set(0, 0, 1).applyQuaternion(torsoQuat);
        return torsoForward.dot(torsoUp);
      }
      return 1;
    },
    // A held knockdown (not setState: that marks the rig diagnostic and it
    // never hands back to animation). The machine releases it at the get-up.
    onRagdoll: () => npcPhysics.knockDown(date),
    onRelease: () => npcPhysics.releaseKnockdown(date),
    onPain: severity => dateActions.play('pain', { source: 'reaction', at: renderedTime }),
    onDizzy: level => {
      hitVfx.dizzy(true, level);
      dateActions.play('dizzy', { source: 'reaction', at: renderedTime });
    },
    posture: datePosture,
    onStandDizzy: (level, clip) => {
      hitVfx.dizzy(true, level);
      dateActions.play('dizzy', { source: 'reaction', at: renderedTime, clip });
    },
    onX: on => hitVfx.xEyes(on),
    onRedness: (region, strength) => hitVfx.redness(region, strength, 2.6),
    onPuff: point => hitVfx.puff(point),
    onGetUp: clipName => {
      // The floor-seated date sits back up from the ragdoll pose onto the
      // cushion (seated-recovery.mjs); the standing GetUp clips only hold the
      // reaction slot and the face at zero weight. Standing dates keep them.
      const seatedGetUp = datePosture() === 'seated' &&
        seatedRecovery.start(npcPhysics.rigFor(date)?.entries?.map(entry => entry.bone));
      dateActions.play('get_up', { source: 'reaction', at: renderedTime, clip: clipName,
        amount: seatedGetUp ? 0 : 1 });
    }
  });
  // The cushion date's departure on Roxo's authored clips (floor-departure.mjs);
  // null elsewhere, or if the model lacks Stand_Up_From_Floor.
  const dateDeparture = picnic && date.seatPose ? createFloorDeparture(THREE, { mixer: date.mixer,
    animations: loaded[0].animations, bones: date.bones, actor: date.actor }) : null;
  // { at: departureAt, route: exit route once the walk started }
  let departureState = null;
  const seatedRecovery = createSeatedRecovery(THREE, { actor: date.actor, bones: date.bones,
    playerHead: () => playerPosition, physicsOwned: () => Boolean(npcPhysics.rigFor(date)) });
  dateActions.setHitLayer(ctx => hitReactions.hitLayer(ctx));
  await breathe();
  let candyGlimpseAllowed = true;
  // Easter egg: the secret Pitizinha replaces the candy effects with the trip
  // (sober start, then the mushroom mountain). Every other candy is unchanged.
  const tripDateSeat = new THREE.Vector3(...seats.date_seat.position);
  const pitizinhaTrip = candy === TRIP_DRUG ? createPitizinhaTrip(THREE, {
    group, scene: venueRenderScene, camera, perspectiveCamera, date, persona, picnic,
    tableCenter: playerPoint.clone().add(tripDateSeat).multiplyScalar(.5),
    playerSeat: playerPoint.clone(), dateSeat: tripDateSeat, surfaceHeight,
    keep: [interfaces], reduced: reducedEffects, audioContext, music
  }) : null;
  // QA: `&trip=SECONDS` jumps the trip clock (e.g. &trip=140 lands on the mountain).
  const tripSkip = typeof location !== 'undefined' ? Number(new URLSearchParams(location.search).get('trip')) : NaN;
  if (pitizinhaTrip && Number.isFinite(tripSkip) && tripSkip > 0) pitizinhaTrip.skipTo(tripSkip);
  const candyEffects = pitizinhaTrip ?? createCandyEffects(THREE, { group, camera, actors, date, candy,
    reduced: reducedEffects(), canGlimpse: () => candyGlimpseAllowed });
  let interactionMenu = 'root';
  let interactionCategory = null;
  // Animated every tick, so they live outside the frozen/batched architecture.
  const dateDrink = cylinder([.035,.072,.035], [0,-4,0], ceramic, tableProps);
  dateDrink.visible = false;
  // Hand-held phone for the `check_phone` action: the authored clip brings the
  // hands up to the chest/face, and this small slab gives them something to
  // look at instead of reading as a face-palm.
  const datePhone = new THREE.Group();
  datePhone.name = 'Date phone';
  datePhone.visible = false;
  tableProps.add(datePhone);
  const datePhoneBody = new THREE.Mesh(new THREE.BoxGeometry(.068, .132, .010),
    new THREE.MeshStandardMaterial({ color: 0x211d2c, roughness: .42 }));
  datePhoneBody.castShadow = true;
  const datePhoneScreen = new THREE.Mesh(new THREE.PlaneGeometry(.058, .108),
    new THREE.MeshBasicMaterial({ color: 0xc5e8ff, toneMapped: false }));
  datePhoneScreen.position.z = .0056;
  datePhone.add(datePhoneBody, datePhoneScreen);
  datePhone.userData.screen = datePhoneScreen;
  const datePhonePalm = new THREE.Vector3();
  const datePhoneHead = new THREE.Vector3();
  const glass = new THREE.MeshBasicMaterial({ color: 0x45a8e6, transparent: true, opacity: .9, toneMapped: false });
  const splash = Array.from({ length: 7 }, () => sphere([.03,.009,.021], [0,0,0], glass, tableProps));
  const trayRig = actors[5] ? objectGroup(THREE, actors[5].actor, 'Service tray on left hand') : new THREE.Group();
  if (actors[5]) cylinder([.176, .022, .176], [0, 0, 0], brass, trayRig);
  const trayMount = actors[5] ? objectGroup(THREE, trayRig, 'Pedido na bandeja') : new THREE.Group();
  const skinnedVertexCache = new WeakMap();
  const skinnedQAProbe = new THREE.Vector3();
  trayMount.position.y = .012;
  trayRig.visible = false;
  const carryWrist = new THREE.Vector3();
  const itemStart = new THREE.Vector3();
  const surfaceTarget = new THREE.Vector3();
  const handTarget = new THREE.Vector3();
  const deliveryHand = new THREE.Vector3();
  const palmOffset = new THREE.Vector3();
  const handDirection = new THREE.Vector3();
  const waiterPropPos = new THREE.Vector3();
  const waiterWristOffset = new THREE.Vector3();
  const waiterCarryOffset = new THREE.Vector3();
  const waiterHandDir = new THREE.Vector3();
  const waiterIdentity = new THREE.Quaternion();
  const serveScratchV2 = new THREE.Vector2();
  const trayWorldScratch = new THREE.Vector3();
  const trayLocalScratch = new THREE.Vector3();
  const trayHandScratch = new THREE.Vector3();
  const menuItems = menuCatalog.venues[venue.id];
  // Wrong-order event: the waiter carries and sets down a real existing
  // interactable prop (see updateWrongDish / waiter-serve.mjs), never a
  // decorative dish copy.
  // Water spill puddle, growing from zero at the spill point (no pop-in).
  const waterPuddle = new THREE.Mesh(new THREE.CircleGeometry(.16, 24), new THREE.MeshBasicMaterial({
    color: 0x59b4e8, transparent: true, opacity: .55, depthWrite: false, toneMapped: false
  }));
  waterPuddle.name = 'water-spill-puddle';
  waterPuddle.rotation.x = -Math.PI / 2;
  waterPuddle.position.y = surfaceHeight + .004;
  waterPuddle.visible = false;
  tableProps.add(waterPuddle);

  const panel = new THREE.Group();
  panel.name = 'venue-event-choices';
  interfaces.add(panel);
  // HUD anchor: children keep the peripheral layout in anchor-local space.
  // In VR the anchor lazily eases after the head (deadzone + damping) instead
  // of rigidly head-locking, so peripheral elements can be glanced at.
  const hudRoot = new THREE.Group();
  hudRoot.name = 'Date HUD anchor';
  hudRoot.visible = false;
  (camera ?? interfaces).add(hudRoot);
  const vrPauseHint = camera?.getObjectByName?.('VR pause hint');
  if (vrPauseHint && vrPauseHint.parent !== hudRoot) hudRoot.add(vrPauseHint);
  const captionRig = new THREE.Group();
  captionRig.name = 'venue-cinematic-caption';
  hudRoot.add(captionRig);
  captionRig.position.set(0, CAPTION_UI.offsetY, -CAPTION_UI.distance);
  const panelSurface = textPlane(THREE, 1.30, .27, '', 1300, 270, { kind: 'surface', hud: true });
  applyUiLayer(panelSurface, UI_LAYER.hudPanel);
  panelSurface.position.z = -.01;
  captionRig.add(panelSurface);
  const heading = textPlane(THREE, CAPTION_UI.width, CAPTION_UI.height,
    '', CAPTION_UI.canvasWidth, CAPTION_UI.canvasHeight, { kind: 'caption', hud: true });
  heading.position.z = .012;
  heading.userData.action = () => replaySpeech();
  captionRig.add(heading);
  const speakerTab = textPlane(THREE, .40, .082, persona.id.toUpperCase(), 720, 166,
    { kind: 'speaker-tab', hud: true });
  speakerTab.position.set(-.43, .20, .025);
  captionRig.add(speakerTab);
  await breathe();
  const cards = new Map();
  function makeCard(key) {
    const card = new THREE.Group();
    card.name = 'venue-interaction-' + key;
    const background = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, depthTest: false,
      side: THREE.DoubleSide, toneMapped: false
    }));
    applyUiLayer(background, UI_LAYER.worldCard);
    const label = textPlane(THREE, .82, INTERACTION_STYLE.cardHeight, '', 1000, 260, { kind: 'arc-label' });
    applyUiLayer(label, UI_LAYER.worldCardText);
    label.position.z = .002;
    card.add(background, label);
    card.userData = { key, background, label, action: null, target: new THREE.Vector3(),
      opacity: 0, entering: true, width: 0, focused: false, flashUntil: 0 };
    background.userData.card = card;
    label.userData.card = card;
    panel.add(card);
    cards.set(key, card);
    return card;
  }
  function drawCard(card, width) {
    const { background, label } = card.userData;
    const corners = cardCorners(card.userData.key, width);
    const textureWidth = width + .10;
    const textureHeight = INTERACTION_STYLE.cardHeight + .08;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(corners.flatMap(([x, y]) => [x, y, 0]), 3));
    geometry.setIndex([0, 2, 1, 0, 3, 2]);
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(corners.flatMap(([x, y]) => [
      x / textureWidth + .5, y / textureHeight + .5
    ]), 2));
    geometry.computeVertexNormals();
    background.geometry.dispose();
    background.geometry = geometry;
    const canvas = document.createElement('canvas');
    canvas.width = 1024; canvas.height = 320;
    const ctx = canvas.getContext('2d');
    const sx = x => (x / textureWidth + .5) * canvas.width;
    const sy = y => (.5 - y / textureHeight) * canvas.height;
    ctx.beginPath();
    corners.forEach(([x, y], i) => i ? ctx.lineTo(sx(x), sy(y)) : ctx.moveTo(sx(x), sy(y)));
    ctx.closePath();
    ctx.fillStyle = card.userData.focused || card.userData.selected ? '#51203F' :
      card.userData.event ? '#5A2146' : INTERACTION_STYLE.fill;
    ctx.fill();
    ctx.lineWidth = card.userData.focused || card.userData.selected ? 8 : card.userData.event ? 7 : 5;
    ctx.strokeStyle = card.userData.focused || card.userData.selected ? INTERACTION_STYLE.text :
      card.userData.event ? INTERACTION_STYLE.highlight : INTERACTION_STYLE.outline;
    ctx.stroke();
    const marker = card.userData.focused || card.userData.selected ? 14 : 11;
    ctx.fillStyle = card.userData.focused || card.userData.selected ? INTERACTION_STYLE.text : INTERACTION_STYLE.outline;
    corners.forEach(([x, y]) => ctx.fillRect(sx(x) - marker / 2, sy(y) - marker / 2, marker, marker));
    if (card.userData.event) {
      ctx.fillStyle = INTERACTION_STYLE.highlight;
      ctx.fillRect(sx(corners[0][0]) + 18, sy(corners[0][1]) + 10, 47, 5);
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    background.material.map?.dispose();
    background.material.map = texture;
    background.material.needsUpdate = true;
    label.geometry.dispose();
    label.geometry = new THREE.PlaneGeometry(width - .04, INTERACTION_STYLE.cardHeight);
    label.userData.resizeTexture(Math.round((width - .04) / INTERACTION_STYLE.cardHeight * 260), 260);
    label.userData.draw(card.userData.text ?? '');
    card.userData.width = width;
  }
  const playerCaption = textPlane(THREE, 1.18, .155, '', 1400, 184, { kind: 'player-caption', hud: true });
  playerCaption.position.set(0, -.264, .012);
  playerCaption.visible = false;
  captionRig.add(playerCaption);
  let lastTranscript = '', transcriptLines = [], transcriptStart = 0, transcriptPage = -1;
  const status = textPlane(THREE, 1.05, .062, '', 1400, 92, { kind: 'status', hud: true });
  status.position.set(0, -.235, .02);
  captionRig.add(status);
  const orderHud = textPlane(THREE, 1.03, .072, '', 1545, 108, { kind: 'order-status', hud: true });
  const orderPlacement = peripheralPlacement({ az: 0, el: DATE_HUD.peripheral.toastEl });
  orderHud.position.set(orderPlacement.x, orderPlacement.y, orderPlacement.z);
  orderHud.visible = false;
  hudRoot.add(orderHud);
  const micMeter = textPlane(THREE, .62, .11, '', 620, 110, { kind: 'mic-meter', hud: true });
  micMeter.position.set(.38, .238, .028);
  micMeter.userData.action = () => voice.toggleMute();
  captionRig.add(micMeter);
  const micIcon = createMicIcon(THREE);
  micIcon.position.set(-.254, .003, .028);
  micMeter.add(micIcon);
  let lastMicKey = '';
  let micClock = 0;
  let lastOrderHint;
  const optionCenter = new THREE.Vector3();
  const hudAnchorPosition = new THREE.Vector3();
  const hudAnchorQuaternion = new THREE.Quaternion();
  const hudViewerPosition = new THREE.Vector3();
  const hudViewerQuaternion = new THREE.Quaternion();
  const hudParentPosition = new THREE.Vector3();
  const hudParentQuaternion = new THREE.Quaternion();
  const hudParentInverseQuaternion = new THREE.Quaternion();
  const HUD_DEADZONE_DEG = 3;
  const HUD_POSITION_DEADZONE = .035;
  let hudAnchorReady = false;
  const cameraWorldPosition = new THREE.Vector3();
  const cameraWorldQuaternion = new THREE.Quaternion();
  const panelWorldQuaternion = new THREE.Quaternion();
  const panelInverseQuaternion = new THREE.Quaternion();
  const cardTiltQuaternion = new THREE.Quaternion();
  const cardTargetWorld = new THREE.Vector3();
  const cardZAxis = new THREE.Vector3(0, 0, 1);
  const qteFocusPoint = new THREE.Vector3();
  const qteSourcePoint = new THREE.Vector3();
  const qteMenuCenter = new THREE.Vector3();
  const qteMenuRight = new THREE.Vector3();
  const qteMenuFacing = new THREE.Vector3();
  const skillMenuCenter = new THREE.Vector3();
  const skillMenuRight = new THREE.Vector3();
  const skillMenuFacing = new THREE.Vector3();
  const playerPosition = new THREE.Vector3();
  const cardWorldPosition = new THREE.Vector3();
  function keepCardClear(card) {
    const { width } = card.userData;
    const radius = Math.hypot(width / 2 + .04, INTERACTION_STYLE.cardHeight / 2 + .02) * card.scale.x;
    panel.localToWorld(cardWorldPosition.copy(card.position));
    clampViewDistance(cardWorldPosition, playerPosition, UI_VIEW.minDistance + radius);
    card.position.copy(panel.worldToLocal(cardWorldPosition));
  }
  const dateRight = new THREE.Vector3();
  const dateForward = new THREE.Vector3();
  const gazeVector = new THREE.Vector3();
  const worldUp = new THREE.Vector3(0, 1, 0);
  let gazeVisible = true;
  let gazeAwayFor = 0;
  let menuPresence = 1;
  const objectiveHolds = new Set();
  let knownObjectives = null, objectiveNotice = '', objectiveNoticeUntil = 0;
  const feelingBars = createFeelingBars(THREE);
  hudRoot.add(feelingBars);
  feelingBars.visible = false;
  const currentHeadBounds = new THREE.Box3();
  const objectiveHud = createObjectiveHud(THREE);
  objectiveHud.name = 'Objectives HUD';
  hudRoot.add(objectiveHud);
  objectiveHud.position.set(0, 0, -DATE_HUD.objectivesDepth);
  objectiveHud.visible = false;
  objectiveHud.renderOrder = 10100;
  objectiveHud.scale.setScalar(DATE_HUD.objectivesScale);
  const timerHud = createDateTimerHud(THREE);
  timerHud.name = 'Date timer';
  timerHud.scale.setScalar(DATE_HUD.timerScale);
  const notebookHint = createNotebookHint(THREE);
  notebookHint.name = 'Notebook hint';
  const objectiveToast = createObjectiveToast(THREE);
  objectiveToast.visible = false;
  const requirementHud = createRequirementHud(THREE);
  requirementHud.name = 'Requirement notice';
  requirementHud.visible = false;
  hudRoot.add(timerHud, notebookHint, objectiveToast, requirementHud);
  const relationshipToast = createRelationshipToast(THREE);
  relationshipToast.name = 'Relationship toast';
  hudRoot.add(relationshipToast);
  const relToastPlacement = peripheralPlacement({
    az: DATE_HUD.peripheral.relationshipToast.az, el: DATE_HUD.peripheral.relationshipToast.el
  });
  relationshipToast.position.set(relToastPlacement.x, relToastPlacement.y, relToastPlacement.z);
  await breathe();
  const qteShade = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 1.7), new THREE.MeshBasicMaterial({
    color: 0x42404b, transparent: true, opacity: 0, depthTest: false, depthWrite: false, toneMapped: false
  }));
  qteShade.position.set(0, 0, -1.39);
  applyUiLayer(qteShade, UI_LAYER.screenShade);
  camera?.add(qteShade);
  const skillGuide = textPlane(THREE, .72, .18, '', 1024, 250, { kind: 'skill-feedback', hud: true });
  skillGuide.visible = false;
  interfaces.add(skillGuide);
  const tutorialPanel = new THREE.Group();
  tutorialPanel.name = 'Skill tutorial';
  const tutorialSurface = textPlane(THREE, .82, .50, '', 1100, 670, { kind: 'skill-tutorial', hud: true });
  applyUiLayer(tutorialSurface, UI_LAYER.hudPanel);
  tutorialPanel.add(tutorialSurface);
  const tutorialButton = textPlane(THREE, .29, .077, 'Vamos lá!', 580, 155,
    { kind: 'tutorial-button', hud: true });
  tutorialButton.position.set(.20, -.19, .018);
  tutorialButton.userData.action = () => physicalScene.confirm();
  tutorialPanel.add(tutorialButton);
  tutorialPanel.visible = false;
  interfaces.add(tutorialPanel);
  const skillHelp = textPlane(THREE, .105, .061, '?', 256, 148,
    { kind: 'skill-help', hud: true });
  skillHelp.userData.action = () => physicalScene.showTutorial();
  skillHelp.visible = false;
  interfaces.add(skillHelp);
  const skillCancel = textPlane(THREE, .105, .061, '×', 256, 148,
    { kind: 'skill-help', hud: true });
  skillCancel.userData.action = () => physicalScene.cancel();
  skillCancel.visible = false;
  interfaces.add(skillCancel);
  const qteCup = new THREE.Group();
  qteCup.name = 'water-spill-qte-cup';
  // The cup must rest on the cloth/table surface; the old fixed heights left
  // it floating well above the picnic blanket and every restaurant table.
  qteCup.position.set(...(bistroScene ? [-4.32, .84, 1.60] :
    sushi ? [.24, surfaceHeight + .073, -.09] : [-.32, surfaceHeight + .073, -.20]));
  qteCup.visible = false;
  const qteGlass = new THREE.MeshBasicMaterial({ color: 0xb9e4f5, transparent: true,
    opacity: .56, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
  const qteWater = new THREE.MeshBasicMaterial({ color: 0x89bcdb, transparent: true,
    opacity: .72, depthWrite: false, toneMapped: false });
  qteCup.add(new THREE.Mesh(new THREE.CylinderGeometry(.064, .052, .16, 20, 1, true), qteGlass));
  const rim = new THREE.Mesh(new THREE.TorusGeometry(.064, .006, 8, 24), qteGlass);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = .08;
  qteCup.add(rim);
  const waterLevel = new THREE.Mesh(new THREE.CylinderGeometry(.054, .048, .068, 20), qteWater);
  waterLevel.position.y = -.042;
  qteCup.add(waterLevel);
  for (const child of qteCup.children) applyUiLayer(child, UI_LAYER.worldEffect, { depthTest: true });
  interfaces.add(qteCup);
  await breathe();

  // ---------------------------------------------------------------------------
  // World-event causes (event-causes.mjs): nothing is announced. A waiter or a
  // passer-by walks into view and physically bumps the table, the diner at the
  // next table roars, a friend walks up; the consequence is a cannon-es impulse
  // on a real prop (or a dish set down by the waiter), never a teleport.
  // ---------------------------------------------------------------------------
  const venueKey = picnic ? 'picnic' : venue.id;
  const tableRect = (cx, cz, width, depth, y) => ({
    minX: cx - width / 2, maxX: cx + width / 2,
    minZ: cz - depth / 2, maxZ: cz + depth / 2, y, cx, cz, width, depth
  });
  // The tabletop surface is measured from the real gameplay collider, not a
  // hard-coded height.
  const mainTable = (() => {
    if (picnic) {
      const [x, y, z] = PARK_LAYOUT.blanket.position;
      return tableRect(x, z, PARK_LAYOUT.blanket.size[0], PARK_LAYOUT.blanket.size[2], y + PARK_LAYOUT.blanket.size[1] / 2);
    }
    if (bistroScene) {
      const collider = cantinaColliders.find(item => item.type === 'table-top' && item.id === 'Mesa_Jogador');
      if (collider) return tableSurfaceFromCollider(collider);
      const table = bistroScene.layout.tables.find(item => item.id === 'Mesa_Jogador');
      return tableRect(table.position[0], table.position[2], table.size[0], table.size[2], table.top ?? surfaceHeight);
    }
    if (authoredFurnitureScene) {
      const collider = authoredFurnitureScene.layout.colliders.find(item =>
        item.profile === 'venue-table' && Math.abs(item.position[0]) < .12 &&
        Math.abs(item.position[2] + .27) < .2);
      if (collider) return tableSurfaceFromCollider(collider);
    }
    return tableRect(0, -.27, 1.1, .8, surfaceHeight);
  })();
  const tableSurface = () => ({
    minX: mainTable.minX, maxX: mainTable.maxX,
    minZ: mainTable.minZ, maxZ: mainTable.maxZ, y: mainTable.y,
    cx: (mainTable.minX + mainTable.maxX) / 2,
    cz: (mainTable.minZ + mainTable.maxZ) / 2,
    width: mainTable.maxX - mainTable.minX,
    depth: mainTable.maxZ - mainTable.minZ
  });
  const tableFocusPoint = tableFocus(tableSurface());

  function propHorizontalBounds(prop) {
    const pos = prop.body.position;
    const q = prop.body.quaternion;
    const yaw = 2 * Math.atan2(q.y, q.w || 1e-9);
    const c = Math.abs(Math.cos(yaw)), s = Math.abs(Math.sin(yaw));
    const hx = (prop.size[0] * c + prop.size[2] * s) / 2;
    const hz = (prop.size[0] * s + prop.size[2] * c) / 2;
    return { minX: pos.x - hx, maxX: pos.x + hx, minZ: pos.z - hz, maxZ: pos.z + hz };
  }

  function propHasRiders(prop) {
    const pos = prop.body.position;
    const top = pos.y + prop.size[1] / 2;
    for (const other of props) {
      if (!other || other === prop || other.broken || other.cloth || other.seatId ||
          !other.body || !other.size || !other.mesh || other.mesh.visible === false) continue;
      const op = other.body.position;
      if (op.y < top - .08 || op.y > top + .15) continue;
      const bottom = op.y - other.size[1] / 2;
      // A rider rests on top of this prop (bottom at its top), not merely a
      // tall tablemate whose footprint clips the prop's corner.
      if (bottom < top - .012 || bottom > top + .03) continue;
      if (Math.abs(op.x - pos.x) > (prop.size[0] + other.size[0]) / 2 * .95) continue;
      if (Math.abs(op.z - pos.z) > (prop.size[2] + other.size[2]) / 2 * .95) continue;
      return true;
    }
    return false;
  }

  /** Pick the first available real prop from the waiter-serve candidates. */
  function claimServingProp(candidates) {
    for (const id of candidates ?? []) {
      const prop = propsById[id];
      if (!prop?.body || !prop.mesh || prop.broken || prop.owner || prop === menuProp ||
          prop.cloth || prop.seatId || prop === heistBottle) continue;
      if (propHasRiders(prop)) continue;
      if (prop.serving) continue;
      return prop;
    }
    return null;
  }

  function takeServingProp(prop) {
    if (!prop) return null;
    prop.owner = 'waiter';
    prop.serving = true;
    prop.broken = false;
    prop.releasedAt = null;
    prop.restockAt = undefined;
    prop.mesh.visible = true;
    if (!world.bodies.includes(prop.body)) world.addBody(prop.body);
    makeKinematic(prop.body);
    prop.body.velocity.setZero();
    prop.body.angularVelocity.setZero();
    prop.body.aabbNeedsUpdate = true;
    return prop;
  }

  function syncServingPose(prop, position, quaternion = null) {
    if (!prop?.body) return;
    prop.body.position.set(position.x, position.y, position.z);
    prop.body.previousPosition.copy(prop.body.position);
    if (quaternion) {
      prop.body.quaternion.set(quaternion.x, quaternion.y, quaternion.z, quaternion.w);
    }
    prop.body.velocity.setZero();
    prop.body.angularVelocity.setZero();
    prop.body.aabbNeedsUpdate = true;
    if (prop.mesh) {
      prop.mesh.position.copy(prop.body.position);
      prop.mesh.quaternion.copy(prop.body.quaternion);
    }
  }

  /** Hand a served prop back to physics resting exactly on the tabletop. */
  function releaseServingProp(prop, rest, quaternion = null) {
    if (!prop?.body) return;
    const q = quaternion ?? prop.homeQuaternion ?? null;
    syncServingPose(prop, rest, q);
    prop.owner = null;
    prop.serving = false;
    prop.releasedAt = null;
    prop.npcImpactUntil = 0;
    releaseDynamic(prop.body);
    prop.body.position.set(rest.x, rest.y, rest.z);
    prop.body.previousPosition.copy(prop.body.position);
    if (q) prop.body.quaternion.set(q.x, q.y, q.z, q.w);
    else prop.body.quaternion.set(0, 0, 0, 1);
    prop.body.velocity.setZero();
    prop.body.angularVelocity.setZero();
    prop.body.aabbNeedsUpdate = true;
    prop.body.sleep();
    if (prop.mesh) {
      prop.mesh.visible = true;
      prop.mesh.position.copy(prop.body.position);
      prop.mesh.quaternion.copy(prop.body.quaternion);
    }
  }

  function servingBlockers(exclude) {
    const blockers = [];
    const surface = tableSurface();
    for (const prop of props) {
      if (!prop || prop === exclude || prop.broken || prop.cloth || prop.seatId ||
          !prop.body || !prop.size) continue;
      if (prop.mesh && prop.mesh.visible === false) continue;
      if (prop === menuProp && menuReturning) continue;
      const pos = prop.body.position;
      if (pos.y < surface.y - .25 || pos.y > surface.y + .9) continue;
      const bounds = propHorizontalBounds(prop);
      if (bounds.maxX < surface.minX - .25 || bounds.minX > surface.maxX + .25 ||
          bounds.maxZ < surface.minZ - .25 || bounds.minZ > surface.maxZ + .25) continue;
      blockers.push(bounds);
    }
    return blockers;
  }

  /** Horizontal offset from a prop's centre to the rim-gripping wrist. */
  function waiterHandOutDistance(prop) {
    return handOutDistance(prop.size ?? [.1, .05, .1]);
  }

  /**
   * Reach plan for setting `prop` down from the server's current stance.
   * The waiter stands beside the table, upright, and reaches with the serving
   * arm only (2-bone IK): the wrist grips the dish at rim height and is kept
   * inside the probe's 4 cm hand-to-object bound.
   */
  function servingReachPlan(server, prop) {
    const side = server.serveSide ?? servingSide;
    const size = prop?.size ?? [.1, .05, .1];
    const outDist = waiterHandOutDistance(prop);
    const shoulder = server.shoulderLocal?.[side] ??
      [(side === 'L' ? 1 : -1) * .1645, .9742, 0];
    const shoulderY = shoulder[1];
    const wristY = tableSurface().y + size[1] - .002;
    const verticalDrop = Math.max(0, shoulderY - wristY);
    const armReach = server.armReach ?? .34;
    const armHorizontal = verticalDrop < armReach
      ? Math.sqrt(armReach * armReach - verticalDrop * verticalDrop) : 0;
    return { outDist, verticalDrop, shoulderY, wristY, armReach, armHorizontal,
      shoulder, maxDistance: armHorizontal + outDist + Math.abs(shoulder[0]) };
  }

  function servingShoulderWorld(from, yaw, shoulder, out) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    return out.set(
      from.x + shoulder[0] * c + (shoulder[2] ?? 0) * s,
      from.z - shoulder[0] * s + (shoulder[2] ?? 0) * c
    );
  }

  function servingChainExcluded(side) {
    return new Set(['Shoulder' + side, 'UpperArm' + side, 'LowerArm' + side,
      'Wrist' + side, 'Middle2' + side, 'Index2' + side, 'Pinky2' + side]);
  }

  /**
   * Local XZ positions of the server's body vertices (excluding the serving
   * shoulder/arm/hand chain by dominant bone). Used to pick a yaw whose whole
   * upright body stays outside the table footprint.
   */
  function bodyLocalPoints(server) {
    const actor = server.actor;
    const side = server.serveSide ?? servingSide;
    const excluded = servingChainExcluded(side);
    actor.updateWorldMatrix(true, true);
    const inverse = new THREE.Matrix4().copy(actor.matrixWorld).invert();
    const point = new THREE.Vector3();
    const xs = [], zs = [];
    actor.traverse(mesh => {
      if (!mesh.isSkinnedMesh || !mesh.geometry?.attributes?.position) return;
      const g = mesh.geometry;
      const si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
      if (!si || !sw || !mesh.skeleton) return;
      const names = mesh.skeleton.bones.map(bone =>
        (bone.name ?? '').replaceAll(/[^a-zA-Z0-9]/g, ''));
      mesh.skeleton.update();
      for (let i = 0; i < g.attributes.position.count; i++) {
        let best = -1, bestWeight = -1;
        for (let j = 0; j < 4; j++) {
          const weight = sw.getComponent(i, j);
          if (weight > bestWeight) { bestWeight = weight; best = si.getComponent(i, j); }
        }
        if (excluded.has(names[best])) continue;
        mesh.getVertexPosition(i, point).applyMatrix4(mesh.matrixWorld).applyMatrix4(inverse);
        xs.push(point.x); zs.push(point.z);
      }
    });
    return { xs, zs };
  }

  function bodyTableClearanceForYaw(points, from, yaw, surface) {
    if (!points?.xs?.length) return Infinity;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < points.xs.length; i++) {
      const x = points.xs[i], z = points.zs[i];
      const wx = from.x + x * c + z * s;
      const wz = from.z - x * s + z * c;
      if (wx < minX) minX = wx; if (wx > maxX) maxX = wx;
      if (wz < minZ) minZ = wz; if (wz > maxZ) maxZ = wz;
    }
    const dx = Math.max(surface.minX - maxX, 0, minX - surface.maxX);
    const dz = Math.max(surface.minZ - maxZ, 0, minZ - surface.maxZ);
    if (dx > 0 || dz > 0) return Math.hypot(dx, dz);
    return -Math.min(maxX - surface.minX, surface.maxX - minX,
      maxZ - surface.minZ, surface.maxZ - minZ);
  }

  function stanceYawCandidates(from, surface, baseYaw) {
    const focus = tableFocus(surface);
    const yaws = [];
    const add = yaw => {
      if (facingDot(yaw, from, focus) < .7 - 1e-9) return;
      if (yaws.some(existing => Math.abs(yawDelta(existing, yaw)) < 1e-4)) return;
      yaws.push(yaw);
    };
    add(baseYaw);
    add(servingYawAt(from, surface));
    for (let step = 1; step <= 14; step++)
      for (const sign of [-1, 1]) add(baseYaw + sign * step * .05);
    // Keep baseYaw first: the perpendicular side stance minimises the body
    // footprint over the table; angled yaws are fallbacks only if needed.
    return yaws;
  }

  /** Exact 2-bone shoulder->wrist reach check (arm only, upright). */
  function servingSpotReachable(spot, server, prop, from, yaw, plan) {
    const shoulderWorld = servingShoulderWorld(from, yaw, plan.shoulder, serveScratchV2);
    const size = prop.size ?? [.1, .05, .1];
    const dx = from.x - spot.x, dz = from.z - spot.z;
    const d = Math.hypot(dx, dz) || 1;
    const out = plan.outDist;
    const wx = spot.x + out * dx / d, wz = spot.z + out * dz / d;
    const wy = spot.y + handHeightOffset(size);
    return Math.hypot(shoulderWorld.x - wx, plan.shoulderY - wy, shoulderWorld.y - wz)
      <= plan.armReach - 0.0025;
  }

  function planServingPlacement(prop, { wanted, around = null, maxDistance = Infinity, filter = null } = {}) {
    if (!prop?.size) return null;
    return findTableSpot({
      wanted, size: prop.size, surface: tableSurface(), blockers: servingBlockers(prop),
      margin: PLACE_MARGIN, clearance: PLACE_CLEARANCE, around, maxDistance, filter
    });
  }

  /**
   * Nearest clear spot to `wanted`, on the player's side of the table, not in
   * a corner, and inside the serving arm's reach from beside the table.
   * Tries the natural table-facing yaw first, then rotates the body within
   * the facing constraint if only an angled stance lets the arm reach.
   */
  function planReachableServingPlacement(prop, server, wanted, options = {}) {
    if (!prop?.size) return null;
    const from = options.from ?? { x: server.actor.position.x, z: server.actor.position.z };
    const surface = tableSurface();
    const size = prop.size;
    const focus = tableFocus(surface);
    const player = seats.player_seat?.position;
    const date = seats.date_seat?.position;
    const playerSouth = !player || !date || player[2] >= date[2];
    const requirePlayerSide = options.playerSide !== false;
    const notCorner = (x, z) => {
      const nearX = Math.min(x - size[0] / 2 - surface.minX, surface.maxX - (x + size[0] / 2));
      const nearZ = Math.min(z - size[2] / 2 - surface.minZ, surface.maxZ - (z + size[2] / 2));
      return !(nearX < .12 && nearZ < .12);
    };
    const wantedVec = { x: wanted[0], z: wanted[1] };
    const baseYaw = options.yaw ?? placementYaw(from, wantedVec, surface, .32, .7,
      server.serveSide ?? servingSide);
    const yaws = stanceYawCandidates(from, surface, baseYaw);
    const bodyPoints = bodyLocalPoints(server);
    for (const yaw of yaws) {
      if (bodyTableClearanceForYaw(bodyPoints, from, yaw, surface) <= 0.002) continue;
      const plan = servingReachPlan(server, prop);
      const filter = (x, z) => {
        if (requirePlayerSide && (playerSouth ? z < surface.cz : z > surface.cz)) return false;
        if (!notCorner(x, z)) return false;
        return servingSpotReachable({ x, y: surface.y + size[1] / 2, z }, server, prop, from, yaw, plan);
      };
      const spot = planServingPlacement(prop, { wanted, filter }) ??
        planServingPlacement(prop, { wanted: [focus.x, focus.z], filter });
      if (spot) return { spot, plan, from, facingYaw: yaw };
    }
    return null;
  }

  /** Yaw with the best table facing whose upright body clears the table. */
  function safeStanceYaw(server, from, surface, baseYaw) {
    const points = bodyLocalPoints(server);
    for (const yaw of stanceYawCandidates(from, surface, baseYaw)) {
      if (bodyTableClearanceForYaw(points, from, yaw, surface) > 0.002) return yaw;
    }
    return baseYaw;
  }

  function actorFacingDot(actor, target = tableFocusPoint) {
    return facingDot(actor.rotation.y, { x: actor.position.x, z: actor.position.z }, target);
  }

  /** Preferred spot in front of the diner, pulled within the waiter's reach. */
  function dinerServingPreference(prop, seat, waiter, reach) {
    const surface = tableSurface();
    const base = dinerPreference(surface, seat.position, prop.size);
    if (!base) return null;
    return reachablePreference(base, { x: waiter.position.x, z: waiter.position.z }, reach);
  }

  const stagePropIds = new Set(Object.values(EVENT_CAUSE_STAGES[venueKey] ?? {}).flatMap(stage =>
    [...(stage.impulses ?? []).map(hit => hit.prop), stage.reach?.prop].filter(Boolean)));
  let eventRun = null;
  let lastEventBeatKey = null;
  const eventVec = new THREE.Vector3();
  const eventQuat = new THREE.Quaternion();
  const eventUp = new THREE.Vector3(0, 1, 0);
  const eventVec2 = new THREE.Vector3();
  const eventVec3 = new THREE.Vector3();

  function placeOnRouteStart(character, route) {
    const [x, , z] = route[0];
    const next = route[1] ?? route[0];
    character.placed = true;
    character.referenceX = x;
    character.referenceZ = z;
    character.referenceYaw = Math.atan2(next[0] - x, next[2] - z);
    character.navigation = null;
    character.actor.position.set(x, 0, z);
    character.actor.rotation.set(0, character.referenceYaw, 0);
    character.walking = false;
  }

  let lastWrongOrderProp = null;
  function restoreEventServedProp(run) {
    const prop = run?.servedProp;
    if (!prop) return;
    if (prop.owner === 'waiter' || prop.serving) {
      prop.owner = null;
      prop.serving = false;
      if (!world.bodies.includes(prop.body)) world.addBody(prop.body);
      releaseDynamic(prop.body);
      resetProp(prop);
      prop.body.sleep();
    }
  }

  function clearEventRun() {
    if (!eventRun) return;
    if (eventRun.id === 'wrong_order' && eventRun.setdown && !eventRun.setdown.released)
      restoreEventServedProp(eventRun);
    if (eventRun.id === 'water_spill') {
      waterPuddle.visible = false;
      for (const drop of splash) drop.visible = false;
    }
    if (eventRun.stage?.actor === 'waiter' && actors[5]) {
      delete actors[5].routeSpeed;
      actors[5].serveSide = servingSide;
      actors[5].armReach = actors[5].armReachBySide?.[servingSide] ?? actors[5].armReach;
    }
    if (eventRun.stage?.actor === 'visitor') {
      eventVisitor.actor.visible = false;
      eventVisitor.placed = false;
      eventVisitor.navigation = null;
      delete eventVisitor.routeSpeed;
    }
    eventRun = null;
  }

  /** A free spot on the player's table for the dish the waiter brings. */
  function freeTableSpot(prefer, size, exclude = null, around = null, maxDistance = Infinity) {
    const spot = findTableSpot({
      wanted: [prefer[0], prefer[1]], size, surface: tableSurface(),
      blockers: servingBlockers(exclude), margin: PLACE_MARGIN, clearance: PLACE_CLEARANCE, around, maxDistance
    });
    return spot ? [spot.x, spot.y, spot.z] : null;
  }

  function beginEventRun(beat) {
    clearEventRun();
    const eventId = beat.definition.id;
    const stage = eventStage(venueKey, eventId);
    lastEventBeatKey = `${eventId}:${beat.at}`;
    if (!stage) return;
    const propId = stage.impulses?.[0]?.prop ?? stage.reach?.prop ?? null;
    eventRun = {
      id: eventId, stage, clock: 0, contacted: false, contactClock: null, impulseAtClock: null,
      propId, prop: propId ? propsById[propId] ?? null : null,
      spillClock: null, spillDir: null, puddleCenter: null, animated: false,
      arrivalSeconds: stage.route && eventId === 'awkward_friend' ? friendArrivalSeconds(stage) : 0,
      setdown: null, caught: null, completed: false, handDistance: null
    };
    if (stage.actor === 'waiter' && actors[5]) {
      actors[5].routeSpeed = 2.8;
      // Bistro's wrong-order waiter serves with her left arm so the shorter
      // arm reaches the table from the event lane's forward-cone stance.
      if (eventId === 'wrong_order' && venue.id === 'bistro' && actors[5].armReachBySide?.L) {
        actors[5].serveSide = 'L';
        actors[5].armReach = actors[5].armReachBySide.L;
      } else {
        actors[5].serveSide = servingSide;
        actors[5].armReach = actors[5].armReachBySide?.[servingSide] ?? actors[5].armReach;
      }
      placeOnRouteStart(actors[5], stage.route);
    }
    if (stage.actor === 'visitor') {
      eventVisitor.routeSpeed = stage.hurry ? 2.8 : 2.4;
      placeOnRouteStart(eventVisitor, stage.route);
      visitorDeparting = false;
    }
    if (eventId === 'wrong_order') {
      const prop = takeServingProp(claimServingProp(wrongOrderCandidates(venueKey)));
      if (prop) {
        lastWrongOrderProp = prop;
        eventRun.servedProp = prop;
        eventRun.servedPropId = prop.id;
        eventRun.setdown = { prefer: [...stage.setdown.prefer], startedAt: null, released: false,
          releasedAt: null, to: null, from: null, prop, releasedFacingDot: null, releasedYaw: null,
          desiredYaw: null, lean: SERVE_TIMING.lean };
      }
    }
    if (eventId === 'water_spill') {
      waterPuddle.visible = false;
      waterPuddle.scale.setScalar(.001);
      for (const drop of splash) drop.visible = false;
    }
  }

  function eventActorForStage(stage) {
    if (!stage) return null;
    if (stage.actor === 'waiter') return actors[5] ?? null;
    if (stage.actor === 'visitor') return eventVisitor;
    if (stage.actor === 'diner') return actors[2];
    return null;
  }

  /** World point the right hand reaches for: the prop, or the table edge. */
  function reachTarget(run, out) {
    const reach = run.stage.reach;
    if (!reach) return null;
    if (reach.prop) {
      const prop = propsById[reach.prop];
      if (!prop?.mesh) return null;
      return out.copy(prop.mesh.position).addScaledVector(eventUp, (prop.size?.[1] ?? .1) * .2);
    }
    return out.set(reach.edge[0], mainTable.y + .03, reach.edge[1]);
  }

  /** The arm nearer the target, seen from the actor's own facing. */
  function reachSide(character, target) {
    const yaw = character.actor.rotation.y;
    const side = (target.x - character.actor.position.x) * -Math.cos(yaw) +
      (target.z - character.actor.position.z) * Math.sin(yaw);
    return side >= 0 || !character.bones.WristL ? 'R' : 'L';
  }

  /** Yaw that faces the cause actor toward what it reaches for (else the diners/table). */
  function stanceYawFor(character, run) {
    const target = run?.stage.reach ? reachTarget(run, eventVec3) : null;
    const from = { x: character.actor.position.x, z: character.actor.position.z };
    if (target) return yawToward(from, { x: target.x, z: target.z });
    if (run?.setdown?.desiredYaw != null) return run.setdown.desiredYaw;
    if (run?.id === 'wrong_order' && run.setdown?.to)
      return placementYaw(from, run.setdown.to, tableSurface(), .32, .82, character.serveSide ?? servingSide);
    return servingYawForDiners(from, tableSurface(), seats.player_seat?.position ?? null);
  }

  /** The knock: a cannon-es impulse on each affected prop, off its centre of mass. */
  function applyEventImpulses(run) {
    let applied = false;
    for (const hit of run.stage.impulses ?? []) {
      const prop = propsById[hit.prop];
      if (!prop?.body || prop.owner || prop.broken) continue;
      const body = prop.body;
      releaseDynamic(body);
      // cannon-es keeps a friction constraint on every touching pair, even one
      // that is separating, and it can cancel several m/s of sideways speed in
      // one step (the cap is an impulse, not a force). A flat prop knocked
      // hard enough to fly off the table is therefore lifted a few mm clear of
      // the surface first, as a blow from beneath would, so its flight starts
      // free of contact. A cup that merely tips keeps its footing.
      if ((hit.lift ?? 0) >= .5) { body.position.y += .008; body.aabbNeedsUpdate = true; }
      const length = Math.hypot(hit.dir[0], hit.dir[1]) || 1;
      const dx = hit.dir[0] / length, dz = hit.dir[1] / length;
      const mass = Math.max(body.mass, .05);
      const size = prop.size ?? [.07, .12, .07];
      const side = .2 * Math.max(size[0], size[2]);
      body.applyImpulse(new CANNON.Vec3(dx * mass * hit.speed, mass * (hit.lift ?? .08), dz * mass * hit.speed),
        new CANNON.Vec3(-dz * side, (hit.high ?? .3) * size[1], dx * side));
      applied = true;
    }
    if (applied) run.impulseAtClock = run.clock;
    return applied;
  }

  function triggerContact(run) {
    const stage = run.stage;
    const actor = eventActorForStage(stage);
    run.contacted = true;
    run.contactClock = run.clock;
    const head = actor?.bones.Head ?? actor?.actor;
    if (run.id === 'water_spill') {
      if (applyEventImpulses(run) && run.prop) {
        run.spillClock = run.clock;
        const dir = stage.impulses[0].dir;
        const length = Math.hypot(dir[0], dir[1]) || 1;
        run.spillDir = [dir[0] / length, dir[1] / length];
        audioCue('water_spill', run.prop.mesh.position, { maxVoices: 1 });
      }
    } else if (run.id === 'dropped_menu') {
      applyEventImpulses(run);
      audioCue('dropped_menu', (run.prop?.mesh ?? head).position ?? head, { maxVoices: 1 });
    } else if (run.id === 'bathroom_mishap') {
      applyEventImpulses(run);
      audioCue('bathroom_mishap', head, { maxVoices: 1 });
    } else if (run.id === 'wrong_order') {
      audioCue('wrong_order', head, { maxVoices: 1 });
    } else if (run.id === 'loud_guest') {
      audioCue('guest_laugh', actors[2].bones.Head ?? actors[2].actor,
        { maxVoices: 1, volume: reducedEffects() ? .6 : 1 });
    } else if (run.id === 'awkward_friend') {
      audioCue('friend_arrival', head, { maxVoices: 1 });
    }
  }

  function updateWrongDish(run) {
    const server = actors[5];
    const setdown = run.setdown;
    const prop = setdown?.prop;
    if (!server || !setdown || !prop) return;
    if (!server.actor.visible) {
      if (prop.owner === 'waiter') prop.mesh.visible = false;
      return;
    }
    prop.mesh.visible = true;
    if (setdown.startedAt == null) {
      // Plan the destination once the waiter has reached the table (contact),
      // carrying the dish at chest height; poseWaiter keeps the prop in the
      // right hand and owns the carry/turn/place animation.
      if (run.contactClock == null) return;
      if (!setdown.to) {
        const planned = planReachableServingPlacement(prop, server, [setdown.prefer[0], setdown.prefer[1]],
          { playerSide: false });
        if (!planned) return;
        const { spot, plan, from, facingYaw } = planned;
        setdown.to = new THREE.Vector3(spot.x, spot.y, spot.z);
        setdown.desiredYaw = facingYaw;
        setdown.lean = 0;
        setdown.plan = { reach: plan.maxDistance, from };
      }
      const desiredYaw = setdown.desiredYaw ?? stanceYawFor(server, run);
      const turned = Math.abs(yawDelta(server.actor.rotation.y, desiredYaw)) < .08;
      const elapsedSinceContact = run.clock - run.contactClock;
      if (!turned && elapsedSinceContact < SERVE_TIMING.wrongTurnSeconds) return;
      setdown.from = new THREE.Vector3().copy(prop.body.position);
      setdown.startedAt = run.clock;
      return;
    }
    if (!setdown.released) {
      const progress = THREE.MathUtils.clamp((run.clock - setdown.startedAt) / SERVE_TIMING.wrongPlaceSeconds, 0, 1);
      if (progress >= 1) {
        setdown.released = true;
        setdown.releasedAt = run.clock;
        setdown.releasedFacingDot = actorFacingDot(server.actor);
        setdown.releasedYaw = server.actor.rotation.y;
        releaseServingProp(prop, setdown.to);
        run.impulseAtClock = run.clock;
        audioCue('interaction_clink', setdown.to);
      }
    }
  }

  /** "Segurar o copo": the player's catch rights the prop in its fall. */
  function updateCatch(run, beat) {
    if (run.id !== 'water_spill' || beat?.choiceId !== 'help' || !run.prop?.body || run.prop.owner) return;
    const body = run.prop.body;
    run.caught ??= { at: run.clock };
    const age = run.clock - run.caught.at;
    if (age > .55) return;
    body.wakeUp();
    const up = body.quaternion.vmult(new CANNON.Vec3(0, 1, 0));
    const axis = up.cross(new CANNON.Vec3(0, 1, 0));
    const angle = Math.asin(Math.min(1, axis.length()));
    if (angle > .01) {
      axis.normalize();
      body.angularVelocity.set(axis.x * angle * 14, axis.y * angle * 14, axis.z * angle * 14);
    }
    body.velocity.scale(.88, body.velocity);
  }

  function updateWaterSpillVisuals() {
    // The cup's own LiquidContainer pours real water as it tips; the only
    // extra is a puddle that spreads from the spill point on the table.
    const run = eventRun;
    const active = run?.id === 'water_spill' && run.spillClock != null && !run.caught;
    if (!active) {
      waterPuddle.visible = false;
      for (const drop of splash) drop.visible = false;
      return;
    }
    const elapsed = run.clock - run.spillClock;
    const p = run.prop.mesh.position;
    const rect = mainTable;
    const tableY = rect.y + .004;
    const dir = run.spillDir ?? [-1, 0];
    run.puddleCenter ??= new THREE.Vector3(
      THREE.MathUtils.clamp(p.x + dir[0] * .1, rect.minX + .08, rect.maxX - .08), tableY,
      THREE.MathUtils.clamp(p.z + dir[1] * .1, rect.minZ + .08, rect.maxZ - .08));
    for (const drop of splash) drop.visible = false;
    const start = .35;
    if (elapsed < start || !run.prop.liquid || (run.prop.liquid.fillL ?? 1) > .98 * (run.initialFill ?? Infinity)) {
      waterPuddle.visible = false;
      return;
    }
    waterPuddle.visible = true;
    waterPuddle.position.copy(run.puddleCenter);
    waterPuddle.scale.setScalar(.05 + .95 * THREE.MathUtils.smoothstep(elapsed, start, start + 2.2));
    waterPuddle.material.opacity = .5 * THREE.MathUtils.smoothstep(elapsed, start, start + .6);
  }

  function updateEventCauses(beat, worldDt) {
    const run = eventRun;
    if (!run || !beat) return;
    const stage = run.stage;
    const actor = eventActorForStage(stage);
    if (run.initialFill == null && run.prop?.liquid) run.initialFill = run.prop.liquid.fillL;
    const timeline = stageTimeline(stage, run.clock);
    const planned = run.id === 'awkward_friend' ? run.arrivalSeconds : stage.contactTime;
    const handTarget = reachTarget(run, eventVec2);
    const handSide = stage.reach?.side ?? (actor && handTarget ? reachSide(actor, handTarget) : 'R');
    const footed = Boolean(stage.reach?.foot);
    // Reach toward the target, hold through the knock, relax. The pose is
    // applied first so the contact test below reads the hand where the player
    // sees it (the clip pose is reset every frame before this runs).
    if (actor?.actor.visible && handTarget && stage.route && stage.reach) {
      const blend = THREE.MathUtils.smoothstep(run.clock, planned - .55, planned - .05) *
        (1 - THREE.MathUtils.smoothstep(run.clock, planned + (stage.holdSeconds ?? .9) - .35, planned + (stage.holdSeconds ?? .9)));
      if (blend > .01) {
        // Short stylised arms: the whole torso bows toward the prop.
        actor.animation.lean((stage.lean ?? (footed ? .35 : .6)) * blend);
        if (!footed) actor.animation.reach(handSide, handTarget, blend);
        else {
          // Ground-level props are bumped by the nearer foot: lift and reach
          // that foot toward the prop so the cause is visible, not a lean over
          // a planted leg.
          let footSide = handSide;
          if (actor.bones.FootL && actor.bones.FootR) {
            const fl = actor.bones.FootL.getWorldPosition(new THREE.Vector3());
            const fr = actor.bones.FootR.getWorldPosition(new THREE.Vector3());
            footSide = fl.distanceToSquared(handTarget) <= fr.distanceToSquared(handTarget) ? 'L' : 'R';
          }
          const kickTarget = handTarget.clone();
          kickTarget.y = THREE.MathUtils.clamp(handTarget.y + .06, .04, .13);
          actor.animation.kick(footSide, kickTarget, blend);
        }
      }
    }
    if (!run.contacted && run.clock >= planned) {
      let ready = true;
      if (stage.route && actor && handTarget && footed) {
        // Ground-level props are bumped by a foot: the gap between the nearer
        // foot and the prop's edge (floor plane).
        const half = Math.max(run.prop?.size?.[0] ?? .1, run.prop?.size?.[2] ?? .1) / 2;
        let gap = Infinity;
        for (const name of ['FootL', 'FootR']) {
          if (!actor.bones[name]) continue;
          actor.bones[name].getWorldPosition(eventVec3);
          gap = Math.min(gap, Math.hypot(eventVec3.x - handTarget.x, eventVec3.z - handTarget.z) - half);
        }
        run.handDistance = gap;
        ready = gap < .08 || run.clock >= planned + .7;
      } else if (stage.route && actor && handTarget && actor.bones['Wrist' + handSide]) {
        actor.bones['Wrist' + handSide].getWorldPosition(eventVec3);
        run.handDistance = eventVec3.distanceTo(handTarget);
        ready = run.handDistance < .2 || run.clock >= planned + .7;
      }
      if (ready) triggerContact(run);
    }
    if (run.id === 'wrong_order') updateWrongDish(run);
    if (run.id === 'water_spill') updateWaterSpillVisuals();
    updateCatch(run, beat);
    if (run.id === 'loud_guest' && actor) {
      const age = run.clock - stage.contactTime;
      if (age >= -.35 && age <= stage.laughSeconds) {
        const envelope = Math.sin(Math.PI * THREE.MathUtils.clamp(age / stage.laughSeconds, 0, 1));
        const pulse = envelope * (.55 + .45 * Math.sin(age * 13));
        actor.animation.lean(-.16 - .09 * pulse);
        actor.animation.gesture('laugh', age < 0 ? 0 : age % 1.25, 1.35);
        actor.animation.gesture('clap', Math.max(0, age + .2) % 1.05, .9);
        actor.bones.Jaw?.rotateX(.18 * pulse);
        actor.actor.userData.activity = 'laughing';
        run.animated = true;
      }
    }
    if (run.id === 'awkward_friend' && actor?.actor.visible && run.contactClock != null) {
      const cheer = Math.max(0, 1 - Math.abs(run.clock - run.contactClock - .4) / .8);
      if (cheer > .01) actor.animation.lean(.1 * cheer * Math.sin(run.clock * 6));
    }
    run.timeline = timeline;
  }

  const qteHalo = new THREE.Group();
  qteHalo.name = 'qte-event-focus';
  const haloInner = new THREE.Mesh(new THREE.RingGeometry(.145, .166, 48),
    new THREE.MeshBasicMaterial({ color: 0xf472b6, transparent: true, opacity: .85,
      depthTest: false, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
  const haloOuter = new THREE.Mesh(new THREE.RingGeometry(.22, .232, 48),
    new THREE.MeshBasicMaterial({ color: 0xf472b6, transparent: true, opacity: .45,
      depthTest: false, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
  applyUiLayer(haloInner, UI_LAYER.worldEffect + 10);
  applyUiLayer(haloOuter, UI_LAYER.worldEffect + 10);
  qteHalo.add(haloInner, haloOuter);
  qteHalo.visible = false;
  interfaces.add(qteHalo);
  const qteFocusLight = new THREE.PointLight(0xf472b6, 0, 2.2, 2);
  // A zero-intensity light still occupies a slot in every standard material's
  // light loop, so the QTE accent is enabled only while the QTE runs.
  qteFocusLight.visible = false;
  interfaces.add(qteFocusLight);
  await breathe();
  const failureScreen = createFailureScreen(THREE, camera, getViewer, venueRenderScene, isVr);
  await breathe();
  const facePoint = new THREE.Vector3(0,-2,0);
  const face = new CANNON.Body({ mass: 0, type: CANNON.Body.KINEMATIC,
    shape: new CANNON.Sphere(.125), position: new CANNON.Vec3(0,-4,0) });
  world.addBody(face);
  const torso = new CANNON.Body({ mass: 0, type: CANNON.Body.KINEMATIC,
    shape: new CANNON.Sphere(.24), position: new CANNON.Vec3(0,-4,0) });
  world.addBody(torso);
  const ambientTargets = [...actors.slice(1), eventVisitor].map(character => {
    const body = new CANNON.Body({ mass: 0, type: CANNON.Body.KINEMATIC,
      shape: new CANNON.Sphere(.19), position: new CANNON.Vec3(0,-4,0) });
    world.addBody(body);
    return { character, body };
  });
  const byBody = new Map(ambientTargets.map(({character,body}) => [body,character]));
  // These old kinematic spheres were sensors for the previous cosmetic system.
  // They must not absorb momentum from props now that real NPC bodies exist.
  for (const body of [face, torso, ...ambientTargets.map(target => target.body)]) {
    body.collisionFilterMask = 0;
    body.collisionResponse = false;
    body.aabbNeedsUpdate = true;
  }
  const impacts = createVenueImpacts(THREE, { world, parent: tableProps, sound: audioCue, events, defaultSurface: floorSurface,
    broken(prop) {
      holds.delete(prop.owner);
      prop.owner = null;
      physicalScene.removeTableware(prop.id);
      if (prop === heistBottle) prop.restockAt = undefined;
      else if (prop.restock) prop.restockAt = world.time + 8;
    }
  });
  for (const prop of props) impacts.watch(prop);
  const swipes = new Map();
  let tickSeconds = 1 / 60;
  const lastChairScrape = new Map();
  let npcClock;
  for (const prop of props) prop.body.addEventListener('collide', ({ body, contact }) => {
    const speed = Math.abs(contact.getImpactVelocityAlongNormal());
    if (current && birdHeist?.windowOpen() && prop !== heistBottle &&
      birdHeist.propCollision(prop, body, speed)) return;
    const character = byBody.get(body);
    if ((!character && body !== face && body !== torso) || !current || prop.owner ||
      current.time - (prop.releasedAt ?? -20) > 2) return;
    if (npcPhysics.objectImpact(prop, speed,
        new THREE.Vector3(prop.body.position.x, prop.body.position.y, prop.body.position.z))) {
      prop.releasedAt = null;
      return;
    }
    const action = impactClass(speed, prop.body.mass);
    if (!action) return;
    const side = Math.sign(prop.body.velocity.x) || 1;
    if (character) {
      character.hit = { at: current.time, speed, side };
      audioCue('impact', new THREE.Vector3().copy(body.position));
    } else if (react(action, speed, side)) audioCue('impact', facePoint);
    prop.releasedAt = null;
  });
  const holds = new Map();
  const handleGrabs = new Map();
  const lastHandContacts = new Map();
  const crumbs = createCrumbBurst(THREE, tableProps, { reduced: reducedEffects });
  const mouthTimers = new Map();
  let current;
  let lastView = '';
  let departureCueAt = null;
  let lastResolvedMenu;
  let visitorDeparting = false;
  // Dog-poop event (T14): a small per-frame driver for the dog squat sequence.
  let dogEvent = null;
  let dogWalkerFrozen = false;
  let dogEventForcedAge = null; // QA-only: forces the sequence (see dogEventQA)
  // The dog walks in from the front-right to the free patch on the picnic
  // sheet beside the player's right shoulder, pivots there (clear of the food
  // and the date) and drops the poop at its tail: on the sheet, at the
  // player's side, slightly ahead of the head plane and within seated reach.
  const blanketMinZ = PARK_LAYOUT.blanket.position[2] - PARK_LAYOUT.blanket.size[2] / 2;
  const DOG_POOP_RUN_X = .80;
  const DOG_POOP_FRONT_Z = blanketMinZ - .35;
  const DOG_POOP_SQUAT_Z = .25;
  const DOG_POOP_REAR_OFFSET = .44;
  const DOG_SQUAT_YAW = Math.PI * .53;
  const DOG_EVENT_SPRINT = 4.5;
  const DOG_EVENT_TURN_RATE = 8;
  // Walk in from the front lane onto the clear strip of sheet beside the
  // blanket's right edge, then up to the squat point. The path stays clear of
  // the food props and the date; stepping onto the sheet is intended.
  function dogPoopPath() {
    return [
      [DOG_POOP_RUN_X, DOG_POOP_FRONT_Z],
      [DOG_POOP_RUN_X, DOG_POOP_SQUAT_Z]
    ];
  }
  const dogPoopDropX = DOG_POOP_RUN_X - Math.sin(DOG_SQUAT_YAW) * DOG_POOP_REAR_OFFSET;
  const dogPoopDropZ = DOG_POOP_SQUAT_Z - Math.cos(DOG_SQUAT_YAW) * DOG_POOP_REAR_OFFSET;
  // While the dog_poop beat is live, freeze the walker, run the dog to the
  // clear sheet patch at the player's right side, turn it sideways, hold the
  // Squat clip and drop the pre-built poop prop at its tail. When the beat
  // ends (resolved, abandoned on departure, or teardown), resume the dog and
  // the walker and hide the prop again if it was never dropped.
  function driveDogEvent({ eventVisual, eventAge, beat, walkProgress }) {
    const forced = dogEventForcedAge != null;
    const active = forced || (eventVisual === 'dog_poop' && beat &&
      ['announce', 'animate', 'choice_window', 'resolve'].includes(beat.phase));
    const age = forced ? dogEventForcedAge : eventAge;
    if (!active) {
      if (dogEvent) {
        dogWalkerFrozen = false;
        parkDog?.resume();
        // Once dropped, the poop stays on the grass for the rest of the date:
        // the player can only pick it up (there is nothing to say about it).
        if (poopProp && !dogEvent.poopShown && !holds.has('poop') && !handleGrabs.has('poop')) {
          poopProp.mesh.visible = false;
          poopProp.body.sleep();
        }
        dogEvent = null;
      }
      return walkProgress;
    }
    if (!dogEvent) {
      const path = dogPoopPath();
      dogEvent = { frozenProgress: walkProgress, squatting: false, poopShown: false,
        path, waypoint: 0, squatAt: null, turning: null, turnKind: null, facingDone: false,
        drop: { x: dogPoopDropX, z: dogPoopDropZ } };
      dogWalkerFrozen = true;
      parkDog?.goTo([path[0][0], 0, path[0][1]], { speed: DOG_EVENT_SPRINT });
    }
    if (!dogEvent.squatting && parkDog) {
      if (dogEvent.turning != null) {
        const dog = parkDog.state;
        const diff = Math.atan2(Math.sin(dogEvent.turning - dog.yaw),
          Math.cos(dogEvent.turning - dog.yaw));
        const step = DOG_EVENT_TURN_RATE * Math.max(0, tickSeconds);
        if (Math.abs(diff) <= step) {
          dog.yaw = dogEvent.turning;
          dogEvent.turning = null;
          if (dogEvent.turnKind === 'travel') {
            const [x, z] = dogEvent.path[dogEvent.waypoint];
            parkDog.goTo([x, 0, z], { speed: DOG_EVENT_SPRINT });
          } else dogEvent.facingDone = true;
          dogEvent.turnKind = null;
        } else dog.yaw += Math.sign(diff) * step;
      } else if (parkDog.state.mode === 'idle') {
        if (dogEvent.waypoint < dogEvent.path.length - 1) {
          dogEvent.waypoint++;
          const at = parkDog.actor.position;
          const [x, z] = dogEvent.path[dogEvent.waypoint];
          dogEvent.turning = Math.atan2(x - at.x, z - at.z);
          dogEvent.turnKind = 'travel';
        } else if (!dogEvent.facingDone) {
          dogEvent.turning = DOG_SQUAT_YAW;
          dogEvent.turnKind = 'squat';
        } else {
          dogEvent.squatting = true;
          dogEvent.squatAt = age;
          parkDog.play('Squat');
        }
      }
    }
    // Drop the poop at the dog's tail a beat after the squat begins.
    if (!dogEvent.poopShown && dogEvent.squatting &&
      age >= Math.max(2.9, dogEvent.squatAt + .4) && poopProp) {
      dogEvent.poopShown = true;
      poopProp.body.position.set(dogEvent.drop.x, poopProp.position[1], dogEvent.drop.z);
      poopProp.body.previousPosition.copy(poopProp.body.position);
      poopProp.body.velocity.setZero();
      poopProp.body.angularVelocity.setZero();
      poopProp.body.aabbNeedsUpdate = true;
      poopProp.body.wakeUp();
      poopProp.mesh.position.copy(poopProp.body.position);
      poopProp.mesh.visible = true;
    }
    return dogEvent.frozenProgress;
  }
  let tableService = null;
  let serviceRandom;
  const handledOrderTurns = new Set();
  const queuedOrders = [];
  let lastQteActive = false;
  let qteMenuLocked = false;
  let skillMenuLocked = false;
  let skillGuideClock = 0;
  let lastTutorialFrame = -1;
  let tutorialPresence = 0;
  let qteShadeAmount = 0;
  let qteMaterials;
  let qteRegionColors;
  let lastWorldTint = -1;
  const grayTint = new THREE.Color();
  let lastCaption, lastGesture, lastSpoken;
  let lastDuck = -1;
  let gestureStart = 0;
  let renderedTime = 0;
  const hitTarget = new THREE.Vector3();

  function audioCue(kind, source, details) {
    const point = source.isObject3D ? source.getWorldPosition(new THREE.Vector3()) : source;
    announce(kind, point, {
      ...candyAtmosphere(candy, reducedEffects()),
      ...(source.isObject3D && { follow: source }), ...details
    });
  }

  function speakerPosition(character, point) {
    return (character.bones.Head ?? character.actor).getWorldPosition(point);
  }

  function actorCue(kind, character) {
    audioCue(kind, character.bones.Head ?? character.actor, { maxVoices: 1 });
  }

  let previousEffects;
  function updateCandyLighting() {
    if (!candy) return;
    const reduced = reducedEffects();
    if (reduced === previousEffects) return;
    previousEffects = reduced;
    const effect = candyAtmosphere(candy, reduced);
    light.color.setHex(atmosphere.key).lerp(new THREE.Color(0xffb765), .57 * effect.amber)
      .lerp(new THREE.Color(0xfff4e7), .66 * effect.clarity);
    light.intensity = atmosphere.keyIntensity + .28 * effect.amber + .09 * effect.clarity;
    for (const { bulb, spill } of lampFill) {
      bulb?.color.setHex(0xffd38e).lerp(new THREE.Color(0xff9bbd), .80 * effect.rose);
      spill.intensity = .78 * effect.rose;
    }
  }
  updateCandyLighting();

  // Venue flavour lights are mostly decoration: keep only the written budget
  // around the table (light-budget.mjs); the unlit bulbs and neon tubes stay
  // emissive. Of the lit ones, only the shadowed key is evaluated per
  // fragment; the per-frame budget moves the rest to the vertex-light slots.
  const localLights = [];
  lights.traverse(node => { if (node.isPointLight || node.isSpotLight) localLights.push(node); });
  const lightAnchor = bistroScene ? new THREE.Vector3(-4.02, .95, 1.28)
    : picnic ? new THREE.Vector3(0, .7, -.2)
    : new THREE.Vector3(layout.tables[0][0], .95, layout.tables[0][2]);
  const lightPlan = planLightBudget(localLights, lightAnchor, venueLightCaps(venue.id));
  for (const local of lightPlan.drop) local.visible = false;

  // The room shell and furniture never animate, so collapse their small
  // per-material draw calls and stop recomputing their matrices every frame.
  // `?nobatch` keeps the original meshes for A/B profiling.
  const batchStaticScenery = typeof location === 'undefined' ||
    !new URLSearchParams(location.search).has('nobatch');
  const parkWind = picnicPark?.wind ?? null;
  await breathe();
  if (batchStaticScenery) {
    // GLB imports clone a material per primitive, so two identical lamp shades
    // still took two draws. Dedupe first, then batch: the two parks' 50 foliage
    // pivots and the repeated tableware collapse into one draw per material.
    shareIdenticalMaterials(architecture);
    shareIdenticalMaterials(furnishings);
    await batchStaticMeshesAsync(THREE, architecture, { min: 4, nextSlice: breathe });
    await batchStaticMeshesAsync(THREE, furnishings, { min: 4, nextSlice: breathe });
  }
  freezeStaticTransforms(architecture);
  freezeStaticTransforms(furnishings);
  // Audited double-sided materials whose back faces are never visible.
  applyBackfaceCulling(THREE, group, picnic ? 'picnic' : venue.id);
  await breathe();

  function tintWorld(amount, settings) {
    if (Math.abs(amount - lastWorldTint) < .005) return;
    lastWorldTint = amount;
    if (!qteMaterials) {
      qteMaterials = new Map();
      qteRegionColors = new Map();
      for (const root of [architecture, furnishings, tableProps, people]) root.traverse(item => {
        if (!item.isMesh) return;
        // Merged characters carry their palette in COLOR_0, not in the (white)
        // material, so the region attribute is what the tint must darken.
        if (item.userData?.mergedCharacter && item.geometry?.attributes?.color)
          qteRegionColors.set(item, item.geometry.attributes.color.array.slice());
        for (const material of Array.isArray(item.material) ? item.material : [item.material])
          if (material?.color && !qteMaterials.has(material)) qteMaterials.set(material, material.color.clone());
      });
    }
    const tint = amount * (settings?.desaturate ?? .48);
    for (const [material, original] of qteMaterials) {
      const luminance = original.r * .2126 + original.g * .7152 + original.b * .0722;
      material.color.copy(original).lerp(grayTint.setRGB(luminance, luminance, luminance), tint);
    }
    for (const [mesh, original] of qteRegionColors) tintRegionColors(mesh, original, tint);
  }
  function resetProp(prop) {
    if (prop.owner || prop.broken) return;
    prop.releasedAt = null;
    prop.body.position.set(...prop.position);
    prop.body.previousPosition.copy(prop.body.position);
    prop.body.velocity.setZero();
    prop.body.angularVelocity.setZero();
    if (prop.homeQuaternion) prop.body.quaternion.copy(prop.homeQuaternion);
    else prop.body.quaternion.set(0, 0, 0, 1);
    prop.body.aabbNeedsUpdate = true;
    prop.body.wakeUp();
  }

  // Held food that stays at the player's mouth is eaten: it vanishes with a
  // chewing sound and a spray of crumbs in the food's median colour.
  function eatHeldFood(dt) {
    if (!holds.size) return;
    const eye = viewerPosition?.() ?? camera.getWorldPosition(new THREE.Vector3());
    const forward = viewerDirection?.() ?? camera.getWorldDirection(new THREE.Vector3());
    const mouth = mouthPoint(THREE, eye, forward);
    for (const [id, hold] of holds) {
      const { prop } = hold;
      if (!prop.edible && !EDIBLE_PROPS.has(prop.id)) continue;
      if (!mouthTimers.has(id)) mouthTimers.set(id, createMouthTimer());
      const close = gripSurface(THREE, prop.body)(mouth) < EAT.reach;
      if (!mouthTimers.get(id).update(close, dt)) continue;
      const color = medianColor(THREE, prop.mesh);
      holds.delete(id);
      mouthTimers.get(id).reset();
      prop.owner = null;
      prop.broken = prop.eaten = true;
      prop.mesh.visible = false;
      world.removeBody(prop.body);
      crumbs.burst(mouth, color, forward);
      audioCue('eat', mouth, { objectId: prop.audioId ?? prop.id });
      if (id.endsWith('left') || id.endsWith('right')) haptic(id.endsWith('left') ? 'left' : 'right', .35);
    }
  }

  function replaySpeech() {
    if (!voice.state().busy) speech.say(current, true);
  }

  function restockProp(prop) {
    if (prop === heistBottle) return;
    if (props.some(item => item !== prop && !item.broken &&
        item.body.position.distanceTo(new CANNON.Vec3(...prop.position)) < (item.size[0] + prop.size[0]) * .45)) return;
    prop.broken = false;
    prop.mesh.visible = true;
    prop.restockAt = undefined;
    resetProp(prop);
    world.addBody(prop.body);
  }

  const faceTarget = new THREE.Vector3();
  const faceHead = new THREE.Vector3();
  const FACE_RANGE = 6;
  // Cheap per-frame face pass: idle blink + gaze, hidden beyond 6 m. The
  // lip-sync engine can keep writing params through faces.get(key).set(...)
  // without touching this loop.
  function updateFaces(dt) {
    if (viewerPosition) faceTarget.copy(viewerPosition());
    else if (camera) camera.getWorldPosition(faceTarget);
    else faceTarget.set(0, 0, 0);
    for (const character of movingActors) {
      const rig = character.face;
      if (!rig) continue;
      if (!character.actor.visible) { rig.setVisible(false); continue; }
      const head = character.bones.Head;
      if (!head) { rig.setVisible(false); continue; }
      head.getWorldPosition(faceHead);
      const near = faceHead.distanceToSquared(faceTarget) <= FACE_RANGE * FACE_RANGE;
      rig.setVisible(near);
      if (!near) continue;
      if (character === date) rig.set(dateFace());
      rig.update(dt, { lookAt: faceTarget });
    }
  }

  // The date's face: JALI lip sync for the line being spoken (timed by the
  // ElevenLabs character alignment when present, estimated otherwise, jaw
  // driven by the live voice level) plus the current gesture's expression.
  // Blinking stays with the rig's idle blinker.
  const faceParams = neutralFace();
  const lipRelease = neutralFace();
  let lipTrack = null, lipKey = '', releaseAt = 0;
  function dateFace() {
    for (const key in faceParams) faceParams[key] = 0;
    const line = speech.current?.();
    if (line?.text) {
      // Duration is part of the key: lines without alignment are estimated
      // until the audio reports its length, then re-timed once.
      const duration = Number.isFinite(line.duration) && line.duration > 0 ? line.duration : undefined;
      const key = line.text + '|' + (line.alignment ? line.alignment.characters.length : 0) +
        '|' + (duration ? duration.toFixed(1) : '-');
      if (key !== lipKey) {
        lipKey = key;
        lipTrack = createJaliTrack(line.text, line.alignment, { duration });
      }
      lipTrack.sample(line.time ?? 0, faceParams, { level: speech.level?.() ?? .6 });
      Object.assign(lipRelease, faceParams);
      releaseAt = renderedTime;
    } else if (lipTrack) {
      // Let the last pose relax to neutral (~150 ms) instead of snapping shut.
      const keep = Math.exp(-(renderedTime - releaseAt) / .15);
      for (const key in faceParams) faceParams[key] = lipRelease[key] * keep;
      if (keep < .01) { lipTrack = null; lipKey = ''; }
    }
    if (dateActionsEnhanced) {
      // The action's own face layer, over a soft base of the director emotion.
      for (const layer of dateActions.face(renderedTime, current?.emotion)) emotionLayer(layer.name, layer.weight, faceParams);
    } else if (lastGesture && lastGesture !== 'none') {
      const age = renderedTime - gestureStart;
      emotionLayer(lastGesture, Math.min(1, age / .25) * Math.max(0, 1 - Math.max(0, age - 2.2) / .8), faceParams);
    }
    return faceParams;
  }

  function updateChairSeating(view) {
    if (!chairRigs.size) return;
    const phase = view.session.phase;
    const seated = ['seating', 'dialogue', 'ending', 'completed'].includes(phase);
    const occupiedFor = id => {
      if (id === 'player_seat') return seated;
      if (id === 'date_seat') return seated && date.actor.visible;
      if (id === 'chat_near') return seated && actors[2].actor.visible &&
        actors[2].actor.userData.activity === 'seated';
      if (id === 'chat_far') return seated && actors[3].actor.visible &&
        actors[3].actor.userData.activity === 'seated';
      if (id === 'restroom_guest') return actors[1].actor.visible &&
        actors[1].actor.userData.activity !== 'restroom';
      if (id === 'entry_guest') return actors[4].actor.visible && !actors[4].walking;
      return false;
    };
    for (const [id, rig] of chairRigs) {
      rig.setOccupied(occupiedFor(id));
      // The authored anchor follows the body even while the chair is occupied,
      // so NPC routes and the seat IK never read a stale pose.
      rig.syncSeat();
    }
    const playerChair = chairRigs.get('player_seat');
    if (playerChair) playerPoint.set(playerChair.body.position.x, 0, playerChair.body.position.z);
  }

  function speechKey(view) {
    // speechRef is deliberately not part of the key: opening an event clears
    // the reference while keeping the same caption, and that must not look
    // like a new line (it used to replay the previous phrase). A new turn
    // still counts as a new request for the same caption.
    return [view.caption, view.successStep, view.session.turnSequence].join('|');
  }


  function speechSettled(view) {
    return lastSpoken === speechKey(view) && !speech.playing();
  }

  // In VR the HUD anchor eases after the head with a small deadzone, so the
  // peripheral panels stay glanceable instead of rigidly glued to the gaze.
  // On desktop it stays identity under the camera as before.
  function updateHudAnchor(dt) {
    const viewer = getViewer?.();
    if (!isVr() || !viewer) {
      hudRoot.position.set(0, 0, 0);
      hudRoot.quaternion.identity();
      hudAnchorReady = false;
      hudRoot.updateMatrixWorld(true);
      return;
    }
    viewer.getWorldPosition(hudViewerPosition);
    viewer.getWorldQuaternion(hudViewerQuaternion);
    const step = Math.max(0, dt);
    if (!hudAnchorReady) {
      hudAnchorPosition.copy(hudViewerPosition);
      hudAnchorQuaternion.copy(hudViewerQuaternion);
      hudAnchorReady = true;
    } else {
      if (hudAnchorPosition.distanceTo(hudViewerPosition) > HUD_POSITION_DEADZONE) {
        const alpha = 1 - Math.exp(-3.5 * step);
        hudAnchorPosition.lerp(hudViewerPosition, alpha);
      }
      if (hudAnchorQuaternion.angleTo(hudViewerQuaternion) > HUD_DEADZONE_DEG * Math.PI / 180) {
        const alpha = 1 - Math.exp(-3.5 * step);
        hudAnchorQuaternion.slerp(hudViewerQuaternion, alpha);
      }
    }
    const parent = hudRoot.parent;
    if (parent) {
      parent.updateWorldMatrix(true, false);
      parent.getWorldPosition(hudParentPosition);
      parent.getWorldQuaternion(hudParentQuaternion);
    } else {
      hudParentPosition.set(0, 0, 0);
      hudParentQuaternion.identity();
    }
    hudParentInverseQuaternion.copy(hudParentQuaternion).invert();
    hudRoot.position.copy(hudAnchorPosition).sub(hudParentPosition)
      .applyQuaternion(hudParentInverseQuaternion);
    hudRoot.quaternion.copy(hudParentInverseQuaternion).multiply(hudAnchorQuaternion);
    hudRoot.updateMatrixWorld(true);
  }


  function tick(dt, view) {
    if (!hudRoot.visible) hudRoot.visible = true;
    if (!musicStarted) {
      musicStarted = true;
      music.start();
    }
    updateCandyLighting();
    current = view;
    if (streetFog && venueRenderScene && !streetFogMounted) {
      venueRenderScene.fog = streetFog;
      streetFogMounted = true;
    }
    dimDefaultFill();
    npcPhysics.restoreAnimation();
    seatedRecovery.restore();
    tickSeconds = dt;
    const worldDt = view.worldDelta ?? dt;
    npcClock ??= createNpcClocks(view.session.eventSeed);
    const t = view.time;
    if (viewerPosition) playerPosition.copy(viewerPosition());
    else getViewer()?.getWorldPosition(playerPosition);
    updateHudAnchor(dt);
    if (parkWind) updateParkWind(parkWind, t);
    if (bistroScene) bistroScene.update(t);
    const beat = view.beat;
    const eventVisual = beat?.definition.visual ?? beat?.definition.id;
    const eventGesture = EVENT_PRESENTATION[eventVisual]?.gesture;
    const eventAge = beat ? Math.max(0, t - beat.at) : 0;
    const eventBeatKey = beat ? `${beat.definition.id}:${beat.at}` : null;
    if (eventBeatKey !== lastEventBeatKey) {
      lastEventBeatKey = eventBeatKey;
      if (beat) beginEventRun(beat);
      else clearEventRun();
    }
    if (!beat && eventRun) clearEventRun();
    if (eventRun) eventRun.clock += worldDt;
    const qte = view.qte;
    const qteSettings = qteConfig(beat?.definition.id);
    const qteActive = Boolean(qte);
    if (qteActive) {
      qteFocusPoint.fromArray(qteSettings.focus);
      if (eventVisual === 'bathroom_mishap') {
        const focusProp = eventRun?.prop ?? propsById.plate;
        if (focusProp) qteFocusPoint.set(focusProp.mesh.position.x, qteFocusPoint.y, focusProp.mesh.position.z);
      }
    }
    if (qteActive !== lastQteActive) {
      audioCue(qteActive ? 'qte_start' : 'qte_end', qteFocusPoint);
      lastQteActive = qteActive;
      qteMenuLocked = false;
    }
    qteShadeAmount = THREE.MathUtils.damp(qteShadeAmount, qteActive ? 1 : 0, qteActive ? 9 : 5, dt);
    qteShade.material.opacity = qteShadeAmount * (qteSettings?.dim ?? .38);
    qteShade.visible = qteShadeAmount > .01;
    if (qteActive || qteShadeAmount > .001) tintWorld(qteShadeAmount, qteSettings);
    else if (qteMaterials) tintWorld(0);
    if (qteActive) {
      qteSourcePoint.copy(qteFocusPoint);
      if (beat.definition.id === 'water_spill') {
        const cupProp = eventRun?.prop ?? propsById.cup;
        if (cupProp) qteSourcePoint.copy(cupProp.mesh.position).addScaledVector(worldUp, .07);
      }
      if (beat.definition.id === 'dropped_menu') {
        const menuProp = eventRun?.prop ?? propsById.menu;
        if (menuProp) qteSourcePoint.copy(menuProp.mesh.position).addScaledVector(worldUp, .12);
      }
      if (beat.definition.id === 'bathroom_mishap' && eventRun?.prop)
        qteSourcePoint.copy(eventRun.prop.mesh.position).addScaledVector(worldUp, .06);
    }
    qteHalo.visible = qteActive;
    qteFocusLight.intensity = qteShadeAmount * 2.2;
    qteFocusLight.visible = qteShadeAmount > .01;
    if (qteActive) {
      qteHalo.position.copy(qteSourcePoint);
      qteFocusLight.position.copy(qteSourcePoint);
      qteHalo.lookAt(playerPosition);
      qteHalo.scale.setScalar(THREE.MathUtils.clamp(playerPosition.distanceTo(qteSourcePoint) / 2.2, .8, 3.5));
      haloInner.material.color.setHex(qteSettings.color);
      haloOuter.material.color.setHex(qteSettings.color);
      qteFocusLight.color.setHex(qteSettings.color);
      haloInner.material.opacity = .7 + .12 * Math.sin((qte.duration - qte.remaining) * 5);
    }
    // The old synthetic overlay cup is no longer shown: the event drives the
    // real cup prop, and the QTE halo/hit target follows that physical prop.
    qteCup.visible = false;
    if (view.caption !== lastCaption || view.gesture !== lastGesture) {
      lastCaption = view.caption; lastGesture = view.gesture; gestureStart = t;
      dateActions.play(view.gesture, { source: 'llm', at: t });
    }
    const duties = npcClock(t);
    for (let i = 0; i < duties.length; i++) {
      if (actors[i + 1]) actors[i + 1].actor.userData.need = duties[i];
    }
    actors[0].actor.userData.activity = view.departureAt != null ? 'leaving' :
      view.session.phase === 'dialogue' ? 'seated' : 'walking';
    // The park guest stands beside the blanket (see the picnic branch below).
    actors[1].actor.userData.activity = duties[0].active ? 'restroom' : picnic ? 'standing' : 'seated';
    actors[2].actor.userData.activity = duties[1].active ? 'eating' : 'seated';
    actors[3].actor.userData.activity = duties[2].active ? 'talking' : 'seated';
    actors[4].actor.userData.activity = !duties[3].active ? 'away' : duties[3].age < 5 || duties[3].age > 12 ? 'walking' : 'seated';
    const visitorStage = eventRun?.stage?.actor === 'visitor' ? eventRun.stage : null;
    const visitorRoute = visitorStage?.route ?? routes.visitor;
    let visit;
    if (visitorStage && eventRun.id === 'awkward_friend') {
      // Arrival is paced by the friend's own route length; leaving keeps the
      // director's resolve timeline (friendVisitMotion).
      visit = friendVisitMotion(beat, t);
      if (visit.visible && !visit.leaving) {
        const progress = THREE.MathUtils.clamp(eventRun.clock / eventRun.arrivalSeconds, 0, 1);
        visit = { visible: true, arriving: progress < 1, progress };
      }
    } else if (visitorStage) {
      const timeline = stageTimeline(visitorStage, eventRun.clock);
      visit = { visible: !timeline.done, arriving: false, walking: timeline.walking,
        leaving: false, progress: timeline.amount };
    } else {
      visit = friendVisitMotion(beat, t);
    }
    if (visit.visible) visitorDeparting = Boolean(visit.leaving);
    const visitorExit = visitorRoute[0];
    const needsToExit = visitorDeparting && Math.hypot(eventVisitor.actor.position.x - visitorExit[0],
      eventVisitor.actor.position.z - visitorExit[2]) > .07;
    const visitorState = !visit.visible && needsToExit ? { visible: true, leaving: true, progress: 1 } : visit;
    eventVisitor.actor.userData.activity = visitorState.visible ?
      visitorState.arriving || visitorState.leaving && visitorState.progress > 0 ? 'walking' : 'waiting' : 'away';
    eventVisitor.actor.userData.need = { need: 'espera', level: visitorState.visible ? .8 : 0,
      remaining: Math.max(0, (beat?.closesAt ?? t) - t) };
    date.actor.userData.need = { need: 'conforto', level: view.session.relationship.safety / 100,
      remaining: Math.max(0, (beat?.closesAt ?? t) - t) };
    const dateRoute = routes.arrival;
    const moving = view.session.phase === 'arriving';
    const leave = view.departureAt == null ? -1 : t - view.departureAt;
    // Departure timeline (departure-timeline.mjs), from the director: the
    // legacy 0.7 s seat blend, or the park date's authored stand-up / turn.
    const plan = view.departure ?? departurePlan();
    const departing = departureStage(plan, leave);
    const floorDeparture = Boolean(leave >= 0 && plan.floorSeat && dateDeparture);
    if (view.departureAt == null) {
      if (departureState) dateDeparture?.reset();
      departureState = null;
    } else if (floorDeparture && departureState?.at !== view.departureAt) {
      const [x, , z] = seats.date_seat.position;
      dateDeparture.start({ x, z, yaw: seats.date_seat.yaw });
      departureState = { at: view.departureAt, route: null };
    }
    dateActions.setBodyScripted(floorDeparture);
    if (floorDeparture && departing.stage === 'walk' && !departureState.route) {
      // Hand the authored clips to the exit walk: the actor takes the
      // placement they end on, and the in-place clip stays `active` so
      // updateActor cross-fades it into Walk with no root pop.
      const end = dateDeparture.update('walk', 0);
      if (!date.referenceFrozen) {
        date.referenceX = end.x;
        date.referenceZ = end.z;
        date.referenceYaw = end.yaw;
        date.active = dateDeparture.handoffAction() ?? date.active;
        if (date.navigation) date.navigation.recovery = {};
      }
      departureState.route = parkExitRoute([date.referenceX ?? end.x, 0, date.referenceZ ?? end.z],
        { disgust: plan.disgust && dateDeparture.hasTurn });
    }
    const exitRoute = floorDeparture && departureState.route ? departureState.route : [...dateRoute].reverse();
    const exitProgress = departureExitProgress(plan, leave, pathLength(exitRoute));
    const exit = exitRoute.at(-1);
    const atExit = Math.hypot(date.actor.position.x - exit[0], date.actor.position.z - exit[2]) < .07;
    date.actor.visible = view.session.phase !== 'waiting' && !(exitProgress >= 1 && atExit);
    const seated = ['seating', 'dialogue', 'ending', 'completed'].includes(view.session.phase);
    if (floorDeparture && departing.stage !== 'walk' && !date.referenceFrozen && date.actor.visible) {
      // Stand-up (+ leave turn): the clips own the body and the actor root.
      placeScripted(date, dateDeparture.update(departing.stage, departing.clipTime, { base: date.active }), worldDt);
      date.active = null;
      dateDeparture.afterSample();
    } else if (leave >= 0) {
      // Legacy procedural blend; a cushion date without the clips lifts over
      // the same (longer) stand-up time so the timeline still holds.
      const sitting = plan.floorSeat && !dateDeparture ?
        THREE.MathUtils.clamp(1 - leave / plan.standUpEnd, 0, 1) : floorDeparture ? 0 : departing.sitting;
      updateActor(date, exitRoute, exitProgress, departing.stage === 'walk' && exitProgress < 1,
        sitting, worldDt, seats.date_seat.yaw);
    }
    else updateActor(date, dateRoute, (t - 1) / 5.4, moving, seated ? Math.min(1, (t - 6.5) / .9) : 0, worldDt, seats.date_seat.yaw);
    if (view.departureAt == null) departureCueAt = null;
    else if (departureCueAt !== view.departureAt && leave >= plan.cueAt) {
      departureCueAt = view.departureAt;
      // The park has no door to close: the date's exit is heard as footsteps
      // on grass that follow the walking actor. Other venues keep the
      // authored `date_leaves` cue untouched.
      audioCue(departureCueFor({ picnic }), date.actor,
        { follow: date.actor, maxVoices: 1 });
    }
    const flinch = view.reaction && view.reaction.id.startsWith('impact_') && t - view.reaction.at < 1.2;
    if (flinch) date.actor.userData.activity = 'recoiling';
    // Scripted timelines hold their action each frame (they own the clock);
    // the director/LLM gesture is a one-shot started when the line changes.
    if (qteActive && qte.duration - qte.remaining > 1.6)
      dateActions.hold('startle', { source: 'qte', age: qte.duration - qte.remaining - 1.6 });
    const contactAge = eventRun?.contactClock != null ? eventRun.clock - eventRun.contactClock : null;
    if (eventRun?.id === 'awkward_friend' && visitorState.visible && !visitorState.leaving &&
      eventRun.clock >= eventRun.arrivalSeconds - .25 && eventRun.clock < eventRun.arrivalSeconds + 1.15)
      dateActions.hold('look_away', { source: 'event', age: eventRun.clock - eventRun.arrivalSeconds + .25 });
    else if (eventRun && eventGesture && eventRun.id !== 'awkward_friend') {
      // The date reacts to what happened (the cup going over), not to a timer.
      if (contactAge != null && contactAge > .2 && contactAge < 2.9 && beat.phase !== 'cooldown')
        dateActions.hold(eventGesture, { source: 'event', age: (contactAge - .2) % 1.7 });
    } else if (eventGesture && ['animate', 'choice_window'].includes(beat.phase) && t - beat.at < 2.65)
      dateActions.hold(eventGesture, { source: 'event', age: (t - beat.at - 1.1) % 1.7 });
    if (physicalScene.diningState().eating)
      dateActions.hold('eat', { source: 'director', age: physicalScene.diningState().elapsed % 1.5 });
    // Authored reaction sequence (dog poop, caio): the director's clock owns
    // it. Shock (startle) first, then ONE continuous disgust hold — clip held
    // at its peak, sneer face at full weight, head turned away — across the
    // insult and the complaint until he stands to leave.
    const sequence = view.reactionSequence;
    if (sequence && view.departureAt != null && t < view.departureAt) {
      if (sequence.gesture === 'disgust' && sequence.disgustAt != null)
        dateActions.hold('disgust', { source: 'scripted', age: t - sequence.disgustAt });
      else dateActions.hold(sequence.gesture, { source: 'scripted', age: t - sequence.stepAt });
    }
    // Feed the conversation machine its per-frame guards and the speech edges,
    // then read its state. The discrete events (VAD start, turn submit, reply,
    // turn end) arrive from voice.js asynchronously between frames.
    conversation.dialogue(seated && leave < 0 && view.session.phase === 'dialogue');
    conversation.block(qteActive || menuState.held || Boolean(physicalScene.state()) ||
      Boolean(beat && ['qte', 'animate', 'choice_window'].includes(beat.phase)));
    conversation.reflect(view.reflecting);
    const npcSpeakingNow = speech.playing();
    if (npcSpeakingNow !== prevNpcSpeaking) {
      prevNpcSpeaking = npcSpeakingNow;
      if (npcSpeakingNow) conversation.speechStart();
      else conversation.speechEnd();
    }
    conversation.tick();
    dateConversation = conversation.state;
    if (dateActionsEnhanced && conversation.requestSpontaneous()) {
      dateActions.requestSpontaneous(t, { emotion: view.emotion });
      dateConversation = conversation.state;
    }
    // Turning away and walking off, he no longer looks back at the player.
    dateActions.update(t, worldDt, { lookTarget: floorDeparture && departing.stage !== 'standUp' ? null : playerPosition });
    if (seated && leave < 0) date.animation.mood(view.session.relationship, view.intent, view.emotion);
    const head = date.bones.Head;
    const barsEligible = Boolean(head && date.actor.visible && seated && leave < 0 &&
      view.session.phase !== 'completed');
    const activeSkill = physicalScene.state();
    const barsTarget = barsEligible && (!activeSkill || activeSkill.action.type === 'instant') ? 1 : 0;
    feelingBars.material.opacity = THREE.MathUtils.lerp(feelingBars.material.opacity, barsTarget,
      Math.min(1, dt * 9));
    feelingBars.visible = barsEligible && feelingBars.material.opacity > .025;
    if (head && date.actor.visible) {
      head.getWorldPosition(facePoint);
      const forward = new THREE.Vector3(0, -.05, .085).applyQuaternion(date.actor.quaternion);
      facePoint.add(forward);
      optionCenter.copy(facePoint);
      dateForward.copy(playerPosition).sub(optionCenter).setY(0).normalize();
      dateRight.crossVectors(worldUp, dateForward).normalize();
      if (viewerDirection) {
        const alignment = gazeVector.copy(optionCenter).sub(playerPosition).normalize().dot(viewerDirection());
        if (gazeShowsMenu(alignment, gazeVisible)) {
          gazeVisible = true;
          gazeAwayFor = 0;
        } else if (gazeVisible) {
          gazeAwayFor += dt;
          if (gazeAwayFor >= INTERACTION_STYLE.gazeAwaySeconds) gazeVisible = false;
        }
      }
      face.position.copy(facePoint);
      face.aabbNeedsUpdate = true;
      torso.position.copy(facePoint.clone().add(new THREE.Vector3(0,-.36,-.08)));
      torso.aabbNeedsUpdate = true;
    } else {
      facePoint.set(0,-4,0);
      face.position.copy(facePoint);
      torso.position.copy(facePoint);
      face.aabbNeedsUpdate = torso.aabbNeedsUpdate = true;
    }

    const wrist = date.bones.WristR;
    const dateAction = dateActions.current(t);
    dateDrink.visible = Boolean(wrist && !flinch && dateAction?.id === 'sip' && dateAction.age > .18 &&
      dateAction.age < 1.28 && date.actor.visible);
    if (dateDrink.visible) wrist.getWorldPosition(dateDrink.position).add(new THREE.Vector3(0,.06,0));
    const pointingPhone = Boolean(wrist && dateAction?.id === 'check_phone' && dateAction.age > .3 &&
      dateAction.age < 2.6 && date.actor.visible);
    datePhone.visible = pointingPhone;
    if (pointingPhone) {
      wrist.getWorldPosition(datePhonePalm);
      const finger = date.bones.Middle2R ?? date.bones.Index2R;
      if (finger) {
        finger.getWorldPosition(datePhonePalm);
        datePhonePalm.lerp(wrist.getWorldPosition(new THREE.Vector3()), .5);
      }
      datePhone.position.copy(datePhonePalm);
      if (head) {
        head.getWorldPosition(datePhoneHead);
        datePhone.position.lerp(datePhoneHead, .14);
        datePhone.lookAt(datePhoneHead);
      } else datePhone.rotation.set(-.55, date.actor.rotation.y, 0, 'YXZ');
      // Slight tilt back toward the date's eyes so the lit screen reads from the seat.
      datePhone.rotateX(-.18);
    }


    const bathroomTime = duties[0].active ? duties[0].age : 0;
    const bathroomBeat = eventVisual === 'bathroom_mishap' &&
      ['qte','animate','choice_window','resolve','cooldown'].includes(beat.phase);
    const qteProgress = qteActive ? 1 - qte.remaining / qte.duration : 0;
    const doorJolt = bathroomBeat ? Math.max(0, 1 - Math.abs(eventAge - 2.1) / 1.8) : 0;
    const bathroomAngle = qteActive && eventVisual === 'bathroom_mishap' ?
      Math.sin(qteProgress * Math.PI * 12) * (.07 + .06 * Math.sin(Math.PI * qteProgress)) :
      bathroomBeat && beat.choiceId === 'help' ?
        -.72 * THREE.MathUtils.smoothstep(t - beat.resolvedAt, 0, .9) *
          (1 - THREE.MathUtils.smoothstep(t - beat.resolvedAt, 3.2, 4.5)) :
        bathroomBeat ? Math.sin(eventAge * 19) * .12 * doorJolt :
          -(THREE.MathUtils.smoothstep(bathroomTime, 8.1, 9.4) *
          (1 - THREE.MathUtils.smoothstep(bathroomTime, 15.5, 16.8))) * 1.4;
    // The QTE and the guest's bathroom trip drive the same physical hinge the
    // player pushes. This keeps the scripted beat but leaves the leaf a real
    // dynamic body afterwards: no direct rotation is applied.
    if (restroomMechanism) {
      const restroomDrive = Math.min(bathroomAngle || 0, manualDoorAngle(restroom, t));
      if (restroomDrive < -.01) restroomMechanism.drive(restroomDrive, { force: true });
      else restroomMechanism.releaseDrive();
    }
    const bath = bathroomTime < 6 ? 0 : bathroomTime < 11 ? (bathroomTime - 6) / 5 :
      bathroomTime < 14 ? 1 : Math.max(0, 1 - (bathroomTime - 14) / 5);
    const bathSit = bathroomTime < 6 ? THREE.MathUtils.clamp(6 - bathroomTime, 0, 1) :
      THREE.MathUtils.clamp(bathroomTime - 19, 0, 1);
    actors[1].actor.visible = picnic || bath !== 1;
    if (picnic) {
      const [chatA, chatB] = parkChatPair;
      const yawA = Math.atan2(chatB[0] - chatA[0], chatB[2] - chatA[2]);
      const yawB = Math.atan2(chatA[0] - chatB[0], chatA[2] - chatB[2]);
      // The pair alternates: one speaks with the authored Talk loop while the
      // other listens and nods, then they swap.
      const talking = t % 8 < 4;
      actors[1].poseClip = talking ? actors[1].clips.talk : null;
      actors[2].poseClip = talking ? null : actors[2].clips.talk;
      updateActor(actors[1], [chatA], 0, false, 0, worldDt, yawA);
      updateActor(actors[2], [chatB], 0, false, 0, worldDt, yawB);
      actors[1].actor.visible = actors[2].actor.visible = true;
      const listener = talking ? actors[2] : actors[1];
      listener.animation.gesture('nod', t % 2, .65);
      // The dog walker loops continuously over both pedestrian lanes so the
      // dalmatian never despawns at the end of a straight. The dog-poop event
      // freezes the walker in place while the dog squats and the prop is out.
      const walkLength = routeLength(parkDogWalkRoute);
      const rawProgress = (parkDogWalkStart + t * parkDogWalkSpeed / Math.max(.01, walkLength)) % 1;
      const walkProgress = driveDogEvent({ eventVisual, eventAge, beat, walkProgress: rawProgress });
      actors[3].actor.visible = true;
      updateActor(actors[3], parkDogWalkRoute, walkProgress, true, 0, worldDt, 0);
      actors[3].actor.userData.activity = dogEvent ? 'waiting' : 'walking';
      actors[1].actor.userData.activity = talking ? 'talking' : 'listening';
      actors[2].actor.userData.activity = talking ? 'listening' : 'talking';
      // One jogger keeps to the authored track centre line; the other loops
      // the foreground lawn circuit. Both bypass the pedestrian stepper and
      // the route points stay clear of the lawn's fitted colliders.
      for (const jogger of extras) {
        const { lane, angle, circuit, distance } = jogger.jogger;
        let pose;
        if (circuit) {
          pose = closedRoutePose(circuit, distance + t * jogger.routeSpeed);
        } else {
          const meanRadius = Math.max(1, (lane.radius[0] + lane.radius[1]) / 2);
          const theta = angle + t * jogger.routeSpeed / meanRadius;
          pose = joggerPose(lane, theta);
        }
        updateJogger(jogger, pose.position, pose.yaw, worldDt);
        jogger.actor.userData.activity = 'running';
      }
      // Move the dog after its owner: the leash stays tight and the dog does
      // not trail last frame's path.
      parkDog?.update(worldDt);
    } else {
      const returning = bathroomTime >= 14;
      updateActor(actors[1], returning ? [...routes.restroom].reverse() : routes.restroom,
        returning ? 1 - bath : bath, bath > 0 && bath < 1, bathSit, worldDt, seats.restroom_guest.yaw);
      const loudActive = eventRun?.id === 'loud_guest' && eventRun.stage.actor === 'diner' &&
        eventRun.clock >= eventRun.stage.contactTime - .35 &&
        eventRun.clock <= eventRun.stage.contactTime + eventRun.stage.laughSeconds + .5;
      const loudYaw = Math.atan2(playerPosition.x - actors[2].actor.position.x,
        playerPosition.z - actors[2].actor.position.z);
      for (const [index, name] of [[2, 'chat_near'], [3, 'chat_far']]) {
        const seat = seats[name];
        const yaw = index === 2 && loudActive ? loudYaw : seat.yaw;
        updateActor(actors[index], [seat.position], 0, false, 1, worldDt, yaw);
        if (duties[index - 1].active && beat?.phase !== 'animate' && beat?.phase !== 'choice_window' &&
          !(index === 2 && loudActive))
          actors[index].animation.gesture(index === 2 ? 'sip' : 'nod', duties[index-1].age);
      }
    }
    const entryDuty = duties[3];
    const entry = entryDuty.age;
    const guest = entry < 5 ? entry / 5 : entry > 12 ? Math.max(0, 1 - (entry - 12) / 6) : 1;
    const guestSit = THREE.MathUtils.clamp(Math.min(entry - 5, 12 - entry), 0, 1);
    const staff = picnic ? parkVendor : authoredFurnitureScene ? authoredFurnitureScene.layout.staff :
      bistroScene ? [2.84, 0, -6.91] : venue.id === 'bar' ? [4.65, 0, -4.88] : null;
    actors[4].actor.visible = Boolean(staff) || entryDuty.active;
    if (staff) {
      updateActor(actors[4], [staff], 0, false, 0, worldDt, picnic ? 0 : boteco ? Math.PI / 2 : 0);
      const age = (t + 2.2) % 9;
      const work = THREE.MathUtils.smoothstep(age, .9, 1.4) *
        (1 - THREE.MathUtils.smoothstep(age, 4.2, 4.9));
      if (work) {
        const height = picnic ? 1.08 : boteco ? 1.05 : sushi ? 1.29 : 1.04;
        const station = new THREE.Vector3(staff[0] - .14 + .14 * Math.sin(age * 3),
          height + .035 * Math.sin(age * 6), staff[2] + .36);
        actors[4].animation.lean(.12 * work);
        actors[4].animation.reach('R', station, work);
      } else if (age < .9) actors[4].animation.gesture('nod', age, .4);
      actors[4].actor.userData.activity = work ? 'serving' : 'waiting';
    } else if (entryDuty.active) {
      const leaving = entry > 12;
      const seatedAtStart = t - entry < .01 && !leaving;
      const route = seatedAtStart ? [seats.entry_guest.position] :
        leaving ? [...routes.guest].reverse() : routes.guest;
      updateActor(actors[4], route, seatedAtStart ? 0 : leaving ? 1 - guest : guest,
        !seatedAtStart && guest > 0 && guest < 1, seatedAtStart ? 1 : guestSit, worldDt, seats.entry_guest.yaw);
    }
    eventVisitor.actor.visible = visitorState.visible;
    if (!visitorState.visible) visitorDeparting = false;
    if (visitorState.visible) {
      const route = visitorState.leaving ? [...visitorRoute].reverse() : visitorRoute;
      const visitorYaw = visitorStage
        ? visitorStage.faces === 'date' ? Math.atan2(date.actor.position.x - eventVisitor.actor.position.x,
          date.actor.position.z - eventVisitor.actor.position.z) : stanceYawFor(eventVisitor, eventRun)
        : -Math.PI / 2;
      updateActor(eventVisitor, route, visitorState.progress,
        visitorState.leaving ? visitorState.progress > 0 && visitorState.progress < 1 :
          (visitorState.arriving || visitorState.walking),
        0, worldDt, visitorYaw);
      if (eventRun?.id === 'awkward_friend' && !visitorState.leaving) {
        const wave = eventRun.clock - eventRun.arrivalSeconds + .45;
        if (wave >= 0 && wave < 1.4) eventVisitor.animation.gesture('wave', wave, 1.4);
      }
      if (visitorState.leaving && beat?.choiceId === 'introduce')
        eventVisitor.animation.gesture('nod', t - beat.resolvedAt);
    }
    if (!picnic && !boteco) {
      const [entryX, entryZ] = authoredFurnitureScene ? [entrance.position.x + .47, entrance.position.z] :
        bistroScene ? [2.6, 6.1] : [4.19, -7.72];
      const doorProximity = Math.min(...[date, actors[4], eventVisitor].filter(({ actor }) => actor.visible)
        .map(({ actor }) => Math.hypot(actor.position.x - entryX, actor.position.z - entryZ)));
      const angle = -1.50 * (1 - THREE.MathUtils.smoothstep(doorProximity, .40, 1.42));
      const targetAngle = Math.min(angle, manualDoorAngle(entrance, t));
      if (entranceMechanism) {
        if (targetAngle < -.01) entranceMechanism.drive(targetAngle, { force: true });
        else entranceMechanism.releaseDrive();
      }
    }
    const waiterEvent = eventRun && eventRun.stage?.actor === 'waiter' ? eventRun : null;
    const waiterTimeline = waiterEvent ? stageTimeline(waiterEvent.stage, waiterEvent.clock) : null;
    const waiterAtDate = Boolean(waiterTimeline) && !waiterTimeline.done && beat.phase !== 'cooldown';
    const server = actors[5] ?? null;
    const tableMotion = updateTableService(t, worldDt, view.orders, view.session.phase === 'dialogue');
    if (server) {
      server.actor.visible = Boolean(tableMotion) || waiterAtDate;
      if (!tableMotion && waiterAtDate) {
        if (!server.placed) placeOnRouteStart(server, waiterEvent.stage.route);
        const stanceYaw = stanceYawFor(server, waiterEvent);
        updateActor(server, waiterEvent.stage.route, waiterTimeline.amount, waiterTimeline.walking, 0, worldDt, stanceYaw);
      }
    }
    const wrongOrderActive = eventRun?.id === 'wrong_order' && Boolean(eventRun.setdown?.prop);
    // The tray stays lowered at the waiter's side whenever it is carried; it
    // is never raised empty. During table service and the wrong-order event
    // it is visible at hip height; other waiter event choreography hides it.
    trayRig.visible = Boolean(server && server.actor.visible && (tableMotion || wrongOrderActive));
    // The served object is the real prop itself; there is no synthetic mount.
    trayMount.visible = false;
    if (server) {
      server.actor.userData.activity = server.actor.visible ?
        server.walking ? 'walking' : ['turning', 'presenting'].includes(tableMotion?.phase) || waiterAtDate ? 'serving' : 'waiting' : 'away';
      if (trayRig.visible) poseWaiter(server, tableMotion, t);
    }
    updateEventCauses(beat, worldDt);
    if (eventVisual === 'dropped_menu' && beat.phase === 'resolve' && beat.choiceId === 'grab' &&
      lastResolvedMenu !== beat.resolvedAt) {
      lastResolvedMenu = beat.resolvedAt;
      const prop = eventRun?.prop ?? propsById.menu;
      if (prop && !prop.broken) resetProp(prop);
    }
    if (renderedTime < 1 && t >= 1) {
      audioCue('entrance', date.actor.position);
      if (candy === 'hortela') audioCue('mint', date.actor.position);
    }
    if (moving && Math.floor(t * 2) !== Math.floor(renderedTime * 2)) audioCue('step', date.actor);
    if (Math.floor(t / 6) > Math.floor(renderedTime / 6)) {
      const diner = [actors[2], actors[3]][Math.floor(t / 6) % 2];
      if (diner.actor.visible) actorCue('ambience', diner);
    }
    renderedTime = t;

    for (const character of movingActors) if (!character.actor.visible) character.placed = false;
    for (const { character, body } of ambientTargets) {
      if (character.actor.visible && character.bones.Head) {
        if (character.hit && t - character.hit.at < 1.35 && !(character === server && trayRig.visible)) {
          character.animation.reset();
          character.animation.gesture('impact', t - character.hit.at,
            Math.min(1.3, character.hit.speed * .25), character.hit.side);
        }
        const at = character.bones.Head.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0,-.25,0));
        body.position.copy(at);
      } else body.position.set(0,-4,0);
      body.aabbNeedsUpdate = true;
    }
    npcPhysics.prepare(worldDt);
    // The headset presents at 72 Hz, so simulate at that cadence instead of
    // oversampling at 90 Hz. Three substeps cover a slow frame; the director's
    // clock is already clamped by the caller.
    // Bodies resting on or touching a held prop (the cheese on the board, the
    // bread on the plate), as in the bedroom: kept awake every step, since a
    // sleeping rider is solved as infinite mass and pins the held prop.
    let riders = null;
    if (holds.size) {
      const heldBodies = new Set();
      for (const held of holds.values())
        if (held.target && !held.support && held.prop.body.type === CANNON.Body.DYNAMIC) heldBodies.add(held.prop.body);
      riders = collectRiders(heldBodies, world.contacts);
      for (const { bodies } of riders.values()) for (const body of bodies) body.wakeUp();
    }
    for (const [id, held] of holds) {
      if (!held.target) continue;
      // Heavy props (venue chairs) reuse the bedroom's overload timer: one hand
      // sags and drops after ~2 s, a second hand clears the countdown.
      const hands = held.prop.twoHanded ? 2 : 1;
      const load = advanceGripLoad(held.load ?? 0, worldDt, hands, held.prop.profile);
      held.load = load.seconds;
      if (load.drop) { release(id, false); continue; }
      driveHeldBody(held.prop.body, held.target, held.rotation, world.contacts, 8,
        riders?.get(held.prop.body)?.carried);
      held.speed = new THREE.Vector3().copy(held.prop.body.velocity);
    }
    updateChairSeating(view);
    mechanisms.step(worldDt);
    world.step(1 / 72, worldDt, 3);
    mechanisms.sync();
    impacts.update(worldDt);
    birdHeist?.tick(worldDt, view);
    iceBed?.update(worldDt);
    for (const prop of props) {
      if (prop.broken) {
        if (prop === heistBottle) prop.restockAt = undefined;
        else if (prop.restockAt <= world.time) restockProp(prop);
        continue;
      }
      // An escaped heist bottle is gone: hidden and with no body in the world.
      if (prop === heistBottle && !prop.mesh.visible) continue;
      if (prop.cloth) {
        const target = prop.owner ? prop.pull : 0;
        prop.setPull(prop.edge, target, Math.min(1, dt * 12), prop.clothAnchor);
      }
      const at = prop.body.position;
      const outside = picnic
        ? at.x < PARK_RESET_BOUNDS.minX || at.x > PARK_RESET_BOUNDS.maxX ||
          at.z < PARK_RESET_BOUNDS.minZ || at.z > PARK_RESET_BOUNDS.maxZ ||
          at.y < PARK_RESET_BOUNDS.minY
        : bistroScene ? at.y < -.22 || Math.abs(at.x) > 5.25 || at.z < -8 || at.z > 6.55
        : boteco ? at.y < -.35 || at.x < -5.7 || at.x > 4.3 || at.z < -12.65 || at.z > 3.5
        : sushi ? at.y < -.22 || Math.abs(at.x) > 5.30 || at.z < -10.15 || at.z > 2.35
        : at.y < -.22 || Math.abs(at.x) > 6 || at.z > 2.2;
      if (outside) resetProp(prop);
      prop.mesh.position.copy(prop.body.position);
      prop.mesh.quaternion.copy(prop.body.quaternion);
    }
    // Normal impacts and tangential floor contacts have different emitters.
    for (const [id, rig] of chairRigs) {
      const speed = Math.hypot(rig.body.velocity.x, rig.body.velocity.z);
      if (rig.occupied || speed < .22 || t - (lastChairScrape.get(id) ?? -Infinity) < .16) continue;
      lastChairScrape.set(id, t);
      events.emit('impact', {
        bodyA: rig.body, bodyB: null,
        materials: ['wood', floorSurface],
        normalSpeed: speed, impulse: speed * rig.body.mass * .04,
        point: new THREE.Vector3(rig.body.position.x, .02, rig.body.position.z),
        objectIdA: 'chair-' + id, finish: 'scrape'
      });
    }
    eatHeldFood(dt);
    crumbs.tick(dt);
    physicalScene.tick(dt, view);
    if (viewerPosition && viewerDirection)
      liquids.tick(worldDt, mouthPoint(THREE, viewerPosition(), viewerDirection()));
    seatedRecovery.sampleTarget();
    npcPhysics.commit(worldDt);
    hitReactions?.update();
    seatedRecovery.apply(worldDt);
    hitVfx?.update(worldDt, camera);
    if (feelingBars.visible) feelingBars.userData.draw(view.session.relationship, t);
    updateFaces(worldDt);
    candyGlimpseAllowed = !qteActive && !physicalScene.state() &&
      !(beat && ['qte', 'animate', 'choice_window'].includes(beat.phase));
    if (pitizinhaTrip) {
      pitizinhaTrip.tick(dt, { view, talking: Boolean(speech.playing()), caption: view.caption,
        allowScare: candyGlimpseAllowed });
      speech.setDistortion?.(pitizinhaTrip.voiceWarp);
    }
    else candyEffects.tick(dt);
    animateMenu(dt);
    if (!picnic && menuProp && menuState.held && view.canSpeak && !physicalScene.state() && !speech.playing()) voice.resumeMenu();
    const voiceSkill = physicalScene.state();
    const ordering = menuState.held || ['approaching', 'ready', 'presenting'].includes(tableService?.phase);
    const voiceBlocked = view.timeRemaining === 0 || (!view.canSpeak && !(view.reflecting && ordering)) ||
      Boolean(speech.playing()) || Boolean(voiceSkill) || qteActive ||
      Boolean(beat && ['qte', 'animate', 'choice_window'].includes(beat.phase));
    voice.tick(voiceBlocked);
    const voiceState = voice.state();
    micIcon.userData.update(voiceState, dt);
    const objectivesOpen = objectiveHolds.size > 0;
    if (objectivesOpen) objectiveHud.userData.draw(view.objectives, view.objectiveProgress, view.dateStage);
    const completedObjectives = (view.objectives ?? []).filter(item => item.complete).map(item => item.id);
    const newlyCompleted = knownObjectives ? completedObjectives.filter(id => !knownObjectives.has(id)) : [];
    if (newlyCompleted.length) {
      objectiveNotice = newlyCompleted.length === 1 ?
        'Objetivo cumprido · ' + objectiveDefinition(newlyCompleted[0]).label :
        newlyCompleted.length + ' objetivos cumpridos';
      objectiveNoticeUntil = t + 4;
      objectiveToast.userData.draw(newlyCompleted, view.objectiveProgress);
      onObjectiveComplete();
    }
    knownObjectives = new Set(completedObjectives);
    const vrHud = isVr();
    const hudDepth = DATE_HUD.depth;
    const periphery = DATE_HUD.peripheral;
    const atPeriphery = (az, el, depth = hudDepth) =>
      peripheralPlacement({ az, el, depth });

    // Timer: small, upper-left periphery.
    const timerAt = atPeriphery(periphery.timer.az, periphery.timer.el);
    timerHud.position.set(timerAt.x, timerAt.y, timerAt.z);

    // Subtitle/speech block: low, below the date's chin line (~-27 deg), with
    // the speaker/mic header strip still fully below the central cone.
    const captionAt = atPeriphery(0, periphery.captionEl, CAPTION_UI.distance);
    captionRig.position.set(captionAt.x, captionAt.y, captionAt.z);

    // Relationship bars: small upper-right periphery.
    feelingBars.scale.setScalar(DATE_HUD.barsScale);
    const barsAt = atPeriphery(periphery.bars.az, periphery.bars.el);
    feelingBars.position.set(barsAt.x, barsAt.y, barsAt.z);
    feelingBars.rotation.set(0, 0, 0);

    // Objectives: on-demand exception; opens centred in front.
    objectiveHud.position.set(0, 0, -DATE_HUD.objectivesDepth);
    objectiveHud.rotation.set(0, 0, 0);

    // Completion toast / requirement notice: top-centre peripheral band,
    // entirely above the +18 deg central-cone ceiling.
    const toastAt = atPeriphery(0, periphery.toastEl);
    const requirementAt = atPeriphery(0, periphery.requirementEl);
    requirementHud.scale.setScalar(1.3);
    objectiveToast.visible = view.session.phase === 'dialogue' && t < objectiveNoticeUntil &&
      !objectivesOpen && !orderHud.visible;
    objectiveToast.scale.setScalar(1.15);
    objectiveToast.position.set(toastAt.x, toastAt.y, toastAt.z);
    requirementHud.position.set(requirementAt.x, requirementAt.y, requirementAt.z);
    requirementHud.visible = Boolean(view.requirementNotice) && !objectivesOpen && !orderHud.visible;
    if (requirementHud.visible) requirementHud.userData.draw(view.requirementNotice);

    // Notebook hint: lower-left periphery; hidden while the action menu or
    // the objectives panel is open (secondary panel).
    notebookHint.scale.setScalar(1.45);
    const notebookAt = atPeriphery(periphery.notebook.az, periphery.notebook.el);
    notebookHint.position.set(notebookAt.x, notebookAt.y, notebookAt.z);
    notebookHint.visible = !objectivesOpen && menuPresence <= .04;
    notebookHint.userData.draw(objectivesOpen, vrHud, view.objectiveProgress);

    // Relationship delta toast: right periphery below the bars.
    relationshipToast.scale.setScalar(1);
    const relToastAt = atPeriphery(periphery.relationshipToast.az, periphery.relationshipToast.el);
    relationshipToast.position.set(relToastAt.x, relToastAt.y, relToastAt.z);
    timerHud.userData.draw(view.timeRemaining);
    const relationshipChange = view.relationshipDelta;
    relationshipToast.userData.update(relationshipChange, dt);
    if (relationshipChange && Object.values(relationshipChange).some(value => value !== 0)) {
      const overall = relationshipChange.interest + relationshipChange.patience +
        relationshipChange.safety - relationshipChange.awkwardness;
      if (overall) audioCue(overall > 0 ? 'interaction_success' : 'interaction_fail', facePoint,
        { volume: .3, spatial: true });
    }
    if (voiceState.transcript !== lastTranscript) {
      lastTranscript = voiceState.transcript;
      transcriptLines = lastTranscript ? playerCaption.userData.wrap('Você: ' + lastTranscript) : [];
      transcriptStart = t;
      transcriptPage = -1;
    }
    const page = Math.floor((t - transcriptStart) / 6);
    playerCaption.visible = page * 2 < transcriptLines.length;
    if (playerCaption.visible && page !== transcriptPage) {
      transcriptPage = page;
      playerCaption.userData.draw(transcriptLines.slice(page * 2, page * 2 + 2));
    }
    status.scale.y = voiceState.error ? 1.9 : 1;
    status.position.y = playerCaption.visible ? -.414 : -.245;
    const waiterReady = !picnic && tableService?.phase === 'ready';
    const orderHint = !picnic && menuProp ? activeServiceNotice(t) || ((menuState.held || waiterReady) && !qteActive ? (
      voiceState.muted ? 'Microfone mudo · ative para ditar o pedido' :
        voiceState.unavailable ? 'Microfone indisponível neste navegador' :
          voiceState.menuRecording ? '● Microfone aberto · diga o nome do item' :
            speech.playing() ? 'O microfone abre quando a personagem terminar de falar' :
              voiceState.manual ? 'Aperte Falar e diga o nome do item' :
                'Diga o nome do item para pedir') : '') : '';
    if (orderHint !== lastOrderHint) {
      lastOrderHint = orderHint;
      orderHud.visible = Boolean(orderHint);
      if (orderHint) orderHud.userData.draw(orderHint, null, voiceState.menuRecording ? 'recording' : 'default');
    }
    micClock += dt;
    if (micClock >= 1 / 15) {
      micClock = 0;
      const meterLabel = voiceState.muted ? 'Mudo' :
        voiceState.unavailable ? 'Microfone indisponível' :
          voiceState.speaking ? 'Você está falando' :
            voiceState.busy || voiceBlocked ? 'Aguardando resposta' : 'Ouvindo';
      const meterTone = voiceState.muted ? 'muted' :
        voiceState.unavailable ? 'off' :
          voiceState.speaking ? 'speaking' :
            voiceState.busy || voiceBlocked ? 'waiting' : 'listening';
      const shortcut = isVr() ? 'X' : 'M';
      const meterKey = shortcut + meterLabel + '|' + meterTone + '|' + Math.round(voiceState.level * 8);
      if (meterKey !== lastMicKey) {
        lastMicKey = meterKey;
        micMeter.userData.draw([meterLabel, shortcut + (voiceState.muted ? ' · Ativar microfone' : ' · Silenciar')], voiceState.level, meterTone);
      }
    }
    micMeter.visible = view.session.phase === 'dialogue';
    const dateHudVisible = !['waiting', 'completed'].includes(view.session.phase);
    objectiveHud.visible = dateHudVisible && objectivesOpen;
    timerHud.visible = view.session.phase !== 'completed';
    notebookHint.visible = dateHudVisible && !objectivesOpen && menuPresence <= .04;
    relationshipToast.visible = dateHudVisible && relationshipToast.userData.visible;
    const spoken = speechKey(view);
    if (voiceState.busy && !view.successStep) speech.stop();
    else if (spoken !== lastSpoken) {
      lastSpoken = spoken;
      // World events (beat reactions and authored reaction sequences) are the
      // date's event lines: they lock the scene to her voice and drop stale
      // idle chatter instead of queuing behind it.
      const eventLine = Boolean((view.beat && view.beat.phase !== 'cooldown') || view.reactionSequence);
      speech.say(view, view.successStep === 'reply', { role: 'date', event: eventLine });
      if (view.successStep === 'reply') speech.prepare(view.farewellCaption, 'warm');
    }
    const duck = voiceState.busy || voiceState.recording || speech.playing();
    music.tick(dt, { duck });
    const duckLevel = duck ? 1 : 0;
    if (duckLevel !== lastDuck) { lastDuck = duckLevel; duckAudio(duckLevel); }
    if (!picnic && menuProp && menuState.held && view.canSpeak && !physicalScene.state() && !speech.playing()) voice.resumeMenu();
    const skill = physicalScene.state();
    if (!skill) {
      skillMenuLocked = false;
      skillGuide.visible = skillHelp.visible = skillCancel.visible = false;
      tutorialPresence = Math.max(0, tutorialPresence - dt * 5);
      tutorialPanel.visible = tutorialPresence > .02;
    }
    else {
      if (!skillMenuLocked) {
        skillMenuCenter.fromArray(fixedSkillAnchor(playerPosition.toArray(),
          viewerDirection?.().toArray() ?? [0,0,-1]));
        skillMenuFacing.copy(playerPosition).sub(skillMenuCenter).setY(0).normalize();
        skillMenuRight.crossVectors(worldUp, skillMenuFacing).normalize();
        skillMenuLocked = true;
        skillGuideClock = 1;
      }
      const tutorial = skill.stage === 'tutorial';
      tutorialPresence = THREE.MathUtils.clamp(tutorialPresence + dt * (tutorial ? 4 : -5), 0, 1);
      tutorialPanel.visible = tutorialPresence > .02;
      if (tutorialPanel.visible) {
        tutorialPanel.position.copy(skillMenuCenter).addScaledVector(skillMenuRight, .57)
          .addScaledVector(worldUp, .065 - (1 - tutorialPresence) * .045);
        clampViewDistance(tutorialPanel.position, playerPosition, UI_VIEW.minDistance + .49);
        tutorialPanel.lookAt(playerPosition);
        tutorialPanel.scale.setScalar(.94 + tutorialPresence * .06);
        tutorialSurface.material.opacity = tutorialButton.material.opacity = tutorialPresence;
      }
      if (tutorial) {
        const frame = Math.floor(t * 20);
        if (frame !== lastTutorialFrame) {
          tutorialSurface.userData.draw({ info: SKILL_TUTORIALS[skill.action.id],
            vr: isVr(), age: t });
          lastTutorialFrame = frame;
        }
      }
      skillHelp.visible = skill.action.type !== 'instant' && skill.stage !== 'tutorial' && skill.stage !== 'result';
      skillCancel.visible = skill.action.type !== 'instant' && skill.stage !== 'result';
      for (const [item, side] of [[skillHelp, 1], [skillCancel, -1]]) if (item.visible) {
        item.position.copy(skillMenuCenter).addScaledVector(skillMenuRight, side * .63)
          .addScaledVector(worldUp, .37);
        clampViewDistance(item.position, playerPosition, UI_VIEW.minDistance + .07);
        item.lookAt(playerPosition);
        item.userData.draw(item === skillHelp ? '?' : '×', null, item.userData.focused ? 'focus' : 'default');
      }
      skillGuide.visible = skill.action.type !== 'instant' && !tutorial &&
        (skill.stage === 'countdown' || skill.stage === 'result' || skill.feedback?.age < 1.05);
      if (skillGuide.visible) {
        skillGuide.position.copy(skillMenuCenter).addScaledVector(skillMenuRight, -.46)
          .addScaledVector(worldUp, SKILL_UI.guideLift);
        clampViewDistance(skillGuide.position, playerPosition, UI_VIEW.minDistance + .38);
        skillGuide.lookAt(playerPosition);
        skillGuideClock += dt;
        if (skillGuideClock >= .033) { skillGuide.userData.draw(skill); skillGuideClock = 0; }
      }
    }
    // A passive event (dog poop) or a physical-only event (bird heist) asks
    // nothing of the player through the menu: the usual menu stays.
    const eventChoice = beat && !beat.definition.passive && !beat.definition.physicalOnly &&
      ['qte', 'animate', 'choice_window'].includes(beat.phase);
    if (eventChoice || view.session.phase !== 'dialogue') interactionMenu = 'root';
    const contextualChoices = eventChoice ? view.choices : view.choices.filter(choice => choice.id === 'finish');
    const actions = contextualChoices.map(choice => ({
      key: 'choice:' + choice.id,
      label: choice.label,
      event: beat && ['qte', 'animate', 'choice_window'].includes(beat.phase),
      tone: choice.id === 'middle_finger' ? 'danger' : 'default',
      action: () => {
      if (choice.id === 'middle_finger') onGesture?.();
      voice.choose(choice.id);
      }
    }));
    // Gaze-triggered interaction controls shown on desktop and in VR:
    // "Interagir" opens the physical-action categories (pick up/throw/eat),
    // "Centralizar" re-centres the seated view (same as R / VR recenter).
    // Their side layout lives below eye level and slightly smaller
    // (SIDE_MENU_STYLE) so they do not cover background NPCs beside the head.
    const utilities = [];
    if (skill) {
      // Skill scenes use their own spatial controls and tutorial, not the conversation arc.
    } else if (view.session.phase === 'completed') utilities.push({ key: 'exit', label: 'Sair', action: restart });
    else if (view.session.phase === 'dialogue' && !eventChoice && (!voiceState.busy || voiceState.recording)) {
      const availablePhysical = availablePhysicalActions({ phase: view.session.phase, event: beat,
        busy: voiceState.busy || !view.canSpeak || holds.size > 0, time: t,
        lastUsed: physicalScene.lastUsed(), objects: physicalScene.objects() });
      if (interactionMenu === 'root') {
        if (availablePhysical.length) utilities.push({ key: 'interact', label: 'Interagir',
          action: () => { interactionMenu = 'categories'; } });
        if (voiceState.ready && voiceState.manual && !voiceBlocked)
          utilities.push({ key: 'mute',
            label: voiceState.recording ? 'Enviar fala' : 'Falar',
            action: voice.toggle, tone: voiceState.recording ? 'recording' : 'voice' });
      } else if (interactionMenu === 'categories') {
        for (const category of actionCategories.filter(item => availablePhysical.some(action => action.category === item)))
          utilities.push({ key: 'category:' + category, label: category,
            action: () => { interactionCategory = category; interactionMenu = 'actions'; } });
        utilities.push({ key: 'back', label: 'Voltar', action: () => { interactionMenu = 'root'; } });
      } else {
        for (const action of availablePhysical.filter(item => item.category === interactionCategory))
          utilities.push({ key: 'physical:' + action.id, label: action.label,
            action: () => { if (physicalScene.begin(action.id, view)) {
              speech.stop();
              interactionMenu = 'root';
            } } });
        utilities.push({ key: 'back', label: 'Voltar', action: () => { interactionMenu = 'categories'; } });
      }
    }
    const showRecenter = !skill && !eventChoice && view.session.phase === 'dialogue' && interactionMenu === 'root';
    if (showRecenter) utilities.push({ key: 'recenter', label: 'Centralizar', action: recenter });
    const statusLine = voiceState.error ? voiceState.message : [view.reflecting ? 'Ouça a resposta antes de continuar' : '',
      view.session.phase === 'dialogue' && t < objectiveNoticeUntil ? objectiveNotice : '',
      view.round === 'answer' && view.canSpeak ? 'Ela quer ouvir você' : '',
      view.session.phase !== 'dialogue' ? '' : view.timeRemaining === 0 ? 'Avaliando a última resposta…' :
        view.timeRemaining <= 30 ? 'Últimos segundos · faça uma última pergunta ou peça a conta' : '',
      !menuState.held && voiceState.message ? voiceState.message : ''
    ].filter(Boolean).join('  ·  ');
    const subtitleText = speech.subtitle?.() ?? view.caption;
    const label = [subtitleText, view.result, statusLine, ...actions.map(action => action.label),
      ...utilities.map(action => action.label)].join('|');
    if (label !== lastView) {
      lastView = label;
      heading.userData.draw(subtitleText);
      status.visible = Boolean(statusLine);
      if (status.visible) status.userData.draw(statusLine, null, voiceState.error ? 'error' : 'default');
      panelSurface.userData.draw();
    }
    const available = [...actions, ...utilities];
    const eventNeedsChoice = eventChoice;
    menuPresence = THREE.MathUtils.clamp(menuPresence + dt /
      (gazeVisible || eventNeedsChoice ? INTERACTION_STYLE.gazeEnterSeconds : -INTERACTION_STYLE.gazeExitSeconds), 0, 1);
    // Action cards and event choices sit in left/right peripheral columns
    // (~34 deg off-centre), low over the table edge, so the centre stays
    // clear for the date while the cards remain readable and raycastable.
    panel.visible = true;
    const menuCount = available.length;
    const menuCardScale = SIDE_MENU_STYLE.scale;
    const width = cardWidth(Math.max(1, menuCount));
    const leftCount = Math.ceil(menuCount / 2);
    const cardRows = periphery.cards.rowEls;
    const rowStep = cardRows.length > 1 ? cardRows[1] - cardRows[0] : -11;
    const slots = new Array(menuCount);
    for (let i = 0; i < menuCount; i++) {
      const left = i < leftCount;
      const row = left ? i : i - leftCount;
      const el = cardRows[0] + row * rowStep;
      const pos = peripheralPlacement({
        az: (left ? -1 : 1) * periphery.cards.az,
        el,
        depth: hudDepth
      });
      slots[i] = { x: pos.x, y: pos.y, z: pos.z, tilt: 0 };
    }
    hudRoot.updateWorldMatrix(true, false);
    hudRoot.getWorldPosition(cameraWorldPosition);
    hudRoot.getWorldQuaternion(cameraWorldQuaternion);
    panel.updateWorldMatrix(true, false);
    panel.getWorldQuaternion(panelWorldQuaternion);
    panelInverseQuaternion.copy(panelWorldQuaternion).invert();
    const activeKeys = new Set();
    available.forEach((option, index) => {
      activeKeys.add(option.key);
      const card = cards.get(option.key) ?? makeCard(option.key);
      const data = card.userData;
      data.action = option.action;
      if (data.event !== Boolean(option.event)) {
        data.event = Boolean(option.event);
        data.width = 0;
      }
      if (data.text !== option.label || data.width !== width) {
        data.text = option.label;
        drawCard(card, width);
      }
      const slot = slots[index] ?? { x: 0, y: -hudDepth, z: -hudDepth, tilt: 0 };
      cardTargetWorld.set(slot.x, slot.y, slot.z)
        .applyQuaternion(cameraWorldQuaternion).add(cameraWorldPosition);
      data.target.copy(cardTargetWorld);
      panel.worldToLocal(data.target);
      if (data.entering) {
        card.position.copy(data.target);
        data.entering = false;
      }
      card.visible = menuPresence > .04;
      card.position.lerp(data.target, Math.min(1, dt * INTERACTION_STYLE.moveSpeed));
      data.opacity = Math.min(1, data.opacity + dt / INTERACTION_STYLE.enterSeconds);
      const selected = data.focused || t < data.flashUntil;
      if (data.selected !== (t < data.flashUntil)) {
        data.selected = t < data.flashUntil;
        drawCard(card, width);
      }
      data.background.material.opacity = data.opacity * menuPresence * (selected ? 1 : INTERACTION_STYLE.opacity);
      data.label.material.opacity = data.opacity * menuPresence;
      const scale = (data.focused ? INTERACTION_STYLE.focusScale : 1) * menuCardScale;
      card.scale.setScalar(THREE.MathUtils.lerp(card.scale.x, scale, Math.min(1, dt * 14)));
      cardTiltQuaternion.setFromAxisAngle(cardZAxis, slot.tilt);
      card.quaternion.copy(panelInverseQuaternion)
        .multiply(cameraWorldQuaternion).multiply(cardTiltQuaternion);
    });
    for (const [key, card] of cards) {
      if (activeKeys.has(key)) continue;
      const data = card.userData;
      data.action = null;
      data.opacity = Math.max(0, data.opacity - dt / INTERACTION_STYLE.enterSeconds);
      data.background.material.opacity = data.opacity * menuPresence * INTERACTION_STYLE.opacity;
      data.label.material.opacity = data.opacity * menuPresence;
      card.visible = data.opacity > 0 && menuPresence > .04;
    }
    if (view.showResultSummary) failureScreen.update(view, dt);
  }

  // Reused between actors inside a tick: the pedestrian stepper only reads it.
  const occupiedScratch = [];
  const seatGlideSpeed = .6;

  // A scripted base (the park date's authored departure clips) placed the
  // root itself: keep the route reference in step so the walk that follows
  // starts from here, then sample the clips (no seat IK).
  function placeScripted(character, { x, z, yaw }, dt) {
    const { actor } = character;
    character.referenceX = x;
    character.referenceZ = z;
    character.referenceYaw = yaw;
    actor.rotation.set(0, yaw, 0);
    actor.position.set(x, 0, z);
    character.placed = true;
    character.walking = false;
    if (character.navigation) character.navigation.recovery = {};
    animateNpc(character, dt, { moving: false, sitting: 0 });
  }

  function updateActor(character, route, amount, walk, sitting, dt, yaw) {
    const { actor, clips } = character;
    if (!actor.visible) {
      character.placed = false;
      return;
    }
    if (!character.placed && !character.referenceFrozen) {
      character.referenceX = actor.position.x;
      character.referenceZ = actor.position.z;
      character.referenceYaw = actor.rotation.y;
    }
    // Walk the route segments in place: the old slice/map/reduce allocated
    // four arrays per character per frame.
    let totalLength = 0;
    const segments = Math.max(0, route.length - 1);
    for (let i = 0; i < segments; i++) totalLength += Math.hypot(
      route[i][0] - route[i + 1][0], route[i][2] - route[i + 1][2]);
    let distance = THREE.MathUtils.clamp(amount, 0, 1) * totalLength;
    let part = 0;
    while (part < segments - 1) {
      const length = Math.hypot(route[part][0] - route[part + 1][0],
        route[part][2] - route[part + 1][2]);
      if (distance <= length) break;
      distance -= length;
      part++;
    }
    const from = route[part], to = route[part + 1] ?? from;
    const segmentLength = segments ? Math.hypot(from[0] - to[0], from[2] - to[2]) : 0;
    const blend = segmentLength ? distance / segmentLength : 0;
    const goalX = THREE.MathUtils.lerp(from[0], to[0], blend);
    const goalZ = THREE.MathUtils.lerp(from[2], to[2], blend);
    const frozen = character.referenceFrozen === true;
    const x = character.referenceX ?? actor.position.x;
    const z = character.referenceZ ?? actor.position.z;
    occupiedScratch.length = 0;
    for (const other of movingActors) {
      if (other !== character && other.placed && other.actor.visible)
        occupiedScratch.push(other.actor.position);
    }
    const speed = character.routeSpeed ?? (character.isWaiter ? serviceWalkSpeed : 2.45);
    const navigation = character.navigation ??= {};
    const dynamic = character.placed && route.length > 1;
    // Every caller that sits an NPC holds its route at the seat end, so a
    // sitting NPC belongs exactly on the seat. The stepper treats that seat's
    // own chair as an obstacle and used to stop up to 18 cm short, then
    // re-plan an out-and-back detour every 0.8 s while seated. Glide the last
    // stretch straight onto the seat instead.
    const seating = dynamic && !frozen && sitting > 0;
    if (!dynamic || frozen || seating) navigation.recovery = {};
    const path = !frozen && dynamic && !seating ?
      navigateNpc(navigation.recovery ??= {}, x, z, goalX, goalZ, dt, speed, npcSolids, occupiedScratch, route,
        character.bodyRadius, character.arriveRadius) : null;
    const [nextX, nextZ] = frozen ? [x, z] :
      seating ? approachPoint(x, z, goalX, goalZ, seatGlideSpeed * dt) : path?.next ?? [goalX, goalZ];
    Object.assign(navigation, { x, z, goalX, goalZ, nextX, nextZ, dt, maxStep: speed * dt, frozen, seating,
      arrived: !frozen && (seating ? Math.hypot(nextX - goalX, nextZ - goalZ) < .065 : path?.arrived ?? true),
      snapped: path?.snapped ?? false });
    if (!frozen) {
      character.referenceX = nextX;
      character.referenceZ = nextZ;
    }
    const displacement = path?.snapped ? 0 : Math.hypot(nextX - x, nextZ - z);
    const moving = frozen || seating ? false : character.placed ? route.length > 1 && displacement > .001 : walk;
    character.moveDistance = moving ? (character.moveDistance ?? 0) + displacement : 0;
    const targetYaw = frozen ? (character.referenceYaw ?? yaw) :
      moving && character.placed ? Math.atan2(nextX - x, nextZ - z) :
        moving ? Math.atan2(to[0] - from[0], to[2] - from[2]) : yaw;
    if (frozen) {
      // Keep the route stopped while the rig owns the body. Recovery returns
      // to this pose; it does not drag the ragdoll along the old path.
      character.referenceYaw ??= targetYaw;
    } else if (!character.placed) character.referenceYaw = targetYaw;
    else {
      const currentYaw = character.referenceYaw ?? actor.rotation.y;
      const difference = Math.atan2(Math.sin(targetYaw - currentYaw), Math.cos(targetYaw - currentYaw));
      // While walking, the server faces the path direction immediately instead
      // of sweeping the wide body through the table edge or the date on the
      // first departing frame. Stationary turns still ease at 8 rad/s.
      character.referenceYaw = character.isWaiter && moving
        ? targetYaw
        : currentYaw + THREE.MathUtils.clamp(difference, -dt * 8, dt * 8);
    }
    // The physics rig owns the full pose. Reset any previous roll/pitch before
    // the animation reference is sampled so the reference frame cannot drift
    // with the ragdoll.
    actor.rotation.set(0, character.referenceYaw ?? 0, 0);
    actor.position.set(nextX, 0, nextZ);
    character.placed = actor.visible;
    character.walking = moving;
    // A stationary role can hold an authored clip (the chatting pair's Talk
    // loop); `poseClip` is cleared for locomotion again by the caller.
    // The waiter takes her first ~14 cm away from the table in the compact
    // idle pose before the walk stride starts, so the first stride cannot
    // reach back over the tabletop edge.
    const nearTable = Math.hypot(nextX - tableFocusPoint.x, nextZ - tableFocusPoint.z) < 2.1;
    const remaining = Math.hypot(goalX - nextX, goalZ - nextZ);
    const startGlide = character.isWaiter && moving && nearTable && (character.moveDistance ?? 0) < .14;
    const stopGlide = character.isWaiter && moving && nearTable && remaining < .18;
    const clip = moving && !startGlide && !stopGlide ? clips.walk : character.poseClip ?? clips.idle;
    if (clip && clip !== character.active) {
      const previous = character.active;
      clip.reset();
      if (character.isWaiter) {
        // Hard cut for the server: a fading walk stride would leave feet/arms
        // sticking over the tabletop for a few frames beside the table.
        previous?.stop();
        clip.setEffectiveWeight(1).play();
      } else if (previous && previous.isRunning()) {
        previous.fadeOut(.16);
        clip.fadeIn(.16).play();
      } else {
        clip.setEffectiveWeight(1).play();
      }
      character.active = clip;
    }
    if (moving && clip) clip.setEffectiveTimeScale(character.clipTimeScale ??
      walkTimeScale(displacement / Math.max(.01, dt), character.walkSpeed));
    // The date and the waiter must stay smooth; background NPCs sample their
    // skeleton at <= 30 Hz (24 Hz at the headset's 72 Hz). The skip also skips
    // the seat IK pass, which was the most expensive part of the tick for the
    // four seated extras. Walkers and seat transitions sample every frame,
    // and held frames keep the seat height (npc-cadence.mjs).
    animateNpc(character, dt, { moving, sitting });
  }

  // Joggers bypass the pedestrian stepper: the track ellipse stays between
  // the track edges and the foreground circuit is tested clear of the picnic
  // and lawn colliders, so dodging would only pull them off their loops.
  function updateJogger(character, [x, , z], yaw, dt) {
    const { actor, clips } = character;
    actor.visible = true;
    actor.position.set(x, 0, z);
    actor.rotation.set(0, yaw, 0);
    character.placed = true;
    character.walking = true;
    const clip = clips.walk;
    if (clip && clip !== character.active) {
      const previous = character.active;
      clip.reset();
      if (previous && previous.isRunning()) {
        previous.fadeOut(.16);
        clip.fadeIn(.16).play();
      } else {
        clip.setEffectiveWeight(1).play();
      }
      character.active = clip;
    }
    if (clip) clip.setEffectiveTimeScale(character.clipTimeScale ?? 1.8);
    animateNpc(character, dt, { moving: true });
  }

  function waiterHandOffset(server, prop, target, out) {
    const dx = server.actor.position.x - target.x;
    const dz = server.actor.position.z - target.z;
    const length = Math.hypot(dx, dz) || 1;
    const size = prop.size ?? [.1, .05, .1];
    const outDist = waiterHandOutDistance(prop);
    // Grip the dish at its rim: wrist just outside the bounds horizontally and
    // near the top edge vertically, within the 4 cm hand-to-object limit while
    // giving the short stylised arm the reach it needs from beside the table.
    return out.set(dx / length * outDist, handHeightOffset(size), dz / length * outDist);
  }

  /** Wrist -> prop-centre offset while the dish is held on the open palm. */
  function propHoldOffset(prop, out) {
    const size = prop.size ?? [.1, .05, .1];
    // Seat the prop on top of the palm/back of the hand so it is visible from
    // above (not swallowed by the fist) while keeping the wrist <4 cm away.
    return out.set(0, Math.max(.02, size[1] * .5 + .015),
      .045 + Math.min(size[0], size[2]) * .15);
  }

  function poseTrayDown(server, time) {
    const { actor, animation, bones } = server;
    const side = server.serveSide === 'L' ? 'R' : 'L';
    const wrist = bones['Wrist' + side];
    const bob = server.walking ? Math.sin(time * 10) * .005 : 0;
    // Hold the tray at hip height on the side away from the table (nearest
    // table edge normal), so it never overlaps the tabletop or date while
    // turning, presenting or leaving, regardless of the body's facing.
    const surface = tableSurface();
    const px = actor.position.x, pz = actor.position.z;
    const nearX = THREE.MathUtils.clamp(px, surface.minX, surface.maxX);
    const nearZ = THREE.MathUtils.clamp(pz, surface.minZ, surface.maxZ);
    let ux = px - nearX, uz = pz - nearZ;
    let length = Math.hypot(ux, uz);
    if (length < 1e-4) {
      const focus = tableFocus(surface);
      ux = px - focus.x; uz = pz - focus.z;
      length = Math.hypot(ux, uz) || 1;
    }
    ux /= length; uz /= length;
    const yaw = actor.rotation.y;
    const sideSign = side === 'L' ? 1 : -1;
    const vx = sideSign * Math.cos(yaw), vz = -sideSign * Math.sin(yaw);
    const outDistance = .20, sideDistance = .16;
    const trayY = .72 + bob;
    trayWorldScratch.set(
      px + ux * outDistance + vx * sideDistance,
      trayY,
      pz + uz * outDistance + vz * sideDistance
    );
    // The free wrist sits at the tray rim; the 2-bone IK takes a world-space
    // hand target.
    actor.updateMatrixWorld(true);
    trayHandScratch.copy(trayWorldScratch).addScaledVector(worldUp, .05);
    animation.reach(side, trayHandScratch, 1);
    if (wrist) {
      handDirection.set(.02 * (side === 'L' ? 1 : -1), 0, 1).applyQuaternion(actor.quaternion).normalize();
      animation.alignHand(side, handDirection, worldUp, .7);
    }
    actor.updateMatrixWorld(true);
    trayLocalScratch.copy(trayWorldScratch);
    actor.worldToLocal(trayLocalScratch);
    trayRig.position.copy(trayLocalScratch);
    trayRig.rotation.set(0, 0, Math.PI / 2);
  }

  /** Carry the real prop in the serving hand, bone-attached at chest height. */
  function poseCarryProp(server, prop, time) {
    if (!prop?.body) return;
    const { actor, animation, bones } = server;
    const side = server.serveSide ?? 'R';
    const lateral = side === 'R' ? -.17 : .17;
    const wrist = bones['Wrist' + side];
    prop.mesh.visible = true;
    const bob = server.walking ? Math.sin(time * 10) * .006 : 0;
    animation.reach(side, actor.localToWorld(carryWrist.set(lateral, 1.00 + bob, .24)), 1);
    if (wrist) {
      handDirection.set(side === 'R' ? .06 : -.06, .10, 1).applyQuaternion(actor.quaternion).normalize();
      animation.alignHand(side, handDirection, worldUp, 1);
    }
    actor.updateMatrixWorld(true);
    if (wrist) wrist.getWorldPosition(waiterPropPos);
    else waiterPropPos.copy(actor.localToWorld(carryWrist.set(lateral, 1.00 + bob, .24)));
    propHoldOffset(prop, palmOffset).applyQuaternion(actor.quaternion);
    waiterPropPos.add(palmOffset);
    syncServingPose(prop, waiterPropPos, waiterIdentity);
  }

  /**
   * Move the prop and the right hand down together along one monotonic path
   * from the carry position to `rest` (no upward arc, no pop), then retract.
   * `start` is fixed world geometry; 0 <= progress <= 1 is the reach fraction.
   */
  function posePlacement(server, prop, start, rest, progress, age, retract, delivered) {
    const { actor, animation, bones } = server;
    const side = server.serveSide ?? 'R';
    const wrist = bones['Wrist' + side];
    if (!delivered) {
      const eased = THREE.MathUtils.smoothstep(progress, 0, 1);
      waiterPropPos.copy(start).lerp(rest, eased);
      syncServingPose(prop, waiterPropPos, waiterIdentity);
      propHoldOffset(prop, waiterCarryOffset);
      waiterCarryOffset.applyQuaternion(actor.quaternion).negate();
      waiterHandOffset(server, prop, waiterPropPos, waiterWristOffset);
      const blend = THREE.MathUtils.smoothstep(age, 0, .30);
      waiterWristOffset.multiplyScalar(blend).addScaledVector(waiterCarryOffset, 1 - blend);
      handTarget.copy(waiterPropPos).add(waiterWristOffset);
      animation.reach(side, handTarget, 1);
      if (wrist) {
        // Keep the palm flat under the dish (horizontal fingers) so the hand
        // does not curl up over and hide a small prop from the player's eye.
        waiterHandDir.copy(waiterPropPos).sub(handTarget);
        waiterHandDir.y = 0;
        if (waiterHandDir.lengthSq() < 1e-5)
          waiterHandDir.set(0, 0, 1).applyQuaternion(actor.quaternion);
        waiterHandDir.normalize();
        animation.alignHand(side, waiterHandDir, worldUp, 1);
      }
      return;
    }
    const weight = 1 - THREE.MathUtils.smoothstep(retract, 0, 1);
    if (weight <= .01) return;
    waiterHandOffset(server, prop, rest, waiterWristOffset);
    handTarget.copy(rest).add(waiterWristOffset);
    handTarget.x += (actor.position.x - rest.x) * .22 * retract;
    handTarget.z += (actor.position.z - rest.z) * .22 * retract;
    handTarget.y += .10 * retract;
    animation.reach(side, handTarget, weight);
    if (wrist) {
      waiterHandDir.copy(rest).sub(handTarget);
      waiterHandDir.y = 0;
      if (waiterHandDir.lengthSq() < 1e-5)
        waiterHandDir.set(0, 0, 1).applyQuaternion(actor.quaternion);
      waiterHandDir.normalize();
      animation.alignHand(side, waiterHandDir, worldUp, weight);
    }
  }

  function poseWaiter(server, state, time) {
    const { actor, animation } = server;
    const wrong = !state && eventRun?.id === 'wrong_order' ? eventRun : null;
    let lean = 0;
    if (state?.phase === 'presenting' && state.place) {
      const age = time - state.deliveryAt;
      const bendIn = THREE.MathUtils.smoothstep(age, 0, .26);
      const bendOut = 1 - THREE.MathUtils.smoothstep(age, SERVE_TIMING.retractStart, SERVE_TIMING.retractEnd);
      lean = bendIn * bendOut * (state.lean ?? SERVE_TIMING.lean);
    } else if (wrong?.setdown?.startedAt != null) {
      const setdown = wrong.setdown;
      const elapsed = wrong.clock - setdown.startedAt;
      if (!setdown.released) {
        lean = THREE.MathUtils.smoothstep(elapsed, 0, .26) * (setdown.lean ?? SERVE_TIMING.lean);
      } else {
        const straighten = THREE.MathUtils.smoothstep(elapsed,
          SERVE_TIMING.wrongPlaceSeconds + .02,
          SERVE_TIMING.wrongPlaceSeconds + SERVE_TIMING.wrongRetractSeconds);
        lean = (1 - straighten) * (setdown.lean ?? SERVE_TIMING.lean);
      }
    }
    if (lean > .001) animation.lean(lean);
    poseTrayDown(server, time);
    if (state) {
      if (state.place && state.delivered) {
        const age = time - state.deliveryAt;
        const retract = THREE.MathUtils.clamp(
          (age - SERVE_TIMING.retractStart) / Math.max(.01, SERVE_TIMING.retractEnd - SERVE_TIMING.retractStart), 0, 1);
        posePlacement(server, state.place.prop, state.place.start, state.place.rest,
          1, age, retract, true);
      } else if (state.phase === 'presenting' && state.place) {
        const age = time - state.deliveryAt;
        const progress = THREE.MathUtils.clamp(
          (age - SERVE_TIMING.reachStart) / Math.max(.01, SERVE_TIMING.placeEnd - SERVE_TIMING.reachStart), 0, 1);
        posePlacement(server, state.place.prop, state.place.start, state.place.rest,
          progress, age, 0, false);
      } else if (['returning', 'turning'].includes(state.phase) && state.servedProp?.owner === 'waiter') {
        poseCarryProp(server, state.servedProp, time);
      }
      return;
    }
    if (wrong?.setdown?.prop) {
      const setdown = wrong.setdown;
      const prop = setdown.prop;
      if (!setdown.startedAt || !setdown.to || !setdown.from) {
        if (prop.owner === 'waiter') poseCarryProp(server, prop, time);
        return;
      }
      const elapsed = wrong.clock - setdown.startedAt;
      if (!setdown.released) {
        const progress = THREE.MathUtils.clamp(elapsed / Math.max(.01, SERVE_TIMING.wrongPlaceSeconds), 0, 1);
        posePlacement(server, prop, setdown.from, setdown.to, progress, elapsed, 0, false);
      } else {
        const retract = THREE.MathUtils.clamp(
          (elapsed - SERVE_TIMING.wrongPlaceSeconds) / Math.max(.01, SERVE_TIMING.wrongRetractSeconds), 0, 1);
        posePlacement(server, prop, setdown.from, setdown.to, 1, elapsed, retract, true);
      }
    }
  }

  const serviceWalkSpeed = SERVE_TIMING.walkSpeed;
  let serviceNotice = null;
  function announceService(text, time) {
    if (picnic) return;
    serviceNotice = { text, until: time + 4 };
  }
  function activeServiceNotice(time) {
    if (picnic) return '';
    return serviceNotice && time < serviceNotice.until ? serviceNotice.text : '';
  }

  function beginTableService() {
    if (picnic || !actors[5] || tableService || current?.session.phase !== 'dialogue') return;
    const server = actors[5];
    server.placed = false;
    tableService = { order: null };
    travelForService(tableService, 'approaching', routes.service, current.time);
  }

  const pathLength = route => route.slice(1).reduce((sum, point, index) =>
    sum + Math.hypot(point[0] - route[index][0], point[2] - route[index][2]), 0);

  function travelForService(state, phase, route, time) {
    state.phase = phase;
    state.route = route;
    state.startedAt = time;
    state.leg = 0;
    state.travelLimit = 7 + 2 * pathLength(route) / serviceWalkSpeed;
    if (actors[5]) actors[5].navigation = null;
  }

  function preparePlacement(state, server) {
    const prop = state.servedProp;
    state.place = null;
    if (!prop) return;
    const anchor = playerPlaceSetting(venueKey) ?? { x: tableFocusPoint.x, z: tableFocusPoint.z };
    const planned = planReachableServingPlacement(prop, server, [anchor.x, anchor.z]);
    if (!planned) return;
    const { spot, plan, from, facingYaw } = planned;
    state.place = {
      prop, spot,
      rest: new THREE.Vector3(spot.x, spot.y, spot.z),
      start: new THREE.Vector3(),
      plan: { reach: plan.maxDistance, from, verticalDrop: plan.verticalDrop, outDist: plan.outDist }
    };
    state.rest = state.place.rest;
    state.facingYaw = facingYaw;
    // No step-in and no torso bend: the waiter stays upright beside the table
    // and only the serving arm reaches over the edge.
    state.stepIn = 0;
    state.lean = 0;
  }

  function startPresenting(state, server, time) {
    state.phase = 'presenting';
    state.deliveryAt = time;
    if (!state.place) preparePlacement(state, server);
    if (!state.place) return;
    state.place.start.copy(state.servedProp.body.position);
  }

  function updateTableService(time, worldDt, orders, dialogue) {
    if (picnic || !actors[5] || !dialogue) {
      tableService = null;
      return null;
    }
    for (const order of orders ?? []) {
      const reference = order.reference ?? order.turn;
      if (handledOrderTurns.has(reference)) continue;
      handledOrderTurns.add(reference);
      queuedOrders.push(order);
      const item = menuItems.find(entry => entry.id === order.id);
      if (item) announceService('Pedido anotado · ' + item.name, time);
    }
    if (!tableService && (menuState.held || queuedOrders.length)) beginTableService();
    if (!tableService) return null;
    const state = tableService;
    const server = actors[5];
    server.actor.visible = true;
    if (state.phase === 'ready' && queuedOrders.length) {
      state.phase = 'acknowledging';
      state.startedAt = time;
      state.order = queuedOrders.shift();
      const item = menuItems.find(entry => entry.id === state.order.id);
      state.isDrink = item?.category === 'drinks';
      if (item) announceService('Pedido anotado · ' + item.name, time);
    } else if (state.phase === 'ready' && !menuState.held && time >= state.readyAt) {
      travelForService(state, 'leaving', [...routes.service].reverse(), time);
    } else if (state.phase === 'waiting_food' && time >= state.readyAt) {
      const item = menuItems.find(entry => entry.id === state.order?.id);
      const prop = takeServingProp(claimServingProp(
        servingCandidates(venue.id, state.order?.id) ?? SERVING_PROP_MAP[venue.id]?.[state.order?.id]));
      if (!item || !prop) {
        announceService('Não foi possível servir o pedido.', time);
        tableService = null;
        return null;
      }
      state.isDrink = item.category === 'drinks';
      state.servedProp = prop;
      state.servedPropId = prop.id;
      state.place = null;
      state.delivered = false;
      state.setDown = null;
      state.releaseFacingDot = null;
      state.releaseYaw = null;
      state.releaseTime = null;
      travelForService(state, 'returning', [...routes.service], time);
    }
    if (['approaching', 'departing', 'returning', 'leaving'].includes(state.phase)) {
      state.leg ??= 0;
      const from = state.route[state.leg];
      const to = state.route[state.leg + 1] ?? from;
      const placed = server.placed;
      updateActor(server, [from, to], placed ? 1 : 0, true, 0, worldDt, -Math.PI / 2);
      if (time - state.startedAt > state.travelLimit) {
        if (state.order || queuedOrders.length) {
          if (state.phase === 'approaching') queuedOrders.shift();
          announceService('Não foi possível servir o pedido.', time);
        }
        if (state.servedProp && state.servedProp.owner === 'waiter') {
          state.servedProp.owner = null;
          state.servedProp.serving = false;
          releaseDynamic(state.servedProp.body);
        }
        tableService = null;
        return null;
      }
      if (server.navigation.arrived && placed) {
        const end = state.leg === state.route.length - 2;
        if (!end) {
          state.leg++;
          server.navigation.recovery = {};
        } else if (state.phase === 'approaching') {
          state.phase = 'ready';
          state.readyAt = time + 10;
        } else if (state.phase === 'departing') {
          state.phase = 'waiting_food';
          serviceRandom ??= seededRandom((current?.session.eventSeed ?? 1) ^ 0x2f59a15d);
          state.readyAt = time + 4.5 + serviceRandom() * 5.5;
        } else if (state.phase === 'returning') {
          state.phase = 'turning';
          state.turnStartedAt = time;
        } else {
          tableService = null;
          return null;
        }
        if (end) {
          state.stance = [server.referenceX, 0, server.referenceZ];
          if (state.phase === 'turning') preparePlacement(state, server);
        }
      }
    } else {
      const point = state.stance;
      if (!state.facingYaw) {
        const anchor = playerPlaceSetting(venueKey) ?? tableFocusPoint;
        const from = { x: point[0], z: point[2] };
        const base = placementYaw(from, anchor, tableSurface(), .32, .7, server.serveSide ?? servingSide);
        state.facingYaw = safeStanceYaw(server, from, tableSurface(), base);
      }
      // Stay on the stance beside the table for the whole placement; only the
      // serving arm crosses the table edge.
      updateActor(server, [point], 0, false, 0, worldDt, state.facingYaw);
      if (state.phase === 'acknowledging') {
        const elapsed = time - state.startedAt;
        // No forward head nod here: the big stylised head would swing out over
        // the tabletop while she stands upright beside the edge.
        if (elapsed >= .7) travelForService(state, 'departing', [...routes.service].reverse(), time);
      } else if (state.phase === 'turning') {
        const elapsed = time - state.turnStartedAt;
        const turned = Math.abs(yawDelta(server.actor.rotation.y, state.facingYaw)) < .08;
        if (turned || elapsed >= SERVE_TIMING.turnMaxSeconds) {
          startPresenting(state, server, time);
        }
      } else if (state.phase === 'presenting') {
        const age = time - state.deliveryAt;
        if (state.place && !state.delivered && age >= SERVE_TIMING.releaseAt) {
          state.delivered = true;
          state.releaseTime = time;
          state.releaseFacingDot = actorFacingDot(server.actor);
          state.releaseYaw = server.actor.rotation.y;
          state.setDown = state.place.rest.clone();
          if (state.servedProp) {
            releaseServingProp(state.servedProp, state.place.rest);
            physicalScene.markServed(state.servedProp.id, state.isDrink);
          }
          audioCue('interaction_clink', state.place.rest);
        }
        if (age >= SERVE_TIMING.leaveAt) {
          if (!state.delivered) announceService('Não foi possível servir o pedido.', time);
          const route = [...(state.route ?? routes.service)].reverse();
          travelForService(state, 'leaving', route, time);
        }
      }
    }
    return state;
  }

  const handSide = id => id === 'left' || id === 'right' ? id : null;

  function pickup(id, prop, point, rotation, distance, from = point, wrist = null, {
    adaptive = false, gripType = null, gripThickness = 0
  } = {}) {
    if (!prop || prop.broken || holds.has(id) || prop === menuProp && menuReturning) return false;
    if (prop === heistBottle && birdHeist?.active()) {
      if (birdHeist.windowOpen() && birdHeist.hit('recover', handSide(id))) return true;
      if (!birdHeist.windowOpen()) return false;
    }
    if (prop.rig?.occupied) return false;
    if (prop.owner) {
      // Heavy chairs stay draggable with one hand but need a second hand to
      // lift. The second pickup only registers support; the first hand keeps
      // driving the body, so the two-hand rule cannot fight the solver.
      if (prop.heavy && prop.owner !== id && !prop.twoHanded) {
        prop.twoHanded = true;
        holds.set(id, { prop, support: true, start: point.clone() });
        return true;
      }
      return false;
    }
    prop.owner = id;
    prop.twoHanded = false;
    prop.releasedAt = null;
    const offset = new THREE.Vector3().copy(prop.body.position).sub(point).applyQuaternion(rotation.clone().invert());
    const q = rotation.clone().invert().multiply(new THREE.Quaternion().copy(prop.body.quaternion));
    const side = id.endsWith('left') ? 'left' : 'right';
    const shape = prop.kind === 'plate' ? 'plate' : prop.kind === 'cup' || ['coffee-cup', 'beer-mug'].includes(prop.id) ? 'mug' :
      Math.min(...prop.size) < .05 ? 'pinch' : 'wrap';
    if (!adaptive && prop.grip_zones && !prop.cloth && !prop.body.venueGripSurface) {
      const surface = venueGripSurface(THREE, prop.mesh, prop.body);
      const zones = seatVenueGripZones(THREE, prop.grip_zones, surface);
      if (surface && zones.length) {
        prop.body.venueGripSurface = surface;
        prop.grip_zones = zones;
      }
    }
    const grip = adaptive ? {
      anchor: point.clone().sub(new THREE.Vector3().copy(prop.body.position))
        .applyQuaternion(new THREE.Quaternion().copy(prop.body.quaternion).invert()),
      position: point.clone(), orientation: rotation.clone(),
      profile: GRIP_PROFILE[gripType] ?? 'wrap', zone: 'adaptive', type: gripType
    } : (prop.grip_zones && authoredGrip(THREE, prop.body, prop.grip_zones, point, from, rotation, side)) ||
      (!prop.cloth && objectGrip(THREE, prop.body, shape, point, rotation, side));
    const hold = { prop, offset, q, distance, grip, start: point.clone(), adaptive, gripType, load: 0,
      ...(adaptive ? createGraspHoldState(gripType, gripThickness) : {}) };
    // A tracked hand seats the prop in its grip, as in the bedroom: it turns
    // fully into the grip and slides at most a few centimetres toward the
    // real wrist, and the drawn hand snaps the rest.
    if (!adaptive && wrist && grip && !distance && !prop.cloth && prop.id !== 'menu') {
      const seatQ = grip.orientation.clone().invert();
      const seatOffset = wrist.clone().sub(point).applyQuaternion(rotation.clone().invert())
        .sub(grip.position.clone().applyQuaternion(seatQ));
      hold.seat = { offset: offset.clone().add(seatOffset.sub(offset).clampLength(0, .045)), q: seatQ };
    }
    holds.set(id, hold);
    if (prop.cloth) {
      prop.pull = 0;
      prop.edge = grip?.zone;
      prop.clothAnchor = grip?.anchor;
    } else if (prop === menuProp) makeKinematic(prop.body);
    else {
      releaseDynamic(prop.body);
      // Two sleeping bodies have no contact, so wake what rests on or against
      // the prop now; collectRiders keeps it awake from the next step on.
      wakeTouching(prop.body, world.bodies);
    }
    if (prop.id === 'menu') {
      menuState.held = true;
      menuPhysical = isVr();
      menuReading = false;
      menuPickupHeight = prop.body.position.y;
      prop.body.velocity.setZero();
      prop.body.angularVelocity.setZero();
      renderMenuPages();
      if (!menuPhysical) presentMenu();
      beginTableService();
    }
    if (current?.beat && ['qte', 'animate', 'choice_window'].includes(current.beat.phase) &&
      current.beat.presentation?.prop === prop.id)
      voice.choose(current.beat.presentation.action);
    if (prop.id === 'menu') {
      interactionMenu = 'root';
      voice.setMenuHeld(true, !speech.playing());
    }
    return true;
  }

  function menuButtonHit(ray) {
    if (!ray) return null;
    const targets = [tutorialButton, skillHelp, skillCancel].filter(item => item.visible && item.parent?.visible);
    for (const card of cards.values()) {
      if (card.visible && card.userData.action) targets.push(...card.children);
    }
    for (const target of targets) target.updateWorldMatrix(true, false);
    return ray.intersectObjects(targets, false)[0];
  }

  function press(id, ray, rotation, directPoint, grab, wrist = ray.ray.origin) {
    if (failureScreen.visible) {
      if (failureScreen.ready && !grab) restart();
      return true;
    }
    const button = !grab && menuButtonHit(ray);
    if (!grab && button) {
      const card = button.object.userData.card;
      if (card) {
        card.userData.flashUntil = current.time + .18;
        card.userData.selected = true;
        drawCard(card, card.userData.width);
        card.userData.action?.();
      } else button.object.userData.action?.();
      return true;
    }
    if (!grab && micMeter.visible && ray.intersectObject(micMeter).length) {
      micMeter.userData.action();
      return true;
    }
    if (!grab && speech.canSay(current) && ray.intersectObject(heading).length) {
      replaySpeech();
      return true;
    }
    if (pitizinhaTrip?.press(ray, directPoint)) return true;
    const skillState = physicalScene.state();
    if (skillState) {
      if (skillState.action.id === 'toast' && grab) {
        const prop = propsById.cup;
        if (prop.broken) return true;
        if (directPoint && directPoint.distanceTo(prop.mesh.position) < .18)
          return pickup(id, prop, directPoint, rotation, 0);
        const cupHit = ray.intersectObjects([prop.mesh], true)[0];
        if (cupHit && cupHit.distance < 3.8) return pickup(id, prop, cupHit.point, rotation, cupHit.distance);
      }
      return true;
    }
    const qteCupProp = current?.beat?.definition?.id === 'water_spill' ? (eventRun?.prop ?? propsById.cup) : null;
    if (current?.qte && qteCupProp && (ray.intersectObjects([qteCupProp.mesh], true)[0]?.distance < 3.8 ||
      directPoint?.distanceTo(qteCupProp.mesh.position) < .17)) {
      voice.choose('help');
      return true;
    }
    if (birdHeist?.windowOpen()) {
      const intent = birdHeist.rayIntent(ray, 3.8) ?? (directPoint ? birdHeist.pointIntent(directPoint) : null);
      if (intent && birdHeist.hit(intent, handSide(id))) return true;
    }
    const eligible = props.filter(prop => !prop.broken && !prop.owner);
    const hits = ray.intersectObjects(eligible.map(prop => prop.mesh), true);
    const hit = hits[0];
    if (!grab && hit && hit.distance <= 3.8) {
      const basket = propsById.picnic_basket;
      if (basket?.lids.some(lid => lid === hit.object || lid.children.includes(hit.object))) {
        basket.open = !basket.open;
        basket.setOpen(Number(basket.open));
        audioCue(basket.open ? 'basket_open' : 'basket_close', basket.mesh.position,
          { objectId: 'picnic_basket' });
        return true;
      }
    }
    if (directPoint) {
      // Contents before their container: the beer bottle sits inside the ice
      // bucket, so both boxes contain the fingertip. `grabCandidates` prefers
      // the smaller body when the distances tie, which is what a hand actually
      // reaches; picking the bucket drove it through the bottle and shattered
      // it before the liquid could be seen.
      // Every candidate is tried in order, so a refused pickup falls through
      // to the next prop at the hand before the laser fallback below.
      if (grabCandidates(directPoint, .07).some(prop =>
        pickup(id, prop, directPoint, rotation, 0, wrist, id.startsWith('controller') ? null : wrist))) return true;
      if (grab && grabDoorHandle(id, directPoint, rotation)) return true;
    }
    if (!grab) {
      const far = ray.far;
      ray.far = 9.8;
      const doorHit = ray.intersectObjects(roomDoors, true)[0];
      ray.far = far;
      if (doorHit && doorHit.distance < (hit?.distance ?? Infinity)) {
        let door = doorHit.object;
        while (door && !roomDoors.includes(door)) door = door.parent;
        if (door && pressRoomDoor(door)) return true;
      }
    }
    if (!hit || hit.distance > 3.8) return false;
    // The laser considers every prop along the ray, not only the first: a
    // rider is resolved against the prop under it by where the ray lands,
    // and a refused pickup falls through to the next prop behind it.
    const along = [];
    const eligibleByMesh = new Map(eligible.map(prop => [prop.mesh, prop]));
    for (const each of hits) {
      if (each.distance > 3.8) break;
      const prop = propFromHit(each.object, eligibleByMesh);
      if (prop && !along.includes(prop)) along.push(prop);
    }
    return rankGrabCandidates(along, hit.point, stackMeasure)
      .some(prop => pickup(id, prop, hit.point, rotation, hit.distance, ray.ray.origin));
  }

  function focus(ray) {
    if (failureScreen.visible) return;
    const minigameButtons = [tutorialButton, skillHelp, skillCancel].filter(item => item.visible && item.parent?.visible);
    const hit = menuButtonHit(ray);
    const next = hit?.object.userData.card ?? null;
    for (const item of minigameButtons) {
      const focused = hit?.object === item;
      if (item.userData.focused === focused) continue;
      item.userData.focused = focused;
      item.userData.draw(item === tutorialButton ? 'Vamos lá!' : item === skillHelp ? '?' : '×',
        null, focused ? 'focus' : 'default');
    }
    for (const card of cards.values()) {
      const focused = card === next;
      if (focused === card.userData.focused) continue;
      card.userData.focused = focused;
      drawCard(card, card.userData.width);
    }
  }

  function pokeNear(point, activate = false) {
    if (failureScreen.visible) {
      if (activate && failureScreen.ready) restart();
      return true;
    }
    if (activate && pitizinhaTrip?.touch(point)) return true;
    if (birdHeist?.windowOpen() && activate) {
      const intent = birdHeist.pointIntent(point);
      if (intent && birdHeist.hit(intent)) return true;
    }
    const qteCupProp = current?.beat?.definition?.id === 'water_spill' ? (eventRun?.prop ?? propsById.cup) : null;
    if (current?.qte && qteCupProp && point.distanceTo(qteCupProp.mesh.position) < .17) {
      if (activate) voice.choose('help');
      return true;
    }
    for (const item of [tutorialButton, skillHelp, skillCancel]) {
      if (!item.visible || !item.parent?.visible) continue;
      item.worldToLocal(hitTarget.copy(point));
      if (Math.abs(hitTarget.x) < item.userData.hitHalf[0] &&
        Math.abs(hitTarget.y) < item.userData.hitHalf[1] && Math.abs(hitTarget.z) < .085) {
        if (activate) item.userData.action?.();
        return true;
      }
    }
    for (const item of cards.values()) {
      if (!item.visible || !item.userData.action) continue;
      item.worldToLocal(hitTarget.copy(point));
      const halfWidth = item.userData.width / 2, halfHeight = INTERACTION_STYLE.cardHeight / 2;
      if (Math.abs(hitTarget.x) < halfWidth && Math.abs(hitTarget.y) < halfHeight && Math.abs(hitTarget.z) < .023) {
        if (activate) {
          item.userData.flashUntil = current.time + .18;
          item.userData.selected = true;
          drawCard(item, item.userData.width);
          item.userData.action();
        }
        return true;
      }
    }
    if (physicalScene.state()) return true;
    return false;
  }

  // Props a closed hand can take at `point`: the toast cup during the toast
  // minigame, otherwise any free, unbroken table prop.
  function grabbable() {
    if (failureScreen.visible) return [];
    const skill = physicalScene.state();
    const cup = propsById.cup;
    if (skill) return skill.action.id === 'toast' && cup && !cup.broken && !cup.owner ? [cup] : [];
    return props.filter(prop => !prop.broken && !prop.rig?.occupied &&
      // The picnic blanket is scenery, not a prop: it must never be picked up
      // (it is also the floor the rest of the picnic rests on).
      !prop.cloth &&
      (!prop.owner || (prop.heavy && !prop.twoHanded)) &&
      !(prop === menuProp && menuReturning));
  }

  function propDistance(prop, point) {
    if (prop.grasp) {
      prop.grasp.setPose(prop.body.position, prop.body.quaternion);
      return prop.grasp.distance(point);
    }
    prop.colliderSurface ??= gripSurface(THREE, prop.body);
    return prop.colliderSurface(point);
  }

  // Selection measures for stacked props (stack-select.mjs): the physical
  // collider, the visual box and the authored grip zones, never contacts.
  const stackMeasure = {
    // The blanket under the whole picnic is never the intended "lower" prop.
    body: prop => prop.cloth ? null : prop.body,
    // Built per query: gripSurface snapshots the body pose, and props move.
    collider: (prop, point) => gripSurface(THREE, prop.body)(point),
    visual: (prop, point) => prop.grasp ? propDistance(prop, point) : Infinity,
    zone: (prop, point) => gripZoneDistance(prop.body, prop.grip_zones, point)
  };

  function grabCandidates(point, radius = .10) {
    // A hand touching several props (strawberries inside the crate, cutlery on
    // a plate) takes the smaller one: contents before their container. A
    // stacked pair (cheese on the board) is then settled by where the hand
    // is: on the rider takes the rider, at the board's rim takes the board.
    const size = prop => prop.body?.boundingRadius ?? 1;
    const near = grabbable().map(prop => ({ prop, distance: propDistance(prop, point) }))
      .filter(item => item.distance < radius)
      .sort((a, b) => (a.distance < .01 && b.distance < .01 ? size(a.prop) - size(b.prop) : a.distance - b.distance))
      .map(item => item.prop);
    return rankGrabCandidates(near, point, stackMeasure);
  }

  const adaptiveEval = { point: new THREE.Vector3(), normal: new THREE.Vector3() };

  // Score the tracked hand against every nearby grabbable prop. Used for both
  // a precision pinch and a closed-hand wrap; the contact scorer decides.
  function adaptiveTarget(sample, types = null) {
    let best = null;
    let bestScore = 0;
    for (const prop of grabbable()) {
      if (!prop.grasp || !prop.body) continue;
      if (prop.body.position.distanceTo(sample.palm) > GRASP.broadPhase + prop.body.boundingRadius) continue;
      prop.grasp.setPose(prop.body.position, prop.body.quaternion);
      sample.proxy = prop.grasp;
      evaluateGrips(sample, adaptiveEval);
      if (!adaptiveEval.contact || !adaptiveEval.type) continue;
      if (types && !types.includes(adaptiveEval.type)) continue;
      // A stacked pair (bread on the plate) goes to the prop the palm is on
      // or at the rim of, whatever their sizes.
      const [mine, theirs] = best ? [stackMeasure.body(prop), stackMeasure.body(best.prop)] : [];
      if (best && (restsOn(mine, theirs) || restsOn(theirs, mine))) {
        const upper = restsOn(mine, theirs) ? prop : best.prop;
        const intended = preferStackIntent(sample.palm, upper, upper === prop ? best.prop : prop, stackMeasure);
        if (intended !== prop) continue;
      } else if (best) {
        // Contents beat their container: when the hand is inside both proxies,
        // a much smaller prop wins unless the larger scores clearly better.
        const ratio = prop.body.boundingRadius / best.prop.body.boundingRadius;
        const bar = ratio < .6 ? bestScore * .75 : ratio > 1 / .6 ? bestScore / .75 : bestScore;
        if (adaptiveEval.score <= bar) continue;
      }
      bestScore = adaptiveEval.score;
      best = { prop, type: adaptiveEval.type, profile: adaptiveEval.profile, score: adaptiveEval.score,
        thickness: adaptiveEval.thickness, gap: adaptiveEval.gap, point: adaptiveEval.point.clone() };
    }
    sample.proxy = null;
    return best;
  }

  function grabAdaptive(id, sample, from, wrist = null, hit = null) {
    if (holds.has(id)) return false;
    hit ??= adaptiveTarget(sample);
    if (!hit) return false;
    return pickup(id, hit.prop, hit.point, sample.orientation, 0, from, wrist,
      { adaptive: true, gripType: hit.type, gripThickness: hit.thickness });
  }

  function updateGrasp(id, sample) {
    const hold = holds.get(id);
    if (!hold?.adaptive || !hold.prop.grasp) return null;
    hold.prop.grasp.setPose(hold.prop.body.position, hold.prop.body.quaternion);
    sample.proxy = hold.prop.grasp;
    const result = updateGraspHold(hold, sample);
    sample.proxy = null;
    if (result.switched) {
      hold.gripType = result.switched;
      hold.grip.profile = result.profile;
    }
    return result;
  }

  function setGripMode(id, mode) {
    const hold = holds.get(id);
    if (!hold?.adaptive || !mode) return;
    const state = createGraspHoldState(mode, hold.thickness);
    hold.gripType = mode;
    hold.mode = state.mode;
    hold.profile = state.profile;
    hold.grip.profile = GRIP_PROFILE[mode] ?? hold.grip.profile;
  }

  function nearestGrabbable(point, radius = .10) {
    return grabCandidates(point, radius)[0] ?? mechanisms.nearestHandle(point, radius);
  }

  // Closed-hand grab: pick up the prop nearest the palm and seat it in its
  // grip. `from` is where the hand reached from (behind the back of the hand).
  function grabNear(id, point, rotation, from, wrist, radius = .10) {
    if (holds.has(id) || handleGrabs.has(id)) return false;
    if (grabCandidates(point, radius).some(prop => pickup(id, prop, point, rotation, 0, from, wrist))) return true;
    return grabDoorHandle(id, point, rotation);
  }

  function grabDoorHandle(id, point, rotation) {
    if (handleGrabs.has(id) || holds.has(id)) return false;
    const door = mechanisms.nearestHandle(point, .12);
    if (!door?.beginHandleGrab(point, rotation)) return false;
    doorAudio.touch(door.objectId);
    handleGrabs.set(id, door);
    return true;
  }

  function move(id, ray, rotation, directPoint) {
    const door = handleGrabs.get(id);
    if (door && directPoint) {
      doorAudio.touch(door.objectId);
      door.moveHandleGrab(directPoint, rotation);
      return;
    }
    const held = holds.get(id);
    if (!held) {
      const swipe = swipes.get(id);
      if (swipe) handContact(id, ray.ray.at(swipe, new THREE.Vector3()));
      return;
    }
    if (held.support) return;
    if (held.seat) {
      held.offset.lerp(held.seat.offset, .25);
      held.q.slerp(held.seat.q, .25);
    }
    const { prop, offset, q, distance } = held;
    if (prop === menuProp) {
      const point = distance || !directPoint ? ray.ray.at(distance || .65, new THREE.Vector3()) : directPoint;
      if (menuPhysical) {
        held.target = offset.clone().applyQuaternion(rotation).add(point);
        held.rotation = rotation.clone().multiply(q);
      }
      const forward = viewerDirection?.() ?? camera.getWorldDirection(new THREE.Vector3());
      const right = new THREE.Vector3(-forward.z, 0, forward.x).normalize();
      const horizontal = point.dot(right);
      const dx = horizontal - (held.menuLastX ?? horizontal);
      const time = current?.time ?? 0;
      held.menuTravel = menuOpening < .80 || Math.abs(dx) < .002 ? 0 : (held.menuTravel ?? 0) + dx;
      if (Math.abs(held.menuTravel) >= .14 && time >= (held.nextFlipAt ?? 0) &&
        turnMenuPage(-Math.sign(held.menuTravel))) {
        held.nextFlipAt = time + .65;
        held.menuTravel = 0;
      }
      held.menuLastX = horizontal;
      return;
    }
    const point = distance ? ray.ray.at(distance, new THREE.Vector3()) : directPoint.clone();
    if (prop.cloth) {
      prop.pull = blanketPull(THREE, prop.body, held.grip, point.sub(held.start));
      return;
    }
    const target = point.add(offset.clone().applyQuaternion(rotation));
    // A heavy chair is dragged along the floor with one hand; a second hand
    // flips `twoHanded` and lets the same drive lift it.
    if (prop.heavy && !prop.twoHanded) target.y = prop.body.position.y;
    held.target = target;
    held.rotation = rotation.clone().multiply(q);
  }

  function release(id, throwIt = true) {
    if (swipes.delete(id)) npcPhysics.handContact(id, null);
    lastHandContacts.delete(id);
    if (handleGrabs.has(id)) {
      handleGrabs.get(id).endHandleGrab();
      handleGrabs.delete(id);
      return;
    }
    const held = holds.get(id);
    if (!held) return;
    holds.delete(id);
    if (held.support) {
      held.prop.twoHanded = false;
      return;
    }
    // Releasing the driving hand also drops any support hand on the same heavy
    // object; it cannot stay attached to a body nobody is steering.
    if (held.prop.heavy) {
      for (const [otherId, other] of holds) {
        if (other.prop === held.prop && other.support) holds.delete(otherId);
      }
      held.prop.twoHanded = false;
    }
    if (held.prop.id === 'menu') {
      voice.setMenuHeld(false);
      menuState.held = false;
      if (!menuPhysical) {
        menuReturning = true;
        held.prop.owner = null;
        return;
      }
      menuPhysical = false;
    }
    held.prop.owner = null;
    if (held.prop.cloth) return;
    held.prop.releasedAt = throwIt ? current?.time : null;
    held.prop.npcImpactUntil = throwIt ? world.time + 2 : 0;
    // A real throw carries the hand velocity; place-downs do not. Emit the
    // release before the body is handed back so `held.speed` still describes
    // the throw, and let the audio bus scale the whoosh with that speed.
    const throwSpeed = held.speed?.length?.() ?? 0;
    if (throwIt && throwSpeed > .8) {
      events.emit('throw', {
        objectId: held.prop.audioId ?? held.prop.id,
        material: held.prop.material,
        mass: held.prop.body.mass,
        speed: throwSpeed,
        point: new THREE.Vector3().copy(held.prop.body.position),
        follow: held.prop.mesh ?? null
      });
    }
    // Placing an object down must not inherit the kinematic hand-drive
    // velocity; only a real throw carries it (and is still clamped).
    releaseProp(held.prop.body, { throwIt, velocity: held.speed });
  }

  function beginSwipe(id, ray) {
    if (birdHeist?.windowOpen()) {
      const intent = birdHeist.rayIntent(ray, 3.25);
      if (intent && birdHeist.hit(intent, handSide(id))) return true;
    }
    if (physicalScene.state() || current?.session.phase !== 'dialogue' ||
      ray.ray.distanceSqToPoint(facePoint) > .32 ** 2) return false;
    const depth = facePoint.clone().sub(ray.ray.origin).dot(ray.ray.direction);
    if (depth <= 0 || depth > 3.25) return false;
    swipes.set(id, depth);
    npcPhysics.handContact(id, ray.ray.at(depth, new THREE.Vector3()), tickSeconds);
    return true;
  }

  function handContact(id, point) {
    if (point) pitizinhaTrip?.touch(point);
    const previous = lastHandContacts.get(id);
    if (!point) lastHandContacts.delete(id);
    if (point) {
      if (previous && !handleGrabs.has(id) && !holds.has(id)) {
        for (const door of mechanisms.doors.values())
          if (door.push(point, previous, { radius: .07 })) doorAudio.touch(door.objectId);
        for (const rig of chairRigs.values()) rig.push(point, previous);
      }
      lastHandContacts.set(id, point.clone ? point.clone() : new THREE.Vector3(point.x, point.y, point.z));
    }
    npcPhysics.handContact(id, point, tickSeconds);
  }

  function observe() {
    if (!current) return null;
    const names = ['date','bathroom_guest','diner','table_companion','arriving_guest','waiter'];
    const beat = current.beat;
    return {
      dateStage: current.dateStage,
      timeRemaining: current.timeRemaining,
      objectives: current.objectives?.map(({ id, progress, complete }) => ({ id, progress, complete })) ?? [],
      event: beat ? { id: beat.definition.id, phase: beat.phase,
        remaining: Math.max(0, Math.min(90, Math.ceil((beat.closesAt ?? current.time) - current.time))) } : null,
      actors: actors.map(({ actor }, index) => {
        const observed = index === 4 && eventVisitor.actor.visible ? eventVisitor.actor : actor;
        return { id: names[index], activity: observed.userData.activity,
          need: observed.userData.need.need, level: Math.round(observed.userData.need.level * 100),
          remaining: Math.max(0, Math.min(90, Math.ceil(observed.userData.need.remaining))) };
      }),
      // The voice contract only knows these ids; any other held prop (food,
      // picnic items) made the server reject the whole turn, so the date
      // simply never answered.
      held: [...new Set(props.filter(prop => prop.owner && prop.owner !== 'waiter' && VOICE_HELD_IDS.has(prop.id)).map(prop => prop.id))].slice(0, 3),
      impacts: current.impacts ?? [],
      menu: picnic || !menuProp ? null : { page: menuState.page, held: menuState.held,
        waiterNearby: Boolean(tableService && ['approaching', 'ready', 'turning', 'presenting'].includes(tableService.phase)) },
      ...(pitizinhaTrip ? { trip: pitizinhaTrip.observe() } : {})
    };
  }

  function pauseActions() {
    const view = current;
    if (view?.session.phase !== 'dialogue') return [];
    const skill = physicalScene.state();
    if (skill) return [];

    const eventChoice = !view.beat?.definition.passive && !view.beat?.definition.physicalOnly &&
      ['announce', 'animate', 'choice_window'].includes(view.beat?.phase);
    const choices = eventChoice ? view.choices : view.choices.filter(choice => choice.id === 'finish');
    const actions = choices.map(choice => ({ label: choice.label, action: () => voice.choose(choice.id) }));
    if (eventChoice) return actions;
    const microphone = voice.state();
    if (microphone.ready && (microphone.unavailable || microphone.inputSuspended || microphone.needsActivation))
      actions.unshift({ label: 'Reativar microfone', action: voice.toggle });
    else if (microphone.ready && microphone.manual && view.canSpeak)
      actions.unshift({ label: 'Falar', action: voice.toggle });

    for (const action of availablePhysicalActions({ phase: view.session.phase, event: view.beat,
      busy: !view.canSpeak || holds.size > 0, time: view.time,
      lastUsed: physicalScene.lastUsed(), objects: physicalScene.objects() })) {
      actions.push({ label: action.label, action: () => {
        if (physicalScene.begin(action.id, view)) speech.stop();
      } });
    }
    return actions;
  }

  function setPaused(value) {
    paused = value;
    if (!paused) {
      captionRig.visible = true;
      panel.visible = true;
      return;
    }
    // The pause menu is modal: hide the date HUD and action cards so nothing
    // stacks under the menu in desktop or VR. The next tick restores them.
    objectiveHolds.clear();
    captionRig.visible = false;
    objectiveHud.visible = false;
    objectiveToast.visible = false;
    requirementHud.visible = false;
    timerHud.visible = false;
    notebookHint.visible = false;
    relationshipToast.visible = false;
    feelingBars.visible = false;
    panel.visible = false;
    if (speech.playing()) {
      speech.stop();
      // Keep lastSpoken: resuming the pause menu must not replay the line
      // that was already spoken (or deliberately stopped) before the pause.
    }
  }

  function menuHands() {
    if (!menuBook || isVr() || (!menuState.held && !menuReturning)) return null;
    return Object.fromEntries(['left', 'right'].map(side => {
      const x = side === 'left' ? -halfMenuWidth * (1 + 1.8 * menuOpening) : .92 * halfMenuWidth;
      const position = menuBook.localToWorld(new THREE.Vector3(x, -.030, .113));
      const orientation = menuBook.getWorldQuaternion(new THREE.Quaternion())
        .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2));
      return [side, { position, orientation, squeeze: .74, trigger: .30 }];
    }));
  }

  // Skinned-mesh bounds for the waiter placement QA probe (cached vertex sets
  // excluding the serving forearm/hand on the waiter; all vertices for date).
function computeSkinnedBounds(character, excludedBones = null) {
      if (!character?.actor) return null;
      character.actor.updateWorldMatrix(true, true);
      const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
      let count = 0;
      character.actor.traverse(mesh => {
        if (!mesh.isSkinnedMesh || !mesh.geometry?.attributes?.position) return;
        const geometry = mesh.geometry;
        const positions = geometry.attributes.position;
        const skinIndex = geometry.attributes.skinIndex;
        const skinWeight = geometry.attributes.skinWeight;
        let list;
        if (!excludedBones?.length || !skinIndex || !skinWeight || !mesh.skeleton) {
          list = { key: '*', indices: null };
        } else {
          const key = excludedBones.slice().sort().join(',');
          let cache = skinnedVertexCache.get(mesh);
          if (!cache) { cache = new Map(); skinnedVertexCache.set(mesh, cache); }
          list = cache.get(key);
          if (!list) {
            const names = mesh.skeleton.bones.map(bone =>
              (bone.name ?? '').replaceAll(/[^a-zA-Z0-9]/g, ''));
            const excluded = new Set(excludedBones);
            const kept = [];
            for (let i = 0; i < positions.count; i++) {
              // Rigid-part characters carry vertices weighted to bones far from
              // their geometry (Chest especially), so classify each vertex by
              // its DOMINANT bone: only vertices whose strongest influence is
              // in the serving shoulder/arm/hand chain are dropped.
              let bestWeight = -1, dominant = '';
              for (let j = 0; j < 4; j++) {
                const weight = skinWeight.getComponent(i, j);
                if (weight > bestWeight) {
                  bestWeight = weight;
                  dominant = names[skinIndex.getComponent(i, j)];
                }
              }
              if (!excluded.has(dominant)) kept.push(i);
            }
            list = { key, indices: Uint32Array.from(kept) };
            cache.set(key, list);
          }
        }
        mesh.skeleton?.update?.();
        const visit = i => {
          mesh.getVertexPosition(i, skinnedQAProbe).applyMatrix4(mesh.matrixWorld);
          const p = skinnedQAProbe;
          if (p.x < min[0]) min[0] = p.x; if (p.x > max[0]) max[0] = p.x;
          if (p.y < min[1]) min[1] = p.y; if (p.y > max[1]) max[1] = p.y;
          if (p.z < min[2]) min[2] = p.z; if (p.z > max[2]) max[2] = p.z;
          count++;
        };
        if (list.indices) for (let k = 0; k < list.indices.length; k++) visit(list.indices[k]);
        else for (let i = 0; i < positions.count; i++) visit(i);
      });
      return count ? { min, max, count } : null;
    }

  return { group, tick, press, focus, pauseActions, setPaused, speechSettled, music, events, npcPhysics, candyEffects, trip: pitizinhaTrip, faces,
    // Animation-audit QA hook (tools/game-qa/fixes/animation-audit.mjs): live
    // character records with their clip libraries, the seated pose solver and
    // the dog/bird rigs, so the audit can pose any clip deterministically.
    animationQA: () => ({ actors: movingActors, date, dog: parkDog, birdActors: birdHeist?.animationActors?.() ?? [],
      seats, routes, group, people }),
    // Public hook for the later dog-poop event: goTo/play/resume/mode.
    dog: () => parkDog,
    // T14 QA hook (tools/hit-qa/dog-event-live.mjs): force the dog-poop
    // sequence deterministically so the live capture never waits on the seeded
    // scheduler, and expose the poop prop for the grab/throw. `force(null)`
    // hands the sequence back to the beat.
    dogEventQA: () => ({ poop: () => poopProp, dog: () => parkDog,
      force: age => { dogEventForcedAge = age == null ? null : Number(age); } }),
    // World-event QA hook (tools/game-qa/fixes/event-causes.mjs):
    // open any authored event beat immediately, inspect the live actors,
    // table props and event choreography, or reset affected props between
    // deterministic captures.
    eventQA: () => ({
      layout: () => ({ routes, seats: Object.fromEntries(Object.entries(seats).map(([k, v]) =>
        [k, { position: v.position, yaw: v.yaw }])), mainTable, surfaceHeight,
        solids: npcSolids.map(item => ({ position: item.position, size: item.size })),
        menu: Boolean(propsById.menu),
        props: Object.fromEntries(props.filter(item => item.body && item.size).map(item =>
          [item.id, { position: [item.body.position.x, item.body.position.y, item.body.position.z], size: item.size,
            fillL: item.liquid?.fillL ?? null, mass: item.body.mass }])) }),
      inspectProp: id => { const b = propsById[id]?.body; return b && ({ mass: b.mass, invMass: b.invMass, type: b.type,
        linearDamping: b.linearDamping, angularDamping: b.angularDamping, sleepState: b.sleepState, fixedRotation: b.fixedRotation,
        shapes: b.shapes.length, group: b.collisionFilterGroup, mask: b.collisionFilterMask, material: b.material?.name,
        friction: b.material?.friction, linearFactor: b.linearFactor && [b.linearFactor.x, b.linearFactor.y, b.linearFactor.z],
        velocity: [b.velocity.x, b.velocity.y, b.velocity.z] }); },
      poke: (id, v, nudge) => { const b = propsById[id].body; releaseDynamic(b); if (nudge) { b.position.y += .008; b.aabbNeedsUpdate = true; } b.velocity.set(v[0], v[1], v[2]); return true; },
      start(id) {
        return Boolean(voice?.openBeat?.(id));
      },
      choose(id) {
        return Boolean(voice?.choose?.(id));
      },
      reset() {
        clearEventRun();
        lastEventBeatKey = null;
        for (const id of stagePropIds) {
          const prop = propsById[id];
          if (!prop) continue;
          if (prop.owner && holds.has(prop.owner)) release(prop.owner, false);
          prop.broken = false;
          prop.eaten = false;
          if (!world.bodies.includes(prop.body)) world.addBody(prop.body);
          if (prop.mesh) prop.mesh.visible = true;
          resetProp(prop);
          prop.body.sleep();
        }
        const prop = lastWrongOrderProp;
        if (prop) {
          if (prop.owner && holds.has(prop.owner)) release(prop.owner, false);
          prop.owner = null;
          prop.serving = false;
          prop.broken = false;
          prop.eaten = false;
          if (!world.bodies.includes(prop.body)) world.addBody(prop.body);
          if (prop.mesh) prop.mesh.visible = true;
          if (prop.body.type === CANNON.Body.KINEMATIC) releaseDynamic(prop.body);
          resetProp(prop);
          prop.body.sleep();
          lastWrongOrderProp = null;
        }
        waterPuddle.visible = false;
        waterPuddle.scale.setScalar(.001);
        for (const drop of splash) drop.visible = false;
        if (actors[5]) {
          actors[5].actor.visible = false;
          actors[5].placed = false;
          actors[5].navigation = null;
          delete actors[5].routeSpeed;
        }
        eventVisitor.actor.visible = false;
        eventVisitor.placed = false;
        eventVisitor.navigation = null;
        trayRig.visible = false;
        return true;
      },
      state() {
        const beat = current?.beat;
        const propState = id => {
          if (id === 'wrong_dish') {
            const prop = eventRun?.setdown?.prop ?? lastWrongOrderProp;
            if (!prop) return null;
            const body = prop.body;
            return { id, sourceId: prop.id, position: [body.position.x, body.position.y, body.position.z],
              velocity: [body.velocity.x, body.velocity.y, body.velocity.z],
              angularVelocity: [body.angularVelocity.x, body.angularVelocity.y, body.angularVelocity.z],
              speed: body.velocity.length(), angularSpeed: body.angularVelocity.length(),
              visible: Boolean(prop.mesh?.visible), owner: prop.owner ?? null,
              tilt: body.quaternion.vmult(new CANNON.Vec3(0, 1, 0)).y,
              mass: body.mass, bodyType: body.type, sleepState: body.sleepState };
          }
          const prop = propsById[id];
          if (!prop) return null;
          const body = prop.body;
          return { id, position: [body.position.x, body.position.y, body.position.z],
            velocity: [body.velocity.x, body.velocity.y, body.velocity.z],
            angularVelocity: [body.angularVelocity.x, body.angularVelocity.y, body.angularVelocity.z],
            speed: body.velocity.length(), angularSpeed: body.angularVelocity.length(),
            visible: Boolean(prop.mesh?.visible), owner: prop.owner ?? null,
            fillL: prop.liquid?.fillL ?? null, tilt: body.quaternion.vmult(new CANNON.Vec3(0, 1, 0)).y,
            mass: body.mass, bodyType: body.type, sleepState: body.sleepState };
        };
        const propIds = new Set([...stagePropIds, 'wrong_dish']);
        if (eventRun?.propId) propIds.add(eventRun.propId);
        const actorNames = ['date', 'bathroom_guest', 'diner', 'table_companion',
          'arriving_guest', 'waiter'];
        const head = character => {
          if (!character.bones?.Head) return null;
          const point = character.bones.Head.getWorldPosition(new THREE.Vector3());
          return [point.x, point.y, point.z];
        };
        // World positions of the skeleton joints the clearance probe measures
        // (body, arms and hands kept apart: only an arm may cross a table edge).
        const BODY_BONES = ['Head', 'Neck', 'Chest', 'Torso', 'Abdomen', 'Hips', 'UpperLegL', 'UpperLegR',
          'LowerLegL', 'LowerLegR', 'FootL', 'FootR', 'UpperArmL', 'UpperArmR'];
        const ARM_BONES = ['LowerArmL', 'LowerArmR', 'WristL', 'WristR'];
        const joints = character => {
          if (!character.bones) return null;
          const out = {};
          for (const name of [...BODY_BONES, ...ARM_BONES]) {
            const bone = character.bones[name];
            if (!bone) continue;
            const point = bone.getWorldPosition(new THREE.Vector3());
            out[name] = [point.x, point.y, point.z];
          }
          return out;
        };
        const forward = viewerDirection?.() ?? camera?.getWorldDirection?.(new THREE.Vector3()) ?? new THREE.Vector3(0, 0, -1);
        return {
          venueId: venue.id, sceneVariant: venue.sceneVariant ?? venue.id,
          time: current?.time ?? null,
          beat: beat ? { id: beat.definition.id, phase: beat.phase,
            age: current ? current.time - beat.at : 0, choiceId: beat.choiceId ?? null } : null,
          player: [playerPosition.x, playerPosition.y, playerPosition.z],
          playerForward: [forward.x, forward.y, forward.z],
          actors: [...actors.map((character, index) => ({
            name: actorNames[index] ?? ('actor' + index),
            position: [character.actor.position.x, character.actor.position.y, character.actor.position.z],
            head: head(character), joints: joints(character),
            yaw: character.actor.rotation.y, visible: character.actor.visible,
            activity: character.actor.userData.activity ?? null,
            walking: Boolean(character.walking)
          })), {
            name: 'visitor',
            position: [eventVisitor.actor.position.x, eventVisitor.actor.position.y, eventVisitor.actor.position.z],
            head: head(eventVisitor), joints: joints(eventVisitor),
            yaw: eventVisitor.actor.rotation.y, visible: eventVisitor.actor.visible,
            activity: eventVisitor.actor.userData.activity ?? null,
            walking: Boolean(eventVisitor.walking)
          }],
          props: Object.fromEntries([...propIds].map(id => [id, propState(id)])
            .filter(([, value]) => value)),
          event: eventRun ? {
            id: eventRun.id, clock: eventRun.clock, causeActor: eventRun.stage.actor,
            propId: eventRun.propId, contactClock: eventRun.contactClock,
            impulseAtClock: eventRun.impulseAtClock, animated: eventRun.animated,
            handDistance: eventRun.handDistance, caught: Boolean(eventRun.caught),
            phase: eventRun.timeline?.phase ?? null, servedPropId: eventRun.servedPropId ?? null,
            setdown: eventRun.setdown ? { released: eventRun.setdown.released,
              startedAt: eventRun.setdown.startedAt, releasedAt: eventRun.setdown.releasedAt ?? null,
              releasedFacingDot: eventRun.setdown.releasedFacingDot ?? null,
              releasedYaw: eventRun.setdown.releasedYaw ?? null } : null
          } : null,
          puddle: { visible: waterPuddle.visible, scale: waterPuddle.scale.x }
        };
      }
    }),
    skinnedBoundsForQA: computeSkinnedBounds,
    // Waiter/serve QA hook (tools/game-qa/fixes/waiter-serve.mjs): cast,
    // menu presence and a deterministic full table-service cycle.
    serveQA: () => {
      const skinQA = () => {
        const srv = actors[5];
        if (!srv?.actor) return null;
        const side = srv.serveSide ?? servingSide;
        const excluded = new Set(['LowerArm' + side, 'Wrist' + side, 'Middle2' + side,
          'Index2' + side, 'Pinky2' + side]);
        const meshes = [];
        srv.actor.traverse(mesh => {
          if (!mesh.isSkinnedMesh) return;
          const g = mesh.geometry.attributes;
          const names = mesh.skeleton.bones.map(b => (b.name ?? '').replaceAll(/[^a-zA-Z0-9]/g, ''));
          const si = g.skinIndex, sw = g.skinWeight;
          let any = 0, dom = 0, maxW = 0;
          if (si && sw) for (let i = 0; i < g.position.count; i++) {
            let w = 0;
            for (let j = 0; j < 4; j++) {
              if (excluded.has(names[si.getComponent(i, j)])) w += sw.getComponent(i, j);
            }
            if (w > 0) { any++; if (w > maxW) maxW = w; if (w > .5) dom++; }
          }
          // Debug: dominant-bone vertex counts, and current-pose bounds per
          // dominant bone (excluding serving forearm/hand).
          const perBone = {};
          const worldPerBone = {};
          let lowestZ = null;
          const farChest = { count: 0, min: [9,9,9], max: [-9,-9,-9], colors: {} };
          const colorAttr = g.color;
          srv.actor.updateWorldMatrix(true, true);
          mesh.skeleton?.update?.();
          const v = new THREE.Vector3();
          for (let i = 0; i < g.position.count; i++) {
            let best = 0, bw = -1, wEx = 0;
            for (let j = 0; j < 4; j++) {
              const w = sw.getComponent(i, j);
              if (w > bw) { bw = w; best = si.getComponent(i, j); }
              if (excluded.has(names[si.getComponent(i, j)])) wEx += w;
            }
            const bn = names[best];
            perBone[bn] = (perBone[bn] ?? 0) + 1;
            {
              const wp = mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
              const wb = worldPerBone[bn] ??= { min: [9,9,9], max: [-9,-9,-9], count: 0 };
              wb.count++;
              if (wp.x < wb.min[0]) wb.min[0] = wp.x; if (wp.x > wb.max[0]) wb.max[0] = wp.x;
              if (wp.y < wb.min[1]) wb.min[1] = wp.y; if (wp.y > wb.max[1]) wb.max[1] = wp.y;
              if (wp.z < wb.min[2]) wb.min[2] = wp.z; if (wp.z > wb.max[2]) wb.max[2] = wp.z;
            }
            if (bn === 'Chest') {
              const rx = g.position.getX(i), ry = g.position.getY(i), rz = g.position.getZ(i);
              if (Math.hypot(rx, rz) > .25) {
                farChest.count++;
                farChest.min = [Math.min(farChest.min[0], rx), Math.min(farChest.min[1], ry), Math.min(farChest.min[2], rz)];
                farChest.max = [Math.max(farChest.max[0], rx), Math.max(farChest.max[1], ry), Math.max(farChest.max[2], rz)];
              }
            }
            if (wEx > .01) continue;
            if (wEx > .01) continue;
            const raw = [g.position.getX(i), g.position.getY(i), g.position.getZ(i)];
            const wts = [0,1,2,3].map(j => [names[si.getComponent(i, j)], +sw.getComponent(i, j).toFixed(2)]);
            mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
            if (!lowestZ || v.z < lowestZ.z) lowestZ = { x: +v.x.toFixed(3), y: +v.y.toFixed(3), z: +v.z.toFixed(3), bone: bn, raw: raw.map(n => +n.toFixed(2)), wts, color: colorAttr ? [colorAttr.getX(i), colorAttr.getY(i), colorAttr.getZ(i)].map(n => +n.toFixed(2)) : null };
          }
          meshes.push({ name: mesh.name, count: g.position.count, bones: names, any, dom, maxW, side, perBone, worldPerBone, lowestZ, farChest });
        });
        return { side, excluded: [...excluded], meshes };
      };
      const cast = () => ({
        venueKey, server: actors[5]?.characterKey ?? null,
        counter: actors[4]?.characterKey ?? null,
        actorKeys: actors.map(character => character.characterKey),
        visitor: eventVisitor.characterKey,
        extras: extras.map(character => character.characterKey),
        hasServer: Boolean(actors[5])
      });
      const menu = () => ({ present: Boolean(propsById.menu), id: propsById.menu ? 'menu' : null });
      const propInfo = prop => prop ? {
        id: prop.id,
        registered: props.includes(prop) && propsById[prop.id] === prop,
        hasGripZones: Boolean(prop.grip_zones?.length),
        hasBody: Boolean(prop.body),
        size: prop.size ? [...prop.size] : null,
        position: [prop.body.position.x, prop.body.position.y, prop.body.position.z],
        bottom: prop.body.position.y - (prop.size?.[1] ?? 0) / 2,
        tableTop: mainTable.y,
        inside: Boolean(prop.size) && placementInside(tableSurface(), prop.body.position.x,
          prop.body.position.z, prop.size),
        visible: Boolean(prop.mesh?.visible), owner: prop.owner ?? null,
        bodyType: prop.body.type, sleepState: prop.body.sleepState,
        speed: prop.body.velocity.length(), angularSpeed: prop.body.angularVelocity.length()
      } : null;
      const state = () => {
        const service = tableService;
        const server = actors[5] ?? null;
        const prop = service?.servedProp ?? null;
        const bone = name => {
          const item = server?.bones?.[name];
          if (!item) return null;
          const p = item.getWorldPosition(new THREE.Vector3());
          return [p.x, p.y, p.z];
        };
        const trayY = trayRig.visible ? trayRig.getWorldPosition(new THREE.Vector3()).y : null;
        const wrong = eventRun?.id === 'wrong_order' ? eventRun : null;
        const side = server?.serveSide ?? servingSide;
        const waiterVisible = Boolean(server?.actor.visible);
        const servingExcluded = ['Shoulder' + side, 'UpperArm' + side, 'LowerArm' + side,
          'Wrist' + side, 'Middle2' + side, 'Index2' + side, 'Pinky2' + side];
        const bodyBox = waiterVisible ? computeSkinnedBounds(server, servingExcluded) : null;
        const dateBox = waiterVisible ? computeSkinnedBounds(date, null) : null;
        const bonePos = name => {
          const item = server?.bones?.[name];
          if (!item) return null;
          const p = item.getWorldPosition(new THREE.Vector3());
          return [p.x, p.y, p.z];
        };
        let bendDeg = null, spineBendDeg = null, chestBendDeg = null;
        if (waiterVisible && server?.bones?.Chest) {
          const wp = name => server.bones[name]?.getWorldPosition(new THREE.Vector3()) ?? null;
          const segTilt = (a, b) => {
            if (!a || !b) return null;
            const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
            return Math.atan2(Math.hypot(dx, dz), Math.max(1e-6, dy)) * 180 / Math.PI;
          };
          const torso = wp('Torso'), chestBone = wp('Chest'), neck = wp('Neck');
          // Each bone's local +Y runs up the spine; the Chest->Neck segment is
          // rotated by the accumulated Abdomen+Torso+Chest lean (total bend).
          spineBendDeg = segTilt(torso, chestBone);
          chestBendDeg = neck ? segTilt(chestBone, neck) : spineBendDeg;
          bendDeg = Math.max(spineBendDeg ?? 0, chestBendDeg ?? 0);
        }
        let trayBox = null;
        if (trayRig.visible) {
          const box = new THREE.Box3().setFromObject(trayRig);
          trayBox = { minX: box.min.x, maxX: box.max.x, minY: box.min.y, maxY: box.max.y,
            minZ: box.min.z, maxZ: box.max.z };
        }
        const cameraPosition = camera?.getWorldPosition
          ? camera.getWorldPosition(new THREE.Vector3()) : playerPosition.clone();
        return {
          venueKey, picnic, phase: service?.phase ?? null,
          delivered: Boolean(service?.delivered), orderId: service?.order?.id ?? null,
          servedPropId: service?.servedPropId ?? prop?.id ?? null,
          served: propInfo(prop),
          setDown: service?.setDown ? service.setDown.toArray() : null,
          releaseFacingDot: service?.releaseFacingDot ?? null,
          releaseYaw: service?.releaseYaw ?? null,
          releaseTime: service?.releaseTime ?? null,
          deliveryAt: service?.deliveryAt ?? null,
          phaseAge: service?.phase === 'presenting' && current ? current.time - service.deliveryAt : null,
          itemId: service?.order?.id ?? null,
          isDrink: Boolean(service?.isDrink),
          time: current?.time ?? null,
          surface: tableSurface(), tableTop: mainTable.y, surfaceHeight,
          wrongOrder: wrong?.setdown ? {
            prop: propInfo(wrong.setdown.prop),
            startedAt: wrong.setdown.startedAt ?? null,
            released: Boolean(wrong.setdown.released),
            releasedAt: wrong.setdown.releasedAt ?? null,
            releasedFacingDot: wrong.setdown.releasedFacingDot ?? null,
            releasedYaw: wrong.setdown.releasedYaw ?? null,
            to: wrong.setdown.to ? wrong.setdown.to.toArray() : null,
            from: wrong.setdown.from ? wrong.setdown.from.toArray() : null,
            desiredYaw: wrong.setdown.desiredYaw ?? null,
            clock: wrong.clock, contactClock: wrong.contactClock ?? null
          } : null,
          camera: [cameraPosition.x, cameraPosition.y, cameraPosition.z],
          plan: service?.place?.plan ? {
            reach: service.place.plan.reach,
            from: [service.place.plan.from.x, service.place.plan.from.z],
            verticalDrop: service.place.plan.verticalDrop,
            outDist: service.place.plan.outDist
          } : null,
          waiter: server ? {
            key: server.characterKey, visible: server.actor.visible,
            position: [server.actor.position.x, server.actor.position.y, server.actor.position.z],
            yaw: server.actor.rotation.y, walking: Boolean(server.walking),
            activity: server.actor.userData.activity ?? null,
            armReach: server.armReach,
            shoulderLocal: server.shoulderLocal,
            servingSide: server.serveSide ?? 'R',
            forwardDot: facingDot(server.actor.rotation.y,
              { x: server.actor.position.x, z: server.actor.position.z }, tableFocusPoint),
            wristR: bone('WristR'), middleR: bone('Middle2R'),
            wristL: bone('WristL'), middleL: bone('Middle2L'),
            servingWrist: bone('Wrist' + (server.serveSide ?? 'R')),
            servingMiddle: bone('Middle2' + (server.serveSide ?? 'R')),
            trayWrist: bone('Wrist' + ((server.serveSide ?? 'R') === 'R' ? 'L' : 'R')),
            chest: bone('Chest'), head: bone('Head'), neck: bone('Neck'), hips: bone('Hips'),
            torso: bone('Torso'), abdomen: bone('Abdomen'),
            shoulderR: bone('UpperArmR'), shoulderL: bone('UpperArmL'),
            elbowR: bone('LowerArmR'), elbowL: bone('LowerArmL'),
            bendDeg, spineBendDeg, chestBendDeg,
            bodyBox, dateBox, trayBox,
            trayVisible: Boolean(trayRig.visible), trayY
          } : null
        };
      };
      const bounds = () => props.filter(item => item.body && item.size).map(item => {
        const box = propHorizontalBounds(item);
        const p = item.body.position;
        return { id: item.id, position: [p.x, p.y, p.z], size: [...item.size],
          minX: box.minX, maxX: box.maxX, minZ: box.minZ, maxZ: box.maxZ,
          bottom: p.y - item.size[1] / 2, top: p.y + item.size[1] / 2,
          visible: Boolean(item.mesh?.visible), broken: Boolean(item.broken) };
      });
      return {
        cast, menu, state, bounds, skinQA,
        propsPresent: () => props.filter(item => item.body && item.size).map(item => item.id),
        start(itemId) {
          if (picnic || !actors[5] || !current || current.session.phase !== 'dialogue' || tableService) return false;
          if (!servingCandidates(venue.id, itemId)) return false;
          queuedOrders.push({ id: itemId, turn: current.session.turnSequence ?? 0,
            reference: 'qa:' + itemId + ':' + (current.time ?? 0) });
          beginTableService();
          return Boolean(tableService);
        },
        current: () => tableService
      };
    },
    // Prop-calm QA hook (tools/game-qa/fixes/prop-calm.mjs): the table props'
    // sleep state / speed and a body -> prop id label for impact events.
    propQA: () => ({
      bodies: () => props.filter(item => item.body).map(item => {
        const b = item.body;
        return { id: item.id, mass: b.mass, type: b.type, sleepState: b.sleepState,
          speed: b.velocity.length(), angularSpeed: b.angularVelocity.length(),
          position: [b.position.x, b.position.y, b.position.z], owner: item.owner ?? null };
      }),
      worldBodies: () => world.bodies.map(b => ({ type: b.type, sleepState: b.sleepState, mass: b.mass,
        speed: b.velocity.length(), id: byBodyId(b) })).filter(b => b.type === CANNON.Body.DYNAMIC),
      labelOf: body => byBodyId(body),
      // A bump to the table: every free prop wakes (a hand brushing it, a chair knock).
      wakeAll: () => { for (const item of props) if (item.body?.mass > 0 && item.body.type === CANNON.Body.DYNAMIC) item.body.wakeUp(); },
      contacts: () => world.contacts.length,
      // QA: put a prop somewhere (bottle out of the bucket) as a hand or the bird would.
      placeProp: (id, at, hold = false) => { const b = propsById[id]?.body; if (!b) return false;
        if (hold) makeKinematic(b); else releaseDynamic(b);
        b.position.set(at[0], at[1], at[2]); b.quaternion.set(0, 0, 0, 1);
        b.velocity.setZero(); b.angularVelocity.setZero(); b.aabbNeedsUpdate = true; b.wakeUp(); return true; },
      // QA: bring a broken / restocking prop back (perf probes break glassware on purpose).
      revive: id => { const prop = propsById[id];
        if (!prop?.broken || prop.eaten || prop === heistBottle) return false;
        prop.broken = false; prop.mesh.visible = true; prop.restockAt = undefined;
        resetProp(prop); world.addBody(prop.body); return true; },
      ice: () => iceBed && { count: iceBed.count, asleep: iceBed.isAsleep(), offsets: iceBed.offsets().map(o => [o.x, o.y, o.z]) },
      equations: () => world.solver.equations.length,
      pairs: () => world.contacts.map(c => [byBodyId(c.bi), byBodyId(c.bj), c.bi.sleepState, c.bj.sleepState,
        +(c.bi.position.vadd(c.ri).vsub(c.bj.position.vadd(c.rj)).dot(c.ni)).toFixed(4)]),
      radius: id => propsById[id]?.body.boundingRadius,
      iterations: () => world.solver.iterations,
      trims: () => tableCalm.trims.length,
      restState: () => [...tableCalm.rest.state()].map(([body, e]) => [byBodyId(body), +e.ema.toFixed(3), +e.time.toFixed(2), e.blocked, body.sleepState]),
    }),
    // Bird-heist QA hook (docs/bird-heist/SPEC.md): deterministic start,
    // state and the same hit path a real hand or thrown prop uses.
    birdHeistQA: () => ({
      start() {
        // The birds are already resting by the table; this runs the heist now
        // instead of waiting for BIRD_HEIST_AT_SECONDS.
        if (!birdHeist || !birdHeist.canStart()) return false;
        if (!voice?.openBeat?.('bird_heist')) return false;
        return birdHeist.begin();
      },
      state() {
        return birdHeist ? birdHeist.state() : {
          phase: 'idle', birds: 0, flock: [], thief: null, bottle: null, windowOpen: false, outcome: null
        };
      },
      hit: intent => birdHeist ? birdHeist.hit(intent) : false
    }),
    // T5 QA hook (tools/hit-qa/capture.mjs drives the real reaction machine).
    reactionQA: () => ({ hitReactions, hitVfx, dateActions, date, seatedRecovery, dateDeparture,
      endScreenVisible: () => failureScreen.visible }),
    // QA/diagnostics (tools/game-qa/npc-stability.mjs): the live NPC records.
    npcs: () => movingActors, poke: point => pokeNear(point, true), pokeNear, move, release, handContact, beginSwipe, observe, replaySpeech,
    exitResult() {
      if (!failureScreen.visible) return false;
      if (failureScreen.ready) restart();
      return true;
    },
    setObjectivesHeld(source, held) {
      if (held) objectiveHolds.add(source);
      else objectiveHolds.delete(source);
    },
    turnMenuPage, menuHands,
    skillInput: (direction, cut) => physicalScene.input(direction, cut),
    skillSlash: (side, x, y, z) => physicalScene.slash(side, x, y, z),
    dancePlaying: () => { const state = physicalScene.state(); return state?.action.id === 'dance' && state.stage === 'playing'; },
    skillAxis: (value, vertical, dt, allowTap) => physicalScene.axis(value, vertical, dt, allowTap),
    skillConfirm: () => physicalScene.confirm(), skillHelp: () => physicalScene.showTutorial(),
    skillPlaying: () => physicalScene.state()?.stage === 'playing',
    cancelInteraction: () => physicalScene.cancel(), isInteracting: () => Boolean(physicalScene.state()),
    nearestGrabbable, grabNear, grabAdaptive, adaptiveTarget, updateGrasp, setGripMode,
    holding: id => handleGrabs.has(id) || Boolean(holds.get(id) && !holds.get(id).distance),
    heldPose(id, pose) {
      const hold = holds.get(id);
      if (!hold || hold.distance) return pose;
      const { prop, grip } = hold;
      // Adaptive tracked holds keep the real wrist and the object's contact
      // transform; the avatar curls to the visual proxy without snapping.
      if (hold.adaptive) {
        prop.grasp?.setPose(prop.body.position, prop.body.quaternion);
        return { ...pose, heldBody: prop.body, preset: grip?.profile,
          heldProxy: prop.grasp, gripType: hold.gripType };
      }
      const held = heldGripPose(THREE, prop.body, prop.cloth ? prop.displaceGrip(grip) : grip, pose);
      // A bare hand drawn as holding keeps the grip shape at its own wrist
      // when the prop is beyond the snap reach.
      return pose.handHeld && !held.heldBody ? { ...pose, heldBody: prop.body, preset: grip?.profile } : held;
    },
    seatHeight: bistroScene ? 1.24 : picnic ? .96 : authoredFurnitureScene ? 1.24 : 1.43,
    player: playerPoint,
    mechanisms,
    chairRigs,
    dispose() {
      parkGrade?.();
      dimDefaultFill(1);
      if (streetFogMounted && venueRenderScene.fog === streetFog)
        venueRenderScene.fog = previousFog;
      if (picnic && previousCameraFar != null && perspectiveCamera) {
        perspectiveCamera.far = previousCameraFar;
        perspectiveCamera.updateProjectionMatrix();
      }
      speech.dispose();
      candyEffects.dispose();
      hitVfx?.dispose();
      hitReactions?.stop();
      npcPhysics.dispose();
      birdHeist?.dispose();
      parkDog?.dispose();
      if (typeof window !== 'undefined') window.removeEventListener('pointerdown', unlockMusic);
      music.dispose();
      if (lastDuck === 1) duckAudio(0);
      impacts.dispose();
    tableCalm.dispose();
      physicalScene.dispose();
      failureScreen.dispose();
      captionRig.removeFromParent();
      for (const mesh of captionRig.children) {
        if (!mesh.isMesh) continue;
        mesh.geometry.dispose();
        mesh.material.map.dispose();
        mesh.material.dispose();
      }
      micIcon.userData.dispose();
      feelingBars.removeFromParent();
      objectiveHud.removeFromParent();
      timerHud.removeFromParent();
      notebookHint.removeFromParent();
      objectiveToast.removeFromParent();
      requirementHud.removeFromParent();
      camera?.remove(relationshipToast);
      skillGuide.removeFromParent();
      skillGuide.geometry.dispose();
      skillGuide.material.map?.dispose();
      skillGuide.material.dispose();
      camera?.remove(qteShade);
      qteShade.geometry.dispose();
      qteShade.material.dispose();
      feelingBars.geometry.dispose();
      feelingBars.material.map?.dispose();
      feelingBars.material.dispose();
      objectiveHud.userData.dispose();
      timerHud.userData.dispose();
      notebookHint.userData.dispose();
      objectiveToast.userData.dispose();
      requirementHud.userData.dispose();
      relationshipToast.userData.dispose();
      group.removeFromParent();
      const geometry = new Set();
      const materials = new Set();
      const maps = new Set(floor.map ? [floor.map] : []);
      group.traverse(item => {
        if (!item.isMesh) return;
        if (!borrowedGeometry.has(item.geometry)) geometry.add(item.geometry);
        for (const material of Array.isArray(item.material) ? item.material : [item.material]) {
          if (borrowedMaterials.has(material)) continue;
          materials.add(material);
          if (material.map?.isCanvasTexture) maps.add(material.map);
        }
      });
      for (const [material, original] of qteMaterials ?? []) material.color.copy(original);
      for (const [mesh, original] of qteRegionColors ?? []) tintRegionColors(mesh, original, 0);
      for (const { actor, mixer } of [...actors, eventVisitor, ...extras]) {
        mixer.stopAllAction();
        mixer.uncacheRoot(actor.children[0]);
        actor.traverse(item => {
          if (item.skeleton) item.skeleton.dispose();
          for (const material of Array.isArray(item.material) ? item.material : [item.material]) {
            if (!material) continue;
            for (const property of Object.values(material)) if (property?.isTexture) maps.add(property);
          }
        });
      }
      for (const face of faces.values()) face.dispose();
      for (const value of [...geometry, ...materials, ...maps]) value.dispose();
    } };
}

function collectBones(scene) {
  const bones = [];
  scene.traverse(object => { if (object.isBone) bones.push(object); });
  return bones;
}

function textPlane(THREE, width, height, initial, w, h, options = {}) {
  if (typeof options === 'boolean') options = { kind: options ? 'choice' : 'display' };
  const kind = options.kind ?? 'display';
  const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
  const context = canvas.getContext('2d');
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({
    map, transparent: true, depthWrite: false, depthTest: !options.hud, toneMapped: false
  }));
  if (options.hud) applyUiLayer(mesh, UI_LAYER.hudText);
  mesh.userData.hitHalf = [width / 2, height / 2];
  mesh.userData.resizeTexture = (nextWidth, nextHeight) => {
    w = nextWidth;
    h = nextHeight;
    canvas.width = w;
    canvas.height = h;
    map.needsUpdate = true;
  };
  if (kind === 'player-caption') {
    mesh.userData.wrap = text => {
      context.font = `650 62px ${hudFont}`;
      const lines = [];
      let line = '';
      for (const word of text.trim().split(/\s+/)) {
        const candidate = line ? line + ' ' + word : word;
        if (line && context.measureText(candidate).width > w - 116) {
          lines.push(line);
          line = word;
        } else line = candidate;
      }
      return [...lines, line];
    };
  }
  mesh.userData.draw = (text = '', eyebrow, tone = 'default') => {
    mesh.userData.lastText = typeof text === 'string' ? text : '';
    mesh.userData.lastEyebrow = eyebrow ?? null;
    context.clearRect(0, 0, w, h);
    const round = (x, y, width, height, radius, fill, stroke) => {
      context.beginPath();
      context.roundRect(x, y, width, height, radius);
      context.fillStyle = fill;
      context.fill();
      if (stroke) {
        context.strokeStyle = stroke;
        context.lineWidth = 2;
        context.stroke();
      }
    };
    if (kind === 'surface') {
      context.shadowColor = '#ec489944';
      context.shadowBlur = 20;
      round(12, 15, w - 24, h - 30, 42, '#38162df8', '#f9a8d4');
      context.shadowColor = 'transparent';
      map.needsUpdate = true;
      return;
    }
    context.textBaseline = 'middle';
    const font = hudFont;
    if (kind === 'skill-tutorial') {
      const { info, vr, age } = text ?? {};
      if (!info) { map.needsUpdate = true; return; }
      const gradient = context.createLinearGradient(20, 20, w - 20, h);
      gradient.addColorStop(0, '#2C1331F2');
      gradient.addColorStop(.52, '#3D1939ED');
      gradient.addColorStop(1, '#21162BEF');
      context.shadowColor = '#EC489955'; context.shadowBlur = 27;
      round(23, 21, w - 46, h - 42, 54, gradient, '#F9A8D4');
      context.shadowBlur = 0;
      context.strokeStyle = '#B995FF99'; context.lineWidth = 3;
      context.beginPath(); context.moveTo(76, 142); context.lineTo(w - 76, 142); context.stroke();
      context.fillStyle = '#F472B6'; context.font = `700 26px ${font}`;
      context.textAlign = 'left'; context.fillText('WORST DATE EVER  /  MINI JOGO', 77, 76);
      context.fillStyle = '#FFF5FA'; context.font = `800 69px ${font}`;
      context.fillText(info.title, 75, 115, w - 145);
      context.fillStyle = '#E9C7E4'; context.font = `500 29px ${font}`;
      context.fillText(info.tagline, 77, 181, w - 150);
      const cx = w * .50, cy = 310;
      const pulse = .5 + .5 * Math.sin(age * 3.2);
      if (info.title === 'EQUILÍBRIO') {
        for (const radius of [58, 94, 118]) {
          context.beginPath(); context.arc(cx, cy, radius, 0, Math.PI * 2);
          context.strokeStyle = radius === 94 ? '#F9A8D4' : '#B995FF88';
          context.lineWidth = radius === 94 ? 6 : 3; context.stroke();
        }
        context.beginPath(); context.arc(cx + Math.sin(age * 1.7) * 47,
          cy + Math.cos(age * 1.3) * 31, 20, 0, Math.PI * 2);
        context.fillStyle = '#FFF5FA'; context.fill();
        context.strokeStyle = '#F472B6'; context.lineWidth = 7; context.stroke();
      } else if (info.title === 'MALABARES') {
        for (let i = 0; i < 3; i++) {
          const x = cx - 115 + i * 115;
          const y = cy + Math.sin(age * 3 + i * 2.1) * 62;
          context.beginPath(); context.arc(x, y, 33, 0, Math.PI * 2);
          context.fillStyle = ['#F5A66A','#F5D979','#A8D28A'][i]; context.fill();
          context.strokeStyle = '#FFF5FA'; context.lineWidth = 4; context.stroke();
        }
        for (const x of [cx - 130, cx + 130]) {
          context.beginPath(); context.arc(x, cy + 99, 40 - pulse * 9, 0, Math.PI * 2);
          context.strokeStyle = '#F472B6'; context.lineWidth = 6; context.stroke();
        }
      } else {
        for (const x of [cx - 120, cx + 120]) {
          context.beginPath(); context.arc(x, cy + 65, 48, 0, Math.PI * 2);
          context.strokeStyle = '#F472B6'; context.lineWidth = 7; context.stroke();
          context.fillStyle = '#B995FF';
          round(x - 31, cy - 83 + pulse * 110, 62, 61, 15, '#A774D8', '#FFF5FA');
        }
      }
      context.fillStyle = '#F472B6'; context.font = `700 25px ${font}`;
      context.fillText('OBJETIVO', 78, 467);
      context.fillText(vr ? 'EM VR' : 'NO COMPUTADOR', 78, 548);
      context.fillStyle = '#FFF5FA'; context.font = `500 29px ${font}`;
      context.fillText(info.objective, 78, 501, w - 145);
      context.fillText(vr ? info.vr : info.desktop, 78, 582, w - 145);
      context.fillStyle = '#D8AFCE'; context.font = `500 24px ${font}`;
      context.fillText(info.failure, 78, 628, w - 145);
      map.needsUpdate = true;
      return;
    }
    if (kind === 'tutorial-button' || kind === 'skill-help') {
      const focused = tone === 'focus';
      const gradient = context.createLinearGradient(0, 0, w, h);
      gradient.addColorStop(0, focused ? '#F472B6' : '#B72D79');
      gradient.addColorStop(1, focused ? '#BD8AF7' : '#6E2C78');
      context.shadowColor = '#F472B6'; context.shadowBlur = focused ? 26 : 13;
      round(12, 12, w - 24, h - 24, kind === 'skill-help' ? h / 2 : 45, gradient, '#FFF5FA');
      context.shadowBlur = 0;
      context.textAlign = 'center'; context.fillStyle = '#FFF5FA';
      context.font = `800 ${kind === 'skill-help' ? 92 : 58}px ${font}`;
      context.fillText(text, w / 2, h / 2 + (kind === 'skill-help' ? 5 : 2));
      map.needsUpdate = true;
      return;
    }
    if (kind === 'skill-feedback') {
      const game = text;
      if (!game?.action) { map.needsUpdate = true; return; }
      const countdown = game.stage === 'countdown';
      const result = game.stage === 'result';
      const flash = game.feedback?.age < 1.05 ? game.feedback : null;
      const word = countdown ? String(Math.max(1, Math.ceil(game.countdown))) : result ?
        { success: 'BRILHANTE!', partial: 'QUASE!', failure: 'OPS!' }[game.result] ?? '' :
          flash?.text ?? '';
      if (!word) { map.needsUpdate = true; return; }
      const age = flash?.age ?? 0;
      const lift = Math.min(31, age * 32);
      const alpha = countdown || result ? 1 : Math.max(0, 1 - Math.max(0, age - .50) / .55);
      context.globalAlpha = alpha;
      context.textAlign = 'center'; context.fillStyle = '#FFF5FA';
      context.shadowColor = result && game.result === 'failure' ? '#FF8C9D' : '#EC4899';
      context.shadowBlur = 26;
      context.font = `900 ${countdown ? 134 : 91}px ${font}`;
      context.fillText(word, w / 2, 107 - lift, w - 100);
      context.shadowBlur = 0;
      if (flash?.combo > 1 && !result) {
        context.fillStyle = '#F9A8D4'; context.font = `800 44px ${font}`;
        context.fillText('COMBO ×' + flash.combo, w / 2, 184 - lift);
      } else if (countdown) {
        context.fillStyle = '#F9A8D4'; context.font = `700 44px ${font}`;
        context.fillText('PREPARE-SE', w / 2, 207);
      }
      context.globalAlpha = 1;
      map.needsUpdate = true;
      return;
    }
    if (kind === 'skill-guide') {
      const game = text;
      if (!game?.action) { map.needsUpdate = true; return; }
      const title = { balance: 'EQUILIBRE', juggle: 'PEGUE A FRUTA', dance: 'SIGA A BATIDA' }[game.action.id];
      const remaining = Math.max(0, game.action.duration - game.elapsed);
      context.textAlign = 'left';
      context.font = `700 38px ${font}`;
      context.fillStyle = '#FFF5FA';
      context.fillText(title, 56, 42);
      context.textAlign = 'right';
      context.fillStyle = '#F9A8D4';
      context.fillText(remaining.toFixed(1) + 's', w - 56, 42);
      if (game.action.id === 'balance') {
        context.lineCap = 'round';
        context.lineWidth = 19;
        context.strokeStyle = '#8B4669';
        context.beginPath(); context.moveTo(154, 164); context.lineTo(870, 164); context.stroke();
        context.lineWidth = 23;
        context.strokeStyle = '#F9A8D4';
        context.beginPath(); context.moveTo(392, 164); context.lineTo(632, 164); context.stroke();
        const needle = 512 + Math.max(-1, Math.min(1, game.tilt / .65)) * 350;
        context.strokeStyle = Math.abs(game.tilt) < .22 ? '#FFF5FA' : '#FFB389';
        context.lineWidth = 8;
        context.beginPath(); context.moveTo(needle, 113); context.lineTo(needle, 214); context.stroke();
        context.textAlign = 'center'; context.font = `600 25px ${font}`; context.fillStyle = '#F9A8D4';
        context.fillText('CORRIJA PARA MANTER O COPO NO CENTRO', 512, 258);
      } else if (game.action.id === 'juggle') {
        const next = game.beats[game.beat];
        for (const [index, cx] of [310,714].entries()) {
          context.beginPath(); context.arc(cx, 198, 47, 0, Math.PI * 2);
          context.strokeStyle = next?.side === (index ? 'right' : 'left') ? '#FFF5FA' : '#A87691';
          context.lineWidth = 8; context.stroke();
          context.textAlign = 'center'; context.font = `700 28px ${font}`;
          context.fillStyle = '#FFF5FA'; context.fillText(index ? 'D' : 'E', cx, 199);
        }
        if (next) {
          const cx = next.side === 'left' ? 310 : 714;
          const fall = Math.max(0, Math.min(1, 1 - (next.at - game.elapsed) / .82));
          context.beginPath(); context.arc(cx, 87 + fall * 83, 21, 0, Math.PI * 2);
          context.fillStyle = ['#C4764C','#E0AD5A','#9CA95D'][next.fruit]; context.fill();
        }
        context.textAlign = 'center'; context.font = `600 24px ${font}`; context.fillStyle = '#F9A8D4';
        context.fillText(`${game.hits} RECEPÇÕES  ·  ${game.misses} QUEDAS`, 512, 266);
      } else if (game.action.id === 'dance') {
        const next = game.beats[game.beat];
        const pulse = next ? Math.max(0, Math.min(1, 1 - Math.abs(next.at - game.elapsed) / .69)) : 0;
        for (const [index, cx] of [310,714].entries()) {
          const activeSide = next?.side === (index ? 'right' : 'left');
          context.beginPath(); context.arc(cx, 166, 49 + (activeSide ? 30 * (1 - pulse) : 0), 0, Math.PI * 2);
          context.strokeStyle = activeSide ? '#F472B6' : '#87546F';
          context.lineWidth = activeSide ? 12 : 7; context.stroke();
          context.textAlign = 'center'; context.font = `700 34px ${font}`;
          context.fillStyle = '#FFF5FA'; context.fillText(index ? 'D' : 'E', cx, 168);
        }
        for (let index = 0; index < game.beats.length; index++) {
          const x = 317 + index * 65;
          context.fillStyle = game.taps.some(tap => tap.index === index) ? '#F9A8D4' :
            game.failures.some(failure => failure.index === index) ? '#AE627F' : '#62465C';
          context.fillRect(x, 252, 43, 8);
        }
      }
      map.needsUpdate = true;
      return;
    }
    if (kind === 'arc-label') {
      context.textAlign = 'center';
      context.fillStyle = INTERACTION_STYLE.text;
      context.font = `620 60px ${font}`;
      const words = text.split(/\s+/);
      const lines = [''];
      for (const word of words) {
        const candidate = lines.at(-1) ? lines.at(-1) + ' ' + word : word;
        if (lines.at(-1) && context.measureText(candidate).width > w - 46 && lines.length < 2) lines.push(word);
        else lines[lines.length - 1] = candidate;
      }
      if (lines.length === 1) context.fillText(lines[0], w / 2, h / 2);
      else lines.forEach((line, index) => context.fillText(line, w / 2, h * (.37 + index * .28)));
      map.needsUpdate = true;
      return;
    }
    if (kind === 'speaker-tab') {
      context.beginPath();
      context.moveTo(35, 17);
      context.lineTo(w - 75, 12);
      context.quadraticCurveTo(w - 36, 12, w - 18, 42);
      context.lineTo(w - 5, h - 34);
      context.quadraticCurveTo(w - 1, h - 8, w - 45, h - 5);
      context.lineTo(33, h - 3);
      context.quadraticCurveTo(5, h - 4, 9, h - 42);
      context.lineTo(12, 53);
      context.quadraticCurveTo(15, 20, 35, 17);
      context.closePath();
      context.fillStyle = '#38162df2';
      context.fill();
      context.lineWidth = 5;
      context.strokeStyle = '#f9a8d4';
      context.stroke();
      context.fillStyle = '#f472b6';
      context.font = `700 62px ${font}`;
      context.textAlign = 'left';
      context.fillText('♡', 55, h / 2 + 4);
      context.font = `650 68px ${font}`;
      context.fillText(text, 137, h / 2 + 4);
      map.needsUpdate = true;
      return;
    }
    if (kind === 'label') {
      context.textAlign = 'left';
      context.fillStyle = '#cdaf9d';
      context.font = `750 ${Math.round(h * .46)}px ${font}`;
      context.fillText(text, 8, h * .53, w - 16);
      map.needsUpdate = true;
      return;
    }
    if (kind === 'choice') {
      const danger = tone === 'danger';
      const focused = tone === 'focused';
      context.shadowColor = '#ec489944';
      context.shadowBlur = focused ? 22 : 12;
      round(2, 2, w - 4, h - 4, 13, focused ? '#51203feF' : danger ? '#38162de8' : '#241326e8',
        focused ? '#fce7f3' : danger ? '#f9a8d4' : '#f9a8d488');
      context.shadowColor = 'transparent';
      context.textAlign = 'center';
      context.fillStyle = '#fff5fa';
      context.font = `650 31px ${font}`;
      const words = text.split(/\s+/);
      const lines = [''];
      for (const word of words) {
        const candidate = lines.at(-1) ? lines.at(-1) + ' ' + word : word;
        if (lines.at(-1) && context.measureText(candidate).width > w - 36 && lines.length < 2) lines.push(word);
        else lines[lines.length - 1] = candidate;
      }
      if (lines.length === 1) context.fillText(lines[0], w / 2, h * .52, w - 36);
      else {
        context.fillText(lines[0], w / 2, h * .36, w - 36);
        context.fillText(lines[1], w / 2, h * .69, w - 36);
      }
      map.needsUpdate = true;
      return;
    }
    if (kind === 'utility') {
      const fill = tone === 'recording' ? '#6b3240' : tone === 'voice' ? '#294a43' : '#342a34';
      const stroke = tone === 'recording' ? '#f29eaa' : tone === 'voice' ? '#7bc2ae' : '#ffffff35';
      round(2, 2, w - 4, h - 4, 17, fill, stroke);
      if (tone === 'recording') {
        context.fillStyle = '#ff9ca8';
        context.beginPath();
        context.arc(28, h / 2, 7, 0, Math.PI * 2);
        context.fill();
      }
      context.textAlign = 'center';
      context.fillStyle = '#fff2e8';
      context.font = `680 20px ${font}`;
      context.fillText(text, tone === 'recording' ? w / 2 + 8 : w / 2, h * .52, w - 34);
      map.needsUpdate = true;
      return;
    }
    if (kind === 'mic-meter') {
      const level = typeof eyebrow === 'number' ? Math.max(0, Math.min(1, eyebrow)) : 0;
      const palette = { listening: '#7bc2ae', speaking: '#f9a8d4', waiting: '#e7c27a',
        muted: '#f29eaa', off: '#b9a6b0' };
      const accent = palette[tone] ?? palette.listening;
      const isMuted = tone === 'muted';
      round(2, 2, w - 4, h - 4, 20, isMuted ? '#4a1d2fdd' : '#241c2bdd',
        isMuted ? '#f29eaa88' : '#ffffff22');
      context.textAlign = 'left';
      context.fillStyle = isMuted ? '#ffd3da' : '#f2e6ef';
      context.font = `700 35px ${font}`;
      context.fillText(text[0] ?? '', 116, h * .34, w * .55);
      context.font = `650 29px ${font}`;
      context.fillText(text[1] ?? '', 116, h * .76, w * .55);
      const bars = 5;
      const barWidth = Math.max(5, w * .028);
      const gap = barWidth * .55;
      const total = bars * barWidth + (bars - 1) * gap;
      const startX = w - 16 - total;
      const lit = Math.round(level * bars);
      for (let i = 0; i < bars; i++) {
        const barHeight = (h - 26) * (.28 + .18 * i);
        context.beginPath();
        context.roundRect(startX + i * (barWidth + gap), h / 2 - barHeight / 2,
          barWidth, barHeight, barWidth / 2);
        context.fillStyle = i < lit ? accent : isMuted ? '#7b4a5a66' : '#ffffff22';
        context.fill();
      }
      map.needsUpdate = true;
      return;
    }
    if (kind === 'order-status') {
      const live = tone === 'recording';
      round(3, 3, w - 6, h - 6, 22, live ? '#581938f5' : '#38162df0', live ? '#f9a8d4' : '#c78aa5');
      context.textAlign = 'center';
      context.font = `700 56px ${font}`;
      context.fillStyle = live ? '#fff5fa' : '#efd9e7';
      context.fillText(text, w / 2, h / 2, w - 60);
      map.needsUpdate = true;
      return;
    }
    if (kind === 'player-caption') {
      round(3, 3, w - 6, h - 6, 30, '#281b32f5', '#e3b6d0');
      context.textAlign = 'left';
      context.fillStyle = '#fff5fa';
      context.font = `650 62px ${font}`;
      const lines = Array.isArray(text) ? text : [];
      lines.forEach((line, i) => context.fillText(line, 58, h / 2 + (i - (lines.length - 1) / 2) * 72, w - 116));
      map.needsUpdate = true;
      return;
    }
    if (kind === 'status') {
      if (tone === 'error') {
        round(2, 2, w - 4, h - 4, 16, '#4b1832', '#ffa8ca');
        context.font = `700 38px ${font}`;
        context.fillStyle = '#fff6fa';
        context.textAlign = 'center';
        const words = text.split(/\s+/);
        let first = words.shift();
        while (words.length && context.measureText(first + ' ' + words[0]).width < w - 80) first += ' ' + words.shift();
        context.fillText(first, w / 2, words.length ? h * .27 : h / 2, w - 64);
        if (words.length) context.fillText(words.join(' '), w / 2, h * .74, w - 64);
        map.needsUpdate = true;
        return;
      }
      round(2, 2, w - 4, h - 4, 16, '#38162dcc', '#f9a8d433');
      context.textAlign = 'center';
      context.fillStyle = '#dfcfc5';
      context.font = `560 54px ${font}`;
      if (context.measureText(text).width <= w - 38) context.fillText(text, w / 2, h * .52, w - 38);
      else {
        const words = text.split(/\s+/);
        const lines = [''];
        context.font = `560 50px ${font}`;
        for (const word of words) {
          const candidate = lines.at(-1) ? lines.at(-1) + ' ' + word : word;
          if (lines.at(-1) && context.measureText(candidate).width > w - 54 && lines.length < 2) lines.push(word);
          else lines[lines.length - 1] = candidate;
        }
        context.fillText(lines[0], w / 2, h * .34, w - 42);
        context.fillText(lines[1] ?? '', w / 2, h * .70, w - 42);
      }
      map.needsUpdate = true;
      return;
    }
    if (kind === 'caption') {
      context.textAlign = 'left';
      context.fillStyle = '#fff5fa';
      // Long lines stop shrinking at the smallest size that still subtends
      // 1.5 deg at the caption distance; extra text is elided below instead.
      let size = CAPTION_UI.bodyMaxPx;
      let lines;
      const maxWidth = w - 120;
      for (;;) {
        context.font = `520 ${size}px ${font}`;
        lines = [''];
        for (const word of text.split(/\s+/)) {
          const candidate = lines.at(-1) ? lines.at(-1) + ' ' + word : word;
          if (lines.at(-1) && context.measureText(candidate).width > maxWidth) lines.push(word);
          else lines[lines.length - 1] = candidate;
        }
        if (lines.length <= 3 || size === CAPTION_UI.bodyMinPx) break;
        size = Math.max(CAPTION_UI.bodyMinPx, size - 2);
      }
      if (lines.length > 3) {
        lines = lines.slice(0, 3);
        while (context.measureText(lines[2] + '…').width > maxWidth) lines[2] = lines[2].slice(0, -1);
        lines[2] += '…';
      }
      const spacing = size * 1.38;
      const start = h / 2 - (lines.length - 1) * spacing / 2;
      lines.forEach((line, i) => context.fillText(line, 60, start + i * spacing, maxWidth));
      map.needsUpdate = true;
      return;
    }
    round(2, 2, w - 4, h - 4, 22, kind === 'heading' ? '#33262ff5' : '#34252def', '#f2c4a52e');
    let y = eyebrow ? 43 : h * .52;
    context.textAlign = kind === 'heading' ? 'left' : 'center';
    if (eyebrow) {
      context.fillStyle = '#e3a77f';
      context.font = `750 26px ${font}`;
      context.fillText(eyebrow, kind === 'heading' ? 46 : w / 2, y, w - 92);
      y = 116;
    }
    const size = kind === 'heading' ? 43 : h > 160 ? 52 : h * .48;
    context.font = `650 ${size}px ${font}`;
    context.fillStyle = '#fff4e8';
    const lines = [''];
    for (const word of text.split(/\s+/)) {
      const line = lines.at(-1);
      const candidate = line ? line + ' ' + word : word;
      if (line && context.measureText(candidate).width > w - (kind === 'heading' ? 92 : 54)) lines.push(word);
      else lines[lines.length - 1] = candidate;
    }
    const spacing = size * 1.10;
    const top = eyebrow && lines.length > 1 ? 98 : y - (eyebrow ? 0 : (lines.length - 1) * spacing / 2);
    context.save();
    context.translate(0, top);
    context.scale(1, Math.min(1, (h - top - size * .52) / Math.max(spacing, (lines.length - 1) * spacing)));
    for (const [i, line] of lines.entries())
      context.fillText(line, kind === 'heading' ? 46 : w / 2, i * spacing, w - (kind === 'heading' ? 92 : 44));
    context.restore();
    map.needsUpdate = true;
  };
  mesh.userData.draw(initial);
  return mesh;
}

function roundedPanelGeometry(THREE, width, height, radius) {
  const x = -width / 2, y = -height / 2;
  const shape = new THREE.Shape();
  shape.moveTo(x + radius, y);
  shape.lineTo(x + width - radius, y);
  shape.quadraticCurveTo(x + width, y, x + width, y + radius);
  shape.lineTo(x + width, y + height - radius);
  shape.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  shape.lineTo(x + radius, y + height);
  shape.quadraticCurveTo(x, y + height, x, y + height - radius);
  shape.lineTo(x, y + radius);
  shape.quadraticCurveTo(x, y, x + radius, y);
  return new THREE.ShapeGeometry(shape, 12);
}

function createFailureScreen(THREE, camera, getViewer, scene, isVr = () => false) {
  const palette = END_SCREEN_PALETTE;
  const group = new THREE.Group();
  group.name = 'Date failure screen';
  group.visible = false;
  // Keep the readable summary world-anchored. On desktop the dark modal cut
  // covers the viewport independently; in VR the world stays visible behind
  // the card, which has its own solid backing mesh.
  (scene ?? camera?.parent)?.add(group);
  const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(END_SCREEN.backdropSize, END_SCREEN.backdropSize),
    new THREE.MeshBasicMaterial({ color: palette.backdrop, opacity: 0, toneMapped: false }));
  backdrop.name = 'Date failure backdrop';
  backdrop.position.z = -END_SCREEN.distance;
  backdrop.frustumCulled = false;
  backdrop.visible = false;
  applyUiLayer(backdrop, UI_LAYER.modal);
  camera?.add(backdrop);
  const backing = new THREE.Mesh(
    roundedPanelGeometry(THREE, END_SCREEN.width, END_SCREEN.height, .10),
    new THREE.MeshBasicMaterial({ color: palette.panel, opacity: 0, toneMapped: false }));
  backing.name = 'Date failure backing';
  applyUiLayer(backing, UI_LAYER.modal);
  const canvas = Object.assign(document.createElement('canvas'),
    { width: END_SCREEN.canvasWidth, height: END_SCREEN.canvasHeight });
  const paint = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const ink = new THREE.Mesh(new THREE.PlaneGeometry(END_SCREEN.width, END_SCREEN.height),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true, opacity: 0,
      depthTest: false, depthWrite: false, toneMapped: false }));
  ink.name = 'Date failure text';
  ink.position.z = .006;
  applyUiLayer(ink, UI_LAYER.modalText);
  group.add(backing, ink);
  const follow = createPanelFollow(THREE, { distance: END_SCREEN.distance, drop: END_SCREEN.drop });
  const headPosition = new THREE.Vector3();
  const headQuaternion = new THREE.Quaternion();
  let lastLine = '';
  let ready = false;

  function draw(line, result) {
    paint.clearRect(0, 0, canvas.width, canvas.height);
    paint.textAlign = 'center';
    paint.textBaseline = 'middle';
    paint.strokeStyle = palette.rule;
    paint.lineWidth = 7;
    paint.beginPath();
    paint.roundRect(24, 24, canvas.width - 48, canvas.height - 48, 42);
    paint.stroke();
    paint.fillStyle = palette.eyebrow;
    paint.font = `700 ${END_SCREEN.eyebrowPx}px ${hudFont}`;
    paint.fillText('WORST DATE EVER', 800, 82, 1460);
    const success = result === 'good';
    paint.fillStyle = success ? palette.titleGood : palette.titleBad;
    paint.font = `900 ${END_SCREEN.titlePx}px ${hudFont}`;
    paint.fillText(success ? 'VOCÊS DERAM CERTO!' : 'ENCONTRO FRACASSADO', 800, 188, 1460);
    paint.fillStyle = palette.rule;
    paint.fillRect(330, 252, 940, 4);

    let size = END_SCREEN.bodyPx;
    let lines;
    do {
      paint.font = `560 ${size}px ${hudFont}`;
      lines = [''];
      for (const word of line.split(/\s+/)) {
        const candidate = lines.at(-1) ? lines.at(-1) + ' ' + word : word;
        if (lines.at(-1) && paint.measureText(candidate).width > 1340) lines.push(word);
        else lines[lines.length - 1] = candidate;
      }
      if (lines.length <= 2) break;
      size -= 3;
    } while (size >= END_SCREEN.bodyMinPx);
    if (lines.length > 2) {
      lines = lines.slice(0, 2);
      while (paint.measureText(lines[1] + '…').width > 1340) lines[1] = lines[1].slice(0, -1);
      lines[1] += '…';
    }
    paint.fillStyle = palette.body;
    lines.forEach((part, index) => paint.fillText(part, 800, 346 + index * 75, 1340));
    paint.fillStyle = palette.cue;
    paint.font = `700 ${END_SCREEN.cuePx}px ${hudFont}`;
    paint.fillText('VOLTAR AO QUARTO · ENTER, CLIQUE OU GATILHO', 800, 556, 1440);
    texture.needsUpdate = true;
  }

  return {
    get visible() { return group.visible; },
    get ready() { return ready; },
    update(view, dt = 0) {
      const elapsed = view.departureAt == null ? -1 : view.time - view.departureAt;
      const complete = view.session.phase === 'completed';
      // Fades in as the date finishes walking off (departure-timeline.mjs).
      const progress = complete ? 1 : endFadeProgress(view.departure ?? departurePlan(), elapsed);
      const opacity = progress * progress * (3 - 2 * progress);
      const desktop = !isVr();
      backdrop.visible = desktop && progress > 0;
      group.visible = progress > 0;
      group.scale.setScalar(isVr() ? END_SCREEN.vrScale : END_SCREEN.desktopScale);
      ready = complete;
      if (!group.visible) {
        follow.reset();
        return;
      }
      const viewer = getViewer();
      if (viewer) {
        viewer.getWorldPosition(headPosition);
        viewer.getWorldQuaternion(headQuaternion);
        follow.update(group, headPosition, headQuaternion, dt);
      }
      const line = view.finalFeedback || view.caption || 'O encontro terminou antes da hora.';
      const key = view.result + ':' + line;
      if (key !== lastLine) { lastLine = key; draw(line, view.result); }
      const inkOpacity = THREE.MathUtils.clamp((progress - .62) / .35, 0, 1);
      backdrop.material.opacity = opacity;
      backing.material.opacity = inkOpacity;
      ink.material.opacity = inkOpacity;
    },
    dispose() {
      group.removeFromParent();
      backdrop.removeFromParent();
      backdrop.geometry.dispose();
      backdrop.material.dispose();
      backing.geometry.dispose();
      backing.material.dispose();
      ink.geometry.dispose();
      ink.material.dispose();
      texture.dispose();
    }
  };
}

function createFeelingBars(THREE) {
  const mesh = canvasHud(THREE, 840, 240);
  mesh.name = 'Date feelings';
  // Keep the character from occluding the meters and draw buttons over them.
  applyUiLayer(mesh, UI_LAYER.worldCue);
  const { paint, texture } = mesh.userData;
  const needs = [
    ['interest', 'Interesse'], ['awkwardness', 'Tensão'],
    ['patience', 'Paciência'], ['safety', 'Conforto']
  ];
  const last = new Map();
  let rendered;
  function pill(x, y, width, height, radius, color) {
    paint.fillStyle = color;
    paint.beginPath();
    paint.roundRect(x, y, width, height, radius);
    paint.fill();
  }
  mesh.userData.draw = (values, now = 0) => {
    const cells = needs.map(([id, label]) => {
      const value = values[id];
      const prior = last.get(id);
      if (!prior || prior.value !== value) {
        last.set(id, { value, delta: prior ? value - prior.value : 0, at: now });
      }
      const { delta, at } = last.get(id);
      const health = id === 'awkwardness' ? 100 - value : value;
      return { label, value, health, change: now - at < 1.5 ? delta : 0 };
    });
    const key = cells.map(cell => cell.value + '/' + cell.change).join('|');
    if (rendered === key) return;
    rendered = key;
    paint.clearRect(0, 0, 840, 240);
    pill(0, 0, 840, 240, 24, '#d383aa');
    pill(4, 4, 832, 232, 20, '#341d30');
    cells.forEach(({ label, value, health, change }, index) => {
      const x = 18 + (index % 2) * 405;
      const y = 10 + Math.floor(index / 2) * 110;
      paint.fillStyle = '#fff4f9';
      paint.font = '38px sans-serif';
      paint.fillStyle = '#ffa9d0';
      paint.fillText(['♥', 'ϟ', '⌛︎', '☕︎'][index], x + 14, y + 48, 40);
      paint.fillStyle = '#fff4f9';
      paint.font = `700 39px ${hudFont}`;
      paint.fillText(label, x + 63, y + 49, 194);
      paint.textAlign = 'right';
      paint.font = `650 32px ${hudFont}`;
      paint.fillText(change ? `${value} (${change > 0 ? '+' : ''}${change})` : String(value), x + 376, y + 49);
      paint.textAlign = 'left';
      const color = health < 35 ? '#ff937f' : health < 65 ? '#dfa5c7' : '#ff69b2';
      pill(x + 18, y + 69, 358, 22, 11, '#704760');
      if (value > 0) pill(x + 18, y + 69, 358 * value / 100, 22, 11, color);
    });
    texture.needsUpdate = true;
  };
  return mesh;
}

function createMicIcon(THREE) {
  const group = new THREE.Group();
  group.name = 'Date microphone status';
  const bodyMaterial = new THREE.MeshBasicMaterial({ color: 0xf9a8d4, transparent: true, opacity: .98,
    depthTest: false, depthWrite: false, toneMapped: false });
  const darkMaterial = new THREE.MeshBasicMaterial({ color: 0x38162d, transparent: true, opacity: .98,
    depthTest: false, depthWrite: false, toneMapped: false });
  const grilleMaterial = new THREE.MeshBasicMaterial({ color: 0xffe7f3, transparent: true, opacity: .9,
    depthTest: false, depthWrite: false, toneMapped: false });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(.036, .036, .102, 24), darkMaterial);
  body.renderOrder = 10024;
  const cap = new THREE.Mesh(new THREE.SphereGeometry(.036, 20, 10), bodyMaterial);
  cap.scale.y = .28;
  cap.position.y = .052;
  cap.renderOrder = 10025;
  const cradle = new THREE.Mesh(new THREE.TorusGeometry(.056, .007, 8, 24, Math.PI), bodyMaterial);
  cradle.rotation.z = Math.PI;
  cradle.position.y = -.008;
  cradle.renderOrder = 10024;
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(.007, .007, .032, 10), bodyMaterial);
  stem.position.y = -.060;
  stem.renderOrder = 10024;
  const foot = new THREE.Mesh(new THREE.BoxGeometry(.058, .009, .018), bodyMaterial);
  foot.position.y = -.076;
  foot.renderOrder = 10024;
  const grille = new THREE.Group();
  for (const y of [.024, .004, -.016]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(.044, .006, .006), grilleMaterial);
    bar.position.set(0, y, -.038);
    bar.renderOrder = 10026;
    grille.add(bar);
  }
  const halo = new THREE.Mesh(new THREE.RingGeometry(.075, .083, 32), bodyMaterial.clone());
  halo.position.z = -.003;
  halo.renderOrder = 10023;
  const slash = new THREE.Mesh(new THREE.CapsuleGeometry(.008, .16, 4, 8), grilleMaterial);
  slash.rotation.z = Math.PI / 4;
  slash.position.z = .048;
  slash.renderOrder = 10027;
  slash.visible = false;
  group.add(halo, body, cap, grille, cradle, stem, foot, slash);
  group.scale.setScalar(.98);
  group.userData.visible = true;
  group.userData.update = (state, dt) => {
    const tone = state.unavailable ? 0x8a7081 : state.muted ? 0x7a6876 : state.speaking ? 0xff5eae : 0xf9a8d4;
    bodyMaterial.color.setHex(tone);
    slash.visible = state.muted;
    halo.material.color.setHex(tone);
    const pulse = state.speaking ? 1 + Math.min(.18, state.level * .22) : 1;
    group.scale.setScalar(.57 * pulse);
    halo.material.opacity = state.muted || state.unavailable ? .18 : state.speaking ? .52 + state.level * .25 : .28;
    group.userData.visible = !state.unavailable;
  };
  group.userData.dispose = () => {
    const resources = new Set();
    group.traverse(child => {
      if (!child.isMesh) return;
      resources.add(child.geometry);
      resources.add(child.material);
    });
    for (const resource of resources) resource.dispose();
  };
  return group;
}

function canvasHud(THREE, width, height, position = [0, 0, 0], pixelRatio = 1) {
  const canvas = Object.assign(document.createElement('canvas'),
    { width: width * pixelRatio, height: height * pixelRatio });
  const paint = canvas.getContext('2d');
  // Drawing helpers keep using logical (width x height) coordinates.
  if (pixelRatio !== 1) paint.scale(pixelRatio, pixelRatio);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width / 1500, height / 1500),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
  mesh.position.set(...position);
  mesh.renderOrder = 10022;
  mesh.userData.paint = paint;
  mesh.userData.texture = texture;
  mesh.userData.dispose = () => { mesh.geometry.dispose(); texture.dispose(); mesh.material.dispose(); };
  return mesh;
}

function createObjectiveToast(THREE) {
  const mesh = canvasHud(THREE, 940, 160);
  mesh.name = 'Objective completion HUD';
  const { paint, texture } = mesh.userData;
  mesh.userData.draw = (ids, progress) => {
    paint.clearRect(0, 0, 940, 160);
    paint.fillStyle = '#112f27';
    paint.beginPath(); paint.roundRect(4, 4, 932, 152, 28); paint.fill();
    paint.strokeStyle = '#73f0b2';
    paint.lineWidth = 6;
    paint.stroke();
    paint.fillStyle = '#73f0b2';
    paint.beginPath(); paint.arc(81, 80, 48, 0, Math.PI * 2); paint.fill();
    paint.font = `800 61px ${hudFont}`;
    paint.textAlign = 'center';
    paint.fillStyle = '#112f27';
    paint.fillText('✓', 81, 102);
    paint.textAlign = 'left';
    paint.fillStyle = '#73f0b2';
    paint.font = `800 34px ${hudFont}`;
    paint.fillText(ids.length === 1 ? 'OBJETIVO CUMPRIDO' : `${ids.length} OBJETIVOS CUMPRIDOS`, 151, 61, 590);
    paint.fillStyle = '#f3fff8';
    paint.font = `700 41px ${hudFont}`;
    const label = objectiveDefinition(ids[0])?.label ?? ids[0];
    paint.fillText(ids.length === 1 ? label : `${label} + ${ids.length - 1}`, 151, 119, 598);
    paint.textAlign = 'right';
    paint.fillStyle = '#73f0b2';
    paint.fillText(`${progress}/${REQUIRED_OBJECTIVES}`, 899, 84);
    paint.font = `750 23px ${hudFont}`;
    paint.fillText('META', 899, 115);
    texture.needsUpdate = true;
  };
  return mesh;
}

function createRequirementHud(THREE) {
  const mesh = canvasHud(THREE, 1000, 148);
  mesh.name = 'Date requirement HUD';
  const { paint, texture } = mesh.userData;
  let rendered = '';
  mesh.userData.draw = ({ title, text }) => {
    const key = title + text;
    if (key === rendered) return;
    rendered = key;
    paint.clearRect(0, 0, 1000, 148);
    paint.fillStyle = '#341f20';
    paint.beginPath(); paint.roundRect(4, 4, 992, 140, 27); paint.fill();
    paint.strokeStyle = '#ffc874';
    paint.lineWidth = 5;
    paint.stroke();
    paint.textAlign = 'center';
    paint.fillStyle = '#ffc874';
    paint.font = `800 35px ${hudFont}`;
    paint.fillText(title, 500, 59, 930);
    paint.fillStyle = '#fff5e5';
    paint.font = `700 32px ${hudFont}`;
    paint.fillText(text, 500, 111, 930);
    texture.needsUpdate = true;
  };
  return mesh;
}

function createObjectiveHud(THREE) {
  const width = DATE_HUD.objectiveCanvasWidth;
  const height = DATE_HUD.objectiveCanvasHeight;
  const mesh = canvasHud(THREE, width, height, [0, 0, 0], DATE_HUD.objectivePixelRatio);
  mesh.name = 'Objectives HUD';
  let rendered = '';
  mesh.userData.draw = (objectives = [], progress = 0, stage = 'opening') => {
    const key = `${progress}|${stage}|${objectives.map(item => item.id + item.progress).join(',')}`;
    if (key === rendered) return;
    rendered = key;
    const { paint, texture } = mesh.userData;
    paint.clearRect(0, 0, width, height);
    paint.fillStyle = '#fff4df';
    paint.beginPath(); paint.roundRect(4, 4, 1032, 432, 24); paint.fill();
    paint.strokeStyle = '#f9a8d4';
    paint.lineWidth = 7;
    paint.stroke();
    paint.fillStyle = '#edc4ba';
    paint.fillRect(55, 8, 2, 423);
    paint.fillStyle = '#c9c0b2';
    for (let row = 0; row < 7; row++) paint.fillRect(24, 102 + row * 47, 990, 2);
    paint.fillStyle = '#655562';
    for (let x = 92; x < 1000; x += 76) {
      paint.beginPath(); paint.roundRect(x, 0, 9, 18, 4); paint.fill();
    }
    paint.textAlign = 'left';
    paint.fillStyle = '#38162d';
    paint.font = `800 34px ${hudFont}`;
    const titleText = 'Objetivos da noite';
    const titleWidth = paint.measureText(titleText).width;
    paint.fillText(titleText, DATE_HUD.headerLeft, 56);
    paint.font = `750 30px ${hudFont}`;
    const metaText = `${progress}/${objectives.length} · meta ${REQUIRED_OBJECTIVES}`;
    const stageText = stage === 'opening' ? 'COMEÇO' : stage === 'middle' ? 'MEIO' : 'FIM';
    const header = objectiveHeaderLayout({
      titleWidth,
      metaWidth: paint.measureText(metaText).width,
      stageWidth: paint.measureText(stageText).width
    });
    paint.textAlign = 'right';
    paint.fillStyle = '#7b3458';
    paint.fillText(metaText, header.meta.right, 48);
    paint.fillStyle = '#a54b77';
    paint.fillText(stageText, header.stage.right, 48);
    paint.textAlign = 'left';
    objectives.slice(0, 7).forEach((item, index) => {
      const definition = objectiveDefinition(item.id);
      const y = 94 + index * 47;
      const complete = item.complete || item.progress >= 2;
      paint.fillStyle = complete ? '#d94f91' : item.progress ? '#b8668e' : '#a9879a';
      paint.beginPath(); paint.arc(35, y - 8, complete ? 13 : 10, 0, Math.PI * 2); paint.fill();
      paint.fillStyle = '#38162d';
      paint.font = `620 27px ${hudFont}`;
      paint.fillText(definition?.label ?? item.id, 70, y, 740);
      paint.textAlign = 'right';
      paint.fillStyle = complete ? '#c43e7d' : item.progress ? '#a54b77' : '#7b6470';
      paint.font = `700 24px ${hudFont}`;
      paint.fillText(complete ? 'Cumprido' : 'Pendente', 1004, y);
      paint.textAlign = 'left';
    });
    texture.needsUpdate = true;
  };
  return mesh;
}

export function createDateTimerHud(THREE, duration = DATE_DURATION_SECONDS, label = 'TEMPO DOS OBJETIVOS') {
  const mesh = canvasHud(THREE, DATE_HUD.timerCanvasWidth, DATE_HUD.timerCanvasHeight,
    [0, 0, 0], DATE_HUD.timerPixelRatio);
  const { paint, texture } = mesh.userData;
  let previous;
  mesh.userData.draw = remaining => {
    const seconds = Math.max(0, Math.ceil(remaining));
    if (previous === seconds) return;
    previous = seconds;
    paint.clearRect(0, 0, 440, 152);
    paint.fillStyle = '#35192ef5';
    paint.beginPath();
    paint.moveTo(0, 0); paint.lineTo(440, 0); paint.lineTo(406, 150);
    paint.lineTo(34, 150); paint.closePath(); paint.fill();
    paint.fillStyle = seconds <= 30 ? '#ff986e' : '#ff9ec9';
    paint.fillRect(34, 143, 372 * seconds / duration, 7);
    paint.textAlign = 'center';
    paint.font = `700 25px ${hudFont}`;
    paint.fillText(label, 220, 34);
    paint.font = `800 88px ${hudFont}`;
    paint.fillStyle = '#fff4fa';
    paint.fillText(`${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`, 220, 121);
    texture.needsUpdate = true;
  };
  return mesh;
}

function createNotebookHint(THREE) {
  const mesh = canvasHud(THREE, 570, 110);
  const { paint, texture } = mesh.userData;
  let previous;
  mesh.userData.draw = (open, vr, progress) => {
    const key = [open, vr, progress].join('|');
    if (key === previous) return;
    previous = key;
    paint.clearRect(0, 0, 570, 110);
    paint.fillStyle = '#35192ef0';
    paint.beginPath(); paint.roundRect(2, 2, 566, 106, 18); paint.fill();
    paint.fillStyle = '#ffb1d1';
    paint.beginPath(); paint.roundRect(16, 23, 64, 64, vr ? 32 : 12); paint.fill();
    paint.textAlign = 'center';
    paint.fillStyle = '#35192e';
    paint.font = `800 40px ${hudFont}`;
    paint.fillText(vr ? 'Y' : 'O', 48, 69);
    paint.textAlign = 'left';
    paint.fillStyle = '#fff4fa';
    paint.font = `700 32px ${hudFont}`;
    paint.fillText(open ? 'Solte para fechar o bloco' : 'Segure para ver os objetivos', 100, 49, 452);
    paint.fillStyle = '#edc3d6';
    paint.font = `600 25px ${hudFont}`;
    paint.fillText(`${vr ? 'Controle esquerdo' : 'Teclado'} · ${progress}/7 cumpridos`, 100, 85);
    texture.needsUpdate = true;
  };
  return mesh;
}

function createRelationshipToast(THREE) {
  const mesh = canvasHud(THREE, 330, 108);
  let life = 0;
  let text = '';
  mesh.userData.visible = false;
  mesh.material.opacity = 0;
  mesh.userData.update = (delta, dt) => {
    if (delta && Object.values(delta).some(value => value)) {
      const amount = Object.entries(delta).reduce((sum, [key, value]) => sum + (key === 'awkwardness' ? -value : value), 0);
      if (amount) { text = amount > 0 ? `♥  +${amount}` : `♥  ${amount}`; life = 1.25; mesh.userData.visible = true; }
    }
    life = Math.max(0, life - dt);
    mesh.material.opacity = Math.min(1, life * 3.5);
    mesh.scale.setScalar(1 + Math.max(0, Math.min(.10, (1.25 - life) * .08)));
    if (!text) return;
    const { paint, texture } = mesh.userData;
    paint.clearRect(0, 0, 330, 108);
    paint.font = `750 48px ${hudFont}`;
    paint.textAlign = 'center';
    paint.fillStyle = '#f9a8d4';
    paint.shadowColor = '#38162d'; paint.shadowBlur = 10;
    paint.fillText(text, 165, 68);
    paint.shadowBlur = 0;
    texture.needsUpdate = true;
    if (!life) mesh.userData.visible = false;
  };
  return mesh;
}
