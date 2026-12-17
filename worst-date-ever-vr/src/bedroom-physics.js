import * as CANNON from 'cannon-es';
import { authorBodyMass, createPhysicsWorld, driveHeldBody, isSleeping, makeStatic, releaseDynamic, releaseProp } from './physics-world.mjs';
import { softMaterial } from './bedroom-soft-materials.js';
import { createSolidContact } from './bedroom-solid-contact.js';
import { authoredGrip, objectGrip, gripSurface, phoneHandPose, twoHandPose } from './grip-pose.mjs';
import { GRIP_PROFILE, createGraspProxy } from './grasp.mjs';
import { createPullCord } from './bedroom-cord.js';
import { buildKeyboard } from './bedroom-keyboard.js';
import { extractFurniture } from './bedroom-furniture.js';
import { createGarment } from './bedroom-garment.js';
import { bakeSkinnedGeometry } from './garment-bake.mjs';
import { createFragmentBatching } from './fragment-batching.mjs';
import { createGarmentBatching } from './garment-batching.mjs';
import { bedroomGripZones, leverGripZone, wardrobeHandleZone } from './bedroom-grips.mjs';
import { createRuntimeProfiles, sceneProfileIds } from './interaction/runtime-profiles.mjs';
import { advanceGripLoad, clampMagnitude, driveBody, guardMotion, holdDriveOptions } from './interaction/body-drive.mjs';
import { closestCatchTime, createThrowHistory } from './interaction/grab-motion.mjs';
import { createPhysicalHands } from './interaction/physical-hands.mjs';
import { createInteractionEvents, hapticPulse, observeImpacts } from './interaction/events.mjs';
import { collectRiders, plateShapes, wakeContainerContents } from './interaction/containers.mjs';
import { createHingeMechanism, createSliderMechanism } from './interaction/mechanism-runtime.mjs';
import { captureHingeGrip } from './interaction/hinge-grip.mjs';
import { jointEvent } from './interaction/mechanisms.mjs';
import { createBreakables } from './interaction/breakables.mjs';
import { createLiquidRuntime } from './interaction/liquid-runtime.mjs';
import { connectBedroomLaptop } from './bedroom-laptop.js';

// Soft garments are tuned at 120 Hz. A 72 Hz headset frame averages 1.7
// substeps; the cap of four keeps the world in real time down to 30 fps.
// With the old cap of two, any frame slower than 60 fps ran the whole world
// (hand proxies and held props included) in slow motion behind the
// controllers.
const fixedStep = 1 / 120;
export const MAX_SUBSTEPS = 4;
// Fresh debris keeps a no-damage window (it cannot break other props) while its
// spawn and depenetration speeds settle.
const FRAGMENT_NO_DAMAGE_SECONDS = .3;
// Distance (m) a held prop may trail the tracked hand before the physical hand
// is pulled toward it (walls, heavy sag).
const HAND_YIELD_DEADZONE = .03;

/**
 * Static GLB colliders arrive without a profile id. The room shell (floor,
 * ceiling, tall walls) is `room-structure` (tile), while free-standing
 * furniture the player can put objects on — desk, nightstand, bed frame,
 * shelf — is `room-furnishing` (wood). Without this split every desk impact
 * resolved against `tile`, which is audibly wrong for the bedroom desk.
 */
export function staticColliderProfile(collider = {}) {
  if (collider.profileId) return collider.profileId;
  const [, y = 0] = collider.position ?? [];
  const height = Number(collider.shape?.size?.[1] ?? 0);
  const shell = y <= .05 || y >= 2.7 || height >= 1.5;
  return shell ? 'room-structure' : 'room-furnishing';
}

/**
 * Three boxes outlining a mug handle's bounds (local to the mug): the outer
 * bar away from the wall and the top and bottom arms joining it to the cup.
 * The middle stays open so a finger fits through. Returns [center, half].
 */
/**
 * Bounds of a prop's rendered meshes in its body frame, or null when it has
 * no geometry (tests, placeholders). Grip zones use it where the collider is
 * shorter than the model, such as bottle necks and caps.
 */
function visualBounds(THREE, object, pose, except = null) {
  const bounds = new THREE.Box3();
  const point = new THREE.Vector3();
  const inverse = new THREE.Quaternion(...pose.rotation).invert();
  const origin = new THREE.Vector3(...pose.position);
  object.updateWorldMatrix(true, true);
  function include(node) {
    if (node === except) return;
    const vertices = node.isMesh && node.geometry?.attributes?.position;
    if (vertices) {
      for (let i = 0; i < vertices.count; i++) {
        point.fromBufferAttribute(vertices, i).applyMatrix4(node.matrixWorld);
        bounds.expandByPoint(point.sub(origin).applyQuaternion(inverse));
      }
    }
    for (const child of node.children) include(child);
  }
  include(object);
  return bounds.isEmpty() ? null : { min: bounds.min.toArray(), max: bounds.max.toArray() };
}

export function handleLoop(bounds) {
  const min = bounds.min, max = bounds.max;
  const size = [max.x - min.x, max.y - min.y, max.z - min.z];
  const outerLeft = Math.abs(min.x) > Math.abs(max.x);
  const bar = Math.min(.012, size[0] * .3);
  const arm = Math.min(.012, size[1] * .2);
  const cz = (min.z + max.z) / 2, hz = size[2] / 2;
  const cx = (min.x + max.x) / 2, hx = size[0] / 2;
  const outerX = outerLeft ? min.x + bar / 2 : max.x - bar / 2;
  return [
    [[outerX, (min.y + max.y) / 2, cz], [bar / 2, size[1] / 2, hz]],
    [[cx, max.y - arm / 2, cz], [hx, arm / 2, hz]],
    [[cx, min.y + arm / 2, cz], [hx, arm / 2, hz]]
  ];
}
const v = a => new CANNON.Vec3(...a);
const q = a => new CANNON.Quaternion(...a);
const types = CANNON.Body;

