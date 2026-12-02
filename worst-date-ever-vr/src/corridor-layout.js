// Pure layout data for the basement corridor. The browser builder converts
// these descriptors to geometry; tests use the same data to check that wall
// mounted parts stay proud of the walls and never interpenetrate.
//
// Coordinates follow the existing scene: the bedroom opens at z=3.34, the
// vestibule runs to z=5.775, and the long hall runs from x=-2.29 to x=-11.68
// at z=5.04. `side=-1` is the low-z hall wall, `side=+1` the high-z wall.

export const CORRIDOR = Object.freeze({
  x: -1.55,
  entryX: -2.29,
  endX: -11.68,
  hallZ: 5.04,
  floorY: 0.002,
  ceilingY: 2.47,
  hallLowZ: 4.305,
  hallHighZ: 5.775,
  innerLowZ: 4.375,
  innerHighZ: 5.705,
  wallThickness: 0.14,
  floorThickness: 0.12,
  ceilingThickness: 0.13,
  vestRightX: -0.805,
  vestStartZ: 3.34,
  shopAt: [-11.424, 0.002, 5.04]
});

export const DOOR_GEOMETRY = Object.freeze({
  opening: 0.92,
  height: 2.10,
  frameThickness: 0.09,
  frameDepth: 0.12,
  leafWidth: 0.88,
  leafHeight: 2.07,
  leafDepth: 0.055,
  wallGap: 0.004,
  leafGap: 0.006
});

export const wallFace = side => CORRIDOR.hallZ + side * 0.665;
export const inward = side => -side;

const hallLength = CORRIDOR.entryX - CORRIDOR.endX;
const hallCenter = (CORRIDOR.entryX + CORRIDOR.endX) / 2;
const wallHeight = CORRIDOR.ceilingY - CORRIDOR.floorY;
const wallCenterY = (CORRIDOR.ceilingY + CORRIDOR.floorY) / 2;
const vestWidth = CORRIDOR.vestRightX - CORRIDOR.entryX;
const vestDepth = CORRIDOR.innerHighZ - CORRIDOR.vestStartZ;

export const STRUCTURE = [
  { key: 'floor', size: [hallLength, CORRIDOR.floorThickness, CORRIDOR.innerHighZ - CORRIDOR.innerLowZ],
    position: [hallCenter, CORRIDOR.floorY - CORRIDOR.floorThickness / 2, CORRIDOR.hallZ] },
  { key: 'floor', size: [vestWidth, CORRIDOR.floorThickness, vestDepth],
    position: [CORRIDOR.entryX + vestWidth / 2, CORRIDOR.floorY - CORRIDOR.floorThickness / 2,
      CORRIDOR.vestStartZ + vestDepth / 2] },
  { key: 'ceiling', size: [hallLength, CORRIDOR.ceilingThickness, CORRIDOR.innerHighZ - CORRIDOR.innerLowZ],
    position: [hallCenter, CORRIDOR.ceilingY + CORRIDOR.ceilingThickness / 2, CORRIDOR.hallZ] },
  { key: 'ceiling', size: [vestWidth, CORRIDOR.ceilingThickness, vestDepth],
    position: [CORRIDOR.entryX + vestWidth / 2, CORRIDOR.ceilingY + CORRIDOR.ceilingThickness / 2,
      CORRIDOR.vestStartZ + vestDepth / 2] },
  // Hall walls: the boxes stop at the inner faces, so the floor and ceiling
  // meet them edge-to-edge instead of sharing a visible plane.
  { key: 'brick', size: [hallLength, wallHeight, CORRIDOR.wallThickness],
    position: [hallCenter, wallCenterY, CORRIDOR.hallLowZ] },
  { key: 'brick', size: [hallLength + vestWidth, wallHeight, CORRIDOR.wallThickness],
    position: [(CORRIDOR.endX + CORRIDOR.vestRightX) / 2, wallCenterY, CORRIDOR.hallHighZ] },
  { key: 'brick', size: [CORRIDOR.wallThickness, wallHeight, CORRIDOR.hallHighZ - CORRIDOR.hallLowZ + 0.14],
    position: [CORRIDOR.endX - CORRIDOR.wallThickness / 2, wallCenterY,
      (CORRIDOR.hallLowZ + CORRIDOR.hallHighZ) / 2] },
  { key: 'brick', size: [CORRIDOR.wallThickness, wallHeight, CORRIDOR.hallLowZ - CORRIDOR.vestStartZ],
    position: [CORRIDOR.entryX - CORRIDOR.wallThickness / 2, wallCenterY,
      (CORRIDOR.vestStartZ + CORRIDOR.hallLowZ) / 2] },
  { key: 'brick', size: [CORRIDOR.wallThickness, wallHeight, CORRIDOR.innerHighZ - CORRIDOR.vestStartZ],
    position: [CORRIDOR.vestRightX + CORRIDOR.wallThickness / 2, wallCenterY,
      (CORRIDOR.vestStartZ + CORRIDOR.innerHighZ) / 2] }
];

