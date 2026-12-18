import { assetRegistry } from './asset-registry.mjs';

// Authored grips for the rigid bedroom props. Every zone sits on the collider
// surface (or on the real mesh handle) with an outward normal, a tangent along
// the edge the fingers curl over, and a finger pose that matches the way the
// object is actually picked up. The approach cone is deliberately wide so a
// natural reach from any side finds a zone instead of falling back to the
// generic size heuristic.
const APPROACH = 105;

function zone(zone_id, local_position_m, local_normal, local_tangent, finger_pose, extra = {}) {
  return {
    zone_id,
    left_hand_allowed: true,
    right_hand_allowed: true,
    local_position_m,
    local_normal,
    local_tangent,
    approach_half_angle_deg: extra.approach_half_angle_deg ?? APPROACH,
    approach_weight: extra.approach_weight ?? .008,
    finger_pose,
    ...extra
  };
}

const normalized = ([x, y, z]) => {
  const length = Math.hypot(x, y, z) || 1;
  return [x / length, y / length, z / length];
};

// Colliders that do not match the visible model. Zones follow the model the
// player sees, so the hand closes on the real ring, cover or bottle.
const visualHalf = {
  wde_133: [.036, .009, .032], // keys: the ring is smaller than its collider
  wde_131: [.12, .024, .105]   // notebook: covers overhang the collider in depth
};

function boxHalf(def, index = 0) {
  return (index === 0 && visualHalf[def.id]) || def.shapes[index].size.map(value => value / 2);
}

function boxCenter(def, index = 0) {
  return def.shapes[index].position;
}

// Contact-guided wrap: the hand solver fits each digit to the object surface
// around the collider centre with the palm seated on the surface.
function surfaceGrip(center_m, extra = {}) {
  return { center_m, axis: [0, 1, 0], thumb_search: true, thumb_radius_m: .009, finger_radius_m: .009,
    fit: true, seed_curl: .30, ...extra };
}

// Eight zones around the vertical faces of a box. The anchor is projected
// onto the rectangle so it lies on the collider, never at a corner outside it.
// Zones around the vertical sides. Round props (mug, plate, bottles) put
// every anchor on the circle with a radial normal. Box props project the
// anchor onto the rectangle and use the normal of the face it lands on, so a
// diagonal zone never floats off a round rim or tilts the palm off a face.
function boxSides(def, { count = 8, index = 0, finger_pose = 'power', tangent = 'up', round = false,
  reach_m = .095, clearance_m = .035, approach = APPROACH, offset_y = 0, two_hand_role } = {}) {
  const half = boxHalf(def, index);
  const center = boxCenter(def, index);
  const radius = Math.min(half[0], half[2]);
  return Array.from({ length: count }, (_, i) => {
    const angle = 2 * Math.PI * i / count;
    const x = Math.cos(angle), z = Math.sin(angle);
    let anchor, normal;
    if (round) {
      anchor = [x * radius, z * radius];
      normal = [x, 0, z];
    } else {
      const onX = Math.abs(x) / half[0] >= Math.abs(z) / half[2] - 1e-9;
      const scale = 1 / Math.max(Math.abs(x) / half[0], Math.abs(z) / half[2]);
      anchor = [x * scale, z * scale];
      normal = onX ? [Math.sign(x), 0, 0] : [0, 0, Math.sign(z)];
    }
    const edge = tangent === 'edge' ? [-normal[2], 0, normal[0]] : [0, 1, 0];
    return zone(`side-${i}`, [center[0] + anchor[0], center[1] + offset_y, center[2] + anchor[1]],
      normal, edge, finger_pose, { reach_m, clearance_m, approach_half_angle_deg: approach,
        ...(two_hand_role ? { two_hand_role } : {}) });
  });
}

// Zones for the four straight faces of a box, with the tangent running along
// that face's long edge. Used by the flat, board-like props.
function boxEdges(def, { index = 0, finger_pose = 'flat_edge', reach_m = .10, clearance_m = .042,
  approach = APPROACH, offset_y = 0, two_hand_role = 'either' } = {}) {
  const half = boxHalf(def, index);
  const center = boxCenter(def, index);
  return [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]].map(([x, , z], i) => {
    const alongX = x !== 0;
    return zone(`edge-${i}`, [center[0] + x * half[0], center[1] + offset_y, center[2] + z * half[2]],
      [x, 0, z], alongX ? [0, 0, 1] : [1, 0, 0], finger_pose,
      { reach_m, clearance_m, approach_half_angle_deg: approach, two_hand_role });
  });
}

