import { Vec3 } from 'cannon-es';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { createDamageState } from './interaction/damage.mjs';
import { createHingeMechanism } from './interaction/mechanism-runtime.mjs';
import { projectOnArc, RAD } from './interaction/mechanisms.mjs';

export const LAPTOP_ID = 'Notebook dobrável';
export const LAPTOP_LID_ID = 'laptop-lid';
export const LAPTOP_BASE_SIZE = [.308, .026, .194];
export const LAPTOP_LID_SIZE = [.308, .017, .188];
export const LAPTOP_BASE_POSITION = [0.55, .867, -2.21];
export const LAPTOP_BASE_PIVOT = [0, .032, .091];
export const LAPTOP_LID_PIVOT = [0, 0, .091];
export const LAPTOP_LID_EDGE = [0, 0, -.094];
// Lid center offset from the hinge pivot in the base frame at value 0 (closed).
const LAPTOP_LID_LEVER = [0, 0, -LAPTOP_LID_PIVOT[2]];
// A closed clamshell is caught by its magnetic latch: the lid must be pulled
// past the detent to open, and pushing it below the catch angle re-latches it
// with a click (the audio bus plays the `lid-close` one-shot from the joint
// event). The gap between the two angles is the hysteresis that stops a lid
// resting on the catch from chattering open/closed.
export const LAPTOP_LATCH_DEG = 2;
export const LAPTOP_UNLATCH_DEG = 5;
const LAPTOP_LATCH_RAD = LAPTOP_LATCH_DEG * RAD;
const LAPTOP_UNLATCH_RAD = LAPTOP_UNLATCH_DEG * RAD;
// Below this angular speed the lid counts as "pushed shut" rather than still
// swinging, so the catch may re-engage.
const LAPTOP_LATCH_SPEED = .05;
// Tangential impact of the magnetic catch snapping shut. A slow, careful close
// still makes an audible click, and the impact resolver's resting-speed gate
// would otherwise swallow a lid that arrives with almost no speed.
const LAPTOP_CATCH_IMPULSE = .15;
// Lever arm from the hinge pivot to the front edge (the grab point), in metres.
// Radians of overshoot past the end stop at which a yank reaches full torque.

const screenSize = [.262, .155];
const keySize = [.018, .0035, .014];

