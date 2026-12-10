// The opening-cinematic bird: GLB + animator + seekable flight/landing sequence.
//
//   const bird = await loadBird(THREE, loader);            // loader: GLTFLoader with MeshoptDecoder
//   scene.add(bird.object3D);
//   bird.setRoute(points, { speed: [[0, 8], [1, 6]], flaps: [{ at: 1.2, beats: 2 }] });
//   const landing = bird.landAt({ position: sillContact, normal: wallOutward });
//   bird.headTurn(landing.contactTime + 2.4).hopInto({ position, forward }, t);
//   bird.play();  ...  bird.update(dt)   // or bird.seek(t) from a master timeline
//
// Model space: +Y up, +Z forward (beak), +X the bird's left wing, origin between
// the feet on the contact plane, 1 unit = 1 m (real sabiá size: ~0.19 m long,
// ~0.36 m wingspan in the spread bind pose). See docs/opening-cinematic/bird.md.

import { createBirdAnimator } from './bird-animation-controller.js';
import { createBirdSequence } from './bird-sequence.mjs';

export const BIRD_URL = 'assets/bird/bird.glb';
export const BIRD_META_URL = 'assets/bird/bird.clips.json';

/**
 * @param {typeof import('three')} THREE
 * @param {{scene: import('three').Object3D, animations: import('three').AnimationClip[]}} gltf
 * @param {object} meta bird.clips.json
 * @param {{ scale?: number, castShadow?: boolean, timeScales?: Record<string, number> }} [options]
 */
export function createBirdController(THREE, gltf, meta, { scale = 1, castShadow = true, timeScales } = {}) {
  const object3D = new THREE.Group();
  object3D.name = 'Opening bird';
  const model = gltf.scene;
  model.scale.setScalar(scale);
  object3D.add(model);
  model.traverse(node => {
    if (!node.isMesh) return;
    node.castShadow = castShadow;
    node.receiveShadow = false;
    // Root motion (Landing/Takeoff) moves the skinned mesh up to ~1 m away
    // from its bind-pose bounds; never let the frustum test drop it.
    node.frustumCulled = false;
  });
  const animator = createBirdAnimator(THREE, model, gltf.animations, { timeScales });
  const sequence = createBirdSequence(meta);
  const head = model.getObjectByName('Head');
  const beak = model.getObjectByName('Beak');
  const headPos = new THREE.Vector3(), beakPos = new THREE.Vector3();
  const headQuat = new THREE.Quaternion();
  const restUp = new THREE.Vector3(0, 1, 0);
  // Head-local "up" captured from the bind pose (model is upright there).
  if (head) {
    model.updateWorldMatrix(true, true);
    head.getWorldQuaternion(headQuat);
    restUp.set(0, 1, 0).applyQuaternion(headQuat.clone().invert());
  }
  const lookMatrix = new THREE.Matrix4();
  const up = new THREE.Vector3(), forward = new THREE.Vector3();
  let time = 0, playing = false, last = null;

  function apply(t) {
    if (!sequence.path) return null;
    const frame = sequence.evaluate(t);
    object3D.position.fromArray(frame.position);
    object3D.rotation.set(frame.rotation.pitch, frame.rotation.yaw, frame.rotation.roll, 'YXZ');
    animator.setPose(frame.clips);
    last = frame;
    return frame;
  }

  const controller = {
    object3D, model, animator, sequence, meta,
    get time() { return time; },
    get playing() { return playing; },
    get frame() { return last; },
    get phase() { return last?.phase ?? null; },
    marks: () => sequence.marks(),

    setRoute(points, options) { sequence.setRoute(points, options); apply(time); return controller; },
    landAt(sill) { const result = sequence.landAt(sill); apply(time); return result; },
    headTurn(at) { sequence.headTurn(at); return controller; },
    /** Hop to a nearby perch ({position, forward}); `at` defaults to now. */
    hopInto(target, at = time, options) { sequence.hopInto(target, at, options); return controller; },
    takeoff(at = time, options) { sequence.takeoff(at, options); return controller; },

    play() { playing = true; return controller; },
    pause() { playing = false; return controller; },
    seek(t) { time = Math.max(0, t); apply(time); return controller; },
    update(dt) { if (playing) time += dt; return apply(time); },

    /**
     * Bird's-eye camera pose: just above and past the beak tip (so a camera
     * with near = 0.025 never renders the bird's own head), looking where the
     * beak points, with the head's up vector (keeps tilts/turns).
     */
    getHeadPose(outPosition, outQuaternion, { ahead = .045, above = .024 } = {}) {
      if (!head) return false;
      head.getWorldPosition(headPos);
      (beak ?? head).getWorldPosition(beakPos);
      head.getWorldQuaternion(headQuat);
      forward.subVectors(beakPos, headPos);
      if (forward.lengthSq() < 1e-10) forward.set(0, 0, 1).applyQuaternion(object3D.quaternion);
      forward.normalize();
      up.copy(restUp).applyQuaternion(headQuat).normalize();
      outPosition.copy(headPos).addScaledVector(forward, ahead).addScaledVector(up, above);
      // Matrix4.lookAt makes -Z face (eye - target), i.e. a camera looking along `forward`.
      lookMatrix.lookAt(outPosition, beakPos.copy(outPosition).add(forward), up);
      outQuaternion.setFromRotationMatrix(lookMatrix);
      return true;
    },

    dispose() { animator.dispose(); object3D.removeFromParent(); }
  };
  return controller;
}

