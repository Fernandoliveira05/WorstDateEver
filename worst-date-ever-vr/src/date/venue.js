import { candyAtmosphere } from '../candies.mjs';
import { createNpcSpeech } from './npc-speech.js';
import { createVenueMusic } from './venue-music.js';
import { resolveMusic } from '../audio-design.mjs';
import { createNpcPhysicalSystem } from './npc-physical.mjs';
import { createCandyEffects } from './candy-effects.mjs';
import { impactClass } from './impact.js';
import { createNpcClocks } from './npc-clock.js';
import { npcStep, parkGuest, parkVendor, parkWalkerRoutes, venueNpcRoutes } from './npc-traffic.mjs';
import { createNpcAnimation } from './npc-animation.js';
import { createFaceRig, NEUTRAL_FACE_PARAMS } from '../face/face-rig.js';
import { createJaliTrack, emotionLayer } from '../face/jali.mjs';
import { neutralFace } from '../face/face-params.mjs';
import { createSeatPose } from './seat-ik.js';
import * as CANNON from 'cannon-es';
import { fitCharacter } from '../bedroom-scenery.js';
import { createPhysicsWorld, driveHeldBody, makeKinematic, releaseDynamic, releaseProp } from '../physics-world.mjs';
import layout from '../../content/shared/venue-layout.json';
import { objectGroup } from '../scene-objects.js';
import { INTERACTION_STYLE, arcSlots, cardWidth, cardCorners, gazeShowsMenu } from './interaction-arc.mjs';
import { authoredGrip, heldGripPose, gripSurface, objectGrip } from '../grip-pose.mjs';
import { GRASP, GRIP_PROFILE, createGraspHoldState, createGraspProxy, evaluateGrips, updateGraspHold } from '../grasp.mjs';
import { tabletopGripZones } from './venue-grips.js';
import { fitCrockery } from './crockery.js';
import { createVenueImpacts } from './venue-impacts.js';
import { drawVenueMark, drawVenuePrint, makeVenueSign, venueBrands } from './venue-brand.js';
import { blanketPull } from '../asset-registry.mjs';
import { PARK_LAYOUT, PARK_RESET_BOUNDS, buildPicnicPark, loadPicnicSpread, updateParkWind } from './picnic.js';
import { authoredWalkSpeed, walkTimeScale } from '../walk-speed.mjs';
import { fitSourced, loadSourcedSet, VENUE_MODELS } from './sourced.js';
import { BISTRO_MODELS, ROOM_MODELS, SUSHI_MODELS, dressVenueShell, placeRoomModel } from './venue-architecture.js';
import { EVENT_VISUAL_STYLE, eventArcPlacement, eventCueState } from './event-presentation.mjs';
import { qteConfig, qteMenuAnchor, qteMenuSlots } from './qte.mjs';
import { FRIEND_VISIT, friendVisitMotion } from './event-visitor.mjs';
import { SKILL_UI, actionCategories, availablePhysicalActions, fixedSkillAnchor } from './physical-interactions.mjs';
import { createPhysicalScene } from './physical-scene.js';
import { SKILL_TUTORIALS } from './skill-tutorial.mjs';
import menuCatalog from '../../content/shared/menu-items.json' with { type: 'json' };
import { seededRandom } from './event-core.mjs';
import { freezeStaticTransforms, batchStaticMeshes } from '../static-matrices.mjs';
import { shareSkeletons } from './skeleton-share.mjs';
import { shareIdenticalMaterials } from '../bedroom-batching.mjs';
import { prewarmAudioContext } from '../audio-warmup.mjs';
import { mergeCharacterSkins, tintRegionColors } from './character-merge.mjs';
import { planLightBudget, venueLightCaps } from '../light-budget.mjs';
import { EAT, EDIBLE_PROPS, createCrumbBurst, createMouthTimer, medianColor, mouthPoint } from '../food-eating.js';
import { loadCantina } from './cantina.js';
import {
  applyScenePropProfile, applyStaticSceneProfiles, createSceneEvents, createSceneLiquids,
  createSceneProfileRuntime
} from './scene-profile-runtime.js';
import { profileIdForSceneObject, sceneProfile } from '../interaction/scene-coverage.mjs';
import { createInteractionEvents } from '../interaction/events.mjs';
import { createSceneMechanismSystem, doorDescriptor } from '../interaction/scene-mechanisms.mjs';
import { buildChairBody, createChairRig } from '../interaction/chair-runtime.mjs';

const VOICE_HELD_IDS = new Set(['cup', 'plate', 'menu', 'cantina-lemonade-glass-1', 'cantina-spaghetti']);

// First AudioContext construction is 60-80 ms in Chromium and both the music
// and ambience contexts are created during the date entry. Warm the backend
// while the loading screen is up instead (audio-warmup.mjs).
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
  sushi: { wall: 0x5b3a2d, seat: 0x963d46, sky: 0x5b638a, ceiling: 0x493634 },
  bistro: { wall: 0xd2ae93, seat: 0x3e6552, sky: 0x514565, ceiling: 0x6b464c },
  bar: { wall: 0x3a281e, seat: 0x64557c, sky: 0x3d4270, ceiling: 0x3a263d }
};

