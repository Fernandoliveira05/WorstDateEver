import { Body } from 'cannon-es';

const box = (size, position, rotation = [0, 0, 0, 1]) => ({ size, position, rotation });

export function hollowBoxShapes([width, height, depth], thickness, center = [0, 0, 0]) {
  const [x, y, z] = center;
  const mid = y + (height + thickness) / 2;
  return [
    box([width, thickness, depth], [x, y + thickness / 2, z]),
    ...[-1, 1].flatMap(side => [
      box([width, height - thickness, thickness], [x, mid, z + side * (depth - thickness) / 2]),
      box([thickness, height - thickness, depth - thickness * 2], [x + side * (width - thickness) / 2, mid, z])
    ])
  ];
}

export function plateShapes(shape) {
  const [width, height, depth] = shape.size;
  const [x, y, z] = shape.position;
  const base = box([width * .87, height * .79, depth * .87], [x, y - height * .105, z], shape.rotation);
  const rim = 8;
  const radius = Math.min(width, depth) * .455;
  return [base, ...Array.from({ length: rim }, (_, index) => {
    const angle = Math.PI * 2 * index / rim;
    return box([.88 * radius, height * .68, radius * .22],
      [x + Math.sin(angle) * radius, y + height * .16, z + Math.cos(angle) * radius],
      [0, Math.sin(angle / 2), 0, Math.cos(angle / 2)]);
  })];
}

/** Seeded or player-added contents count when their center is inside the open
 * volume. No constraints or local transforms are added to the contents. */
export function wakeContainerContents(container, bodies) {
  container.updateAABB();
  const { lowerBound, upperBound } = container.aabb;
  for (const body of bodies) {
    if (body === container || body.type !== Body.DYNAMIC || body.userData?.hand) continue;
    const { x, y, z } = body.position;
    if (x >= lowerBound.x && x <= upperBound.x && z >= lowerBound.z && z <= upperBound.z &&
        y >= lowerBound.y && y <= upperBound.y + Math.min(.08, body.boundingRadius)) body.wakeUp();
  }
}

/**
 * Bodies riding on held bodies, from the last step's contacts.
 *
 * A held prop drags along whatever rests on it (a book on a book, the blocks
 * in the basket, a box on a box) and pushes whatever it touches. Each of those
 * must stay awake while the hold lasts: a sleeping body is solved as infinite
 * mass, so a box asleep on top of the held box pins it to the floor. Contacts
 * are walked from every held body up to `depth` links (at most `limit` bodies
 * per hold). A body is part of the carried `load` only when it rests on the
 * held body or on another carried body (a near-vertical contact normal
 * pointing up into it); side neighbours are woken but carry no weight. `carried` lists
 * those resting bodies (the root excluded).
 */
export function collectRiders(held, contacts, { depth = 3, limit = 24, vertical = .6 } = {}) {
  const result = new Map();
  if (!held.size) return result;
  const links = new Map();
  const link = (from, to, ny) => {
    let list = links.get(from);
    if (!list) links.set(from, list = []);
    list.push({ body: to, ny });
  };
  for (const contact of contacts) {
    const { bi, bj } = contact;
    if (bi.type !== Body.DYNAMIC || bj.type !== Body.DYNAMIC || bi.userData?.hand || bj.userData?.hand) continue;
    // `ny` is the contact normal seen from the first body (ni points from bi
    // to bj): positive when the second body sits on top of the first there.
    link(bi, bj, contact.ni.y);
    link(bj, bi, -contact.ni.y);
  }
  for (const root of held) {
    const bodies = new Set();
    const carried = new Set([root]);
    const seen = new Set([root]);
    let load = 0;
    let frontier = [root];
    for (let level = 0; level < depth && frontier.length; level++) {
      const next = [];
      for (const supporter of frontier) for (const { body, ny } of links.get(supporter) ?? []) {
        if (seen.has(body) || held.has(body) || bodies.size >= limit) continue;
        seen.add(body);
        bodies.add(body);
        next.push(body);
        // Judged by the contact normal, not the centres: bread on a basket
        // floor sits well below the hollow basket's centre.
        if (carried.has(supporter) && ny >= vertical) {
          carried.add(body);
          load += body.mass;
        }
      }
      frontier = next;
    }
    carried.delete(root);
    result.set(root, { bodies, load, carried });
  }
  return result;
}

/**
 * Wake every dynamic body touching `body` (AABB overlap within `margin`).
 * Two sleeping bodies produce no contacts at all, so at pickup the cheese
 * asleep on the board is invisible to collectRiders for the first step and
 * is solved as infinite mass against the lifting board. Hands are skipped.
 */
export function wakeTouching(body, bodies, margin = .01) {
  body.updateAABB();
  const { lowerBound: low, upperBound: high } = body.aabb;
  const woken = [];
  for (const other of bodies) {
    if (other === body || other.type !== Body.DYNAMIC || other.userData?.hand) continue;
    if (other.aabbNeedsUpdate) other.updateAABB();
    const a = other.aabb;
    if (a.lowerBound.x > high.x + margin || a.upperBound.x < low.x - margin ||
        a.lowerBound.y > high.y + margin || a.upperBound.y < low.y - margin ||
        a.lowerBound.z > high.z + margin || a.upperBound.z < low.z - margin) continue;
    other.wakeUp();
    woken.push(other);
  }
  return woken;
}
