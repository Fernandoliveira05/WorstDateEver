/**
 * Hit feedback visuals for the date (T6a).
 *
 * A deliberately small, gameplay-free module: the reaction/impact systems own
 * *when* an effect fires, this file only owns *how* it looks. It has no timers
 * and no event wiring, so it is safe to unit-test in Node and to mount on any
 * actor with the shared Quaternius bone names.
 *
 * All art is procedural: four tiny DataTextures generated at creation, no
 * binary assets and no canvas/DOM dependency. Every head effect is parented to
 * the Head bone (through a metre-normalised anchor) so it follows the ragdoll
 * when the date is on the floor. World-space dust puffs are the only exception.
 *
 * Budget: one pool of eight sprites shared by every effect. Dizzy can take
 * five, redness up to three and a landing puff three; when the pool is full the
 * newest low-priority request degrades gracefully instead of allocating.
 *
 * Public API (see AUDIT.md T6):
 *   const vfx = createHitVfx(THREE, { scene, actor, bones });
 *   vfx.dizzy(on, level);                 // 0..1 severity, auto-expires
 *   vfx.xEyes(on);
 *   vfx.redness('armL', .8, 2.6);         // bone name or region alias
 *   vfx.puff(worldPoint);
 *   vfx.update(dt, camera);               // billboard/lifetime pass
 *   vfx.dispose();
 */

export const HIT_VFX_LIMITS = Object.freeze({
  maxSprites: 8,
  dizzyMin: 3,
  dizzyMax: 5,
  rednessMax: 3,
  puffsPerBurst: 3,
  puffLife: .72,
  puffSizeStart: .18,
  puffSizeEnd: .70
});

const DIZZY = Object.freeze({
  duration: 2.8,
  durationPerLevel: 1.7,
  speed: .9,
  speedPerLevel: 1.8,
  // QA run 3: the original .48 + .45*level ring was ~.73 opaque at medium
  // severity and its pale yellow / thin strokes vanished at 1.38 m. Keep the
  // top end opaque and saturated orange.
  opacity: .78,
  opacityPerLevel: .22,
  radius: .20,
  radiusPerLevel: .035,
  height: .48,
  heightPerLevel: .04,
  size: .25,
  sizePerLevel: .05
});

/**
 * The head flush, in head-bone-local metres, from the measured face (QA run 2).
 * The first version was a 26-40 cm quad at full opacity drawn over everything,
 * which painted most of Roxo's face like a mask. A hit flush is a cheek/nose
 * blush: about 3.6 eye-half-spans across (the face is ~6), centred just under
 * the eye line. QA run 2 capped it at 60 % to stop the face mask, which made
 * the cheek flush barely visible at 1.38 m (QA run 3 §5); the same localized
 * patch now peaks at 88 %, still keeping the eyes readable. Strength scales it
 * linearly.
 */
export const HEAD_BLUSH = Object.freeze({ spanScale: 3.6, minScale: .12, maxScale: .22,
  drop: .45, opacityScale: .88 });

export function headBlushPatch(metrics) {
  const span = Number.isFinite(metrics?.eyeSpan) ? metrics.eyeSpan : .0455;
  return {
    scale: Math.max(HEAD_BLUSH.minScale, Math.min(HEAD_BLUSH.maxScale, span * HEAD_BLUSH.spanScale)),
    y: (metrics?.eyeY ?? .108) - span * HEAD_BLUSH.drop,
    z: (metrics?.eyeZ ?? .120) + .014,
    opacityScale: HEAD_BLUSH.opacityScale
  };
}

const REDNESS = Object.freeze({
  fadeIn: .16,
  fadeOut: .38,
  opacity: 1
});

// How far in front of the bone centre the billboard sits, in bone radii, and
// the patch diameter in bone radii. The head is special-cased below because
// its bone origin is at the neck and its face sits much further forward.
const REGION_PATCH = Object.freeze({
  Head: { offset: 2.2, scale: 2.9 },
  Neck: { offset: 2.0, scale: 2.2 },
  Chest: { offset: 2.0, scale: 2.0 },
  Spine: { offset: 2.0, scale: 2.0 },
  Hips: { offset: 1.9, scale: 2.0 },
  UpperArmL: { offset: 2.2, scale: 2.2 },
  UpperArmR: { offset: 2.2, scale: 2.2 },
  LowerArmL: { offset: 2.3, scale: 2.3 },
  LowerArmR: { offset: 2.3, scale: 2.3 },
  WristL: { offset: 2.4, scale: 2.4 },
  WristR: { offset: 2.4, scale: 2.4 },
  UpperLegL: { offset: 2.1, scale: 2.1 },
  UpperLegR: { offset: 2.1, scale: 2.1 },
  LowerLegL: { offset: 2.2, scale: 2.2 },
  LowerLegR: { offset: 2.2, scale: 2.2 },
  FootL: { offset: 2.2, scale: 2.1 },
  FootR: { offset: 2.2, scale: 2.1 }
});