export function addBedroomLaptop(THREE, parent, data, options = {}) {
  const base = new THREE.Group(), lid = new THREE.Group();
  base.name = LAPTOP_ID;
  lid.name = LAPTOP_LID_ID;
  const basePosition = options.position ?? LAPTOP_BASE_POSITION;
  const yaw = options.yaw ?? Math.PI;
  base.position.fromArray(basePosition);
  base.rotation.y = yaw;
  const lidOffset = new THREE.Vector3(...LAPTOP_BASE_PIVOT).sub(new THREE.Vector3(...LAPTOP_LID_PIVOT))
    .applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
  lid.position.copy(base.position).add(lidOffset);
  lid.rotation.y = yaw;
  parent.add(base, lid);

  const standard = (color, roughness = .59) => new THREE.MeshStandardMaterial({ color, roughness });
  const plastic = standard(0x673650), deck = standard(0x30252d), keysMaterial = standard(0xead8bf);
  const screenOff = new THREE.MeshBasicMaterial({ color: 0x201c27 });
  const screenOn = new THREE.MeshBasicMaterial({ color: 0x442c50 });
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = 360;
    canvas.height = 222;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#301d39';
    ctx.fillRect(0, 0, 360, 222);
    ctx.fillStyle = '#c77c93';
    ctx.fillRect(20, 20, 320, 8);
    ctx.fillStyle = '#f7efdf';
    ctx.font = 'bold 25px system-ui';
    ctx.fillText('Notas para o encontro', 26, 66);
    ctx.font = '18px system-ui';
    ctx.fillText('Levar as chaves.', 26, 113);
    ctx.fillText('Conferir o endereço no celular.', 26, 146);
    screenOn.map = new THREE.CanvasTexture(canvas);
    screenOn.map.colorSpace = THREE.SRGBColorSpace;
    screenOn.color.setHex(0xffffff);
  }

  function mesh(parent, geometry, material, position) {
    const object = new THREE.Mesh(geometry, material);
    object.position.fromArray(position);
    object.castShadow = object.receiveShadow = true;
    object.layers.enable(27);
    parent.add(object);
    return object;
  }
  const box = (parent, size, position, material, radius) =>
    mesh(parent, new RoundedBoxGeometry(...size, 2, radius), material, position);

  box(base, [.292, .018, .179], [0, -.004, 0], deck, .007);
  box(base, [.287, .009, .168], [0, .009, -.002], plastic, .005);
  const skirts = [];
  for (const side of [-1, 1]) {
    for (const depth of [-1, 1]) {
      skirts.push(box(base, [.03, .021, .091], [side * .137, -.001, depth * .047], plastic, .006));
    }
  }
  box(base, [.25, .021, .016], [0, -.001, -.087], plastic, .005);
  box(base, [.25, .022, .016], [0, -.001, .087], plastic, .005);
  box(base, [.231, .003, .083], [0, .014, .020], deck, .002);
  box(base, [.085, .003, .040], [0, .014, -.058], standard(0x4d797f), .002);
  const keyGeo = new THREE.BoxGeometry(...keySize);
  const keys = Array.from({ length: 40 }, (_, index) =>
    mesh(base, keyGeo, keysMaterial, [((index % 10) - 4.5) * .022, .017, Math.floor(index / 10) * .019 - .01]));
  const hingeBarrels = [-1, 1].map(side => box(base, [.047, .020, .018],
    [side * .107, .024, .089], standard(0x4a4248), .008));
  box(lid, LAPTOP_LID_SIZE, [0, 0, 0], plastic, .007);
  const lcd = mesh(lid, new THREE.PlaneGeometry(...screenSize).rotateZ(Math.PI).rotateX(Math.PI / 2),
    screenOff, [0, -.0099, 0]);
  const panel = box(lid, [.264, .002, .157], [0, -.0085, 0], deck, .001);
  panel.castShadow = false;

  for (const [id, size, object] of [[LAPTOP_ID, LAPTOP_BASE_SIZE, base], [LAPTOP_LID_ID, LAPTOP_LID_SIZE, lid]]) {
    data.props.push({ id, name: id === LAPTOP_LID_ID ? 'Tampa do notebook' : LAPTOP_ID, shapes: [{
      position: [0, 0, 0], rotation: [0, 0, 0, 1], size, friction: .6, bounce: .03
    }] });
  }
  // The asset is small, and loads asynchronously. Patterned procedural pieces
  // cover a cold cache or an asset load failure.
  let fractureAsset;
  if (typeof document !== 'undefined') new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
    .loadAsync('/assets/bedroom/laptop-fracture.glb').then(gltf => { fractureAsset = gltf.scene; }, () => {});
  base.userData.laptop = { base, lid, keys, skirts, plastic, hingeBarrels, lcd, panel, screenOff, screenOn,
    fractureAsset: () => fractureAsset };
  return [[LAPTOP_ID, base], [LAPTOP_LID_ID, lid]];
}

function crack(THREE, mesh, x, z, width, depth, y, color) {
  const points = [];
  const origin = new THREE.Vector3(x, y, z);
  for (let i = 0; i < 8; i++) {
    const angle = i * 2.39996;
    const limit = i % 3 === 0 ? .061 : .037;
    const arm = origin.clone().add(new THREE.Vector3(Math.cos(angle) * limit, 0, Math.sin(angle) * limit));
    arm.x = THREE.MathUtils.clamp(arm.x, -width / 2, width / 2);
    arm.z = THREE.MathUtils.clamp(arm.z, -depth / 2, depth / 2);
    const kink = origin.clone().lerp(arm, .62).add(new THREE.Vector3(.002, 0, -.002));
    points.push(origin, kink, kink, arm);
  }
  const line = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(points),
    new THREE.LineBasicMaterial({ color, transparent: true, opacity: .83 }));
  mesh.add(line);
  return line;
}