// Deeper description of the box for colliders and the renderer.
export const STRUCTURE_PARTS = STRUCTURE.map(part => ({ ...part, material: part.key }));

export const DOORS = [
  { side: -1, x: -3.40, kind: 'cell' },
  { side: 1, x: -4.85, kind: 'rustGreen' },
  { side: -1, x: -6.35, kind: 'green' },
  { side: 1, x: -7.90, kind: 'green' },
  { side: -1, x: -9.35, kind: 'rustGreen' },
  { side: 1, x: -10.45, kind: 'green' }
];

export const LAMPS = [
  { x: -3.25, z: CORRIDOR.hallZ, y: 2.26, flicker: 0.80, realIntensity: 7.0 },
  { x: -7.05, z: CORRIDOR.hallZ, y: 2.26, flicker: 0.32, realIntensity: 3.2 },
  { x: -10.35, z: CORRIDOR.hallZ, y: 2.26, flicker: 0.72, realIntensity: 0 }
];

export const LAMP_PARTS = LAMPS.flatMap((lamp, index) => {
  const at = (dx, y, dz) => [lamp.x + dx, y, lamp.z + dz];
  return [
    { lamp: index, key: 'iron', shape: 'cylinder', size: [0.17, 0.022, 0.17],
      position: at(0, CORRIDOR.ceilingY - 0.011, 0) },
    { lamp: index, key: 'iron', shape: 'cylinder', size: [0.024, 0.12, 0.024],
      position: at(0, 2.388, 0) },
    { lamp: index, key: 'iron', shape: 'cylinder', size: [0.08, 0.03, 0.08],
      position: at(0, 2.313, 0) },
    { lamp: index, key: 'iron', shape: 'torus', size: [0.22, 0.012, 0.22],
      position: at(0, 2.294, 0) },
    { lamp: index, key: 'iron', shape: 'torus', size: [0.20, 0.012, 0.20],
      position: at(0, 2.152, 0) },
    { lamp: index, key: 'bulb', shape: 'sphere', size: [0.11, 0.11, 0.11],
      position: at(0, 2.225, 0) },
    { lamp: index, key: 'iron', shape: 'bars', size: [0.21, 0.15, 0.21],
      position: at(0, 2.223, 0) }
  ];
});

export const PIPES = [
  { key: 'iron', axis: 'x', radius: 0.032, length: hallLength - 0.28,
    position: [hallCenter, 2.35, 4.51] },
  { key: 'iron', axis: 'x', radius: 0.022, length: hallLength - 1.65,
    position: [hallCenter + 0.10, 2.39, 5.57] }
];

export const CONDUIT = [
  { key: 'iron', size: [hallLength - 0.24, 0.026, 0.018],
    position: [hallCenter, 2.25, CORRIDOR.innerLowZ + 0.001 + 0.009] },
  ...[-4.10, -7.60, -10.20].map(x => ({
    key: 'iron', size: [0.13, 0.10, 0.045],
    position: [x, 2.32, CORRIDOR.innerLowZ + 0.001 + 0.0225]
  }))
];

// Baseboards are split around door frames so they never enter the frame box.
function baseboardSegments(side) {
  const face = wallFace(side);
  const dir = inward(side);
  const z = face + dir * 0.0015 + dir * 0.010;
  const clear = DOOR_GEOMETRY.opening / 2 + DOOR_GEOMETRY.frameThickness;
  const doors = DOORS.filter(door => door.side === side).map(door => door.x).sort((a, b) => a - b);
  const spans = [];
  let start = CORRIDOR.endX + 0.02;
  for (const x of doors) {
    const low = x - clear;
    if (low - start > 0.08) spans.push([start, low]);
    start = x + clear;
  }
  const end = (side < 0 ? CORRIDOR.entryX : CORRIDOR.vestRightX) - 0.06;
  if (end - start > 0.08) spans.push([start, end]);
  return spans.map(([a, b]) => ({
    key: 'trim',
    size: [b - a, 0.10, 0.020],
    position: [(a + b) / 2, CORRIDOR.floorY + 0.05, z]
  }));
}

