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

function boxHalf(def, index = 0) {
  return def.shapes[index].size.map(value => value / 2);
}

function boxCenter(def, index = 0) {
  return def.shapes[index].position;
}

// Eight zones around the vertical faces of a box. The anchor is projected
// onto the rectangle so it lies on the collider, never at a corner outside it.
function boxSides(def, { count = 8, index = 0, finger_pose = 'power', tangent = 'up',
  reach_m = .095, clearance_m = .035, approach = APPROACH, offset_y = 0 } = {}) {
  const half = boxHalf(def, index);
  const center = boxCenter(def, index);
  return Array.from({ length: count }, (_, i) => {
    const angle = 2 * Math.PI * i / count;
    const x = Math.cos(angle), z = Math.sin(angle);
    const scale = 1 / Math.max(Math.abs(x) / half[0], Math.abs(z) / half[2]);
    const edge = tangent === 'edge' ? [-z, 0, x] : [0, 1, 0];
    return zone(`side-${i}`, [center[0] + x * scale, center[1] + offset_y, center[2] + z * scale],
      [x, 0, z], edge, finger_pose, { reach_m, clearance_m, approach_half_angle_deg: approach });
  });
}

// Zones for the four straight faces of a box, with the tangent running along
// that face's long edge. Used by the flat, board-like props.
function boxEdges(def, { index = 0, finger_pose = 'flat_edge', reach_m = .10, clearance_m = .042,
  approach = APPROACH, offset_y = 0 } = {}) {
  const half = boxHalf(def, index);
  const center = boxCenter(def, index);
  return [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]].map(([x, , z], i) => {
    const alongX = x !== 0;
    return zone(`edge-${i}`, [center[0] + x * half[0], center[1] + offset_y, center[2] + z * half[2]],
      [x, 0, z], alongX ? [0, 0, 1] : [1, 0, 0], finger_pose,
      { reach_m, clearance_m, approach_half_angle_deg: approach });
  });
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

function sphereZones(def, { finger_pose = 'power', reach_m = .09, clearance_m = .03 } = {}) {
  const shape = def.shapes[0];
  const radius = Math.max(...shape.size) / 2;
  const center = shape.position;
  return [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0], [0, -1, 0]].map(([x, y, z], i) =>
    zone(`sphere-${i}`, [center[0] + x * radius, center[1] + y * radius, center[2] + z * radius],
      [x, y, z], y ? [1, 0, 0] : [0, 1, 0], finger_pose, { reach_m, clearance_m }));
}

// The mug's real handle is on local -X (the "Alça curva" mesh spans roughly
// x -0.080..-0.037 in the wde_78 node). The hook zone wraps that handle while
// the radial body zones let either hand hold the cup from every other side.
function mugZones(def) {
  const half = boxHalf(def);
  const handle = zone('handle', [-half[0] - .0285, .005, 0], [-1, 0, 0], [0, 1, 0], 'handle_hook',
    { reach_m: .12, clearance_m: .05, approach_half_angle_deg: 100, approach_weight: 0 });
  return [handle, ...boxSides(def, { reach_m: .10, clearance_m: .046 }),
    cap(def, { position: [0, half[1], 0], normal: [0, 1, 0], tangent: [1, 0, 0] })];
}

function stampZones(def) {
  const half = boxHalf(def);
  const knob = def.shapes[1];
  const radius = Math.max(...knob.size) / 2;
  const top = zone('knob', [knob.position[0], knob.position[1] + radius, knob.position[2]],
    [0, 1, 0], [1, 0, 0], 'handle_hook',
    { reach_m: .088, clearance_m: .03, approach_half_angle_deg: 100 });
  return [...boxSides(def, { reach_m: .085, clearance_m: .028, finger_pose: 'power' }), top];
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
    ...boxSides(def, { finger_pose: 'flat_edge', reach_m: .105, clearance_m: .044, tangent: 'edge' }),
    cap(def, { position: [0, half[1], 0], normal: [0, 1, 0], tangent: [0, 0, 1],
      finger_pose: 'palm_support', reach_m: .072, clearance_m: .034 }),
    bottomCap(def, { position: [0, -half[1], 0], normal: [0, -1, 0], tangent: [0, 0, 1],
      finger_pose: 'palm_support', reach_m: .072, clearance_m: .034 })
  ];
}

