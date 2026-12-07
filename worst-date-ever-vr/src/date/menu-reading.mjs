// The book opens at reading distance. Hysteresis gives the player room to
// tilt it and turn pages without toggling the cover at the boundary.
export function menuInReadingRange(eye, forward, book, pickupHeight, wasReading) {
  const height = eye.y - book.y;
  const x = book.x - eye.x;
  const z = book.z - eye.z;
  const depth = Math.hypot(x, z);
  const facing = (x * forward.x + z * forward.z) / (Math.hypot(forward.x, forward.z) || 1);
  return book.y - pickupHeight > (wasReading ? .06 : .10) &&
    height > -.08 && height < (wasReading ? .65 : .49) &&
    depth > .13 && depth < (wasReading ? .82 : .67) && facing > depth * .44;
}
