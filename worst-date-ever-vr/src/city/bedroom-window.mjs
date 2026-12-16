// Derive the bedroom's street-facing window from the exported room colliders.
//
// The Unity export describes every wall as thin boxes. The window is the gap
// between a wall piece that starts at the floor and a piece that reaches the
// ceiling, both sharing the same x span on the outermost wall. Everything the
// opening cinematic needs (sill, landing point, approach direction) is
// computed from that gap, so moving or resizing the window in the bedroom only
// requires re-running `node tools/city/window-anchors.mjs`.

const EPS = 0.02;

function box(collider) {
  const [px, py, pz] = collider.position;
  const [sx, sy, sz] = collider.shape.position;
  const [w, h, d] = collider.shape.size;
  const cx = px + sx, cy = py + sy, cz = pz + sz;
  return { min: [cx - w / 2, cy - h / 2, cz - d / 2], max: [cx + w / 2, cy + h / 2, cz + d / 2], size: [w, h, d] };
}

const unrotated = collider => {
  const [x, y, z, w] = collider.rotation;
  return Math.abs(x) < 1e-6 && Math.abs(y) < 1e-6 && Math.abs(z) < 1e-6 && Math.abs(Math.abs(w) - 1) < 1e-6;
};

/**
 * @param {object} scene the bedroom scene.json
 * @returns {{room: object, wall: object, opening: object, sill: object}}
 */
// The city, its roads/anchors and the opening cinematic are still authored in
// the legacy street frame (+Z window wall). The new bedroom window sits on the
// north wall (-Z); the game rotates the city 180 degrees onto it. The window
// extractor maps a north-wall gap into that legacy street frame so all the
// city tools keep working in the frame the street graph was built in.
const NORTH_TO_LEGACY = { x: 0.235, y: -0.005, z: 0.925 };
function mapBoxLegacy(b) {
  const { x: tx, y: ty, z: tz } = NORTH_TO_LEGACY;
  const min = [tx - b.max[0], b.min[1] - ty, tz - b.max[2]];
  const max = [tx - b.min[0], b.max[1] - ty, tz - b.min[2]];
  return { min, max, size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]] };
}

