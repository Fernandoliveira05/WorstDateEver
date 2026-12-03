import layout from '../../content/shared/park-layout.json' with { type: 'json' };
import { buildParkSky } from './park-sky.js';
import { bakeParkWind, createParkWind, updateParkWind } from './park-wind.mjs';
import {
  PARK_SKY, createParkCloth, dressParkScenery, loadParkProps, loadParkScenery, parkPropNode
} from './park-scene.js';
import { tabletopGripZones } from './venue-grips.js';

export { updateParkWind };

/**
 * The authored park comes from Isadora's parque.blend. tools/build-park-scene.py
 * turns it into one static GLB, one foliage GLB (both merged into the same
 * file) and one small node per interactive object, and writes park-layout.json
 * with every spawn transform, physics shape and collider. The runtime and the
 * tests read that same JSON so visuals, physics and audio cannot drift.
 */
export const PARK_LAYOUT = layout;

export const PARK_PROP_TABLE = layout.props.map(entry => ({
  id: entry.id,
  model: entry.node,
  node: entry.node,
  position: entry.position,
  size: entry.size,
  shapes: entry.shapes,
  mass: entry.mass,
  material: entry.material,
  grip: entry.grip,
  graspCategory: entry.graspCategory,
  audioId: entry.audioId,
  breakSpeed: entry.breakSpeed ?? undefined,
  edible: entry.edible,
  cloth: Boolean(entry.cloth),
  container: entry.container
}));

export const PARK_COLLIDER_TABLE = layout.colliders.map(collider => ({ ...collider }));

export const PARK_RESET_BOUNDS = Object.freeze({
  minX: -16, maxX: 16, minY: -.25, minZ: -20, maxZ: 12
});

export const PARK_WIND_IDS = ['park-foliage'];
export const PARK_AMBIENCE_ANCHORS = (layout.ambienceAnchors ?? []).map(entry => ({ ...entry }));

const softEdge = (zone_id, anchor, normal, tangent) => ({
  zone_id, bone_or_mesh: 'park-blanket', type: 'edge',
  left_hand_allowed: true, right_hand_allowed: true,
  local_position_m: anchor, local_normal: normal, local_tangent: tangent,
  approach_half_angle_deg: 145, finger_pose: 'soft_pinch', two_hand_role: 'none'
});

function blanketZones([width, height, depth]) {
  const y = -height / 2 + .010;
  return [
    softEdge('Front', [0, y, depth * .49], [0, 0, 1], [1, 0, 0]),
    softEdge('Back', [0, y, -depth * .49], [0, 0, -1], [1, 0, 0]),
    softEdge('Left', [-width * .49, y, 0], [-1, 0, 0], [0, 0, 1]),
    softEdge('Right', [width * .49, y, 0], [1, 0, 0], [0, 0, 1])
  ];
}

function basketZones([width, height, depth]) {
  const top = height / 2 - .025;
  const zone = (zone_id, anchor, normal, tangent, finger_pose) => ({
    zone_id, bone_or_mesh: 'park-basket', type: 'surface',
    left_hand_allowed: true, right_hand_allowed: true,
    local_position_m: anchor, local_normal: normal, local_tangent: tangent,
    approach_half_angle_deg: 120, finger_pose, two_hand_role: 'either'
  });
  return [
    zone('handle', [0, top, 0], [0, 1, 0], [1, 0, 0], 'handle_hook'),
    zone('left-side', [-width * .48, -.02, 0], [-1, 0, 0], [0, 1, 0], 'power'),
    zone('right-side', [width * .48, -.02, 0], [1, 0, 0], [0, 1, 0], 'power'),
    zone('front', [0, -.02, depth * .48], [0, 0, 1], [0, 1, 0], 'power'),
    zone('back', [0, -.02, -depth * .48], [0, 0, -1], [0, 1, 0], 'power')
  ];
}