function notebookZones(def) {
  const half = boxHalf(def);
  return [
    ...boxEdges(def, { finger_pose: 'flat_edge', reach_m: .10, clearance_m: .045 }),
    cap(def, { position: [0, half[1], 0], normal: [0, 1, 0], tangent: [1, 0, 0],
      finger_pose: 'flat_edge', reach_m: .085, clearance_m: .04 })
  ];
}

function keyboardZones(def) {
  const half = boxHalf(def);
  return [
    ...boxEdges(def, { finger_pose: 'flat_edge', reach_m: .11, clearance_m: .046 }),
    cap(def, { position: [0, half[1], 0], normal: [0, 1, 0], tangent: [1, 0, 0],
      finger_pose: 'flat_edge', reach_m: .09, clearance_m: .042 })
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
    ...boxEdges(def, { finger_pose: 'flat_edge', reach_m: .095, clearance_m: .04 }),
    cap(def, { position: [0, half[1], 0], normal: [0, 1, 0], tangent: [1, 0, 0],
      finger_pose: 'flat_edge', reach_m: .085, clearance_m: .038 }),
    bottomCap(def, { position: [0, -half[1], 0], normal: [0, -1, 0], tangent: [1, 0, 0],
      finger_pose: 'flat_edge', reach_m: .085, clearance_m: .038 })
  ];
}

function bottleZones(def, { reach_m = .09, clearance_m = .033 } = {}) {
  const half = boxHalf(def);
  return [
    ...boxSides(def, { finger_pose: 'power', reach_m, clearance_m }),
    cap(def, { position: [0, half[1], 0], normal: [0, 1, 0], tangent: [1, 0, 0],
      finger_pose: 'power', reach_m, clearance_m })
  ];
}

function blockZones(def, { reach_m = .095, clearance_m = .036, offset_y = 0 } = {}) {
  const half = boxHalf(def);
  return [
    ...boxSides(def, { finger_pose: 'power', reach_m, clearance_m, offset_y }),
    cap(def, { position: [0, half[1] + offset_y, 0], normal: [0, 1, 0], tangent: [1, 0, 0],
      finger_pose: 'power', reach_m, clearance_m }),
    bottomCap(def, { position: [0, -half[1] + offset_y, 0], normal: [0, -1, 0], tangent: [1, 0, 0],
      finger_pose: 'power', reach_m, clearance_m })
  ];
}

const grips = {
  // Telefone iClona: reuse the runtime rail zones authored for PROP-013 so the
  // bedroom and the date assets hold the phone by the same flat side edges.
  wde_51: () => assetRegistry['PROP-013'].grip_zones.map(entry => ({ ...entry })),

  // Carimbo de emergência: grab the round knob from above, the body otherwise.
  wde_53: stampZones,

  // Caixa de dentes de mentira: a small flat box held in a closed wrap.
  wde_55: def => blockZones(def, { reach_m: .085, clearance_m: .028 }),

  // Mouse: palm laid over the top, fingers curling around the side.
  wde_77: mouseZones,

  // Caneca de cerâmica: handle_hook on the real -X handle, wrap on the body.
  wde_78: mugZones,

  // Prato de sobremesa: rim pinch/flat edge from the sides, palm support top
  // and bottom.
  wde_106: plateZones,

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
  wde_137: bottleZones,

  // DMT: smaller bottle, power wrap around the body.
  wde_138: def => bottleZones(def, { reach_m: .08, clearance_m: .03 }),

  // Sapo de mola: chunky spring toy, power wrap.
  wde_150: def => blockZones(def, { reach_m: .10, clearance_m: .04, offset_y: def.shapes[0].position[1] })
};

for (let id = 57; id <= 76; id++)
  grips['wde_' + id] = def => sphereZones(def, { reach_m: .085, clearance_m: .028 });

export function bedroomGripZones(def) {
  if (!def || !def.id || !def.shapes?.length) return null;
  return grips[def.id]?.(def) ?? null;
}