export function findStreetWindow(scene) {
  const boxes = scene.colliders.filter(unrotated).map(box);
  // The floor slab is the widest, thinnest box at floor level.
  const floor = boxes.filter(b => b.size[1] < .3 && b.max[1] <= .01)
    .sort((a, b) => b.size[0] * b.size[2] - a.size[0] * a.size[2])[0];
  if (!floor) throw new Error('bedroom floor collider not found');
  let room = { min: [floor.min[0], floor.max[1], floor.min[2]], max: [floor.max[0], 0, floor.max[2]] };
  const walls = boxes.filter(b => (b.size[2] < .3 && b.size[0] > .1 && b.size[1] > .3) ||
    (b.size[0] < .3 && b.size[2] > .1 && b.size[1] > .3));
  const sides = [
    { name: 'south', axis: 'x', coord: b => (b.min[2] + b.max[2]) / 2, edge: room.max[2], spanKey: '0', lo: 0, hi: 1 },
    { name: 'north', axis: 'x', coord: b => (b.min[2] + b.max[2]) / 2, edge: room.min[2], spanKey: '0', lo: 0, hi: 1 },
    { name: 'east', axis: 'z', coord: b => (b.min[0] + b.max[0]) / 2, edge: room.max[0], spanKey: '2', lo: 2, hi: 1 },
    { name: 'west', axis: 'z', coord: b => (b.min[0] + b.max[0]) / 2, edge: room.min[0], spanKey: '2', lo: 2, hi: 1 }
  ];
  for (const side of sides) {
    const front = walls.filter(b => Math.abs(side.coord(b) - side.edge) < .12);
    if (!front.length) continue;
    const maxY = Math.max(...front.map(b => b.max[1]));
    const candidates = [];
    for (const low of front) {
      if (low.min[1] > EPS) continue;
      for (const high of front) {
        if (high === low || high.max[1] < maxY - EPS) continue;
        if (Math.abs(low.min[0] - high.min[0]) > EPS || Math.abs(low.max[0] - high.max[0]) > EPS) continue;
        const gap = high.min[1] - low.max[1];
        if (gap > .3) candidates.push({ low, high, gap });
      }
    }
    if (!candidates.length) continue;
    const { low, high } = candidates.sort((a, b) => (b.low.max[0] - b.low.min[0]) - (a.low.max[0] - a.low.min[0]))[0];
    const left = front.filter(b => b.max[0] <= low.min[0] + EPS && b.min[1] < low.max[1] && b.max[1] > high.min[1])
      .sort((a, b) => b.max[0] - a.max[0])[0];
    const right = front.filter(b => b.min[0] >= low.max[0] - EPS && b.min[1] < low.max[1] && b.max[1] > high.min[1])
      .sort((a, b) => a.min[0] - b.min[0])[0];
    const xMin = side.name === 'south' || side.name === 'north' ? (left ? left.max[0] : low.min[0]) : low.min[0];
    const xMax = side.name === 'south' || side.name === 'north' ? (right ? right.min[0] : low.max[0]) : low.max[0];
    const zMin = side.name === 'east' || side.name === 'west' ? (left ? left.max[2] : low.min[2]) : low.min[2];
    const zMax = side.name === 'east' || side.name === 'west' ? (right ? right.min[2] : low.max[2]) : low.max[2];
    if (side.name === 'south') {
      room.max[1] = maxY;
      const wall = { inner: low.min[2], outer: low.max[2], thickness: low.max[2] - low.min[2], normal: [0, 0, 1] };
      const opening = { xMin, xMax, yMin: low.max[1], yMax: high.min[1],
        center: [(xMin + xMax) / 2, (low.max[1] + high.min[1]) / 2, wall.outer] };
      return { room, wall, opening, front: front.map(b => ({ min: b.min, max: b.max })) };
    }
    if (side.name === 'north') {
      // Transform the north-wall window and room slab into the legacy +Z frame.
      const oldFloor = mapBoxLegacy(floor);
      const oldMaxY = maxY - NORTH_TO_LEGACY.y;
      const legacyRoom = { min: [oldFloor.min[0], 0, oldFloor.min[2]],
        max: [oldFloor.max[0], Math.max(oldMaxY, 2.7), oldFloor.max[2]] };
      const innerNew = low.max[2];       // room-facing face (larger z = closer to room)
      const outerNew = low.min[2];       // exterior face (smaller z)
      const wallInner = NORTH_TO_LEGACY.z - innerNew;
      const wallOuter = NORTH_TO_LEGACY.z - outerNew;
      const oldXMin = NORTH_TO_LEGACY.x - xMax;
      const oldXMax = NORTH_TO_LEGACY.x - xMin;
      const oldYMin = low.max[1] - NORTH_TO_LEGACY.y;
      const oldYMax = high.min[1] - NORTH_TO_LEGACY.y;
      const wall = { inner: wallInner, outer: wallOuter, thickness: wallOuter - wallInner, normal: [0, 0, 1] };
      const opening = { xMin: oldXMin, xMax: oldXMax, yMin: oldYMin, yMax: oldYMax,
        center: [(oldXMin + oldXMax) / 2, (oldYMin + oldYMax) / 2, wallOuter] };
      return { room: legacyRoom, wall, opening, front: front.map(b => mapBoxLegacy(b)) };
    }
  }
  throw new Error('no window gap found in the room walls');
}

/**
 * The exterior sill the city builder adds under the opening, and the point a
 * perched bird's feet rest on. `facade` is how far the exterior render skin
 * stands proud of the room's outer wall face.
 */