export const BASEBOARDS = [
  ...baseboardSegments(-1),
  ...baseboardSegments(1),
  // Vestibule left return.
  { key: 'trim', size: [0.020, 0.10, CORRIDOR.hallLowZ - CORRIDOR.vestStartZ],
    position: [CORRIDOR.entryX + 0.0015 + 0.010, CORRIDOR.floorY + 0.05,
      (CORRIDOR.vestStartZ + CORRIDOR.hallLowZ) / 2] },
  // Vestibule right return.
  { key: 'trim', size: [0.020, 0.10, CORRIDOR.innerHighZ - CORRIDOR.vestStartZ],
    position: [CORRIDOR.vestRightX - 0.0015 - 0.010, CORRIDOR.floorY + 0.05,
      (CORRIDOR.vestStartZ + CORRIDOR.innerHighZ) / 2] }
];

export const SIGNS = [
  { side: -1, x: -5.35, y: 1.48, width: 0.56, height: 0.34, text: 'SUBSOLO 2', sub: 'SEM SAÍDA' },
  { side: 1, x: -8.75, y: 1.42, width: 0.48, height: 0.30, text: 'CUIDADO', sub: 'PISO MOLHADO' }
];

export const DECALS = [
  { side: -1, x: -5.15, y: 0.55, width: 0.72, height: 0.56 },
  { side: 1, x: -6.95, y: 0.62, width: 0.64, height: 0.78 },
  { side: -1, x: -8.25, y: 0.52, width: 0.58, height: 0.46 },
  { side: 1, x: -9.40, y: 0.70, width: 0.80, height: 0.52 }
];

export const PUDDLES = [
  { x: -4.38, z: 4.94, radius: 0.46, squash: 0.55 },
  { x: -8.92, z: 5.28, radius: 0.58, squash: 0.48 }
];

export const DEBRIS = [
  { x: -4.15, z: 4.52, size: [0.13, 0.07, 0.09], yaw: 0.4 },
  { x: -4.24, z: 5.56, size: [0.09, 0.05, 0.07], yaw: 1.1 },
  { x: -5.58, z: 5.50, size: [0.16, 0.08, 0.10], yaw: 2.2 },
  { x: -7.28, z: 4.54, size: [0.11, 0.06, 0.09], yaw: 0.8 },
  { x: -8.86, z: 5.52, size: [0.15, 0.07, 0.08], yaw: 1.9 },
  { x: -10.02, z: 4.57, size: [0.10, 0.05, 0.06], yaw: 2.7 },
  { x: -10.88, z: 5.42, size: [0.12, 0.06, 0.07], yaw: 0.3 }
];

export const DRAIN = { x: -5.32, z: 4.94, width: 0.36, depth: 0.46 };

export const DOOR_FRAME_KEY = {
  cell: 'concreteTrim',
  green: 'green',
  rustGreen: 'green'
};

export const DOOR_LEAF_KEY = {
  cell: 'cellBacking',
  green: 'greenLeaf',
  rustGreen: 'rust'
};

export function doorFrameBoxes(door) {
  const { opening, height, frameThickness: ft, frameDepth: fd, wallGap } = DOOR_GEOMETRY;
  const face = wallFace(door.side);
  const dir = inward(door.side);
  const back = face + dir * wallGap;
  const z = back + dir * (fd / 2);
  const key = DOOR_FRAME_KEY[door.kind];
  return [
    { key, size: [ft, height, fd], position: [door.x - opening / 2 - ft / 2, CORRIDOR.floorY + height / 2, z] },
    { key, size: [ft, height, fd], position: [door.x + opening / 2 + ft / 2, CORRIDOR.floorY + height / 2, z] },
    { key, size: [opening, ft, fd],
      position: [door.x, CORRIDOR.floorY + height + ft / 2, z] }
  ];
}

export function doorLeafOrigin(door) {
  const face = wallFace(door.side);
  const dir = inward(door.side);
  const hingeX = door.x + (door.side > 0 ? 1 : -1) * DOOR_GEOMETRY.leafWidth / 2;
  return {
    position: [hingeX, CORRIDOR.floorY, face + dir * DOOR_GEOMETRY.leafGap],
    rotationY: door.side > 0 ? Math.PI : 0
  };
}

