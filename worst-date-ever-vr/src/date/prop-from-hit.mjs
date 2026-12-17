/**
 * Walks a raycast hit's ancestor chain until it reaches a registered prop
 * mesh. Returns null when the chain ends without matching, so hits on props
 * outside the table group (e.g. dynamic chairs) never throw.
 */
export function propFromHit(object, meshToProp) {
  let node = object;
  while (node && !meshToProp.has(node)) node = node.parent;
  return node ? meshToProp.get(node) ?? null : null;
}