// Region aliases used by the impact contract (AUDIT.md §4.1) plus the common
// bone names. Values are canonical Quaternius joint names.
const REGION_BONES = Object.freeze({
  head: 'Head',
  neck: 'Neck',
  torso: 'Chest',
  chest: 'Chest',
  abdomen: 'Spine',
  belly: 'Spine',
  hips: 'Hips',
  pelvis: 'Hips',
  armL: 'UpperArmL',
  armR: 'UpperArmR',
  upperArmL: 'UpperArmL',
  upperArmR: 'UpperArmR',
  forearmL: 'LowerArmL',
  forearmR: 'LowerArmR',
  lowerArmL: 'LowerArmL',
  lowerArmR: 'LowerArmR',
  handL: 'WristL',
  handR: 'WristR',
  wristL: 'WristL',
  wristR: 'WristR',
  legL: 'UpperLegL',
  legR: 'UpperLegR',
  thighL: 'UpperLegL',
  thighR: 'UpperLegR',
  shinL: 'LowerLegL',
  shinR: 'LowerLegR',
  lowerLegL: 'LowerLegL',
  lowerLegR: 'LowerLegR',
  footL: 'FootL',
  footR: 'FootR'
});

// Approximate patch radius per joint, in metres. Used only for the soft glow.
const REGION_RADIUS = Object.freeze({
  Head: .100, Neck: .060, Chest: .130, Spine: .120, Hips: .140,
  UpperArmL: .060, UpperArmR: .060, LowerArmL: .052, LowerArmR: .052,
  WristL: .045, WristR: .045, UpperLegL: .080, UpperLegR: .080,
  LowerLegL: .065, LowerLegR: .065, FootL: .055, FootR: .055
});

const SPIRAL = 0;
const SOFT = 1;
const DUST = 2;
const CROSS = 3;

const clamp01 = value => Math.max(0, Math.min(1, value));
const smooth = value => value * value * (3 - 2 * value);
const sanitize = name => String(name ?? '').replace(/[^a-zA-Z0-9]/g, '');

function makeTexture(THREE, size, paint) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const at = (y * size + x) * 4;
      const value = paint((x + .5) / size, (y + .5) / size, size);
      const rgba = typeof value === 'number'
        ? [255, 255, 255, clamp01(value)]
        : [value.r ?? 255, value.g ?? 255, value.b ?? 255, clamp01(value.a ?? 0)];
      data[at] = rgba[0];
      data[at + 1] = rgba[1];
      data[at + 2] = rgba[2];
      data[at + 3] = Math.round(rgba[3] * 255);
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.needsUpdate = true;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  return texture;
}

function makeSpiralTexture(THREE) {
  const size = 128;
  return makeTexture(THREE, size, (u, v) => {
    const x = u - .5;
    const y = v - .5;
    const radius = Math.hypot(x, y);
    if (radius > .5) return 0;
    // One and a half turns of an Archimedean spiral, then a second faint arm
    // for depth. Distance to the curve is evaluated in polar coordinates.
    const angle = Math.atan2(y, x);
    const arms = 2;
    const turns = 1.65;
    let stroke = 0;
    for (let arm = 0; arm < arms; arm++) {
      const phase = ((angle + Math.PI) / (Math.PI * 2) + arm / arms) % 1;
      const curve = .065 + .40 * phase;
      // Wider strokes so the spiral survives the 1280x720 pixel footprint at
      // 1.38 m instead of thinning to one antialiased pixel.
      const width = .075 + .035 * phase;
      const distance = Math.abs(radius - curve);
      stroke = Math.max(stroke, smooth(clamp01(1 - distance / width)));
    }
    // Soft falloff so the icon stays readable at 1.38 m and does not shimmer.
    const edge = smooth(clamp01((.50 - radius) / .10));
    const core = smooth(clamp01((.13 - radius) / .13)) * .85;
    return Math.max(stroke, core) * edge;
  });
}

function makeSoftTexture(THREE) {
  const size = 64;
  return makeTexture(THREE, size, (u, v) => {
    const radius = Math.hypot(u - .5, v - .5) * 2;
    if (radius >= 1) return 0;
    return Math.pow(1 - radius, 1.7) * smooth(clamp01((1 - radius) / .16));
  });
}

// A blush needs a wide, fairly flat core: the soft texture's steep falloff
// leaves only a few pixels of colour when it is laid on a face.
function makeBlushTexture(THREE) {
  const size = 64;
  return makeTexture(THREE, size, (u, v) => {
    const radius = Math.hypot(u - .5, v - .5) * 2;
    if (radius >= 1) return 0;
    return Math.pow(1 - radius, .55) * smooth(clamp01((1 - radius) / .30));
  });
}

function makeDustTexture(THREE) {
  const size = 64;
  const lobes = [
    [.38, .42, .24], [.62, .46, .22], [.50, .62, .20], [.44, .35, .13]
  ];
  return makeTexture(THREE, size, (u, v) => {
    const radius = Math.hypot(u - .5, v - .5) * 2;
    const body = Math.pow(clamp01(1 - radius), 1.5);
    let lumps = 0;
    for (const [cx, cy, r] of lobes) {
      const d = Math.hypot(u - cx, v - cy);
      lumps = Math.max(lumps, clamp01(1 - d / r));
    }
    return clamp01(body * (.55 + .55 * lumps));
  });
}

function makeCrossTexture(THREE) {
  const size = 64;
  const half = .105;
  const stroke = (px, py, ax, ay, bx, by) => {
    const abx = bx - ax;
    const aby = by - ay;
    const length = abx * abx + aby * aby;
    const projection = clamp01(((px - ax) * abx + (py - ay) * aby) / length);
    return Math.hypot(px - (ax + abx * projection), py - (ay + aby * projection));
  };
  return makeTexture(THREE, size, (u, v) => {
    const a = stroke(u, v, .24, .24, .76, .76);
    const b = stroke(u, v, .76, .24, .24, .76);
    const distance = Math.min(a, b);
    const fill = smooth(clamp01((half - distance) / .032));
    // A warm cream rim makes the black X readable on Roxo's dark eye region
    // without turning it into a bright sticker.
    const rim = smooth(clamp01((half + .038 - distance) / .038)) - fill;
    const alpha = clamp01(fill + rim * .9);
    if (alpha < .01) return { r: 0, g: 0, b: 0, a: 0 };
    const core = clamp01(fill * 1.2);
    return {
      r: Math.round(16 * core + 255 * rim * (1 - core)),
      g: Math.round(7 * core + 240 * rim * (1 - core)),
      b: Math.round(7 * core + 214 * rim * (1 - core)),
      a: alpha
    };
  });
}

