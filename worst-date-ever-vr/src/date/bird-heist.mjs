// "Pássaros Safados" (bird heist) — boteco (bar) event for Luiza.
//
// The date tick drives every phase; there is no wall clock or setTimeout.
// Venue wiring creates the module (with the preloaded bird template), calls
// tick() each frame, and exposes birdHeistQA()/disposable cleanup.
//
// Phases: idle -> arrive -> steal -> flee -> (hit -> ragdoll -> recover -> leave)
//                                   \-> leave (escaped)
//                                                 \-> done

import * as CANNON from 'cannon-es';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { createBirdController, BIRD_URL, BIRD_META_URL } from '../cinematic/bird-controller.js';
import { createFlightPath, clamp, yawOf } from '../cinematic/bird-flight-path.mjs';
import { makeKinematic, releaseDynamic } from '../physics-world.mjs';

const ARRIVE_SECONDS = 2.6;
const STEAL_SECONDS = 1.15;
const ATTACH_AT = 0.55;
const WINDOW_SECONDS = 5;
const FLEE_SECONDS = 8.2;
const RAGDOLL_SECONDS = 3.0;
const RECOVER_SECONDS = 1.7;
const LEAVE_SECONDS = 3.2;
const HIT_HOLD_SECONDS = 0.02;
const BOTTLE_ID = 'bar-bottle';
const HOLDING_ID = 'bar-bottle';

// Three birds: [0] is the thief, [1..2] are the harmless companions.
// Routes arrive from the open street side (+X), clear of the facade, umbrellas
// and planters, and land on/next to the boteco table.
const BIRDS = [
  {
    name: 'Bird thief',
    start: [5.0, 3.2, 0.8],
    approach: [[3.4, 2.4, 0.5], [2.0, 1.7, 0.2], [0.9, 1.35, 0.0], [-0.35, 1.15, -0.30]],
    perch: [-0.30, 0.752, -0.47],
    fadeOut: [[-0.30, 1.6, -0.3], [0.9, 2.3, -0.2], [2.8, 3.0, -0.8], [5.4, 3.9, -1.8]]
  },
  {
    name: 'Bird companion 1',
    start: [5.6, 2.8, -3.0],
    approach: [[4.0, 2.1, -2.2], [2.6, 1.4, -1.2], [1.6, 0.95, -0.6], [0.78, 0.75, -0.22]],
    perch: [0.78, 0.012, -0.22],
    fadeOut: [[0.78, 0.85, -0.22], [0.80, 1.55, -0.20], [1.55, 2.35, -0.30],
      [2.8, 2.9, -0.8], [4.4, 3.5, -1.7], [6.0, 4.2, -2.6]]
  },
  {
    name: 'Bird companion 2',
    start: [5.2, 3.2, 2.2],
    approach: [[3.4, 2.4, 1.8], [1.8, 1.7, 1.1], [0.4, 1.3, 0.65], [-0.55, 1.05, 0.35], [-0.82, 0.9, -0.1]],
    perch: [-0.82, 0.012, -0.35],
    fadeOut: [[-0.82, 0.85, -0.30], [-0.55, 1.6, 0.0], [0.5, 2.1, 0.3],
      [2.2, 2.65, -0.15], [4.2, 3.4, -0.8], [6.0, 4.2, -1.6]]
  }
];

// Perch at the table edge, then hop onto the ice bucket rim beside the bottle.
const STEAL_TARGET = [0.10, 0.962, -0.52];
const STEAL_YAW = Math.atan2(0.16 - STEAL_TARGET[0], -0.465 - STEAL_TARGET[2]);
const FLEE_POINTS = [
  [0.10, 0.962, -0.52],
  [0.16, 1.18, -0.50],
  [0.55, 1.55, -0.42],
  [1.25, 1.95, -0.35],
  [2.30, 2.50, -0.55],
  [3.80, 3.20, -1.10],
  [5.60, 4.00, -2.00]
];
// The bottle hangs from the talons: upright, the tip of the neck in the feet
// (which sit ~5 cm above the bird root), the rest dangling straight down in
// world space so it never swings through the body whatever the bird's pitch.
// CARRY_DROP is the distance from the root down to the bottle's centre (half
// its 0.315 m length minus the ~5 cm up to the feet). While the bird stands on
// the bucket rim the bottle stays put; once it takes off the bottle is drawn
// out of the ice over LIFT_SECONDS instead of snapping to the feet.
const CARRY_DROP = 0.10;
const LIFT_SECONDS = 0.45;
const ROUTE_SAMPLES = 97;