/**
 * Load the authored interactive objects from the park GLB and turn each layout
 * row into the same spread entry shape the venue already understands:
 * { id, model, position, size, shapes, mass, material, grip_zones, ... }.
 * The GLB node origin is the object's base centre, so the visual child is
 * shifted down by half its height to sit around the physics body centre.
 */
export async function loadPicnicSpread(THREE) {
  const [scenery, props] = await Promise.all([loadParkScenery(), loadParkProps()]);
  const spread = layout.props.map(entry => {
    const visual = parkPropNode(props, entry.node);
    // The GLB node keeps the quantization transform; the wrapper shifts the
    // base-centred geometry down so it sits around the physics body centre.
    const holder = new THREE.Group();
    holder.name = entry.id + '-visual';
    holder.position.y = -entry.size[1] / 2;
    holder.add(visual);
    const model = new THREE.Group();
    model.name = entry.id;
    model.position.fromArray(entry.position);
    model.add(holder);
    model.traverse(child => {
      if (!child.isMesh) return;
      child.castShadow = true;
      child.receiveShadow = true;
    });

    let cloth = null;
    if (entry.cloth) {
      cloth = createParkCloth(THREE, visual, {
        radius: Math.max(.4, Math.max(entry.size[0], entry.size[2]) / 2)
      });
    }
    const grip_zones = entry.cloth ? blanketZones(entry.size) :
      entry.id === 'picnic_basket' ? basketZones(entry.size) :
        tabletopGripZones(entry.grip, entry.size);

    return {
      ...entry,
      model,
      visual,
      cloth: Boolean(entry.cloth),
      shapes: entry.shapes,
      grip_zones,
      lids: [],
      setPull: cloth?.setPull,
      bottom: entry.position[1] - entry.size[1] / 2
    };
  });
  // The venue adds these meshes to `architecture` (not `tableProps`) in
  // buildPicnicPark, where the wind and batching roots already exist.
  spread.scenery = scenery;
  return spread;
}

/**
 * Add the static/foliage scenery and the park sky, then hand the fitted static
 * colliders to the venue's physics world.
 */
export function buildPicnicPark(THREE, { architecture, scenery } = {}) {
  buildParkSky(THREE, architecture, PARK_SKY, { meadow: false, skyline: false });
  const wind = createParkWind(THREE);
  if (scenery) {
    dressParkScenery(THREE, scenery, { architecture, wind });
  } else {
    // Last-resort backdrop: never leave the player floating in the void if the
    // GLB fails to load. The layout-driven props simply do not spawn.
    const fallback = new THREE.Mesh(new THREE.CircleGeometry(60, 48),
      new THREE.MeshStandardMaterial({ color: 0x7e9559, roughness: .95 }));
    fallback.rotation.x = -Math.PI / 2;
    fallback.receiveShadow = true;
    architecture.add(fallback);
  }
  // Stable scene nodes for the 3D ambience emitters. The audio runtime resolves
  // each `anchor` by name inside the venue group, so these survive batching and
  // the position in audio-design.json stays a portable fallback.
  const anchors = [];
  for (const entry of PARK_AMBIENCE_ANCHORS) {
    const anchor = new THREE.Object3D();
    anchor.name = entry.id;
    anchor.position.fromArray(entry.position);
    anchor.userData.ambience = entry.label;
    architecture.add(anchor);
    anchors.push(anchor);
  }
  const colliders = PARK_COLLIDER_TABLE.map(collider => ({
    ...collider,
    position: [...collider.position],
    ...(collider.size ? { size: [...collider.size] } : {})
  }));
  return { colliders, props: [], wind, anchors };
}

// Kept for callers that document the animated scenery by name.
export const PARK_ANIMATED = Object.freeze({
  foliage: ['trees', 'bushes', 'flowers', 'grass', 'clover'],
  cloth: ['picnic_blanket']
});

// Re-exported so old imports of the bake helper keep working in tests.
export { bakeParkWind };
