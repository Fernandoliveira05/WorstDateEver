// "Pássaros Safados" (bird heist) — boteco (bar) event for Luiza.
//
// The date tick drives every phase; there is no wall clock or setTimeout.
// Venue wiring creates the module (with the preloaded bird template), calls
// tick() each frame, and exposes birdHeistQA()/disposable cleanup.
//
// The three birds are part of the bar from the moment the date loads: they sit
// beside the table (ambient), pecking and looking around. At one fixed point of
// the date (BIRD_HEIST_AT_SECONDS) the module asks the director to open the
// bird_heist beat and the thief goes for the beer.
//
// Phases: idle -> ambient -> arrive -> steal -> flee -> (hit -> ragdoll -> recover -> leave)
//                                                  \-> leave (escaped)
//                                                                \-> done
//         ambient -> depart -> done   (the date ended before the heist)

import * as CANNON from 'cannon-es';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { createBirdController, BIRD_URL, BIRD_META_URL } from '../cinematic/bird-controller.js';
import { createFlightPath, clamp, yawOf } from '../cinematic/bird-flight-path.mjs';
import { makeKinematic, releaseDynamic } from '../physics-world.mjs';

/** Date-clock second (director time) at which the thief goes for the beer. One per bar date. */
export const BIRD_HEIST_AT_SECONDS = 90;

// Every duration is in game seconds (the date tick); the whole heist is slow on
// purpose so the player can see it coming and react.
export const HEIST_TIMING = Object.freeze({
  ARRIVE_SECONDS: 4.2,       // thief: ambient spot -> table perch (flight)
  PERCH_PAUSE_SECONDS: 1.4,  // looks at the bottle from the table perch
  HOP_LIFTOFF: 0.25,         // Hop_In clip: feet leave the perch (1x speed)
  HOP_TOUCHDOWN: 1.42,       // Hop_In clip: feet land on the bucket rim
  ATTACH_AT: 2.2,            // steal phase: the bottle neck is in the talons
  STEAL_SECONDS: 2.8,        // steal phase length (hop + grab), then it takes off
  LIFT_SECONDS: 0.9,         // bottle drawn out of the ice
  WINDOW_SECONDS: 8,         // reaction window, counted from take-off
  FLEE_SECONDS: 14,          // whole flight over the street
  RAGDOLL_SECONDS: 3.0,
  RECOVER_SECONDS: 2.2,
  LEAVE_SECONDS: 5.0,        // companions and the recovered thief flying off
  DEPART_SECONDS: 5.0        // ambient birds leaving when the date ends first
});
const {
  ARRIVE_SECONDS, PERCH_PAUSE_SECONDS, HOP_LIFTOFF, HOP_TOUCHDOWN, ATTACH_AT, STEAL_SECONDS,
  LIFT_SECONDS, WINDOW_SECONDS, FLEE_SECONDS, RAGDOLL_SECONDS, RECOVER_SECONDS, LEAVE_SECONDS,
  DEPART_SECONDS
} = HEIST_TIMING;
// An escape finishes the same flight path the thief was already on.
const ESCAPE_LEAVE_SECONDS = FLEE_SECONDS - WINDOW_SECONDS;
const HIT_HOLD_SECONDS = 0.02;
const BOTTLE_ID = 'bar-bottle';
const HOLDING_ID = 'bar-bottle';
const FLAP_SPEED = 0.9;
const FLEE_FLAP_SPEED = 1.0;
const GROUND_Y = 0.012;
const LAUNCH_TURN_SECONDS = 0.7;
const SESSION_BEFORE_DIALOGUE = new Set(['waiting', 'arriving', 'greeting', 'seating']);