let templatePromise;

/** Load bird.glb + bird.clips.json once for every park venue on the page. */
export function loadBirdHeistTemplate(THREE) {
  if (templatePromise) return templatePromise;
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const base = typeof document !== 'undefined' ? document.baseURI : undefined;
  templatePromise = Promise.all([
    loader.loadAsync(new URL(BIRD_URL, base).href),
    fetch(new URL(BIRD_META_URL, base).href).then(response => {
      if (!response.ok) throw new Error('bird metadata ' + response.status);
      return response.json();
    })
  ]).then(([gltf, meta]) => ({ gltf, meta })).catch(error => {
    templatePromise = null;
    throw error;
  });
  return templatePromise;
}

function makeRoute(points, duration) {
  const path = createFlightPath(points);
  const n = ROUTE_SAMPLES;
  const positions = new Float32Array(n * 3);
  const yaw = new Float32Array(n);
  const pitch = new Float32Array(n);
  let prevYaw = null;
  for (let i = 0; i < n; i++) {
    const d = path.length * i / (n - 1);
    const p = path.positionAt(d);
    const t = path.tangentAt(d);
    positions[i * 3] = p[0];
    positions[i * 3 + 1] = Math.max(0.012, p[1]);
    positions[i * 3 + 2] = p[2];
    let y = yawOf(t);
    if (prevYaw != null) {
      while (y - prevYaw > Math.PI) y -= Math.PI * 2;
      while (y - prevYaw < -Math.PI) y += Math.PI * 2;
    }
    prevYaw = y;
    yaw[i] = y;
    pitch[i] = -Math.asin(clamp(t[1], -1, 1));
  }
  return { duration, points, positions, yaw, pitch, n };
}

function sampleRoute(route, u, out) {
  const f = clamp(u, 0, 1) * (route.n - 1);
  const i = Math.min(route.n - 2, Math.floor(f));
  const w = f - i;
  const a = i * 3, b = a + 3;
  out.x = route.positions[a] + (route.positions[b] - route.positions[a]) * w;
  out.y = route.positions[a + 1] + (route.positions[b + 1] - route.positions[a + 1]) * w;
  out.z = route.positions[a + 2] + (route.positions[b + 2] - route.positions[a + 2]) * w;
  out.yaw = route.yaw[i] + (route.yaw[i + 1] - route.yaw[i]) * w;
  out.pitch = route.pitch[i] + (route.pitch[i + 1] - route.pitch[i]) * w;
  return out;
}

const shortestAngle = (from, to) => {
  let d = to - from;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
};

/**
 * @param {typeof import('three')} THREE
 * @param {object} deps
 * @param {object} deps.template       result of loadBirdHeistTemplate()
 * @param {import('three').Object3D} deps.parent
 * @param {import('cannon-es').World} deps.world
 * @param {object} deps.bottleProp     bar-bottle prop record
 * @param {(id: string) => boolean} [deps.choose]
 * @param {(side: string, amount: number) => void} [deps.haptic]
 * @param {(mesh: import('three').Mesh) => void} [deps.borrow]
 * @param {(kind: string, source: any, details?: any) => void} [deps.audioCue]
 */