function readPoint(out, point) {
  if (!point) return out.set(0, 0, 0);
  if (Array.isArray(point)) return out.set(point[0] ?? 0, point[1] ?? 0, point[2] ?? 0);
  if (point.isVector3 || (Number.isFinite(point.x) && Number.isFinite(point.y))) {
    return out.set(point.x, point.y, point.z ?? 0);
  }
  return out.set(0, 0, 0);
}

export function createHitVfx(THREE, {
  scene, actor, bones, camera: defaultCamera = null, eye: eyeOptions = {}
} = {}) {
  if (!THREE) throw new Error('hit-vfx: THREE is required');
  if (!actor) throw new Error('hit-vfx: actor is required');
  const root = scene ?? actor;
  const ownerScene = root.isScene ? root : null;

  // --- bone index -------------------------------------------------------
  const boneIndex = new Map();
  const addBone = (name, bone) => {
    const key = sanitize(name);
    if (key && bone?.isObject3D && !boneIndex.has(key)) boneIndex.set(key, bone);
  };
  if (bones) {
    for (const [name, bone] of Object.entries(bones)) addBone(name, bone);
  }
  actor.traverse?.(node => { if (node.isBone) addBone(node.name, node); });
  const resolveBone = name => {
    const key = sanitize(name);
    const direct = bones?.[name] ?? bones?.[key];
    if (direct?.isObject3D) return direct;
    if (boneIndex.has(key)) return boneIndex.get(key);
    const alias = REGION_BONES[name] ?? REGION_BONES[key] ?? name;
    return boneIndex.get(sanitize(alias)) ?? null;
  };
  const headBone = resolveBone('Head');

  // Meshes used once per redness activation to find the skin/clothing surface
  // under the camera ray (captured before the VFX roots exist, so the ray can
  // never hit our own sprites).
  const bodyMeshes = [];
  actor.traverse?.(node => { if (node.isMesh || node.isSkinnedMesh) bodyMeshes.push(node); });
  const raycaster = new THREE.Raycaster();
  const rayOrigin = new THREE.Vector3();
  const rayDirection = new THREE.Vector3();
  const hitPoint = new THREE.Vector3();

  // --- one-time head calibration ---------------------------------------
  // Roxo (and the other teammate sculpts) have a stylised head: the Head bone
  // sits at the neck, the eyes are 0.18-0.25 m up in bone space and the hair
  // reaches 0.58 m. Fixed anatomy constants from face-rig.js would bury the
  // dizzy ring in the hair and the X decals in the skull. Sample the merged
  // skin once, in head-bone-local metres, exactly like face-rig does.
  function measureHead() {
    const metrics = {
      top: .36, halfWidth: .16, centreX: 0, centreZ: 0,
      eyeSpan: .0455, eyeY: .108, eyeZ: .120, eyeWidth: .050, eyeHeight: .055,
      eyeYaw: .18, measured: false
    };
    if (!headBone) return metrics;
    let skin = null;
    actor.traverse?.(node => {
      if (!skin && node.isSkinnedMesh && node.userData?.regions?.length) skin = node;
    });
    const geometry = skin?.geometry;
    const position = geometry?.attributes?.position;
    const skinIndex = geometry?.attributes?.skinIndex;
    const skinWeight = geometry?.attributes?.skinWeight;
    if (!skin || !position || !skinIndex || !skinWeight) return metrics;
    try {
      actor.updateWorldMatrix?.(true, true);
      skin.skeleton?.update?.();
      const boneIndex = skin.skeleton?.bones?.indexOf(headBone) ?? -1;
      if (boneIndex < 0) return metrics;
      const boneScaleVector = headBone.getWorldScale(new THREE.Vector3());
      const boneScale = (Math.abs(boneScaleVector.x) + Math.abs(boneScaleVector.y) +
        Math.abs(boneScaleVector.z)) / 3 || 1;
      const inverse = headBone.matrixWorld.clone().invert();
      const regions = skin.userData.regions;
      const darkMask = new Uint8Array(position.count);
      for (const region of regions) {
        if (!/_escuro$/i.test(region.material)) continue;
        const end = Math.min(position.count, region.vertexStart + region.vertexCount);
        for (let i = region.vertexStart; i < end; i++) darkMask[i] = 1;
      }
      const point = new THREE.Vector3();
      const box = new THREE.Box3();
      const dark = [];
      for (let i = 0; i < position.count; i++) {
        let weight = 0;
        for (let joint = 0; joint < 4; joint++) {
          if (skinIndex.getComponent(i, joint) === boneIndex) weight += skinWeight.getComponent(i, joint);
        }
        if (weight < .5) continue;
        point.fromBufferAttribute(position, i);
        skin.applyBoneTransform(i, point);
        point.applyMatrix4(skin.matrixWorld);
        point.applyMatrix4(inverse);
        point.multiplyScalar(boneScale);
        box.expandByPoint(point);
        if (darkMask[i]) dark.push(point.clone());
      }
      if (box.isEmpty() || dark.length < 4) return metrics;
      const width = box.max.x - box.min.x;
      metrics.top = box.max.y;
      metrics.halfWidth = Math.max(.08, width / 2);
      metrics.centreX = (box.max.x + box.min.x) / 2;
      metrics.centreZ = (box.max.z + box.min.z) / 2;
      // The dark region can include the mouth on some characters. Split at the
      // widest vertical gap like face-rig so only the eyes are measured.
      let eyes = dark;
      const sorted = [...dark].sort((a, b) => a.y - b.y);
      let cut = 0;
      let gap = 0;
      for (let i = 1; i < sorted.length; i++) {
        if (sorted[i].y - sorted[i - 1].y > gap) { gap = sorted[i].y - sorted[i - 1].y; cut = i; }
      }
      if (gap > .02 && cut > 1 && cut < sorted.length - 1) eyes = sorted.slice(cut);
      const meanX = eyes.reduce((sum, value) => sum + value.x, 0) / eyes.length;
      const sides = [eyes.filter(value => value.x >= meanX), eyes.filter(value => value.x < meanX)];
      const spans = [];
      for (const side of sides) {
        if (!side.length) continue;
        const sideBox = new THREE.Box3();
        for (const value of side) sideBox.expandByPoint(value);
        const size = sideBox.getSize(new THREE.Vector3());
        spans.push({
          x: (sideBox.max.x + sideBox.min.x) / 2,
          y: (sideBox.max.y + sideBox.min.y) / 2,
          z: sideBox.max.z,
          width: Math.max(.01, size.x),
          height: Math.max(.01, size.y)
        });
      }
      if (spans.length !== 2) return metrics;
      const left = spans[0];
      const right = spans[1];
      metrics.eyeSpan = Math.abs((left.x - right.x) / 2);
      metrics.eyeY = (left.y + right.y) / 2;
      metrics.eyeZ = Math.max(left.z, right.z) + .028;
      const eyeWidth = (left.width + right.width) / 2;
      const eyeHeight = (left.height + right.height) / 2;
      metrics.eyeWidth = Math.max(.030, Math.min(.090, eyeWidth * .72));
      metrics.eyeHeight = metrics.eyeWidth;
      metrics.eyeYaw = Math.max(.10, Math.min(.55, Math.atan2(metrics.eyeSpan, metrics.eyeZ) * .75));
      metrics.measured = true;
    } catch { /* leave the conservative default */ }
    return metrics;
  }

  const headMetrics = measureHead();
  // Above the hair, not inside it.
  const dizzyHeight = headMetrics.top + .20;
  const dizzyRadius = Math.max(.20, Math.min(.32, headMetrics.halfWidth * .95));
  const dizzySize = Math.max(.25, Math.min(.36, headMetrics.halfWidth * .95));

  // --- textures + sprite pool ------------------------------------------
  const textures = [
    makeSpiralTexture(THREE), makeSoftTexture(THREE), makeBlushTexture(THREE),
    makeDustTexture(THREE), makeCrossTexture(THREE)
  ];
  const [spiralMap, softMap, blushMap, dustMap, crossMap] = textures;

  // Every sprite owns its material so opacity/colour stay per effect. Only the
  // map and blending swap on activation, so nothing recompiles per frame.
  const pool = [];
  for (let i = 0; i < HIT_VFX_LIMITS.maxSprites; i++) {
    const material = new THREE.SpriteMaterial({
      map: spiralMap, transparent: true, depthWrite: false, depthTest: true,
      toneMapped: false, alphaTest: .01
    });
    const sprite = new THREE.Sprite(material);
    sprite.name = 'hit-vfx-sprite-' + i;
    sprite.visible = false;
    sprite.renderOrder = 20;
    pool.push({ sprite, material, owner: null });
  }
  // Redness is a screen-facing quad rather than a pooled sprite: the pooled
  // SpriteMaterial + map path never reached the framebuffer on the park date
  // (the sprite is in the graph, visible, opaque and never drawn), while the
  // identical mesh + map renders. Three quads cover the 3-patch limit and are
  // billboarded toward the camera every update, exactly like a sprite.
  const rednessQuads = [];
  for (let i = 0; i < HIT_VFX_LIMITS.rednessMax; i++) {
    const material = new THREE.MeshBasicMaterial({
      map: blushMap, color: 0xff2f22, transparent: true, depthWrite: false,
      depthTest: true, side: THREE.DoubleSide, toneMapped: false, opacity: 0
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
    mesh.name = 'hit-vfx-redness-' + i;
    mesh.visible = false;
    mesh.renderOrder = 22;
    rednessQuads.push({ mesh, material, owner: null });
  }
  const qAnchor = new THREE.Quaternion();
  const qCamera = new THREE.Quaternion();

  const liveCount = () => {
    let count = 0;
    for (const slot of pool) if (slot.owner) count++;
    return count;
  };

  // --- anchors ----------------------------------------------------------
  // A bone child inherits the bone's world scale; the anchor cancels it so
  // every local unit below is one metre in every character.
  const anchors = new Map();
  const scaleScratch = new THREE.Vector3();
  function anchorFor(bone) {
    if (!bone) return null;
    const existing = anchors.get(bone);
    if (existing) return existing;
    bone.updateWorldMatrix(true, false);
    const scale = bone.getWorldScale(scaleScratch);
    const average = (Math.abs(scale.x) + Math.abs(scale.y) + Math.abs(scale.z)) / 3 || 1;
    const anchor = new THREE.Group();
    anchor.name = 'hit-vfx-anchor-' + (bone.name || 'bone');
    anchor.scale.setScalar(1 / average);
    bone.add(anchor);
    anchors.set(bone, anchor);
    return anchor;
  }
  function removeAnchor(bone) {
    const anchor = anchors.get(bone);
    if (!anchor) return;
    anchor.removeFromParent();
    anchors.delete(bone);
  }

  let headAnchor = null;
  function ensureHeadAnchor() {
    if (!headAnchor && headBone) headAnchor = anchorFor(headBone);
    return headAnchor;
  }

  // --- shared scratch (never allocate in update) -----------------------
  const cameraWorld = new THREE.Vector3();
  const boneWorld = new THREE.Vector3();
  const toward = new THREE.Vector3();
  const localPoint = new THREE.Vector3();
  const pointScratch = new THREE.Vector3();

  function configureSprite(slot, map, color, blending = THREE.NormalBlending) {
    const material = slot.material;
    // Slots are pooled and their materials are created without a map, so the
    // first map assignment must recompile the sprite shader (USE_MAP). Without
    // needsUpdate three keeps the old program and the sprite samples nothing:
    // the effect is present in the scene graph but never drawn.
    if (material.map !== map) { material.map = map; material.needsUpdate = true; }
    material.color.setHex(color);
    material.blending = blending;
    material.opacity = 0;
    material.rotation = 0;
    slot.sprite.visible = true;
    return slot;
  }

  function release(slot) {
    if (!slot) return;
    slot.owner = null;
    slot.sprite.visible = false;
    slot.sprite.removeFromParent();
    slot.material.opacity = 0;
  }

  // Oldest puff is the first thing evicted when a higher-priority effect needs
  // the budget. Dizzy/redness are never evicted by each other.
  function evictPuff() {
    let oldest = null;
    for (const slot of puffSlots) {
      if (!slot.active) continue;
      if (!oldest || slot.age > oldest.age) oldest = slot;
    }
    if (!oldest) return false;
    releasePuff(oldest);
    return true;
  }

  function acquire() {
    for (const slot of pool) {
      if (!slot.owner) {
        slot.owner = 'pending';
        return slot;
      }
    }
    if (puffSlots.some(slot => slot.active) && evictPuff()) {
      for (const slot of pool) {
        if (!slot.owner) {
          slot.owner = 'pending';
          return slot;
        }
      }
    }
    return null;
  }

  // --- dizzy ring -------------------------------------------------------
  const dizzyRoot = new THREE.Group();
  dizzyRoot.name = 'hit-vfx-dizzy';
  dizzyRoot.visible = false;
  const dizzySprites = [];
  const dizzy = { active: false, level: 0, age: 0, duration: 0, phase: 0, count: 0, opacity: 0, speed: 0 };

  function dizzyCountFor(level) {
    if (level <= .18) return HIT_VFX_LIMITS.dizzyMin;
    if (level <= .62) return HIT_VFX_LIMITS.dizzyMin + 1;
    return HIT_VFX_LIMITS.dizzyMax;
  }

  function syncDizzyRing(level) {
    const wanted = dizzyCountFor(level);
    while (dizzySprites.length > wanted) release(dizzySprites.pop());
    while (dizzySprites.length < wanted) {
      const slot = acquire();
      if (!slot) break;
      slot.owner = 'dizzy';
      configureSprite(slot, spiralMap, 0xff8c1c);
      dizzyRoot.add(slot.sprite);
      dizzySprites.push(slot);
    }
    dizzy.count = dizzySprites.length;
  }

  function stopDizzy() {
    for (const slot of dizzySprites) release(slot);
    dizzySprites.length = 0;
    dizzy.active = false;
    dizzy.count = 0;
    dizzy.opacity = 0;
    dizzyRoot.visible = false;
    dizzyRoot.removeFromParent();
  }

  function startDizzy(level) {
    const anchor = ensureHeadAnchor();
    if (!anchor) return;
    if (!dizzyRoot.parent) anchor.add(dizzyRoot);
    dizzyRoot.visible = true;
    syncDizzyRing(level);
    dizzy.active = true;
    dizzy.age = 0;
    dizzy.duration = DIZZY.duration + DIZZY.durationPerLevel * level;
    dizzy.phase = 0;
    dizzy.opacity = DIZZY.opacity + DIZZY.opacityPerLevel * level;
    dizzy.speed = DIZZY.speed + DIZZY.speedPerLevel * level;
  }

  function dizzyOn(on, level = 1) {
    if (disposed) return;
    if (typeof on === 'number' && level === 1) {
      level = on;
      on = level > 0;
    }
    const next = clamp01(Number.isFinite(level) ? level : 1);
    if (!on || next <= 0) { stopDizzy(); return; }
    dizzy.level = next;
    if (!dizzy.active) {
      startDizzy(next);
    } else {
      // Re-requesting while already dizzy refreshes severity but deliberately
      // keeps the original deadline (T5 owns when the state ends).
      dizzy.opacity = DIZZY.opacity + DIZZY.opacityPerLevel * next;
      dizzy.speed = DIZZY.speed + DIZZY.speedPerLevel * next;
      if (dizzyCountFor(next) !== dizzy.count) syncDizzyRing(next);
    }
  }

  function updateDizzy(dt) {
    if (!dizzy.active) return;
    dizzy.age += dt;
    if (dizzy.age >= dizzy.duration || !dizzySprites.length) { stopDizzy(); return; }
    dizzy.phase += dt * dizzy.speed;
    const level = dizzy.level;
    const radius = dizzyRadius + DIZZY.radiusPerLevel * level;
    const height = dizzyHeight + DIZZY.heightPerLevel * level;
    const size = dizzySize + DIZZY.sizePerLevel * level;
    const left = dizzy.duration - dizzy.age;
    const fade = Math.min(1, dizzy.age / .22, left / .55);
    const opacity = dizzy.opacity * clamp01(fade);
    const spin = dizzy.phase;
    for (let i = 0; i < dizzySprites.length; i++) {
      const angle = spin + i * Math.PI * 2 / dizzySprites.length;
      const sprite = dizzySprites[i].sprite;
      sprite.position.set(
        Math.cos(angle) * radius,
        height + Math.sin(angle * 2 + spin * 1.7) * .012,
        Math.sin(angle) * radius * .58
      );
      sprite.scale.setScalar(size * (1 + .08 * Math.sin(angle * 3 + spin)));
      dizzySprites[i].material.opacity = opacity;
      dizzySprites[i].material.rotation = -angle * .65;
    }
  }

  // --- X eyes -----------------------------------------------------------
  const xRoot = new THREE.Group();
  xRoot.name = 'hit-vfx-x-eyes';
  const xGeometry = new THREE.PlaneGeometry(1, 1);
  const xMaterial = new THREE.MeshBasicMaterial({
    map: crossMap, transparent: true, depthWrite: false, depthTest: true,
    side: THREE.DoubleSide, toneMapped: false, alphaTest: .02,
    color: 0xffffff,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4
  });
  // Measured head-bone-local metres when the actor is a teammate sculpt (Roxo),
  // otherwise the conservative Quaternius male anatomy from face-rig.js.
  const eye = Object.freeze({
    span: headMetrics.eyeSpan, y: headMetrics.eyeY, z: headMetrics.eyeZ,
    size: Math.max(.075, Math.min(.11, headMetrics.eyeWidth * 1.5)),
    yaw: headMetrics.eyeYaw,
    ...eyeOptions
  });
  for (const side of [-1, 1]) {
    const mesh = new THREE.Mesh(xGeometry, xMaterial);
    mesh.name = side < 0 ? 'hit-vfx-x-eye-L' : 'hit-vfx-x-eye-R';
    mesh.position.set(side * eye.span, eye.y, eye.z);
    mesh.rotation.y = side * eye.yaw;
    mesh.scale.setScalar(eye.size);
    mesh.renderOrder = 21;
    xRoot.add(mesh);
  }
  let xOn = false;
  function setX(on) {
    if (disposed) return;
    const next = Boolean(on);
    if (next === xOn) return;
    xOn = next;
    if (next) ensureHeadAnchor()?.add(xRoot);
    else xRoot.removeFromParent();
  }

  // --- localised redness ------------------------------------------------
  const rednessEntries = [];
  function rednessRadius(name, bone) {
    const canonical = REGION_BONES[name] ?? REGION_BONES[sanitize(name)] ?? bone?.name ?? '';
    return REGION_RADIUS[canonical] ?? .080;
  }
  function rednessPatch(name, bone) {
    const canonical = REGION_BONES[name] ?? REGION_BONES[sanitize(name)] ?? bone?.name ?? '';
    const radius = REGION_RADIUS[canonical] ?? .080;
    const preset = REGION_PATCH[canonical] ?? { offset: 1.4, scale: 2.3 };
    if (canonical === 'Head' && headMetrics.measured) {
      // The head bone origin is at the neck; put the flush on the measured
      // face plane so it is never buried inside the skull.
      const blush = headBlushPatch(headMetrics);
      return {
        radius,
        offset: 0,
        scale: blush.scale,
        local: new THREE.Vector3(0, blush.y, blush.z),
        // The blush rides in front of the measured face plane; drawing it over
        // the body avoids the hair/eye geometry z-fighting it away.
        depthTest: false,
        limb: false,
        opacityScale: blush.opacityScale,
        color: 0xff2f22
      };
    }
    // Narrow limbs sit against the torso, so a camera ray often lands on the
    // chest instead of the arm. Keep limb patches on the bone midpoint and
    // draw them over the body; head/torso use the exact raycast surface.
    const limb = /(Arm|Wrist|Leg|Foot)/.test(canonical);
    return {
      radius,
      offset: radius * preset.offset,
      scale: radius * (limb ? 4.6 : preset.scale * 1.2),
      local: null,
      depthTest: !limb,
      limb,
      opacityScale: limb ? 2.4 : 1.3,
      color: limb ? 0xd9170c : 0xff2f22
    };
  }

  function limbLocal(bone, anchor) {
    actor.updateWorldMatrix?.(true, true);
    boneWorld.setFromMatrixPosition(anchor.matrixWorld);
    const child = bone.children.find(node => node.isBone);
    if (child) {
      hitPoint.setFromMatrixPosition(child.matrixWorld);
      boneWorld.lerp(hitPoint, .5);
    }
    anchor.worldToLocal(boneWorld);
    return boneWorld.clone();
  }

  /**
   * Local (bone-anchor) position where the camera ray first meets the body.
   * Computed once when the patch starts, then the patch rides the bone like a
   * decal. This is what keeps redness on the skin instead of floating in front
   * of the vest or hiding inside the torso.
   */
  function surfaceLocal(anchor, bone, radius) {
    if (!cameraReady) return localPoint.set(0, 0, radius).clone();
    actor.updateWorldMatrix?.(true, true);
    for (const mesh of bodyMeshes) if (mesh.isSkinnedMesh) mesh.skeleton?.update?.();
    boneWorld.setFromMatrixPosition(anchor.matrixWorld);
    rayOrigin.copy(cameraWorld);
    rayDirection.copy(boneWorld).sub(rayOrigin);
    const distance = rayDirection.length();
    if (distance < 1e-4) return localPoint.set(0, 0, radius).clone();
    rayDirection.multiplyScalar(1 / distance);
    raycaster.set(rayOrigin, rayDirection);
    raycaster.near = 0;
    raycaster.far = distance + .5;
    const hits = raycaster.intersectObjects(bodyMeshes, false);
    if (hits.length) {
      // 6 mm toward the camera: enough to beat z-fighting without hovering.
      hitPoint.copy(hits[0].point).addScaledVector(rayDirection, -.006);
      anchor.worldToLocal(hitPoint);
      return hitPoint.clone();
    }
    localPoint.copy(boneWorld).addScaledVector(rayDirection, -radius * 2.2);
    anchor.worldToLocal(localPoint);
    return localPoint.clone();
  }
  function stopRedness(entry) {
    if (entry.quad) {
      entry.quad.mesh.removeFromParent();
      entry.quad.mesh.visible = false;
      entry.quad.material.opacity = 0;
      entry.quad.owner = null;
    } else if (entry.slot) release(entry.slot);
    entry.active = false;
    const index = rednessEntries.indexOf(entry);
    if (index >= 0) rednessEntries.splice(index, 1);
  }
  function redness(boneNameOrRegion, strength = 1, ttl = 2.5) {
    if (disposed) return null;
    const amount = clamp01(Number.isFinite(strength) ? strength : 1);
    if (amount <= 0) {
      const existing = rednessEntries.find(item =>
        item.request === boneNameOrRegion || item.bone.name === boneNameOrRegion);
      if (existing) stopRedness(existing);
      return null;
    }
    const bone = resolveBone(boneNameOrRegion);
    if (!bone) return null;
    const life = Math.max(.2, Number.isFinite(ttl) ? ttl : 2.5);
    let entry = rednessEntries.find(item => item.bone === bone);
    if (!entry) {
      const quad = rednessQuads.find(item => !item.owner);
      if (!quad) return null;
      const anchor = anchorFor(bone);
      if (!anchor) return null;
      const patch = rednessPatch(boneNameOrRegion, bone);
      quad.owner = bone;
      quad.material.color.setHex(patch.color);
      quad.material.opacity = 0;
      quad.material.depthTest = patch.depthTest;
      quad.mesh.scale.set(patch.scale, patch.scale, 1);
      quad.mesh.visible = true;
      quad.mesh.parent?.remove(quad.mesh);
      anchor.add(quad.mesh);
      entry = {
        request: boneNameOrRegion, bone, anchor, quad, patch,
        radius: rednessRadius(boneNameOrRegion, bone),
        strength: amount, ttl: life, age: 0, active: true
      };
      rednessEntries.push(entry);
    }
    entry.request = boneNameOrRegion;
    entry.strength = amount;
    entry.ttl = life;
    entry.age = 0;
    entry.radius = rednessRadius(boneNameOrRegion, bone);
    entry.patch = rednessPatch(boneNameOrRegion, bone);
    entry.quad.material.color.setHex(entry.patch.color);
    return {
      bone: bone.name,
      get active() { return entry.active; },
      stop() { if (entry.active) stopRedness(entry); }
    };
  }

  function updateRedness(dt, camera) {
    if (!rednessEntries.length) return;
    for (let i = rednessEntries.length - 1; i >= 0; i--) {
      const entry = rednessEntries[i];
      entry.age += dt;
      if (entry.age >= entry.ttl) { stopRedness(entry); continue; }
      const fadeIn = Math.min(1, entry.age / REDNESS.fadeIn);
      const fadeOut = Math.min(1, (entry.ttl - entry.age) / REDNESS.fadeOut);
      const pulse = .86 + .14 * Math.sin(entry.age * 11.5);
      entry.quad.material.opacity = Math.min(1, REDNESS.opacity * entry.strength *
        entry.patch.opacityScale * clamp01(Math.min(fadeIn, fadeOut)) * pulse);
      // The stored local point is the skin/clothing surface found with one
      // raycast when the patch started; the quad then rides the bone.
      if (!entry.patch.local) {
        entry.patch.local = entry.patch.limb
          ? limbLocal(entry.bone, entry.anchor)
          : surfaceLocal(entry.anchor, entry.bone, entry.radius);
      }
      entry.quad.material.depthTest = entry.patch.depthTest;
      const mesh = entry.quad.mesh;
      mesh.position.copy(entry.patch.local);
      mesh.scale.set(entry.patch.scale, entry.patch.scale, 1);
      // Billboard in world space even though the quad is parented to a bone.
      if (camera?.getWorldQuaternion) {
        entry.anchor.getWorldQuaternion(qAnchor).invert();
        camera.getWorldQuaternion(qCamera);
        mesh.quaternion.copy(qAnchor).multiply(qCamera);
      }
    }
  }

  // --- landing puffs ----------------------------------------------------
  // Fixed slots, recycled forever: a burst never allocates after creation.
  const puffRoot = new THREE.Group();
  puffRoot.name = 'hit-vfx-puffs';
  if (ownerScene) ownerScene.add(puffRoot);
  else root.add(puffRoot);
  const puffSlots = [];
  for (let i = 0; i < HIT_VFX_LIMITS.puffsPerBurst + 2; i++) {
    puffSlots.push({
      active: false, age: 0, life: HIT_VFX_LIMITS.puffLife, seed: i,
      origin: new THREE.Vector3(), drift: new THREE.Vector3(), slot: null
    });
  }

  function releasePuff(entry) {
    if (!entry.active) return;
    release(entry.slot);
    entry.slot = null;
    entry.active = false;
  }

  function puff(point) {
    if (disposed) return false;
    readPoint(pointScratch, point);
    let spawned = 0;
    for (let i = 0; i < HIT_VFX_LIMITS.puffsPerBurst; i++) {
      let entry = null;
      for (const candidate of puffSlots) {
        if (!candidate.active) { entry = candidate; break; }
      }
      if (!entry) break;
      const slot = acquire(1);
      if (!slot) break;
      slot.owner = 'puff';
      configureSprite(slot, dustMap, 0xe9e4d8);
      slot.sprite.material.rotation = (i * 1.7) % (Math.PI * 2);
      puffRoot.add(slot.sprite);
      entry.active = true;
      entry.age = 0;
      entry.life = HIT_VFX_LIMITS.puffLife;
      entry.seed = (entry.seed + 1) % 17;
      entry.slot = slot;
      entry.origin.copy(pointScratch);
      entry.origin.y += .07;
      const angle = i * Math.PI * 2 / HIT_VFX_LIMITS.puffsPerBurst + entry.seed * .5;
      const reach = .09 + .04 * (entry.seed % 3);
      entry.drift.set(
        Math.cos(angle) * reach,
        .05 + .03 * (entry.seed % 4) / 3,
        Math.sin(angle) * reach
      );
      slot.sprite.position.copy(entry.origin);
      slot.sprite.scale.setScalar(HIT_VFX_LIMITS.puffSizeStart);
      slot.material.opacity = 0;
      spawned++;
    }
    return spawned > 0;
  }

  function updatePuffs(dt) {
    for (const entry of puffSlots) {
      if (!entry.active) continue;
      entry.age += dt;
      if (entry.age >= entry.life) { releasePuff(entry); continue; }
      const t = entry.age / entry.life;
      const eased = Math.pow(t, .55);
      entry.slot.sprite.position.set(
        entry.origin.x + entry.drift.x * eased,
        entry.origin.y + entry.drift.y * eased + .10 * t * t,
        entry.origin.z + entry.drift.z * eased
      );
      const size = HIT_VFX_LIMITS.puffSizeStart +
        (HIT_VFX_LIMITS.puffSizeEnd - HIT_VFX_LIMITS.puffSizeStart) * eased;
      entry.slot.sprite.scale.setScalar(size);
      entry.slot.material.opacity = 1.0 * Math.pow(1 - t, 1.35) *
        Math.min(1, entry.age / .06);
      entry.slot.material.rotation += dt * .7;
    }
  }

  // --- frame update -----------------------------------------------------
  function readCamera(camera) {
    const target = camera ?? defaultCamera;
    if (!target) return false;
    const object = target.object3D?.isObject3D ? target.object3D : target;
    if (!object?.isObject3D) return false;
    object.getWorldPosition(cameraWorld);
    return true;
  }

  let disposed = false;
  let cameraReady = false;
  function update(dt, camera) {
    if (disposed) return;
    const step = Number.isFinite(dt) ? Math.max(0, dt) : 0;
    cameraReady = readCamera(camera);
    if (!cameraReady) cameraWorld.set(0, 0, 1);
    updateDizzy(step);
    updateRedness(step, camera);
    updatePuffs(step);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    stopDizzy();
    for (const entry of [...rednessEntries]) stopRedness(entry);
    for (const entry of puffSlots) releasePuff(entry);
    xRoot.removeFromParent();
    xRoot.clear();
    xGeometry.dispose();
    xMaterial.dispose();
    puffRoot.removeFromParent();
    puffRoot.clear();
    for (const slot of pool) {
      release(slot);
      slot.sprite.geometry?.dispose?.();
      slot.material.dispose();
    }
    for (const quad of rednessQuads) {
      quad.mesh.removeFromParent();
      quad.mesh.geometry.dispose();
      quad.material.dispose();
    }
    rednessQuads.length = 0;
    for (const texture of textures) texture.dispose();
    for (const bone of [...anchors.keys()]) removeAnchor(bone);
    pool.length = 0;
    dizzySprites.length = 0;
    rednessEntries.length = 0;
    puffSlots.length = 0;
  }

  const stats = {
    get disposed() { return disposed; },
    get poolSize() { return pool.length; },
    get liveSprites() { return liveCount(); },
    get dizzy() {
      return {
        active: dizzy.active, level: dizzy.level, count: dizzy.count,
        opacity: dizzy.opacity, speed: dizzy.speed, phase: dizzy.phase,
        age: dizzy.age, duration: dizzy.duration,
        remaining: dizzy.active ? Math.max(0, dizzy.duration - dizzy.age) : 0
      };
    },
    get xEyes() { return xOn; },
    get redness() {
      return rednessEntries.map(entry => ({
        bone: entry.bone.name, strength: entry.strength, ttl: entry.ttl,
        age: entry.age, radius: entry.radius
      }));
    },
    get puffs() { return puffSlots.filter(entry => entry.active).length; }
  };

  const roots = { dizzy: dizzyRoot, xEyes: xRoot, puffs: puffRoot, anchors };

  return { dizzy: dizzyOn, xEyes: setX, redness, puff, update, dispose, stats, roots };
}
