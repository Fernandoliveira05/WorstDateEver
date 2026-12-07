import { BATCHED_SOURCE_LAYER } from '../../src/bedroom-prop-batching.mjs';
import { authoredGrip, objectGrip, palmSign, phoneGrip } from '../../src/grip-pose.mjs';
import { contactSurface, segmentClearance } from '../../src/interaction/finger-contact.mjs';
import { approachPoint } from '../../src/hand-grab.mjs';
import { HAND_JOINTS } from '../../src/hand-pose.mjs';

const sides = ['left', 'right'];
const views = [
  ['above', [.37, .60, -.81]],
  ['below', [-.47, -.39, -.75]],
  ['reverse', [.38, .27, .88]]
];

export async function captureBedroom(T, scene, game, { copyModel, snapshotHand, onProgress }) {
  const { assetId, bedroomCase: spec } = game.benchmark;
  const physics = game.scenePhysics;
  const prop = physics.props.get(spec.runtime);
  const result = { assetId, screenshots: [], untestable: [] };
  if (!prop) {
    result.untestable.push({ reason: 'The runtime has no grabbable prop for ' + spec.runtime });
    return result;
  }
  game.menu.close();
  await game.avatar.ready;
  game.avatar.setImmersive(true);
  scene.pause();
  scene.renderer.setAnimationLoop(null);
  const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(584, 464);
  renderer.toneMapping = T.ACESFilmicToneMapping;
  const studio = new T.Scene();
  studio.background = new T.Color(0x35273a);
  studio.add(new T.HemisphereLight(0xffead5, 0x9a8ea3, 2.3));
  const lamp = new T.DirectionalLight(0xffe4c7, 2.2);
  lamp.position.set(1, 3, -1);
  studio.add(lamp);

  const ray = new T.Raycaster();
  const camera = new T.PerspectiveCamera(34, 584 / 464, .01, 20);
  const eye = new T.PerspectiveCamera();
  const vec = values => new T.Vector3(...values);
  const position = body => new T.Vector3().copy(body.position);
  const rotation = body => new T.Quaternion().copy(body.quaternion);
  const localPoint = (body, coords) => vec(coords).applyQuaternion(rotation(body)).add(body.position);
  const mechanism = spec.runtime === 'laptop-lid' || prop.pull;
  const isPhone = spec.runtime === 'wde_51';
  const physicalProxy = !mechanism && !isPhone;
  const laptopBase = physics.props.get('Notebook dobrável');
  const laptopLid = physics.props.get('laptop-lid');
  const companion = prop === laptopBase ? laptopLid : prop === laptopLid ? laptopBase :
    prop.pull?.tray ?? prop.pull?.wardrobe ?? null;
  const cargo = (prop.profile?.modules.Container?.contents ?? []).map(id => physics.props.get(id)).filter(Boolean);
  const shotProps = [prop, ...cargo, ...(companion ? [companion] : [])];
  const rest = shotProps.map(item => ({
    item, position: position(item.body), rotation: rotation(item.body)
  }));
  function place(item, at, facing) {
    item.body.position.copy(at);
    item.body.quaternion.copy(facing);
    item.body.velocity.setZero();
    item.body.angularVelocity.setZero();
    item.body.aabbNeedsUpdate = true;
    item.object.position.copy(item.object.parent.worldToLocal(at.clone()));
    item.object.quaternion.copy(item.object.parent.getWorldQuaternion(new T.Quaternion()).invert().multiply(facing));
    item.object.updateWorldMatrix(true, true);
  }

  function setup() {
    const delta = mechanism ? vec([0, 0, 0]) : vec([-.6, 1.35, .30]).sub(rest[0].position);
    for (const entry of rest) place(entry.item, entry.position.clone().add(delta), entry.rotation);
    if (prop.liquid) physics.tick(.0001);
    eye.position.copy(position(prop.body)).add(vec([0, .58, -.72]));
    eye.lookAt(position(prop.body));
    eye.updateMatrixWorld(true);
  }

  function acquire(side, mode) {
    const id = mode === 'controller' ? 'controller-' + side : side;
    const index = sides.indexOf(side);
    const desired = Array.isArray(spec.zone) ? spec.zone[index] : spec.zone;
    const zone = prop.def.gripZones?.find(item => item.zone_id === desired);
    const normal = zone ? vec(zone.local_normal).applyQuaternion(rotation(prop.body)).normalize() :
      prop.pull?.tray ? prop.pull.axis.clone() : vec([0, 0, -1]).applyQuaternion(rotation(prop.body));
    const contact = zone ? localPoint(prop.body, zone.local_position_m) : position(prop.body);
    if (!zone && prop.pull) {
      ray.set(contact.clone().addScaledVector(normal, .35), normal.clone().negate());
      const hit = ray.intersectObject(prop.object, true)[0];
      if (hit) contact.copy(hit.point);
    }
    const forward = vec([index === 0 ? -.15 : .15, .13, -1]);
    const back = forward.clone().projectOnPlane(normal);
    if (back.lengthSq() < .05) back.set(0, 1, 0).projectOnPlane(normal);
    back.normalize();
    const y = normal.clone().multiplyScalar(-palmSign(side));
    const basis = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(
      y.clone().cross(back), y, back));
    const palm = contact.clone().addScaledVector(normal, .035);
    const tracked = mode === 'tracked';
    const from = tracked ? approachPoint(palm, basis, side) : palm;
    const fallback = prop.pull?.tray ? 'drawer' : 'handle';
    const expected = (zone && authoredGrip(T, prop.body, prop.def.gripZones,
      contact, from, basis, side, Boolean(prop.held))) || objectGrip(T, prop.body, fallback, contact, basis, side);
    const wrist = isPhone ? eye.position.clone().add(vec([index === 0 ? -.16 : .16, -.32, .36])) :
      expected.position.clone().applyQuaternion(rotation(prop.body)).add(prop.body.position);
    const orientation = isPhone ? new T.Quaternion() : rotation(prop.body).multiply(expected.orientation);
    if (physicalProxy) {
      const physical = physics.physicalHands.setPose(id, wrist, orientation, 0, wrist, { open: false });
      if (!physical) return { id, error: 'Physical hand could not enter the grip pose' };
    }
    const accepted = physics.grab(id, palm, basis, prop, { contact, from, wrist: tracked ? wrist : null });
    if (!accepted) return { id, error: 'scenePhysics.grab rejected the contact' };
    const hold = physics.hand.get(id);
    if (desired && hold.grip.zone !== desired)
      return { id, error: 'Expected ' + desired + ', selected ' + (hold.grip.zone ?? 'fallback') };
    return { id, contact, palm, position: wrist, orientation, inputOrientation: basis, tracked: tracked ? {} : null };
  }

  function poseHands(samples) {
    const poses = {};
    for (const [side, sample] of Object.entries(samples)) {
      if (isPhone && !sample.error) {
        const fixed = phoneGrip(T, sample.position, sample.orientation, side, eye.position, undefined, position(prop.body));
        place(prop, fixed.position, fixed.orientation);
        physics.fixGrip(sample.id, fixed.position, fixed.orientation, fixed.basis);
      }
      const pose = sample.error ? null : physics.handOnObject(sample.id, { ...sample, squeeze: 1 });
      if (pose?.heldBody && pose.tracked && pose.preset) pose.tracked = null;
      if (pose) poses[side] = pose;
    }
    game.avatar.tick(eye, poses, .016);
    return poses;
  }

  async function save(name, state, mode, primary, samples, poses, direction, jointAngle) {
    for (const { object } of shotProps) object.updateWorldMatrix(true, true);
    const copyAtWorld = object => {
      const copy = copyModel(object);
      // The studio has no bedroom batches, so draw their cloned sources directly.
      copy.traverse(node => {
        if (node.isMesh && node.layers.isEnabled(BATCHED_SOURCE_LAYER)) node.layers.enable(0);
      });
      copy.matrixAutoUpdate = false;
      copy.matrix.copy(object.matrixWorld);
      studio.add(copy);
      return copy;
    };
    const models = state === 'free' ? [] : spec.runtime === 'wde_36' ? [copyAtWorld(physics.doorObject)] :
      shotProps.filter(item => item === companion ||
        !companion?.object.getObjectById(item.object.id)).map(({ object }) => copyAtWorld(object));
    const hands = [];
    const joints = {};
    game.avatar.handRig.traverse(node => {
      const side = node.name.replace(/_end$/i, '').endsWith('L') ? 'left' : 'right';
      if (!poses[side]) return;
      if (node.name === 'First-person hand ' + (side === 'left' ? 'L' : 'R') && node.visible) {
        const hand = snapshotHand(T, node);
        studio.add(hand);
        hands.push(hand);
      }
      if ((node.isBone || /_end$/i.test(node.name)) && /^(Wrist|Thumb|Index|Middle|Ring|Pinky)/.test(node.name) &&
          !node.name.startsWith('Wrist_')) joints[node.name] = {
        position: node.getWorldPosition(new T.Vector3()).toArray(),
        rotation: node.getWorldQuaternion(new T.Quaternion()).toArray()
      };
    });
    const contacts = Object.values(samples).flatMap(sample => {
      const grip = physics.hand.get(sample.id)?.grip;
      return grip ? [grip.anchor.clone().applyQuaternion(rotation(prop.body)).add(prop.body.position)] : [];
    });
    const bounds = new T.Box3();
    if (state !== 'free') bounds.setFromObject(prop.object, true);
    const center = new T.Vector3();
    if (hands.length && bounds.getSize(new T.Vector3()).length() > .54) {
      // Frame the grasp on tall objects while keeping both hands in view.
      bounds.makeEmpty();
      for (const contact of contacts) bounds.expandByPoint(contact);
      if (!bounds.isEmpty()) bounds.expandByScalar(.075);
    }
    for (const hand of hands) bounds.union(hand.geometry.boundingBox);
    if (!bounds.isEmpty()) bounds.getCenter(center);
    const size = bounds.getSize(new T.Vector3()).length();
    if (hands.length !== Object.keys(poses).length) throw new Error('A posed hand was absent from the render');
    const facing = vec(direction).applyQuaternion(rotation(prop.body)).normalize();
    camera.position.copy(center).addScaledVector(facing, Math.max(.33, size * 1.38));
    camera.lookAt(center);
    renderer.render(studio, camera);
    const image = renderer.domElement.toDataURL('image/png').split(',')[1];
    studio.remove(...models, ...hands);
    for (const mesh of hands) mesh.geometry.dispose();
    const holds = Object.fromEntries(Object.entries(samples).map(([side, sample]) => {
      const hold = physics.hand.get(sample.id);
      const grip = hold?.grip.contactGrip;
      const suffix = side === 'left' ? 'L' : 'R';
      const jointPoint = name => joints[name + suffix] ?? joints[name + suffix + '_end'];
      const gaps = {};
      if (grip) {
        const surface = contactSurface(T, [prop.body, ...grip.obstacles]);
        const clearance = segmentClearance(T, surface);
        for (const digit of ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky']) {
          let minimum = Infinity;
          for (let i = 2; i <= (digit === 'Thumb' ? 3 : 4); i++) {
            const joint = jointPoint(digit + i);
            const end = joints[digit + i + suffix + '_end'] ?? jointPoint(digit + (i + 1));
            if (!joint || !end) continue;
            const origin = vec(joint.position);
            minimum = Math.min(minimum, clearance(origin, vec(end.position).sub(origin)));
          }
          gaps[digit] = Number.isFinite(minimum) ? minimum : null;
        }
      }
      return [side, hold ? {
        ...(grip ? { phalanx_centerline_clearance_m: gaps } : {}),
        zone: hold.grip.zone ?? null, profile: hold.grip.profile, support: Boolean(hold.support),
        anchor_body_m: hold.grip.anchor.toArray(), contact_world_m: sample.contact?.toArray(),
        wrist_world_m: poses[side]?.position.toArray(), wrist_rotation: poses[side]?.orientation.toArray()
      } : { error: sample.error }];
    }));
    const response = await fetch('/__asset_qa/capture?asset=' + assetId + '&name=' + name, {
      method: 'POST', body: JSON.stringify({ image, metadata: {
        engine: 'A-Frame / Three.js r' + T.REVISION, renderer: 'WebGL', scene: 'bedroom runtime bench',
        lighting: 'neutral bench', units: 'meters', input_mode: 'synthetic-' + mode,
        physical_hand_proxy: physicalProxy, view_direction_body: direction,
        camera_position: camera.position.toArray(), camera_orientation: camera.quaternion.toArray(), camera_fov: camera.fov,
        runtime_id: spec.runtime, state, primary, joint_angle_rad: jointAngle, fill_l: prop.liquid?.fillL,
        object_pose: { position: position(prop.body).toArray(), rotation: rotation(prop.body).toArray() },
        holds, hand_joints_world: joints
      } })
    });
    if (!response.ok) throw new Error(await response.text());
    result.screenshots.push(name + '.png');
    onProgress({ assetId, captures: result.screenshots.length });
  }

  try {
    if (spec.singleHand) {
      const side = 'right';
      setup();
      const position = eye.position.clone().add(vec([.17, -.26, .39]));
      const orientation = new T.Quaternion().setFromEuler(new T.Euler(.20, Math.PI - .40, -.14));
      const free = { position, orientation, fingerCurls: [.08, .10, .20, .25, .36] };
      // Build a synthetic XR sample from the same rig's open pose. The free
      // tracked capture then runs through native-joint retargeting and physics.
      game.avatar.tick(eye, { right: free }, .016);
      const names = {
        wrist: 'Wrist', thumb: 'Thumb', index: 'Index', middle: 'Middle', ring: 'Ring', pinky: 'Pinky'
      };
      const worldMatrices = HAND_JOINTS.map(joint => {
        const [digit, ...part] = joint.replace('-finger-', '-').split('-');
        const order = digit === 'thumb' ? ['metacarpal', 'phalanx-proximal', 'phalanx-distal'] :
          ['metacarpal', 'phalanx-proximal', 'phalanx-intermediate', 'phalanx-distal'];
        const end = part[0] === 'tip';
        const index = end ? order.length : order.indexOf(part.join('-')) + 1;
        const name = names[digit] + (digit === 'wrist' ? '' : index) + 'R' + (end ? '_end' : '');
        const bone = game.avatar.handRig.getObjectByName(name);
        if (!bone) throw new Error('Missing avatar joint ' + name);
        return bone.matrixWorld.clone();
      });
      const tracked = { name: side, active: true, worldMatrices, wristPosition: position, wristWorld: worldMatrices[0] };
      if (!physics.physicalHands.setPose(side, position, orientation, 0, position))
        throw new Error('Physical hand could not enter the free pose');
      const pose = physics.handOnObject(side, { position, orientation, tracked });
      game.avatar.tick(eye, { right: pose }, .016);
      await save('tracked_right_free', 'free', 'tracked', side, {}, { right: pose }, views[0][1]);
      physics.physicalHands.clear();
      for (const mode of ['tracked', 'controller']) {
        setup();
        const sample = acquire(side, mode);
        if (sample.error) throw new Error(sample.error);
        const samples = { right: sample };
        await save(mode + '_right_held', 'held', mode, side, samples, poseHands(samples), views[0][1]);
        physics.release(sample.id, false);
        physics.physicalHands.clear();
      }
      return result;
    }
    let jointAngle = 0;
    physics.events.on('joint', event => {
      if (event.objectId === 'Notebook dobrável' && event.kind === 'lid') jointAngle = event.value;
    });
    for (const mode of ['controller', 'tracked']) {
      for (const primary of sides) {
        setup();
        const other = primary === 'left' ? 'right' : 'left';
        const samples = { [primary]: acquire(primary, mode) };
        if (spec.twoHands) samples[other] = acquire(other, mode);
        for (const [side, sample] of Object.entries(samples))
          if (sample.error) result.untestable.push({ mode, primary, side, reason: sample.error });
        const shoot = async state => {
          const poses = poseHands(samples);
          const angles = prop.pull?.wardrobe ? [
            ['above', [.47, .41, .78]], ['below', [-.42, -.33, .85]],
            ['other-side', [primary === 'right' ? .86 : -.78, .18, .58]]
          ] : spec.runtime === 'wde_36' ? [
            ...views.slice(0, 2), ['other-side', [-.88, .13, -.46]]
          ] : prop.pull?.tray ? [
            ...views.slice(0, 2), ['other-side', [-.83, .29, -.48]]
          ] : spec.runtime === 'laundry-basket' ? [
            views[0], ['inside', [-.67, .57, -.52]], views[2]
          ] : views;
          for (const [view, angle] of angles) {
            await save([mode, primary, state, view].join('_'), state, mode, primary, samples, poses, angle,
              prop === laptopLid ? jointAngle : undefined);
          }
        };
        jointAngle = 0;
        await shoot(prop === laptopLid ? 'closed' : 'held');
        if (prop === laptopLid && !samples[primary].error) {
          const sample = samples[primary];
          // Move the grab target through a 1.1 radian arc. The hinge, base
          // collision, stops and screen state are all updated by the game.
          const initial = rotation(prop.body);
          const pivot = localPoint(prop.body, [0, 0, .091]);
          const offset = sample.palm.clone().sub(pivot);
          for (let i = 0; i < 150; i++) {
            const angle = Math.min(1.1, i * .01);
            const swing = new T.Quaternion().setFromAxisAngle(vec([1, 0, 0]).applyQuaternion(initial), angle);
            const target = offset.clone().applyQuaternion(swing).add(pivot);
            physics.updateGrab(sample.id, target, swing.multiply(sample.inputOrientation));
            physics.tick(1 / 120);
          }
          sample.position = sample.position.clone().sub(pivot)
            .applyAxisAngle(vec([1, 0, 0]).applyQuaternion(initial), 1.1).add(pivot);
          await shoot('open');
          if (jointAngle < .8) result.untestable.push({ mode, primary, reason: 'Lid reached only ' + jointAngle + ' rad' });
        }
        for (const sample of Object.values(samples)) physics.release(sample.id, false);
        physics.physicalHands.clear();
      }
    }
    return result;
  } finally {
    for (const side of sides) {
      physics.release(side, false);
      physics.release('controller-' + side, false);
    }
    physics.physicalHands.clear();
    game.avatar.setImmersive(false);
    renderer.dispose();
  }
}
