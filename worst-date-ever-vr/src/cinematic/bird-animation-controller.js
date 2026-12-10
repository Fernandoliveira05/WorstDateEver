// AnimationMixer wrapper for the opening bird (public/assets/bird/bird.glb).
//
// Two ways to drive it:
//   * play(name, { fade, timeScale, loop }) + update(dt)  — classic crossfades
//     for free-running use (previews, ambient birds).
//   * setPose([{ name, time, weight }])                    — deterministic: the
//     caller owns clip times and weights, so a cinematic timeline can seek
//     backwards and forwards and always produce the same frame.
//
// Clip names are the ones authored in tools/blender/bird/build_bird.py:
//   Idle Fly_Flap Fly_Glide Bank_Left Bank_Right Descend Brake_Flare
//   Landing Perch_Idle Head_Turn Takeoff Hop_In

export const BIRD_CLIPS = Object.freeze([
  'Idle', 'Fly_Flap', 'Fly_Glide', 'Bank_Left', 'Bank_Right', 'Descend', 'Brake_Flare',
  'Landing', 'Perch_Idle', 'Head_Turn', 'Takeoff', 'Hop_In'
]);

export const BIRD_LOOPING = Object.freeze(new Set(
  ['Idle', 'Fly_Flap', 'Fly_Glide', 'Bank_Left', 'Bank_Right', 'Descend', 'Brake_Flare', 'Perch_Idle']));

/**
 * @param {typeof import('three')} THREE
 * @param {import('three').Object3D} root      the bird scene (gltf.scene)
 * @param {import('three').AnimationClip[]} animations gltf.animations
 * @param {{ timeScales?: Record<string, number> }} [options] per-clip speed multipliers
 */
export function createBirdAnimator(THREE, root, animations, { timeScales = {} } = {}) {
  const mixer = new THREE.AnimationMixer(root);
  const clips = new Map(animations.map(clip => [clip.name, clip]));
  const missing = BIRD_CLIPS.filter(name => !clips.has(name));
  if (missing.length) console.warn('[bird] missing clips:', missing.join(', '));
  const actions = new Map();
  const scales = { ...timeScales };
  let current = null;
  let manual = false;

  function action(name) {
    let a = actions.get(name);
    if (a) return a;
    const clip = clips.get(name);
    if (!clip) throw new Error(`[bird] unknown clip ${name}`);
    a = mixer.clipAction(clip);
    // Manual times are always kept inside [0, duration), so LoopRepeat never
    // wraps or fires "finished"; one-shot clips clamp on the last frame.
    a.setLoop(THREE.LoopRepeat, Infinity);
    a.clampWhenFinished = true;
    actions.set(name, a);
    return a;
  }

  const duration = name => clips.get(name)?.duration ?? 0;
  const timeScale = name => scales[name] ?? 1;

  function wrap(name, time) {
    const d = duration(name);
    if (d <= 0) return 0;
    if (BIRD_LOOPING.has(name)) return ((time % d) + d) % d;
    return Math.min(Math.max(time, 0), d - 1e-4);
  }

  return {
    mixer,
    clips,
    has: name => clips.has(name),
    duration,
    timeScale,
    setTimeScale(name, value) { scales[name] = value; if (actions.has(name) && !manual) actions.get(name).timeScale = value; },

    /** Deterministic pose: entries with weight <= 0 are disabled. Weights are
     *  normalised so the bind pose never leaks through a crossfade. */
    setPose(entries) {
      manual = true;
      const live = entries.filter(e => e.weight > 1e-4 && clips.has(e.name));
      const total = live.reduce((sum, e) => sum + e.weight, 0) || 1;
      const used = new Set();
      for (const { name, time, weight } of live) {
        const a = action(name);
        if (!a.isRunning()) a.play();
        a.enabled = true;
        a.paused = false;
        a.timeScale = 0;
        a.time = wrap(name, time * timeScale(name));
        a.setEffectiveWeight(weight / total);
        used.add(name);
      }
      for (const [name, a] of actions) if (!used.has(name)) { a.enabled = false; a.setEffectiveWeight(0); }
      mixer.update(0);
    },

    /** Crossfade to a clip (free-running mode). */
    play(name, { fade = .3, timeScale: speed, loop, startAt = 0 } = {}) {
      if (manual) { for (const a of actions.values()) { a.stop(); a.enabled = true; } manual = false; current = null; }
      const next = action(name);
      const once = loop === false || (loop === undefined && !BIRD_LOOPING.has(name));
      next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
      next.timeScale = speed ?? timeScale(name);
      next.enabled = true;
      next.setEffectiveWeight(1);
      if (current === next) return next;
      next.reset();
      next.time = startAt;
      next.play();
      if (current && fade > 0) current.crossFadeTo(next, fade, false);
      else if (current) current.stop();
      current = next;
      return next;
    },

    current: () => current?.getClip().name ?? null,
    update(dt) { if (!manual) mixer.update(dt); },
    stopAll() { mixer.stopAllAction(); current = null; },
    dispose() { mixer.stopAllAction(); mixer.uncacheRoot(root); }
  };
}

/** `bird-animation-controller` A-Frame component: plays a clip on the entity's
 *  gltf-model (or any child object with animations in userData.animations). */
export function registerBirdAnimationComponent(AFRAME) {
  if (AFRAME.components['bird-animation-controller']) return;
  AFRAME.registerComponent('bird-animation-controller', {
    schema: {
      clip: { type: 'string', default: 'Fly_Glide' },
      fade: { type: 'number', default: .3 },
      timeScale: { type: 'number', default: 1 }
    },
    init() {
      this.onModel = event => {
        const model = event.detail.model;
        const animations = model.animations?.length ? model.animations : event.detail.format?.animations ?? [];
        this.animator = createBirdAnimator(AFRAME.THREE, model, animations);
        this.update();
      };
      this.el.addEventListener('model-loaded', this.onModel);
    },
    update() {
      if (!this.animator?.has(this.data.clip)) return;
      this.animator.play(this.data.clip, { fade: this.data.fade, timeScale: this.data.timeScale });
    },
    tick(_, dt) { this.animator?.update(Math.min(dt, 100) / 1000); },
    remove() { this.el.removeEventListener('model-loaded', this.onModel); this.animator?.dispose(); }
  });
}