// The approach direction selects the edge. The grasp itself runs across
// that edge, with the palm above or below the panel and the wrist outside.
function acrossEdge(entry, palmNormal = [0, -1, 0]) {
  return { ...entry, local_wrist_direction: entry.local_normal, local_palm_normal: palmNormal };
}

export function wardrobeHandleZone(bounds, center, { outward = 1 } = {}) {
  // The visible rail is as deep as it is wide. The rest of the handle
  // bounds belong to its two mounts, leaving a gap to the door.
  const half = (bounds.max[0] - bounds.min[0]) / 2;
  const yHalf = (bounds.max[1] - bounds.min[1]) / 2;
  if (outward < 0) {
    const front = bounds.min[2];
    const rail = [center[0], center[1], front + half];
    return zone('handle', [center[0], center[1], front], [0, 0, -1], [0, 1, 0],
      'handle_hook', { reach_m: .135, clearance_m: .022, thumb_up: true, lateral_m: -.009,
        contact_grip: { center_m: rail, bar_half_extents_m: [half, yHalf, half],
          finger_direction: [0, 0, 1], finger_radius_m: .007,
          thumb_station_m: .030, thumb_search: true } });
  }
  const rail = [center[0], center[1], bounds.max[2] - half];
  return zone('handle', [center[0], center[1], bounds.max[2]], [0, 0, 1], [0, 1, 0],
    'handle_hook', { reach_m: .135, clearance_m: .022, thumb_up: true, lateral_m: -.009,
      contact_grip: { center_m: rail, bar_half_extents_m: [half, yHalf, half],
        finger_direction: [0, 0, -1], finger_radius_m: .007,
        thumb_station_m: .030, thumb_search: true } });
}

function cap(def, { position, normal, tangent = [1, 0, 0], finger_pose = 'power',
  reach_m = .095, clearance_m = .035, approach = APPROACH, secondary = false } = {}) {
  return zone('top', position, normal, tangent, finger_pose,
    { reach_m, clearance_m, approach_half_angle_deg: approach,
      ...(secondary ? { two_hand_role: 'either' } : {}) });
}

function bottomCap(def, options) {
  return { ...cap(def, options), zone_id: 'bottom' };
}

function sphereZones(def, { finger_pose = 'power', reach_m = .06, clearance_m = .036 } = {}) {
  const shape = def.shapes[0];
  const radius = Math.max(...shape.size) / 2;
  const center = shape.position;
  return [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0], [0, -1, 0]].map(([x, y, z], i) =>
    zone(`sphere-${i}`, [center[0] + x * radius, center[1] + y * radius, center[2] + z * radius],
      [x, y, z], y ? [1, 0, 0] : [0, 1, 0], finger_pose,
      { reach_m, clearance_m, contact_grip: surfaceGrip(center) }));
}

// The mug's real handle is on local -X (the "Alça curva" mesh spans roughly
// x -0.080..-0.037 in the wde_78 node). The hook zone wraps that handle while
// the radial body zones let either hand hold the cup from every other side.
function mugZones(def) {
  const half = boxHalf(def);
  const handleOuter = -half[0] - .022;
  const handle = zone('handle', [handleOuter, -.006, 0], [-1, 0, 0], [0, 1, 0], 'handle_hook',
    { reach_m: .150, clearance_m: .026, approach_half_angle_deg: 85, approach_weight: .004,
      thumb_up: true, lateral_m: -.010, contact_grip: { center_m: [-half[0] - .023, .005, 0],
        finger_direction: [1, 0, 0], finger_radius_m: .007, thumb_direction: [-1, 0, 0],
        thumb_station_m: .028, thumb_search: true } });
  return [handle, ...boxSides(def, { round: true, reach_m: .142, clearance_m: .023, tangent: 'edge', offset_y: -.024 })
    .map(entry => ({ ...entry, thumb_up: true, contact_grip: { center_m: [0, -.032, 0], axis: [0, 1, 0],
      thumb_station_m: .010, thumb_search: true } })),
    cap(def, { position: [0, half[1], 0], normal: [0, 1, 0], tangent: [1, 0, 0] })];
}