export function exteriorSill(window, { facade = .14, projection = .16, thickness = .055, overhang = .1, edgeInset = .035, pane = 'east' } = {}) {
  const { opening, wall } = window;
  const top = opening.yMin + .012;
  const back = wall.inner + wall.thickness * .5;
  const front = wall.outer + facade + projection;
  const sill = {
    min: [opening.xMin - overhang, top - thickness, back],
    max: [opening.xMax + overhang, top, front],
    top, front, facade: wall.outer + facade, width: opening.xMax - opening.xMin + overhang * 2,
    normal: [0, 0, 1]
  };
  // The opening has a centre mullion: the bird lands in the middle of one pane
  // (the east one by default — it has the clear sightline over the desk to the
  // bed), `edgeInset` in from the sill's outer edge. The bird's tail hangs
  // behind its feet while it lands, so it must hang outside the wall face
  // (docs/opening-cinematic/bird.md, "Contact rules").
  const span = opening.xMax - opening.xMin;
  const paneX = pane === 'west' ? opening.xMin + span * .25 : pane === 'center' ? opening.xMin + span * .5 : opening.xMin + span * .75;
  sill.pane = pane;
  sill.edgeInset = edgeInset;
  sill.landing = [paneX, top, front - edgeInset];
  return sill;
}

/**
 * Placement of the legacy street-frame city around the new north-wall bedroom.
 * The city model, roads and anchors are authored with the street window on the
 * +Z wall (the old room). In the game the city group is rotated 180° about Y
 * and translated by this vector, so every local city point `p` maps to world
 * `[x - p.x, y + p.y, z - p.z]` and every direction `d` to `[-d.x, d.y, -d.z]`.
 */
export const CITY_PLACEMENT = Object.freeze({ x: 0.235, y: -0.005, z: 0.925, rotationY: Math.PI });

export function cityPointToBedroom(p, placement = CITY_PLACEMENT) {
  return [placement.x - p[0], p[1] + placement.y, placement.z - p[2]];
}

export function cityDirToBedroom(d) {
  const flip = value => value === 0 ? 0 : -value;
  return [flip(d[0]), d[1] === 0 ? 0 : d[1], flip(d[2])];
}

/** Transform an axis-aligned box from the legacy city frame to the room frame. */
export function cityBoxToBedroom(box, placement = CITY_PLACEMENT) {
  const min = [placement.x - box.max[0], box.min[1] + placement.y, placement.z - box.max[2]];
  const max = [placement.x - box.min[0], box.max[1] + placement.y, placement.z - box.min[2]];
  return { ...box, min, max };
}

export function cityOpeningToBedroom(opening, placement = CITY_PLACEMENT) {
  const out = {
    ...opening,
    xMin: placement.x - opening.xMax,
    xMax: placement.x - opening.xMin,
    yMin: opening.yMin + placement.y,
    yMax: opening.yMax + placement.y
  };
  if (opening.center) out.center = cityPointToBedroom(opening.center, placement);
  return out;
}

/** Transform a generated opening anchor from city-local into bedroom world space. */
export function cityAnchorToBedroom(anchor, placement = CITY_PLACEMENT) {
  if (!anchor) return anchor;
  const out = { ...anchor };
  for (const key of ['position', 'target']) if (anchor[key]) out[key] = cityPointToBedroom(anchor[key], placement);
  for (const key of ['forward', 'normal', 'up', 'facing', 'inward', 'tangent']) if (anchor[key]) out[key] = cityDirToBedroom(anchor[key]);
  if (anchor.control) out.control = anchor.control.map(p => cityPointToBedroom(p, placement));
  if (anchor.samples) out.samples = anchor.samples.map(p => cityPointToBedroom(p, placement));
  if (anchor.tangents) out.tangents = anchor.tangents.map(d => cityDirToBedroom(d));
  if (anchor.sill) out.sill = cityBoxToBedroom(anchor.sill, placement);
  if (anchor.opening) out.opening = cityOpeningToBedroom(anchor.opening, placement);
  if (Number.isFinite(anchor.sillTop)) out.sillTop = anchor.sillTop + placement.y;
  if (Number.isFinite(anchor.edge)) out.edge = placement.z - anchor.edge;
  if (Number.isFinite(anchor.facade)) out.facade = placement.z - anchor.facade;
  return out;
}

