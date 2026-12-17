import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { createDogState } from './dog-state.mjs';

const base = `${import.meta.env?.BASE_URL ?? '/'}assets/park/`;

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

let sceneryPromise;
let propsPromise;
let dogPromise;

// ?v busts the headset cache after `npm run assets:optimize:venues`.
export const PARK_SCENERY_URL = base + 'park-scenery.glb?v=2';
export const PARK_PROPS_URL = base + 'park-props.glb?v=2';

export { PARK_SKY } from './park-sky.js';

/** Load the merged static + foliage scenery exactly once. */
export function loadParkScenery() {
  sceneryPromise ??= loader.loadAsync(PARK_SCENERY_URL).catch(error => {
    sceneryPromise = null;
    throw error;
  });
  return sceneryPromise;
}

/** Load every interactive object (one small node each) exactly once. */
export function loadParkProps() {
  propsPromise ??= loader.loadAsync(PARK_PROPS_URL).catch(error => {
    propsPromise = null;
    throw error;
  });
  return propsPromise;
}

/**
 * One quadruped skinned draw, independent of the humanoid NPC solver.
 *
 * Movement is owned by the pure `dog-state.mjs` machine: the dog walks with a
 * walker (leash line from the walker's right wrist to its collar), can be sent
 * to a point, and can hold a forced clip until `resume()`. The dog-poop event
 * later drives it through `goTo`/`play`/`resume` without touching three.js.
 */
export async function loadParkDog(THREE) {
  dogPromise ??= loader.loadAsync(base + 'dalmatian.glb?v=2').catch(error => {
    dogPromise = null;
    throw error;
  });
  const { scene, animations } = await dogPromise;
  const actor = cloneSkeleton(scene);
  actor.name = 'Park Dalmatian';
  actor.scale.setScalar(.74);
  const mixer = new THREE.AnimationMixer(actor);
  const clips = Object.fromEntries(animations.map(clip => [clip.name, mixer.clipAction(clip)]));
  const dog = createDogState({ x: -4.65, z: -2.54 });
  const neckBone = actor.getObjectByName('pescoco') ?? actor.getObjectByName('Pescoco') ??
    actor.getObjectByName('Neck');
  const wristWorld = new THREE.Vector3();
  const collarWorld = new THREE.Vector3();
  const leashPoint = new THREE.Vector3();
  let active = clips.Idle?.play() ?? null;
  let owner = null;
  let leash = null;

  function setClip(name, fade = .22) {
    const next = clips[name] ?? clips.Idle;
    if (!next || next === active) return;
    active?.fadeOut(fade);
    next.reset().fadeIn(fade).play();
    active = next;
  }

  function collarPoint(target = collarWorld) {
    if (neckBone) return neckBone.getWorldPosition(target);
    return target.set(actor.position.x, actor.position.y + .52, actor.position.z);
  }

  function ownerPose() {
    if (!owner) return null;
    return { x: owner.actor.position.x, z: owner.actor.position.z, yaw: owner.actor.rotation.y };
  }

  function updateLeash() {
    if (!leash) return;
    const wrist = owner?.bones?.WristR ?? owner?.bones?.WristL ?? null;
    if (!wrist || dog.mode !== 'walkWithOwner') {
      leash.visible = false;
      return;
    }
    wrist.getWorldPosition(wristWorld);
    collarPoint(collarWorld);
    leashPoint.copy(wristWorld);
    leash.parent.worldToLocal(leashPoint);
    const attribute = leash.geometry.attributes.position;
    attribute.setXYZ(0, leashPoint.x, leashPoint.y, leashPoint.z);
    leashPoint.copy(collarWorld);
    leash.parent.worldToLocal(leashPoint);
    attribute.setXYZ(1, leashPoint.x, leashPoint.y, leashPoint.z);
    attribute.needsUpdate = true;
    leash.visible = true;
  }

  return {
    actor,
    mixer,
    clips,
    get mode() { return dog.mode; },
    get state() { return dog.state; },
    /** Lead the dog from this character's right wrist; the line joins the collar. */
    attachOwner(character, parent = null) {
      owner = character;
      if (parent && !leash) {
        const geometry = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(), new THREE.Vector3()
        ]);
        const material = new THREE.LineBasicMaterial({ color: 0x3d2b1f });
        leash = new THREE.Line(geometry, material);
        leash.name = 'Dalmatian leash';
        leash.frustumCulled = false;
        leash.visible = false;
        parent.add(leash);
      }
      dog.attachOwner(ownerPose());
      return dog.state;
    },
    collarPoint,
    goTo(point, options) { return dog.goTo(point, options); },
    play(clip) { return dog.play(clip); },
    resume() { return dog.resume(); },
    update(dt) {
      const state = dog.update(dt, ownerPose());
      actor.position.set(state.x, .012, state.z);
      actor.rotation.set(0, state.yaw, 0);
      setClip(state.clip);
      // A scripted sprint crosses the park faster than the authored walk
      // cycle, so quicken the clip instead of letting the paws slide.
      if (active?.getClip()?.name === 'Walk')
        active.timeScale = state.scriptSpeed ? Math.min(2.2, state.scriptSpeed / 1.7) : 1;
      mixer.update(dt);
      updateLeash();
    },
    dispose() {
      leash?.removeFromParent();
      leash?.geometry.dispose();
      leash?.material.dispose();
      mixer.stopAllAction();
      mixer.uncacheRoot(actor);
      actor.traverse(node => node.skeleton?.dispose());
    }
  };
}

