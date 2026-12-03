const point = (x, z) => [x, 0, z];
export const parkWalkerRoutes = [
  [point(-11, -3.08), point(11, -3.08)],
  [point(11, -3.72), point(-11, -3.72)]
];
export const parkVendor = point(4.40, -3.10);
export const parkGuest = point(-5.10, -2.80);

export function venueNpcRoutes(picnic) {
  const serviceHome = picnic ? point(4.30, -3.10) : point(3.65, -3.30);
  const serviceEnd = picnic ? point(1.15, -.72) : point(.98, -.44);
  const service = picnic ?
    [serviceHome, point(3.20, -2.40), point(1.60, -1.10), serviceEnd] :
    [serviceHome, point(2.5, -3.16), point(1.10, -2.18), serviceEnd];
  const entry = [point(4.19, -8.10), point(4.19, -6.00), point(.64, -5.76), point(.64, -4.04)];
  const dateAisle = [point(1.13, -3.68), point(1.13, -1.27)];
  return {
    service, serviceHome, serviceEnd,
    arrival: picnic ?
      [point(5.80, -1.10), point(1.50, -1.10), point(.35, -.90), point(0, -.66)] :
      [...entry, ...dateAisle, point(0, -1.27)],
    guest: picnic ?
      [point(7.0, -2.0), point(2.0, -2.0), point(1.6, -4.9), point(1.35, -4.9)] :
      [...entry.slice(0, -1), point(.64, -4.9), point(1.35, -4.9)],
    visitor: picnic ? [point(-5.60, -1.15), point(-1.55, -1.15), point(-1.30, -.85)] :
      [...entry, ...dateAisle.slice(0, 1), point(1.13, -1.38)],
    restroom: picnic ?
      [point(-3.88, -4.60), point(-4.24, -4.60), point(-4.24, -3.20), point(-6.00, -3.20)] :
      [point(-3.88, -4.60), point(-4.24, -4.60), point(-4.24, -6.49), point(-5.86, -6.49)]
  };
}

function clear(x, z, x0, z0, stationary, occupied) {
  const radius = .235;
  for (const { position: [ox, , oz], size: [w, , d] } of stationary) {
    const distance = (x, z) => Math.hypot(Math.max(0, Math.abs(x - ox) - w / 2),
      Math.max(0, Math.abs(z - oz) - d / 2));
    const next = distance(x, z);
    if (next < radius && next < distance(x0, z0) + .0001) return false;
  }
  return occupied.every(({ x: ox, z: oz }) => {
    const next = Math.hypot(x - ox, z - oz);
    return next >= .54 || next > Math.hypot(x0 - ox, z0 - oz) + .0001;
  });
}

// The authored paths keep people in the aisles. A short step check also lets
// somebody yield or pass around another actor sharing an intersection.
export function npcStep(x, z, targetX, targetZ, maxStep, stationary, occupied) {
  const dx = targetX - x, dz = targetZ - z;
  const length = Math.hypot(dx, dz);
  if (length < 1e-5 || maxStep <= 0) return [x, z];
  const step = Math.min(length, maxStep);
  const nx = dx / length, nz = dz / length;
  for (const angle of [0, .54, -.54, 1.08, -1.08, 1.49, -1.49]) {
    const c = Math.cos(angle), s = Math.sin(angle);
    const tx = x + (nx * c - nz * s) * step;
    const tz = z + (nz * c + nx * s) * step;
    if (clear(tx, tz, x, z, stationary, occupied)) return [tx, tz];
  }
  return [x, z];
}