/** Transform city-bounds footprints into bedroom world space (opening QA guard). */
export function cityBoundsToBedroom(bounds, placement = CITY_PLACEMENT) {
  if (!bounds) return bounds;
  return { ...bounds, items: (bounds.items ?? []).map(item => cityBoxToBedroom(item, placement)) };
}

/** Transform the bedroom-window.json description into bedroom world space. */
export function cityWindowToBedroom(window, placement = CITY_PLACEMENT) {
  if (!window) return window;
  const out = { ...window };
  if (window.room) out.room = cityBoxToBedroom(window.room, placement);
  if (window.wall) out.wall = {
    ...window.wall,
    inner: placement.z - window.wall.inner,
    outer: placement.z - window.wall.outer,
    normal: cityDirToBedroom(window.wall.normal)
  };
  if (window.opening) out.opening = cityOpeningToBedroom(window.opening, placement);
  if (window.front) out.front = window.front.map(f => cityBoxToBedroom(f, placement));
  if (window.sill) {
    const sill = cityBoxToBedroom(window.sill, placement);
    out.sill = {
      ...sill,
      top: window.sill.top + placement.y,
      front: placement.z - window.sill.front,
      facade: placement.z - window.sill.facade,
      normal: cityDirToBedroom(window.sill.normal),
      landing: cityPointToBedroom(window.sill.landing, placement)
    };
  }
  return out;
}

/** Walk lines from city-anchors.json transformed into bedroom world space. */
export function cityWalkToBedroom(points, placement = CITY_PLACEMENT) {
  return points.map(p => cityPointToBedroom(p, placement));
}

/**
 * Measure the north-wall bedroom window, its sill board and wall faces in the
 * live bedroom frame from scene.json colliders. Used by the opening anchors
 * after static batching has merged the authored meshes.
 */
export function findBedroomWindow(scene) {
  const boxes = (scene?.colliders ?? []).filter(unrotated).map(collider => ({
    ...box(collider),
    profileId: collider.profileId
  }));
  const glass = boxes.filter(b => b.profileId === 'room-glass' && b.size[2] < .05 && b.size[0] > .8 && b.size[1] > .8)
    .sort((a, b) => b.size[0] * b.size[1] - a.size[0] * a.size[1])[0];
  if (!glass) throw new Error('bedroom window glass collider not found');
  const opening = {
    xMin: glass.min[0], xMax: glass.max[0], yMin: glass.min[1], yMax: glass.max[1],
    center: [(glass.min[0] + glass.max[0]) / 2, (glass.min[1] + glass.max[1]) / 2, glass.min[2]]
  };
  const wallBoxes = boxes.filter(b => b.profileId === 'room-structure' &&
    Math.abs((b.min[2] + b.max[2]) / 2 - glass.min[2]) < .25 && b.size[2] < .3 && b.size[1] > .3);
  const wall = wallBoxes.length
    ? { inner: Math.max(...wallBoxes.map(b => b.max[2])), outer: Math.min(...wallBoxes.map(b => b.min[2])) }
    : { inner: glass.max[2] + .045, outer: glass.min[2] - .075 };
  const sills = boxes.filter(b => b.profileId === 'room-furnishing' && b.size[1] <= .1 &&
    b.size[0] >= (opening.xMax - opening.xMin) * .8 &&
    Math.abs(b.max[1] - opening.yMin) < .06 &&
    b.min[2] <= wall.inner + .05 && b.max[2] >= wall.inner - .05 && b.max[2] <= wall.inner + .5);
  const sill = sills.sort((a, b) => b.size[0] * b.size[2] - a.size[0] * a.size[2])[0];
  if (!sill) throw new Error('bedroom window sill collider not found');
  return {
    sill: { min: sill.min, max: sill.max },
    opening,
    wall,
    glass: { min: glass.min, max: glass.max }
  };
}