/**
 * The dog-poop event's grabbable prop (T14). A small soft brown pile, built
 * procedurally: it is not part of Isadora's authored parque.blend, so it has
 * no layout row or GLB node. The venue builds the body, grip zones and profile
 * around this visual and keeps it hidden until the event fires.
 */
export function buildParkPoop(THREE) {
  const material = new THREE.MeshStandardMaterial({ color: 0x5a3a1e, roughness: .94 });
  const group = new THREE.Group();
  group.name = 'poop-visual';
  // A couple of overlapping lumps read as a pile from arm's reach, not a sphere.
  const lumps = [
    { r: .046, x: 0, y: .022, z: 0 },
    { r: .034, x: -.036, y: .013, z: .010 },
    { r: .030, x: .035, y: .012, z: -.008 }
  ];
  for (const lump of lumps) {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(lump.r, 12, 10), material);
    mesh.position.set(lump.x, lump.y, lump.z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return { mesh: group, size: [.112, .055, .112], mass: .05 };
}

export function parkPropNode(gltf, name) {
  const node = gltf?.scene?.getObjectByName(name);
  if (!node) throw new Error('Park prop node missing: ' + name);
  const clone = node.clone(true);
  clone.name = name;
  // Meshopt/quantization encodes the prop scale in the node transform; keep it.
  clone.traverse(child => {
    if (!child.isMesh) return;
    child.castShadow = true;
    child.receiveShadow = true;
  });
  return clone;
}

/**
 * Add the authored park to the venue architecture. The static half is one
 * vertex-coloured mesh; the foliage half uses the shared wind material and
 * gets its sway weights baked from world height, so grass, bushes and canopies
 * all move while trunks stay still.
 *
 * `scenery` is the GLTF cached by `loadParkScenery()` for the whole page, so
 * this mounts clones (geometry shared) and never moves the cached nodes: the
 * venue's dispose removes and frees what it mounted, and the next park date
 * must still find `ParkStatic`/`ParkFoliage` in the cache. Moving them made a
 * second park date mount with no ground, trees or grass.
 */
export function dressParkScenery(THREE, scenery, { architecture, wind }) {
  const sourceStatic = scenery?.scene?.getObjectByName('ParkStatic');
  const foliageMesh = scenery?.scene?.getObjectByName('ParkFoliage');
  const staticMesh = sourceStatic?.clone(true);
  const statics = [];
  if (staticMesh) {
    staticMesh.traverse(mesh => {
      if (!mesh.isMesh) return;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.frustumCulled = true;
      if (mesh.material) {
        mesh.material.side = THREE.DoubleSide;
        mesh.material.roughness = Math.max(.72, mesh.material.roughness ?? .8);
      }
    });
    architecture.add(staticMesh);
    statics.push(staticMesh);
  }
  if (foliageMesh) {
    const source = foliageMesh.isMesh ? foliageMesh : foliageMesh.children.find(child => child.isMesh);
    const mesh = source?.clone();
    if (mesh) {
      // Bake beside the source so the clone sees the same GLTF world scale the
      // original did; `architecture.add` below takes it out again.
      source.parent?.add(mesh);
      applyParkWindToMesh(THREE, mesh, wind);
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      architecture.add(mesh);
      statics.push(mesh);
    }
  }
  return statics;
}

/** Per-vertex sway attributes for the single merged foliage mesh. */
export function applyParkWindToMesh(THREE, mesh, wind, { amplitude = .022 } = {}) {
  if (!mesh?.geometry?.attributes?.position) return mesh;
  const geometry = mesh.geometry;
  const position = geometry.attributes.position;
  const count = position.count;
  const weights = new Float32Array(count);
  const phases = new Float32Array(count);
  const speeds = new Float32Array(count);
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  // Meshopt quantization stores normalized geometry and puts the metre scale
  // on the node; convert local positions to metres before baking sway.
  const scale = mesh.getWorldScale(new THREE.Vector3());
  const sx = Math.abs(scale.x) || 1, sy = Math.abs(scale.y) || 1, sz = Math.abs(scale.z) || 1;
  const minY = (geometry.boundingBox?.min.y ?? 0) * sy;
  const maxY = (geometry.boundingBox?.max.y ?? 1) * sy;
  const height = Math.max(.4, maxY - minY);
  for (let i = 0; i < count; i++) {
    const x = position.getX(i) * sx;
    const y = position.getY(i) * sy;
    const z = position.getZ(i) * sz;
    const above = THREE.MathUtils.clamp((y - minY) / height, 0, 1);
    // Grass and flowers live in the lower 2 m; they get a small but visible
    // sway, while the canopies carry the full amplitude.
    const local = THREE.MathUtils.clamp(y / 8, 0, 1);
    const worldWeight = amplitude * (.22 + .78 * Math.pow(local, 1.55));
    weights[i] = worldWeight / sy;
    phases[i] = x * .13 + z * .09;
    const noise = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
    speeds[i] = .52 + (noise - Math.floor(noise)) * .38 + above * .04;
  }
  geometry.setAttribute('swayWeight', new THREE.BufferAttribute(weights, 1));
  geometry.setAttribute('swayPhase', new THREE.BufferAttribute(phases, 1));
  geometry.setAttribute('swaySpeed', new THREE.BufferAttribute(speeds, 1));
  mesh.material = wind.foliage;
  mesh.material.side = THREE.DoubleSide;
  mesh.name = 'ParkFoliage';
  return mesh;
}

const CLOTH_EDGES = {
  Front: [0, 1],
  Back: [0, -1],
  Left: [-1, 0],
  Right: [1, 0]
};

/**
 * The authored blanket is a static gingham cloth. Instead of the old baked
 * morph targets, one small vertex shader lifts and slides the pulled edge.
 * `setPull` is called every tick by the venue with the blanket pull amount.
 */
export function createParkCloth(THREE, root, { radius = 1.15 } = {}) {
  const mesh = root.isMesh ? root : root?.children?.find(child => child.isMesh) ??
    (() => { let found; root?.traverse?.(child => { if (!found && child.isMesh) found = child; }); return found; })();
  if (!mesh) return null;
  const material = mesh.material.clone();
  material.vertexColors = true;
  material.side = THREE.DoubleSide;
  const uniform = { value: 0 };
  const direction = { value: new THREE.Vector2(0, 1) };
  const radiusUniform = { value: Math.max(.4, radius) };
  material.onBeforeCompile = shader => {
    shader.uniforms.uBlanketPull = uniform;
    shader.uniforms.uBlanketDir = direction;
    shader.uniforms.uBlanketRadius = radiusUniform;
    shader.vertexShader = `uniform float uBlanketPull;
      uniform vec2 uBlanketDir;
      uniform float uBlanketRadius;
    ` + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      float parkEdge = smoothstep(.35, 1.0, dot(position.xz / uBlanketRadius, uBlanketDir));
      transformed.y += parkEdge * uBlanketPull * .18;
      transformed.xz += uBlanketDir * parkEdge * uBlanketPull * .06;
    `);
  };
  material.customProgramCacheKey = () => 'park-blanket-pull-v1';
  mesh.material = material;
  const uniforms = { pull: uniform, direction, radius: radiusUniform };
  mesh.userData.parkCloth = uniforms;
  return {
    uniforms,
    setPull(edge, amount, blend = 1) {
      const vector = CLOTH_EDGES[edge];
      if (!vector) return;
      direction.value.set(vector[0], vector[1]);
      const target = THREE.MathUtils.clamp(Number(amount) || 0, 0, 1);
      uniform.value += (target - uniform.value) * Math.min(1, Math.max(0, blend));
    }
  };
}