export async function createVenue(THREE, { venue, persona, candy, reducedEffects = () => false, load, camera, crockery, bedroomMaterial, announce, duckAudio = () => {}, recenter, restart, voice, react, onGesture, viewerPosition, viewerDirection, isVr = () => false, haptic = () => {} }) {
  // The venue is built while the bedroom (or headset) keeps rendering. Yield
  // to the event loop between the heavy phases so no single task holds the
  // main thread for more than a few frames (a Quest 2 drops frames past
  // ~14 ms). setTimeout, not requestAnimationFrame: window rAF does not fire
  // while an XR session presents.
  const breathe = () => new Promise(resolve => setTimeout(resolve, 0));
  const picnic = venue.sceneVariant === 'picnic';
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
  const floorSurface = picnic ? 'grass' : venue.id === 'bistro' ? 'tile' : 'wood';
  const tableId = VENUE_MODELS.table[venue.id];
  const chairId = VENUE_MODELS.chair[venue.id];
  const foodIds = picnic ? [] : VENUE_MODELS.food[venue.id] ?? [];
  const venueIds = picnic ? [] : [tableId, chairId, ...foodIds, ...ROOM_MODELS,
    'water-glass', 'wine-glass', 'bar-bottle', 'sake-cup', 'chopsticks', 'beer-bucket',
    ...(venue.id === 'sushi' ? SUSHI_MODELS : []),
    ...(venue.id === 'bistro' ? [...BISTRO_MODELS, 'flower-vase'] : []),
    ...(venue.id === 'bar' ? ['bar-bottle', 'bar-counter', 'bistro-sauce', 'bistro-mustard', 'jukebox'] : [])];
  const [, spread, models, bistroScene] = await Promise.all([loadHudFont(), picnic ? loadPicnicSpread(THREE) : [], loadSourcedSet(venueIds),
    venue.id === 'bistro' ? loadCantina(THREE) : null]);
  await breathe();
  const routes = bistroScene ? bistroScene.layout.routes : venueNpcRoutes(picnic);
  const cardapioCover = bistroScene ? await new Promise(resolve => {
    if (typeof Image === 'undefined') return resolve(null);
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = `${import.meta.env?.BASE_URL ?? '/'}assets/cantina/cardapio_capa.png`;
  }) : null;
  const tableModel = models[tableId], chairModel = models[chairId];
  const bottleModel = models['bar-bottle'], plantModel = models['bedroom-shelf-plant'], jukeboxModel = models.jukebox;
  const speechHead = new THREE.Vector3();
  const speech = createNpcSpeech(persona.id, { spatial: { position: () => speechHead } });
  const musicProfile = resolveMusic(venue.sceneVariant ?? venue.id);
  const music = createVenueMusic(venue.sceneVariant ?? venue.id,
    { reduced: reducedEffects(), layer: musicProfile?.layer ?? 'nondiegetic',
      spatial: musicProfile?.spatial ?? null, position: musicProfile?.position ?? null,
      anchor: musicProfile?.anchor ?? null,
      files: musicProfile?.files ?? (musicProfile?.source?.startsWith('file:') ? [musicProfile.source] : []),
      label: musicProfile?.label ?? musicProfile?.source ?? null });
  let musicStarted = false;
  const unlockMusic = () => music.start();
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
  const wood = mat(0x8e5b42);
  wood.map = bedroomMaterial('Surface-Walnut-')?.map ?? null;
  const brass = mat(0xc09059, .45);
  const metal = mat(0x39303a, .6);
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
  createSceneEvents(world, events);
  const mechanisms = createSceneMechanismSystem({ world, events });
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
    body.userData = { dynamicMass: mass, soundMaterial: !mass && position[1] < 0 ? floorSurface : 'wood' };
    world.addBody(body);
    if (!mass) solids.push({ size, position });
    return body;
  };
  const solidBox = (size, position, material) => {
    physicsBox(size, position);
    return box(size, position, material);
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
      ? { sky: 0xffd9a5, ground: 0x5b3a2d, hemi: 1.55, key: 0xffbe78, keyIntensity: 1.8, lamp: 0xffb45d, pendant: 1.35 }
      : venue.id === 'bistro'
        ? { sky: 0xffd8c0, ground: 0x5a4448, hemi: 1.24, key: 0xffc18c, keyIntensity: 1.45, lamp: 0xffb676, pendant: 1.3 }
        : { sky: 0xffc680, ground: 0x24171c, hemi: .58, key: 0xff9b5a, keyIntensity: .72, lamp: 0xff8d52, pendant: .72 };
  lights.add(new THREE.HemisphereLight(atmosphere.sky, atmosphere.ground, atmosphere.hemi));
  const light = new THREE.DirectionalLight(atmosphere.key, atmosphere.keyIntensity);
  light.position.set(-4, 5, 2);
  light.target.position.set(0, 0, -1);
  lights.add(light.target);
  light.castShadow = true;
  // One shadow map covers the table and the seated characters only. A tight
  // frustum keeps the 512px map dense enough for soft contact shadows.
  Object.assign(light.shadow.camera, { left: -3.2, right: 3.2, top: 3.4, bottom: -2.6, near: .5, far: 14 });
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
  if (!picnic && venue.id === 'sushi') {
    const shoji = new THREE.PointLight(0x9fc4ff, 1.35, 7, 2);
    shoji.position.set(0, 2.5, -7.35);
    lights.add(shoji);
    for (const x of [-3.2, 3.2]) {
      const pool = new THREE.PointLight(0xffb45d, 1.05, 3.2, 2);
      pool.position.set(x, 1.65, -4.2);
      lights.add(pool);
    }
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
  if (!picnic && venue.id === 'bar') {
    for (const [x, y, z, color] of [[-3.1, 2.1, -7.1, 0xff315f], [3.6, 1.7, -6.4, 0xff7a2f],
      [0.1, 2.5, -5.0, 0xff4f86]]) {
      const neon = new THREE.PointLight(color, 3.2, 4.5, 2);
      neon.position.set(x, y, z);
      lights.add(neon);
    }
    const shelf = new THREE.PointLight(0xffad66, 3.1, 5.2, 2);
    shelf.position.set(0, 2.05, -7.45);
    lights.add(shelf);
    const spotlight = new THREE.SpotLight(0xffb067, 1.7, 6.5, Math.PI * .27, .72, 1.5);
    spotlight.position.set(0, 3.15, -1.9);
    spotlight.target.position.set(0, .8, -.8);
    // The directional light owns the only shadow pass in a date.
    spotlight.castShadow = false;
    lights.add(spotlight, spotlight.target);
  }
  const lampFill = [];
  let picnicPark = null;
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
    if (bistroScene) {
      // Isa's authored Cantina da Nonna replaces the procedural shell.  The
      // static room already carries its own walls, tables, bar and decor, so
      // only the gameplay colliders are rebuilt here.
      architecture.add(bistroScene.room);
      group.add(bistroScene.fans);
      for (const collider of bistroScene.layout.colliders) {
        if (collider.type.startsWith('chair-')) continue;
        physicsBox(collider.size, collider.position);
      }
      physicsBox([10.4, .1, 14.4], [0, -.05, -.72]);
    } else {
    dressVenueShell(THREE, { models, variant: venue.id, architecture, box, physicsBox,
      wall, floor, wood, skyline: theme.sky, mat });
    box([11.5, .12, 10], [0, 3.3, -3.15], mat(theme.ceiling));
    const bistro = venue.id === 'bistro';
    if (bistro) box([10.96, .07, .054], [0, 3.06, 1.725], brass);
    for (const x of venue.id === 'sushi' ? [] : [-3.8, 0, 3.8]) {
      const hanger = bistro ? brass : metal;
      box([.032, .63, .032], [x, 2.955, -2.6], hanger);
      const bulb = new THREE.MeshBasicMaterial({ color: 0xffd38e });
      if (bistro) {
        const shade = mat(0x754453, .64);
        const shadeGeo = new THREE.CylinderGeometry(.12, .32, .25, 20, 1, true);
        g(shadeGeo, [1,1,1], [x, 2.59, -2.6], shade);
        cylinder([.319, .022, .319], [x, 2.465, -2.6], brass);
        sphere([.145,.095,.145], [x, 2.47, -2.6], bulb);
      } else {
        cylinder([.34, .125, .34], [x, 2.55, -2.6], brass);
        cylinder([.30, .015, .30], [x, 2.485, -2.6], bulb);
      }
      if (candy === 'morango') {
        const spill = new THREE.PointLight(0xf48aa9, .64, 3.6, 2);
        spill.position.set(x, 2.28, -2.6);
        lights.add(spill);
        lampFill.push({ bulb, spill });
      }
      if (atmosphere.pendant) {
        const pendant = new THREE.PointLight(atmosphere.lamp, atmosphere.pendant, 4.8, 2);
        pendant.position.set(x, 2.32, -2.6);
        lights.add(pendant);
      }
    }
    }
  }

  const door = (x, z, color, rotation = 0) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0, z);
    pivot.rotation.y = rotation;
    group.add(pivot);
    const sushiDoor = venue.id === 'sushi' && models['sushi-door'];
    if (!placeRoomModel(THREE, models, sushiDoor ? 'sushi-door' : 'wood-panel-door', pivot,
      [.94, 2.15, .10], [.47, 1.075, 0], sushiDoor ? 0 : Math.PI / 2, true)) {
      box([.94, 2.15, .08], [.47, 1.075, 0], mat(color), pivot);
      box([.78, .49, .093], [.47, 1.7, 0], wood, pivot);
    }
    // A separate grab/knob pivot at the real handle height. The authored GLB
    // already models the panel; the brass knob is the physical handle point the
    // player turns before the hinge latch releases.
    const handle = new THREE.Group();
    handle.name = 'venue-door-handle';
    handle.position.set(.83, 1.04, .062);
    pivot.add(handle);
    sphere([.038, .038, .038], [0, 0, 0], brass, handle);
    pivot.userData.handle = handle;
    return pivot;
  };
  const restroomYaw = bistroScene ? -Math.PI / 2 : picnic ? 0 : Math.PI / 2;
  // The park has no authored building to hold the bathroom door. Keep the
  // bathroom-event target on the track/path edge instead of leaving a door
  // standing in the middle of the open lawn (the old procedural kiosk is gone).
  const restroom = picnic ? door(-6.35, -2.62, 0x695263) :
    bistroScene ? door(5.12, 5.7, 0x5e3947, restroomYaw) : door(-5.35, -6.03, 0x695263, restroomYaw);
  if (picnic) restroom.scale.setScalar(.82);
  // The cantina's entrance is part of the static shell; the empty pivot keeps
  // the arrival animation and proximity hooks without a second door mesh.
  const entrance = picnic ? new THREE.Group() :
    bistroScene ? new THREE.Group().translateX(2.6).translateZ(6.1) : door(3.72, -7.72, 0x70434b);
  const roomDoors = picnic ? [restroom] : [restroom, entrance];
  const venueDoorProfile = sceneProfile('venue-door');
  const venueHandleProfile = sceneProfile('venue-door-handle');
  const baseDoorJoint = venueDoorProfile?.modules.MechanicalJoint ?? {
    type: 'hinge', role: 'door', axis: [0, 1, 0], limitsDeg: [-108, 5],
    damping: .22, friction: .08, spring: .06, latch: 'knob'
  };
  function physicalDoor(pivot, objectId, { latch = 'knob', locked = false } = {}) {
    if (!pivot || !pivot.children.length) return null;
    const scale = pivot.scale.x || 1;
    const door = mechanisms.addHinge(doorDescriptor({
      object: pivot, objectId,
      joint: { ...baseDoorJoint, limitsDeg: [-108, 5], latch },
      size: [.94 * scale, 2.15 * scale, .10 * scale],
      centre: [.47 * scale, 1.075 * scale, 0],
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
      door.userData.mechanism?.unlatch();
      audioCue('door_knob', door.position, { objectId: 'door' });
    }
    return true;
  }
  await breathe();
  const switchSign = textPlane(THREE, .40, .15, 'WC', 208, 72);
  switchSign.position.set(...(picnic ? [-5.99, 1.80, -2.55] :
    bistroScene ? [5.01, 2.34, 6.02] : [-5.18, 2.34, -6.51]));
  switchSign.rotation.y = restroomYaw;
  group.add(switchSign);
  if (!picnic && !bistroScene) makeVenueSign(THREE, venue.id, architecture, box, mat);

  if (!picnic && venue.id === 'sushi') {
    for (const x of [-2.08, 0, 2.08]) {
      const size = [2.08, .97, .85], at = [x, .485, -6.68];
      if (placeRoomModel(THREE, models, 'sushi-counter', furnishings, size, at, Math.PI, true))
        physicsBox(size, at);
      else solidBox(size, at, wood);
    }
    for (const x of [-3.0, 0, 3.0]) {
      if (!placeRoomModel(THREE, models, 'paper-lantern', architecture, [.58, .61, .58], [x, 2.67, -4.35])) {
        cylinder([.25, .29, .25], [x, 2.68, -4.35], mat(0xffe0a8, .72));
        cylinder([.09, .03, .09], [x, 3.0, -4.35], brass);
      }
      const lantern = new THREE.PointLight(0xffb45d, 1.4, 4.2, 2);
      lantern.position.set(x, 2.55, -4.35);
      lights.add(lantern);
      if (candy === 'morango') {
        const spill = new THREE.PointLight(0xf48aa9, .64, 3.6, 2);
        spill.position.set(x, 2.49, -4.35);
        lights.add(spill);
        lampFill.push({ bulb: null, spill });
      }
    }
  }
  if (!picnic && venue.id === 'bistro' && !bistroScene) {
    const walnut = mat(0x553640);
    const wine = mat(0x733749);
    const brassWarm = mat(0xc38a53, .48);
    for (const x of [-1.89, 1.37]) {
      box([.065, 2.98, .067], [x, 1.49, -7.765], brassWarm);
    }
    box([3.10, .08, .15], [-.25, 1.53, -7.74], brassWarm);
    for (let i = 0; i < 13; i++)
      box([.046, .92, .07], [-1.73 + .244 * i, .53, -7.78], walnut);
    for (const [x, width] of [[-4.44, .28], [-1.88, .156], [1.38, .155], [3.51, .206]]) {
      box([width, 1.81, .087], [x, 1.88, -7.77], wine);
      box([width, .054, .117], [x, 1.49, -7.754], brassWarm);
    }
    const bench = fitSourced(THREE, models.booth, [2.48, 1.18, .7], [-3.3, .59, 1.22], [0, Math.PI, 0]);
    if (bench) furnishings.add(bench);
    box([2.45, .09, .43], [2.97, 1.39, 1.52], wood);
    const flowers = fitSourced(THREE, models['flower-vase'], [.22, .35, .22], [3.55, 1.61, 1.50]);
    if (flowers) furnishings.add(flowers);
  }
  if (!picnic && venue.id === 'bar') {
    for (let level = 0; level < 2; level++) {
      const y = 1.06 + level * .52;
      box([3.50, .07, .38], [-.75, y, -7.61], wood);
      for (let i = 0; i < 8; i++) {
        const at = [-2.22 + i * .42, y + .155, -7.6];
        const bottle = bottleModel ? fitSourced(THREE, bottleModel, [.06, .24, .06], at,
          [0, i * .65, 0]) : null;
        if (bottle) furnishings.add(bottle);
        else cylinder([.045, .15, .045], at, mat(i % 2 ? 0x4a7350 : 0x9b4f36, .74));
      }
    }
    for (let row = 0; row < 2; row++) {
      const z = row ? -5.1 : -2.55;
      box([9.6, .025, .025], [0, 2.98, z], brass);
      const colors = [0xe66f5c, 0xf0be4e, 0x5e9b9a, 0x8c6ba8];
      for (let i = 0; i < 14; i++) {
        const flag = box([.22, .22, .025], [-4.5 + i * .69, 2.84, z], mat(colors[i % 4], .8));
        flag.rotation.z = Math.PI / 4;
      }
    }
  }
  if (!picnic && !bistroScene) {
    const backZ = 1.80;
    const frame = mat(venue.id === 'bar' ? 0x2a1b18 : 0x3d2a24, .82);
    const art = mat(venue.id === 'sushi' ? 0x4c6b82 : 0x9a5e64, .8);
    for (let i = 0; i < 3; i++) {
      const x = -3.3 + i * 3.3;
      box([1.05, .78, .05], [x, 1.95, backZ - .079], frame);
      box([.92, .65, .05], [x, 1.95, backZ - .109], art);
      const print = textPlane(THREE, .83, .58, '', 512, 360);
      drawVenuePrint(print.material.map.image.getContext('2d'), venue.id, i);
      print.material.map.needsUpdate = true;
      print.position.set(x, 1.95, backZ - .138);
      print.rotation.y = Math.PI;
      architecture.add(print);
    }
    box([3.2, .07, .32], [2.9, 1.15, backZ - .18], wood);
    if (bottleModel)
      for (let i = 0; i < 6; i++)
        furnishings.add(fitSourced(THREE, bottleModel, [.07, .26, .07],
          [1.8 + i * .45, 1.32, backZ - .18], [0, i * .72, 0]));
    box([1.5, .06, .06], [-4.55, 1.62, backZ - .07], brass);
    for (let i = 0; i < 3; i++)
      box([.035, .16, .035], [-5.0 + i * .45, 1.52, backZ - .08], brass);
    for (const x of [-4.85, 4.85]) {
      const planter = venue.id === 'bistro' ? models['flower-vase'] ?? plantModel : plantModel;
      const plant = fitSourced(THREE, planter, [.49, .84, .49], [x, .42, .0]);
      if (plant) furnishings.add(plant);
    }
    for (const side of [-1, 1]) {
      box([.28, .34, .2], [side * 5.35, 2.02, 1.2], brass);
      const sconce = new THREE.PointLight(venue.id === 'bar' ? 0xff9452 : 0xffc684,
        venue.id === 'bar' ? .75 : .9, 2.8, 2);
      sconce.position.set(side * 5.22, 2.02, 1.2);
      lights.add(sconce);
    }
    for (const [i, [side, z]] of [[-1, -.44], [-1, -2.88], [1, -5.14], [1, -1.32]].entries()) {
      const x = side * 5.388;
      const plinth = mat(venue.id === 'sushi' ? 0x56372c : venue.id === 'bistro' ? 0x422f3a : 0x392b39);
      box([.071, .82, .82], [x, 1.82, z], plinth);
      box([.055, .65, .65], [x - side * .048, 1.82, z], brass);
      const print = textPlane(THREE, .56, .55, '', 384, 384);
      drawVenuePrint(print.material.map.image.getContext('2d'), venue.id, i);
      print.material.map.needsUpdate = true;
      print.rotation.y = -side * Math.PI / 2;
      print.position.set(x - side * .078, 1.82, z);
      architecture.add(print);
    }
    if (jukeboxModel) {
      const juke = fitSourced(THREE, jukeboxModel, [.8, 1.5, .4], [4.55, .75, -4.75],
        [0, -Math.PI / 2, 0]);
      if (juke) { juke.name = 'jukebox'; furnishings.add(juke); }
    }
    if (venue.id === 'sushi') {
      for (const x of [-2.16, -.70]) {
        const stool = fitSourced(THREE, models['sushi-stool'] ?? chairModel, [.43, .57, .43], [x, .285, -6.0]);
        if (stool) furnishings.add(stool);
      }
    }
    if (venue.id === 'bistro') {
      for (const z of [-2.12, -1.18]) {
        const size = [.55, .86, .94], at = [4.98, .43, z];
        const cabinet = placeRoomModel(THREE, models, 'bistro-cabinet', furnishings, size, at, -Math.PI / 2, true);
        if (cabinet) {
          cabinet.traverse(node => {
            if (!node.isMesh) return;
            const tint = material => {
              const painted = material.clone();
              painted.color.multiply(new THREE.Color(0x7d9c7a));
              return painted;
            };
            node.material = Array.isArray(node.material) ? node.material.map(tint) : tint(node.material);
          });
          physicsBox(size, at);
        } else solidBox(size, at, wood);
        box([.60, .06, .945], [4.96, .879, z], mat(0x7f5143));
        const servedCup = fitSourced(THREE, models['coffee-cup'], [.13,.12,.12], [4.95, .969, z + .16]);
        if (servedCup) furnishings.add(servedCup);
      }
      const vase = fitSourced(THREE, models['flower-vase'],
        [.16, .28, .16], [-2.9, .88, -2.25]);
      if (vase) furnishings.add(vase);
    }
    const counterSize = [1.32, 1.10, 1.72], counterAt = [4.76, .55, -3.57];
    if (venue.id === 'bar' && placeRoomModel(THREE, models, 'bar-counter', furnishings,
      counterSize, counterAt, -Math.PI / 2, true)) physicsBox(counterSize, counterAt);
    else {
      const cabinet = mat(venue.id === 'bistro' ? 0x3a6150 : 0x4f3029);
      solidBox(counterSize, counterAt, cabinet);
      const rim = mat(venue.id === 'bistro' ? 0xae7555 : 0xc19a67, .61);
      box([1.40, .055, 1.81], [4.76, 1.115, -3.57], rim);
      box([.036, .80, 1.50], [4.08, .54, -3.57], mat(venue.id === 'bistro' ? 0x244635 : 0x5b3d33));
      for (const z of [-4.26, -3.80, -3.34, -2.88])
        box([.040, .91, .031], [4.055, .53, z], rim);
      if (venue.id === 'bistro') {
        for (const [i, z] of [-3.99, -3.73, -3.46].entries()) {
          const cup = fitSourced(THREE, models['coffee-cup'], [.105, .10, .090], [4.73 + (i % 2) * .17, 1.192, z]);
          if (cup) furnishings.add(cup);
        }
        const plant = fitSourced(THREE, plantModel, [.27, .37, .25], [4.98, 1.327, -2.97]);
        if (plant) furnishings.add(plant);
      }
    }
  }

  function chair(x, z, yaw, name, parent = furnishings) {
    const root = new THREE.Group();
    root.name = name;
    root.position.set(x, 0, z);
    root.rotation.y = yaw;
    parent.add(root);
    box([.49, .095, .47], [0, .46, 0], upholstery, root);
    box([.49, .37, .075], [0, .76, .20], upholstery, root);
    for (const px of [-.19, .19]) {
      for (const pz of [-.17, .17]) box([.045, .42, .045], [px, .22, pz], wood, root);
      box([.05, .53, .047], [px, .65, .20], wood, root);
    }
    return root;
  }
  const candleProps = [];
  await breathe();
  for (const [x, , z] of picnic || bistroScene ? [] : layout.tables) {
    if (tableModel) {
      const visual = fitSourced(THREE, tableModel, [1.28, .785, 1.02], [x, .3925, z]);
      if (visual) furnishings.add(visual);
      // Leave knee space beneath the tabletop. A floor-to-top box pushed
      // seated legs sideways the instant physics took over.
      const top = physicsBox([1.28, .045, 1.02], [x, .7625, z]);
      top.userData.sceneProfileId = 'venue-table';
      if (tableId === 'bistro-table' || tableId === 'round-table') {
        // The sourced round tops are fitted to an ellipse in this scene.
        top.removeShape(top.shapes[0]);
        const rim = new CANNON.Cylinder(1, 1, .045, 16);
        const ellipticalRim = rim.vertices.map(v => new CANNON.Vec3(v.x * .64, v.y, v.z * .51));
        top.addShape(new CANNON.ConvexPolyhedron({ vertices: ellipticalRim, faces: rim.faces }));
      }
      if (tableId === 'bistro-table') {
        for (const dx of [-1, 1]) for (const dz of [-1, 1]) {
          const foot = new CANNON.Vec3(dx * .43, -.74, dz * .34);
          const shoulder = new CANNON.Vec3(dx * .075, -.035, dz * .06);
          const axis = shoulder.vsub(foot);
          const orientation = new CANNON.Quaternion();
          orientation.setFromVectors(new CANNON.Vec3(0, 1, 0), axis.unit());
          top.addShape(new CANNON.Box(new CANNON.Vec3(.022, axis.length() / 2, .022)),
            foot.vadd(shoulder).scale(.5), orientation);
        }
      } else {
        top.addShape(new CANNON.Cylinder(.08, .09, .72, 12), new CANNON.Vec3(0, -.39, 0));
        top.addShape(new CANNON.Cylinder(.26, .29, .04, 12), new CANNON.Vec3(0, -.7425, 0));
      }
    } else {
      solidBox([1.28, .07, 1.02], [x, .75, z], wood);
      cylinder([.11, .72, .11], [x, .36, z], metal);
      cylinder([.31, .035, .31], [x, .024, z], brass);
    }
    if (venue.id === 'bistro') box([.24, .005, .78], [x, .789, z], mat(0xb16e66));
    if (x) {
      const candle = fitSourced(THREE, models.candle, [.060, .122, .060], [0, 0, 0]);
      if (candle) {
        const id = 'venue-candle-' + x + '/' + z;
        const holder = new THREE.Group();
        holder.name = id;
        holder.add(candle);
        holder.position.set(x, .846, z + .07);
        tableProps.add(holder);
        candleProps.push({ id, mesh: holder, position: [x, .846, z + .07], size: [.06, .122, .06],
          body: physicsBox([.06, .122, .06], [x, .846, z + .07], .12), material: 'ceramic' });
      }
    }
    for (const shift of [-.38, .38]) {
      box([.29, .002, .35], [x + shift, .787, z], upholstery);
    }
  }

  const seats = Object.fromEntries((bistroScene ? bistroScene.layout.seats : layout.seats)
    .map(seat => [seat.id, seat]));
  seats.entry_guest = { ...seats.entry_guest, position: routes.guest.at(-1) };
  seats.restroom_guest = { ...seats.restroom_guest, position: routes.restroom[0] };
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
  if (!picnic && !bistroScene) for (const { position: [x, , z], yaw, id } of Object.values(seats)) {
    if (id === 'spare_3') continue;
    let visual;
    if (chairModel && id !== 'player_seat') {
      visual = new THREE.Group();
      visual.name = id;
      visual.position.set(x, 0, z);
      visual.rotation.y = yaw;
      dynamicFurnishings.add(visual);
      const fitted = fitSourced(THREE, chairModel, [.49, .87, .51], [0, .435, 0]);
      if (fitted) visual.add(fitted);
    } else visual = chair(x, z, yaw + Math.PI, id, dynamicFurnishings);
    const padTop = !chairModel || id === 'player_seat' ? .5075 :
      chairId === 'bar-stool' ? .595 : .435;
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
    pad.userData = { soundMaterial: 'wood', sceneProfileId: 'venue-chair' };
    world.addBody(pad);
    const backX = x - Math.sin(yaw) * .215;
    const backZ = z - Math.cos(yaw) * .215;
    const back = new CANNON.Body({
      mass: 0, type: CANNON.Body.STATIC, quaternion: rotation,
      position: new CANNON.Vec3(backX, .76, backZ),
      shape: new CANNON.Box(new CANNON.Vec3(.245, .195, .040))
    });
    back.userData = { soundMaterial: 'wood', sceneProfileId: 'venue-chair' };
    world.addBody(back);
  }


  // The generic toast cup, serving plate and Cardápio stay reachable but sit in
  // the clear corners of Isadora's blanket, away from the authored tableware.
  const picnicStations = { cup: [-.95,.11,-.15], plate: [.95,.045,-.75], menu: [-.95,.043,.75] };
  function ceramicProp(kind, id, position, size, restock = false) {
    const { intact, shards, breakSpeed } = fitCrockery(THREE, crockery[kind], size, borrow);
    const mesh = objectGroup(THREE, tableProps, id);
    mesh.add(intact);
    mesh.position.fromArray(position);
    return { id, mesh, position, size, body: physicsBox(size, position, kind === 'plate' ? .34 : .24),
      material: 'ceramic', shards, breakSpeed, kind, restock };
  }
  const props = [];
  props.push(...chairProps);
  if (bistroScene) {
    // Isa's authored tableware is the interactive set.  Everything else has
    // already been merged into the static room.
    const anchor = bistroScene.layout.propAnchor;
    const menuGroup = objectGroup(THREE, tableProps, 'menu');
    menuGroup.position.fromArray(anchor.menu);
    props.push({ id: 'menu', mesh: menuGroup, position: [...anchor.menu], size: [...anchor.menuSize],
      body: physicsBox(anchor.menuSize, anchor.menu, .24), material: 'paper' });
    for (const def of bistroScene.layout.props) {
      const visual = bistroScene.nodes.get(def.id);
      if (!visual) continue;
      const height = def.size[1];
      const propGroup = new THREE.Group();
      propGroup.name = def.id;
      propGroup.add(visual);
      propGroup.position.set(def.position[0], def.position[1] + height / 2, def.position[2]);
      tableProps.add(propGroup);
      const body = physicsBox(def.size, propGroup.position.toArray(), def.mass);
      body.userData.soundMaterial = def.material;
      body.velocity.setZero();
      body.angularVelocity.setZero();
      body.aabbNeedsUpdate = true;
      body.sleep();
      props.push({ id: def.id, mesh: propGroup, position: propGroup.position.toArray(),
        size: def.size, body, material: def.material, breakSpeed: def.breakSpeed ?? undefined,
        kind: def.kind, graspCategory: def.grip, grip_zones: null, edible: def.edible });
    }
  } else {
    props.push(...layout.props.map(({ id, position: tablePosition, size }) => {
      const position = picnic ? picnicStations[id] ?? tablePosition : id === 'plate' ? [.46, .805, -.32] : tablePosition;
      if (id !== 'menu') return ceramicProp(id, id, position, size, true);
      return { id, mesh: objectGroup(THREE, tableProps, id), position, size, body: physicsBox(size, position, .24), material: 'paper' };
    }));
    if (!picnic) for (const [x, , z] of layout.tables.slice(1)) {
      for (const side of [-1, 1]) {
        const px = x + side * .36;
        props.push(ceramicProp('plate', 'side-plate ' + x + '/' + z + '/' + side, [px, .80, z], [.205,.031,.205]));
        if (side > 0) props.push(ceramicProp('cup', 'side-mug ' + x + '/' + z, [px, .848, z - .23], [.14,.124,.10]));
      }
    }
  }
  props.push(...candleProps);

  const foodStations = {
    picnic: [['picnic-produce', [-.64, .08, -.11], [.28, .13, .23], .26]],
    sushi: [['sushi-platter', [-.12, .845, -.52], [.40, .10, .26], .55, 'ceramic', 3.7],
      ['sake-flask', [.40, .87, -.58], [.10, .28, .10], .38, 'ceramic', 3.3],
      ['shoyu-dish', [-.48, .845, -.30], [.18, .05, .18], .30, 'ceramic', 3.25],
      ['sushi-nigiri', [-.36, .82, -.08], [.05, .041, .095], .07],
      ['sushi-onigiri', [-.38, .82, -.19], [.08, .069, .038], .11],
      ['sushi-ramen', [.43, .845, -.08], [.19, .12, .19], .34, 'ceramic', 3.6],
      ['sake-cup', [-.52, .845, -.56], [.065, .065, .065], .095, 'ceramic', 3],
      ['chopsticks', [.20, .8, .08], [.04, .015, .23], .06, 'wood']],
    bistro: [['cake-slice', [-.14, .845, -.60], [.24, .16, .18], .34],
      ['coffee-cup', [.30, .86, -.56], [.16, .16, .16], .30, 'ceramic', 3.15],
      ['bistro-towel', [-.43, .875, -.47], [.095, .18, .095], .13, 'cloth'],
      ['bistro-sauce', [-.50, .875, -.13], [.072, .18, .072], .19, 'plastic'],
      ['wine-glass', [.19, .89, -.18], [.089, .204, .092], .16, 'glass', 2.55],
      ['water-glass', [.27, .85, .03], [.080, .112, .080], .19, 'glass', 2.8],
      ['bar-bottle', [-.23, .95, .12], [.083, .25, .084], .31, 'glass', 3.05]],
    bar: [['beer-mug', [-.30, .86, -.48], [.17, .25, .17], .62, 'glass', 3.45],
      ['petiscos-bowl', [.16, .85, -.55], [.30, .06, .30], .42, 'ceramic', 3.4],
      ['hot-sauce', [-.49, .89, -.29], [.075, .21, .075], .28, 'glass', 2.95],
      ['bistro-mustard', [-.48, .875, -.12], [.065, .18, .065], .19, 'plastic'],
      ['water-glass', [.20, .86, -.18], [.080, .103, .080], .17, 'glass', 2.7],
      ['beer-bucket', [-.25, .90, .19], [.146, .157, .142], .31, 'metal'],
      ['bar-bottle', [-.10, .94, -.49], [.065, .224, .065], .32, 'glass', 2.95]],
    cafe: [['cake-slice', [-.14, .845, -.60], [.24, .16, .18], .34],
      ['coffee-cup', [.30, .86, -.56], [.16, .16, .16], .30, 'ceramic', 3.15]]
  };
  await breathe();
  for (const [id, position, size, mass, material = 'cloth', breakSpeed] of
    (bistroScene ? [] : foodStations[venue.sceneVariant ?? venue.id] ?? [])) {
    const visual = fitSourced(THREE, models[id], size, [0, 0, 0]);
    if (!visual) continue;
    if (id === 'wine-glass' || id === 'water-glass') {
      const crystal = new THREE.MeshPhysicalMaterial({ color: 0xcdffed, transparent: true,
        opacity: .33, roughness: .16, metalness: .12, depthWrite: false });
      visual.traverse(node => {
        if (!node.isMesh) return;
        node.material = crystal;
        node.castShadow = false;
      });
    }
    const mesh = new THREE.Group();
    mesh.name = id;
    mesh.add(visual);
    position[1] = (picnic ? .012 : .787) + size[1] / 2 + .003;
    mesh.position.fromArray(position);
    tableProps.add(mesh);
    props.push({ id, mesh, position, size, body: physicsBox(size, position, mass),
      grip_zones: tabletopGripZones(id, size), material, breakSpeed });
  }
  for (const model of spread) {
    const cloth = model.cloth;
    const body = new CANNON.Body({ mass: cloth ? 0 : model.mass, position: new CANNON.Vec3(...model.position),
      linearDamping: .35, angularDamping: .4 });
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
    props.push({ ...def, mesh, body, grip_zones: tabletopGripZones(def.grip, def.size) });
  }
  // Resolve the interaction catalog for every authored/realtime prop, then give
  // the static furniture the same material vocabulary (so impact audio and
  // contact friction are consistent across the whole venue).
  const missingProfiles = [];
  for (const prop of props) {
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
  if (missingProfiles.length)
    console.warn('Venue objects without an interaction profile:', missingProfiles);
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
  if (musicProfile?.anchor) {
    const anchor = group.getObjectByName(musicProfile.anchor);
    if (anchor) {
      anchor.updateWorldMatrix(true, false);
      music.setEmitter?.(anchor.getWorldPosition(new THREE.Vector3()));
    }
  } else if (musicProfile?.position) {
    music.setEmitter?.(new THREE.Vector3().fromArray(musicProfile.position));
  }
  if (bistroScene) {
    // The shared event systems still speak in cup/plate/menu terms.
    propsById.cup = propsById['cantina-lemonade-glass-1'] ?? propsById.cup;
    propsById.plate = propsById['cantina-spaghetti'] ?? propsById.plate;
  }
  const menuState = { page: 0, held: false };
  const menuProp = propsById.menu;
  const menuBook = menuProp.mesh;
  const menuHome = new THREE.Vector3(...menuProp.position);
  const menuReadPosition = new THREE.Vector3();
  const menuReadRotation = new THREE.Quaternion();
  const menuFlat = new THREE.Quaternion();
  const menuFacing = new THREE.Matrix4();
  const menuPageRotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
  const menuOrigin = new THREE.Vector3();
  const menuOriginRotation = new THREE.Quaternion();
  let menuProgress = 0;
  let menuReturning = false;
  const menuHinge = new THREE.Group();
  menuBook.add(menuHinge);
  menuHinge.position.y = .004;
  menuHinge.rotation.z = -Math.PI;
  const binding = mat(brand ? new THREE.Color(brand.base) : 0x582840);
  const paper = mat(0xe2cdbb);
  box([.012,.015,.30], [0,0,0], binding, menuBook);
  box([.108,.006,.30], [.054,-.006,0], binding, menuBook);
  box([.100,.009,.279], [.053,-.001,0], paper, menuBook);
  box([.108,.006,.30], [-.054,-.003,0], binding, menuHinge);
  await breathe();
  const cover = textPlane(THREE, .096, .270, 'Cardápio', 384, 1080);
  cover.rotation.x = Math.PI / 2;
  cover.position.set(-.054,-.0064,0);
  const coverCanvas = cover.material.map.image;
  const coverInk = coverCanvas.getContext('2d');
  if (cardapioCover) {
    // Crop the authored 720x1040 cover to the menu book's tall half-page.
    const width = 1040 * (384 / 1080);
    const sx = (cardapioCover.naturalWidth - width) / 2;
    coverInk.drawImage(cardapioCover, sx, 0, width, cardapioCover.naturalHeight, 0, 0, 384, 1080);
    coverInk.fillStyle = 'rgba(56, 24, 20, .55)'; coverInk.fillRect(0, 1006, 384, 74);
    coverInk.textAlign = 'center';
    coverInk.fillStyle = '#fff1dc'; coverInk.font = '23px Georgia';
    coverInk.fillText('Segure para abrir', 192, 1042);
    coverInk.fillText('e ativar a voz', 192, 1070);
  } else {
    coverInk.fillStyle = brand?.base ?? '#582840'; coverInk.fillRect(0, 0, 384, 1080);
    coverInk.strokeStyle = brand?.accent ?? '#c994a7'; coverInk.lineWidth = 4; coverInk.strokeRect(16, 16, 352, 1048);
    coverInk.textAlign = 'center';
    coverInk.fillStyle = '#fff1dc'; coverInk.font = '42px Georgia'; coverInk.fillText('Cardápio', 192, 495);
    coverInk.font = '23px Georgia'; coverInk.fillText('Segure para abrir', 192, 560);
    coverInk.fillText('e ativar a voz', 192, 598);
    if (brand) drawVenueMark(coverInk, venue.id, 192, 303, 243);
  }
  cover.material.map.needsUpdate = true;
  menuHinge.add(cover);
  let closedCover = null;
  if (bistroScene && cardapioCover) {
    const closedCanvas = document.createElement('canvas');
    closedCanvas.width = 432; closedCanvas.height = 620;
    const closedInk = closedCanvas.getContext('2d');
    closedInk.drawImage(cardapioCover, 0, 0, closedCanvas.width, closedCanvas.height);
    const closedTexture = new THREE.CanvasTexture(closedCanvas);
    closedTexture.colorSpace = THREE.SRGBColorSpace;
    closedTexture.anisotropy = 4;
    closedCover = new THREE.Mesh(new THREE.PlaneGeometry(.212, .302),
      new THREE.MeshBasicMaterial({ map: closedTexture, side: THREE.DoubleSide, toneMapped: false }));
    closedCover.rotation.x = -Math.PI / 2;
    closedCover.position.set(0, .012, 0);
    closedCover.renderOrder = 5;
    menuBook.add(closedCover);
  }
  const menuPages = [];
  for (const side of [-1, 1]) {
    const canvas = document.createElement('canvas');
    canvas.width = 512; canvas.height = 1024;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    const page = new THREE.Mesh(new THREE.PlaneGeometry(.097, .265), new THREE.MeshBasicMaterial({
      map: texture, side: THREE.DoubleSide, toneMapped: false, depthWrite: false
    }));
    page.rotation.x = -Math.PI / 2;
    page.position.set(side * .052, .005, 0);
    page.renderOrder = 20;
    (side < 0 ? menuHinge : menuBook).add(page);
    menuPages.push({ canvas, texture, page, side });
  }
  function renderMenuPages() {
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
  renderMenuPages();
  function turnMenuPage(direction) {
    if (!menuState.held || menuProgress < .80) return false;
    menuState.page = (menuState.page + direction + menuCatalog.spreads.length) % menuCatalog.spreads.length;
    renderMenuPages();
    audioCue('menu_page', menuBook.position, { objectId: 'menu' });
    return true;
  }

  function presentMenu() {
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
    menuReturning = false;
  }

  function animateMenu(dt) {
    if (closedCover) closedCover.visible = !menuState.held && !menuReturning && menuProgress < .02;
    if (!menuState.held && !menuReturning) return;
    const direction = menuState.held ? 1 : -1;
    menuProgress = THREE.MathUtils.clamp(menuProgress + direction * dt / .72, 0, 1);
    const lift = THREE.MathUtils.smoothstep(menuProgress, 0, 1);
    const opening = THREE.MathUtils.smoothstep(menuProgress, .30, .91);
    const start = menuReturning ? menuHome : menuOrigin;
    menuBook.position.copy(start).lerp(menuReadPosition, lift);
    menuBook.position.y += .10 * Math.sin(Math.PI * lift);
    menuBook.quaternion.copy(menuReturning ? menuFlat : menuOriginRotation).slerp(menuReadRotation, lift);
    menuHinge.rotation.z = -Math.PI * (1 - opening);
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
  // Each teammate-made character belongs to one venue, like the dates do:
  // the cowgirl is a bar regular, Topete eats at the bistro, Roxo hangs out
  // in the park. Slot 1 is a woman, slot 2 a man; slot 5 is the waiter/vendor.
  const regulars = { bar: [1, 'cowgirl'], bistro: [2, 'topete'], picnic: [2, 'roxo'] };
  const characterNames = [persona.id, 'playerwoman', 'playerman', 'jacketwoman', 'jacketman', 'formalman'];
  const regular = regulars[venue.sceneVariant ?? venue.id] ?? regulars[venue.id];
  if (regular) characterNames[regular[0]] = regular[1];
  const visitorModel = persona.id === 'bia' ? 'jacketwoman' : 'jacketman';
  const modelledFaces = new Set(['cowgirl', 'roxo', 'topete']);
  const names = Object.fromEntries(['Caio', 'Rafa', 'Bia', 'Luiza', 'PlayerWoman', 'PlayerMan',
    'JacketWoman', 'JacketMan', 'FormalMan', 'Cowgirl', 'Roxo', 'Topete'].map(name => [name.toLowerCase(), name]));
  const loaded = await Promise.all([...characterNames, visitorModel].map(key => load('Characters/' + names[key] + '.glb')));
  // The teammate characters have modelled eyes/lips, so they intentionally get
  // no procedural face overlay. This no-op keeps the shared face contract.
  const createModelledFace = () => ({
    group: null, mesh: null, parts: {}, anchors: {}, head: null, visible: false, params: {},
    set() {}, reset() {}, update() {}, setVisible() {}, setIdleBlink() {},
    metrics: () => ({ triangles: 0, vertices: 0, drawCalls: 0, headBone: null }), dispose() {}
  });
  const makeActor = ({ scene, animations }, index) => {
    const actor = new THREE.Group();
    actor.name = 'Venue actor ' + index;
    fitCharacter(THREE, actor, scene, 1.68);
    scene.traverse(item => { if (item.isMesh || item.isSkinnedMesh) item.castShadow = true; });
    people.add(actor);
    const mixer = new THREE.AnimationMixer(scene);
    const clips = {};
    for (const [key, suffix] of [['walk','Walk'], ['idle','Idle']]) {
      const clip = animations.find(clip => clip.name.split('|').at(-1) === suffix);
      if (clip) clips[key] = mixer.clipAction(clip);
    }
    const bones = Object.fromEntries(collectBones(scene).map(bone => [bone.name.replaceAll(/[^a-zA-Z0-9]/g, ''), bone]));
    const seat = picnic && index === 0 ? { seatTop: .16, floorSeat: true } :
      picnic && index === 5 ? { seatTop: .04 } : undefined;
    // Animatable face: one draw call per character, driven by the shared
    // 18-parameter contract. It follows the Head bone and idles/blinks locally
    // until the lip-sync engine writes params. The three modelled-face
    // characters skip it so they never get a second face drawn over theirs.
    const characterKey = characterNames[index] ?? visitorModel;
    // One Skeleton per bone set instead of one per piece (skeleton-share.mjs),
    // then one skinned draw call per character with the material colours baked
    // into the vertices (character-merge.mjs). The face rig addresses the head
    // skin by region instead of by material name.
    shareSkeletons(scene);
    mergeCharacterSkins(THREE, scene, { name: `${characterKey} merged` });
    const face = modelledFaces.has(characterKey) ? createModelledFace() : createFaceRig(THREE, scene, {
      persona: characterKey.toLowerCase()
    });
    face.set(NEUTRAL_FACE_PARAMS);
    return { actor, mixer, clips, bones, face, isWaiter: index === 5, seatPose: createSeatPose(THREE, actor, bones, seat),
      walkSpeed: authoredWalkSpeed(characterKey),
      // Date and waiter every frame; extras at 30 Hz to halve mixer + seat IK.
      animationInterval: index === 0 || index === 5 ? 0 : 1 / 30,
      animation: createNpcAnimation(THREE, actor, bones) };
  };
  const actors = [];
  for (let index = 0; index < characterNames.length; index++) {
    await breathe();
    actors.push(makeActor(loaded[index], index));
  }
  actors[5].actor.position.fromArray(routes.serviceHome);
  await breathe();
  const eventVisitor = makeActor(loaded.at(-1), characterNames.length);
  eventVisitor.actor.name = 'Event visitor for ' + persona.id;
  eventVisitor.actor.visible = false;
  await breathe();
  const movingActors = [...actors, eventVisitor];
  // Hook for the lip-sync engine / orchestration: faces.get('bia') etc.
  const faces = new Map();
  for (let index = 0; index < actors.length; index++) faces.set(characterNames[index], actors[index].face);
  faces.set('visitor', eventVisitor.face);
  const npcSolids = solids.filter(({ size, position }) => position[1] + size[1] / 2 > .30);
  if (!picnic) {
    for (const seat of [seats.spare_1, seats.spare_2]) {
      const [x, , z] = seat.position;
      npcSolids.push({ position: [x,.45,z], size: [.49,.9,.51] });
    }
  } else {
    // The authored trunks, benches, bins, lamps and rocks are the real
    // obstacles; feed their fitted colliders to the pedestrian stepper.
    for (const collider of picnicPark?.colliders ?? []) {
      const [x, , z] = collider.position;
      if (Math.hypot(x, z) > 14) continue;
      const width = collider.shape === 'cylinder' ? collider.radius * 2 : collider.size[0];
      const depth = collider.shape === 'cylinder' ? collider.radius * 2 : collider.size[2];
      npcSolids.push({ position: [x, .5, z], size: [width, 1, depth] });
    }
  }
  const date = actors[0];
  const physicalScene = createPhysicalScene(THREE, { parent: tableProps, camera, date, props: propsById,
    venueId: venue.id, audio: audioCue, isVr, surfaceHeight: bistroScene ? .767 : picnic ? .012 : .787,
    complete: (id, mechanical) => voice.physical(id, mechanical) });
  const npcPhysics = createNpcPhysicalSystem(THREE, {
    world, group, debugGroup: group, actors: [...actors, eventVisitor], date, props,
    profile: persona.id,
    onHaptic: haptic, onSocial: (action, speed, side) => react(action, speed, side),
    viewerPosition, audio: audioCue,
    debug: typeof location !== 'undefined' && /ragdoll/i.test(
      new URLSearchParams(location.search).get('debug') ?? '')
  });
  await breathe();
  let candyGlimpseAllowed = true;
  const candyEffects = createCandyEffects(THREE, { group, camera, actors, date, candy,
    reduced: reducedEffects(), canGlimpse: () => candyGlimpseAllowed });
  let interactionMenu = 'root';
  let interactionCategory = null;
  // Animated every tick, so they live outside the frozen/batched architecture.
  const dateDrink = cylinder([.035,.072,.035], [0,-4,0], ceramic, tableProps);
  dateDrink.visible = false;
  const glass = new THREE.MeshBasicMaterial({ color: 0x9cc4d0, transparent: true, opacity: .68 });
  const splash = Array.from({ length: 7 }, () => sphere([.03,.009,.021], [0,0,0], glass, tableProps));
  const trayRig = objectGroup(THREE, actors[5].actor, 'Service tray on left hand');
  cylinder([.176, .022, .176], [0, 0, 0], brass, trayRig);
  const trayMount = objectGroup(THREE, trayRig, 'Pedido na bandeja');
  trayMount.position.y = .012;
  trayRig.visible = false;
  const carryWrist = new THREE.Vector3();
  const itemStart = new THREE.Vector3();
  const surfaceTarget = new THREE.Vector3();
  const handTarget = new THREE.Vector3();
  const deliveryHand = new THREE.Vector3();
  const palmOffset = new THREE.Vector3();
  const handDirection = new THREE.Vector3();
  const menuItems = menuCatalog.venues[venue.id];
  const wrongDish = g(new THREE.TorusGeometry(.053, .022, 9, 20), [1,1,1],
    [0,.045,0], mat(0xda6d9b), trayRig);
  wrongDish.rotation.x = -Math.PI / 2;
  wrongDish.visible = false;

  const panel = new THREE.Group();
  panel.name = 'venue-event-choices';
  interfaces.add(panel);
  const captionRig = new THREE.Group();
  captionRig.name = 'venue-cinematic-caption';
  camera?.add(captionRig);
  captionRig.position.set(0, -.74, -1.48);
  const panelSurface = textPlane(THREE, 1.30, .27, '', 1300, 270, { kind: 'surface', hud: true });
  panelSurface.position.z = -.01;
  captionRig.add(panelSurface);
  const heading = textPlane(THREE, 1.23, .235, '', 1476, 282, { kind: 'caption', hud: true });
  heading.position.z = .012;
  heading.userData.action = () => replaySpeech();
  captionRig.add(heading);
  const speakerTab = textPlane(THREE, .36, .073, persona.id.toUpperCase(), 720, 146,
    { kind: 'speaker-tab', hud: true });
  speakerTab.position.set(-.43, .148, .025);
  captionRig.add(speakerTab);
  const cards = new Map();
  function makeCard(key) {
    const card = new THREE.Group();
    card.name = 'venue-interaction-' + key;
    const background = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, depthTest: false,
      side: THREE.DoubleSide, toneMapped: false
    }));
    background.renderOrder = 10010;
    const label = textPlane(THREE, .82, INTERACTION_STYLE.cardHeight, '', 1000, 260, { kind: 'arc-label' });
    label.material.depthTest = false;
    label.renderOrder = 10011;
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
  const status = textPlane(THREE, .76, .046, '', 1140, 69, { kind: 'status', hud: true });
  status.position.set(0, -.186, .02);
  captionRig.add(status);
  const orderHud = textPlane(THREE, .66, .056, '', 990, 84, { kind: 'order-status', hud: true });
  orderHud.position.set(0, .37, .035);
  orderHud.visible = false;
  captionRig.add(orderHud);
  const micMeter = textPlane(THREE, .38, .062, '', 512, 84, { kind: 'mic-meter', hud: true });
  micMeter.position.set(.43, .148, .028);
  captionRig.add(micMeter);
  let lastMicKey = '';
  let micClock = 0;
  let lastOrderHint;
  const optionCenter = new THREE.Vector3();
  const qteFocusPoint = new THREE.Vector3();
  const qteSourcePoint = new THREE.Vector3();
  const qteMenuCenter = new THREE.Vector3();
  const qteMenuRight = new THREE.Vector3();
  const qteMenuFacing = new THREE.Vector3();
  const skillMenuCenter = new THREE.Vector3();
  const skillMenuRight = new THREE.Vector3();
  const skillMenuFacing = new THREE.Vector3();
  const playerPosition = new THREE.Vector3();
  const dateRight = new THREE.Vector3();
  const dateForward = new THREE.Vector3();
  const gazeVector = new THREE.Vector3();
  const worldUp = new THREE.Vector3(0, 1, 0);
  let gazeVisible = true;
  let gazeAwayFor = 0;
  let menuPresence = 1;
  const feelingBars = createFeelingBars(THREE);
  camera?.add(feelingBars);
  feelingBars.position.set(.78, -.18, -1.48);
  const eventCue = textPlane(THREE, EVENT_VISUAL_STYLE.cueWidth, EVENT_VISUAL_STYLE.cueHeight,
    '', 1152, 368, { kind: 'event-cue', hud: true });
  eventCue.renderOrder = 10016;
  eventCue.visible = false;
  interfaces.add(eventCue);
  const eventFlash = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.5), new THREE.MeshBasicMaterial({
    color: 0xec4899, transparent: true, opacity: 0, depthTest: false, depthWrite: false, toneMapped: false
  }));
  eventFlash.position.set(0, 0, -1.35);
  eventFlash.renderOrder = 10004;
  camera?.add(eventFlash);
  const eventNotice = textPlane(THREE, .8, .12, '', 1024, 154, { kind: 'event-notice', hud: true });
  eventNotice.position.set(0, -.455, -1.46);
  eventNotice.renderOrder = 10017;
  eventNotice.visible = false;
  camera?.add(eventNotice);
  const qteShade = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 1.7), new THREE.MeshBasicMaterial({
    color: 0x42404b, transparent: true, opacity: 0, depthTest: false, depthWrite: false, toneMapped: false
  }));
  qteShade.position.set(0, 0, -1.39);
  qteShade.renderOrder = 10003;
  camera?.add(qteShade);
  const qteTimer = textPlane(THREE, .36, .20, '', 640, 380, { kind: 'qte-timer', hud: true });
  qteTimer.position.set(0, -.13, -1.44);
  qteTimer.renderOrder = 10018;
  qteTimer.visible = false;
  camera?.add(qteTimer);
  const skillGuide = textPlane(THREE, .72, .18, '', 1024, 250, { kind: 'skill-feedback', hud: true });
  skillGuide.renderOrder = 10018;
  skillGuide.visible = false;
  interfaces.add(skillGuide);
  const tutorialPanel = new THREE.Group();
  tutorialPanel.name = 'Skill tutorial';
  const tutorialSurface = textPlane(THREE, .82, .50, '', 1100, 670, { kind: 'skill-tutorial', hud: true });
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
  qteCup.position.set(...(bistroScene ? [-4.32, .84, 1.60] : [-.32, (picnic ? .012 : .787) + .073, -.20]));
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
  for (const child of qteCup.children) child.renderOrder = 10006;
  interfaces.add(qteCup);
  const qteHalo = new THREE.Group();
  qteHalo.name = 'qte-event-focus';
  const haloInner = new THREE.Mesh(new THREE.RingGeometry(.145, .166, 48),
    new THREE.MeshBasicMaterial({ color: 0xf472b6, transparent: true, opacity: .85,
      depthTest: false, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
  const haloOuter = new THREE.Mesh(new THREE.RingGeometry(.22, .232, 48),
    new THREE.MeshBasicMaterial({ color: 0xf472b6, transparent: true, opacity: .45,
      depthTest: false, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
  haloInner.renderOrder = haloOuter.renderOrder = 10007;
  qteHalo.add(haloInner, haloOuter);
  qteHalo.visible = false;
  interfaces.add(qteHalo);
  const qteFocusLight = new THREE.PointLight(0xf472b6, 0, 2.2, 2);
  // A zero-intensity light still occupies a slot in every standard material's
  // light loop, so the QTE accent is enabled only while the QTE runs.
  qteFocusLight.visible = false;
  interfaces.add(qteFocusLight);
  const failureScreen = createFailureScreen(THREE, camera);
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
      if (prop.restock) prop.restockAt = world.time + 8;
    }
  });
  for (const prop of props) impacts.watch(prop);
  const swipes = new Map();
  let tickSeconds = 1 / 60;
  const lastChairScrape = new Map();
  let npcClock;
  for (const prop of props) prop.body.addEventListener('collide', ({ body, contact }) => {
    const character = byBody.get(body);
    if ((!character && body !== face && body !== torso) || !current || prop.owner ||
      current.time - (prop.releasedAt ?? -20) > 2) return;
    const speed = Math.abs(contact.getImpactVelocityAlongNormal());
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
  let lastBeat;
  let lastResolvedMenu;
  let lastEventCue = '';
  let lastEventNotice = '';
  let visitorDeparting = false;
  let tableService = null;
  let serviceRandom;
  let handledOrderTurns = new Set();
  const queuedOrders = [];
  let lastQteActive = false;
  let qteMenuLocked = false;
  let skillMenuLocked = false;
  let skillGuideClock = 0;
  let lastTutorialFrame = -1;
  let tutorialPresence = 0;
  let qteShadeAmount = 0;
  let lastQteTimerDrawn = -1;
  let lastQteSecond = 5;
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
    announce(kind, source, { ...candyAtmosphere(candy, reducedEffects()), ...details });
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

  // Venue flavour lights are mostly decoration. Every visible local light is
  // evaluated by every lit fragment, so keep only the written budget around the
  // table (light-budget.mjs); the unlit bulbs and neon tubes stay emissive.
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
    batchStaticMeshes(THREE, architecture, { min: 4 });
    batchStaticMeshes(THREE, furnishings, { min: 4 });
  }
  freezeStaticTransforms(architecture);
  freezeStaticTransforms(furnishings);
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
      if (character === date) speechHead.copy(faceHead);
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
    if (lastGesture && lastGesture !== 'none') {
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

  function tick(dt, view) {
    if (!musicStarted) {
      musicStarted = true;
      music.start();
    }
    updateCandyLighting();
    current = view;
    npcPhysics.restoreAnimation();
    tickSeconds = dt;
    const worldDt = view.worldDelta ?? dt;
    npcClock ??= createNpcClocks(view.session.eventSeed);
    const t = view.time;
    if (parkWind) updateParkWind(parkWind, t);
    if (bistroScene) bistroScene.update(t);
    const beat = view.beat;
    const eventVisual = beat?.definition.visual ?? beat?.definition.id;
    const eventState = eventCueState(beat, t);
    const eventAge = beat ? Math.max(0, t - beat.at) : 0;
    const qte = view.qte;
    const qteSettings = qteConfig(beat?.definition.id);
    const qteActive = Boolean(qte);
    if (qteActive !== lastQteActive) {
      audioCue(qteActive ? 'qte_start' : 'qte_end', new THREE.Vector3(...(qteSettings?.focus ?? [-.32, 1.18, -.24])));
      lastQteActive = qteActive;
      qteMenuLocked = false;
    }
    qteShadeAmount = THREE.MathUtils.damp(qteShadeAmount, qteActive ? 1 : 0, qteActive ? 9 : 5, dt);
    qteShade.material.opacity = qteShadeAmount * (qteSettings?.dim ?? .38);
    qteShade.visible = qteShadeAmount > .01;
    if (qteActive || qteShadeAmount > .001) tintWorld(qteShadeAmount, qteSettings);
    else if (qteMaterials) tintWorld(0);
    qteTimer.visible = qteActive;
    if (qteActive) {
      const rounded = Math.ceil(qte.remaining * 20) / 20;
      const second = Math.ceil(qte.remaining);
      if (second < lastQteSecond && second > 0)
        audioCue('qte_tick', qteFocusPoint.fromArray(qteSettings.focus));
      lastQteSecond = second;
      if (rounded !== lastQteTimerDrawn) {
        lastQteTimerDrawn = rounded;
        qteTimer.userData.color = '#' + qteSettings.color.toString(16).padStart(6, '0');
        qteTimer.userData.draw(rounded, qte.duration, eventState?.title);
      }
      qteFocusPoint.fromArray(qteSettings.focus);
      qteSourcePoint.copy(qteFocusPoint);
      if (beat.definition.id === 'water_spill') qteSourcePoint.copy(qteCup.position).addScaledVector(worldUp, .07);
      if (beat.definition.id === 'dropped_menu')
        qteSourcePoint.copy(propsById.menu.mesh.position).addScaledVector(worldUp, .12);
    } else {
      lastQteTimerDrawn = -1;
      lastQteSecond = 5;
    }
    qteHalo.visible = qteActive;
    qteFocusLight.intensity = qteShadeAmount * 2.2;
    qteFocusLight.visible = qteShadeAmount > .01;
    if (qteActive) {
      qteHalo.position.copy(qteSourcePoint);
      qteFocusLight.position.copy(qteSourcePoint);
      if (viewerPosition) playerPosition.copy(viewerPosition());
      qteHalo.lookAt(playerPosition);
      qteHalo.scale.setScalar(THREE.MathUtils.clamp(playerPosition.distanceTo(qteSourcePoint) / 2.2, .8, 3.5));
      haloInner.material.color.setHex(qteSettings.color);
      haloOuter.material.color.setHex(qteSettings.color);
      qteFocusLight.color.setHex(qteSettings.color);
      haloInner.material.opacity = .7 + .12 * Math.sin((qte.duration - qte.remaining) * 5);
    }
    qteCup.visible = beat?.definition.id === 'water_spill' &&
      (qteActive || beat.phase === 'resolve');
    if (qteCup.visible) {
      const progress = qteActive ? 1 - qte.remaining / qte.duration : 1;
      const targetTip = beat?.choiceId === 'help' ? -.08 : -.7;
      qteCup.rotation.z = qteActive ? -.58 * THREE.MathUtils.smoothstep(progress, 0, 1) :
        THREE.MathUtils.lerp(qteCup.rotation.z, targetTip, Math.min(1, dt * 8));
    }
    eventNotice.visible = Boolean(eventState && eventState.opacity > .01 && beat.phase !== 'resolve' && !qteActive);
    if (eventNotice.visible) {
      eventNotice.material.opacity = eventState.opacity;
      eventNotice.position.y = -.455 - eventState.lift * .28;
      if (lastEventNotice !== eventState.title) {
        lastEventNotice = eventState.title;
        eventNotice.userData.draw(eventState.title);
      }
    } else lastEventNotice = '';
    eventCue.visible = Boolean(eventState && eventState.opacity > .01 && !qteActive);
    if (eventState) {
      if (eventVisual === 'bathroom_mishap')
        eventCue.position.set(restroom.position.x, 2.48, restroom.position.z);
      else eventCue.position.fromArray(eventState.anchor);
      eventCue.position.y += eventState.lift;
      if (viewerPosition) playerPosition.copy(viewerPosition());
      const distance = playerPosition.distanceTo(eventCue.position);
      eventCue.scale.setScalar(THREE.MathUtils.clamp(distance / 2.3, .8, 1.8));
      eventCue.lookAt(playerPosition);
      eventCue.material.opacity = eventState.opacity;
      const cueLabel = eventState.title + '|' + (eventState.remaining ?? '');
      if (cueLabel !== lastEventCue) {
        lastEventCue = cueLabel;
        eventCue.userData.draw(eventState.title, eventState.remaining);
      }
    } else lastEventCue = '';
    const flashProgress = beat?.phase === 'announce' ? (t - beat.at) / EVENT_VISUAL_STYLE.flashSeconds :
      qteActive ? (qte.duration - qte.remaining) / EVENT_VISUAL_STYLE.flashSeconds : 1;
    if (qteActive) eventFlash.material.color.setHex(qteSettings.color);
    else eventFlash.material.color.setHex(0xec4899);
    eventFlash.material.opacity = flashProgress >= 0 && flashProgress < 1 ?
      Math.sin(Math.PI * flashProgress) ** 2 * EVENT_VISUAL_STYLE.flashOpacity : 0;
    if (view.caption !== lastCaption || view.gesture !== lastGesture) {
      lastCaption = view.caption; lastGesture = view.gesture; gestureStart = t;
    }
    const duties = npcClock(t);
    for (let i = 0; i < duties.length; i++) actors[i+1].actor.userData.need = duties[i];
    actors[0].actor.userData.activity = view.departureAt != null ? 'leaving' :
      view.session.phase === 'dialogue' ? 'seated' : 'walking';
    actors[1].actor.userData.activity = duties[0].active ? 'restroom' : 'seated';
    actors[2].actor.userData.activity = duties[1].active ? 'eating' : 'seated';
    actors[3].actor.userData.activity = duties[2].active ? 'talking' : 'seated';
    actors[4].actor.userData.activity = !duties[3].active ? 'away' : duties[3].age < 5 || duties[3].age > 12 ? 'walking' : 'seated';
    const visit = friendVisitMotion(beat, t);
    if (visit.visible) visitorDeparting = Boolean(visit.leaving);
    const visitorExit = routes.visitor[0];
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
    const exitProgress = THREE.MathUtils.clamp((leave - .7) / Math.max(4.1, pathLength(dateRoute) / 2), 0, 1);
    const exit = dateRoute[0];
    const atExit = Math.hypot(date.actor.position.x - exit[0], date.actor.position.z - exit[2]) < .07;
    date.actor.visible = view.session.phase !== 'waiting' && !(exitProgress >= 1 && atExit);
    const seated = ['seating', 'dialogue', 'ending', 'completed'].includes(view.session.phase);
    if (leave >= 0) updateActor(date, [...dateRoute].reverse(), exitProgress, leave > .7 && exitProgress < 1,
      THREE.MathUtils.clamp(1 - leave / .7, 0, 1), worldDt, seats.date_seat.yaw);
    else updateActor(date, dateRoute, (t - 1) / 5.4, moving, seated ? Math.min(1, (t - 6.5) / .9) : 0, worldDt, seats.date_seat.yaw);
    const flinch = view.reaction && view.reaction.id.startsWith('impact_') && t - view.reaction.at < 1.2;
    if (flinch) date.actor.userData.activity = 'recoiling';
    if (qteActive && qte.duration - qte.remaining > 1.6)
      date.animation.gesture('startle', qte.duration - qte.remaining - 1.6);
    else if (visitorState.visible && !visitorState.leaving &&
      eventAge >= FRIEND_VISIT.arrivalSeconds - .25 && eventAge < FRIEND_VISIT.arrivalSeconds + 1.15)
      date.animation.gesture('look_away', eventAge - FRIEND_VISIT.arrivalSeconds + .25);
    else if (eventState && ['animate', 'choice_window'].includes(beat.phase) && t - beat.at < 2.65)
      date.animation.gesture(eventState.gesture, (t - beat.at - 1.1) % 1.7);
    else if (physicalScene.diningState().eating)
      date.animation.gesture('eat', physicalScene.diningState().elapsed % 1.5, .9);
    else if (view.gesture !== 'none') date.animation.gesture(view.gesture, t - gestureStart);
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
      if (viewerPosition) playerPosition.copy(viewerPosition());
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
      if (feelingBars.visible) {
        feelingBars.userData.draw(view.session.relationship, t);
      }
    } else {
      facePoint.set(0,-4,0);
      face.position.copy(facePoint);
      torso.position.copy(facePoint);
      face.aabbNeedsUpdate = torso.aabbNeedsUpdate = true;
    }

    const wrist = date.bones.WristR;
    dateDrink.visible = Boolean(wrist && !flinch && view.gesture === 'sip' && t - gestureStart > .18 &&
      t - gestureStart < 1.28 && date.actor.visible);
    if (dateDrink.visible) wrist.getWorldPosition(dateDrink.position).add(new THREE.Vector3(0,.06,0));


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
    const restroomDrive = Math.min(bathroomAngle || 0, manualDoorAngle(restroom, t));
    if (restroomMechanism) {
      if (restroomDrive < -.01) restroomMechanism.drive(restroomDrive, { force: true });
      else restroomMechanism.releaseDrive();
    }
    const bath = bathroomTime < 6 ? 0 : bathroomTime < 11 ? (bathroomTime - 6) / 5 :
      bathroomTime < 14 ? 1 : Math.max(0, 1 - (bathroomTime - 14) / 5);
    const bathSit = bathroomTime < 6 ? THREE.MathUtils.clamp(6 - bathroomTime, 0, 1) :
      THREE.MathUtils.clamp(bathroomTime - 19, 0, 1);
    actors[1].actor.visible = picnic || bath !== 1;
    if (picnic) updateActor(actors[1], [parkGuest], 0, false, 0, worldDt, .56);
    else {
      const returning = bathroomTime >= 14;
      updateActor(actors[1], returning ? [...routes.restroom].reverse() : routes.restroom,
        returning ? 1 - bath : bath, bath > 0 && bath < 1, bathSit, worldDt, seats.restroom_guest.yaw);
    }
    for (const [index, name] of [[2, 'chat_near'], [3, 'chat_far']]) {
      const seat = seats[name];
      if (picnic) {
        const progress = (t + index * 5) % 22 / 22;
        actors[index].actor.visible = progress > .02 && progress < .98;
        updateActor(actors[index], parkWalkerRoutes[index - 2], progress, true, 0, worldDt, seat.yaw);
        actors[index].actor.userData.activity = 'walking';
      } else updateActor(actors[index], [seat.position], 0, false, 1, worldDt, seat.yaw);
      if (!picnic && duties[index - 1].active && beat?.phase !== 'animate' && beat?.phase !== 'choice_window')
        actors[index].animation.gesture(index === 2 ? 'sip' : 'nod', duties[index-1].age);
    }
    const entryDuty = duties[3];
    const entry = entryDuty.age;
    const guest = entry < 5 ? entry / 5 : entry > 12 ? Math.max(0, 1 - (entry - 12) / 6) : 1;
    const guestSit = THREE.MathUtils.clamp(Math.min(entry - 5, 12 - entry), 0, 1);
    const staff = picnic ? parkVendor : venue.id === 'sushi' ? [-1.55, 0, -7.53] :
      venue.id === 'bar' ? [4.65, 0, -4.88] : null;
    actors[4].actor.visible = Boolean(staff) || entryDuty.active;
    if (staff) {
      updateActor(actors[4], [staff], 0, false, 0, worldDt, picnic ? 0 : venue.id === 'bar' ? -.22 : 0);
      const age = (t + 2.2) % 9;
      const work = THREE.MathUtils.smoothstep(age, .9, 1.4) *
        (1 - THREE.MathUtils.smoothstep(age, 4.2, 4.9));
      if (work) {
        const height = picnic ? 1.08 : venue.id === 'bar' ? 1.19 : 1.04;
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
      const route = visitorState.leaving ? [...routes.visitor].reverse() : routes.visitor;
      updateActor(eventVisitor, route, visitorState.progress,
        visitorState.leaving ? visitorState.progress > 0 && visitorState.progress < 1 : visitorState.arriving,
        0, worldDt, -Math.PI / 2);
      if (!visitorState.leaving && eventAge >= FRIEND_VISIT.arrivalSeconds - .45)
        eventVisitor.animation.gesture('wave', eventAge - FRIEND_VISIT.arrivalSeconds + .45);
      if (visitorState.leaving && beat?.choiceId === 'introduce')
        eventVisitor.animation.gesture('nod', t - beat.resolvedAt);
      if (eventCue.visible && eventVisual === 'awkward_friend') {
        eventCue.position.copy(eventVisitor.actor.position).addScaledVector(worldUp, 1.84);
        eventCue.lookAt(playerPosition);
      }
      if (!visitorState.leaving && renderedTime < beat.at + FRIEND_VISIT.arrivalSeconds &&
        t >= beat.at + FRIEND_VISIT.arrivalSeconds)
        audioCue('friend_arrival', eventVisitor.actor.position);
    }
    if (!picnic) {
      const [entryX, entryZ] = bistroScene ? [2.6, 6.1] : [4.19, -7.72];
      const doorProximity = Math.min(...[date, actors[4], eventVisitor].filter(({ actor }) => actor.visible)
        .map(({ actor }) => Math.hypot(actor.position.x - entryX, actor.position.z - entryZ)));
      const angle = -1.50 * (1 - THREE.MathUtils.smoothstep(doorProximity, .40, 1.42));
      const targetAngle = Math.min(angle, manualDoorAngle(entrance, t));
      if (entranceMechanism) {
        if (targetAngle < -.01) entranceMechanism.drive(targetAngle, { force: true });
        else entranceMechanism.releaseDrive();
      }
    }
    const waiterAtDate = ['water_spill','wrong_order'].includes(eventVisual) && beat.phase !== 'cooldown';
    const server = actors[5];
    const serviceProgress = THREE.MathUtils.smoothstep(eventAge, .05, 4.4);
    const tableMotion = updateTableService(t, worldDt, view.orders);
    server.actor.visible = Boolean(tableMotion) || waiterAtDate;
    if (!tableMotion && waiterAtDate) {
      updateActor(server, routes.service, serviceProgress, serviceProgress < 1, 0, worldDt, -Math.PI / 2);
    }
    const eventTray = !tableMotion && waiterAtDate;
    const orderOnTray = tableMotion?.phase === 'returning' || tableMotion?.phase === 'presenting' && !tableMotion.delivered;
    trayRig.visible = Boolean(eventTray || orderOnTray || ['presenting', 'leaving'].includes(tableMotion?.phase));
    trayMount.visible = Boolean(orderOnTray);
    wrongDish.visible = eventTray && eventVisual === 'wrong_order';
    server.actor.userData.activity = server.actor.visible ?
      server.walking ? 'walking' : tableMotion?.phase === 'presenting' || waiterAtDate ? 'serving' : 'waiting' : 'away';
    if (beat && ['qte', 'animate', 'choice_window'].includes(beat.phase)) {
      if (eventTray && eventVisual === 'water_spill') server.animation.gesture('startle',
        qteActive ? qte.duration - qte.remaining - 1.4 : eventAge - 2.05);
      if (eventTray && eventVisual === 'wrong_order') server.animation.gesture('shrug', eventAge - 2.0);
      if (eventVisual === 'loud_guest' && actors[2].bones.Head && !actors[2].walking) {
        actors[2].animation.gesture('laugh', Math.min(1.42, Math.max(0, t - beat.at - .55)));
      }
    }
    if (trayRig.visible) {
      trayRig.rotation.z = eventTray && eventVisual === 'water_spill' ?
        qteActive ? .44 * THREE.MathUtils.smoothstep(1 - qte.remaining / qte.duration, .1, .92) :
          .43 * Math.sin(Math.PI * THREE.MathUtils.smoothstep(eventAge, 2.2, 3.5)) : 0;
      poseWaiter(server, tableMotion, t);
    }
    if (beat && (beat.phase === 'animate' || qteActive && eventVisual !== 'water_spill') &&
      lastBeat !== beat.definition.id) {
      lastBeat = beat.definition.id;
      const emitter = picnic && eventVisual === 'water_spill' ? propsById.picnic_kombucha.mesh.position :
        eventVisual === 'loud_guest' ? actors[2].actor.position :
        eventVisual === 'bathroom_mishap' ? restroom.position :
          eventVisual === 'awkward_friend' ? eventVisitor.actor.position : actors[5].actor.position;
      audioCue(eventVisual, emitter);
      if (beat.presentation.prop) {
        const prop = propsById[beat.presentation.prop];
        if (prop) {
          resetProp(prop);
          if (!prop.owner && eventVisual === 'dropped_menu') prop.body.velocity.set(0, .17, 1.27);
          if (picnic && !prop.owner && eventVisual === 'water_spill')
            prop.body.angularVelocity.set(0, 0, 7);
        }
      }
    }
    if (eventVisual === 'dropped_menu' && beat.phase === 'resolve' && beat.choiceId === 'grab' &&
      lastResolvedMenu !== beat.resolvedAt) {
      lastResolvedMenu = beat.resolvedAt;
      resetProp(propsById.menu);
    }
    const water = eventVisual === 'water_spill' && beat.choiceId !== 'help' &&
      ['animate','choice_window','resolve'].includes(beat.phase);
    for (let i = 0; i < splash.length; i++) {
      const flying = water && eventAge >= 2 && eventAge < 3.45;
      splash[i].visible = water && (flying || eventAge >= 3.45);
      const flight = THREE.MathUtils.clamp((eventAge - 2 - i * .055) / .75, 0, 1);
      const angle = i * 2.4;
      splash[i].position.set((picnic ? .25 : -.32) + Math.cos(angle) * (.035 + flight * .14),
        (picnic ? .031 : .793) + (flying ? .027 + Math.sin(Math.PI * flight) * (.09 + i * .008) : 0),
        (picnic ? .27 : beat?.choiceId === 'protect' ? .08 : -.25) + Math.sin(angle) * (.035 + flight * .15));
    }
    if (renderedTime < 1 && t >= 1) {
      audioCue('entrance', date.actor.position);
      if (candy === 'hortela') audioCue('mint', date.actor.position);
    }
    if (moving && Math.floor(t * 2) !== Math.floor(renderedTime * 2)) audioCue('step', date.actor.position);
    if (Math.floor(t / 6) > Math.floor(renderedTime / 6))
      audioCue('ambience', actors[picnic ? 2 : 5].actor.position);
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
    for (const held of holds.values()) {
      if (!held.target) continue;
      driveHeldBody(held.prop.body, held.target, held.rotation, world.contacts);
      held.speed = new THREE.Vector3().copy(held.prop.body.velocity);
    }
    updateChairSeating(view);
    mechanisms.step(worldDt);
    world.step(1 / 72, worldDt, 3);
    mechanisms.sync();
    impacts.update(worldDt);
    if (viewerPosition && viewerDirection)
      liquids.tick(worldDt, mouthPoint(THREE, viewerPosition(), viewerDirection()));
    for (const prop of props) {
      if (prop.broken) {
        if (prop.restockAt <= world.time) restockProp(prop);
        continue;
      }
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
    npcPhysics.commit(worldDt);
    updateFaces(worldDt);
    candyGlimpseAllowed = !qteActive && !physicalScene.state() &&
      !(beat && ['qte', 'animate', 'choice_window'].includes(beat.phase));
    candyEffects.tick(dt);
    animateMenu(dt);
    if (menuState.held && view.canSpeak && !physicalScene.state() && !speech.playing()) voice.resumeMenu();
    const voiceSkill = physicalScene.state();
    const voiceBlocked = !view.canSpeak || Boolean(speech.playing()) || Boolean(voiceSkill) || qteActive ||
      Boolean(beat && ['qte', 'animate', 'choice_window'].includes(beat.phase));
    voice.tick(voiceBlocked);
    const voiceState = voice.state();
    music.tick(dt, { duck: voiceState.busy || voiceState.recording });
    const duckLevel = voiceState.busy || voiceState.recording ? 1 : 0;
    if (duckLevel !== lastDuck) { lastDuck = duckLevel; duckAudio(duckLevel); }
    const orderHint = menuState.held ? (
      voiceState.muted ? 'Microfone mudo · ative para ditar o pedido' :
        voiceState.unavailable ? 'Microfone indisponível neste navegador' :
          voiceState.menuRecording ? '● Microfone aberto · diga o nome do item' :
            speech.playing() ? 'O microfone abre quando a personagem terminar de falar' :
              voiceState.menuPaused ? 'Solte e pegue o cardápio para reabrir o microfone' :
                'Diga o nome do item para pedir') : '';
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
          voiceState.busy || voiceBlocked ? 'Aguardando resposta' :
            voiceState.speaking ? 'Você está falando' : 'Ouvindo';
      const meterTone = voiceState.muted ? 'muted' :
        voiceState.unavailable ? 'off' :
          voiceState.busy || voiceBlocked ? 'waiting' :
            voiceState.speaking ? 'speaking' : 'listening';
      const meterKey = meterLabel + '|' + meterTone + '|' + Math.round(voiceState.level * 8);
      if (meterKey !== lastMicKey) {
        lastMicKey = meterKey;
        micMeter.userData.draw(meterLabel, voiceState.level, meterTone);
      }
    }
    micMeter.visible = view.session.phase === 'dialogue';
    const spoken = view.caption + '|' + (view.speechRef ?? '');
    if (voiceState.busy) speech.stop();
    else if (spoken !== lastSpoken) {
      lastSpoken = spoken;
      speech.say(view);
    }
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
        item.lookAt(playerPosition);
        item.userData.draw(item === skillHelp ? '?' : '×', null, item.userData.focused ? 'focus' : 'default');
      }
      skillGuide.visible = skill.action.type !== 'instant' && !tutorial &&
        (skill.stage === 'countdown' || skill.stage === 'result' || skill.feedback?.age < 1.05);
      if (skillGuide.visible) {
        skillGuide.position.copy(skillMenuCenter).addScaledVector(skillMenuRight, -.46)
          .addScaledVector(worldUp, SKILL_UI.guideLift);
        skillGuide.lookAt(playerPosition);
        skillGuideClock += dt;
        if (skillGuideClock >= .033) { skillGuide.userData.draw(skill); skillGuideClock = 0; }
      }
    }
    if (beat || view.session.phase !== 'dialogue') interactionMenu = 'root';
    const eventChoice = beat && ['qte', 'animate', 'choice_window'].includes(beat.phase);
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
        if (!menuState.held && voiceState.ready && !voiceState.unavailable && view.canSpeak) utilities.push({ key: 'mute',
          label: voiceState.muted ? 'Ativar microfone' : 'Silenciar microfone',
          action: voice.toggleMute, tone: voiceState.muted ? 'recording' : 'voice' });
        utilities.push({ key: 'recenter', label: 'Centralizar', action: recenter });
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
    const remaining = beat?.phase === 'choice_window' && Number.isFinite(beat.closesAt) ?
      Math.max(0, Math.ceil(beat.closesAt - t)) : null;
    const statusLine = [view.reflecting ? 'Ouça a resposta antes de continuar' : '',
      !menuState.held && voiceState.message ? voiceState.message : '',
      remaining == null ? '' : remaining + ' s para decidir'
    ].filter(Boolean).join('  ·  ');
    const label = [view.caption, view.result, statusLine, ...actions.map(action => action.label),
      ...utilities.map(action => action.label)].join('|');
    if (label !== lastView) {
      lastView = label;
      heading.userData.draw(view.caption);
      status.visible = Boolean(statusLine);
      if (status.visible) status.userData.draw(statusLine);
      panelSurface.userData.draw();
    }
    const available = [...actions, ...utilities];
    const eventNeedsChoice = eventChoice;
    menuPresence = THREE.MathUtils.clamp(menuPresence + dt /
      (gazeVisible || eventNeedsChoice ? INTERACTION_STYLE.gazeEnterSeconds : -INTERACTION_STYLE.gazeExitSeconds), 0, 1);
    const slots = qteActive || skill ? qteMenuSlots(available.length) : arcSlots(available.length);
    const eventPlacement = eventArcPlacement(beat);
    if (qteActive && !qteMenuLocked) {
      qteMenuCenter.fromArray(qteMenuAnchor(qteFocusPoint.toArray(), playerPosition.toArray(),
        viewerDirection?.().toArray() ?? [0,0,-1]));
      qteMenuFacing.copy(playerPosition).sub(qteMenuCenter).setY(0).normalize();
      qteMenuRight.crossVectors(worldUp, qteMenuFacing).normalize();
      qteMenuLocked = true;
    }
    const width = cardWidth(available.length);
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
      const slot = slots[index];
      data.target.copy(qteActive ? qteMenuCenter : skill ? skillMenuCenter : optionCenter)
        .addScaledVector(qteActive ? qteMenuRight : skill ? skillMenuRight : dateRight, slot.x)
        .addScaledVector(worldUp, slot.y - (qteActive || skill ? 0 : eventPlacement.drop))
        .addScaledVector(qteActive ? qteMenuFacing : skill ? skillMenuFacing : dateForward,
          qteActive || skill ? 0 : slot.depth + eventPlacement.forward)
        .addScaledVector(worldUp, -INTERACTION_STYLE.gazeRise * (1 - menuPresence));
      panel.worldToLocal(data.target);
      if (data.entering) {
        card.position.copy(data.target).addScaledVector(worldUp, -.075);
        data.entering = false;
      }
      card.visible = menuPresence > .04;
      card.position.lerp(data.target, Math.min(1, dt * INTERACTION_STYLE.moveSpeed));
      card.lookAt(playerPosition);
      card.rotateZ(slot.tilt);
      data.opacity = Math.min(1, data.opacity + dt / INTERACTION_STYLE.enterSeconds);
      const selected = data.focused || t < data.flashUntil;
      if (data.selected !== (t < data.flashUntil)) {
        data.selected = t < data.flashUntil;
        drawCard(card, width);
      }
      data.background.material.opacity = data.opacity * menuPresence * (selected ? 1 : INTERACTION_STYLE.opacity);
      data.label.material.opacity = data.opacity * menuPresence;
      const cueAge = beat?.phase === 'choice_window' ? Math.max(0, t - beat.at - 3.2) : Infinity;
      const cuePulse = data.event && cueAge < EVENT_VISUAL_STYLE.focusPulseSeconds ?
        Math.sin(Math.PI * cueAge / EVENT_VISUAL_STYLE.focusPulseSeconds) * (EVENT_VISUAL_STYLE.pulseScale - 1) : 0;
      const scale = data.focused ? INTERACTION_STYLE.focusScale : 1 + cuePulse;
      card.scale.setScalar(THREE.MathUtils.lerp(card.scale.x, scale, Math.min(1, dt * 14)));
    });
    for (const [key, card] of cards) {
      if (activeKeys.has(key)) continue;
      const data = card.userData;
      data.action = null;
      data.opacity = Math.max(0, data.opacity - dt / INTERACTION_STYLE.enterSeconds);
      data.background.material.opacity = data.opacity * menuPresence * INTERACTION_STYLE.opacity;
      data.label.material.opacity = data.opacity * menuPresence;
      if (data.opacity === 0) card.visible = false;
    }
    failureScreen.update(view);
  }

  // Reused between actors inside a tick: the pedestrian stepper only reads it.
  const occupiedScratch = [];

  function updateActor(character, route, amount, walk, sitting, dt, yaw) {
    const { actor, mixer, clips, seatPose, animation } = character;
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
    const next = frozen || !(character.placed && route.length > 1) ? null :
      npcStep(x, z, goalX, goalZ, (character.isWaiter ? 1.67 : 2.45) * dt, npcSolids, occupiedScratch);
    const nextX = next ? next[0] : goalX;
    const nextZ = next ? next[1] : goalZ;
    (character.navigation ??= Object.create(null));
    Object.assign(character.navigation, { x, z, goalX, goalZ, nextX, nextZ, dt, maxStep: 2.45 * dt, frozen });
    if (!frozen) {
      character.referenceX = nextX;
      character.referenceZ = nextZ;
    }
    const displacement = Math.hypot(nextX - x, nextZ - z);
    const moving = frozen ? false : character.placed ? route.length > 1 && displacement > .001 : walk;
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
      character.referenceYaw = currentYaw + THREE.MathUtils.clamp(difference, -dt * 8, dt * 8);
    }
    // The physics rig owns the full pose. Reset any previous roll/pitch before
    // the animation reference is sampled so the reference frame cannot drift
    // with the ragdoll.
    actor.rotation.set(0, character.referenceYaw ?? 0, 0);
    actor.position.set(nextX, 0, nextZ);
    character.placed = actor.visible;
    character.walking = moving;
    const clip = moving ? clips.walk : clips.idle;
    if (clip && clip !== character.active) {
      character.active?.fadeOut(.16);
      clip.reset().fadeIn(.16).play();
      character.active = clip;
    }
    if (moving && clip) clip.setEffectiveTimeScale(
      walkTimeScale(displacement / Math.max(.01, dt), character.walkSpeed));
    // The date and the waiter must stay smooth; background NPCs animate at
    // 30 Hz (the headset runs at 72 Hz, so every other frame is invisible).
    // The skip also skips the seat IK pass, which was the most expensive part
    // of the tick for the four seated extras.
    character.animationClock = (character.animationClock ?? 0) + dt;
    const interval = character.animationInterval ?? 0;
    if (!interval || character.animationClock >= interval) {
      animation.reset();
      seatPose.reset();
      mixer.update(character.animationClock);
      if (sitting > 0) seatPose.apply(sitting);
      character.animationClock = 0;
    }
  }

  function poseWaiter(server, state, time) {
    const { actor, animation, bones } = server;
    const age = state?.phase === 'presenting' ? time - state.deliveryAt : 0;
    const bend = THREE.MathUtils.smoothstep(age, .12, .94) *
      (1 - THREE.MathUtils.smoothstep(age, 1.52, 2.26));
    animation.lean(bend * (picnic ? 1.02 : .52));
    const carryHeight = 1.06 - bend * .045 + (server.walking ? Math.sin(time * 10) * .009 : 0);
    animation.reach('L', actor.localToWorld(carryWrist.set(.27 + .08 * bend, carryHeight, .28 - .07 * bend)));
    animation.alignHand('L', handDirection.set(.02, 0, 1).applyQuaternion(actor.quaternion), worldUp);
    if (bones.WristL) actor.worldToLocal(bones.WristL.getWorldPosition(carryWrist));
    else carryWrist.set(.27, carryHeight, .28);
    trayRig.position.copy(carryWrist);
    trayRig.position.y += .036;
    trayRig.position.z += .105;
    if (!age || !bones.WristR) return;

    palmOffset.set(.035, state.isDrink ? .061 : .019, state.isDrink ? -.054 : -.133).applyQuaternion(actor.quaternion);
    if (state.setDown) {
      const release = 1 - THREE.MathUtils.smoothstep(age, 1.53, 2.14);
      handTarget.copy(state.setDown).add(palmOffset);
      handTarget.y += (1 - release) * .14;
      animation.reach('R', handTarget, release);
      return;
    }
    if (!physicalScene.orderTarget(surfaceTarget)) {
      state.deliveryAt = time;
      return;
    }
    const travel = THREE.MathUtils.smoothstep(age, .48, 1.52);
    trayMount.getWorldPosition(itemStart);
    if (age >= .48) {
      state.liftFrom ??= itemStart.clone();
      itemStart.copy(state.liftFrom);
    }
    handTarget.copy(itemStart).lerp(surfaceTarget, travel).add(palmOffset);
    handTarget.y += .108 * Math.sin(Math.PI * travel);
    const reach = THREE.MathUtils.smoothstep(age, .05, .48);
    animation.reach('R', handTarget, reach);
    handDirection.copy(palmOffset).negate();
    animation.alignHand('R', handDirection, worldUp, reach);
    if (age < .48) return;
    bones.WristR.getWorldPosition(deliveryHand).sub(palmOffset);
    state.delivered = physicalScene.serveOrder(travel, deliveryHand);
    if (state.delivered) {
      state.setDown = surfaceTarget.clone();
      trayMount.visible = false;
      audioCue('interaction_clink', surfaceTarget);
    }
  }

  function beginTableService() {
    if (tableService) return;
    tableService = { phase: 'approaching', route: routes.service, startedAt: current?.time ?? 0, order: null,
      deliveryAt: 0 };
  }
  const pathLength = route => route.slice(1).reduce((total, point, index) => {
    const from = route[index]; return total + Math.hypot(point[0] - from[0], point[2] - from[2]);
  }, 0);
  function serviceProgress(route, startedAt, time) {
    const length = Math.max(.1, pathLength(route));
    const duration = length / .95 * 1.32;
    return { progress: THREE.MathUtils.smoothstep(time - startedAt, 0, duration), duration };
  }
  function updateTableService(time, worldDt, orders) {
    if (!tableService && (menuState.held || queuedOrders.length)) beginTableService();
    for (const order of orders ?? []) {
      const reference = order.reference ?? order.turn;
      if (handledOrderTurns.has(reference)) continue;
      handledOrderTurns.add(reference);
      if (!tableService) beginTableService();
      queuedOrders.push(order);
    }
    if (!tableService) return false;
    const state = tableService;
    const server = actors[5];
    server.actor.visible = true;
    if (state.phase === 'ready' && queuedOrders.length) {
      state.order = queuedOrders.shift();
      state.isDrink = menuItems.find(item => item.id === state.order.id)?.category === 'drinks';
      state.phase = 'departing';
      state.startedAt = time;
      state.route = [...state.route].reverse();
    } else if (state.phase === 'waiting_food' && time >= state.readyAt && (state.isDrink || !propsById.plate.broken)) {
      state.phase = 'returning'; state.startedAt = time;
      state.route = [...state.route].reverse();
      if (state.isDrink) {
        const [x, y, z] = state.route.at(-1);
        state.route[state.route.length - 1] = [x, y, z + .34];
      }
      physicalScene.prepareOrder(state.order.id, trayMount);
    }
    if (state.phase === 'approaching' || state.phase === 'departing' || state.phase === 'returning' || state.phase === 'leaving') {
      const travel = serviceProgress(state.route, state.startedAt, time);
      updateActor(server, state.route, travel.progress, travel.progress < .999, 0, worldDt,
        -Math.PI / 2);
      if (travel.progress >= .999 && Math.hypot(server.actor.position.x - state.route.at(-1)[0],
        server.actor.position.z - state.route.at(-1)[2]) < .07) {
        if (state.phase === 'approaching') { state.phase = 'ready'; state.route = [...state.route]; }
        else if (state.phase === 'departing') {
          state.phase = 'waiting_food';
          serviceRandom ??= seededRandom((current?.session.eventSeed ?? 1) ^ 0x2f59a15d);
          state.readyAt = time + 4.5 + serviceRandom() * 5.5;
        } else if (state.phase === 'returning') {
          state.phase = 'presenting'; state.deliveryAt = time;
        } else if (state.phase === 'leaving') tableService = null;
      }
    } else if (state.phase === 'ready' || state.phase === 'waiting_food' || state.phase === 'presenting') {
      const point = state.route.at(-1);
      const age = time - state.deliveryAt;
      const bend = state.phase === 'presenting' ?
        THREE.MathUtils.smoothstep(age, .10, .95) * (1 - THREE.MathUtils.smoothstep(age, 1.55, 2.30)) : 0;
      const stance = bend ? [point[0] - .096 * bend, 0, point[2] + (state.isDrink ? .30 : .27) * bend] : point;
      const crouch = picnic ? 1 : state.isDrink ? .58 : .53;
      updateActor(server, [stance], 0, false, bend * crouch, worldDt, -Math.PI / 2);
      if (state.phase === 'presenting' && age > 2.35) {
        state.phase = 'leaving'; state.startedAt = time; state.route = [...state.route].reverse();
      }
    }
    return state;
  }

  function pickup(id, prop, point, rotation, distance, from = point, wrist = null, {
    adaptive = false, gripType = null, gripThickness = 0
  } = {}) {
    if (!prop || prop.broken || holds.has(id) || prop === menuProp && menuReturning) return false;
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
    const grip = adaptive ? {
      anchor: point.clone().sub(new THREE.Vector3().copy(prop.body.position))
        .applyQuaternion(new THREE.Quaternion().copy(prop.body.quaternion).invert()),
      position: point.clone(), orientation: rotation.clone(),
      profile: GRIP_PROFILE[gripType] ?? 'wrap', zone: 'adaptive', type: gripType
    } : (prop.grip_zones && authoredGrip(THREE, prop.body, prop.grip_zones, point, from, rotation, side)) ||
      (!prop.cloth && objectGrip(THREE, prop.body, shape, point, rotation, side));
    const hold = { prop, offset, q, distance, grip, start: point.clone(), adaptive, gripType,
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
    else releaseDynamic(prop.body);
    if (prop.id === 'menu') {
      menuState.held = true;
      prop.body.velocity.setZero();
      prop.body.angularVelocity.setZero();
      renderMenuPages();
      presentMenu();
      beginTableService();
    }
    if (current?.beat && ['qte', 'animate', 'choice_window'].includes(current.beat.phase) &&
      current.beat.presentation.prop === prop.id)
      voice.choose(current.beat.presentation.action);
    if (prop.id === 'menu') {
      interactionMenu = 'root';
      voice.setMenuHeld(true, !speech.playing());
    }
    return true;
  }

  function press(id, ray, rotation, directPoint, grab, wrist = ray.ray.origin) {
    if (failureScreen.visible) {
      if (failureScreen.ready && !grab) restart();
      return true;
    }
    const interactiveButtons = [...cards.values()].filter(card => card.visible && card.userData.action);
    const minigameButtons = [tutorialButton, skillHelp, skillCancel].filter(item => item.visible && item.parent?.visible);
    const replay = current?.caption && (current.speechRef ||
      current.gesture !== 'none' && current.caption !== current.beat?.presentation.line);
    const buttonHits = ray.intersectObjects([...(replay ? [heading] : []), ...minigameButtons,
      ...interactiveButtons.flatMap(card => card.children)]);
    const button = buttonHits[0];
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
    if (current?.qte && qteCup.visible && (ray.intersectObjects(qteCup.children, true)[0]?.distance < 3.8 ||
      directPoint?.distanceTo(qteCup.position) < .17)) {
      voice.choose('help');
      return true;
    }
    const eligible = props.filter(prop => !prop.broken && !prop.owner);
    const hit = ray.intersectObjects(eligible.map(prop => prop.mesh), true)[0];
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
      let nearest, best = Infinity;
      for (const prop of eligible) {
        const distance = propDistance(prop, directPoint);
        if (distance >= best || distance >= .07) continue;
        best = distance;
        nearest = prop;
      }
      if (pickup(id, nearest, directPoint, rotation, 0, wrist, id.startsWith('controller') ? null : wrist)) return true;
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
    let object = hit.object;
    while (object.parent !== tableProps) object = object.parent;
    return pickup(id, eligible.find(prop => prop.mesh === object), hit.point, rotation, hit.distance, ray.ray.origin);
  }

  function focus(ray) {
    if (failureScreen.visible) return;
    const minigameButtons = [tutorialButton, skillHelp, skillCancel].filter(item => item.visible && item.parent?.visible);
    const hit = ray?.intersectObjects([...minigameButtons,
      ...[...cards.values()].filter(card => card.visible && card.userData.action)
        .flatMap(card => card.children)])[0];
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
    if (current?.qte && qteCup.visible && point.distanceTo(qteCup.position) < .17) {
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

  function grabCandidates(point, radius = .10) {
    // A hand touching several props (strawberries inside the crate, cutlery on
    // a plate) takes the smaller one: contents before their container.
    const size = prop => prop.body?.boundingRadius ?? 1;
    return grabbable().map(prop => ({ prop, distance: propDistance(prop, point) }))
      .filter(item => item.distance < radius)
      .sort((a, b) => (a.distance < .01 && b.distance < .01 ? size(a.prop) - size(b.prop) : a.distance - b.distance))
      .map(item => item.prop);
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
      // Contents beat their container: when the hand is inside both proxies,
      // a much smaller prop wins unless the larger scores clearly better.
      if (best) {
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
    handleGrabs.set(id, door);
    return true;
  }

  function move(id, ray, rotation, directPoint) {
    const door = handleGrabs.get(id);
    if (door && directPoint) {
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
      const point = directPoint ?? ray.ray.at(.65, new THREE.Vector3());
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(menuReadRotation);
      const horizontal = point.dot(right);
      const dx = horizontal - (held.menuLastX ?? horizontal);
      held.menuTravel = Math.abs(dx) < .002 ? 0 : (held.menuTravel ?? 0) + dx;
      if (Math.abs(held.menuTravel) >= .14 && current.time >= (held.nextFlipAt ?? 0) &&
        turnMenuPage(-Math.sign(held.menuTravel))) {
        held.nextFlipAt = current.time + .65;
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
      menuReturning = true;
      held.prop.owner = null;
      return;
    }
    held.prop.owner = null;
    if (held.prop.cloth) return;
    held.prop.releasedAt = throwIt ? current?.time : null;
    held.prop.npcImpactUntil = throwIt ? world.time + 2 : 0;
    // Placing an object down must not inherit the kinematic hand-drive
    // velocity; only a real throw carries it (and is still clamped).
    releaseProp(held.prop.body, { throwIt, velocity: held.speed });
  }

  function beginSwipe(id, ray) {
    if (physicalScene.state() || current?.session.phase !== 'dialogue' ||
      ray.ray.distanceSqToPoint(facePoint) > .32 ** 2) return false;
    const depth = facePoint.clone().sub(ray.ray.origin).dot(ray.ray.direction);
    if (depth <= 0 || depth > 3.25) return false;
    swipes.set(id, depth);
    npcPhysics.handContact(id, ray.ray.at(depth, new THREE.Vector3()), tickSeconds);
    return true;
  }

  function handContact(id, point) {
    const previous = lastHandContacts.get(id);
    if (!point) lastHandContacts.delete(id);
    if (point) {
      if (previous && !handleGrabs.has(id) && !holds.has(id)) {
        for (const door of mechanisms.doors.values())
          door.push(point, previous, { radius: .07 });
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
      held: [...new Set(props.filter(prop => prop.owner && VOICE_HELD_IDS.has(prop.id)).map(prop => prop.id))].slice(0, 3),
      menu: { page: menuState.page, held: menuState.held,
        waiterNearby: Boolean(tableService && ['ready','presenting'].includes(tableService.phase)) }
    };
  }

  function menuHands() {
    if (!menuState.held && !menuReturning) return null;
    const opening = THREE.MathUtils.smoothstep(menuProgress, .30, .91);
    return Object.fromEntries(['left', 'right'].map(side => {
      const x = side === 'left' ? .025 - .12 * opening : .098;
      const position = menuBook.localToWorld(new THREE.Vector3(x, -.030, .113));
      const orientation = menuBook.getWorldQuaternion(new THREE.Quaternion())
        .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2));
      return [side, { position, orientation, squeeze: .74, trigger: .30 }];
    }));
  }

  return { group, tick, press, focus, music, events, npcPhysics, candyEffects, faces, poke: point => pokeNear(point, true), pokeNear, move, release, handContact, beginSwipe, observe, replaySpeech,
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
    seatHeight: bistroScene ? 1.24 : picnic ? .96 : 1.43,
    player: playerPoint,
    mechanisms,
    chairRigs,
    dispose() {
      parkGrade?.();
      if (picnic && previousCameraFar != null && perspectiveCamera) {
        perspectiveCamera.far = previousCameraFar;
        perspectiveCamera.updateProjectionMatrix();
      }
      speech.dispose();
      candyEffects.dispose();
      npcPhysics.dispose();
      if (typeof window !== 'undefined') window.removeEventListener('pointerdown', unlockMusic);
      music.dispose();
      impacts.dispose();
      physicalScene.dispose();
      failureScreen.dispose();
      camera?.remove(captionRig);
      orderHud.geometry.dispose();
      orderHud.material.map.dispose();
      orderHud.material.dispose();
      micMeter.geometry.dispose();
      micMeter.material.map.dispose();
      micMeter.material.dispose();
      camera?.remove(feelingBars);
      camera?.remove(eventFlash);
      camera?.remove(eventNotice);
      eventNotice.geometry.dispose();
      eventNotice.material.map?.dispose();
      eventNotice.material.dispose();
      camera?.remove(qteTimer);
      qteTimer.geometry.dispose();
      qteTimer.material.map?.dispose();
      qteTimer.material.dispose();
      skillGuide.removeFromParent();
      skillGuide.geometry.dispose();
      skillGuide.material.map?.dispose();
      skillGuide.material.dispose();
      camera?.remove(qteShade);
      qteShade.geometry.dispose();
      qteShade.material.dispose();
      eventFlash.geometry.dispose();
      eventFlash.material.dispose();
      feelingBars.geometry.dispose();
      feelingBars.material.map?.dispose();
      feelingBars.material.dispose();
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
      for (const { actor, mixer } of [...actors, eventVisitor]) {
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
  if (options.hud) mesh.renderOrder = 10020;
  mesh.userData.hitHalf = [width / 2, height / 2];
  mesh.userData.resizeTexture = (nextWidth, nextHeight) => {
    w = nextWidth;
    h = nextHeight;
    canvas.width = w;
    canvas.height = h;
    map.needsUpdate = true;
  };
  mesh.userData.draw = (text = '', eyebrow, tone = 'default') => {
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
      round(12, 15, w - 24, h - 30, 42, '#38162ddf', '#f9a8d4');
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
        context.fillStyle = '#F9A8D4'; context.font = `800 38px ${font}`;
        context.fillText('COMBO ×' + flash.combo, w / 2, 183 - lift);
      } else if (countdown) {
        context.fillStyle = '#F9A8D4'; context.font = `700 34px ${font}`;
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
    if (kind === 'qte-timer') {
      const cx = w / 2, cy = h * .57, radius = 102;
      context.textAlign = 'center';
      context.fillStyle = mesh.userData.color ?? '#F9A8D4';
      context.font = `700 45px ${font}`;
      context.fillText('MOMENTO CRÍTICO', cx, 51, w - 60);
      context.font = `600 31px ${font}`;
      context.fillText(tone || '', cx, 94, w - 80);
      context.lineCap = 'round';
      context.lineWidth = 17;
      context.strokeStyle = '#7F697D99';
      context.beginPath();
      context.arc(cx, cy, radius, -Math.PI / 2, Math.PI * 1.5);
      context.stroke();
      context.strokeStyle = mesh.userData.color ?? '#F472B6';
      context.beginPath();
      context.arc(cx, cy, radius, -Math.PI / 2,
        -Math.PI / 2 + Math.PI * 2 * Math.max(0, Math.min(1, Number(text) / Number(eyebrow))));
      context.stroke();
      context.fillStyle = '#FFF5FA';
      context.font = `700 91px ${font}`;
      context.fillText(Number(text).toFixed(1) + 's', cx, cy + 8);
      map.needsUpdate = true;
      return;
    }
    if (kind === 'event-notice') {
      context.beginPath();
      context.moveTo(30, 17);
      context.lineTo(w - 45, 9);
      context.lineTo(w - 14, h - 25);
      context.lineTo(15, h - 11);
      context.closePath();
      context.fillStyle = '#38162DEB';
      context.fill();
      context.lineWidth = 5;
      context.strokeStyle = '#F9A8D4';
      context.stroke();
      context.fillStyle = '#F472B6';
      context.fillRect(39, 38, 11, h - 76);
      context.fillStyle = '#FFF5FA';
      context.textAlign = 'center';
      context.font = `700 50px ${font}`;
      context.fillText('EVENTO  ·  ' + text, w / 2 + 14, h / 2, w - 115);
      map.needsUpdate = true;
      return;
    }
    if (kind === 'event-cue') {
      context.beginPath();
      context.moveTo(38, 24);
      context.lineTo(w - 58, 12);
      context.lineTo(w - 20, h - 92);
      context.lineTo(w / 2 + 38, h - 86);
      context.lineTo(w / 2, h - 24);
      context.lineTo(w / 2 - 38, h - 86);
      context.lineTo(18, h - 72);
      context.closePath();
      context.fillStyle = '#38162DEB';
      context.fill();
      context.lineWidth = 6;
      context.strokeStyle = '#F9A8D4';
      context.stroke();
      context.fillStyle = '#F472B6';
      context.fillRect(47, 44, 53, 8);
      context.fillStyle = '#FFF5FA';
      context.textAlign = 'center';
      context.font = `700 60px ${font}`;
      context.fillText(text, w / 2, 128, w - 100);
      context.font = `550 39px ${font}`;
      context.fillStyle = '#F9A8D4';
      context.fillText(Number.isFinite(eyebrow) ? `${eyebrow} s · escolha uma reação` : 'ALGO ACONTECEU',
        w / 2, 213, w - 110);
      map.needsUpdate = true;
      return;
    }
    if (kind === 'arc-label') {
      context.textAlign = 'center';
      context.fillStyle = INTERACTION_STYLE.text;
      context.font = `620 58px ${font}`;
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
      context.font = `700 56px ${font}`;
      context.textAlign = 'left';
      context.fillText('♡', 55, h / 2 + 4);
      context.font = `650 61px ${font}`;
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
      let size = 26;
      context.font = `650 ${size}px ${font}`;
      while (size > 17 && context.measureText(text).width > w * .58) {
        size -= 1;
        context.font = `650 ${size}px ${font}`;
      }
      context.fillText(text, 18, h * .53, w * .58);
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
      context.font = `700 37px ${font}`;
      context.fillStyle = live ? '#fff5fa' : '#efd9e7';
      context.fillText(text, w / 2, h / 2, w - 60);
      map.needsUpdate = true;
      return;
    }
    if (kind === 'status') {
      round(2, 2, w - 4, h - 4, 16, '#38162dcc', '#f9a8d433');
      context.textAlign = 'center';
      context.fillStyle = '#dfcfc5';
      context.font = `560 18px ${font}`;
      if (context.measureText(text).width <= w - 38) context.fillText(text, w / 2, h * .52, w - 38);
      else {
        const words = text.split(/\s+/);
        const lines = [''];
        for (const word of words) {
          const candidate = lines.at(-1) ? lines.at(-1) + ' ' + word : word;
          if (lines.at(-1) && context.measureText(candidate).width > w - 54 && lines.length < 2) lines.push(word);
          else lines[lines.length - 1] = candidate;
        }
        context.font = `560 17px ${font}`;
        context.fillText(lines[0], w / 2, h * .34, w - 42);
        context.fillText(lines[1] ?? '', w / 2, h * .70, w - 42);
      }
      map.needsUpdate = true;
      return;
    }
    if (kind === 'caption') {
      context.textAlign = 'left';
      context.fillStyle = '#fff5fa';
      let size = 48;
      let lines;
      const maxWidth = w - 120;
      while (size >= 34) {
        context.font = `520 ${size}px ${font}`;
        lines = [''];
        for (const word of text.split(/\s+/)) {
          const candidate = lines.at(-1) ? lines.at(-1) + ' ' + word : word;
          if (lines.at(-1) && context.measureText(candidate).width > maxWidth) lines.push(word);
          else lines[lines.length - 1] = candidate;
        }
        if (lines.length <= 3) break;
        size -= 2;
      }
      if (lines.length > 3) {
        lines = lines.slice(0, 3);
        while (context.measureText(lines[2] + '…').width > maxWidth) lines[2] = lines[2].slice(0, -1);
        lines[2] += '…';
      }
      const spacing = size * 1.38;
      const start = h / 2 - (lines.length - 1) * spacing / 2;
      lines.forEach((line, i) => context.fillText(line, 60, start + i * spacing));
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

function createFailureScreen(THREE, camera) {
  const group = new THREE.Group();
  group.name = 'Date failure screen';
  group.position.set(0, 0, -.36);
  group.visible = false;
  camera?.add(group);
  const white = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), new THREE.MeshBasicMaterial({
    color: 0xffffff, transparent: true, opacity: 0, depthTest: false,
    depthWrite: false, toneMapped: false
  }));
  white.renderOrder = 10050;
  group.add(white);
  const canvas = Object.assign(document.createElement('canvas'), { width: 1600, height: 620 });
  const paint = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const ink = new THREE.Mesh(new THREE.PlaneGeometry(.66, .256), new THREE.MeshBasicMaterial({
    map: texture, transparent: true, opacity: 0, depthTest: false,
    depthWrite: false, toneMapped: false
  }));
  ink.position.z = .012;
  ink.renderOrder = 10051;
  group.add(ink);
  let lastLine = '';
  let ready = false;

  function draw(line, result) {
    paint.clearRect(0, 0, canvas.width, canvas.height);
    paint.textAlign = 'center';
    paint.textBaseline = 'middle';
    paint.fillStyle = '#a44970';
    paint.font = `700 34px ${hudFont}`;
    paint.fillText('WORST DATE EVER', 800, 69);
    paint.shadowColor = '#e9c2d0';
    paint.shadowBlur = 15;
    const success = result === 'good';
    paint.fillStyle = success ? '#9c2b78' : '#871b45';
    paint.font = `900 99px ${hudFont}`;
    paint.fillText(success ? 'VOCÊS DERAM CERTO!' : 'ENCONTRO FRACASSADO', 800, 183);
    paint.shadowBlur = 0;
    paint.fillStyle = '#d77ca3';
    paint.fillRect(310, 247, 980, 4);

    let size = 61;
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
    } while (size >= 43);
    if (lines.length > 2) {
      lines = lines.slice(0, 2);
      while (paint.measureText(lines[1] + '…').width > 1340) lines[1] = lines[1].slice(0, -1);
      lines[1] += '…';
    }
    paint.fillStyle = '#38162d';
    lines.forEach((part, index) => paint.fillText(part, 800, 343 + index * 75));
    paint.fillStyle = '#a44970';
    paint.font = `700 35px ${hudFont}`;
    paint.fillText('APERTE PARA SAIR', 800, 558);
    texture.needsUpdate = true;
  }

  return {
    get visible() { return group.visible; },
    get ready() { return ready; },
    update(view) {
      const elapsed = view.departureAt == null ? -1 : view.time - view.departureAt;
      const progress = THREE.MathUtils.clamp((elapsed - 4.1) / 1.1, 0, 1);
      const opacity = progress * progress * (3 - 2 * progress);
      group.visible = progress > 0;
      ready = progress >= .99;
      if (!group.visible) return;
      const line = view.finalFeedback || view.caption || 'O encontro terminou antes da hora.';
      const key = view.result + ':' + line;
      if (key !== lastLine) { lastLine = key; draw(line, view.result); }
      white.material.opacity = opacity;
      ink.material.opacity = THREE.MathUtils.clamp((progress - .62) / .35, 0, 1);
    },
    dispose() {
      camera?.remove(group);
      white.geometry.dispose();
      white.material.dispose();
      ink.geometry.dispose();
      ink.material.dispose();
      texture.dispose();
    }
  };
}

function createFeelingBars(THREE) {
  const canvas = Object.assign(document.createElement('canvas'), { width: 720, height: 236 });
  const paint = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(.56, .184), new THREE.MeshBasicMaterial({
    map: texture, transparent: true, toneMapped: false, depthWrite: false, depthTest: false
  }));
  mesh.name = 'Date feelings';
  mesh.renderOrder = 10021;
  const rows = [['interest','Interesse','#f472b6'],['awkwardness','Tensão','#ec4899'],
    ['patience','Paciência','#f9a8d4'],['safety','Conforto','#fbcfe8']];
  let previous, previousValues, changes = {}, changedAt = 0, rendered;
  mesh.userData.draw = (values, now = 0) => {
    const key = rows.map(([name]) => values[name]).join(',');
    if (previous !== key) {
      changes = previousValues ? Object.fromEntries(rows.map(([name]) => [name,
        values[name] - previousValues[name]]).filter(([, delta]) => delta !== 0)) : {};
      previousValues = { ...values };
      previous = key;
      changedAt = now;
    }
    const age = now - changedAt;
    const pulse = Object.keys(changes).length && age < 1.3 ? Math.floor(age * 10) : -1;
    const frame = key + ':' + pulse;
    if (rendered === frame) return;
    rendered = frame;
    paint.clearRect(0,0,720,236);
    paint.fillStyle = '#38162de8';
    paint.beginPath();
    paint.roundRect(4,4,712,228,24);
    paint.fill();
    paint.lineWidth = 4;
    paint.strokeStyle = '#f9a8d4';
    paint.stroke();
    paint.font = `650 35px ${hudFont}`;
    rows.forEach(([name,label,color], index) => {
      const y = 25 + index * 53;
      paint.fillStyle = '#fff5fa';
      paint.fillText(label, 28, y + 27);
      paint.fillStyle = '#693653';
      paint.fillRect(215, y, 470, 28);
      paint.fillStyle = color;
      paint.fillRect(215, y, 470 * values[name] / 100, 28);
      if (pulse >= 0 && changes[name]) {
        paint.textAlign = 'right';
        paint.font = `750 31px ${hudFont}`;
        paint.shadowColor = '#38162d';
        paint.shadowBlur = 5;
        paint.fillStyle = '#fff5fa';
        paint.fillText((changes[name] > 0 ? '+' : '') + changes[name], 675, y + 26);
        paint.shadowBlur = 0;
        paint.textAlign = 'left';
        paint.font = `650 35px ${hudFont}`;
      }
    });
    texture.needsUpdate = true;
  };
  return mesh;
}
