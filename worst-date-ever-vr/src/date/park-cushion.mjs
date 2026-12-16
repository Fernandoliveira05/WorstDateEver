/**
 * The park date's floor cushion (Almofada_Caio) as ground: its surface height
 * at any point, so his feet can stand on it while he gets up, turns and steps
 * off. Measured from the merged park-scenery.glb: flat top at 0.159 m out to
 * ~0.19 m from the centre, rounded down to the blanket by ~0.30 m; footprint
 * 0.58 x 0.57 m around park-layout.json's `seats.date` point.
 */
const PROFILE = [[0, .1615], [.19, .159], [.21, .145], [.26, .112], [.285, .08], [.305, 0]];

/** Height of the rounded profile at distance `d` from the centre (one axis). */
export function cushionProfile(d) {
  const a = Math.abs(d);
  if (a >= PROFILE.at(-1)[0]) return 0;
  for (let i = 1; i < PROFILE.length; i++) {
    const [d1, h1] = PROFILE[i];
    if (a <= d1) {
      const [d0, h0] = PROFILE[i - 1];
      return h0 + (h1 - h0) * (a - d0) / (d1 - d0);
    }
  }
  return 0;
}

/** Ground height (m) at (x, z) given the cushion centre { x, z }; 0 off it. */
export function cushionHeight(center, x, z) {
  return Math.min(cushionProfile(x - center.x), cushionProfile(z - center.z));
}