export function connectBedroomLaptop(THREE, { world, events, props, breakables, spawn, syncPose }) {
  const base = props.get(LAPTOP_ID), lid = props.get(LAPTOP_LID_ID);
  if (!base || !lid) return null;
  const visual = base.object.userData.laptop;
  const { MechanicalJoint, DamageProfile } = base.profile.modules;
  const state = createDamageState(DamageProfile);
  const limitsRad = (MechanicalJoint.limitsDeg ?? [0, 125]).map(degrees => degrees * RAD);
  const breakTorqueNm = MechanicalJoint.breakTorqueNm ?? 2.2;
  let screenCrack, lastJoint;
  let lastDirection = 'close';

  // The lid is B1's reusable hinge mechanism, with a moving pivot that follows
  // the base and a gravity hold (stiction) so it stays where the player leaves
  // it. `events` is left null: the laptop publishes its own `joint` events
  // (kind `lid`) below, with the payload the audio bus expects.
  const hinge = createHingeMechanism(world, {
    body: lid.body, objectId: LAPTOP_ID, joint: MechanicalJoint, events: null,
    baseBody: base.body,
    pivotLocal: LAPTOP_BASE_PIVOT,
    axisLocal: MechanicalJoint.axis ?? [1, 0, 0],
    leverLocal: LAPTOP_LID_LEVER,
    closedValue: 0,
    maxDriveTorque: 8,
    maxDriveSpeed: 6,
    holdTorque: .7
  });
  // The lid ships closed and caught; the joint profile is a friction hinge
  // (no knob bolt), so the catch is modelled here instead. Opening still
  // works exactly as before: the hand drive unlatches it past the detent.
  hinge.relatch();

  let driven = false;
  let driveTarget = 0;
  let driveTorque = 0;
  let tearOffLoad = 0;
  let stopSpeed = 0;
  let moment = null;
  // Tangential speed the lid had just before the catch arrested it. The audio
  // bus needs an impact speed for the closing thunk; the frame that reaches the
  // stop already carries velocity 0.
  let approachSpeed = 0;
  const LID_LEVER_ARM = LAPTOP_LID_PIVOT[2] + LAPTOP_LID_SIZE[2] / 2;

  function drive(localAnchor, target, maxForce) {
    if (hinge.detached) return;
    // Project the hand's target for the front edge onto the hinge arc, exactly
    // like the door/wardrobe handles (Alyx "project the hand onto the 1-DOF
    // path"). The lever arm turns the hand's force into the drive torque.
    const pivot = base.body.pointToWorldFrame(new Vec3(...LAPTOP_BASE_PIVOT));
    const axis = base.body.quaternion.vmult(new Vec3(...(MechanicalJoint.axis ?? [1, 0, 0])));
    const reference = base.body.quaternion.vmult(new Vec3(0, 0, -1));
    driveTarget = projectOnArc([target.x, target.y, target.z],
      [pivot.x, pivot.y, pivot.z], [axis.x, axis.y, axis.z],
      [reference.x, reference.y, reference.z]);
    const arm = new Vec3().copy(localAnchor).vsub(new Vec3(...LAPTOP_LID_PIVOT));
    driveTorque = Math.max(0, maxForce) * Math.hypot(arm.y, arm.z);
    driven = true;
    // A pull past the detent releases the catch; anything less is just the
    // closed lid resisting being nudged.
    if (hinge.latched && driveTarget > LAPTOP_UNLATCH_RAD) {
      hinge.unlatch();
      moment = 'unlatch';
    }
  }

  function beforeStep(dt) {
    if (!hinge.detached && !hinge.latched && hinge.velocity < 0) approachSpeed = -hinge.velocity;
    const result = hinge.step(dt, {
      target: driven ? Math.max(limitsRad[0], driveTarget) : null,
      maxDriveTorque: driven ? driveTorque : null
    });
    // The case carries closing pressure. The open stop loads the hinge by
    // the angular momentum it actually has to arrest.
    tearOffLoad = result.upperStopTorque ?? 0;
    stopSpeed = result.upperStopSpeed ?? 0;
    driven = false;
    // Pushed back through the catch: the magnet grabs the lid shut. Requiring
    // a near-zero closing speed keeps the lid from re-latching as it starts
    // to open from a standstill.
    if (!hinge.detached && !hinge.latched && hinge.value <= LAPTOP_LATCH_RAD &&
        hinge.velocity <= LAPTOP_LATCH_SPEED) {
      hinge.relatch();
      moment = 'latch';
    }
  }

  function afterStep() {
    if (!hinge.detached && tearOffLoad >= breakTorqueNm) {
      const point = base.body.pointToWorldFrame(new Vec3(...LAPTOP_BASE_PIVOT));
      damageLid('hinge', 1, {
        point, normalSpeed: stopSpeed * (LAPTOP_LID_PIVOT[2] + LAPTOP_LID_SIZE[2] / 2)
      });
    }
    if (hinge.detached && lastJoint?.detached) return;
    // The audio bus needs to know which way the lid was travelling at an end
    // stop: the frame that reaches 0° has its velocity already arrested, so a
    // remembered direction is what turns that frame into the closing thunk.
    const velocity = hinge.detached ? 0 : hinge.velocity;
    if (velocity > .02) lastDirection = 'open';
    else if (velocity < -.02) lastDirection = 'close';
    const point = base.body.pointToWorldFrame(new Vec3(...LAPTOP_BASE_PIVOT));
    const limitHit = hinge.state.limitHit && !hinge.detached;
    const nearClosed = hinge.value <= LAPTOP_LATCH_RAD * 2 && lastDirection === 'close';
    const detail = { objectId: LAPTOP_ID, kind: 'lid', value: hinge.value, latched: hinge.latched,
      moment, direction: lastDirection, limitHit, velocity,
      impulse: nearClosed ? Math.max(approachSpeed * LID_LEVER_ARM, LAPTOP_CATCH_IMPULSE) : 0,
      detached: hinge.detached, point, material: 'plastic' };
    if (!lastJoint || Math.abs(detail.value - lastJoint.value) > .002 ||
        Math.abs(detail.velocity - lastJoint.velocity) > .035 || detail.limitHit !== lastJoint.limitHit ||
        detail.latched !== lastJoint.latched || detail.detached !== lastJoint.detached || moment) {
      events.emit('joint', detail);
      lastJoint = { ...detail, moment: null };
    }
    moment = null;
    if (lastDirection === 'close' && hinge.latched) approachSpeed = 0;
  }

  function detachedPieces(name, parent, body, impact, offset = new THREE.Vector3(), maximum = Infinity) {
    const asset = visual.fractureAsset();
    const glass = name === 'screen';
    const fragments = asset?.children.filter(piece => piece.name.startsWith(name + '_')) ?? [];
    const material = glass ? new THREE.MeshStandardMaterial({ color: 0x7292a4, roughness: .27 })
      : visual.plastic;
    const count = glass ? 9 : 4;
    const pieces = fragments.length ? fragments.map(piece => piece.clone()) : Array.from({ length: count }, (_, i) => {
      const geometry = new THREE.CylinderGeometry(.014, .022, glass ? .003 : .009, 3);
      const piece = new THREE.Mesh(geometry, material);
      piece.position.set((i % 3 - 1) * (glass ? .084 : .011), -.01,
        (Math.floor(i / 3) - 1) * (glass ? .048 : .016));
      return piece;
    });
    pieces.sort((a, b) => {
      const distance = piece => body.pointToWorldFrame(new Vec3().copy(piece.position.clone().add(offset))).distanceTo(impact.point);
      return distance(a) - distance(b);
    });
    for (const piece of pieces.slice(0, maximum)) {
      piece.position.add(offset);
      piece.layers.enable(27);
      piece.castShadow = piece.receiveShadow = true;
      parent.add(piece);
      piece.geometry.computeBoundingBox();
      // The quantized GLB stores each shard's size in its node transform.
      const size = piece.geometry.boundingBox.getSize(new THREE.Vector3())
        .multiply(piece.getWorldScale(new THREE.Vector3())).toArray();
      spawn(piece, size, glass ? 'glass-shard' : 'keyboard-case-fragment', body, impact);
    }
  }

  function onStage({ component, stage, point }, impact, config) {
    const isLid = component === 'screen' || component === 'hinge';
    const prop = isLid ? lid : base;
    syncPose(prop.object, prop.body.position, prop.body.quaternion);
    const local = prop.body.pointToLocalFrame(new Vec3().copy(point));
    if (component === 'hinge') {
      hinge.setHoldTorque(.24);
      visual.hingeBarrels[local.x < 0 ? 0 : 1].rotation.z = .19;
      if (stage === 2) {
        hinge.detach();
        for (const trim of visual.hingeBarrels) trim.visible = false;
      }
    } else if (component === 'screen') {
      if (stage === 1) screenCrack = crack(THREE, lid.object,
        THREE.MathUtils.clamp(local.x, -.125, .125), THREE.MathUtils.clamp(local.z, -.073, .073),
        ...screenSize, -.0105, 0xd2e5ed);
      else {
        if (screenCrack) screenCrack.visible = false;
        visual.lcd.visible = false;
        detachedPieces('screen', lid.object, lid.body, impact, undefined, config.pieces || 12);
      }
    } else if (component === 'casing') {
      const skirt = visual.skirts[(local.x < 0 ? 0 : 2) + (local.z < 0 ? 0 : 1)];
      skirt.rotation.z = local.x < 0 ? .10 : -.10;
      if (stage === 2) {
        skirt.visible = false;
        detachedPieces('casing', base.object, base.body, impact, skirt.position, config.pieces || 5);
      }
    } else {
      const closest = visual.keys.filter(key => key.parent === base.object).sort((a, b) =>
        a.position.distanceToSquared(local) - b.position.distanceToSquared(local));
      for (const key of closest.slice(0, stage === 1 ? 1 : config.pieces || 8)) {
        spawn(key, keySize, 'keyboard-key-fragment', base.body, impact);
      }
    }
  }

  const shared = { profile: DamageProfile, state, objectId: LAPTOP_ID, onStage };
  breakables.register(base.body, { ...shared, select(local) {
    const keys = local.y > .007 && Math.abs(local.x) < .116 && local.z > -.021 && local.z < .062;
    return keys ? ['keyboard'] : ['casing'];
  } });
  const damageLid = breakables.register(lid.body, { ...shared, select(local) {
    const screenHit = local.y < -.002 && Math.abs(local.x) < .139 && Math.abs(local.z) < .082;
    return screenHit ? ['screen'] : local.z > .062 ? ['hinge'] : ['screen'];
  } });

  return {
    base, lid,
    get connected() { return !hinge.detached; },
    drive,
    tick(delta) {
      for (const key of visual.keys) {
        if (key.parent !== base.object || !key.userData.pressed) continue;
        key.userData.pressed = Math.max(0, key.userData.pressed - delta);
        key.position.y = .017 - key.userData.pressed / .10 * .0028;
      }
      visual.lcd.material = hinge.detached || hinge.value > .16 ? visual.screenOn : visual.screenOff;
    },
    pressKey(key) {
      if ((hinge.value < .32 && !hinge.detached) || !visual.keys.includes(key) || key.parent !== base.object ||
          key.userData.pressed) return false;
      key.userData.pressed = .10;
      key.position.y = .0142;
      events.emit('touch', { objectId: LAPTOP_ID, kind: 'key', material: 'plastic',
        point: key.getWorldPosition(new THREE.Vector3()) });
      return true;
    },
    tapKey(from, to) {
      const start = base.object.worldToLocal(from.clone());
      const end = base.object.worldToLocal(to.clone());
      if (start.y < .019 || end.y > .019 || end.y < -.016) return false;
      const point = start.lerp(end, (start.y - .019) / (start.y - end.y));
      const key = visual.keys.find(key => key.parent === base.object && Math.abs(point.x - key.position.x) < keySize[0] / 2 &&
        Math.abs(point.z - key.position.z) < keySize[2] / 2);
      return this.pressKey(key);
    },
    beforeStep,
    afterStep
  };
}