function stampZones(def) {
  const half = boxHalf(def);
  const knob = def.shapes[1];
  const radius = Math.max(...knob.size) / 2;
  const top = zone('knob', [knob.position[0], knob.position[1] + radius, knob.position[2]],
    [0, 1, 0], [1, 0, 0], 'handle_hook',
    { reach_m: .06, clearance_m: .036, approach_half_angle_deg: 100,
      contact_grip: surfaceGrip(knob.position) });
  const sides = topEdgeZones(def, { finger_pose: 'power', reach_m: .03, clearance_m: .06,
    prefix: 'side', pinch_like: true, approach: APPROACH });
  return [...sides, top];
}

function mouseZones(def) {
  const half = boxHalf(def);
  return [
    ...boxSides(def, { finger_pose: 'palm_support', reach_m: .072, clearance_m: .032, tangent: 'edge' }),
    cap(def, { position: [0, half[1], 0], normal: [0, 1, 0], tangent: [0, 0, 1],
      finger_pose: 'palm_support', reach_m: .07, clearance_m: .032 })
  ];
}

function plateZones(def) {
  const half = boxHalf(def);
  return [
    ...boxSides(def, { round: true, finger_pose: 'flat_edge', reach_m: .139, clearance_m: .045, tangent: 'edge',
      two_hand_role: 'either' }).map(entry => ({
      ...acrossEdge(entry), contact_grip: {
        center_m: entry.local_position_m.map((coordinate, i) => coordinate - entry.local_normal[i] * .012),
        thumb_direction: [0, 1, 0], thumb_station_m: 0, thumb_search: true
      }
    })),
    cap(def, { position: [0, half[1], 0], normal: [0, 1, 0], tangent: [0, 0, 1],
      finger_pose: 'palm_support', reach_m: .072, clearance_m: .034 }),
    bottomCap(def, { position: [0, -half[1], 0], normal: [0, -1, 0], tangent: [0, 0, 1],
      finger_pose: 'palm_support', reach_m: .072, clearance_m: .034 })
  ];
}

function notebookZones(def) {
  const half = boxHalf(def);
  return [
    ...boxEdges(def, { finger_pose: 'flat_edge', reach_m: .126, clearance_m: .050 }).map(entry => acrossEdge(entry)),
    cap(def, { position: [0, half[1], 0], normal: [0, 1, 0], tangent: [1, 0, 0],
      finger_pose: 'flat_edge', reach_m: .085, clearance_m: .04, secondary: true })
  ];
}

function keyboardZones(def) {
  const half = boxHalf(def);
  return [
    ...boxEdges(def, { finger_pose: 'flat_edge', reach_m: .11, clearance_m: .046 }),
    cap(def, { position: [0, half[1], 0], normal: [0, 1, 0], tangent: [1, 0, 0],
      finger_pose: 'flat_edge', reach_m: .09, clearance_m: .042, secondary: true })
  ];
}

function keysZones(def) {
  // A precision pose keeps the palm down and the thumb/index pinching the
  // ring. Vertical normals would collapse the thumb axis, so the flat faces
  // are picked from the sides even on a top-down reach.
  return boxSides(def, { count: 8, finger_pose: 'precision', reach_m: .105, clearance_m: .04 });
}

function pencilZones(def) {
  const half = boxHalf(def);
  const zones = [];
  for (const x of [-half[0] * .72, 0, half[0] * .72])
    for (const z of [1, -1])
      zones.push(zone(`shaft-${x.toFixed(3)}-${z}`, [x, 0, z * half[2]],
        [0, 0, z], [1, 0, 0], 'precision', { reach_m: .10, clearance_m: .04 }));
  // The ends are also part of the pencil: pinching an end is how a hand starts
  // a pencil grip when the reach comes straight down the shaft.
  for (const sign of [-1, 1])
    zones.push(zone(sign < 0 ? 'eraser-end' : 'tip-end', [sign * half[0], 0, 0],
      [sign, 0, 0], [0, 1, 0], 'precision', { reach_m: .10, clearance_m: .04 }));
  return zones;
}

function cardZones(def) {
  const half = boxHalf(def);
  return [
    ...boxEdges(def, { finger_pose: 'flat_edge', reach_m: .095, clearance_m: .04, two_hand_role: 'none' }),
    cap(def, { position: [0, half[1], 0], normal: [0, 1, 0], tangent: [1, 0, 0],
      finger_pose: 'flat_edge', reach_m: .085, clearance_m: .038 }),
    bottomCap(def, { position: [0, -half[1], 0], normal: [0, -1, 0], tangent: [1, 0, 0],
      finger_pose: 'flat_edge', reach_m: .085, clearance_m: .038 })
  ];
}

