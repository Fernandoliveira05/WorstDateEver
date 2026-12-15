/**
 * Cannon/three glue shared by the date scenes.
 *
 * The bedroom owns the full physical-hand runtime. Venues, the authored cantina
 * and the park already build their own cannon world and grab pipeline; this
 * module brings **those** bodies onto the same interaction catalog without
 * duplicating mass/material tables:
 *
 *  - one `CANNON.Material` per catalog material and every pair of
 *    `ContactMaterial`s (the same helper the bedroom uses);
 *  - each prop body receives its resolved profile, profile id, material,
 *    damping and sleep policy;
 *  - container profiles replace a single tableware box with support/hollow
 *    compound colliders built by `containers.mjs`;
 *  - `createLiquidRuntime` receives an adapter over the venue props, so glass
 *    and cups reuse the bedroom's gravity-aligned surface, slosh, pour and
 *    drinking logic;
 *  - `observeImpacts` publishes the shared `impact` event, which is what the
 *    material audio bus (Agent C) consumes.
 *
 * Runtime state stays on the prop (`profile`, `breakSpeed`, `container`); the
 * resolved profile itself is never mutated.
 */
import * as CANNON from 'cannon-es';
import { authorBodyMass } from '../physics-world.mjs';
import { createCannonMaterialSet, hasInteractable, interactableProfile } from '../interaction/profiles.mjs';
import { observeImpacts } from '../interaction/events.mjs';
import { hollowBoxShapes, plateShapes } from '../interaction/containers.mjs';
import { createLiquidRuntime } from '../interaction/liquid-runtime.mjs';

export function createSceneProfileRuntime(CANNON_NS = CANNON, world, { strength = 1 } = {}) {
  const { materials, contacts } = createCannonMaterialSet(CANNON_NS);
  for (const contact of contacts) world.addContactMaterial(contact);
  const missing = new Set();

  function resolve(id) {
    if (!id || !hasInteractable(id)) return null;
    return interactableProfile(id, { strength });
  }

  function apply(body, profile) {
    const physics = profile?.modules.PhysicsBody;
    if (!body || !physics) return body;
    body.material = materials[physics.material];
    body.linearDamping = physics.linearDamping;
    body.angularDamping = physics.angularDamping;
    body.allowSleep = body.type === CANNON_NS.Body.DYNAMIC && physics.allowSleep;
    const mass = physics.mass > 0 ? physics.mass : body.mass;
    authorBodyMass(body, mass, physics.allowSleep);
    body.userData = {
      ...body.userData,
      profile,
      profileId: profile.id,
      interactionId: profile.id,
      soundMaterial: physics.material
    };
    return body;
  }

  return {
    resolve,
    apply,
    materials,
    noteMissing(id) {
      if (id) missing.add(id);
    },
    get missing() { return [...missing]; }
  };
}

function quaternionFromArray(CANNON_NS, value = [0, 0, 0, 1]) {
  return new CANNON_NS.Quaternion(value[0], value[1], value[2], value[3]);
}

function addShape(CANNON_NS, body, shape) {
  body.addShape(
    new CANNON_NS.Box(new CANNON_NS.Vec3(shape.size[0] / 2, shape.size[1] / 2, shape.size[2] / 2)),
    new CANNON_NS.Vec3(...shape.position),
    quaternionFromArray(CANNON_NS, shape.rotation)
  );
}

/** Replace a tableware/container body's single box with its authored compound. */
export function applyContainerShapes(CANNON_NS, body, size, container) {
  if (!body || !container?.enabled || !Array.isArray(size)) return false;
  const [original] = body.shapes;
  if (body.shapes.length !== 1 || !(original instanceof CANNON_NS.Box)) return false;
  const originalCenter = body.shapeOffsets[0].clone();
  const rotation = body.shapeOrientations[0].clone();
  // Preserve the authored box for full-box colliders (centered or
  // bottom-origin), but a park "base" collider (the crate/bowl bottom slab) is
  // only a proxy: using its 5-12 mm height for the hollow walls produced
  // negative wall extents and let a tumbling crate sink below the grass. Use
  // the full prop size and the body origin (the scene prop's visual centre)
  // for those base shapes.
  const authoredSize = original.halfExtents.toArray().map(half => half * 2);
  const kind = container.kind ?? 'box';
  const hollow = container.hollow !== false &&
    ['basket', 'crate', 'bowl', 'bucket', 'box'].includes(kind);
  const baseProxy = hollow && authoredSize.some((value, axis) =>
    Math.abs(value - size[axis]) > 1e-3);
  const dimensions = baseProxy ? [...size] : authoredSize;
  const center = baseProxy ? new CANNON_NS.Vec3(0, 0, 0) : originalCenter;
  let shapes = null;
  if (kind === 'plate' || kind === 'support') {
    shapes = plateShapes({ size: dimensions, position: [0, 0, 0] });
  } else if (hollow) {
    const thickness = Math.max(.006, Math.min(...dimensions) * .075);
    shapes = hollowBoxShapes(dimensions, thickness, [0, -dimensions[1] / 2, 0]);
  }
  if (!shapes?.length) return false;
  for (const shape of [...body.shapes]) body.removeShape(shape);
  for (const shape of shapes) {
    const position = rotation.vmult(new CANNON_NS.Vec3(...shape.position));
    position.vadd(center, position);
    addShape(CANNON_NS, body, {
      ...shape,
      position: position.toArray(),
      rotation: rotation.mult(quaternionFromArray(CANNON_NS, shape.rotation)).toArray()
    });
  }
  body.updateBoundingRadius();
  body.aabbNeedsUpdate = true;
  return true;
}