// Three birds: [0] is the thief, [1..2] are the harmless companions. They rest
// on the street side (+X) of the boteco table, clear of the table props, the
// date, the player's seat, the waiter/visitor routes (all on the -X side) and
// the facade: two on the planter ledges (top y = 0.65) and one on the sidewalk.
// `plan` is the idle cycle: [clip, seconds, heading offset in radians].
const BIRDS = [
  {
    name: 'Bird thief',
    spot: [1.12, 0.65, -0.95], yaw: -1.6,
    clip: 'Perch_Idle',
    plan: [['Perch_Idle', 3.6, 0], ['Head_Turn', 5.0, 0.55], ['Perch_Idle', 3.4, -0.35], ['Head_Turn', 5.0, -0.6], ['Perch_Idle', 4.6, 0.2]],
    // Far planter ledge -> over the table -> perch on the table edge, beside the water glass.
    approach: [[0.98, 1.08, -0.82], [0.66, 1.22, -0.52], [0.26, 1.27, -0.34], [-0.12, 1.20, -0.30],
      [-0.30, 1.02, -0.40]],
    perch: [-0.28, 0.752, -0.47],
    leave: [[1.24, 0.95, -1.0], [1.4, 1.5, -1.1], [2.0, 2.2, -1.3], [3.2, 2.9, -1.7], [4.6, 3.5, -2.3], [6.2, 4.2, -3.0]]
  },
  {
    name: 'Bird companion 1',
    spot: [1.10, 0.65, -0.12], yaw: -1.75,
    clip: 'Perch_Idle',
    plan: [['Head_Turn', 5.0, -0.5], ['Perch_Idle', 5.2, 0.15], ['Perch_Idle', 2.4, 0.6], ['Head_Turn', 5.0, 0.2], ['Perch_Idle', 3.8, -0.4]],
    leave: [[1.22, 0.95, -0.14], [1.4, 1.5, -0.24], [1.9, 2.2, -0.4], [3.1, 2.9, -0.7], [4.6, 3.5, -1.3], [6.2, 4.2, -2.1]]
  },
  {
    name: 'Bird companion 2',
    spot: [0.62, GROUND_Y, -0.55], yaw: -2.4,
    clip: 'Idle',
    plan: [['Idle', 3.6, 0], ['Head_Turn', 5.0, 0.6], ['Idle', 4.4, -0.3], ['Idle', 2.2, 0.45], ['Head_Turn', 5.0, -0.5]],
    leave: [[0.72, 0.5, -0.58], [0.9, 1.3, -0.8], [1.6, 2.2, -1.1], [3.0, 2.9, -1.6], [4.6, 3.6, -2.2], [6.2, 4.3, -3.0]]
  }
];
// Where each idle cycle starts so the three birds never move in step.
const PLAN_START = [[0, 0.0], [2, 1.7], [1, 3.1]];

