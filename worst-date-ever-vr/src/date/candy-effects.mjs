/**
 * Session-scoped perception effects. Every visual override is captured before
 * it is applied and restored by dispose(); no candy state survives the date.
 *
 * The candies now darken the venue much more aggressively and, instead of
 * pasting a full creature over the date's head, occasionally reveal only the
 * monster's eyes and grin in a dark corner behind the date.
 */

export const GLIMPSE_TIMING = Object.freeze({
  minGap: 10,
  maxGap: 25,
  minDuration: .6,
  maxDuration: 1.5
});

// Fraction of the original light intensity that survives at full darkness.
// The old nightmare kept 7%; the new one keeps only 4%.
export const DARKNESS_LIGHT_FLOOR = .04;

const clamp01 = value => Math.max(0, Math.min(1, value));
const smooth = value => value * value * (3 - 2 * value);

/** Random delay before the next glimpse. */
export function glimpseGap(random = Math.random) {
  return GLIMPSE_TIMING.minGap + random() * (GLIMPSE_TIMING.maxGap - GLIMPSE_TIMING.minGap);
}

/** How long a single glimpse stays on screen. */
export function glimpseDuration(random = Math.random) {
  return GLIMPSE_TIMING.minDuration +
    random() * (GLIMPSE_TIMING.maxDuration - GLIMPSE_TIMING.minDuration);
}

/** A glimpse may never interrupt a minigame and is suppressed in reduced mode. */
export function glimpseAllowed({ active = true, reduced = false, minigame = false } = {}) {
  return Boolean(active) && !reduced && !minigame;
}

/**
 * Pure glimpse scheduler used by the date effect.  The countdown pauses while
 * `allowed` is false, so leaving a minigame never fires a pent-up scare instantly.
 */
export function createGlimpseScheduler({ random = Math.random } = {}) {
  let gap = glimpseGap(random);
  let life = 0;
  let duration = 0;
  let shown = 0;
  return {
    get gap() { return gap; },
    get life() { return life; },
    get duration() { return duration; },
    get shown() { return shown; },
    tick(dt, { allowed = true } = {}) {
      if (!allowed) {
        // A running glimpse is cut immediately when a minigame begins.
        const wasVisible = life > 0;
        life = 0;
        duration = 0;
        void wasVisible;
        return { visible: false, started: false, life: 0, duration: 0 };
      }
      if (life > 0) {
        life = Math.max(0, life - dt);
        if (life === 0) gap = glimpseGap(random);
        return { visible: life > 0, started: false, life, duration };
      }
      gap -= dt;
      if (gap > 0) return { visible: false, started: false, life: 0, duration: 0 };
      duration = glimpseDuration(random);
      life = duration;
      shown += 1;
      gap = glimpseGap(random);
      return { visible: true, started: true, life, duration };
    },
    reset() {
      gap = glimpseGap(random);
      life = 0;
      duration = 0;
    }
  };
}

export const CANDY_EFFECT_PROFILES = Object.freeze({
  pacoca: Object.freeze({ effect: 'nightmare', priority: 100, onset: 2.4, reducedOnset: .8,
    darkness: 1, glimpse: true, fog: 0x050308, particles: 'none', spotlight: true }),
  tamarindo: Object.freeze({ effect: 'psychedelic', priority: 40, onset: 2.0, reducedOnset: .7,
    darkness: .85, glimpse: true, fog: 0x0a0812, particles: 'rainbow',
    hue: .075, saturation: 1.35, lift: .02, spotlight: true }),
  morango: Object.freeze({ effect: 'dreamlike', priority: 30, onset: 2.2, reducedOnset: .8,
    darkness: .80, glimpse: true, fog: 0x140a12, particles: 'hearts',
    hue: .005, saturation: .78, lift: .16, light: 0xff9fc5, spotlight: true }),
  hortela: Object.freeze({ effect: 'potion', priority: 35, onset: 1.8, reducedOnset: .7,
    darkness: .82, glimpse: true, fog: 0x07140f, particles: 'mint',
    hue: .38, saturation: 1.25, lift: .04, light: 0x7de0c0, spotlight: true })
});

export function candyEffectProfile(id) {
  return CANDY_EFFECT_PROFILES[id] ?? null;
}

const assetBase = () => {
  const base = typeof import.meta !== 'undefined' ? import.meta.env?.BASE_URL : null;
  return (base || '/').replace(/\/?$/, '/');
};