function bottleZones(def, { reach_m = .09, clearance_m = .033, visual = null } = {}) {
  const half = boxHalf(def);
  // The collider stops short of the neck and cap; a top grab closes on the
  // visible top of the bottle.
  const top = Math.max(half[1], visual?.max?.[1] ?? -Infinity);
  return [
    ...boxSides(def, { round: true, finger_pose: 'power', reach_m, clearance_m }),
    cap(def, { position: [0, top, 0], normal: [0, 1, 0], tangent: [1, 0, 0],
      finger_pose: 'power', reach_m, clearance_m })
  ];
}

function blockZones(def, { reach_m = .06, clearance_m = .036, offset_y = 0, approach = APPROACH, fitted = true } = {}) {
  const half = boxHalf(def);
  const center = boxCenter(def);
  if (!fitted) {
    return [
      ...boxSides(def, { finger_pose: 'power', reach_m, clearance_m, offset_y }),
      cap(def, { position: [center[0], center[1] + half[1] + offset_y, center[2]], normal: [0, 1, 0], tangent: [1, 0, 0],
        finger_pose: 'power', reach_m, clearance_m }),
      bottomCap(def, { position: [center[0], center[1] - half[1] + offset_y, center[2]], normal: [0, -1, 0], tangent: [1, 0, 0],
        finger_pose: 'power', reach_m, clearance_m })
    ];
  }
  const grip = surfaceGrip(center);
  const flat = half[1] / Math.min(half[0], half[2]) < .55;
  const sides = flat
    ? topEdgeZones(def, { finger_pose: 'power', reach_m: .075, clearance_m: .05,
        prefix: 'side', pinch_like: true, approach })
    : boxSides(def, { finger_pose: 'power', reach_m, clearance_m, offset_y })
      .map(entry => {
        const normal = entry.local_normal;
        const tangent = [-normal[2], 0, normal[0]];
        return { ...entry,
          local_tangent: tangent,
          local_wrist_direction: tangent,
          thumb_up: true,
          contact_grip: { ...grip } };
      });
  return [
    ...sides,
    cap(def, { position: [center[0], center[1] + half[1] + offset_y, center[2]], normal: [0, 1, 0], tangent: [1, 0, 0],
      finger_pose: 'power', reach_m, clearance_m }),
    bottomCap(def, { position: [center[0], center[1] - half[1] + offset_y, center[2]], normal: [0, -1, 0], tangent: [1, 0, 0],
      finger_pose: 'power', reach_m, clearance_m })
  ].map(entry => entry.contact_grip ? entry : { ...entry, contact_grip: { ...grip } });
}

// Pinch/grip a top edge or corner of a rigid block: palm above the rim, the
// wrist outside the edge and the digits fitted to the top/side surfaces.
function topEdgeZones(def, { finger_pose = 'pinch', reach_m = .075, clearance_m = .05,
  approach = 145, index = 0, half_override = null, center_override = null,
  prefix = 'edge', pinch_like = false } = {}) {
  const half = half_override ?? boxHalf(def, index);
  const center = center_override ?? boxCenter(def, index);
  const edges = [
    [1, 0, 0, [0, 0, 1]],
    [-1, 0, 0, [0, 0, 1]],
    [0, 0, 1, [1, 0, 0]],
    [0, 0, -1, [1, 0, 0]]
  ];
  return edges.map(([x, , z, tangent], i) => {
    const normal = normalized([x, 0, z]);
    const belowTop = half[1] < .045 ? Math.min(.02, half[1] * .8) : .014;
    const thumb = normalized([x * half[0], Math.max(0, half[1] - belowTop), z * half[2]]);
    return zone(`${prefix}-${i}`,
      [center[0] + x * half[0], center[1] + half[1], center[2] + z * half[2]],
      normal, tangent, finger_pose,
      { approach_half_angle_deg: approach, reach_m, clearance_m, approach_weight: 0,
        local_palm_normal: [0, 1, 0], local_wrist_direction: normal,
        contact_grip: surfaceGrip(center, { axis: tangent, thumb_direction: thumb,
          ...(pinch_like ? { pinch_like: true } : {}) }) });
  });
}

