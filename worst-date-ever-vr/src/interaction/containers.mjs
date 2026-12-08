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