export function createCandyEffects(THREE, {
  group, camera, actors = [], date, candy, reduced = false,
  canGlimpse = () => true
}) {
  const profile = candyEffectProfile(candy);
  if (!profile) return { active: false, candy: null, tick() {}, dispose() {}, state: 'inactive' };
  const characterGroup = group.getObjectByName('Venue characters');
  let root = camera;
  while (root?.parent) root = root.parent;
  const scene = root && root.isScene ? root : null;

  const environment = [];
  const lights = [];
  const skies = [];
  const disposed = [];
  const originalFog = scene?.fog ?? null;
  const originalBackground = scene?.background ?? null;
  const particles = [];
  let spotlight = null;
  let readability = null;
  let vignette = null;
  let glimpse = null;
  let glimpseTexture = null;
  let progress = 0;
  let elapsed = 0;
  let active = false;
  let finished = false;
  let seed = 0x51ed270b;
  let particleState = [];
  let lastGlimpseOpacity = 0;

  const rand = () => {
    seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
    return (seed >>> 0) / 0xffffffff;
  };
  const strength = () => reduced ? .38 : 1;
  const isCharacter = object => {
    for (let node = object; node; node = node.parent) if (node === characterGroup) return true;
    return false;
  };
  // Real randomness: a fixed seed made every date glimpse at the same moments.
  const scheduler = createGlimpseScheduler({ random: Math.random });
  const darkColor = new THREE.Color(0x030205);
  const warmLight = new THREE.Color(0xffe1b8);
  let candyFog = null;
  const up = new THREE.Vector3(0, 1, 0);

  // Snapshot materials and lights. Clone only geometry-facing materials so the
  // effect never mutates shared/global assets.
  group.traverse(object => {
    for (let node = object; node; node = node.parent) {
      if (node.userData?.candyExempt) return;
    }
    if (object === characterGroup) return;
    if (/sky/i.test(object.name) && object.isMesh) {
      skies.push({ object, visible: object.visible });
      return;
    }
    if (object.isLight) {
      lights.push({ light: object, intensity: object.intensity, color: object.color.clone(), visible: object.visible });
    }
    if (!object.isMesh || isCharacter(object)) return;
    const originals = Array.isArray(object.material) ? object.material : [object.material];
    const clones = originals.map(original => {
      const material = original.clone();
      disposed.push(material);
      return material;
    });
    object.material = Array.isArray(object.material) ? clones : clones[0];
    clones.forEach((material, index) => {
      if (!material?.color) return;
      environment.push({ material, color: material.color.clone(), hsl: (() => {
        const hsl = {}; material.color.getHSL(hsl); return hsl;
      })(), emissive: material.emissive?.clone?.() ?? null, opacity: material.opacity,
        transparent: material.transparent, depthWrite: material.depthWrite, index });
    });
  });

  function addParticles(kind) {
    if (kind === 'none') return;
    const count = reduced ? 24 : kind === 'rainbow' ? 120 : 64;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const color = new THREE.Color();
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (rand() - .5) * 8;
      positions[i * 3 + 1] = .5 + rand() * 2.8;
      positions[i * 3 + 2] = -6 + rand() * 7;
      if (kind === 'rainbow') color.setHSL(rand(), .85, .62);
      else if (kind === 'hearts') color.setHSL(.94, .58, .78);
      else color.setHSL(.43, .72, .66);
      colors.set([color.r, color.g, color.b], i * 3);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const material = new THREE.PointsMaterial({ size: kind === 'hearts' ? .055 : .035,
      transparent: true, opacity: .62 * strength(), vertexColors: true, depthWrite: false,
      blending: kind === 'mint' ? THREE.AdditiveBlending : THREE.NormalBlending, sizeAttenuation: true });
    const points = new THREE.Points(geometry, material);
    points.name = 'Candy particles · ' + kind;
    points.frustumCulled = false;
    group.add(points);
    particles.push({ kind, points, geometry, material, positions, origin: positions.slice(), count });
  }

  function createVignette() {
    if (vignette || !camera) return;
    const material = new THREE.ShaderMaterial({
      uniforms: { uOpacity: { value: 0 } },
      vertexShader: `varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform float uOpacity; varying vec2 vUv;
        void main() {
          vec2 p = vUv * 2.0 - 1.0;
          float d = length(p * vec2(1.08, 1.0));
          float v = smoothstep(0.30, 0.94, d);
          gl_FragColor = vec4(0.0, 0.0, 0.0, v * uOpacity);
        }`,
      transparent: true, depthTest: false, depthWrite: false, fog: false,
      toneMapped: false, side: THREE.DoubleSide
    });
    vignette = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), material);
    vignette.name = 'Candy darkness vignette';
    vignette.position.set(0, 0, -1);
    vignette.renderOrder = 1000;
    vignette.frustumCulled = false;
    camera.add(vignette);
  }

  function createGlimpses() {
    if (!profile.glimpse || glimpse) return;
    const material = new THREE.MeshBasicMaterial({
      map: null, transparent: true, opacity: 0, depthWrite: false, depthTest: true,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      toneMapped: false, fog: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
    });
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
    plane.name = 'Candy monster eyes';
    plane.scale.set(.72, .72, .72);
    plane.visible = false;
    plane.renderOrder = 9;
    plane.frustumCulled = false;
    group.add(plane);
    glimpseTexture = new THREE.TextureLoader().load(assetBase() + 'assets/bedroom/monster/face-mask.png',
      texture => {
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = 2;
        material.map = texture;
        material.needsUpdate = true;
      });
    glimpse = { plane, material };
  }

  function placeGlimpse() {
    if (!glimpse) return;
    const cameraWorld = camera.getWorldPosition(new THREE.Vector3());
    const dateWorld = date?.actor?.getWorldPosition
      ? date.actor.getWorldPosition(new THREE.Vector3())
      : new THREE.Vector3(0, 0, 0);
    const forward = dateWorld.clone().sub(cameraWorld);
    forward.y = 0;
    if (forward.lengthSq() < .04) camera.getWorldDirection(forward);
    forward.normalize();
    const right = new THREE.Vector3().crossVectors(forward, up).normalize();
    const side = rand() < .5 ? -1 : 1;
    const anchor = dateWorld.clone()
      .addScaledVector(forward, 1.55 + rand() * 1.45)
      .addScaledVector(right, side * (.55 + rand() * .85));
    anchor.y = 1.35 + rand() * .35;

    // Never let the glimpse land within arm's reach of the player.
    const fromCamera = anchor.clone().sub(cameraWorld);
    if (fromCamera.length() < 2.5) {
      anchor.copy(cameraWorld).addScaledVector(fromCamera.normalize(), 2.5);
      anchor.y = 1.35 + rand() * .35;
    }
    glimpse.plane.position.copy(anchor);
    glimpse.plane.lookAt(cameraWorld.x, anchor.y, cameraWorld.z);
    glimpse.plane.rotateZ((rand() - .5) * .10);
    glimpse.plane.scale.setScalar(.68 + rand() * .10);
  }

  function createSpotlight() {
    if (!profile.spotlight) return;
    const target = date?.actor?.position ?? new THREE.Vector3(0, 0, -1.2);
    const color = profile.light ?? 0xffd3aa;
    spotlight = new THREE.SpotLight(color, 0, 7.5, Math.PI * .28, .68, 1.2);
    spotlight.position.set(target.x ?? 0, 3.4, (target.z ?? -1.2) + .4);
    spotlight.target.position.set(target.x ?? 0, .8, target.z ?? -1.2);
    spotlight.castShadow = !reduced && profile.darkness >= .9;
    spotlight.shadow.mapSize.set(512, 512);
    // A soft local fill keeps the date's face and the table edge playable
    // while the rest of the venue falls into the vignette.
    readability = new THREE.PointLight(color, 0, 3.2, 2);
    readability.position.set((target.x ?? 0) + .25, 1.55, (target.z ?? -1.2) + .65);
    group.add(spotlight, spotlight.target, readability);
  }

  function applyAtmosphere(amount) {
    const dark = (profile.darkness ?? 0) * amount;
    for (const item of lights) {
      if (item.light === spotlight) continue;
      item.light.intensity = item.intensity * (1 - (1 - DARKNESS_LIGHT_FLOOR) * dark);
    }
    const hsl = {};
    for (const item of environment) {
      item.material.color.copy(item.color).lerp(darkColor, .92 * dark);
      if (profile.hue !== undefined) {
        item.material.color.getHSL(hsl);
        item.material.color.setHSL((hsl.h + profile.hue * amount) % 1,
          clamp01(hsl.s * (1 + (profile.saturation - 1) * amount)),
          clamp01(hsl.l + (profile.lift ?? 0) * amount));
      }
      if (item.material.emissive) item.material.emissive.copy(item.emissive)
        .multiplyScalar(1 - .94 * dark);
    }
    for (const sky of skies) sky.object.visible = amount < .10 && dark < .45;
    if (scene) {
      // Reuse one fog object instead of allocating a new one every frame.
      if (!(scene.fog instanceof THREE.FogExp2) || scene.fog !== candyFog) {
        candyFog ??= new THREE.FogExp2(profile.fog, .012);
        scene.fog = candyFog;
      }
      candyFog.color.setHex(profile.fog);
      candyFog.density = .012 + .085 * dark * strength();
    }
    if (spotlight) {
      spotlight.intensity = 3.1 * amount * strength();
      spotlight.color.setHex(profile.light ?? 0xffd3aa).lerp(warmLight, .35);
    }
    if (readability) {
      readability.intensity = 1.45 * amount * strength();
      readability.color.setHex(profile.light ?? 0xffd3aa);
    }
    if (vignette) vignette.material.uniforms.uOpacity.value = .90 * dark * strength();
  }

  function updateParticles(dt) {
    for (const item of particles) {
      const array = item.positions;
      for (let i = 0; i < item.count; i++) {
        const x = i * 3;
        array[x + 1] += dt * (item.kind === 'hearts' ? .10 : .16);
        array[x] += Math.sin(elapsed * .8 + i) * dt * .018;
        if (array[x + 1] > 3.6) array[x + 1] = .35;
      }
      item.geometry.attributes.position.needsUpdate = true;
      item.points.material.opacity = (item.kind === 'hearts' ? .58 : .48) * strength() * progress;
    }
  }

  function updateGlimpses(dt, amount) {
    if (!glimpse || !glimpse.material.map?.image) return;
    const allowed = glimpseAllowed({
      active: progress > .42,
      reduced,
      minigame: !canGlimpse()
    });
    const state = scheduler.tick(dt, { allowed });
    if (state.started) placeGlimpse();
    if (!state.visible) {
      glimpse.plane.visible = false;
      glimpse.material.opacity = 0;
      lastGlimpseOpacity = 0;
      return;
    }
    const fade = Math.min(1, state.life / .18, (state.duration - state.life) / .14);
    lastGlimpseOpacity = smooth(clamp01(fade)) * .96 * strength() * clamp01(amount * 1.4);
    glimpse.plane.visible = lastGlimpseOpacity > .004;
    glimpse.material.opacity = lastGlimpseOpacity;
    glimpse.plane.scale.setScalar((.68 + (1 - lastGlimpseOpacity) * .06) * (1 + Math.sin(elapsed * 9) * .02));
  }

  addParticles(profile.particles);
  createVignette();
  createGlimpses();
  createSpotlight();

  return {
    candy,
    profile,
    get active() { return active; },
    get state() { return finished ? 'inactive' : active ? (progress >= 1 ? 'active' : 'activating') : 'pending'; },
    get intensity() { return progress; },
    get debug() {
      return { particles: particles.length, glimpse: Boolean(glimpse),
        glimpseVisible: Boolean(glimpse?.plane.visible), glimpseOpacity: lastGlimpseOpacity,
        glimpseShown: scheduler.shown, materials: environment.length,
        lights: lights.length, skies: skies.length, vignette: Boolean(vignette) };
    },
    tick(dt) {
      if (finished) return;
      elapsed += dt;
      const onset = reduced ? profile.reducedOnset : profile.onset;
      progress = Math.min(1, progress + dt / Math.max(.1, onset));
      active = progress > 0;
      const amount = smooth(progress) * strength();
      applyAtmosphere(amount);
      updateParticles(dt);
      updateGlimpses(dt, amount);
    },
    dispose() {
      for (const sky of skies) sky.object.visible = sky.visible;
      skies.length = 0;
      for (const item of particles) {
        item.points.removeFromParent();
        item.geometry.dispose();
        item.material.dispose();
      }
      particles.length = 0;
      if (spotlight) { spotlight.removeFromParent(); spotlight.target?.removeFromParent(); spotlight.dispose?.(); }
      if (readability) { readability.removeFromParent(); readability.dispose?.(); readability = null; }
      if (vignette) {
        vignette.removeFromParent();
        vignette.geometry.dispose();
        vignette.material.dispose();
        vignette = null;
      }
      if (glimpse) {
        glimpse.plane.removeFromParent();
        glimpse.plane.geometry.dispose();
        glimpse.material.dispose();
        glimpseTexture?.dispose();
        glimpse = null;
      }
      for (const item of lights) {
        item.light.intensity = item.intensity;
        item.light.color.copy(item.color);
        item.light.visible = item.visible;
      }
      for (const item of environment) {
        item.material.color.copy(item.color);
        if (item.emissive && item.material.emissive) item.material.emissive.copy(item.emissive);
        item.material.opacity = item.opacity;
        item.material.transparent = item.transparent;
        item.material.depthWrite = item.depthWrite;
      }
      if (scene) { scene.fog = originalFog; scene.background = originalBackground; }
      for (const material of disposed) material.dispose();
      disposed.length = 0;
      active = false;
      finished = true;
      progress = 0;
    }
  };
}