function leafLocalToWorld(door, [x, y, z]) {
  const origin = doorLeafOrigin(door);
  return [origin.position[0] + (door.side > 0 ? -x : x), origin.position[1] + y,
    origin.position[2] + (door.side > 0 ? -z : z)];
}

export function doorLeafBoxes(door) {
  const { leafWidth: w, leafHeight: h, leafDepth: d } = DOOR_GEOMETRY;
  if (door.kind === 'cell') {
    const boxes = [
      { key: 'cellBacking', size: [w, h, 0.012], position: [w / 2, h / 2, 0.006] },
      { key: 'rust', size: [w, 0.34, 0.02], position: [w / 2, 0.19, 0.032] }
    ];
    for (let i = 0; i < 5; i++) {
      boxes.push({ key: 'iron', size: [0.022, h - 0.10, 0.022],
        position: [0.11 + i * (w - 0.22) / 4, h / 2, 0.042] });
    }
    for (const y of [0.38, 0.88, 1.44, 1.96]) {
      boxes.push({ key: 'iron', size: [w - 0.10, 0.018, 0.018], position: [w / 2, y, 0.055] });
    }
    return boxes;
  }
  const panelKey = door.kind === 'rustGreen' ? 'rustPanel' : 'greenPanel';
  return [
    { key: DOOR_LEAF_KEY[door.kind], size: [w, h, 0.05], position: [w / 2, h / 2, 0.025] },
    { key: panelKey, size: [w * 0.62, 0.60, 0.008], position: [w / 2, 0.63, 0.058] },
    { key: panelKey, size: [w * 0.62, 0.68, 0.008], position: [w / 2, 1.55, 0.058] }
  ];
}

export function doorLeafWorldBoxes(door) {
  return doorLeafBoxes(door).map(({ key, size, position }) => {
    const center = leafLocalToWorld(door, position);
    return { key, size: [...size], position: center };
  });
}

export function doorKnobParts(door) {
  const handleX = DOOR_GEOMETRY.leafWidth - 0.09;
  const handleY = 1.02;
  // The barred door has bars in front of its backing plate, so its knob plate
  // starts just beyond the bars instead of on the backing.
  const leafFront = door.kind === 'cell' ? 0.060 : 0.05;
  return {
    plate: { key: 'brass', size: [0.104, 0.104, 0.012],
      position: [handleX, handleY, leafFront + 0.001 + 0.006] },
    pivot: [handleX, handleY, leafFront + 0.001 + 0.012 + 0.001],
    knob: { radius: 0.030, depth: 0.042, z: 0.021 },
    lever: { size: [0.085, 0.018, 0.018], position: [-0.042, 0, 0.021] }
  };
}

export function doorKnobWorldBoxes(door) {
  const { plate, pivot, knob, lever } = doorKnobParts(door);
  const plateCenter = leafLocalToWorld(door, plate.position);
  const pivotWorld = leafLocalToWorld(door, pivot);
  const knobCenter = [pivotWorld[0], pivotWorld[1], pivotWorld[2] + (door.side > 0 ? -knob.z : knob.z)];
  const leverCenter = [pivotWorld[0] + (door.side > 0 ? -lever.position[0] : lever.position[0]),
    pivotWorld[1] + lever.position[1], knobCenter[2]];
  return [
    { key: 'iron', size: [plate.size[0], plate.size[1], plate.size[2]], position: plateCenter },
    { key: 'iron', size: [knob.radius * 2, knob.radius * 2, knob.depth], position: knobCenter },
    { key: 'iron', size: [lever.size[0], lever.size[1], lever.size[2]], position: leverCenter }
  ];
}

export const SHOP = {
  position: CORRIDOR.shopAt,
  rotationY: Math.PI / 2,
  width: 0.92,
  height: 1.94,
  depth: 0.50,
  wallGap: 0.006
};

// The far end is a wall, but the shell fades it to black before it is legible.
export function corridorContains({ x, z }) {
  return (Math.abs(x - CORRIDOR.x) < 0.74 && z > 3.34 && z < 5.76) ||
    (x > CORRIDOR.endX && x < -2.23 && Math.abs(z - CORRIDOR.hallZ) < 0.72);
}

export function atCandyMachine({ x, z }) {
  return Math.abs(z - CORRIDOR.hallZ) < 0.52 && x > CORRIDOR.endX && x < CORRIDOR.endX + 1.48;
}
