/**
 * Grab selection for stacked props (cheese on a board, bread on a plate,
 * fruit in a bowl, a book on a book).
 *
 * Selection is about intent, not collision: the upper prop's box often covers
 * most of the lower one (the cheese pile spans 60% of the board and stands
 * 17 cm tall), so "smaller body wins" always picked the rider. Instead, a
 * stacked pair is resolved by where the hand actually is:
 *   - on the upper prop (touching its collider or visual box) -> upper;
 *   - on the lower prop's own collider (its rim, handle, edge) -> lower;
 *   - otherwise the closer of the upper prop and the lower prop's grip zones
 *     or collider wins.
 * Pairs that are not stacked keep the caller's ordering.
 *
 * `measure` supplies signed distances (negative inside) for a prop:
 *   body(prop) -> cannon body; collider(prop, point); visual?(prop, point);
 *   zone?(prop, point) -> distance to the nearest grip-zone anchor.
 */
import { Vec3 } from 'cannon-es';

const anchor = new Vec3();

/** True when `upper` rests on or in `lower`: centre inside lower's
 * horizontal footprint, bottom above lower's bottom and within `gap` of its
 * top (or inside it, like bread in a basket, whose centre is below the hollow
 * basket's). Uses AABBs, so it works for sleeping bodies, which have no
 * contacts. */
export function restsOn(upper, lower, gap = .02) {
  if (!upper || !lower || upper === lower) return false;
  upper.updateAABB();
  lower.updateAABB();
  const u = upper.aabb, l = lower.aabb, p = upper.position;
  return u.lowerBound.y > l.lowerBound.y + .002 &&
    p.x >= l.lowerBound.x && p.x <= l.upperBound.x && p.z >= l.lowerBound.z && p.z <= l.upperBound.z &&
    u.lowerBound.y <= l.upperBound.y + gap;
}

/** Which of a stacked pair the hand at `point` means. */
export function preferStackIntent(point, upper, lower, measure, touch = .01) {
  const onUpper = Math.min(measure.collider(upper, point), measure.visual?.(upper, point) ?? Infinity);
  if (onUpper <= touch) return upper;
  const onLower = measure.collider(lower, point);
  if (onLower <= touch) return lower;
  return Math.min(onLower, measure.zone?.(lower, point) ?? Infinity) < onUpper ? lower : upper;
}

/** Return `props` (already ordered by the caller) with the intended prop of
 * any stacked pair moved to the front. Every candidate stays in the list so a
 * caller can fall back to the next one when a pickup is refused. */
export function rankGrabCandidates(props, point, measure, touch = .01) {
  if (props.length < 2) return props;
  let winner = props[0];
  for (const prop of props.slice(1)) {
    const a = measure.body(winner), b = measure.body(prop);
    if (restsOn(b, a)) winner = preferStackIntent(point, prop, winner, measure, touch);
    else if (restsOn(a, b)) winner = preferStackIntent(point, winner, prop, measure, touch);
  }
  return [winner, ...props.filter(prop => prop !== winner)];
}

/** Distance from `point` to the nearest grip-zone anchor (body-local
 * `local_position_m`) of a body; Infinity without zones. */
export function gripZoneDistance(body, zones, point) {
  let best = Infinity;
  for (const zone of zones ?? []) {
    if (!zone.local_position_m) continue;
    body.quaternion.vmult(anchor.set(...zone.local_position_m), anchor).vadd(body.position, anchor);
    best = Math.min(best, Math.hypot(point.x - anchor.x, point.y - anchor.y, point.z - anchor.z));
  }
  return best;
}