/**
 * Attach a resolved profile to a venue/park prop. The authoring layout still
 * provides the collider shape; the catalog is the single source for material,
 * mass, damping, grab limits, break speed and container/liquid modules.
 */
export function applyScenePropProfile(prop, profile, runtime, { CANNON_NS = CANNON } = {}) {
  if (!prop?.body || !profile) return false;
  const physics = profile.modules.PhysicsBody;
  prop.profile = profile;
  prop.profileId = profile.id;
  prop.material = physics?.material ?? prop.material;
  const damage = profile.modules.DamageProfile;
  if (damage) prop.breakSpeed = damage.breakSpeed;
  const container = profile.modules.Container;
  if (container?.enabled) {
    prop.container = container;
    if (prop.size && !prop.cloth && (container.supportSurface || container.hollow))
      applyContainerShapes(CANNON_NS, prop.body, prop.size, container);
  }
  runtime.apply(prop.body, profile);
  prop.body.userData.soundMaterial = prop.material;
  prop.body.userData.interactionId = prop.id;
  return true;
}

/**
 * Attach static structure/furniture bodies so they also publish a material.
 *
 * A scene builder may tag a body with an explicit non-default surface before
 * this runs (the park lawn is tagged `soundMaterial: 'grass'`). Those tags win
 * over the generic `venue-structure` fallback so the ground keeps grass
 * physics/audio instead of silently becoming tile.
 */
export function applyStaticSceneProfiles(world, runtime, {
  fallback = 'venue-furniture-wood', structure = 'venue-structure',
  surfaceProfiles = { grass: 'park-ground-grass' }
} = {}) {
  const bodies = [];
  for (const body of world.bodies) {
    if (body.userData?.profileId) continue;
    const requested = body.userData?.sceneProfileId;
    if (requested) {
      const profile = runtime.resolve(requested);
      if (profile) { runtime.apply(body, profile); bodies.push(body); }
      continue;
    }
    const soundMaterial = body.userData?.soundMaterial;
    const surfaceProfileId = soundMaterial ? surfaceProfiles[soundMaterial] : null;
    if (surfaceProfileId) {
      const profile = runtime.resolve(surfaceProfileId);
      if (profile) { runtime.apply(body, profile); bodies.push(body); continue; }
    }
    const wood = soundMaterial === 'wood';
    const profileId = body.mass > 0 ? null : wood ? fallback : structure;
    if (!profileId) continue;
    const profile = runtime.resolve(profileId);
    if (!profile) continue;
    runtime.apply(body, profile);
    bodies.push(body);
  }
  return bodies;
}

/**
 * Adapter from the venue prop array to the liquid runtime's expected map.
 * `active` is a getter so a broken/eaten vessel stops rendering its surface
 * without needing a second event path.
 */
