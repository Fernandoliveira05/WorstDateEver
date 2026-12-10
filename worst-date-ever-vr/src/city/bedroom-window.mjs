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
export function findStreetWindow(scene) {
  const boxes = scene.colliders.filter(unrotated).map(box);
  // The floor slab is the widest, thinnest box at floor level.
  const floor = boxes.filter(b => b.size[1] < .3 && b.max[1] <= .01)
    .sort((a, b) => b.size[0] * b.size[2] - a.size[0] * a.size[2])[0];
  if (!floor) throw new Error('bedroom floor collider not found');
  const room = { min: [floor.min[0], floor.max[1], floor.min[2]], max: [floor.max[0], 0, floor.max[2]] };
  const walls = boxes.filter(b => b.size[2] < .3 && b.size[0] > .1 && b.size[1] > .3);
  // Outermost +z wall pieces sitting on the floor slab's front edge.
  const front = walls.filter(b => Math.abs((b.min[2] + b.max[2]) / 2 - room.max[2]) < .1);
  if (!front.length) throw new Error('front wall colliders not found');
  room.max[1] = Math.max(...front.map(b => b.max[1]));
  const candidates = [];
  for (const low of front) {
    if (low.min[1] > EPS) continue;
    for (const high of front) {
      if (high === low || high.max[1] < room.max[1] - EPS) continue;
      if (Math.abs(low.min[0] - high.min[0]) > EPS || Math.abs(low.max[0] - high.max[0]) > EPS) continue;
      const gap = high.min[1] - low.max[1];
      if (gap > .3) candidates.push({ low, high, gap });
    }
  }
  if (!candidates.length) throw new Error('no window gap found in the front wall');
  const { low, high } = candidates.sort((a, b) => (b.low.max[0] - b.low.min[0]) - (a.low.max[0] - a.low.min[0]))[0];
  // The side jambs are the nearest wall pieces left and right of the gap.
  const left = front.filter(b => b.max[0] <= low.min[0] + EPS && b.min[1] < low.max[1] && b.max[1] > high.min[1])
    .sort((a, b) => b.max[0] - a.max[0])[0];
  const right = front.filter(b => b.min[0] >= low.max[0] - EPS && b.min[1] < low.max[1] && b.max[1] > high.min[1])
    .sort((a, b) => a.min[0] - b.min[0])[0];
  const xMin = left ? left.max[0] : low.min[0];
  const xMax = right ? right.min[0] : low.max[0];
  const wall = { inner: low.min[2], outer: low.max[2], thickness: low.max[2] - low.min[2], normal: [0, 0, 1] };
  const opening = { xMin, xMax, yMin: low.max[1], yMax: high.min[1], center: [(xMin + xMax) / 2, (low.max[1] + high.min[1]) / 2, wall.outer] };
  return { room, wall, opening, front: front.map(b => ({ min: b.min, max: b.max })) };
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
