import { buildCorridorCreature } from '../corridor-creature-model.js';

/**
 * Session-scoped perception effects. Every visual override is captured before it
 * is applied and restored by dispose(); no candy state survives the date.
 */
export const CANDY_EFFECT_PROFILES = Object.freeze({
  pacoca: Object.freeze({ effect: 'nightmare', priority: 100, onset: 2.4, reducedOnset: .8,
    face: true, darkness: true, spotlight: true, fog: 0x07040a, particles: 'none' }),
  tamarindo: Object.freeze({ effect: 'psychedelic', priority: 40, onset: 2.0, reducedOnset: .7,
    face: false, darkness: false, spotlight: false, fog: 0x1a1430, particles: 'rainbow',
    hallucinations: true, hue: .075, saturation: 1.35, lift: .02 }),
  morango: Object.freeze({ effect: 'dreamlike', priority: 30, onset: 2.2, reducedOnset: .8,
    face: false, darkness: false, spotlight: false, fog: 0x3a2638, particles: 'hearts',
    hue: .005, saturation: .78, lift: .16, light: 0xff9fc5 }),
  hortela: Object.freeze({ effect: 'potion', priority: 35, onset: 1.8, reducedOnset: .7,
    face: false, darkness: false, spotlight: false, fog: 0x102a25, particles: 'mint',
    hue: .38, saturation: 1.25, lift: .04, light: 0x7de0c0 })
});

export function candyEffectProfile(id) {
  return CANDY_EFFECT_PROFILES[id] ?? null;
}

const clamp01 = value => Math.max(0, Math.min(1, value));
const smooth = value => value * value * (3 - 2 * value);