export function createSceneLiquids(THREE, root, props, events, options) {
  const map = new Map();
  for (const prop of props) {
    const module = prop.profile?.modules.LiquidContainer;
    if (!module?.interior?.length || !prop.mesh || !prop.body) continue;
    const entry = {
      def: { id: prop.id },
      object: prop.mesh,
      body: prop.body,
      profile: prop.profile
    };
    Object.defineProperty(entry, 'active', {
      get: () => !prop.broken && prop.mesh.visible !== false
    });
    map.set(prop.id, entry);
  }
  if (!map.size) return { vessels: map, tick() {}, dispose() {} };
  const runtime = createLiquidRuntime(THREE, root, map, events, options);
  // Mirror the bedroom physics props, where the live fill state lives on the
  // prop itself (`prop.liquid.fillL`), so venue code and QA can read/refill a
  // vessel without reaching into the runtime closure.
  for (const prop of props) {
    const entry = map.get(prop.id);
    if (entry) prop.liquid = entry.liquid;
  }
  // The venue prop array is private to the scene builder; hang the vessel map
  // off the table group so debug/QA tools can find a live fill state by name.
  root.userData.liquidVessels = map;
  return { vessels: map, tick: (dt, mouth) => runtime.tick(dt, mouth), dispose() {} };
}

/** Install the shared impact bus for a date scene's cannon world. */
export function createSceneEvents(world, events, options) {
  const watch = observeImpacts(world, events, options);
  for (const body of world.bodies) watch(body);
  world.addEventListener('addBody', ({ body }) => watch(body));
}

/** Find the nearest non-overlapping placement of a loose prop on a table. */
export function tabletopPlacement(wanted, size, table, props) {
  const half = size.map(n => n / 2);
  const surface = table.position[1] + table.size[1] / 2;
  const y = surface + half[1];
  const axes = [0, 2].map(axis => {
    const reach = table.size[axis] / 2 - half[axis];
    return [table.position[axis] - reach, table.position[axis] + reach];
  });
  if (axes.some(([min, max]) => min > max)) return null;
  // The closest free point lies on a footprint edge, the table boundary,
  // or at the requested coordinates.
  const clearance = .002;
  const blockers = props.filter(prop => prop.size &&
    prop.position[1] + prop.size[1] / 2 > surface &&
    prop.position[1] - prop.size[1] / 2 < y + half[1]).map(prop =>
    [0, 2].map(axis => {
      const reach = (prop.size[axis] + size[axis]) / 2 + clearance;
      return [prop.position[axis] - reach, prop.position[axis] + reach];
    }));
  const candidates = axes.map(([min, max], i) => [
    Math.min(max, Math.max(min, wanted[i * 2])),
    min, max, ...blockers.flatMap(bounds => bounds[i]).filter(edge => edge >= min && edge <= max)
  ]);
  let best = null, nearest = Infinity;
  for (const x of candidates[0]) {
    for (const z of candidates[1]) {
      if (blockers.some(([[left, right], [near, far]]) => x > left && x < right && z > near && z < far))
        continue;
      const distance = (x - wanted[0]) ** 2 + (z - wanted[2]) ** 2;
      if (distance < nearest) {
        best = [x, y, z];
        nearest = distance;
      }
    }
  }
  return best;
}

/** Fit the Cantina's prop supports to the exported counter and cruet tray. */
export function fitCantinaSupports(THREE, { room, layout }) {
  const ray = new THREE.Raycaster(undefined, new THREE.Vector3(0, -1, 0), 0, .04);
  const sample = (mesh, [x, y, z]) => {
    ray.ray.origin.set(x, y + ray.far / 2, z);
    return ray.intersectObject(mesh, true)[0]?.point.y;
  };
  const colliders = layout.colliders.map(collider => {
    if (collider.type !== 'bar') return collider;
    const [cx, cy, cz] = collider.position;
    const [width, height, depth] = collider.size;
    const top = cy + height / 2;
    const bottom = cy - height / 2;
    const rest = layout.props.find(({ position: [x, y, z] }) =>
      Math.abs(x - cx) <= width / 2 && Math.abs(z - cz) <= depth / 2 &&
      Math.abs(y - top) <= height * .05);
    const fitted = rest && sample(room, rest.position);
    return fitted === undefined ? collider : {
      ...collider, position: [cx, (bottom + fitted) / 2, cz],
      size: [width, fitted - bottom, depth]
    };
  });

  const holder = room.getObjectByName('CantinaCruetHold');
  if (holder) {
    const bounds = new THREE.Box3().setFromObject(holder, true);
    const { min, max } = bounds;
    const rest = layout.props.find(({ position: [x, y, z] }) =>
      x >= min.x && x <= max.x && z >= min.z && z <= max.z && y >= min.y && y <= max.y);
    const top = rest && sample(holder, rest.position);
    if (top > min.y) colliders.push({
      type: 'cruet-tray', position: [(min.x + max.x) / 2, (min.y + top) / 2, (min.z + max.z) / 2],
      size: [max.x - min.x, top - min.y, max.z - min.z]
    });
  }
  return colliders;
}
