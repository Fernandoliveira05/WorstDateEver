import { Box, Vec3 } from 'cannon-es';

/** Swept world-space probe against the body's padded local box shapes. */
export function touchesBody(body, previous, point, radius) {
  const start = body.pointToLocalFrame(new Vec3().copy(previous));
  const end = body.pointToLocalFrame(new Vec3().copy(point));
  return body.shapes.some((shape, index) => {
    if (!(shape instanceof Box)) return false;
    const inverse = body.shapeOrientations[index].conjugate();
    const offset = body.shapeOffsets[index];
    const from = inverse.vmult(start.vsub(offset));
    const to = inverse.vmult(end.vsub(offset));
    let enter = 0, leave = 1;
    for (const axis of ['x', 'y', 'z']) {
      const limit = shape.halfExtents[axis] + radius;
      const motion = to[axis] - from[axis];
      if (Math.abs(motion) < 1e-6) {
        if (Math.abs(from[axis]) > limit) return false;
        continue;
      }
      const a = (-limit - from[axis]) / motion, b = (limit - from[axis]) / motion;
      enter = Math.max(enter, Math.min(a, b));
      leave = Math.min(leave, Math.max(a, b));
      if (enter > leave) return false;
    }
    return true;
  });
}