/** Load bird.glb + bird.clips.json relative to the page (Vite base './'). */
export async function loadBird(THREE, loader, { url = BIRD_URL, metaUrl = BIRD_META_URL, ...options } = {}) {
  const base = typeof document !== 'undefined' ? document.baseURI : undefined;
  const [gltf, meta] = await Promise.all([
    loader.loadAsync(new URL(url, base).href),
    fetch(new URL(metaUrl, base).href).then(response => {
      if (!response.ok) throw new Error(`bird metadata ${response.status}`);
      return response.json();
    })
  ]);
  return createBirdController(THREE, gltf, meta, options);
}

const parsePoints = text => String(text || '').split(/[;,]/).map(s => s.trim()).filter(Boolean)
  .map(s => s.split(/\s+/).map(Number)).filter(p => p.length === 3 && p.every(Number.isFinite));

/**
 * `bird-controller` A-Frame component (markup use; the opening sequence drives
 * the JS API directly through `el.bird`).
 *   <a-entity bird-controller="route: 0 20 -60; 5 8 -10; 0 5 -4; speed: 7; autoplay: true">
 * Needs a GLTFLoader factory because the component file avoids three/addons.
 */
export function registerBirdControllerComponent(AFRAME, createLoader) {
  if (AFRAME.components['bird-controller']) return;
  AFRAME.registerComponent('bird-controller', {
    schema: {
      route: { type: 'string', default: '' },
      speed: { type: 'number', default: 7 },
      autoplay: { type: 'boolean', default: true },
      scale: { type: 'number', default: 1 }
    },
    async init() {
      const THREE = AFRAME.THREE;
      this.bird = await loadBird(THREE, createLoader(), { scale: this.data.scale });
      this.el.bird = this.bird;
      this.el.setObject3D('bird', this.bird.object3D);
      this.update();
      this.el.emit('bird-ready', { bird: this.bird });
    },
    update() {
      if (!this.bird) return;
      const points = parsePoints(this.data.route);
      if (points.length >= 2) this.bird.setRoute(points, { speed: this.data.speed });
      if (this.data.autoplay) this.bird.play();
    },
    tick(_, dt) { this.bird?.update(Math.min(dt, 100) / 1000); },
    remove() { this.bird?.dispose(); this.el.removeObject3D('bird'); }
  });
}
