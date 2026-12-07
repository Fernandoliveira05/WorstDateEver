// Page-side helpers shared by the runtime QA scenarios in this folder.
//
// `installPageApi` is evaluated once in the page and publishes `window.__qa`
// with the live bedroom physics, a manual simulation clock, a typed event log
// and helpers for posing bodies, reading the liquid shader uniforms and
// seeding neighbours. Scenario expressions run entirely in the page and
// return plain JSON.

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
  const log = [];
  const watched = ['grab', 'release', 'throw', 'impact', 'strain', 'drop', 'catch',
    'damage', 'break', 'liquid', 'swallow', 'empty'];
  const pick = payload => {
    const out = {};
    for (const key of ['id', 'objectId', 'hand', 'hands', 'reason', 'kind', 'amount', 'rate', 'fill',
      'seconds', 'impact', 'normalSpeed', 'material', 'component', 'stage']) {
      const value = payload?.[key];
      if (value !== undefined && (typeof value !== 'object' || Array.isArray(value))) out[key] = value;
    }
    return out;
  };
  const qa = {
    scene, bedroom, physics, THREE, camera,
    time: 0, log,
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
    }
  };
  for (const name of watched) {
    physics.events.on(name, payload => log.push({ name, time: qa.time, ...pick(payload) }));
  }
  window.__qa = qa;
  return true;
})()
`;