function hangingShirtZones(def) {
  // Find the hook/hanger top from the collider shapes so this works both for
  // the legacy fixture (body centred at origin + hook near y .067) and the
  // new-room props GLB (COM origin, hook near y .36).
  let hookShape = null, top = -Infinity;
  for (const shape of def.shapes.slice(1)) {
    const shapeTop = shape.position[1] + shape.size[1] / 2;
    if (shapeTop > top) { top = shapeTop; hookShape = shape; }
  }
  let anchor = [0, .0715, 0], center = [0, .067, 0];
  if (hookShape && (top > .12 || top < .02)) {
    anchor = [hookShape.position[0], top + .003, hookShape.position[2]];
    center = [hookShape.position[0], hookShape.position[1], hookShape.position[2]];
  }
  const hanger = zone('hanger', anchor, [0, 1, 0], [0, 0, 1], 'handle_hook',
    { reach_m: .075, clearance_m: .05, approach_half_angle_deg: 110,
      contact_grip: surfaceGrip(center, { axis: [0, 0, 1], thumb_radius_m: .007, finger_radius_m: .007 }) });
  return [hanger, ...blockZones(def)];
}

function foldedShirtZones(def) {
  return topEdgeZones(def, { finger_pose: 'pinch', reach_m: .075, clearance_m: .055 });
}

// Folded cloth has no handle: the hand lies over the top near an edge and
// pinches the side seam. The visible mesh can overhang the physics collider
// (folded sleeves and cuffs), so the zones follow the measured visual bounds
// when one is supplied. A soft pinch keeps the palm above the fold and lets
// the fabric finger curl conform to the cloth instead of digging into it.
function fabricZones(def, { visual = null } = {}) {
  let min, max;
  if (visual) {
    min = visual.min;
    max = visual.max;
  } else {
    const half = boxHalf(def);
    const center = boxCenter(def);
    min = center.map((value, axis) => value - half[axis]);
    max = center.map((value, axis) => value + half[axis]);
  }
  const center = [0, 1, 2].map(axis => (min[axis] + max[axis]) / 2);
  const half = [0, 1, 2].map(axis => (max[axis] - min[axis]) / 2);
  const edges = [
    [1, 0, 0, [0, 0, 1]],
    [-1, 0, 0, [0, 0, 1]],
    [0, 0, 1, [1, 0, 0]],
    [0, 0, -1, [1, 0, 0]]
  ];
  // Anchor on the top side edge: the palm rests above the fold and the
  // fingers pinch over the seam instead of hovering beside mid-height.
  return edges.map(([x, , z, tangent], i) => {
    const normal = normalized([x, -0.10, z]);
    return zone(`edge-${i}`,
      [center[0] + x * half[0], max[1], center[2] + z * half[2]],
      [x, 0, z], tangent, 'soft_pinch',
      { approach_half_angle_deg: 145, reach_m: .075, clearance_m: .05, approach_weight: 0,
        contact_grip: surfaceGrip([center[0], center[1], center[2]], { axis: tangent, thumb_direction: normal }) });
  });
}

// Soft border helpers have no mesh of their own; the visible cloth belongs to
// the core bone. Their fabric seam sits on the visible outer edge and top
// surface of that fold (measured from the exported cloth geometry), not on the
// invisible helper collider that sits a few millimetres inside the fold.
const fabricBorders = {
  wde_48: { zone_id: 'edge-0', side: 1, x: .0168, top: .0175 },
  wde_49: { zone_id: 'edge-1', side: -1, x: .0206, top: .0175 },
  wde_141: { zone_id: 'edge-0', side: 1, x: .0397, top: .0204 },
  wde_142: { zone_id: 'edge-1', side: -1, x: .0397, top: .0204 },
  wde_144: { zone_id: 'edge-0', side: 1, x: .0308, top: .0245 },
  wde_145: { zone_id: 'edge-1', side: -1, x: .0308, top: .0245 },
  wde_147: { zone_id: 'edge-0', side: 1, x: .0308, top: .0238 },
  wde_148: { zone_id: 'edge-1', side: -1, x: .0308, top: .0238 }
};

