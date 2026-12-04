// Page-side helpers shared by the runtime game QA scenarios.
//
// `installPageApi` is evaluated once in the page; it publishes `window.__qa`
// with the live bedroom physics, a deterministic simulation clock, a typed
// event log, liquid-surface reads, synthetic physical hands and small helpers
// for support surfaces/walls. Scenario expressions then run entirely in the
// page and return plain JSON.

export const installPageApi = String.raw`
(() => {
  if (window.__qa) return true;
  const scene = document.querySelector('a-scene');
  const bedroom = scene.components['wde-bedroom'].bedroom;
  const physics = bedroom.scenePhysics;
  const THREE = window.AFRAME.THREE;
  const firstBody = physics.props.values().next().value.body;
  const CV = firstBody.position.constructor;
  const CQ = firstBody.quaternion.constructor;
  const camera = scene.camera;
  const cameraEl = document.getElementById('camera');
  cameraEl.setAttribute('look-controls', 'enabled', false);
  cameraEl.setAttribute('wasd-controls', 'enabled', false);
  bedroom.menu.close();
  const log = [];
  const consoleErrors = [];
  const watched = ['grab', 'release', 'throw', 'impact', 'strain', 'drop', 'catch',
    'damage', 'break', 'liquid', 'swallow', 'empty', 'slap', 'hand-impact',
    'joint', 'latch', 'door', 'door-locked', 'break-start'];
  const pick = payload => {
    const out = {};
    for (const key of ['id', 'objectId', 'hand', 'hands', 'reason', 'kind', 'amount', 'rate', 'fill',
      'seconds', 'impact', 'normalSpeed', 'material', 'component', 'stage', 'zone', 'velocity', 'value']) {
      const value = payload?.[key];
      if (value !== undefined && (typeof value !== 'object' || Array.isArray(value))) out[key] = value;
    }
    return out;
  };
  const canonVec = v => new CV(v.x, v.y, v.z);
  const bodyAabb = body => {
    body.aabbNeedsUpdate = true;
    if (body.updateAABB) body.updateAABB();
    else body.computeAABB();
    return body.aabb;
  };
  const staticBoxes = () => {
    const out = [];
    for (const body of physics.world.bodies) {
      if (body.type !== 2) continue;
      for (let i = 0; i < body.shapes.length; i++) {
        const shape = body.shapes[i];
        const half = shape.halfExtents;
        if (!half) continue;
        const offset = body.quaternion.vmult(body.shapeOffsets[i]);
        const center = body.position.vadd(offset);
        const orient = body.quaternion.mult(body.shapeOrientations[i]);
        const ax = orient.vmult(new CV(half.x, 0, 0));
        const ay = orient.vmult(new CV(0, half.y, 0));
        const az = orient.vmult(new CV(0, 0, half.z));
        out.push({
          body, shape,
          center: new THREE.Vector3(center.x, center.y, center.z),
          half: new THREE.Vector3(half.x, half.y, half.z),
          extent: new THREE.Vector3(
            Math.abs(ax.x) + Math.abs(ay.x) + Math.abs(az.x),
            Math.abs(ax.y) + Math.abs(ay.y) + Math.abs(az.y),
            Math.abs(ax.z) + Math.abs(ay.z) + Math.abs(az.z))
        });
      }
    }
    return out;
  };
  const palmSign = side => side === 'left' ? -1 : 1;
  const readVec = value => new THREE.Vector3(value?.[0] ?? 0, value?.[1] ?? 0, value?.[2] ?? 0);

  const qa = {
    scene, bedroom, physics, THREE, camera,
    time: 0, log, consoleErrors, hands: {},
    v3: (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z),
    cv: (x = 0, y = 0, z = 0) => new CV(x, y, z),
    cq: (x = 0, y = 0, z = 0, w = 1) => new CQ(x, y, z, w),
    prop: id => physics.props.get(id),
    hold: id => physics.hand.get(id),
    clearLog() { log.length = 0; },
    events(name) { return log.filter(entry => !name || entry.name === name); },
    mouth() {
      const eye = camera.getWorldPosition(new THREE.Vector3());
      const rotation = camera.getWorldQuaternion(new THREE.Quaternion());
      return new THREE.Vector3(0, -.094, -.083).applyQuaternion(rotation).add(eye);
    },
    tick(frames = 1, mouth = null, dt = 1 / 72) {
      for (let i = 0; i < frames; i++) {
        physics.tick(dt, mouth);
        qa.time += dt;
      }
      return qa.time;
    },
    bodyPose(propOrBody) {
      const body = propOrBody.body ?? propOrBody;
      return {
        p: new THREE.Vector3(body.position.x, body.position.y, body.position.z),
        q: new THREE.Quaternion(body.quaternion.x, body.quaternion.y, body.quaternion.z, body.quaternion.w),
        v: new THREE.Vector3(body.velocity.x, body.velocity.y, body.velocity.z),
        w: new THREE.Vector3(body.angularVelocity.x, body.angularVelocity.y, body.angularVelocity.z)
      };
    },
    /** Mouse/ray grab with the object's current pose as the grip frame. */
    grabMouse(id, prop, options = {}) {
      const pose = qa.bodyPose(prop);
      return physics.grab(id, pose.p.clone(), pose.q.clone(), prop, options);
    },
    /** Move a mouse-held prop so its body lands on bodyPosition with orientation. */
    aimMouse(id, bodyPosition, orientation) {
      const held = physics.hand.get(id);
      if (!held) return false;
      const offset = held.offset.clone().applyQuaternion(orientation);
      physics.updateGrab(id, bodyPosition.clone().sub(offset), orientation);
      return true;
    },
    place(prop, position, quaternion = null) {
      const body = prop.body;
      body.position.set(position.x, position.y, position.z);
      if (quaternion) body.quaternion.set(quaternion.x, quaternion.y, quaternion.z, quaternion.w);
      body.velocity.setZero();
      body.angularVelocity.setZero();
      body.wakeUp();
      body.aabbNeedsUpdate = true;
    },
    /** World-space liquid-surface plane read from the shader uniforms. */
    liquidSurface(prop) {
      let result = null;
      prop.object.traverse(mesh => {
        if (result || !mesh.isMesh) return;
        const material = mesh.material;
        const source = material && material.onBeforeCompile && material.onBeforeCompile.toString();
        if (!source || !source.includes('liquidCenter')) return;
        const shader = { uniforms: {}, vertexShader: '#include <begin_vertex>', fragmentShader: '#include <color_fragment>' };
        material.onBeforeCompile(shader);
        result = {
          center: shader.uniforms.liquidCenter.value.clone(),
          normal: shader.uniforms.liquidNormal.value.clone(),
          offset: shader.uniforms.liquidOffset.value
        };
      });
      return result;
    },
    near(center, radius, exclude = new Set()) {
      const out = [];
      for (const [id, prop] of physics.props) {
        if (exclude.has(id) || !prop.active) continue;
        const body = prop.body;
        const dx = body.position.x - center.x, dy = body.position.y - center.y, dz = body.position.z - center.z;
        if (dx * dx + dy * dy + dz * dz <= radius * radius) out.push({ id, prop, distance: Math.sqrt(dx * dx + dy * dy + dz * dz) });
      }
      return out;
    },
    maxSpeed(exclude = new Set()) {
      let best = { id: null, speed: 0 };
      for (const [id, prop] of physics.props) {
        if (exclude.has(id) || !prop.active) continue;
        const speed = prop.body.velocity.length();
        if (speed > best.speed) best = { id, speed };
      }
      return best;
    },
    fragmentCount() { return physics.fragments.length; },
    fragmentMaxSpeed() { return Math.max(0, ...physics.fragments.map(part => part.body.velocity.length())); },
    settle(maxFrames = 240) {
      for (let i = 0; i < maxFrames; i++) {
        qa.tick(1);
        if (qa.maxSpeed().speed < .02) return i;
      }
      return maxFrames;
    },
    /** Top of the highest static surface directly under the body's centre. */
    supportTop(propOrBody) {
      const body = propOrBody.body ?? propOrBody;
      const aabb = bodyAabb(body);
      const bottom = aabb.lowerBound.y;
      const center = body.position;
      let best = null;
      for (const box of staticBoxes()) {
        if (Math.abs(center.x - box.center.x) > box.extent.x + .01 ||
            Math.abs(center.z - box.center.z) > box.extent.z + .01) continue;
        const top = box.center.y + box.extent.y;
        const under = box.center.y - box.extent.y;
        if (top < bottom - .08 || under > bottom + .02) continue;
        if (best === null || top > best) best = top;
      }
      return best;
    },
    /** Static boxes large enough to be a wall, sorted by vertical area. */
    walls() {
      return staticBoxes().filter(box => box.half.y > .8 && (box.extent.x > .8 || box.extent.z > .8))
        .map(box => ({
          center: box.center, extent: box.extent,
          normalX: box.extent.x < box.extent.z ? 1 : 0,
          area: 4 * (box.extent.x > box.extent.z ? box.extent.x : box.extent.z) * box.extent.y
        }))
        .sort((a, b) => b.area - a.area);
    },
    /** Authored grip pose for one zone (matches grip-pose.mjs maths). */
    gripPose(prop, side = 'right', options = {}) {
      const zones = (prop.def.gripZones ?? []).filter(zone =>
        zone[side + '_hand_allowed'] !== false && zone.two_hand_role !== 'none' &&
        (!options.secondary || ['either', 'secondary'].includes(zone.two_hand_role)));
      if (!zones.length) return null;
      let zone = options.zoneId ? zones.find(entry => entry.zone_id === options.zoneId) : null;
      if (!zone && options.zoneIndex !== undefined) zone = zones[options.zoneIndex];
      if (!zone) {
        const near = options.near ? new THREE.Vector3(...options.near) : null;
        let best = Infinity;
        for (const entry of zones) {
          const anchor = readVec(entry.local_position_m);
          const distance = near ? anchor.distanceToSquared(near) : 0;
          if (distance < best) { best = distance; zone = entry; }
        }
      }
      if (!zone) return null;
      const bodyQ = new THREE.Quaternion(prop.body.quaternion.x, prop.body.quaternion.y,
        prop.body.quaternion.z, prop.body.quaternion.w);
      const bodyP = new THREE.Vector3(prop.body.position.x, prop.body.position.y, prop.body.position.z);
      const anchorL = readVec(zone.local_position_m);
      const localNormal = readVec(zone.local_normal).normalize();
      const tangent = readVec(zone.local_tangent).projectOnPlane(localNormal).normalize();
      const outward = zone.local_palm_normal ? readVec(zone.local_palm_normal).normalize() : localNormal.clone();
      let backward = tangent.clone();
      if (zone.finger_pose === 'handle_hook') backward.crossVectors(localNormal, tangent).normalize();
      if (zone.local_wrist_direction) backward.set(...zone.local_wrist_direction).projectOnPlane(outward).normalize();
      else backward.projectOnPlane(outward).normalize();
      if (backward.lengthSq() < .5) backward.set(0, 1, 0).projectOnPlane(outward).normalize();
      const palmar = outward.clone().multiplyScalar(-palmSign(side));
      const thumb = palmar.clone().cross(backward);
      if (zone.thumb_up && thumb.y < 0) { thumb.negate(); backward.negate(); }
      const orientationL = new THREE.Quaternion().setFromRotationMatrix(
        new THREE.Matrix4().makeBasis(thumb, palmar, backward));
      const clearance = zone.clearance_m ?? (zone.finger_pose === 'handle_hook' ? .060 : .052);
      const reach = zone.reach_m ?? (zone.finger_pose === 'handle_hook' ? .120 : .112);
      const lateral = zone.lateral_m ?? 0;
      const gripPositionL = anchorL.clone().addScaledVector(backward, reach)
        .addScaledVector(outward, clearance).addScaledVector(thumb, lateral);
      return {
        zone,
        contact: anchorL.clone().applyQuaternion(bodyQ).add(bodyP),
        normal: localNormal.clone().applyQuaternion(bodyQ),
        wrist: gripPositionL.clone().applyQuaternion(bodyQ).add(bodyP),
        orientation: bodyQ.clone().multiply(orientationL)
      };
    },
    physicalHand(id) { return physics.physicalHands.get(id); },
    /** Put a physical hand at a tracked pose and keep its age alive. */
    setHand(id, position, orientation, options = {}) {
      const hand = physics.physicalHands.setPose(id, position, orientation, qa.time,
        options.origin ?? position, { open: options.open ?? true });
      return Boolean(hand);
    },
    /** Grab a prop (or id) with a physical hand at an authored grip zone. */
    grabHand(id, propOrId, options = {}) {
      const prop = typeof propOrId === 'string' ? physics.props.get(propOrId) : propOrId;
      if (!prop) return { ok: false, error: 'unknown prop' };
      const side = id.endsWith('left') ? 'left' : 'right';
      const pose = qa.gripPose(prop, side, options);
      if (!pose) return { ok: false, error: 'no grip zone' };
      if (!qa.setHand(id, pose.wrist, pose.orientation, { open: false })) {
        return { ok: false, error: 'physical hand could not enter the grip pose' };
      }
      const from = pose.contact.clone().addScaledVector(pose.normal, .09);
      const ok = physics.grab(id, pose.contact, pose.orientation, prop,
        { contact: pose.contact, from, wrist: pose.wrist, remote: options.remote ?? false });
      if (!ok) return { ok: false, error: 'scenePhysics.grab rejected the contact', zone: pose.zone.zone_id };
      const offset = pose.contact.clone().sub(pose.wrist)
        .applyQuaternion(pose.orientation.clone().invert());
      qa.hands[id] = { prop, offset, wrist: pose.wrist.clone(), orientation: pose.orientation.clone(),
        contact: pose.contact.clone(), zone: pose.zone.zone_id };
      return { ok: true, zone: pose.zone.zone_id, contact: pose.contact.toArray(),
        wrist: pose.wrist.toArray() };
    },
    /** Move a grabbing hand to a new wrist pose, keeping the hand-local contact. */
    moveHand(id, wrist, orientation, options = {}) {
      const held = qa.hands[id];
      if (!held || !physics.hand.has(id)) return false;
      const target = wrist.clone().add(held.offset.clone().applyQuaternion(orientation));
      if (!qa.setHand(id, wrist, orientation, options)) return false;
      physics.updateGrab(id, target, orientation);
      held.wrist.copy(wrist);
      held.orientation.copy(orientation);
      held.contact.copy(target);
      return true;
    },
    /** Move the hand so its grip contact lands on the given point. */
    moveHandContact(id, contact, orientation, options = {}) {
      const held = qa.hands[id];
      if (!held) return false;
      const wrist = contact.clone().sub(held.offset.clone().applyQuaternion(orientation));
      return qa.moveHand(id, wrist, orientation, options);
    },
    releaseHand(id, throwObject = true, reason) {
      const ok = physics.release(id, throwObject, reason ?? (throwObject ? 'input' : 'cancel'));
      delete qa.hands[id];
      return ok;
    },
    /** World-space velocity of the tracked hand used for throws. */
    handVelocity(id) {
      const hand = physics.physicalHands.get(id);
      return hand?.sample?.linear ? new THREE.Vector3().copy(hand.sample.linear) : null;
    },
    frames: [],
    /** Pose the rendered hands and capture this checkpoint from a world-space eye. */
    capture(eye, target, { hands = [], mouseProp, mouseZone } = {}) {
      camera.position.copy(camera.parent.worldToLocal(eye.clone()));
      camera.lookAt(target);
      camera.updateMatrixWorld(true);
      const poses = {};
      for (const id of hands) {
        const physical = qa.physicalHand(id);
        if (!physical) continue;
        poses[id] = physics.handOnObject(id, {
          position: new THREE.Vector3().copy(physical.body.position),
          orientation: new THREE.Quaternion().copy(physical.body.quaternion),
          squeeze: physics.hand.has(id) ? 1 : 0
        });
      }
      if (mouseProp && qa.hold('mouse')) {
        // The mouse has no wrist sample. Illustrate the hold at an authored
        // zone without adding a collider or changing the measured simulation.
        const grip = qa.gripPose(mouseProp, 'right', { zoneId: mouseZone });
        if (grip) poses.right = { position: grip.wrist, orientation: grip.orientation,
          heldBody: mouseProp.body, preset: grip.zone.finger_pose, squeeze: 1 };
      }
      bedroom.avatar.tick(camera, poses, 0, true);
      bedroom.root.updateWorldMatrix(true, true);
      bedroom.containerHiding.update();
      bedroom.propBatches?.update();
      // Render synchronously before advancing physics past this checkpoint.
      scene.renderer.render(scene.object3D, camera);
      qa.frames.push(scene.renderer.domElement.toDataURL('image/png').split(',')[1]);
    },
    /** Distance from a point to the nearest static box surface (negative inside). */
    wallDistance(point, wall) {
      const dx = Math.abs(point.x - wall.center.x) - wall.extent.x;
      const dy = Math.abs(point.y - wall.center.y) - wall.extent.y;
      const dz = Math.abs(point.z - wall.center.z) - wall.extent.z;
      return Math.max(dx, dy, dz);
    }
  };
  for (const name of watched) {
    physics.events.on(name, payload => log.push({ name, time: qa.time, ...pick(payload) }));
  }
  window.__qa = qa;
  return true;
})()
`;

export const pageErrors = 'window.__qa ? window.__qa.consoleErrors : []';