export function createBedroomPhysics(THREE, worldRoot, data, node, event, viewer = () => null, options = {}) {
  const world = createPhysicsWorld();
  world.broadphase = new CANNON.SAPBroadphase(world);
  // 10 solver iterations is enough for the bedroom's props, drawers and soft
  // garments (the venue runs at 12); stacked/container contents bump to 12 in
  // the step loop. The higher the count the more each 1/120 s step costs on a
  // mobile Snapdragon, so this stays as low as the behaviour tests allow.
  world.solver.iterations = 10;
  const hand = new Map();
  const props = new Map();
  const fragments = [];
  const fragmentBatches = createFragmentBatching(THREE, worldRoot);
  const garmentBatches = createGarmentBatching(THREE, worldRoot);
  const runtime = createRuntimeProfiles(CANNON, world, options);
  for (const id of sceneProfileIds(data)) runtime.resolve(id);
  const events = createInteractionEvents();
  const watchImpacts = observeImpacts(world, events);
  const breakables = createBreakables(events);
  const contacts = createSolidContact(world);
  const handProfile = runtime.resolve('player-hand');
  const physicalHands = createPhysicalHands(world, contacts, {
    profile: handProfile,
    forceScale: handProfile.strength.value,
    prepareBody(body) {
      runtime.apply(body, handProfile);
      watchImpacts(body);
    }
  });
  const texture = new Map();
  const tmpPos = new THREE.Vector3();
  const tmpRot = new THREE.Quaternion();
  // How long each dynamic body has been at rest by surface speed (see
  // settleSleep).
  const settleAge = new Map();
  // Props whose visual is fully driven by their rigid body: while asleep their
  // subtree is frozen (matrixAutoUpdate=false) so three.js stops recomposing
  // the matrices every frame. The keyboard and the soft garments animate their
  // own keys/bones, so they are never frozen.
  const frozenSubtrees = new Set();
  // Three objects whose matrixWorld changed this tick. The prop batcher
  // re-syncs only these (see bedroom-prop-batching.mjs) instead of every one
  // of its ~1000 instances on every frame.
  const movedObjects = new Set();
  // Set whenever a prop/part is shown or hidden at runtime (break, respawn,
  // falling frame). The renderer's prop batches keep their own copy of every
  // resting mesh, so they must re-sync visibility or the intact object stays
  // drawn, frozen in the air, next to its own fragments.
  let visibilityChanged = false;
  let accumulated = 0;

  function material({ friction, bounce }) {
    const key = `${friction}:${bounce}`;
    let entry = texture.get(key);
    if (!entry) {
      entry = new CANNON.Material({ friction, restitution: bounce });
      texture.set(key, entry);
    }
    return entry;
  }

  function bodyAt(config, pose, type = types.DYNAMIC) {
    if (!config.shapes.length) return null;
    const first = config.shapes[0];
    const profile = runtime.resolve(config.profileId ?? config.id);
    const mass = profile?.modules.PhysicsBody.mass ?? config.mass;
    const body = new CANNON.Body({
      mass: type === types.DYNAMIC ? mass : 0, type, allowSleep: type === types.DYNAMIC,
      position: v(pose.position), quaternion: q(pose.rotation),
      linearDamping: .14, angularDamping: .25, material: profile ? runtime.materials[profile.modules.PhysicsBody.material] : material(first)
    });
    const shapes = profile?.modules.Container?.kind === 'support' && profile.modules.PhysicsBody.collider === 'compound'
      ? plateShapes(first) : config.shapes;
    for (const shape of shapes) {
      const half = v(shape.size.map(size => Math.max(size * .5, .003)));
      const solid = shape.cylinder ? new CANNON.Cylinder(shape.cylinder[0], shape.cylinder[1], half.y * 2, 16) :
        shape.sphere ? new CANNON.Sphere(Math.max(half.x, half.y, half.z)) : new CANNON.Box(half);
      if (!profile) solid.material = material(shape);
      body.addShape(solid, v(shape.position), q(shape.rotation));
    }
    runtime.apply(body, profile, mass, config.id ?? profile?.id);
    world.addBody(body);
    watchImpacts(body);
    return body;
  }

  function poseOf(object) {
    return {
      position: object.getWorldPosition(tmpPos).toArray(),
      rotation: object.getWorldQuaternion(tmpRot).toArray()
    };
  }

  const movable = extractFurniture(THREE, worldRoot, node(data.monitor));
  const monitorMoves = movable.some(({ def }) => def.id === 'desk-monitor');
  const staticColliders = data.colliders.filter(({ position }) =>
    !monitorMoves || Math.abs(position[0] - .87) > .002 ||
    Math.abs(position[1] - 1.205) > .002 || Math.abs(position[2] - 3.002) > .002);
  if (!options.wardrobe?.physics) staticColliders.push({
    profileId: 'wardrobe', position: [1.58, 1, -2.01], rotation: [0, 0, 0, 1],
    shape: { position: [0, 0, 0], rotation: [0, 0, 0, 1], size: [.82, 2, .33], friction: .52, bounce: .03 }
  });
  const furnishings = staticColliders
    .map(collider => bodyAt({
      profileId: staticColliderProfile(collider), shapes: [collider.shape]
    }, collider, types.STATIC)).filter(Boolean);

  function obstacleBoxes(bodies) {
    return bodies.flatMap(body => body.shapes.flatMap((shape, index) => {
      if (!(shape instanceof CANNON.Box)) return [];
      const half = shape.halfExtents;
      const center = body.pointToWorldFrame(body.shapeOffsets[index]);
      const facing = body.quaternion.mult(body.shapeOrientations[index]);
      const axisX = facing.vmult(new CANNON.Vec3(1, 0, 0));
      const axisY = facing.vmult(new CANNON.Vec3(0, 1, 0));
      const axisZ = facing.vmult(new CANNON.Vec3(0, 0, 1));
      const h = Math.abs(axisX.y) * half.x + Math.abs(axisY.y) * half.y + Math.abs(axisZ.y) * half.z;
      const xz = Math.hypot(axisX.x, axisX.z);
      const ux = xz > 1e-4 ? axisX.x / xz : 1;
      const uz = xz > 1e-4 ? axisX.z / xz : 0;
      const span = (x, z) => Math.abs(axisX.x * x + axisX.z * z) * half.x +
        Math.abs(axisY.x * x + axisY.z * z) * half.y + Math.abs(axisZ.x * x + axisZ.z * z) * half.z;
      return [{ x: center.x, z: center.z, ux, uz, hw: span(ux, uz), hd: span(-uz, ux),
        minY: center.y - h, maxY: center.y + h }];
    }));
  }
  const fixedObstacles = obstacleBoxes(furnishings);
  const playerObstacles = () => [
    ...fixedObstacles,
    ...obstacleBoxes([doorBody, ...[...trays.values()].map(tray => tray.body),
      ...movable.map(({ def }) => props.get(def.id)).filter(prop => !prop.held).map(prop => prop.body)])
  ];
  const pullIds = new Set((data.pulls ?? []).map(pull => pull.id));
  const softIds = new Set((data.soft ?? []).flatMap(soft => [soft.core, ...(soft.ends ?? [])]));
  const sceneProps = [...data.props.map(def => ({ def, object: node(def.id) })), ...movable];
  for (const { def, object } of sceneProps.slice()) {
    const profile = runtime.resolve(def.profileId ?? def.id);
    const contents = profile?.modules.Container?.contents ?? [];
    if (!options.seedContents || !object || !['wde_106', 'laundry-basket'].includes(def.id)) continue;
    const plate = def.id === 'wde_106';
    const size = plate ? [.035, .017, .030] : [.045, .044, .048];
    object.updateWorldMatrix(true, false);
    contents.forEach((id, index) => {
      const piece = new THREE.Mesh(new THREE.BoxGeometry(...size), new THREE.MeshStandardMaterial({
        color: (plate ? [0xa56a44, 0xbd874f, 0xc39558] : [0x893a5b, 0xc19158, 0x456f76])[index % 3],
        roughness: .85
      }));
      piece.name = id;
      piece.castShadow = piece.receiveShadow = true;
      piece.layers.enable(27);
      piece.position.copy(object.localToWorld(new THREE.Vector3(
        ((index % 3) - 1) * (plate ? .047 : .075), plate ? .0162 : .067,
        plate ? (index % 2 - .5) * .048 : (Math.floor(index / 3) - .5) * .080
      )));
      worldRoot.worldToLocal(piece.position);
      worldRoot.add(piece);
      sceneProps.push({ object: piece, def: { id, shapes: [{ size, position: [0, 0, 0], rotation: [0, 0, 0, 1] }] } });
    });
  }
  // Wardrobe contents (from createWardrobe) become grabbable props too. Their
  // meshes live inside the wardrobe model but are driven by their own bodies.
  const wardrobePhysics = options.wardrobe?.physics;
  const wardrobeMechanisms = [];
  if (wardrobePhysics?.contents) {
    for (const spec of wardrobePhysics.contents) {
      if (!spec.object) continue;
      sceneProps.push({
        object: spec.object,
        def: { id: spec.id, profileId: spec.profileId, startAsleep: true,
          shapes: spec.shapes ?? [{ size: spec.size, position: [0, 0, 0], rotation: [0, 0, 0, 1], friction: .6, bounce: .02 }] }
      });
    }
  }
  for (const { def, object } of sceneProps) {
    if (!object || !def.shapes.length) continue;
    const pose = poseOf(object);
    const profile = runtime.resolve(def.profileId ?? def.id);
    if (!def.gripZones) {
      const zones = profile?.modules.GrabProfile?.points ?? bedroomGripZones(def, { generic: !def.isKinematic && !pullIds.has(def.id) &&
        !softIds.has(def.id) && def.id !== data.phone?.id, visual: visualBounds(THREE, object, pose) });
      if (zones) def.gripZones = zones;
    }
    const prop = { def, object, pose, profile,
      body: bodyAt(def, pose, def.isKinematic || profile?.modules.PhysicsBody.dynamic === false ? types.STATIC : types.DYNAMIC),
      active: !def.startsHidden
    };
    if (def.startAsleep) prop.body?.sleep();
    // The ceramic export has a collider for the mug body, plus a separate
    // rendered handle. Model the handle as an open loop (outer bar plus top
    // and bottom arms) so fingers can hook through the opening instead of
    // closing on a solid slab.
    const handle = def.fractures && object.children.find(child => /^Alça[ _]curva/.test(child.name));
    if (handle?.isMesh) {
      handle.updateWorldMatrix(true, false);
      const bounds = new THREE.Box3();
      const point = new THREE.Vector3();
      const vertices = handle.geometry.attributes.position;
      const inverse = new THREE.Quaternion(...pose.rotation).invert();
      const origin = new THREE.Vector3(...pose.position);
      for (let i = 0; i < vertices.count; i++) {
        point.fromBufferAttribute(vertices, i).applyMatrix4(handle.matrixWorld);
        bounds.expandByPoint(point.sub(origin).applyQuaternion(inverse));
      }
      if (!bounds.isEmpty()) {
        for (const [center, half] of handleLoop(bounds)) {
          const shape = new CANNON.Box(v(half));
          shape.material = prop.body.material;
          prop.body.addShape(shape, v(center));
        }
        authorBodyMass(prop.body);
      }
    }
    // The visual grasp proxy is measured from the real model geometry and
    // cached in body-local space. It is what tracked fingertips are tested
    // against, while the collider stays responsible for physics.
    prop.grasp = createGraspProxy(object, pose, {
      id: def.id,
      category: def.graspCategory ?? null,
      shapes: def.shapes,
      gripZones: def.gripZones,
      hasHandle: Boolean(def.gripZones?.some(zone => zone.finger_pose === 'handle_hook'))
    });
    if (!prop.active) {
      world.removeBody(prop.body);
      object.visible = false;
    }
    prop.body.sleepSpeedLimit = .14;
    prop.body.sleepTimeLimit = .45;
    // Cannon has no rolling resistance: a rubber ball in a drawer keeps
    // spinning against its neighbours long after it looks still. A little
    // angular/linear damping is the physical equivalent and lets the 20 balls
    // settle; it is small enough not to change a throw or a bounce.
    if (def.shapes?.some(shape => shape.sphere)) {
      prop.body.angularDamping = Math.max(prop.body.angularDamping, .58);
      prop.body.linearDamping = Math.max(prop.body.linearDamping, .30);
    }
    props.set(def.id, prop);
    object.traverse(child => { if (child.isMesh) child.userData.prop = prop; });
    if (def.name === 'Teclado') {
      prop.keyboard = buildKeyboard(THREE, object);
      for (const key of prop.keyboard) {
        key.mesh.userData.key = key;
        key.mesh.userData.prop = prop;
      }
      prop.body.addEventListener('collide', ({ contact }) => {
        if (prop.body.type !== types.DYNAMIC) return;
        const speed = Math.abs(contact.getImpactVelocityAlongNormal());
        if (speed < 3.9 || speed <= (prop.keyboardImpact?.speed ?? 0)) return;
        prop.keyboardImpact = { speed, point: (contact.bi === prop.body ? contact.ri : contact.rj).clone() };
      });
    }
    for (const pattern of def.fractures ?? []) for (const fragment of pattern) {
      const mesh = node(fragment.id);
      if (mesh) mesh.visible = false;
    }
    const damage = profile?.modules.DamageProfile;
    // Only crockery (ceramic/glass with a `body` component: mug, plate, the
    // alcohol bottle) breaks through the generic damage path, exactly as in the
    // previous bedroom. The keyboard splits through splitKeyboard, the laptop
    // through bedroom-laptop.js and pictures through dropFrame; the phone,
    // clock, lamps and plant pots must not shatter into generic shards.
    if (damage && ['ceramic', 'glass'].includes(prop.body.material?.name) &&
        damage.components.some(component => component.id === 'body')) {
      breakables.register(prop.body, { profile: damage, isActive: () => prop.active,
        onStage(detail, impact) {
          if (detail.stage === 1) markCrockeryDamage(prop, detail.point);
          else fracture(prop, impact);
        }
      });
    }
  }

  const laptop = connectBedroomLaptop(THREE, { world, events, props, breakables, spawn: spawnDebris, syncPose: setPose });
  const liquids = createLiquidRuntime(THREE, worldRoot, props, events);

  const outfits = new Map();
  const softGroups = [];
  for (const soft of data.soft) {
    const parts = [soft.core, ...soft.ends].map(id => props.get(id)).filter(Boolean);
    const core = parts[0]?.body;
    if (!core || parts.length < 2) continue;
    const profile = softMaterial(soft.material);
    const group = { parts, profile, links: [], held: false, skin: { skinned: [], statics: [], baked: false } };
    softGroups.push(group);
    // The garment's skinned meshes are children of the core bone (the same node
    // the physics body drives). Collect them so a resting garment can be baked
    // into a static pose and dropped from skinning (see bakeGarment/restoreGarment).
    parts[0].object?.traverse(child => { if (child.isSkinnedMesh) group.skin.skinned.push(child); });
    for (const part of parts) {
      part.soft = group;
      part.body.angularDamping = profile.drag;
      part.body.sleepTimeLimit = .85;
      if (soft.outfit >= 0) outfits.set(part.def.id, soft.outfit);
    }
    for (const part of parts.slice(1)) {
      const end = part.body;
      const delta = end.position.vsub(core.position);
      const joint = core.position.vadd(delta.scale(.61));
      const direction = delta.unit();
      const angle = THREE.MathUtils.degToRad(soft.limit);
      const constraint = new CANNON.PointToPointConstraint(core, core.pointToLocalFrame(joint),
        end, end.pointToLocalFrame(joint), 65);
      constraint.collideConnected = false;
      for (const equation of constraint.equations) equation.setSpookParams(4e7, 3, fixedStep);
      world.addConstraint(constraint);
      group.links.push({ core, end, axisCore: core.vectorToLocalFrame(direction),
        axisEnd: end.vectorToLocalFrame(direction), angle,
        rest: core.quaternion.inverse().mult(end.quaternion) });
    }
  }

  const bendAxis = new CANNON.Vec3();
  const bendVector = new CANNON.Vec3();
  const bendError = new CANNON.Quaternion();
  const neutralError = new CANNON.Quaternion();
  const widthAxis = new CANNON.Vec3();
  const inverseEnd = new CANNON.Quaternion();
  const drapeRotation = new CANNON.Quaternion();
  const gravityDirection = new CANNON.Vec3(0, -1, 0);

  // Bake a resting garment's skinned pose into static meshes and drop it from
  // skinning. The static twins replace the skinned meshes in the scene graph so
  // the renderer no longer skins them or uploads their bone texture; grabbing
  // or nudging the garment restores skinning. Baking is once per rest.
  function bakeGarment(group) {
    const skin = group.skin;
    if (skin.baked || !skin.skinned.length) return;
    for (const skinned of skin.skinned) {
      if (!skinned.visible || skinned.parent === null) continue;
      let geometry;
      try {
        geometry = bakeSkinnedGeometry(skinned);
      } catch (error) {
        console.warn('[wde] garment bake failed', error);
        continue;
      }
      const statik = new THREE.Mesh(geometry, skinned.material);
      statik.name = skinned.name;
      statik.position.copy(skinned.position);
      statik.quaternion.copy(skinned.quaternion);
      statik.scale.copy(skinned.scale);
      statik.castShadow = skinned.castShadow;
      statik.receiveShadow = skinned.receiveShadow;
      statik.layers.mask = skinned.layers.mask;
      statik.userData.prop = skinned.userData.prop;
      skinned.parent.add(statik);
      garmentBatches.add(statik);
      skinned.visible = false;
      skin.statics.push(statik);
    }
    skin.baked = true;
  }

  function restoreGarment(group) {
    const skin = group.skin;
    if (!skin.baked) return;
    for (const statik of skin.statics) {
      garmentBatches.remove(statik);
      statik.removeFromParent();
      statik.geometry.dispose();
    }
    skin.statics.length = 0;
    for (const skinned of skin.skinned) skinned.visible = true;
    skin.baked = false;
  }

  function bendSoftItems() {
    for (const group of softGroups) {
      const { parts, links, profile } = group;
      if (!group.held && parts.every(part => part.body.sleepState === types.SLEEPING)) continue;
      // A moving edge wakes the whole garment before the solver resolves the attachment.
      if (group.held || parts.some(part => part.body.velocity.lengthSquared() > .03)) {
        for (const part of parts) if (part.body.sleepState === types.SLEEPING) part.body.wakeUp();
        restoreGarment(group);
      }
      for (const { core, end, axisCore, axisEnd, angle: bendLimit, rest } of links) {
        end.quaternion.conjugate(inverseEnd);
        core.quaternion.mult(rest, bendError);
        bendError.mult(inverseEnd, neutralError);
        if (group.held) {
          const byEnd = group.held === end;
          const anchor = byEnd ? end : core;
          anchor.vectorToWorldFrame(byEnd ? axisEnd : axisCore, bendVector);
          bendVector.cross(gravityDirection, bendAxis);
          const horizontal = bendAxis.length();
          if (horizontal > .001) {
            bendAxis.scale(1 / horizontal, bendAxis);
            // Bias the free segment toward gravity without changing the joint's length.
            drapeRotation.setFromAxisAngle(bendAxis, profile.drape * horizontal);
            drapeRotation.mult(bendError, bendError);
          }
        }
        bendError.mult(inverseEnd, bendError);
        const rate = group.held ? Math.max(profile.rate, 15) : profile.rate;
        applyBendTorque(core, end, bendError, rate, profile.damping, 0, 1, group.held);
        core.vectorToWorldFrame(axisCore, widthAxis);
        applyBendTorque(core, end, neutralError, 48, .84, bendLimit, profile.twist, group.held);
      }
    }
  }

  function applyBendTorque(core, end, error, rate, damping, limit = 0, twistLimit = 1, held = null) {
    const sign = error.w < 0 ? -1 : 1;
    bendVector.set(error.x * sign, error.y * sign, error.z * sign);
    const length = bendVector.length();
    if (length < .0005) return;
    bendVector.scale(1 / length, bendAxis);
    const twist = Math.abs(bendAxis.dot(widthAxis));
    const permitted = limit * (1 - twist * (1 - twistLimit));
    const angle = 2 * Math.atan2(length, Math.abs(error.w)) - permitted;
    if (angle <= 0) return;
    let inverseInertia = 0;
    for (const body of [core, end]) {
      if (body === held || body.type !== types.DYNAMIC || body.sleepState === types.SLEEPING) continue;
      body.invInertiaWorld.vmult(bendAxis, bendVector);
      inverseInertia += bendAxis.dot(bendVector);
    }
    if (inverseInertia <= 0) return;
    end.angularVelocity.vsub(core.angularVelocity, bendVector);
    const speed = bendAxis.dot(bendVector);
    const acceleration = angle * rate ** 2 -
      (limit ? Math.min(0, speed) : speed) * 2 * damping * rate;
    bendAxis.scale(acceleration / inverseInertia, bendVector);
    if (end !== held) end.torque.vadd(bendVector, end.torque);
    if (core !== held) core.torque.vsub(bendVector, core.torque);
  }

  const doorObject = node(data.door.id);
  const doorBase = doorObject.getWorldQuaternion(new THREE.Quaternion());
  const doorAxis = new THREE.Vector3(0, 1, 0);
  const doorBody = bodyAt(data.door, poseOf(doorObject), types.DYNAMIC);
  // A resting mechanism may sleep with the rest of the room; push/drive and
  // solver contacts wake it. Leaving eight mechanism leaves permanently awake
  // was most of the "36-55 bodies awake" stress result.
  doorBody.allowSleep = true;
  doorBody.sleepSpeedLimit = .14;
  doorBody.sleepTimeLimit = .5;
  doorBody.linearDamping = 0;
  doorBody.angularDamping = 0;
  const doorJoint = doorBody.userData.profile?.modules.MechanicalJoint ?? {
    type: 'hinge', role: 'door', axis: [0, 1, 0], limitsDeg: [-105, 5], latch: 'knob', damping: .2
  };
  const leverAxis = new THREE.Vector3(0, 0, 1);
  const leverPressed = THREE.MathUtils.degToRad(22);
  const leverAtRest = THREE.MathUtils.degToRad(3);
  let leverAngle = 0;
  let clickDoorTarget = null;
  const doorMechanism = createHingeMechanism(world, {
    body: doorBody, objectId: data.door.id, joint: doorJoint, events,
    axis: [doorAxis.x, doorAxis.y, doorAxis.z],
    baseQuaternion: [doorBase.x, doorBase.y, doorBase.z, doorBase.w],
    maxDriveTorque: 40, maxDriveSpeed: 3.2,
    canRelatch: () => leverAngle <= leverAtRest,
    onMoment: (moment) => { if (moment === 'latch') event('latch', new THREE.Vector3().copy(doorBody.position)); }
  });
  let doorAvailable = true;
  let doorOpened = false;
  let lastKnobAngle = 0;

  const lever = props.get(data.door.handle);
  const leverRest = lever?.object.position.clone();
  const leverPivot = leverRest?.clone().add(new THREE.Vector3(.05, 0, 0));
  if (lever && lever.object.parent === doorObject) {
    // The new door's dual-sided handle collider passes through the leaf slab;
    // keep it solid for hands/props but out of the leaf's own narrow phase.
    lever.body.collisionFilterGroup = 1 << 4;
    lever.body.collisionFilterMask = ~(1 << 5);
    doorBody.collisionFilterGroup = 1 << 5;
    doorBody.collisionFilterMask = ~(1 << 4);
    const rearOffset = .18;
    if (!lever.def.dualSided) {
      const front = lever.object.children.find(mesh => mesh.isMesh);
      if (front) {
        const rear = new THREE.Mesh(front.geometry, front.material);
        rear.position.copy(front.position).add(new THREE.Vector3(0, 0, rearOffset));
        rear.quaternion.copy(front.quaternion);
        rear.scale.copy(front.scale);
        rear.castShadow = rear.receiveShadow = true;
        rear.userData.prop = lever;
        lever.object.add(rear);
        const box = lever.body.shapes[0];
        lever.body.addShape(new CANNON.Box(box.halfExtents.clone()), new CANNON.Vec3(0, 0, rearOffset));
        lever.def.gripZones = [...lever.def.gripZones, leverGripZone(rearOffset, 1)];
      }
    }
    const originalPlate = doorObject.children.find(mesh => mesh.isMesh && /^Espelho[ _]de[ _]metal/.test(mesh.name));
    if (originalPlate) {
      const rearPlate = new THREE.Mesh(originalPlate.geometry, originalPlate.material);
      rearPlate.position.copy(originalPlate.position);
      rearPlate.position.z += .09;
      rearPlate.quaternion.copy(originalPlate.quaternion);
      rearPlate.scale.copy(originalPlate.scale);
      rearPlate.castShadow = rearPlate.receiveShadow = true;
      doorObject.add(rearPlate);
    }
  }

  const trays = new Map(data.drawers.map(def => {
    const object = node(def.id);
    const pose = poseOf(object);
    const body = bodyAt(def, pose, types.DYNAMIC);
    body.allowSleep = true;
    body.sleepSpeedLimit = .14;
    body.sleepTimeLimit = .5;
    body.linearDamping = 0;
    body.angularDamping = 0;
    return [def.id, { def, object, pose, body, mechanism: null, motion: 0, speed: 0, target: 0, driven: false, fired: false }];
  }));

  for (const def of data.pulls) {
    const prop = props.get(def.id);
    if (!prop) continue;
    const tray = trays.get(def.drawer);
    prop.pull = { def, axis: new THREE.Vector3(...def.direction).normalize(), tray, motion: 0 };
    if (tray) {
      tray.object.attach(prop.object);
      tray.handle = prop;
      world.removeBody(prop.body);
      // The front's MechanicalJoint (limits, friction) drives the tray slider.
      const axis = prop.pull.axis;
      const joint = prop.profile?.modules.MechanicalJoint ?? {
        type: 'slider', role: 'drawer', axis: [axis.x, axis.y, axis.z],
        limitsM: [0, def.Travel], latch: 'friction', damping: .3, friction: .9
      };
      tray.mechanism = createSliderMechanism(world, {
        body: tray.body, objectId: tray.def.id, joint, events,
        axis: [axis.x, axis.y, axis.z],
        maxDriveSpeed: 1.2,
        onMove: () => wakeContainerContents(tray.body, world.bodies)
      });
    }
    if (def.cord) {
      const cord = createPullCord(THREE, new THREE.Vector3(...def.cord), new THREE.Vector3(...prop.pose.position));
      worldRoot.add(cord.line);
      prop.pull.cord = cord;
    }
  }

  const cords = [...props.values()].filter(prop => prop.pull?.cord);
  function hitCord(from, to, seconds) {
    return cords.some(prop => !prop.held && prop.pull.cord.hit(from, to, seconds));
  }

  // Wardrobe doors (hinges) and bottom drawer (slider) from createWardrobe.
  if (wardrobePhysics?.doors) {
    for (const spec of wardrobePhysics.doors) {
      const doorObject = spec.object;
      const pose = poseOf(doorObject);
      const bounds = visualBounds(THREE, doorObject, pose, spec.hardware ?? spec.handle);
      const size = bounds ? bounds.max.map((hi, axis) => hi - bounds.min[axis]) : [.02, .02, .02];
      const position = bounds ? bounds.max.map((hi, axis) => (hi + bounds.min[axis]) / 2) : [0, 0, 0];
      const body = bodyAt({ profileId: spec.id, shapes: [{ size, position, rotation: [0, 0, 0, 1], friction: .55, bounce: .03 }] }, pose, types.DYNAMIC);
      if (!body) continue;
      body.allowSleep = true;
      body.sleepSpeedLimit = .14;
      body.sleepTimeLimit = .5;
      body.linearDamping = 0;
      body.angularDamping = 0;
      const joint = body.userData.profile?.modules.MechanicalJoint ?? {
        type: 'hinge', role: 'wardrobe-door', axis: spec.axis, limitsDeg: spec.limitsDeg, latch: 'friction', damping: .22
      };
      const mech = createHingeMechanism(world, {
        body, objectId: spec.id, joint, events,
        axis: spec.axis, pivot: spec.pivot, baseQuaternion: spec.baseQuaternion,
        maxDriveTorque: 8, maxDriveSpeed: 5
      });
      const item = { kind: 'hinge', id: spec.id, object: doorObject, mech, body, target: null };
      wardrobeMechanisms.push(item);
      if (!spec.handle) continue;
      const handlePose = poseOf(spec.handle);
      const gripBounds = visualBounds(THREE, spec.handle, handlePose);
      if (!gripBounds) continue;
      const gripSize = gripBounds.max.map((hi, axis) => hi - gripBounds.min[axis]);
      const gripCenter = gripBounds.max.map((hi, axis) => (hi + gripBounds.min[axis]) / 2);
      const profile = runtime.resolve(spec.id);
      const def = {
        id: spec.id, shapes: [{ size: gripSize, position: gripCenter, rotation: [0, 0, 0, 1] }],
        gripZones: [wardrobeHandleZone(gripBounds, gripCenter, { outward: spec.outward ?? 1 })]
      };
      const handleBody = bodyAt(def, handlePose, types.STATIC);
      // The door body owns contacts and torque. This body is only the grip
      // surface and follows the rendered handle at the end of every frame.
      world.removeBody(handleBody);
      const prop = { def, profile, pose: handlePose, object: spec.handle, body: handleBody,
        active: true, pull: { axis: new THREE.Vector3(0, 1, 0), wardrobe: item } };
      props.set(spec.id, prop);
      item.handle = prop;
      spec.handle.userData.prop = prop;
    }
  }
  if (wardrobePhysics?.drawer) {
    const spec = wardrobePhysics.drawer;
    const drawerObject = spec.object;
    drawerObject.updateWorldMatrix(true, true);
    const body = bodyAt({ profileId: spec.id, shapes: spec.shapes ?? [{ size: [1.10, .13, .46], position: [0, 0, -.25], rotation: [0, 0, 0, 1], friction: .6, bounce: .03 }] }, { position: spec.basePosition, rotation: spec.baseQuaternion }, types.DYNAMIC);
    if (body) {
      body.allowSleep = true;
      body.sleepSpeedLimit = .14;
      body.sleepTimeLimit = .5;
      body.linearDamping = 0;
      body.angularDamping = 0;
      const joint = body.userData.profile?.modules.MechanicalJoint ?? {
        type: 'slider', role: 'drawer', axis: spec.axis, limitsM: [0, spec.travel], latch: 'friction', damping: .3, friction: .9
      };
      const mech = createSliderMechanism(world, {
        body, objectId: spec.id, joint, events,
        axis: spec.axis, basePosition: spec.basePosition, baseQuaternion: spec.baseQuaternion,
        maxDriveSpeed: 1.2,
        onMove: () => wakeContainerContents(body, world.bodies)
      });
      wardrobeMechanisms.push({ kind: 'slider', id: spec.id, object: drawerObject, mech, body, target: null, travel: spec.travel });
    }
  }

  // A drawer tray rides its rail (the slider mechanism holds its pose and
  // limits), so it never needs to collide with the static carcass it is built
  // into. Authored trays overlap that structure by a few millimetres (wde_185
  // by 7.5 mm): each solve shoved the tray out at ~0.4 m/s and the rail then
  // snapped it back into its contents, so the clothes in the wardrobe drawer
  // never came to rest. An empty constraint with collideConnected false drops
  // just those pairs from the narrow phase (as the physical hands do).
  for (const slider of [...[...trays.values()].filter(tray => tray.mechanism), ...wardrobeMechanisms.filter(item => item.kind === 'slider')]) {
    const tray = slider.body;
    for (const structure of world.bodies) {
      if (structure.type !== types.STATIC ||
          !contacts.overlaps(tray, new Set([tray]), .0005, obstacle => obstacle === structure)) continue;
      const constraint = new CANNON.Constraint(tray, structure, { collideConnected: false, wakeUpBodies: false });
      constraint.update = () => {};
      world.addConstraint(constraint);
    }
  }

  function setPose(object, position, rotation) {
    tmpPos.set(position.x, position.y, position.z);
    tmpRot.set(rotation.x, rotation.y, rotation.z, rotation.w);
    if (object.parent) {
      object.parent.worldToLocal(tmpPos);
      const parents = object.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
      tmpRot.premultiply(parents);
    }
    object.position.copy(tmpPos);
    object.quaternion.copy(tmpRot);
    object.updateMatrixWorld(true);
  }

  // Freeze/unfreeze the local matrices of a whole subtree. A frozen object
  // keeps its matrixWorld; only its matrixAutoUpdate flag changes, so the
  // renderer skips the per-frame compose and multiply for the entire subtree.
  function setSubtreeAutoUpdate(object, enabled) {
    object.matrixAutoUpdate = enabled;
    for (const child of object.children) setSubtreeAutoUpdate(child, enabled);
  }

  function triggerPull(prop) {
    if (prop.pull.def.cord) event('fan');
  }

  function clickDoor() {
    if (!doorAvailable) {
      event('latch', new THREE.Vector3().copy(lever.body.position));
      event('door-locked');
      return;
    }
    clickDoorTarget = doorMechanism.value < -.14 ? 0 : -1.28;
  }

  function outsideDrawer(prop, point) {
    if (!prop.pull?.tray) return true;
    const center = new THREE.Vector3().copy(prop.body.position);
    return point.clone().sub(center).dot(prop.pull.axis) >= -.001;
  }

  function canReachPoint(from, point, ignored = new Set()) {
    const excluded = new Set([...ignored, ...physicalHands.handBodies]);
    return contacts.particle(from, point, excluded).distanceToSquared(point) <= .012 ** 2;
  }

  function canReach(prop, from, point) {
    return outsideDrawer(prop, from) &&
      canReachPoint(from, point, new Set(prop.soft?.parts.map(part => part.body) ?? [prop.body]));
  }

  function click(prop, from) {
    if (!prop?.pull || prop.pull.wardrobe || (from && !outsideDrawer(prop, from))) return false;
    const { pull } = prop;
    if (pull.tray) { pull.tray.target = pull.tray.target > 0 ? 0 : pull.def.Travel; pull.tray.driven = true; }
    else if (prop === lever) clickDoor();
    else triggerPull(prop);
    return true;
  }

  function gripKind(prop) {
    if (prop.def.fractures) return prop.def.shapes[0].size[1] < .045 ? 'plate' : 'mug';
    if (prop.profile?.modules.GrabProfile?.heavy || prop.def.heavy) return 'power';
    if (prop.pull?.tray) return 'drawer';
    // The door lever is held with a closed hand wrapped around the handle,
    // even though it is technically a pull prop.
    if (prop.def.id === data.door.handle) return 'handle';
    const profile = prop.profile?.modules.GrabProfile?.gripType;
    if (profile === 'handle' || profile === 'power') return profile;
    if (profile === 'support' || profile === 'palm_support') return 'support';
    if (profile === 'precision' || profile === 'pinch') return 'pinch';
    const size = prop.def.shapes[0].size;
    if (prop.pull || Math.min(...size) < .038 || Math.max(...size) <= .075) return 'pinch';
    return 'wrap';
  }

  function otherHand(prop, id) {
    const mode = prop.profile?.modules.GrabProfile?.twoHandMode ?? 'auto';
    if (prop.pull || prop.soft || prop.def.candy || prop.def.id === data.phone.id || mode === 'never' ||
        (mode === 'auto' && !prop.def.shapes.some(({ size }) => Math.max(...size) >= .17))) return null;
    const side = id?.split('-').at(-1);
    const ownerSide = prop.held.split('-').at(-1);
    if (!['left', 'right'].includes(side) || !['left', 'right'].includes(ownerSide) || side === ownerSide) return null;
    const other = hand.get(prop.held);
    return other && !other.remote && !other.partner ? other : null;
  }

  function rebaseHold(hold) {
    const { position, quaternion } = hold.prop.body;
    const inverse = hold.orientation.clone().invert();
    hold.offset.copy(position).sub(hold.point).applyQuaternion(inverse);
    hold.rotation.copy(inverse).multiply(new THREE.Quaternion().copy(quaternion));
    hold.gripOffset = null;
    hold.seat = null;
    hold.anchorOffset = hold.grip.anchor.clone().applyQuaternion(quaternion).add(position)
      .sub(hold.point).applyQuaternion(inverse);
  }

  /** True when the body touches anything but a hand (floor, furniture, props). */
  function touchingSurface(body) {
    for (const contact of world.contacts) {
      const other = contact.bi === body ? contact.bj : contact.bj === body ? contact.bi : null;
      if (other && !physicalHands.handBodies.has(other)) return true;
    }
    return false;
  }

  function emitGrip(type, held, details = {}) {
    const { id, prop, grip } = held;
    events.emit(type, { id: prop.def.id, objectId: prop.def.id, hand: id, body: prop.body, profile: prop.profile,
      material: prop.body.material?.name,
      support: Boolean(held.support), grip, ...details });
  }

  function grab(id, location, orientation, prop, {
    contact = location, from = location, remote = false, wrist = null,
    adaptive = false, gripType = null
  } = {}) {
    if (!prop?.active || hand.has(id) || prop.soft?.held || !outsideDrawer(prop, from) ||
        (prop.profile && !prop.profile.modules.GrabProfile)) return false;
    const physical = !remote && physicalHands.get(id);
    const ignored = new Set(prop.soft?.parts.map(part => part.body) ?? [prop.body]);
    if (physical) {
      const wrist = new THREE.Vector3().copy(physical.body.position);
      const near = surfaceToward(prop.body, contact, new THREE.Vector3().copy(prop.body.position));
      if (!canReachPoint(from, near, ignored) || !canReachPoint(wrist, near, ignored)) return false;
    }
    const kind = gripKind(prop);
    const other = prop.held && !remote && otherHand(prop, id);
    if (prop.held && !other) return false;
    const orient = orientation.clone().invert();
    const pos = new THREE.Vector3().copy(prop.body.position);
    const rot = new THREE.Quaternion().copy(prop.body.quaternion);
    const side = id.endsWith('left') ? 'left' : 'right';
    const facing = prop.pull?.tray ? prop.pull.axis : null;
    const anchorProbe = facing ? pos.clone().addScaledVector(facing, .15) : contact;
    const basis = orientation.clone();
    if (facing) {
      const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(basis);
      basis.premultiply(new THREE.Quaternion().setFromUnitVectors(forward, facing.clone().negate()));
    }
    const authored = (!adaptive || physical) && prop.def.gripZones && authoredGrip(
      THREE, prop.body, prop.def.gripZones, contact, from, basis, side, Boolean(other));
    const useAdaptive = adaptive && !authored;
    const grip = authored || (useAdaptive ? {
      anchor: contact.clone().sub(pos).applyQuaternion(rot.clone().invert()),
      position: location.clone(),
      orientation: orientation.clone(),
      profile: GRIP_PROFILE[gripType] ?? 'wrap',
      zone: 'adaptive',
      type: gripType
    } : objectGrip(THREE, prop.body, kind, anchorProbe, basis, side));
    if (grip.contactGrip) {
      const movingObstacle = prop === laptop?.lid && laptop.connected ? laptop.base.body : null;
      grip.contactGrip.movingObstacle = movingObstacle;
      grip.contactGrip.obstacles = [
        prop.pull?.tray?.body, prop.pull?.wardrobe?.body, prop === lever ? doorBody : null, movingObstacle
      ].filter(Boolean);
    }
    const contactPose = grip.contactGrip && {
      heldBody: prop.body, preset: grip.profile, contactGrip: grip.contactGrip,
      position: new THREE.Vector3(), orientation: new THREE.Quaternion()
    };
    const held = { id, prop, contactPose, start: location.clone(), point: location.clone(), orientation: orientation.clone(),
      offset: pos.clone().sub(location).applyQuaternion(orient), rotation: orient.clone().multiply(rot), grip, remote,
      adaptive: useAdaptive, gripType, age: 0, load: 0, nextStrain: 0,
      history: createThrowHistory() };
    if (other) {
      if (other.grip.anchor.distanceToSquared(grip.anchor) < .09 ** 2 || other.point.distanceToSquared(location) < .08 ** 2)
        return false;
      held.support = true;
      held.partner = other;
      other.partner = held;
      rebaseHold(other);
      rebaseHold(held);
      other.load = 0;
      hand.set(id, held);
      emitGrip('grab', held, { hands: 2 });
      return true;
    }
    if (laptop?.connected && prop === laptop.lid) {
      const anchor = grip.anchor.clone().applyQuaternion(rot).add(pos);
      held.lidOffset = anchor.sub(contact).clampLength(0, .025).add(contact).sub(location).applyQuaternion(orient);
    }
    if (!held.lidOffset && !useAdaptive && !prop.pull && prop.def.id !== data.phone.id) {
      if (authored && wrist && !remote && !prop.soft) {
        // An authored grip is the default for a hand grab: the prop eases
        // (rotation + position) into the authored wrist pose instead of keeping
        // the arbitrary pose it had at grab time. Dynamic attach below is kept
        // for props with no authored grip zones and for remote (ray) grabs.
        const rotation = grip.orientation.clone().invert();
        const offset = wrist.clone().sub(location).applyQuaternion(orient)
          .sub(grip.position.clone().applyQuaternion(rotation));
        held.seat = { offset, rotation };
      } else {
        const anchor = grip.anchor.clone().applyQuaternion(rot).add(pos);
        const correction = contact.clone().sub(anchor).clampLength(0, .055);
        held.gripOffset = held.offset.clone().add(correction.applyQuaternion(orient));
      }
    }
    if (prop.pull?.wardrobe) {
      const { body, mech } = prop.pull.wardrobe;
      held.hingeGrip = captureHingeGrip(location, orientation, body.position, body.quaternion, mech.value, 0);
    }
    if (prop === lever) {
      clickDoorTarget = null;
      held.hingeGrip = captureHingeGrip(location, orientation, doorBody.position,
        doorBody.quaternion, doorMechanism.value, leverAngle);
    }
    prop.held = id;
    if (outfits.has(prop.def.id)) event('outfit', outfits.get(prop.def.id));
    if (prop.pull?.cord) held.cordStart = pos.clone();
    hand.set(id, held);
    if (prop.soft) {
      prop.soft.held = prop.body;
      restoreGarment(prop.soft);
      for (const member of prop.soft.parts) {
        member.body.allowSleep = false;
        member.body.wakeUp();
      }
    }
    if (!prop.pull) {
      releaseDynamic(prop.body, { maxLinearSpeed: 9, maxAngularSpeed: 24 });
      // Anything resting on the prop (container contents or a stacked prop)
      // wakes with it; asleep it would be solved as infinite mass on top.
      wakeContainerContents(prop.body, world.bodies);
    }
    if (prop.soft) {
      // A held cloth border is the anchor the rest of the soft body hangs
      // from. Give it enough rotational inertia that the point-to-point links
      // and drape torques of the free parts cannot spin it out of the hand;
      // the hold drive multiplies by inertia and divides by invInertia, so its
      // response is unchanged.
      const body = prop.body;
      held.inertiaScale = 30;
      body.inertia.scale(held.inertiaScale, body.inertia);
      body.invInertia.scale(1 / held.inertiaScale, body.invInertia);
      body.updateInertiaWorld(true);
      body.updateSolveMassProperties();
    }

    emitGrip('grab', held, { hands: 1 });
    return true;
  }

  function handOnObject(id, pose) {
    const held = hand.get(id);
    const visualProxy = prop => {
      if (!prop?.soft) return null;
      const core = prop.soft.parts?.[0] ?? prop;
      core.grasp?.setPose(core.body.position, core.body.quaternion);
      return core.grasp ?? prop.grasp ?? null;
    };
    if (held?.contactPose && !held.remote) {
      const { contactPose, grip, prop } = held;
      contactPose.orientation.copy(prop.body.quaternion);
      contactPose.position.copy(grip.position).applyQuaternion(contactPose.orientation).add(prop.body.position);
      contactPose.orientation.multiply(grip.orientation);
      contactPose.heldProxy = visualProxy(prop) ?? undefined;
      return contactPose;
    }
    // The phone hand is drawn from the phone body through the fixed hold, so
    // hand and case never move relative to each other (no physics lag, no
    // collision offset, no dependence on where the phone was grabbed). A
    // phone stopped far from the hand leaves the hand free.
    let phoneAway = false;
    if (held && !held.remote && held.phoneHold) {
      const drawn = phoneHandPose(THREE, held.prop.body, held.phoneHold);
      if (drawn.position.distanceToSquared(pose.position) <= .27 ** 2) {
        return { ...pose, position: drawn.position, orientation: drawn.orientation, handBasis: drawn.orientation,
          heldBody: held.prop.body, preset: 'phone', anchored: false, physical: false, trackingCorrection: null };
      }
      phoneAway = true;
    }
    const physical = physicalHands.get(id);
    if (physical) {
      const position = new THREE.Vector3().copy(physical.body.position);
      const orientation = new THREE.Quaternion().copy(physical.body.quaternion);
      const moved = { ...pose, position, orientation, handBasis: orientation, anchored: false, physical: true };
      if (!held || held.remote || phoneAway) {
        if (pose.tracked) moved.trackingCorrection = {
          fromPosition: physical.position, fromRotation: physical.rotation,
          position, rotation: orientation, clipProbes: physical.clipProbes
        };
        return moved;
      }
      if (held.adaptive) held.prop.grasp?.setPose(held.prop.body.position, held.prop.body.quaternion);
      return { ...moved, heldBody: held.prop.body, preset: held.grip.profile,
        heldProxy: held.adaptive ? held.prop.grasp : null, gripType: held.gripType };
    }
    if (!held || held.remote || phoneAway) return pose;
    const { prop, grip } = held;
    // An adaptive tracked hold keeps the hand at its real wrist and the object
    // at the relative transform it had at contact; the avatar curls around
    // the visual proxy instead of snapping to an authored wrist pose.
    if (held.adaptive) {
      const visual = visualProxy(prop);
      if (visual) return { ...pose, heldBody: prop.body, preset: grip.profile,
        heldProxy: visual, gripType: held.gripType };
      prop.grasp?.setPose(prop.body.position, prop.body.quaternion);
      return { ...pose, heldBody: prop.body, preset: grip.profile,
        heldProxy: prop.grasp, gripType: held.gripType };
    }
    const rotation = new THREE.Quaternion().copy(prop.body.quaternion);
    const position = new THREE.Vector3().copy(prop.body.position);
    // Tracked hands snap to the grip like controller hands; their props are
    // seated so the snapped wrist sits on the real one.
    if (pose.anchored) return { ...pose, heldBody: prop.body, preset: grip.profile };
    const wrist = grip.position.clone().applyQuaternion(rotation).add(position);
    const heldProxy = visualProxy(prop) ?? undefined;
    if (wrist.distanceToSquared(pose.position) <= .19 ** 2) return { ...pose, heldBody: prop.body, preset: grip.profile,
      heldProxy, position: wrist, orientation: rotation.multiply(grip.orientation) };
    // A tracked hand that has moved away from the grip (a swinging door) is
    // still drawn holding, at its own wrist, because its raw mesh is hidden.
    return pose.tracked ? { ...pose, heldBody: prop.body, preset: grip.profile } : pose;
  }

  function rayTarget(id) {
    const held = hand.get(id);
    if (!held?.remote) return null;
    const body = held.prop.body;
    return held.grip.anchor.clone().applyQuaternion(new THREE.Quaternion().copy(body.quaternion)).add(body.position);
  }

  function updateGrab(id, point, orientation, mode = null) {
    const held = hand.get(id);
    if (!held) return;
    held.point.copy(point);
    held.orientation.copy(orientation);
    if (held.adaptive && mode && mode !== held.gripType) {
      held.gripType = mode;
      held.grip.profile = GRIP_PROFILE[mode] ?? held.grip.profile;
    }
  }

  function setGripMode(id, mode) {
    const held = hand.get(id);
    if (!held?.adaptive || !mode) return;
    held.gripType = mode;
    held.grip.profile = GRIP_PROFILE[mode] ?? held.grip.profile;
  }

  // Attach the phone at its fixed hold: `position`/`orientation` are the
  // phone target this frame and `hold` the hand's pose in the phone frame
  // (grip-pose.mjs phoneGrip/phoneHold).
  function fixGrip(id, position, orientation, hold) {
    const held = hand.get(id);
    if (!held || held.remote || held.prop.def.id !== data.phone.id) return;
    held.fixedPosition = position.clone();
    held.fixedOrientation = orientation.clone();
    held.phoneHold = hold ? { position: hold.position.clone(), quaternion: hold.quaternion.clone() } : null;
  }

  function sampleThrow(held) {
    const proxy = !held.remote && physicalHands.get(held.id);
    const { velocity, angularVelocity } = held.prop.body;
    if (!proxy) { held.history.push(velocity, angularVelocity); return; }
    if (!proxy.sample || held.sampleAt === proxy.time) return;
    // A blocked wrist contributes body motion instead of tracked-space speed.
    const obstructed = proxy.position.distanceToSquared(proxy.body.position) > .12 ** 2;
    held.history.push(obstructed ? velocity : proxy.sample.linear,
      obstructed ? angularVelocity : proxy.sample.angular);
    held.sampleAt = proxy.time;
  }

  /** The tracked hand's velocity, used as hold drive feedforward. Null when the
   * wrist is blocked so the object only follows the hand that is actually free. */
  function feedforward(held) {
    const proxy = !held.remote && physicalHands.get(held.id);
    // Keep the hand-velocity feedforward while the proxy is merely trailing a
    // fast swing; only a proxy blocked far behind a wall loses it.
    if (!proxy?.sample || proxy.position.distanceToSquared(proxy.body.position) > .3 ** 2) return null;
    return proxy.sample;
  }

  function release(id, throwObject = true, reason = throwObject ? 'input' : 'cancel') {
    const held = hand.get(id);
    if (!held) return false;
    hand.delete(id);
    const { prop } = held;
    if (held.partner) {
      const replacement = held.partner;
      replacement.partner = null;
      replacement.support = false;
      rebaseHold(replacement);
      if (!held.support) prop.held = replacement.id;
      replacement.load = 0;
      replacement.nextStrain = 0;
      emitGrip('release', held, { hands: 1, reason });
      return true;
    }
    prop.held = false;
    emitGrip('release', held, { hands: 0, reason });
    if (prop.pull?.wardrobe) prop.pull.wardrobe.target = null;
    if (prop.pull || (laptop?.connected && prop === laptop.lid)) return true;
    const body = prop.body;
    let launch;
    if (throwObject) {
      sampleThrow(held);
      const grab = prop.profile?.modules.GrabProfile;
      const sample = held.history.estimate({ mass: body.mass, capacityKg: grab?.capacityKg, scale: grab?.throwScale });
      for (const contact of world.contacts) {
        const sign = contact.bi === body ? 1 : contact.bj === body ? -1 : 0;
        if (!sign || !contact.enabled) continue;
        const otherBody = sign === 1 ? contact.bj : contact.bi;
        if (otherBody.type === types.DYNAMIC) continue;
        const inward = sample.linear.dot(contact.ni);
        if (sign * inward > 0) sample.linear.addScaledVector(-inward, contact.ni, sample.linear);
      }
      if (sample.linear.length() > .55 || sample.angular.length() > 3) launch = sample;
    }
    releaseProp(body, { throwIt: Boolean(launch), velocity: launch?.linear, angularVelocity: launch?.angular,
      preserveMotion: !throwObject && reason !== 'cancel',
      maxLinearSpeed: 9, maxAngularSpeed: 24 });
    if (launch) emitGrip('throw', held, { velocity: launch.linear, angularVelocity: launch.angular });
    if (reason === 'overload' || reason === 'tracking-lost' || reason === 'slip') {
      body.force.setZero();
      body.torque.setZero();
      emitGrip('drop', held, { reason });
    }
    if (prop.soft) {
      if (held.inertiaScale) {
        const body = prop.body;
        body.inertia.scale(1 / held.inertiaScale, body.inertia);
        body.invInertia.scale(held.inertiaScale, body.invInertia);
        body.updateInertiaWorld(true);
        body.updateSolveMassProperties();
      }
      prop.soft.held = false;
      for (const member of prop.soft.parts) member.body.allowSleep = true;
    }
    return true;
  }

  function setPropActive(prop, active) {
    if (!prop || prop.active === active) return;
    if (active) {
      world.addBody(prop.body);
      resetPropPose(prop);
    } else {
      while (prop.held) release(prop.held, false);
      world.removeBody(prop.body);
    }
    prop.active = prop.object.visible = active;
    visibilityChanged = true;
  }

  function recover(prop) {
    if (!prop?.active || prop.held || prop.soft?.held) return;
    const assembly = laptop?.connected && (prop === laptop.base || prop === laptop.lid);
    const parts = assembly ? [laptop.base, laptop.lid] : prop.soft?.parts ?? [prop];
    if (parts.some(part => part.held)) return;
    for (const part of parts) resetPropPose(part);
  }

  function resetPropPose(prop) {
    const { body, pose } = prop;
    body.position.set(...pose.position);
    body.quaternion.set(...pose.rotation);
    body.velocity.setZero();
    body.angularVelocity.setZero();
    body.aabbNeedsUpdate = true;
    if (prop.def.isKinematic) makeStatic(body);
    else body.wakeUp();
    if (frozenSubtrees.has(prop)) { setSubtreeAutoUpdate(prop.object, true); frozenSubtrees.delete(prop); }
    setPose(prop.object, body.position, body.quaternion);
  }

  // `minSpeed` lets a slowly reaching bare hand pass into a prop instead of
  // shoving it away before the fingers can close around it. Fast slaps
  // still knock props over.
  function bumpProp(from, to, seconds, radius, now, minSpeed = 0) {
    const motion = to.clone().sub(from);
    const travel = motion.length();
    if (travel < .003 || travel > .12) return null;
    if (minSpeed > 0 && travel / Math.max(.008, seconds) < minSpeed) return null;
    const samples = Math.max(1, Math.ceil(travel / (.65 * radius)));
    let firstHit;
    for (const prop of props.values()) {
      const { body } = prop;
      if (!prop.active || prop.held || prop.soft?.held || body.type !== types.DYNAMIC || !prop.object.visible) continue;
      if (body.position.distanceTo(from) > body.boundingRadius + radius + travel) continue;
      const surface = gripSurface(THREE, body);
      const initial = surface(from);
      for (let i = 1; i <= samples; i++) {
        const time = i / samples;
        if (firstHit && time >= firstHit.time) break;
        const point = from.clone().lerp(to, time);
        const depth = surface(point);
        if (depth > radius || depth >= initial - .001) continue;
        const normal = new THREE.Vector3();
        for (let axis = 0; axis < 3; axis++) {
          const offset = new THREE.Vector3().setComponent(axis, .002);
          normal.setComponent(axis, surface(point.clone().add(offset)) - surface(point.clone().sub(offset)));
        }
        if (normal.lengthSq() <= 1e-10) continue;
        normal.normalize();
        if (motion.dot(normal) >= -.001) continue;
        firstHit = { prop, point, normal, depth, time, surface };
        break;
      }
    }
    if (!firstHit) return null;
    const { prop, point, normal, depth, surface } = firstHit;
    const { body } = prop;
    if (now - (prop.lastHandImpact ?? -Infinity) >= .085) {
      const normalSpeed = -motion.dot(normal) / Math.max(.012, seconds);
      const strength = Math.min(.63, normalSpeed * Math.min(.62, body.mass) * .54);
      const contact = point.clone().addScaledVector(normal, -depth).sub(body.position);
      body.applyImpulse(v(normal.clone().multiplyScalar(-strength).toArray()), v(contact.toArray()));
      prop.lastHandImpact = now;
    }
    return to.clone().addScaledVector(normal, THREE.MathUtils.clamp(radius - surface(to), 0, .05));
  }

  const doorSightRay = new THREE.Ray();
  const doorSightHit = new THREE.Vector3();
  const sightBounds = new THREE.Box3().setFromCenterAndSize(
    new THREE.Vector3(...data.door.shapes[0].position),
    new THREE.Vector3(...data.door.shapes[0].size).addScalar(.018));
  function setDoorAvailable(enabled) {
    doorAvailable = enabled;
    if (!enabled) { clickDoorTarget = null; doorBody.angularVelocity.setZero(); }
  }

  function doorBlocks(from, to) {
    if (!doorAvailable) return true;
    const plane = doorBody.position.z;
    if (from.z < plane && to.z > plane) {
      doorSightHit.copy(from).lerp(to, (plane - from.z) / (to.z - from.z));
      const [x, y] = data.door.shapes[0].position;
      const [w, h] = data.door.shapes[0].size;
      if (Math.abs(doorSightHit.x - doorBody.position.x - x) > w / 2 ||
          Math.abs(doorSightHit.y - doorBody.position.y - y) > h / 2) return true;
    }
    doorObject.updateWorldMatrix(true, false);
    doorObject.worldToLocal(doorSightRay.origin.copy(from));
    doorObject.worldToLocal(doorSightRay.direction.copy(to)).sub(doorSightRay.origin);
    const range = doorSightRay.direction.length();
    doorSightRay.direction.normalize();
    const hit = doorSightRay.intersectBox(sightBounds, doorSightHit);
    return Boolean(hit && hit.distanceToSquared(doorSightRay.origin) < range * range);
  }

  function pushDoor(point, previous, radius = .028, sustained = false) {
    if (!sustained && previous.distanceToSquared(point) > .15 ** 2) return null;
    doorObject.updateWorldMatrix(true, false);
    const here = doorObject.worldToLocal(point.clone());
    const before = doorObject.worldToLocal(previous.clone());
    const [centerX, centerY, mid] = data.door.shapes[0].position;
    const [width, height, thickness] = data.door.shapes[0].size;
    const side = before.z < mid ? -1 : 1;
    const face = mid + side * (thickness / 2 + radius);
    const toward = here.z - before.z;
    if ((here.z - face) * side >= 0 || toward * side > .001 ||
        (!sustained && Math.abs(here.z - mid) > .17)) return null;
    const t = Math.abs(toward) > 1e-5 ? THREE.MathUtils.clamp((face - before.z) / toward, 0, 1) : 1;
    const contact = before.clone().lerp(here, t);
    if (Math.abs(contact.x - centerX) > width / 2 + radius * .3 ||
        Math.abs(contact.y - centerY) > height / 2 + radius * .3) return null;
    if (!doorMechanism.latched && toward * side < -.002) {
      const leverage = THREE.MathUtils.clamp(contact.x / width, .05, 1);
      // Opening swings the hinge value negative (doorAngle flips sign).
      doorBody.angularVelocity.y += -toward * leverage * 28;
    }
    return doorObject.localToWorld(here.setZ(face));
  }

  const garments = (data.garments ?? []).map(spec => {
    const group = props.get(spec.core).soft;
    const missing = group.parts.map(part => part.body);
    const excluded = new Set(missing);
    return createGarment(spec, spec.bones.map(node), (from, to) => contacts.particle(from, to, excluded));
  });

  function markCrockeryDamage(prop, point) {
    const { body, object, def } = prop;
    setPose(object, body.position, body.quaternion);
    const [width, height, depth] = def.shapes[0].size;
    const hit = body.pointToLocalFrame(v([point.x, point.y, point.z]));
    const angle = Math.atan2(hit.z, hit.x);
    const y = THREE.MathUtils.clamp(hit.y, -height * .29, height * .43);
    const points = Array.from({ length: 5 }, (_, i) => {
      const across = angle + i * .082;
      return new THREE.Vector3(Math.cos(across) * width * .503, y - i * height * .073, Math.sin(across) * depth * .503);
    });
    const mark = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points),
      new THREE.LineBasicMaterial({ color: body.material.name === 'glass' ? 0xccd7cf : 0x4b3430 }));
    object.add(mark);
  }

  function fracture(prop, impact) {
    const { body, object, def } = prop;
    while (prop.held) release(prop.held, false, 'break');
    setPose(object, body.position, body.quaternion);
    const local = body.pointToLocalFrame(v([impact.point.x, impact.point.y, impact.point.z]));
    if (def.fractures?.length) {
      const angle = Math.atan2(local.z, local.x);
      const band = Math.floor(((angle * 180 / Math.PI + 380) % 360) / 60);
      const pattern = def.fractures[(band + Number(impact.normalSpeed > def.breakSpeed * 1.65)) % def.fractures.length];
      for (const fragment of pattern) {
        const piece = node(fragment.id);
        if (!piece) continue;
        piece.visible = true;
        visibilityChanged = true;
        const offset = fragment.shapes[0].position;
        spawnDebris(piece, fragment.shapes[0].size, 'ceramic-shard', body, impact, offset);
      }
    } else {
      const glass = body.material.name === 'glass';
      const count = prop.profile.modules.DamageProfile.fracturePieces || 4;
      const [width, height, depth] = def.shapes[0].size;
      const material = new THREE.MeshStandardMaterial({ color: glass ? 0x896a45 : 0xc7b498,
        roughness: glass ? .29 : .78, side: THREE.DoubleSide });
      for (let i = 0; i < count; i++) {
        const angle = i * Math.PI * 2 / count;
        const size = [width * .53, height * .55, depth * .21];
        const geometry = new THREE.CylinderGeometry(size[0] * .45, size[0] * .6, size[1], 3).scale(1, 1, .32);
        const piece = new THREE.Mesh(geometry, material);
        piece.position.set(Math.cos(angle) * width * .3, (i % 2 - .5) * height * .5, Math.sin(angle) * depth * .3);
        piece.rotation.y = -angle;
        object.add(piece);
        spawnDebris(piece, size, glass ? 'glass-shard' : 'ceramic-shard', body, impact);
      }
    }
    setPropActive(prop, false);
    if (def.fractures?.length) {
      event('break', { impact: impact.normalSpeed, position: new THREE.Vector3().copy(body.position) });
    }
  }

  function spawnDebris(object, size, profileId, parentBody, impact, offset) {
    const piece = object.getWorldPosition(new THREE.Vector3());
    const outward = v(piece.toArray()).vsub(impact.point).unit();
    // Debris leaves the break with the parent's motion plus a small scatter,
    // never the full impact speed: a hard break must not launch shards across
    // the room into other props.
    const velocity = parentBody.velocity.scale(.5).vadd(outward.scale(.45));
    velocity.y += .12;
    const body = loose(object, size, profileId, velocity, null, offset);
    body.angularVelocity.copy(outward.cross(new CANNON.Vec3(.3, .9, -.2)).scale(4));
    // Debris still hits structure and intact props. Shared cut surfaces do not
    // generate a chain of overlapping debris contacts.
    body.collisionFilterGroup = 1 << 8;
    body.collisionFilterMask = ~(1 << 8);
    if (laptop?.connected && (parentBody === laptop.base.body || parentBody === laptop.lid.body)) {
      laptop.base.body.collisionFilterMask &= ~(1 << 8);
      laptop.lid.body.collisionFilterMask &= ~(1 << 8);
    }
    body.sleepTimeLimit = .55;
    body.sleepSpeedLimit = .17;
    // The piece spawns where the parent was, which can sit inside the desk or
    // another surface. Nudge it clear so depenetration cannot launch it, and
    // flag a no-damage window so it cannot break neighbours on the way out.
    seatFragment(body, size, outward, parentBody);
    body.userData = { ...body.userData, fragment: true, noDamage: true };
    // Debris settles in well under a second, so a short lifetime is enough for
    // the scatter to read; capping it keeps the night bedroom from carrying a
    // pile of long-dead shards (and their batched draws) into the steady state.
    fragments.at(-1).life = 5;
  }

  /** Move a freshly spawned fragment out of anything solid it overlaps
   * (structure or an intact prop) so the solver never has to depenetrate it:
   * depenetration is what used to fling debris and neighbours across the room.
   * Tries the outward (impact) direction, then straight up, then a mix, in
   * small steps, and keeps the first overlap-free spot. Sibling debris is
   * ignored (debris never collides with debris). */
  function seatFragment(body, size, outward, parentBody) {
    const solid = obstacle => obstacle !== parentBody && !(obstacle.collisionFilterGroup & (1 << 8));
    const exclude = new Set([body, ...physicalHands.handBodies]);
    if (!contacts.overlaps(body, exclude, .001, solid)) return;
    const start = body.position.clone();
    const step = Math.max(.006, Math.min(...size) / 2);
    const up = new CANNON.Vec3(0, 1, 0);
    const out = outward.clone();
    const mixed = out.vadd(up);
    mixed.normalize();
    for (const direction of [out, up, mixed]) {
      for (let i = 1; i <= 8; i++) {
        start.vadd(direction.scale(step * i), body.position);
        if (contacts.overlaps(body, exclude, .001, solid)) continue;
        body.previousPosition.copy(body.position);
        body.interpolatedPosition.copy(body.position);
        body.aabbNeedsUpdate = true;
        return;
      }
    }
    body.position.copy(start);
  }

  function loose(object, size, profileId, velocity, onImpact, offset = [0, 0, 0], sphere = false) {
    worldRoot.attach(object);
    const config = { profileId, shapes: [{ size, position: offset,
      rotation: [0, 0, 0, 1], friction: .45, bounce: .18, sphere }] };
    const body = bodyAt(config, poseOf(object));
    body.velocity.copy(velocity);
    const part = { object, body };
    if (onImpact) body.addEventListener('collide', ({ contact }) => {
      const speed = Math.abs(contact.getImpactVelocityAlongNormal());
      if (speed > 1.05) part.impact = Math.max(part.impact ?? 0, speed);
    });
    part.onImpact = onImpact;
    fragmentBatches.add(object);
    fragments.push(part);
    return body;
  }

  function dropFrame(item, velocity) {
    const object = item.frame ?? item.object;
    const normal = (item.normal ?? new THREE.Vector3(0, 0, -1)).clone().normalize();
    object.updateWorldMatrix(true, true);
    // Measure the picture in its own frame (the art is the node's thin local
    // z), so walls on any side and every picture size break the same way.
    const inverse = object.matrixWorld.clone().invert();
    const local = new THREE.Box3();
    const meshes = [];
    object.traverse(mesh => {
      if (!mesh.isMesh) return;
      meshes.push(mesh);
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      local.union(mesh.geometry.boundingBox.clone()
        .applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld)));
    });
    if (local.isEmpty()) local.setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(item.w ?? .4, item.h ?? .5, .03));
    const center = local.getCenter(new THREE.Vector3());
    const extent = local.getSize(new THREE.Vector3());
    const w = extent.x, h = extent.y, depth = Math.max(.02, extent.z);
    const rebound = Math.max(.33, Math.abs(velocity.dot(normal)) * .32);
    const tangent = velocity.clone().addScaledVector(normal, -velocity.dot(normal)).multiplyScalar(.24);
    const fall = v(normal.clone().multiplyScalar(rebound).add(tangent).setY(-.44).toArray());
    const profileId = item.profileId ?? object.userData.profileId ?? 'picture-1';
    const materialName = mesh => (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material)?.name ?? '';
    const body = loose(object, [w, h, Math.max(depth, .03)], profileId, fall, impact => {
      setPose(object, body.position, body.quaternion);
      object.updateWorldMatrix(true, true);
      const position = object.localToWorld(center.clone());
      // The moulding comes apart into its four bars, in the frame's own
      // material, and fly off like the previous bedroom's walnut frames.
      const moulding = meshes.find(mesh => /moldura|frame/i.test(materialName(mesh)));
      if (moulding) {
        moulding.visible = false;
        const bar = Math.min(.034, w * .14, h * .14);
        const bars = [
          [[bar, h, depth], [local.min.x + bar / 2, center.y, center.z]],
          [[bar, h, depth], [local.max.x - bar / 2, center.y, center.z]],
          [[w, bar, depth], [center.x, local.max.y - bar / 2, center.z]],
          [[w, bar, depth], [center.x, local.min.y + bar / 2, center.z]]
        ];
        for (const [index, [size, at]] of bars.entries()) {
          const piece = new THREE.Mesh(new THREE.BoxGeometry(...size), moulding.material);
          piece.position.set(...at);
          piece.castShadow = piece.receiveShadow = true;
          piece.layers.enable(27);
          object.add(piece);
          const shard = loose(piece, size, 'frame-fragment', new CANNON.Vec3((index - 1.5) * .39, .46, .27));
          shard.angularVelocity.set(2 + index, 1, 3 - index);
        }
      }
      // The real glass pane shatters into triangles of its own material; the
      // print and its mat stay on the fallen backing.
      const pane = meshes.find(mesh => /vidro|glass/i.test(materialName(mesh)));
      if (pane) {
        pane.visible = false;
        const source = Array.isArray(pane.material) ? pane.material[0] : pane.material;
        for (let i = 0; i < 9; i++) {
          const geometry = new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(-.018, -.011, 0), new THREE.Vector3(.026, -.008, 0),
            new THREE.Vector3(-.009, .032, 0)
          ]);
          geometry.computeVertexNormals();
          const material = source.clone();
          material.side = THREE.DoubleSide;
          material.transparent = true;
          material.opacity = Math.max(.45, Math.min(.75, source.opacity ?? .65));
          const glass = new THREE.Mesh(geometry, material);
          const theta = i * 2.4;
          glass.position.set(center.x + Math.sin(theta) * w * .32, center.y + Math.cos(theta) * h * .34, local.max.z);
          glass.rotation.z = theta;
          object.add(glass);
          const shard = loose(glass, [.047, .046, .008], 'glass-shard',
            new CANNON.Vec3(Math.cos(theta) * impact * .34, .45 + i * .055, Math.sin(theta) * impact * .34));
          shard.angularVelocity.set(4, i - 4, 6);
        }
      }
      visibilityChanged = true;
      // The picture is not a registered breakable, so route its break sound
      // through the material resolver (glass) here.
      events.emit('break', { objectId: profileId, material: 'glass', point: position, normalSpeed: impact });
      event('break', { impact, position });
    }, center.toArray());
    body.angularVelocity.set(-2.1, .65, (item.swingAngle ?? 0) + 1.2);
  }

  function splitKeyboard(prop) {
    const { object, body, keyboard, keyboardImpact: { speed, point } } = prop;
    setPose(object, body.position, body.quaternion);
    const contact = new THREE.Vector3().copy(body.vectorToLocalFrame(point));
    // Each half is half of the actual deck (the new room's keyboard is wider
    // than the old one) in the visible case material, never a keycap colour.
    const [deckW, deckH, deckD] = prop.def.shapes[0].size;
    const halfW = deckW / 2 - .004, halfH = Math.max(.012, deckH * .76), halfD = deckD * .9;
    const halfSize = [halfW, halfH + .005, halfD];
    const isKey = child => Boolean(child.userData.key);
    const model = object.children.find(child => child.isMesh && /^Modelo/.test(child.name)) ??
      object.children.find(child => child.isMesh && !isKey(child) && child.visible) ??
      (object.isMesh ? object : null);
    const caseMaterial = model ? (Array.isArray(model.material) ? model.material[0] : model.material) : keyboard[0]?.mesh.material;
    if (model && model !== object) model.visible = false;
    const halves = [-1, 1].map(sign => {
      const half = new THREE.Group();
      object.add(half);
      half.position.set(sign * deckW / 4, -.002, 0);
      const material = caseMaterial;
      const shell = new THREE.Mesh(new THREE.BoxGeometry(halfW, halfH, halfD), material);
      shell.castShadow = shell.receiveShadow = true;
      half.add(shell);
      return half;
    });
    object.updateWorldMatrix(true, true);
    // The chassis decelerates most sharply at the contact; the impulse
    // attenuates across the deck, leaving the quieter keys attached.
    const keys = keyboard.map(key => ({
      ...key, load: speed / (1 + key.mesh.position.distanceTo(contact) * 22)
    }));
    const cutoff = Math.max(1.15, speed * .24);
    for (const { mesh, load, size } of keys) {
      const side = mesh.position.x < 0 ? 0 : 1;
      if (load < cutoff) { halves[side].attach(mesh); continue; }
      const away = mesh.position.clone().sub(contact).normalize();
      const key = loose(mesh, size, 'keyboard-key-fragment', new CANNON.Vec3(away.x * load * .5, .4 + load * .22, away.z * load * .5));
      key.angularVelocity.set(6, side ? 7 : -7, load * 2);
    }
    for (const [index, half] of halves.entries()) {
      const velocity = body.velocity.clone();
      velocity.x += index ? .62 : -.62;
      velocity.y = Math.max(.24, velocity.y);
      loose(half, halfSize, 'keyboard-case-fragment', velocity).angularVelocity.set(2.1, 0, index ? 4 : -4);
    }
    prop.active = false;
    object.visible = false;
    visibilityChanged = true;
    world.removeBody(body);
    // The standalone keyboard is not a registered breakable, so route its
    // break sound through the material resolver (plastic) here.
    events.emit('break', { objectId: prop.def.id, material: 'plastic', point, normalSpeed: speed });
    event('keyboard-break', speed);
  }

  function pressKey(mesh) {
    if (laptop?.pressKey(mesh)) { event('key'); return true; }
    const key = mesh?.userData.key;
    if (!key || !mesh.userData.prop.active) return false;
    key.pressed = .115;
    mesh.position.y = key.height - .005;
    event('key');
    return true;
  }

  const keyPoint = new THREE.Vector3();
  function tapKeyboard(from, to) {
    if (laptop?.tapKey(from, to)) { event('key'); return true; }
    const keyboard = keyboardProp;
    if (!keyboard?.active || keyboard.held) return false;
    const start = keyboard.object.worldToLocal(from.clone());
    const end = keyboard.object.worldToLocal(to.clone());
    if (start.y < .023 || end.y > .023 || end.y < -.055) return false;
    keyPoint.copy(start).lerp(end, (start.y - .023) / (start.y - end.y));
    const selected = keyboard.keyboard.find(({ mesh, size }) =>
      Math.abs(mesh.position.x - keyPoint.x) <= size[0] / 2 &&
      Math.abs(mesh.position.z - keyPoint.z) <= size[2] / 2);
    return pressKey(selected?.mesh);
  }

  const keyboardProp = [...props.values()].find(prop => prop.keyboard);
  const station = new THREE.Box3().setFromCenterAndSize(
    new THREE.Vector3(...data.station.position), new THREE.Vector3(...data.station.shape.size));
  let stationChoice = 0;
  let frogLaunch = null;

  // cannon-es decides sleep from `|v|² + |ω|²`, mixing m/s with rad/s. For a
  // 2.6 cm rubber ball that means rolling slower than ~4 mm/s before it may
  // sleep, and with no rolling resistance in cannon a ball keeps creeping and
  // spinning against its neighbours for many seconds (the 20 bedroom balls
  // never slept). Judge rest by surface speed instead (|v| and |ω|·radius) at
  // half the sleep limit, so a resting or barely rolling prop sleeps after its
  // sleep time while a visibly rolling one keeps going. A ball wedged against
  // a wall can also keep spinning in place (cannon pumps the bouncy contacts
  // into spin); one that has not translated for three sleep times sleeps too.
  // Displacement dwell: a body that jitters inside a 3 cm sphere for 1.6 s is
  // resting even if cannon keeps pumping tiny contact velocities into it.
  // Used for props and for the debris fragments that never go through the
  // prop settle path.
  const restDwell = new WeakMap();
  // Bodies resting on or touching a held prop (see collectRiders), rebuilt at
  // the start of every step from the previous step's contacts.
  let riders = new Map();
  const ridingBodies = new Set();
  function updateRiders() {
    const heldBodies = new Set();
    for (const held of hand.values())
      if (!held.prop.pull && !held.prop.soft && held.prop.body.type === types.DYNAMIC) heldBodies.add(held.prop.body);
    riders = collectRiders(heldBodies, world.contacts);
    ridingBodies.clear();
    for (const { bodies } of riders.values()) for (const body of bodies) {
      ridingBodies.add(body);
      // wakeUp() every step also resets cannon's SLEEPY timer, so a rider on a
      // hand held still never drops to sleep (and to infinite solver mass).
      body.wakeUp();
    }
  }
  // Per-soft-group displacement dwell (see settleSleep): persists across steps.
  const groupDwell = new WeakMap();
  function sleepWhenResting(body) {
    if (!body || body.type !== types.DYNAMIC || !body.allowSleep) return;
    if (body.sleepState === types.SLEEPING) { restDwell.delete(body); return; }
    const now = body.position;
    let state = restDwell.get(body);
    if (!state) { restDwell.set(body, { x: now.x, y: now.y, z: now.z, time: 0 }); return; }
    const moved = Math.hypot(now.x - state.x, now.y - state.y, now.z - state.z);
    if (moved > .03) {
      state.x = now.x; state.y = now.y; state.z = now.z; state.time = 0;
    } else {
      state.time += fixedStep;
      if (state.time >= 1.6) body.sleep();
    }
  }

  function settleSleep() {
    for (const prop of props.values()) {
      const body = prop.body;
      if (!prop.active || prop.held || prop.pull || prop.soft || ridingBodies.has(body) ||
          body.type !== types.DYNAMIC || !body.allowSleep) continue;
      if (body.sleepState === types.SLEEPING) { settleAge.delete(prop.def.id); continue; }
      // Translation may use the full sleep limit; a ball rolling at up to
      // 14 cm/s is still visually slow, and the three-sleep-time fallback then
      // sleeps it even while it keeps spinning against a neighbour. Surface
      // spin stays at half the limit so a visibly rolling ball keeps going.
      const limit = body.sleepSpeedLimit ** 2;
      const spinLimit = (body.sleepSpeedLimit * .5) ** 2;
      const age = settleAge.get(prop.def.id) ?? { rest: 0, still: 0, dwell: 0, x: body.position.x, y: body.position.y, z: body.position.z };
      const still = body.velocity.lengthSquared() < limit;
      const spin = body.angularVelocity.lengthSquared() * body.boundingRadius ** 2;
      age.rest = still && spin < spinLimit ? age.rest + fixedStep : 0;
      age.still = still ? age.still + fixedStep : 0;
      const moved = Math.hypot(body.position.x - age.x, body.position.y - age.y, body.position.z - age.z);
      if (moved > .03) {
        age.x = body.position.x; age.y = body.position.y; age.z = body.position.z; age.dwell = 0;
      } else age.dwell += fixedStep;
      if (age.rest >= body.sleepTimeLimit || age.still >= body.sleepTimeLimit * 3 ||
          age.dwell >= 1.6) body.sleep();
      else settleAge.set(prop.def.id, age);
    }
    for (const fragment of fragments) sleepWhenResting(fragment.body);
    // The slider mechanisms rewrite their tray velocity every step, so cannon's
    // own sleep timer never accumulates for a resting drawer (wde_185 stayed
    // SLEEPY indefinitely). The same displacement dwell that settles debris
    // sleeps a drawer that has sat still, and the mechanism's grab/drive wakes
    // it again when the player touches it.
    for (const tray of trays.values()) sleepWhenResting(tray.body);
    // A soft garment freezes once every part settles, until the player grabs
    // it. The bend/drape torque and the stiff point-to-point constraint keep
    // tiny transient velocities cycling through the parts, so cannon never
    // sees them below its sleep threshold for long enough. Judge rest by
    // displacement instead: a garment whose parts all stay inside a 3 cm
    // sphere for 1.6 s is resting, whatever the constraint springs report.
    for (const group of softGroups) {
      if (group.held) { group.settled = 0; groupDwell.delete(group); continue; }
      if (group.parts.every(part => part.body.sleepState === types.SLEEPING)) { group.settled = 0; groupDwell.delete(group); continue; }
      let dwell = groupDwell.get(group);
      if (!dwell) {
        dwell = { t: 0, positions: group.parts.map(part => ({ x: part.body.position.x, y: part.body.position.y, z: part.body.position.z })) };
        groupDwell.set(group, dwell);
        continue;
      }
      let moved = 0;
      for (let i = 0; i < group.parts.length; i++) {
        const body = group.parts[i].body;
        const at = dwell.positions[i];
        moved = Math.max(moved, Math.hypot(body.position.x - at.x, body.position.y - at.y, body.position.z - at.z));
      }
      if (moved > .03) {
        dwell.t = 0;
        for (let i = 0; i < group.parts.length; i++) {
          const body = group.parts[i].body;
          dwell.positions[i].x = body.position.x;
          dwell.positions[i].y = body.position.y;
          dwell.positions[i].z = body.position.z;
        }
        group.settled = 0;
      } else {
        dwell.t += fixedStep;
        group.settled = (group.settled ?? 0) + fixedStep;
        if (dwell.t >= 1.6 || group.settled >= .85) {
          for (const part of group.parts) part.body.sleep();
          bakeGarment(group);
        }
      }
    }
  }

  // --- contact-driven continuous audio -------------------------------------
  // Scrape/rolling/cloth are derived from the real contacts after the solve,
  // not from dedicated microphones. Emission runs at ~12 Hz and each category
  // is capped to three voices so a pile of balls cannot flood the mixer.
  let contactAudioClock = 0;
  const CASTER_RADIUS = .025;
  const onCasters = prop => Boolean(prop.profile?.tags?.includes('casters'));
  const rollingActive = new Set();
  const clothActive = new Set();
  const CONTACT_AUDIO_INTERVAL = .08;
  const MAX_CONTACT_VOICES = 3;

  function supportContact(body) {
    let best = null;
    for (const contact of world.contacts) {
      if (!contact.enabled) continue;
      const sign = contact.bi === body ? 1 : contact.bj === body ? -1 : 0;
      if (!sign) continue;
      const other = sign === 1 ? contact.bj : contact.bi;
      // cannon's `ni` points from bi to bj; the surface normal that supports
      // `body` points back toward it.
      const normal = sign === 1 ? contact.ni.scale(-1) : contact.ni;
      if (!best || normal.y > best.up)
        best = { other, normal, up: normal.y,
          surface: other.material?.name ?? 'wood' };
    }
    return best;
  }

  function emitContactAudio() {
    contactAudioClock += fixedStep;
    if (contactAudioClock < CONTACT_AUDIO_INTERVAL) return;
    contactAudioClock = 0;
    const scrapes = [], rollings = [], cloths = [];
    for (const prop of props.values()) {
      if (!prop.active || !prop.object.visible) continue;
      const body = prop.body;
      const material = body.material?.name ?? 'wood';
      const held = Boolean(prop.held) || Boolean(prop.soft?.held);
      if (held && (material === 'cloth' || prop.soft)) {
        const speed = body.velocity.length();
        if (speed > .07) cloths.push({
          id: prop.soft?.parts?.[0]?.def.id ?? prop.def.id,
          speed, massKg: body.mass
        });
        continue;
      }
      if (prop.pull || body.type !== types.DYNAMIC ||
          body.sleepState === types.SLEEPING) continue;
      const contact = supportContact(body);
      if (!contact || contact.up < .45) continue;
      const velocity = body.velocity;
      const normalComponent = contact.normal.dot(velocity);
      const tangential = Math.hypot(
        velocity.x - contact.normal.x * normalComponent,
        velocity.y - contact.normal.y * normalComponent,
        velocity.z - contact.normal.z * normalComponent);
      const rollingShape = prop.def.shapes?.find(shape => shape.sphere || shape.cylinder);
      const radius = rollingShape
        ? (rollingShape.sphere
          ? Math.max(.005, (rollingShape.size?.[0] ?? body.boundingRadius * 2) / 2)
          : Math.max(.005, rollingShape.cylinder?.[0] ??
            Math.min(...(rollingShape.size ?? [body.boundingRadius])) / 2))
        : (body.boundingRadius || .05);
      const angular = body.angularVelocity.length();
      // A sphere on its side or a cylinder rolling: both need real angular
      // travel, not the slow spin of a resting body.
      if (rollingShape && angular > .8 && angular * radius > .16 && velocity.length() > .06)
        rollings.push({ id: prop.def.id, angularSpeed: angular, radiusM: radius,
          material, surface: contact.surface });
      // Furniture on casters (the office chair) rolls on its wheels when it
      // slides along the floor; it never scrapes.
      if (onCasters(prop)) {
        if (tangential > .09) rollings.push({ id: prop.def.id, angularSpeed: tangential / CASTER_RADIUS,
          radiusM: CASTER_RADIUS, material: 'plastic', surface: contact.surface });
        continue;
      }
      if (tangential > .09)
        scrapes.push({ id: prop.def.id, speed: tangential, material,
          surface: contact.surface, force: Math.max(body.mass * 3.4, body.force.length()) });
    }
    const strongest = list => list
      .sort((a, b) => (b.angularSpeed ?? b.speed) - (a.angularSpeed ?? a.speed))
      .slice(0, MAX_CONTACT_VOICES);
    const scrapeVoices = strongest(scrapes);
    const rollingVoices = strongest(rollings);
    const clothVoices = strongest(cloths);
    for (const voice of scrapeVoices) events.emit('impact', {
      finish: 'scrape', objectId: voice.id, material: voice.material,
      surface: voice.surface, normalSpeed: voice.speed,
      massA: 0, force: voice.force
    });
    const nextRolling = new Set(rollingVoices.map(voice => voice.id));
    for (const voice of rollingVoices) events.emit('rolling', {
      objectId: voice.id, angularSpeed: voice.angularSpeed, radiusM: voice.radiusM,
      material: voice.material, surface: voice.surface, active: true
    });
    for (const id of rollingActive) if (!nextRolling.has(id))
      events.emit('rolling', { objectId: id, active: false });
    rollingActive.clear();
    for (const id of nextRolling) rollingActive.add(id);
    const nextCloth = new Set(clothVoices.map(voice => voice.id));
    for (const voice of clothVoices) events.emit('cloth', {
      objectId: voice.id, speed: voice.speed, massKg: voice.massKg,
      deformation: .45, active: true
    });
    for (const id of clothActive) if (!nextCloth.has(id))
      events.emit('cloth', { objectId: id, active: false });
    clothActive.clear();
    for (const id of nextCloth) clothActive.add(id);
  }

  function step() {
    if (frogLaunch && --frogLaunch.frames <= 0) {
      const { frog, x, z } = frogLaunch;
      if (!frog.held) { frog.body.velocity.x = x; frog.body.velocity.z = z; }
      frogLaunch = null;
    }
    let carryingContainer = false;
    updateRiders();
    physicalHands.step(fixedStep, id => {
      const held = hand.get(id);
      if (!held || held.remote) return null;
      const physical = physicalHands.get(id);
      const { prop } = held;
      held.handYield = null;
      // The carrying hand does not collide with what rides on its prop: the
      // stiff hand proxy overlapping a book on the held book (or the basket
      // blocks next to the rim) would fling it out or shove the wrist, and the
      // shoved wrist reads as an obstruction that drags the prop back.
      const ignore = [...(prop.soft?.parts.map(part => part.body) ?? [prop.body]),
        ...(riders.get(prop.body)?.bodies ?? [])];
      if (held.adaptive) return { ignore };
      const rotation = new THREE.Quaternion().copy(prop.body.quaternion);
      const wrist = held.grip.position.clone().applyQuaternion(rotation).add(prop.body.position);
      const offset = wrist.sub(physical.position);
      if (offset.lengthSq() > .25 ** 2) return { ignore };
      const ease = Math.min(1, held.age / .16);
      // The hand only yields to the prop past a small dead zone. Inside it the
      // hand tracks the controller, so normal follow lag of the prop does not
      // feed back through the wrist gap (below) and compound into more lag;
      // a prop pinned by a wall or sagging under its weight still pulls it.
      const pull = Math.max(0, offset.length() - HAND_YIELD_DEADZONE);
      held.handYield = offset.setLength(Math.min(pull, .10)).multiplyScalar(ease).clone();
      return { ignore, position: offset.add(physical.position),
        rotation: physical.rotation.clone().slerp(rotation.multiply(held.grip.orientation), ease) };
    });
    for (const held of [...hand.values()]) {
      if (held.support || !hand.has(held.id)) continue;
      const { prop } = held;
      if (prop.pull) {
        held.age += fixedStep;
        const { pull } = prop;
        const along = held.point.clone().sub(held.start).dot(pull.axis);
        if (pull.wardrobe) {
          const physical = physicalHands.get(held.id);
          const gap = physical ? new THREE.Vector3().copy(physical.body.position).sub(physical.position) : null;
          const target = gap ? held.point.clone().addScaledVector(gap, .65) : held.point;
          pull.wardrobe.target = held.hingeGrip.swing(target, doorAxis);
        } else if (pull.tray) {
          if (held.openAt === undefined) held.openAt = pull.tray.mechanism.value;
          pull.tray.target = THREE.MathUtils.clamp(held.openAt + along, 0, pull.def.Travel);
          pull.tray.driven = true;
        } else if (prop !== lever) {
          pull.motion = THREE.MathUtils.clamp(along, 0, pull.def.Travel);
          if (pull.motion > pull.def.Travel * .62 && !held.fired) {
            held.fired = true;
            triggerPull(prop);
          }
        }
        continue;
      }
      held.age += fixedStep;
      if (held.partner) held.partner.age += fixedStep;
      const physical = !held.remote && physicalHands.get(held.id);
      const hands = held.partner ? 2 : 1;
      const load = advanceGripLoad(held.load, fixedStep, hands, prop.profile, Boolean(physical));
      held.load = load.seconds;
      if (load.drop) { release(held.id, false, 'overload'); continue; }
      if (load.strain && held.age >= held.nextStrain) {
        // The strain cue is a heavy scrape: right while the held thing is
        // forced along a surface, wrong while it is lifted clear (playtest:
        // the chair "dragged" in mid-air). Report the contact state.
        emitGrip('strain', held, { seconds: load.seconds, amount: load.strain, touching: !onCasters(prop) && touchingSurface(prop.body) });
        held.nextStrain = held.age + .24;
      }
      const blend = physical ? 1 - Math.exp(-fixedStep * 14) : .19;
      if (held.gripOffset) held.offset.lerp(held.gripOffset, blend);
      if (held.seat) {
        // Authored grip alignment eases in over ~80-120 ms so the prop settles
        // into the hand quickly instead of keeping its grab-time pose.
        const seatBlend = physical ? 1 - Math.exp(-fixedStep * 30) : .28;
        held.offset.lerp(held.seat.offset, seatBlend);
        held.rotation.slerp(held.seat.rotation, seatBlend);
      }
      const physicalPoint = item => {
        const proxy = !item.remote && physicalHands.get(item.id);
        if (!proxy || item.fixedPosition) return item.point;
        // The tracked point is still the user's intent. Collision-induced
        // displacement of the wrist limits how far the held object can follow.
        // The physical hand always trails the tracked one by about a physics
        // step while it moves; only displacement past HAND_YIELD_DEADZONE is an
        // obstruction worth passing on, so free motion follows 1:1.
        // The hand's own yield toward a lagging or sagging prop is commanded,
        // not an obstruction: counting it closed a loop (prop lags, hand
        // yields, the target moves back toward the prop, the prop lags more)
        // that left a light basket 35-60 cm behind a 0.5 m/s hand.
        const gap = new THREE.Vector3().copy(proxy.body.position).sub(proxy.position);
        if (item.handYield) gap.sub(item.handYield);
        const blocked = Math.max(0, gap.length() - HAND_YIELD_DEADZONE);
        return item.point.clone().addScaledVector(gap.setLength(blocked), .65);
      };
      let target = held.fixedPosition ?? held.offset.clone().applyQuaternion(held.orientation).add(physicalPoint(held));
      let ideal = held.fixedOrientation ?? held.orientation.clone().multiply(held.rotation);
      if (held.partner) {
        const sample = item => ({ anchor: item.grip.anchor,
          point: item.anchorOffset.clone().applyQuaternion(item.orientation).add(physicalPoint(item)) });
        const shared = twoHandPose(THREE, sample(held), sample(held.partner), ideal);
        target = shared.position;
        ideal = shared.orientation;
      }
      if (load.strain && !held.fixedPosition) target.y -= .10 * load.strain;
      const container = prop.profile?.modules.Container;
      const cargo = Boolean(container?.supportSurface && (physical || options.seedContents));
      if (cargo) {
        carryingContainer = true;
        // Loose contents fall asleep while the container rests. If they are
        // still asleep when the hand lifts, the solver treats them as static
        // and the container is pinned; keep them awake for the whole carry.
        wakeContainerContents(prop.body, world.bodies);
      }
      const body = prop.body;
      // Everything resting on the held body (contents, a stacked book) is
      // carried weight: counted once, for gravity and the strength budget.
      const carried = Math.max(riders.get(body)?.load ?? 0, cargo ? carriedContentMass(prop, container) : 0);
      const drive = holdDriveOptions(prop.profile, body.mass + carried, world.gravity, hands, held.age);
      const physicalDrive = cargo || physical || (held.partner && physicalHands.get(held.partner.id));
      if (laptop?.connected && held.lidOffset) {
        const anchorTarget = held.lidOffset.clone().applyQuaternion(held.orientation).add(physicalPoint(held));
        laptop.drive(v(held.grip.anchor.toArray()), v(anchorTarget.toArray()), drive.maxForce);
        continue;
      }
      const effort = physicalDrive ? driveBody(body, target, ideal, {
        ...drive,
        load: carried,
        // Feed the tracked hand's velocity so a light/medium object matches the
        // hand instead of trailing it. A blocked wrist contributes no feedforward.
        velocity: feedforward(held)?.linear,
        angularVelocity: feedforward(held)?.angular
      }) : 0;
      if (!physicalDrive) driveHeldBody(body, target, ideal, world.contacts,
        prop.profile?.modules.GrabProfile?.heavy ? 9 / body.mass : 5.5);
      if (physical && !load.strain && !held.fixedPosition) {
        const slipped = effort >= drive.maxForce && target.distanceToSquared(body.position) > .32 ** 2;
        held.slip = slipped ? (held.slip ?? 0) + fixedStep : 0;
        if (held.slip > .30) {
          if (held.partner) release(held.partner.id, false, 'slip');
          release(held.id, false, 'slip');
          continue;
        }
      }
      if (physicalDrive) {
        clampMagnitude(body.velocity, drive.maxSpeed);
        clampMagnitude(body.angularVelocity, drive.maxSpin);
        guardMotion(body, fixedStep, world.gravity, (next, rotation) => contacts.motion(body, next, rotation,
          new Set([body, ...physicalHands.handBodies, ...(prop.soft?.parts.map(part => part.body) ?? [])]),
          obstacle => obstacle.type !== types.DYNAMIC));
      }
      sampleThrow(held);
      if (held.partner) sampleThrow(held.partner);
    }

    for (const prop of props.values()) {
      if (!prop.pull || prop.pull.wardrobe) continue;
      const { pull } = prop;
      const tray = pull.tray;
      const base = new THREE.Vector3(...prop.pose.position);
      if (!tray) {
        if (!prop.held) pull.motion = Math.max(0, pull.motion - fixedStep * .65);
        if (pull.def.id === data.door.handle) continue;
        let target = base.addScaledVector(pull.axis, pull.motion);
        if (pull.cord) {
          const grip = hand.get(prop.held);
          const anchor = pull.cord.anchor;
          const goal = grip && grip.cordStart.clone().add(grip.point).sub(grip.start).sub(anchor)
            .clampLength(0, pull.cord.length + pull.def.Travel).add(anchor);
          target = pull.cord.step(fixedStep, goal);
        }
        prop.body.position.copy(v(target.toArray()));
        prop.body.aabbNeedsUpdate = true;
        continue;
      }
      // The tray is a slider mechanism: held handles drive the projected hand
      // position; a click-toggle drives to the target then frees; otherwise the
      // drawer is free, so an open-hand push or bump slides it and friction
      // brings it to rest.
      const driven = Boolean(prop.held) || tray.driven;
      tray.mechanism.step(fixedStep, driven ? { target: tray.target } : {});
      if (tray.driven && !prop.held && Math.abs(tray.mechanism.value - tray.target) < .008) tray.driven = false;
      const next = tray.mechanism.value;
      if (next < .055) tray.fired = false;
      if (next > .18 && !tray.fired) {
        tray.fired = true;
        const frog = props.get(tray.def.frog);
        if (frog && !frog.held && frog.body.position.distanceTo(tray.body.position) < .37) {
          frog.body.wakeUp();
          const eye = viewer();
          const origin = frog.body.position;
          const vertical = eye ? THREE.MathUtils.clamp(Math.sqrt(2 * 9.81 * Math.max(.9, eye.y + .22 - origin.y)), 4.8, 6.2) : 5.1;
          const flight = vertical / 9.81 - .045;
          const aim = eye
            ? new THREE.Vector3(eye.x - origin.x, 0, eye.z - origin.z).multiplyScalar(1 / flight)
            : pull.axis.clone().multiplyScalar(1.25);
          aim.clampLength(0, 3.3);
          frog.body.velocity.set(0, vertical, 0);
          frog.body.angularVelocity.set(-3, 2, 1);
          frogLaunch = { frog, frames: 6, x: aim.x, z: aim.z };
          event('frog', frog.object);
        }
        event('drawer');
      }
    }

    const leverHold = hand.get(lever?.held);
    const leverTarget = leverHold?.hingeGrip.twist(leverHold.orientation, doorBody.quaternion, leverAxis)
      ?? (clickDoorTarget == null ? 0 : .54);
    const previousLeverAngle = leverAngle;
    leverAngle = THREE.MathUtils.damp(leverAngle, THREE.MathUtils.clamp(leverTarget, 0, .65), 24, fixedStep);
    if (previousLeverAngle < leverPressed && leverAngle >= leverPressed) {
      event('latch', lever && new THREE.Vector3().copy(lever.body.position));
      if (doorAvailable) doorMechanism.unlatch();
      else event('door-locked');
    }
    const swingTarget = leverHold?.hingeGrip.swing(leverHold.point, doorAxis) ?? clickDoorTarget;
    if (!doorAvailable && !doorMechanism.latched) {
      doorMechanism.step(fixedStep, { target: 0 });
      if (Math.abs(doorMechanism.value) < .025) doorMechanism.relatch();
    } else {
      doorMechanism.step(fixedStep, { target: doorAvailable ? swingTarget : null });
    }
    if (clickDoorTarget != null && Math.abs(doorMechanism.value - clickDoorTarget) < .025) clickDoorTarget = null;
    const doorAngleNow = doorMechanism.value;
    const doorOpenedNow = doorAngleNow < -.67;
    if (doorAvailable && !doorOpened && doorOpenedNow) {
      doorOpened = true;
      event('door');
    }
    if (doorAngleNow > -.14) doorOpened = false;

    // Wardrobe doors and bottom drawer: free mechanisms, moved by a grab or a
    // bump; the desktop mouse path drives the same target through wardrobeDrag.
    for (const item of wardrobeMechanisms) item.mech.step(fixedStep, item.target != null ? { target: item.target } : {});

    bendSoftItems();
    world.solver.iterations = carryingContainer ? 12 : 10;
    laptop?.beforeStep(fixedStep);
    world.step(fixedStep);
    settleSleep();
    emitContactAudio();
    breakables.flush();
    laptop?.afterStep();
    // Fresh debris must not explode out of a surface it spawned into: cap its
    // velocity for the first quarter second and clear the no-damage window as
    // it ages so it can never cascade a break into neighbouring props.
    for (const part of fragments) {
      if (part.age === undefined) part.age = 0;
      part.age += fixedStep;
      if (part.age < .25) {
        clampMagnitude(part.body.velocity, 2.5);
        clampMagnitude(part.body.angularVelocity, 10);
      } else if (part.age < .45) {
        clampMagnitude(part.body.velocity, 4);
      }
      if (part.age >= FRAGMENT_NO_DAMAGE_SECONDS && part.body.userData.noDamage) {
        part.body.userData.noDamage = false;
      }
    }
    for (const prop of props.values()) {
      if (!prop.active) continue;
      if (prop.keyboardImpact) {
        while (prop.held) release(prop.held, false);
        splitKeyboard(prop);
        continue;
      }
      const { position } = prop.body;
      if (position.y < -.68 || position.x < -12.3 || position.x > 5 || position.z < -5 || position.z > 6.5) recover(prop);
      if (prop.def.PreparationItem > 0 && station.containsPoint(tmpPos.set(position.x, position.y, position.z)) &&
        prop.def.PreparationItem !== stationChoice) {
        stationChoice = prop.def.PreparationItem;
        event('prep', stationChoice);
      }
    }
    if (stationChoice && !Array.from(props.values()).some(prop => prop.def.PreparationItem === stationChoice &&
      station.containsPoint(tmpPos.set(prop.body.position.x, prop.body.position.y, prop.body.position.z)))) stationChoice = 0;
  }

  function tick(delta, mouth = null) {
    movedObjects.clear();
    // Cap the backlog at MAX_SUBSTEPS; only a frame slower than 30 fps drops
    // simulated time instead of spending the next frames catching up.
    accumulated += Math.min(delta, .05);
    let steps = 0;
    while (accumulated >= fixedStep && steps < MAX_SUBSTEPS) { step(); accumulated -= fixedStep; steps++; }
    // Whatever a spike left beyond one step is dropped outright, so a slow
    // frame never cascades into slower catch-up frames.
    accumulated = Math.min(accumulated, fixedStep);
    setPose(doorObject, doorBody.position, doorBody.quaternion);
    movedObjects.add(doorObject);
    function syncHandle({ object, body }) {
      body.position.copy(object.getWorldPosition(tmpPos));
      body.quaternion.copy(object.getWorldQuaternion(tmpRot));
      body.aabbNeedsUpdate = true;
    }
    for (const { object, body, handle } of wardrobeMechanisms) {
      setPose(object, body.position, body.quaternion);
      movedObjects.add(object);
      if (handle) syncHandle(handle);
    }
    for (const tray of trays.values()) {
      setPose(tray.object, tray.body.position, tray.body.quaternion);
      movedObjects.add(tray.object);
      if (tray.handle) syncHandle(tray.handle);
    }
    for (let i = fragments.length - 1; i >= 0; i--) {
      const part = fragments[i];
      if (part.impact) {
        part.onImpact(part.impact);
        world.removeBody(part.body);
        fragmentBatches.remove(part.object);
        fragments.splice(i, 1);
      } else if (part.body.position.y < -1.2 || (part.life !== undefined && (part.life -= delta) <= 0)) {
        world.removeBody(part.body);
        fragmentBatches.remove(part.object);
        part.object.removeFromParent();
        visibilityChanged = true;
        fragments.splice(i, 1);
      }
    }
    if (keyboardProp?.active) {
      for (const key of keyboardProp.keyboard) {
        key.pressed = Math.max(0, key.pressed - delta);
        key.mesh.position.y = key.height - key.pressed / .115 * .005;
      }
      movedObjects.add(keyboardProp.object);
    }
    for (const prop of [...props.values(), ...fragments]) {
      if (prop.active === false || prop.pull?.tray || prop.def?.id === data.door.handle) continue;
      const awake = Boolean(prop.held) || prop.body.sleepState !== types.SLEEPING;
      if (awake) {
        if (frozenSubtrees.has(prop)) { setSubtreeAutoUpdate(prop.object, true); frozenSubtrees.delete(prop); }
        setPose(prop.object, prop.body.position, prop.body.quaternion);
        movedObjects.add(prop.object);
      } else if (!prop.keyboard && !prop.soft && !frozenSubtrees.has(prop)) {
        // A resting prop never moves on its own; freeze its matrices until the
        // body wakes. The keyboard and garments animate their own parts.
        setSubtreeAutoUpdate(prop.object, false);
        frozenSubtrees.add(prop);
      }
    }
    // The fragment batches only need the awake shards re-synced; a settled one
    // keeps its frozen instance matrix.
    const awakeFragments = [];
    for (const part of fragments) {
      if (part.body.sleepState !== types.SLEEPING) awakeFragments.push(part.object);
    }
    fragmentBatches.sync(awakeFragments);
    liquids.tick(delta, mouth);
    laptop?.tick(delta);
    if (lever && lever.object.parent === doorObject) {
      const angle = leverAngle;
      lever.object.rotation.z = angle;
      lever.object.position.copy(leverRest.clone().sub(leverPivot).applyAxisAngle(leverAxis, angle).add(leverPivot));
      lever.body.position.copy(v(lever.object.getWorldPosition(tmpPos).toArray()));
      lever.body.quaternion.copy(q(lever.object.getWorldQuaternion(tmpRot).toArray()));
      lever.body.aabbNeedsUpdate = true;
      movedObjects.add(lever.object);
      // Publish the knob twist for Agent C's latch/creak audio.
      if (Math.abs(angle - lastKnobAngle) > 1e-4) {
        events.emit('joint', jointEvent(data.door.handle, 'knob', {
          value: angle, velocity: (angle - lastKnobAngle) / Math.max(delta, 1e-4), limitHit: false
        }, { latched: doorMechanism.latched, point: lever.body.position.clone(), material: 'metal' }));
        lastKnobAngle = angle;
      }
    }
    for (const garment of garments) garment.tick(delta);
  }

  function gripAt(prop, point) {
    const parts = prop.soft?.parts;
    if (!parts) return prop;
    let nearest = prop;
    let distance = Infinity;
    for (const part of parts) {
      if (!part.active || part.held) continue;
      const center = part.object.getWorldPosition(tmpPos);
      const separation = center.distanceToSquared(point);
      if (separation >= distance) continue;
      distance = separation;
      nearest = part;
    }
    return nearest;
  }

  /** Loose contents currently riding on a support surface. Their weight goes
   * through the container contact, so the hold drive compensates for it too. */
  function carriedContentMass(prop, container) {
    const ids = container?.contents;
    if (!ids?.length) return 0;
    const body = prop.body;
    body.aabbNeedsUpdate = true;
    body.updateAABB();
    const { lowerBound, upperBound } = body.aabb;
    let mass = 0;
    for (const id of ids) {
      const item = props.get(id);
      if (!item?.active || item.held) continue;
      const { x, y, z } = item.body.position;
      const reach = Math.min(.08, item.body.boundingRadius);
      if (x < lowerBound.x - .02 || x > upperBound.x + .02 ||
          z < lowerBound.z - .02 || z > upperBound.z + .02) continue;
      if (y < lowerBound.y - .02 || y > upperBound.y + reach) continue;
      mass += item.body.mass;
    }
    return mass;
  }

  function surfaceToward(body, from, center) {
    const ray = new CANNON.Ray(v(from.toArray()), v(center.toArray()));
    const result = new CANNON.RaycastResult();
    ray.mode = CANNON.Ray.CLOSEST;
    ray.skipBackfaces = true;
    ray.intersectBody(body, result);
    return result.hasHit ? new THREE.Vector3().copy(result.hitPointWorld) : center;
  }

  function nearest(point, radius = .12, palm = point, id, { palmProbe = false, assist = false } = {}) {
    let best, distance = Infinity;
    const physical = physicalHands.get(id ?? '');
    const from = physical ? new THREE.Vector3().copy(physical.body.position) : palm;
    for (const prop of props.values()) {
      const grab = prop.profile?.modules.GrabProfile;
      if (!prop.active || (prop.profile && !grab) || (prop.held && !otherHand(prop, id)) ||
          prop.soft?.held || !prop.object.visible) continue;
      const limit = assist ? grab?.assistRadiusM ?? radius : radius;
      if (limit <= 0) continue;
      const body = prop.body;
      const velocity = new THREE.Vector3().copy(body.velocity);
      if (physical?.sample) velocity.sub(physical.sample.linear);
      const anchor = new THREE.Vector3().copy(body.position);
      const future = assist ? closestCatchTime(anchor.clone().sub(point), velocity) : 0;
      const predicted = future ? point.clone().addScaledVector(velocity, -future) : point;
      if (Math.min(anchor.distanceToSquared(point), anchor.distanceToSquared(predicted)) >
          (body.boundingRadius + limit + .02) ** 2) continue;
      prop.grasp?.setPose(body.position, body.quaternion);
      const surface = prop.grasp?.distance ?? gripSurface(THREE, body);
      let gap = palmProbe ? surface(point) : Math.min(surface(point), surface(palm) + .015);
      if (future) gap = Math.min(gap, surface(predicted));
      if (gap >= distance || gap >= limit || !outsideDrawer(prop, point)) continue;
      const near = surfaceToward(body, point, anchor);
      if (prop.def.id === data.door.handle && !physical) {
        if (contacts.particle(from, near, new Set([prop.body])).distanceToSquared(near) > .028 ** 2) continue;
      } else if (!canReach(prop, from, near)) continue;
      // Also check the probe's real path. Prediction cannot select a prop on
      // the far side of a wall as it approaches.
      if (physical && !canReach(prop, point, near)) continue;
      best = prop;
      distance = gap;
    }
    return best;
  }

  function catchTarget(id, point, palm = point) {
    const target = nearest(point, .12, palm, id, { assist: true });
    const physical = physicalHands.get(id);
    if (physical && physical.catchTarget !== target) {
      physical.catchTarget = target;
      if (target && (physical.nextCatchPulse ?? 0) <= physical.time) {
        physical.nextCatchPulse = physical.time + .16;
        events.emit('catch', { id: target.def.id, objectId: target.def.id, hand: id, body: target.body, profile: target.profile });
      }
    }
    return target;
  }

  events.on('impact', impact => {
    for (const body of [impact.bodyA, impact.bodyB]) {
      if (!body?.userData?.hand) continue;
      const physical = physicalHands.get(body.userData.hand) ?? physicalHands.get('controller-' + body.userData.hand);
      if (!physical || (physical.nextImpact ?? 0) > physical.time) continue;
      physical.nextImpact = physical.time + .085;
      const target = impact.bodyA === body ? impact.bodyB : impact.bodyA;
      const profile = target.userData.profile;
      events.emit('hand-impact', { hand: physical.id, profile, ...impact,
        pulse: hapticPulse(profile, 'impact', Math.min(1.6, impact.normalSpeed / 2 + impact.impulse)) });
      if (physical.open && !hand.has(physical.id) && target.type === types.DYNAMIC && impact.normalSpeed >= .75)
        events.emit('slap', { hand: physical.id, body: target, profile, ...impact,
          objectId: target.userData.interactionId, material: target.material?.name });
    }
  });

  const consumeVisibilityChange = () => { const changed = visibilityChanged; visibilityChanged = false; return changed; };
  /** True when every dynamic body is asleep: stepping the world would change nothing. */
  function settled() {
    for (const body of world.bodies) if (body.type === CANNON.Body.DYNAMIC && !isSleeping(body)) return false;
    return true;
  }
  return { consumeVisibilityChange, settled, world, events, physicalHands, catchTarget, props, trays, fragments, hand, movedObjects, tick, grab, updateGrab, setGripMode, fixGrip, handOnObject, rayTarget, release, click, gripAt, nearest, recover, setPropActive, bumpProp, pushDoor, doorBlocks, setDoorAvailable, doorObject, playerObstacles, canReach, canReachPoint, hitCord, dropFrame, pressKey, tapKeyboard, doorMechanism, doorOpenFraction: () => doorMechanism.open(), wardrobeMechanisms, garmentBatches };
}