function fabricBorderZones(def) {
  const border = fabricBorders[def.id];
  if (!border) return fabricZones(def);
  return [zone(border.zone_id, [border.side * border.x, border.top, 0],
    [border.side, 0, 0], [0, 0, 1], 'soft_pinch',
    { approach_half_angle_deg: 145, reach_m: .075, clearance_m: .05, approach_weight: 0,
      local_wrist_direction: [border.side, 0, 0],
      contact_grip: surfaceGrip([0, 0, 0], { axis: [0, 0, 1],
        thumb_direction: normalized([border.side, -.10, 0]) }) })];
}

export function leverGripZone(z = 0, sign = -1) {
  return zone(sign < 0 ? 'lever-front' : 'lever-back', [-.024, 0, z + sign * .022],
    [0, 0, sign], [1, 0, 0], 'handle', { approach_half_angle_deg: 115, reach_m: .146,
      clearance_m: .019, local_wrist_direction: [0, 1, 0], lateral_m: -.022,
      contact_grip: { center_m: [-.024, 0, z], thumb_direction: [0, 1, sign * .35], thumb_search: true } });
}

const grips = {
  wde_36: def => {
    const sh = def.shapes?.[0];
    if (sh && sh.size[2] > .08) {
      const half = sh.size.map(v => v / 2);
      return [1, -1].map(sign => zone(sign > 0 ? 'lever-front' : 'lever-back',
        [-.02, -.02, sign * (half[2] + .002)], [0, 0, sign], [1, 0, 0], 'handle',
        { approach_half_angle_deg: 115, reach_m: .146, clearance_m: .019,
          local_wrist_direction: [0, 1, 0], lateral_m: -.022,
          contact_grip: { center_m: [-.02, -.02, sign * (half[2] - .006)],
            thumb_direction: [0, 1, sign * .35], thumb_search: true } }));
    }
    return [leverGripZone()];
  },
  wde_46: () => [zone('handle', [0, 0, -.0215], [0, 0, -1], [1, 0, 0], 'pinch',
    { reach_m: .118, clearance_m: .033, local_wrist_direction: [0, -1, 0],
      contact_grip: { center_m: [0, 0, 0], thumb_direction: [0, -1, -.20], thumb_search: true, thumb_radius_m: .006 } })],

  // Telefone iClona: reuse the runtime rail zones authored for PROP-013 so the
  // bedroom and the date assets hold the phone by the same flat side edges.
  wde_51: () => assetRegistry['PROP-013'].grip_zones.map(entry => ({ ...entry })),

  // Carimbo de emergência: grab the round knob from above, the body otherwise.
  wde_53: stampZones,

  // Caixa de dentes de mentira: a small flat box held in a closed wrap.
  wde_55: def => blockZones(def),

  // Mouse: palm laid over the top, fingers curling around the side.
  wde_77: mouseZones,

  // Caneca de cerâmica: handle_hook on the real -X handle, wrap on the body.
  wde_78: mugZones,

  // Prato de sobremesa: rim pinch/flat edge from the sides, palm support top
  // and bottom.
  wde_106: plateZones,

  // The basket grips its upper rim, leaving the open volume available for cargo.
  'laundry-basket': () => [-1, 1].flatMap(side => [
    acrossEdge(zone(`rim-x-${side}`, [side * .173, .292, 0], [side, 0, 0], [0, 0, 1],
      'handle_hook', { reach_m: .088, clearance_m: .022, two_hand_role: 'either' }), [0, 1, 0]),
    acrossEdge(zone(`rim-z-${side}`, [0, .292, side * .153], [0, 0, side], [1, 0, 0],
      'handle_hook', { reach_m: .088, clearance_m: .022, two_hand_role: 'either' }), [0, 1, 0])
  ]),

  'desk-water-bottle': def => bottleZones(def, { reach_m: .141, clearance_m: .022 })
    .map(entry => entry.zone_id === 'top' ? entry : { ...entry,
      local_tangent: [entry.local_normal[2], 0, -entry.local_normal[0]], thumb_up: true,
      contact_grip: { center_m: [0, .108, 0], axis: [0, 1, 0] } }),

  'desk-chair': def => {
    // The backrest is the tall, thin panel in the compound box list. Do not
    // rely on its index: the replacement room reordered the chair colliders
    // (legs/base, stem, seat, backrest) while the old room had the backrest
    // at index 1. Picking the panel by shape keeps both layouts' two-hand
    // backrest zones on the actual backrest instead of collapsing them onto
    // the stem, which rejected the second hand.
    const backShape = def.shapes.find(({ size }) =>
      size[1] >= .25 && size[0] >= .25 && size[2] <= Math.min(size[0], size[1]) * .5) ??
      def.shapes[3] ?? def.shapes[1];
    const back = backShape.position;
    const half = backShape.size.map(value => value / 2);
    return [
      ...[-1, 1].map(sign => acrossEdge(zone(sign < 0 ? 'back-left' : 'back-right',
        [sign * (half[0] - .055), back[1] + half[1], back[2]], [0, 0, 1], [1, 0, 0],
        'handle_hook', { reach_m: .149, clearance_m: .048, two_hand_role: 'either',
          contact_grip: {} }), [0, 1, 0])),
      ...genericZones(def)
    ];
  },

  'wardrobe-hanging-shirt-1': hangingShirtZones,
  'wardrobe-hanging-shirt-2': hangingShirtZones,
  'wardrobe-hanging-shirt-3': hangingShirtZones,
  'wardrobe-shirt-1': foldedShirtZones,
  'wardrobe-shirt-2': foldedShirtZones,
  'wardrobe-shirt-3': foldedShirtZones,
  'wardrobe-shoe-box': def => topEdgeZones(def, { finger_pose: 'flat_edge', reach_m: .085, clearance_m: .06 }),
  'wardrobe-hat': def => topEdgeZones(def, { finger_pose: 'pinch', reach_m: .085, clearance_m: .06 }),
  'wardrobe-scarf': def => topEdgeZones(def, { finger_pose: 'soft_pinch', reach_m: .075, clearance_m: .055 }),
  'wardrobe-storage-box-1': def => [...topEdgeZones(def, { finger_pose: 'flat_edge', reach_m: .09, clearance_m: .065 }), ...blockZones(def)],
  'wardrobe-storage-box-2': def => [...topEdgeZones(def, { finger_pose: 'flat_edge', reach_m: .09, clearance_m: .065 }), ...blockZones(def)],

  // Soft cloth without a handle: folded outfit/sock cores and their border
  // ends use the fabric edge pinch on the visible fold or the border collider.
  wde_47: fabricZones,
  wde_48: fabricBorderZones,
  wde_49: fabricBorderZones,
  wde_140: fabricZones,
  wde_141: fabricBorderZones,
  wde_142: fabricBorderZones,
  wde_143: fabricZones,
  wde_144: fabricBorderZones,
  wde_145: fabricBorderZones,
  wde_146: fabricZones,
  wde_147: fabricBorderZones,
  wde_148: fabricBorderZones,

  // Caderno de capa dura: thumb on the cover, fingers under the long edges.
  wde_131: notebookZones,

  // Teclado: flat edge along the long board, both hands allowed.
  wde_132: keyboardZones,

  // Chaves e chaveiro: precision pinch on the ring.
  wde_133: keysZones,

  // Lápis com borracha: precision grip anywhere along the shaft or at an end.
  wde_134: pencilZones,

  // Maconha: compact lump held in a closed power wrap.
  wde_135: def => blockZones(def, { reach_m: .085, clearance_m: .03 }),

  // LSD: a thin card, held by a flat edge with the thumb over the face.
  wde_136: cardZones,

  // Álcool: small bottle, power wrap around the body.
  wde_137: (def, options) => bottleZones(def, options),

  // DMT: smaller bottle, power wrap around the body.
  wde_138: (def, options) => bottleZones(def, { ...options, reach_m: .08, clearance_m: .03 }),

  // Sapo de mola: chunky spring toy, power wrap.
  wde_150: def => blockZones(def)
};

for (let id = 57; id <= 76; id++)
  grips['wde_' + id] = def => sphereZones(def);

// Rigid props added in code (alarm clock, storage box, thermos, ...) get a
// size-based authored set instead of the untuned fallback heuristic: a power
// wrap around a chunky body, flat edges on a thin board.
function genericZones(def) {
  const [x, y, z] = def.shapes[0].size;
  if (Math.min(x, y, z) < .035 && Math.max(x, z) > .09) return cardZones(def);
  return blockZones(def, { reach_m: .095, clearance_m: .034, offset_y: 0, fitted: false });
}

export function bedroomGripZones(def, { generic = false, visual = null } = {}) {
  if (!def || !def.id || !def.shapes?.length) return null;
  return grips[def.id]?.(def, { visual }) ?? (generic ? genericZones(def) : null);
}