export function createBirdHeist(THREE, {
  template, parent, world, bottleProp, choose = () => false, haptic = () => {},
  borrow = () => {}, audioCue = () => {}
}) {
  const scratchPos = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
  const hopPos = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
  const gripWorld = new THREE.Vector3();
  const rootWorldQuat = new THREE.Quaternion();
  const bottleQuat = new THREE.Quaternion();
  const yawEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  const liftFrom = new THREE.Vector3();
  const liftFromQuat = new THREE.Quaternion();
  let attachAge = 0;
  const worldUp = new THREE.Vector3(0, 1, 0);
  const stateVec = new THREE.Vector3();
  const pickPoint = new THREE.Vector3();

  const arrivalRoutes = BIRDS.map((bird, index) => makeRoute(
    [bird.start, ...bird.approach, bird.perch],
    ARRIVE_SECONDS
  ));
  const companionLeaveRoutes = BIRDS.slice(1).map(bird => makeRoute(
    [bird.perch, ...bird.fadeOut],
    LEAVE_SECONDS
  ));
  const fleeRoute = makeRoute(FLEE_POINTS, FLEE_SECONDS);

  let phase = 'idle';
  let phaseTime = 0;
  let fleeTime = 0;
  let outcome = null;
  let windowOpen = false;
  let holding = null;
  let attached = false;
  let stealCompleted = false;
  let ragdollActive = false;
  let actors = [];
  let thief = null;
  let thiefLeaveRoute = null;
  let ragdollBody = null;
  let thiefSensor = null;
  let thiefVx = 0, thiefVy = 0, thiefVz = 0;
  let prevThiefX = 0, prevThiefY = 0, prevThiefZ = 0;
  let disposed = false;

  function option(clip, extra = {}) {
    return { fade: .14, ...extra };
  }

  function makeActor(bird, index) {
    if (!template) return null;
    const scene = cloneSkeleton(template.gltf.scene);
    const controller = createBirdController(THREE, {
      scene, animations: template.gltf.animations
    }, template.meta, { scale: 1 });
    controller.object3D.name = bird.name;
    controller.object3D.visible = false;
    controller.object3D.traverse(node => {
      if (!node.isMesh) return;
      node.castShadow = true;
      borrow(node);
    });
    const beak = controller.model.getObjectByName('Beak') ?? controller.model.getObjectByName('Head');
    return {
      index,
      bird,
      controller,
      object3D: controller.object3D,
      animator: controller.animator,
      beak,
      mounted: false,
      leaving: false,
      leaveTime: 0,
      leaveRoute: index > 0 ? companionLeaveRoutes[index - 1] : null,
      perchYaw: 0
    };
  }

  function cleanupActors() {
    for (const actor of actors) {
      if (!actor) continue;
      actor.mounted = false;
      actor.leaving = false;
      actor.object3D.visible = false;
      actor.object3D.removeFromParent();
      try { actor.controller.dispose(); } catch { /* already gone */ }
      actor.object3D.traverse(node => { if (node.skeleton?.dispose) node.skeleton.dispose(); });
    }
    actors = [];
    thief = null;
    thiefLeaveRoute = null;
    ragdollActive = false;
  }

  function removeBody(body) {
    if (!body) return;
    if (world.bodies.includes(body)) world.removeBody(body);
  }

  function restoreBottle() {
    const prop = bottleProp;
    attached = false;
    holding = null;
    if (!prop?.body) return;
    if (prop.body.type !== CANNON.Body.DYNAMIC)
      releaseDynamic(prop.body, { maxLinearSpeed: 0, maxAngularSpeed: 0 });
    if (!world.bodies.includes(prop.body)) world.addBody(prop.body);
    prop.body.collisionFilterMask = -1;
    prop.broken = false;
    prop.mesh.visible = true;
    const [x, y, z] = prop.position;
    prop.body.position.set(x, y, z);
    prop.body.previousPosition.copy(prop.body.position);
    prop.body.velocity.setZero();
    prop.body.angularVelocity.setZero();
    prop.body.quaternion.set(0, 0, 0, 1);
    prop.body.previousQuaternion.set(0, 0, 0, 1);
    prop.body.aabbNeedsUpdate = true;
    prop.body.sleep();
    prop.releasedAt = null;
    prop.npcImpactUntil = 0;
    prop.mesh.position.copy(prop.body.position);
    prop.mesh.quaternion.copy(prop.body.quaternion);
  }

  function clearRagdoll() {
    removeBody(ragdollBody);
    ragdollBody = null;
    ragdollActive = false;
  }

  function clearSensor() {
    removeBody(thiefSensor);
    thiefSensor = null;
  }

  function startCompanionLeaves() {
    for (const actor of actors) {
      if (!actor || actor === thief) continue;
      actor.leaving = true;
      actor.leaveTime = 0;
      actor.animator.play('Fly_Flap', option('Fly_Flap', { timeScale: 1.15, loop: true }));
    }
  }

  function removeMounted(actor) {
    if (!actor?.mounted) return;
    actor.mounted = false;
    actor.object3D.visible = false;
    actor.object3D.removeFromParent();
  }

  function begin() {
    if (disposed || phase !== 'idle') return false;
    if (!template || !bottleProp) return false;
    phase = 'arrive';
    phaseTime = 0;
    fleeTime = 0;
    outcome = null;
    windowOpen = false;
    holding = null;
    attached = false;
    stealCompleted = false;
    ragdollActive = false;
    thiefLeaveRoute = null;
    thiefVx = thiefVy = thiefVz = 0;
    cleanupActors();
    actors = BIRDS.map((bird, index) => makeActor(bird, index));
    if (actors.some(actor => !actor)) { cleanupActors(); phase = 'idle'; return false; }
    thief = actors[0];
    for (let i = 0; i < actors.length; i++) {
      const actor = actors[i];
      const route = arrivalRoutes[i];
      sampleRoute(route, 0, scratchPos);
      actor.object3D.position.set(scratchPos.x, scratchPos.y, scratchPos.z);
      actor.object3D.rotation.set(scratchPos.pitch, scratchPos.yaw, 0, 'YXZ');
      actor.object3D.visible = true;
      parent.add(actor.object3D);
      actor.mounted = true;
      actor.animator.play('Fly_Flap', option('Fly_Flap', { fade: 0, timeScale: 1.15, loop: true }));
      actor.animator.update(0);
    }
    // A kinematic sensor lets thrown props report a hit on the bird body.
    thiefSensor = new CANNON.Body({
      mass: 0, type: CANNON.Body.KINEMATIC,
      shape: new CANNON.Sphere(0.10),
      position: new CANNON.Vec3(
        thief.object3D.position.x,
        thief.object3D.position.y + 0.06,
        thief.object3D.position.z
      )
    });
    thiefSensor.collisionFilterGroup = 1;
    thiefSensor.collisionFilterMask = 1;
    thiefSensor.userData = { birdHeist: true };
    world.addBody(thiefSensor);
    prevThiefX = thief.object3D.position.x;
    prevThiefY = thief.object3D.position.y;
    prevThiefZ = thief.object3D.position.z;
    return true;
  }

  function updateSensor() {
    if (!thiefSensor || !thief) return;
    const p = thief.object3D.position;
    thiefSensor.position.set(p.x, p.y + 0.06, p.z);
    thiefSensor.previousPosition.copy(thiefSensor.position);
    thiefSensor.aabbNeedsUpdate = true;
  }

  function attachBottle() {
    if (attached || !bottleProp) return;
    attached = true;
    holding = HOLDING_ID;
    makeKinematic(bottleProp.body);
    bottleProp.body.wakeUp();
    bottleProp.mesh.visible = true;
    const { position: p, quaternion: q } = bottleProp.body;
    liftFrom.set(p.x, p.y, p.z);
    liftFromQuat.set(q.x, q.y, q.z, q.w);
    attachAge = 0;
    updateBottleAttachment();
  }

  function updateBottleAttachment(step = 0) {
    if (!attached || !thief || !bottleProp?.body) return;
    attachAge += step;
    const root = thief.object3D;
    root.updateMatrixWorld(true);
    root.getWorldPosition(gripWorld);
    gripWorld.y -= CARRY_DROP;
    // Upright, turned with the bird's heading only.
    root.getWorldQuaternion(rootWorldQuat);
    yawEuler.setFromQuaternion(rootWorldQuat, 'YXZ');
    bottleQuat.setFromEuler(yawEuler.set(0, yawEuler.y, 0, 'YXZ'));
    const u = clamp(attachAge / LIFT_SECONDS, 0, 1);
    const e = u * u * (3 - 2 * u);
    if (e < 1) {
      gripWorld.lerpVectors(liftFrom, gripWorld, e);
      bottleQuat.slerpQuaternions(liftFromQuat, bottleQuat, e);
    }
    const body = bottleProp.body;
    body.position.set(gripWorld.x, gripWorld.y, gripWorld.z);
    body.previousPosition.copy(body.position);
    body.quaternion.set(bottleQuat.x, bottleQuat.y, bottleQuat.z, bottleQuat.w);
    body.aabbNeedsUpdate = true;
  }

  function releaseBottleOnHit() {
    const prop = bottleProp;
    attached = false;
    holding = null;
    if (!prop?.body) return;
    const body = prop.body;
    // The falling bird and the bottle it dropped should not knock each other
    // sideways: the ragdoll uses collision group 4, so mask it off the bottle.
    body.collisionFilterMask = ~4;
    // Guarantee the glass reaches its impact threshold even from a low grab.
    const vx = clamp(thiefVx * 0.65, -1.5, 1.5);
    const vz = clamp(thiefVz * 0.65, -1.5, 1.5);
    releaseDynamic(body, { maxLinearSpeed: 6, maxAngularSpeed: 18 });
    body.velocity.set(vx, Math.min(-2.2, thiefVy - 1.2), vz);
    body.angularVelocity.set(3.1, 1.4, 2.3);
    body.wakeUp();
  }

  function spawnRagdoll() {
    if (!thief) return;
    const root = thief.object3D;
    const body = new CANNON.Body({ mass: 0.095, linearDamping: 0.16, angularDamping: 0.24 });
    body.collisionFilterGroup = 4;
    body.addShape(new CANNON.Box(new CANNON.Vec3(0.045, 0.034, 0.085)));
    body.addShape(new CANNON.Sphere(0.026), new CANNON.Vec3(0, 0.028, 0.092));
    body.addShape(new CANNON.Box(new CANNON.Vec3(0.052, 0.008, 0.048)), new CANNON.Vec3(0.074, 0.004, -0.01));
    body.addShape(new CANNON.Box(new CANNON.Vec3(0.052, 0.008, 0.048)), new CANNON.Vec3(-0.074, 0.004, -0.01));
    body.allowSleep = true;
    body.sleepSpeedLimit = 0.08;
    body.sleepTimeLimit = 0.6;
    body.position.set(root.position.x, root.position.y + 0.065, root.position.z);
    body.previousPosition.copy(body.position);
    body.quaternion.set(root.quaternion.x, root.quaternion.y, root.quaternion.z, root.quaternion.w);
    body.previousQuaternion.copy(body.quaternion);
    body.velocity.set(clamp(thiefVx * 0.28, -0.9, 0.9), clamp(thiefVy * 0.25, -0.4, 0.8), clamp(thiefVz * 0.28, -0.9, 0.9));
    body.angularVelocity.set(3.6, 1.5, 2.6);
    body.userData = { birdHeistRagdoll: true, soundMaterial: 'tile' };
    world.addBody(body);
    ragdollBody = body;
    ragdollActive = true;
    // Wings limp: hold the standing pose still instead of flapping.
    thief.animator.play('Idle', option('Idle', { fade: .08, timeScale: 0 }));
  }

  function applyOutcome(intent, { resolvedExternally = false, side = null } = {}) {
    if (outcome) return true;
    if (!['recover', 'punish', 'escaped'].includes(intent)) return false;
    if (!resolvedExternally && choose(intent) === false) return false;
    outcome = intent;
    windowOpen = false;
    if (intent === 'escaped') {
      attached = Boolean(attached);
      holding = attached ? HOLDING_ID : null;
      clearSensor();
      phase = 'leave';
      phaseTime = 0;
      // If the escape was chosen early, finish the same flight path.
      if (fleeTime < WINDOW_SECONDS) fleeTime = Math.max(fleeTime, FLEE_SECONDS - LEAVE_SECONDS);
      if (thief) thief.animator.play('Fly_Flap', option('Fly_Flap', { timeScale: 1.15, loop: true }));
      startCompanionLeaves();
      return true;
    }
    clearSensor();
    releaseBottleOnHit();
    spawnRagdoll();
    phase = 'hit';
    phaseTime = 0;
    startCompanionLeaves();
    const source = thief?.object3D.position ?? pickPoint;
    if (side === 'left' || side === 'right') haptic(side, 0.8);
    audioCue('impact', source, { speed: 2.4, material: 'cloth', surface: 'tile', objectId: 'bird_heist' });
    return true;
  }

  function hit(intent, side = null) {
    if (!['recover', 'punish'].includes(intent)) return false;
    if (!windowOpen || outcome || !thief) return false;
    if (applyOutcome(intent, { side }) === false) return false;
    return true;
  }

  function removeBottle() {
    const prop = bottleProp;
    attached = false;
    holding = null;
    if (!prop?.body) return;
    removeBody(prop.body);
    prop.mesh.visible = false;
  }

  function finish() {
    phase = 'done';
    phaseTime = 0;
    windowOpen = false;
    clearRagdoll();
    clearSensor();
    cleanupActors();
    // A broken bottle is left as the venue's shards; an escaped one leaves
    // with the thief. Never put a fresh bottle back on the table.
    if (outcome === 'escaped') removeBottle();
  }

  function cancel() {
    if (phase === 'idle') return;
    clearRagdoll();
    clearSensor();
    cleanupActors();
    if (!stealCompleted) restoreBottle();
    else removeBottle();
    outcome = null;
    windowOpen = false;
    phase = 'idle';
    phaseTime = 0;
    fleeTime = 0;
    stealCompleted = false;
  }

  function updateCompanions(step) {
    for (const actor of actors) {
      if (!actor || actor === thief) continue;
      if (actor.leaving) {
        actor.leaveTime += step;
        const u = clamp(actor.leaveTime / LEAVE_SECONDS, 0, 1);
        sampleRoute(actor.leaveRoute, u, scratchPos);
        actor.object3D.position.set(scratchPos.x, scratchPos.y, scratchPos.z);
        actor.object3D.rotation.set(scratchPos.pitch, scratchPos.yaw, 0, 'YXZ');
        if (actor.leaveTime >= LEAVE_SECONDS) removeMounted(actor);
      }
    }
  }

  function updateBirds(step) {
    if (phase === 'arrive') {
      phaseTime += step;
      const u = clamp(phaseTime / ARRIVE_SECONDS, 0, 1);
      for (let i = 0; i < actors.length; i++) {
        const actor = actors[i];
        sampleRoute(arrivalRoutes[i], u, scratchPos);
        actor.object3D.position.set(scratchPos.x, scratchPos.y, scratchPos.z);
        actor.object3D.rotation.set(scratchPos.pitch, scratchPos.yaw, 0, 'YXZ');
      }
      if (phaseTime >= ARRIVE_SECONDS) {
        phase = 'steal';
        phaseTime = 0;
        for (let i = 0; i < actors.length; i++) {
          const actor = actors[i];
          sampleRoute(arrivalRoutes[i], 1, scratchPos);
          actor.object3D.position.set(scratchPos.x, scratchPos.y, scratchPos.z);
          actor.object3D.rotation.set(0, scratchPos.yaw, 0, 'YXZ');
          if (actor === thief) {
            actor.animator.play('Hop_In', option('Fly_Flap', { fade: .1, timeScale: 1.75, loop: false }));
          } else {
            actor.animator.play('Perch_Idle', option('Perch_Idle', { fade: .2, loop: true }));
          }
        }
      }
      return;
    }

    if (phase === 'steal') {
      phaseTime += step;
      const from = BIRDS[0].perch;
      const to = STEAL_TARGET;
      const hopU = clamp(phaseTime / 0.8, 0, 1);
      const e = hopU * hopU * (3 - 2 * hopU);
      hopPos.x = from[0] + (to[0] - from[0]) * e;
      hopPos.y = from[1] + (to[1] - from[1]) * e + 4 * 0.10 * hopU * (1 - hopU);
      hopPos.z = from[2] + (to[2] - from[2]) * e;
      const startYaw = yawOf([to[0] - from[0], 0, to[2] - from[2]]);
      hopPos.yaw = startYaw + shortestAngle(startYaw, STEAL_YAW) * e;
      thief.object3D.position.set(hopPos.x, hopPos.y, hopPos.z);
      thief.object3D.rotation.set(0, hopPos.yaw, 0, 'YXZ');
      if (!attached && phaseTime >= ATTACH_AT) attachBottle();
      if (attached) updateBottleAttachment(0);
      if (phaseTime >= STEAL_SECONDS) {
        phase = 'flee';
        phaseTime = 0;
        fleeTime = 0;
        stealCompleted = true;
        windowOpen = true;
        thief.object3D.position.set(STEAL_TARGET[0], STEAL_TARGET[1], STEAL_TARGET[2]);
        thief.object3D.rotation.set(0, STEAL_YAW, 0, 'YXZ');
        thief.animator.play('Fly_Flap', option('Fly_Flap', { fade: .1, timeScale: 1.15, loop: true }));
        prevThiefX = thief.object3D.position.x;
        prevThiefY = thief.object3D.position.y;
        prevThiefZ = thief.object3D.position.z;
        if (attached) updateBottleAttachment();
      }
      return;
    }

    if (phase === 'flee') {
      phaseTime += step;
      fleeTime += step;
      const px = thief.object3D.position.x;
      const py = thief.object3D.position.y;
      const pz = thief.object3D.position.z;
      sampleRoute(fleeRoute, fleeTime / FLEE_SECONDS, scratchPos);
      thief.object3D.position.set(scratchPos.x, scratchPos.y, scratchPos.z);
      thief.object3D.rotation.set(scratchPos.pitch, scratchPos.yaw, 0, 'YXZ');
      if (step > 0) {
        thiefVx = (thief.object3D.position.x - px) / step;
        thiefVy = (thief.object3D.position.y - py) / step;
        thiefVz = (thief.object3D.position.z - pz) / step;
      }
      if (attached) updateBottleAttachment(step);
      if (fleeTime >= WINDOW_SECONDS) {
        windowOpen = false;
        applyOutcome('escaped');
      }
      return;
    }

    if (phase === 'hit') {
      phaseTime += step;
      if (ragdollBody) {
        const p = ragdollBody.position, q = ragdollBody.quaternion;
        thief.object3D.position.set(p.x, p.y, p.z);
        thief.object3D.quaternion.set(q.x, q.y, q.z, q.w);
      }
      if (phaseTime >= HIT_HOLD_SECONDS) {
        phase = 'ragdoll';
        phaseTime = 0;
      }
      return;
    }

    if (phase === 'ragdoll') {
      phaseTime += step;
      if (ragdollBody) {
        const p = ragdollBody.position, q = ragdollBody.quaternion;
        thief.object3D.position.set(p.x, p.y, p.z);
        thief.object3D.quaternion.set(q.x, q.y, q.z, q.w);
      }
      if (phaseTime >= RAGDOLL_SECONDS && ragdollActive) {
        const body = ragdollBody;
        const px = body?.position.x ?? thief.object3D.position.x;
        const py = body?.position.y ?? thief.object3D.position.y;
        const pz = body?.position.z ?? thief.object3D.position.z;
        let yaw = STEAL_YAW;
        if (body) {
          rootWorldQuat.set(body.quaternion.x, body.quaternion.y, body.quaternion.z, body.quaternion.w);
          stateVec.set(0, 0, 1).applyQuaternion(rootWorldQuat);
          yaw = Math.atan2(stateVec.x, stateVec.z);
        }
        clearRagdoll();
        // Land on the floor/table/sidewalk where the ragdoll actually settled.
        const groundY = Math.max(0.012, py - .035);
        thief.object3D.position.set(px, groundY, pz);
        thief.object3D.rotation.set(0, yaw, 0, 'YXZ');
        thief.animator.play('Takeoff', option('Takeoff', { fade: .1, loop: false }));
        phase = 'recover';
        phaseTime = 0;
      }
      return;
    }

    if (phase === 'recover') {
      phaseTime += step;
      if (phaseTime >= RECOVER_SECONDS) {
        const p = thief.object3D.position;
        const lift = Math.max(1.8, p.y + 1.1);
        thiefLeaveRoute = makeRoute([
          [p.x, p.y, p.z],
          [p.x, lift, p.z],
          [Math.min(0.8, p.x + 0.3), lift + 0.15, p.z + 0.45],
          [Math.max(1.7, p.x + 1.0), lift + 0.35, p.z + 0.65],
          [Math.max(3.2, p.x + 2.0), 2.9, p.z + 0.4],
          [Math.max(5.2, p.x + 3.2), 3.8, p.z - 0.3]
        ], LEAVE_SECONDS);
        thief.animator.play('Fly_Flap', option('Fly_Flap', { fade: .14, timeScale: 1.15, loop: true }));
        phase = 'leave';
        phaseTime = 0;
      }
      return;
    }

    if (phase === 'leave') {
      phaseTime += step;
      if (outcome === 'escaped') {
        fleeTime += step;
        sampleRoute(fleeRoute, fleeTime / FLEE_SECONDS, scratchPos);
        thief.object3D.position.set(scratchPos.x, scratchPos.y, scratchPos.z);
        thief.object3D.rotation.set(scratchPos.pitch, scratchPos.yaw, 0, 'YXZ');
        if (attached) updateBottleAttachment(step);
        if (phaseTime >= LEAVE_SECONDS) finish();
      } else if (thiefLeaveRoute) {
        sampleRoute(thiefLeaveRoute, phaseTime / LEAVE_SECONDS, scratchPos);
        thief.object3D.position.set(scratchPos.x, scratchPos.y, scratchPos.z);
        thief.object3D.rotation.set(scratchPos.pitch, scratchPos.yaw, 0, 'YXZ');
        if (phaseTime >= LEAVE_SECONDS) finish();
      }
      return;
    }
  }

  function tick(dt, view) {
    if (phase === 'idle' || phase === 'done') return;
    const step = clamp(Number(dt) || 0, 0, 0.1);
    if (!outcome && view && view.session?.phase !== 'dialogue') {
      cancel();
      return;
    }
    if (!outcome && view?.beat?.definition?.id === 'bird_heist' &&
      view.beat.phase === 'resolve' &&
      ['recover', 'punish', 'escaped'].includes(view.beat.choiceId)) {
      applyOutcome(view.beat.choiceId, { resolvedExternally: true });
      if (!outcome) return;
    }
    if (!thief) return;
    updateBirds(step);
    if (phase !== 'done' && phase !== 'idle') {
      updateSensor();
      updateCompanions(step);
      for (const actor of actors) {
        if (actor?.mounted) actor.animator.update(step);
      }
    }
  }

  function state() {
    const prop = bottleProp;
    const thiefRecord = thief && phase !== 'done' && phase !== 'idle' ? {
      position: [
        +thief.object3D.position.x.toFixed(4),
        +thief.object3D.position.y.toFixed(4),
        +thief.object3D.position.z.toFixed(4)
      ],
      ragdoll: Boolean(ragdollActive),
      holding: attached && holding ? holding : null
    } : null;
    const bottleRecord = prop?.body ? {
      id: BOTTLE_ID,
      position: [
        +prop.body.position.x.toFixed(4),
        +prop.body.position.y.toFixed(4),
        +prop.body.position.z.toFixed(4)
      ],
      attached: Boolean(attached),
      broken: Boolean(prop.broken),
      present: Boolean(prop.mesh?.visible && world.bodies.includes(prop.body))
    } : null;
    return {
      phase,
      birds: actors.filter(actor => actor?.mounted).length,
      thief: thiefRecord,
      bottle: bottleRecord,
      windowOpen: Boolean(windowOpen && !outcome),
      outcome
    };
  }

  function rayIntent(ray, maxDistance = 3.8) {
    if (!windowOpen || !thief) return null;
    if (bottleProp?.mesh.visible &&
      ray.intersectObject(bottleProp.mesh, true).some(hit => hit.distance <= maxDistance)) return 'recover';
    if (ray.intersectObject(thief.object3D, true).some(hit => hit.distance <= maxDistance)) return 'punish';
    return null;
  }

  function pointIntent(point, radius = 0.24) {
    if (!windowOpen || !thief) return null;
    if (attached && bottleProp?.body) {
      const p = bottleProp.body.position;
      const dx = point.x - p.x, dy = point.y - p.y, dz = point.z - p.z;
      if (dx * dx + dy * dy + dz * dz <= radius * radius) return 'recover';
    }
    const p = thief.object3D.position;
    const dx = point.x - p.x, dy = point.y - (p.y + 0.06), dz = point.z - p.z;
    const r = Math.max(radius, 0.26);
    if (dx * dx + dy * dy + dz * dz <= r * r) return 'punish';
    return null;
  }

  function propCollision(prop, body, speed) {
    if (!windowOpen || outcome || !thief || !prop || speed < 0.6) return false;
    if (prop === bottleProp) return false;
    if (bottleProp?.body && body === bottleProp.body) return hit('recover');
    if (thiefSensor && body === thiefSensor) return hit('punish');
    return false;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    clearRagdoll();
    clearSensor();
    cleanupActors();
    restoreBottle();
    phase = 'idle';
    outcome = null;
    windowOpen = false;
    stealCompleted = false;
  }

  return {
    begin,
    tick,
    state,
    hit,
    dispose,
    idle: () => phase === 'idle',
    active: () => phase !== 'idle' && phase !== 'done',
    windowOpen: () => Boolean(windowOpen && !outcome),
    rayIntent,
    pointIntent,
    propCollision,
    thiefCollisionBody: () => thiefSensor,
    thiefPosition(out) {
      if (!thief) return null;
      return out.copy(thief.object3D.position);
    },
    bottlePosition(out) {
      if (!bottleProp?.body) return null;
      return out.set(bottleProp.body.position.x, bottleProp.body.position.y, bottleProp.body.position.z);
    },
    cancel
  };
}
