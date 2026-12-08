const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const dot = ([x, y, z], p) => x * p[0] + y * p[1] + z * p[2];

// Positive abscissas and weights of the eight-point Gauss–Legendre rule.
const gauss = [[.1834346425, .3626837834], [.5255324099, .3137066459],
  [.7966664774, .2223810345], [.9602898565, .1012285363]];

function diskFraction(t) {
  if (t <= -1) return 0;
  if (t >= 1) return 1;
  return .5 + (Math.asin(t) + t * Math.sqrt(1 - t * t)) / Math.PI;
}

/** Integrate circular sections of the inner frustums under a plane. Split at
 * tangencies before quadrature so near-horizontal cup axes stay well behaved. */
export function createLiquidVolume(profile) {
  const rings = profile.interior;
  const layers = rings.slice(1).map(([high, outer], i) => {
    const [low, inner] = rings[i];
    return { low, height: high - low, inner, change: outer - inner };
  });
  const capacity = layers.reduce((sum, { height, inner, change }) =>
    sum + height * (inner * inner + inner * change + change * change / 3), 0);

  function section([nx, ny, nz]) {
    const radial = Math.hypot(nx, nz);
    const low = Math.min(...rings.map(([y, r]) => ny * y - radial * r));
    const high = Math.max(...rings.map(([y, r]) => ny * y + radial * r));
    function volumeAt(offset) {
      let total = 0;
      for (const { low, height, inner, change } of layers) {
        const clearance = offset - ny * low;
        const vertical = ny * height;
        const edges = [0, 1];
        for (const sign of [-1, 1]) {
          const cut = (clearance - sign * radial * inner) / (vertical + sign * radial * change);
          if (cut > 0 && cut < 1) edges.push(cut);
        }
        edges.sort((a, b) => a - b);
        const areaAt = t => {
          const radius = inner + t * change;
          const head = clearance - t * vertical;
          const fraction = radial < 1e-8 ? Number(head >= 0) : diskFraction(head / (radial * radius));
          return radius * radius * fraction;
        };
        for (let i = 1; i < edges.length; i++) {
          const center = (edges[i] + edges[i - 1]) * .5, span = (edges[i] - edges[i - 1]) * .5;
          for (const [x, weight] of gauss) total += height * span * weight *
            (areaAt(center - span * x) + areaAt(center + span * x));
        }
      }
      return total * profile.capacityL / capacity;
    }
    return {
      volumeAt,
      offsetFor(volume) {
        let a = low, b = high;
        if (volume <= 0) return a;
        if (volume >= profile.capacityL) return b;
        for (let i = 0; i < 22; i++) {
          const middle = (a + b) * .5;
          if (volumeAt(middle) < volume) a = middle;
          else b = middle;
        }
        return (a + b) * .5;
      }
    };
  }
  return { section, rim: rings.at(-1) };
}

export function createSlosh() {
  const slope = [0, 0], velocity = [0, 0], smoothed = [0, 0, 0];
  return {
    slope,
    step(acceleration, delta) {
      const duration = clamp(delta, 0, .1);
      for (let axis = 0; axis < 3; axis++) {
        smoothed[axis] += (clamp(acceleration[axis], -35, 35) - smoothed[axis]) * (1 - Math.exp(-duration / .08));
      }
      const vertical = Math.max(4, 9.81 + smoothed[1]);
      const frequency = 2 * Math.PI * 1.8;
      const steps = Math.max(1, Math.ceil(duration * 120 - 1e-10));
      const dt = duration / steps;
      for (let step = 0; step < steps; step++) for (let axis = 0; axis < 2; axis++) {
        const target = clamp(-smoothed[axis * 2] / vertical, -.48, .48);
        velocity[axis] += (frequency ** 2 * (target - slope[axis]) - .25 * 2 * frequency * velocity[axis]) * dt;
        slope[axis] = clamp(slope[axis] + velocity[axis] * dt, -.65, .65);
      }
      return Math.min(1, Math.hypot(...velocity) / 3 + Math.hypot(...slope));
    }
  };
}

export function rimOutlet([height, radius], normal) {
  const radial = Math.hypot(normal[0], normal[2]);
  return radial > 1e-8
    ? [-radius * normal[0] / radial, height, -radius * normal[2] / radial]
    : [0, height, 0];
}

export function liquidFlow(profile, volume, offset, normal, rim, { delta, up, mouthDistance = Infinity }) {
  const head = offset - dot(normal, rim);
  if (!profile.pourable || volume <= 0 || delta <= 0) return null;
  const lastDrops = up < -.35 && head >= 0 && volume <= .003;
  if (!lastDrops && head <= .0005) return null;
  const kind = profile.drinkable && up < .78 && mouthDistance <= .09 ? 'drink' : 'pour';
  const flow = (profile.flowLps ?? .32) * Math.sqrt(clamp(head / .025, 0, 4));
  const amount = lastDrops ? volume : Math.min(volume, delta * flow);
  return { kind, amount, rate: amount / delta };
}