// Perch at the table edge, then hop onto the ice bucket rim beside the bottle.
const STEAL_TARGET = [0.09, 0.962, -0.40];
const STEAL_YAW = Math.atan2(0.16 - STEAL_TARGET[0], -0.465 - STEAL_TARGET[2]);
// Heading on the table perch: toward where the hop lands.
const STEAL_FACING_YAW = yawOf([STEAL_TARGET[0] - BIRDS[0].perch[0], 0, STEAL_TARGET[2] - BIRDS[0].perch[2]]);
const FLEE_POINTS = [
  [0.09, 0.962, -0.40],
  [0.15, 1.20, -0.38],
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

// Flights start and end gently (take-off and landing) but keep moving in the middle.
const easeFlight = u => {
  const t = clamp(u, 0, 1);
  return 0.55 * t * t * (3 - 2 * t) + 0.45 * t;
};
// Escape flight: lifts off the rim slowly, then keeps a steady pace.
const easeFlee = u => {
  const t = clamp(u, 0, 1);
  return 0.78 * t + 0.22 * t * t;
};

/**
 * @param {typeof import('three')} THREE
 * @param {object} deps
 * @param {object} deps.template       result of loadBirdHeistTemplate()
 * @param {import('three').Object3D} deps.parent
 * @param {import('cannon-es').World} deps.world
 * @param {object} deps.bottleProp     bar-bottle prop record
 * @param {(id: string) => boolean} [deps.choose]
 * @param {(id: string) => boolean} [deps.openBeat]  opens the director beat at the scheduled time
 * @param {(side: string, amount: number) => void} [deps.haptic]
 * @param {(mesh: import('three').Mesh) => void} [deps.borrow]
 * @param {(kind: string, source: any, details?: any) => void} [deps.audioCue]
 * @param {number} [deps.heistAt]      date-clock second of the heist (default BIRD_HEIST_AT_SECONDS)
 */
export function createBirdHeist(THREE, {
  template, parent, world, bottleProp, choose, openBeat,
  haptic = () => {}, borrow = () => {}, audioCue = () => {}, heistAt = BIRD_HEIST_AT_SECONDS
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
  const stateVec = new THREE.Vector3();
  const pickPoint = new THREE.Vector3();

  // The thief's flight to the table perch, and every bird's way out.
  const arrivalRoute = makeRoute([BIRDS[0].spot, ...BIRDS[0].approach, BIRDS[0].perch], ARRIVE_SECONDS);
  const leaveRoutes = BIRDS.map(bird => makeRoute([bird.spot, ...bird.leave], LEAVE_SECONDS));
  const departRoutes = BIRDS.map(bird => makeRoute([bird.spot, ...bird.leave], DEPART_SECONDS));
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
    const [planIndex, planTime] = PLAN_START[index] ?? [0, 0];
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
      leaveRoute: null,
      leaveSeconds: LEAVE_SECONDS,
      idle: { planIndex, planTime, yaw: bird.yaw, yawTarget: bird.yaw + (bird.plan[planIndex][2] ?? 0) },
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

  function startLeaving(actor, route, seconds) {
    actor.leaving = true;
    actor.leaveTime = 0;
    actor.leaveRoute = route;
    actor.leaveSeconds = seconds;
    actor.animator.play('Fly_Flap', option('Fly_Flap', { fade: .2, timeScale: FLAP_SPEED, loop: true }));
  }

  function startCompanionLeaves() {
    for (const actor of actors) {
      if (!actor || actor === thief) continue;
      startLeaving(actor, leaveRoutes[actor.index], LEAVE_SECONDS);
    }
  }

  function removeMounted(actor) {
    if (!actor?.mounted) return;
    actor.mounted = false;
    actor.object3D.visible = false;
    actor.object3D.removeFromParent();
  }

  // The birds are in the scene from the start of the date, resting beside the table.
  function spawnAmbient() {
    if (disposed || phase !== 'idle' || !template) return false;
    cleanupActors();
    actors = BIRDS.map((bird, index) => makeActor(bird, index));
    if (actors.some(actor => !actor)) { cleanupActors(); return false; }
    thief = actors[0];
    for (const actor of actors) {
      const [x, y, z] = actor.bird.spot;
      actor.object3D.position.set(x, y, z);
      actor.object3D.rotation.set(0, actor.idle.yaw, 0, 'YXZ');
      actor.object3D.visible = true;
      parent.add(actor.object3D);
      actor.mounted = true;
      const [clip] = actor.bird.plan[actor.idle.planIndex];
      actor.animator.play(clip, option(clip, { fade: 0, loop: clip !== 'Head_Turn' }));
      // Start part-way through the cycle so the birds are already mid-motion.
      actor.animator.update(actor.idle.planTime);
    }
    phase = 'ambient';
    phaseTime = 0;
    return true;
  }

  // Looks around, pecks (Idle) and turns its head (Head_Turn) on a fixed cycle.
  function updateAmbient(actor, step) {
    const idle = actor.idle;
    const plan = actor.bird.plan;
    idle.planTime += step;
    while (idle.planTime >= plan[idle.planIndex][1]) {
      idle.planTime -= plan[idle.planIndex][1];
      idle.planIndex = (idle.planIndex + 1) % plan.length;
      const [clip, , offset] = plan[idle.planIndex];
      actor.animator.play(clip, option(clip, { fade: .3, loop: clip !== 'Head_Turn' }));
      idle.yawTarget = actor.bird.yaw + (offset ?? 0);
    }
    idle.yaw += shortestAngle(idle.yaw, idle.yawTarget) * (1 - Math.exp(-step * 2.2));
    actor.object3D.rotation.set(0, idle.yaw, 0, 'YXZ');
  }

  // Everything the heist needs is in place: the bottle sits on the table and
  // nobody is holding it.
  function bottleReady() {
    const prop = bottleProp;
    if (!prop?.body || prop.broken || prop.owner || !prop.mesh?.visible) return false;
    if (!world.bodies.includes(prop.body)) return false;
    const [x, y, z] = prop.position;
    const p = prop.body.position;
    return Math.hypot(p.x - x, p.y - y, p.z - z) < 0.3;
  }

  function begin() {
    if (disposed || phase !== 'ambient' || !thief) return false;
    if (!template || !bottleReady()) return false;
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
    thief.animator.play('Fly_Flap', option('Fly_Flap', { fade: .15, timeScale: FLAP_SPEED, loop: true }));
    sampleRoute(arrivalRoute, 0, scratchPos);
    thief.object3D.rotation.set(scratchPos.pitch, scratchPos.yaw, 0, 'YXZ');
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
    if (!resolvedExternally && choose?.(intent) === false) return false;
    outcome = intent;
    windowOpen = false;
    if (intent === 'escaped') {
      attached = Boolean(attached);
      holding = attached ? HOLDING_ID : null;
      clearSensor();
      phase = 'leave';
      phaseTime = 0;
      // If the escape was chosen early, finish the same flight path.
      if (fleeTime < WINDOW_SECONDS) fleeTime = Math.max(fleeTime, FLEE_SECONDS - ESCAPE_LEAVE_SECONDS);
      if (thief) thief.animator.play('Fly_Flap', option('Fly_Flap', { timeScale: FLEE_FLAP_SPEED, loop: true }));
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

  // The date ended (or left the dialogue) before the heist finished: the birds
  // are removed and a bottle that was never stolen goes back on the table.
  function cancel() {
    if (phase === 'idle' || phase === 'done') return;
    clearRagdoll();
    clearSensor();
    cleanupActors();
    if (phase !== 'ambient' && phase !== 'depart') {
      if (!stealCompleted) restoreBottle();
      else removeBottle();
    }
    outcome = null;
    windowOpen = false;
    phase = 'done';
    phaseTime = 0;
    fleeTime = 0;
    stealCompleted = false;
  }

  // The date finished before the heist: the ambient birds fly off.
  function startDeparture() {
    phase = 'depart';
    phaseTime = 0;
    for (const actor of actors) {
      if (actor) startLeaving(actor, departRoutes[actor.index], DEPART_SECONDS);
    }
  }

  // Turn from the resting heading into the flight heading instead of snapping.
  function blendLaunch(actor, time) {
    const k = clamp(time / LAUNCH_TURN_SECONDS, 0, 1);
    const e = k * k * (3 - 2 * k);
    scratchPos.yaw = actor.idle.yaw + shortestAngle(actor.idle.yaw, scratchPos.yaw) * e;
    scratchPos.pitch *= e;
  }

  function updateLeavers(step) {
    for (const actor of actors) {
      if (!actor?.leaving || !actor.mounted) continue;
      actor.leaveTime += step;
      const u = easeFlight(actor.leaveTime / actor.leaveSeconds);
      sampleRoute(actor.leaveRoute, u, scratchPos);
      blendLaunch(actor, actor.leaveTime);
      actor.object3D.position.set(scratchPos.x, scratchPos.y, scratchPos.z);
      actor.object3D.rotation.set(scratchPos.pitch, scratchPos.yaw, 0, 'YXZ');
      if (actor.leaveTime >= actor.leaveSeconds) removeMounted(actor);
    }
  }

  function updateBirds(step) {
    if (phase === 'arrive') {
      phaseTime += step;
      if (phaseTime < ARRIVE_SECONDS) {
        sampleRoute(arrivalRoute, easeFlight(phaseTime / ARRIVE_SECONDS), scratchPos);
        blendLaunch(thief, phaseTime);
        thief.object3D.position.set(scratchPos.x, scratchPos.y, scratchPos.z);
        thief.object3D.rotation.set(scratchPos.pitch, scratchPos.yaw, 0, 'YXZ');
        // Wings brake just before touching down.
        if (phaseTime > ARRIVE_SECONDS * 0.8 && thief.animator.current() !== 'Brake_Flare')
          thief.animator.play('Brake_Flare', option('Brake_Flare', { fade: .2, timeScale: 1, loop: true }));
        return;
      }
      const perch = BIRDS[0].perch;
      if (thief.animator.current() !== 'Perch_Idle') {
        thief.object3D.position.set(perch[0], perch[1], perch[2]);
        thief.object3D.rotation.set(0, STEAL_FACING_YAW, 0, 'YXZ');
        thief.animator.play('Perch_Idle', option('Perch_Idle', { fade: .25, loop: true }));
      }
      if (phaseTime >= ARRIVE_SECONDS + PERCH_PAUSE_SECONDS) {
        phase = 'steal';
        phaseTime = 0;
        thief.animator.play('Hop_In', option('Hop_In', { fade: .12, timeScale: 1, loop: false }));
      }
      return;
    }

    if (phase === 'steal') {
      phaseTime += step;
      const from = BIRDS[0].perch;
      const to = STEAL_TARGET;
      const hopU = clamp((phaseTime - HOP_LIFTOFF) / (HOP_TOUCHDOWN - HOP_LIFTOFF), 0, 1);
      const e = hopU * hopU * (3 - 2 * hopU);
      hopPos.x = from[0] + (to[0] - from[0]) * e;
      hopPos.y = from[1] + (to[1] - from[1]) * e + 4 * 0.12 * hopU * (1 - hopU);
      hopPos.z = from[2] + (to[2] - from[2]) * e;
      hopPos.yaw = STEAL_FACING_YAW + shortestAngle(STEAL_FACING_YAW, STEAL_YAW) * e;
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
        thief.animator.play('Fly_Flap', option('Fly_Flap', { fade: .15, timeScale: FLEE_FLAP_SPEED, loop: true }));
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
      sampleRoute(fleeRoute, easeFlee(fleeTime / FLEE_SECONDS), scratchPos);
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
        const groundY = Math.max(GROUND_Y, py - .035);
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
        thief.animator.play('Fly_Flap', option('Fly_Flap', { fade: .14, timeScale: FLAP_SPEED, loop: true }));
        phase = 'leave';
        phaseTime = 0;
      }
      return;
    }

    if (phase === 'leave') {
      phaseTime += step;
      if (outcome === 'escaped') {
        fleeTime += step;
        sampleRoute(fleeRoute, easeFlee(fleeTime / FLEE_SECONDS), scratchPos);
        thief.object3D.position.set(scratchPos.x, scratchPos.y, scratchPos.z);
        thief.object3D.rotation.set(scratchPos.pitch, scratchPos.yaw, 0, 'YXZ');
        if (attached) updateBottleAttachment(step);
        if (phaseTime >= ESCAPE_LEAVE_SECONDS) finish();
      } else if (thiefLeaveRoute) {
        sampleRoute(thiefLeaveRoute, easeFlight(phaseTime / LEAVE_SECONDS), scratchPos);
        thief.object3D.position.set(scratchPos.x, scratchPos.y, scratchPos.z);
        thief.object3D.rotation.set(scratchPos.pitch, scratchPos.yaw, 0, 'YXZ');
        if (phaseTime >= LEAVE_SECONDS) finish();
      }
      return;
    }
  }

  const HEIST_PHASES = new Set(['arrive', 'steal', 'flee', 'hit', 'ragdoll', 'recover', 'leave']);

  function tick(dt, view) {
    if (disposed || phase === 'done') return;
    const step = clamp(Number(dt) || 0, 0, 0.1);
    const sessionPhase = view?.session?.phase;
    if (phase === 'idle') {
      if (sessionPhase === undefined || sessionPhase === 'dialogue' || SESSION_BEFORE_DIALOGUE.has(sessionPhase))
        spawnAmbient();
      return;
    }
    if (!outcome && view && sessionPhase !== 'dialogue' && HEIST_PHASES.has(phase)) {
      cancel();
      return;
    }
    if (phase === 'ambient') {
      if (view && sessionPhase !== undefined && sessionPhase !== 'dialogue' && !SESSION_BEFORE_DIALOGUE.has(sessionPhase)) {
        startDeparture();
      } else if (view) {
        const beat = view.beat;
        const scheduled = openBeat && sessionPhase === 'dialogue' && !beat && Number.isFinite(view.time) &&
          view.time >= heistAt && bottleReady() && openBeat('bird_heist');
        const external = beat?.definition?.id === 'bird_heist' &&
          ['announce', 'animate', 'choice_window'].includes(beat.phase);
        if (scheduled || external) begin();
      }
    }
    if (!outcome && view?.beat?.definition?.id === 'bird_heist' &&
      view.beat.phase === 'resolve' &&
      ['recover', 'punish', 'escaped'].includes(view.beat.choiceId) && HEIST_PHASES.has(phase)) {
      applyOutcome(view.beat.choiceId, { resolvedExternally: true });
      if (!outcome) return;
    }
    if (!thief) return;
    if (phase === 'depart') phaseTime += step;
    else updateBirds(step);
    if (phase !== 'done' && phase !== 'idle') {
      if (thiefSensor) updateSensor();
      updateLeavers(step);
      for (const actor of actors) {
        if (!actor?.mounted) continue;
        if (!actor.leaving && actor.object3D.visible && (phase === 'ambient' || (actor !== thief && HEIST_PHASES.has(phase))))
          updateAmbient(actor, step);
        actor.animator.update(step);
      }
      if (phase === 'depart' && actors.every(actor => !actor.mounted)) {
        cleanupActors();
        phase = 'done';
      }
    }
  }

  function state() {
    const prop = bottleProp;
    const live = thief && phase !== 'done' && phase !== 'idle';
    const thiefRecord = live ? {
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
      flock: actors.filter(actor => actor?.mounted).map(actor => ({
        name: actor.bird.name,
        position: [
          +actor.object3D.position.x.toFixed(4),
          +actor.object3D.position.y.toFixed(4),
          +actor.object3D.position.z.toFixed(4)
        ],
        clip: actor.animator.current()
      })),
      heistAt,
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
    /** Nothing spawned yet (or the module is disposed). */
    idle: () => phase === 'idle',
    /** The birds are resting beside the table and the heist has not started. */
    ambient: () => phase === 'ambient',
    /** The heist can start right now (ambient, bottle on the table, nobody holding it). */
    canStart: () => phase === 'ambient' && Boolean(thief) && Boolean(template) && bottleReady(),
    /** The heist is under way (the bottle belongs to the thief until the outcome). */
    active: () => HEIST_PHASES.has(phase),
    ambientMoment() {
      if (!HEIST_PHASES.has(phase)) return null;
      if (outcome === 'recover') return 'bird_dropped_bottle';
      if (outcome === 'punish') return 'bird_hit';
      if (outcome === 'escaped') return 'bird_escaped';
      if (phase === 'flee' && attached) return 'bird_flying_with_bottle';
      if (phase === 'steal') return 'bird_taking_bottle';
      return phase === 'arrive' ? 'bird_approaching_bottle' : null;
    },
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
    cancel,
    /** Animation-audit QA hook: live bird actor records with controllers/clips. */
    animationActors: () => actors.filter(Boolean)
  };
}