export function createCandyEffects(THREE, { group, camera, actors = [], date, candy, reduced = false }) {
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
  const faces = [];
  const hallucinations = [];
  let spotlight = null;
  let progress = 0;
  let elapsed = 0;
  let active = false;
  let finished = false;
  let nextHallucination = 2.2;
  let seed = 0x51ed270b;
  let face = null;
  let particleState = [];

  const rand = () => {
    seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
    return (seed >>> 0) / 0xffffffff;
  };
  const strength = () => reduced ? .38 : 1;
  const isCharacter = object => {
    for (let node = object; node; node = node.parent) if (node === characterGroup) return true;
    return false;
  };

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

  function createFace() {
    if (!profile.face || face) return;
    const head = date?.bones?.Head;
    if (!head) return;
    const faceGroup = new THREE.Group();
    faceGroup.name = 'Candy monster face';
    const skin = (color, roughness = .8) => new THREE.MeshStandardMaterial({ color, roughness, metalness: 0 });
    const add = (geometry, material, x, y, z, sx = 1, sy = 1, sz = 1) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mesh.scale.set(sx, sy, sz);
      mesh.renderOrder = 8;
      faceGroup.add(mesh);
      return mesh;
    };
    add(new THREE.SphereGeometry(1, 24, 16), skin(0x09060c, .92), 0, 0, .095, .165, .205, .055);
    for (const side of [-1, 1]) {
      add(new THREE.SphereGeometry(1, 16, 12), skin(0x120810, .3), side * .061, .035, .145, .064, .061, .026);
      add(new THREE.SphereGeometry(1, 16, 12), skin(0xd39a35, .2), side * .061, .035, .154, .043, .041, .017);
      add(new THREE.SphereGeometry(1, 12, 8), skin(0x120810, .12), side * .061, .035, .168, .014, .016, .008);
    }
    add(new THREE.BoxGeometry(.018, .055, .012), skin(0x0d0810, .5), 0, -.022, .151, 1, 1, 1);
    const grin = new THREE.Mesh(new THREE.BoxGeometry(.15, .035, .018), skin(0x0b060a, .45));
    grin.position.set(0, -.093, .151); grin.renderOrder = 9; faceGroup.add(grin);
    for (let i = 0; i < 8; i++)
      add(new THREE.BoxGeometry(.016, .022, .012), skin(0xe0c48a, .5), -.064 + i * .018, -.092, .163);
    faceGroup.position.set(0, .015, .095);
    head.add(faceGroup);
    face = faceGroup; faces.push(faceGroup);
  }

  function createHallucinations() {
    if (!profile.hallucinations) return;
    const positions = [
      [-4.6, 0, -7.4], [4.7, 0, -6.6], [-2.2, 0, 2.2], [3.8, 0, -1.0]
    ];
    for (let i = 0; i < 2; i++) {
      const monster = new THREE.Group();
      monster.name = 'Candy hallucination ' + i;
      monster.visible = false;
      const material = new THREE.MeshBasicMaterial({ color: 0x120a16, transparent: true,
        opacity: 0, depthWrite: false, fog: false });
      buildCorridorCreature(THREE, monster, () => material);
      monster.traverse(mesh => { if (mesh.isMesh) mesh.renderOrder = 1; });
      group.add(monster);
      hallucinations.push({ group: monster, material, position: positions[i], life: 0 });
    }
  }

  function createSpotlight() {
    if (!profile.spotlight) return;
    spotlight = new THREE.SpotLight(0xffd3aa, 0, 7.5, Math.PI * .28, .68, 1.2);
    spotlight.position.set(0, 3.4, date?.actor?.position?.z ?? -1.2);
    spotlight.target.position.set(0, .8, date?.actor?.position?.z ?? -1.2);
    spotlight.castShadow = !reduced;
    spotlight.shadow.mapSize.set(512, 512);
    group.add(spotlight, spotlight.target);
  }

  function applyNightmare(amount) {
    for (const item of lights) {
      if (item.light === spotlight) continue;
      item.light.intensity = item.intensity * (1 - .93 * amount);
    }
    for (const item of environment) {
      item.material.color.copy(item.color).lerp(new THREE.Color(0x050308), .86 * amount);
      if (item.material.emissive) item.material.emissive.copy(item.emissive).multiplyScalar(1 - .9 * amount);
    }
    if (spotlight) spotlight.intensity = 4.6 * amount * strength();
    for (const sky of skies) sky.object.visible = amount < .12;
    if (scene) {
      scene.fog = new THREE.FogExp2(profile.fog, .058 * amount * strength());
    }
  }

  function applyColour(amount) {
    const h = profile.hue, s = profile.saturation, lift = profile.lift;
    for (const item of environment) {
      const hsl = item.hsl;
      item.material.color.setHSL((hsl.h + h * amount) % 1,
        clamp01(hsl.s * (1 + (s - 1) * amount)), clamp01(hsl.l + lift * amount));
      if (item.material.emissive) item.material.emissive.copy(item.emissive).multiplyScalar(1 + .15 * amount);
    }
    if (scene) scene.fog = new THREE.FogExp2(profile.fog, .012 * amount * strength());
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

  function updateHallucinations(dt) {
    if (!hallucinations.length) return;
    nextHallucination -= dt;
    if (nextHallucination <= 0) {
      nextHallucination = (reduced ? 9 : 4.2) + rand() * 3.5;
      const free = hallucinations.filter(item => item.life <= 0);
      if (free.length) {
        const item = free[Math.floor(rand() * free.length)];
        item.life = 2.8 + rand() * 1.8;
        item.group.position.set(...item.position);
        item.group.rotation.y = Math.atan2(-item.position[0], -item.position[2]);
        item.group.visible = true;
      }
    }
    for (const item of hallucinations) {
      if (item.life <= 0) { item.group.visible = false; continue; }
      item.life -= dt;
      item.material.opacity = clamp01(item.life / .6) * .42 * strength();
      item.group.position.y = .02 + Math.sin(elapsed * 1.7 + item.position[0]) * .015;
      if (item.life <= 0) { item.group.visible = false; item.material.opacity = 0; }
    }
  }

  addParticles(profile.particles);
  createFace();
  createHallucinations();
  createSpotlight();

  return {
    candy,
    profile,
    get active() { return active; },
    get state() { return finished ? 'inactive' : active ? (progress >= 1 ? 'active' : 'activating') : 'pending'; },
    get intensity() { return progress; },
    get debug() {
      return { particles: particles.length, hallucinations: hallucinations.length,
        visibleHallucinations: hallucinations.filter(item => item.group.visible).length,
        face: Boolean(face), faceVisible: Boolean(face?.visible), materials: environment.length,
        lights: lights.length, skies: skies.length };
    },
    tick(dt) {
      if (finished) return;
      elapsed += dt;
      const onset = reduced ? profile.reducedOnset : profile.onset;
      progress = Math.min(1, progress + dt / Math.max(.1, onset));
      active = progress > 0;
      const amount = smooth(progress) * strength();
      if (profile.face) {
        if (progress > .38) createFace();
        if (face) {
          face.visible = progress > .38;
          face.scale.setScalar(THREE.MathUtils.lerp(.2, 1, clamp01((progress - .38) / .62)));
        }
      }
      if (profile.darkness) applyNightmare(amount);
      else applyColour(amount);
      if (profile.spotlight && spotlight) spotlight.intensity = 4.6 * amount * strength();
      updateParticles(dt);
      updateHallucinations(dt);
    },
    dispose() {
      for (const faceGroup of faces) faceGroup.removeFromParent();
      faces.length = 0;
      face = null;
      for (const sky of skies) sky.object.visible = sky.visible;
      skies.length = 0;
      for (const monster of hallucinations) monster.group.removeFromParent();
      hallucinations.length = 0;
      for (const item of particles) {
        item.points.removeFromParent();
        item.geometry.dispose();
        item.material.dispose();
      }
      particles.length = 0;
      if (spotlight) { spotlight.removeFromParent(); spotlight.target?.removeFromParent(); spotlight.dispose?.(); }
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
