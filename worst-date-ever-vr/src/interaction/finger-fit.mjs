// Grid search for one finger closing on a held prop (the adaptive contact grip).
//
// Three flexion increments and a splay are scored on a 5x5x5x5 grid, then
// refined around the winner on a 3x3x3x3 grid. Scoring a candidate probes the
// prop's surface up to sixteen times (a distance field over every collider
// part), which made one hand grip cost more than a whole frame on Quest.
//
// Every score term is non-negative, so a candidate whose cheap terms (tip
// contact, alignment, joint angles) or partial clearance penalty already reach
// the best score so far cannot become the winner, and its remaining surface
// probes are skipped. The scan order and the strict `<` comparison are
// unchanged (a tie keeps the lower original grid ordinal), so the winner is
// exactly the one the exhaustive scan picks (`prune: false` runs that scan;
// tests/finger-fit.test.mjs compares them).

export const FIT_STEPS = Object.freeze([0, .35, .7, 1.05, 1.4]);
export const FIT_SPLAYS = Object.freeze([-.45, 0, .45, -.75, .75]);
const FINE_DELTAS = Object.freeze([-.2, 0, .2]);
const SAMPLE_FRACTIONS = Object.freeze([.25, .5, .75, 1]);
const BOUND_SLACK = 1e-9;

const stepIndex = new Map(FIT_STEPS.map((value, index) => [value, index]));
const splayIndex = new Map(FIT_SPLAYS.map((value, index) => [value, index]));
const orderCache = new Map();

// Grid values near the preferred target first so the bound tightens early; the
// candidate's original ordinal still decides exact ties.
function ordered(values, kind, target) {
  const key = kind + target.toFixed(5);
  let list = orderCache.get(key);
  if (!list) {
    list = values.map((value, index) => ({ value, index }))
      .sort((a, b) => Math.abs(a.value - target) - Math.abs(b.value - target) || a.index - b.index)
      .map(entry => entry.value);
    orderCache.set(key, list);
  }
  return list;
}

/**
 * @param THREE three.js namespace (Vector3, Quaternion, MathUtils)
 * @param input { rest: Vector3[3] open phalanx vectors, root: knuckle, flexion: flexion axis,
 *   handNormal: splay axis, center: grip centre, desiredDir: preferred tip direction,
 *   desired: [3] preferred cumulative curls, radius: finger radius,
 *   surface(point): signed distance to the prop, fitSurface(point): distance field the tip is scored on }
 * @returns { thetas:[a1,a2,a3], splay, dirs:Vector3[3] } or null
 */
export function fitFinger(THREE, input, { prune = true } = {}) {
  const { rest, root, flexion, handNormal, center, desiredDir, desired, radius, surface, fitSurface } = input;
  const spin = new THREE.Quaternion(), tilt = new THREE.Quaternion();
  const dirs = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const joints = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const tipDirection = new THREE.Vector3(), probe = new THREE.Vector3();
  // The knuckle never moves: its distance (and the clearance penalty its
  // segment can never be below) is the same for every candidate.
  const rootGap = surface(root);
  const rootPenalty = rootGap < .007 ? (.007 - rootGap) * 6000 + (rootGap < 0 ? 12 : 0) : 0;
  let best = null, bestScore = Infinity, bestOrdinal = Infinity;

  // Generic evaluator used by the 3x3x3x3 refinement.
  const evaluate = (a1, a2, a3, splay, ordinal) => {
    const angle = Math.abs(a1 - desired[0]) * .06 +
      Math.abs(a1 + a2 - desired[1]) * .05 +
      Math.abs(a1 + a2 + a3 - desired[2]) * .04 + Math.abs(splay) * .05;
    const bound = prune ? bestScore + BOUND_SLACK : Infinity;
    if (angle + rootPenalty > bound) return;
    tilt.setFromAxisAngle(handNormal, splay);
    for (let index = 0; index < 3; index++) {
      spin.setFromAxisAngle(flexion, index === 0 ? a1 : index === 1 ? a1 + a2 : a1 + a2 + a3);
      dirs[index].copy(rest[index]).applyQuaternion(spin).applyQuaternion(tilt);
    }
    joints[0].copy(root);
    for (let k = 0; k < 3; k++) joints[k + 1].copy(joints[k]).add(dirs[k]);
    const tip = joints[3];
    const tipGap = fitSurface(tip);
    tipDirection.copy(tip).sub(center);
    if (tipDirection.lengthSq() < 1e-9) tipDirection.copy(desiredDir);
    tipDirection.normalize();
    const alignment = 1 - tipDirection.dot(desiredDir);
    const contact = Math.abs(tipGap - (radius + .002)) * 110 + Math.max(0, tipGap - .014) * 80;
    const floor = contact + alignment * .55 + angle;
    if (floor + rootPenalty > bound) return;
    let clearancePenalty = 0;
    let tipSurface = Infinity;
    let boundaryGap = rootGap;
    for (let k = 0; k < 3; k++) {
      const origin = joints[k], direction = dirs[k];
      let gap = boundaryGap;
      let nextBoundary = Infinity;
      if (prune && gap < .007) {
        const pending = (.007 - gap) * 6000 + (gap < 0 ? 12 : 0);
        if (floor + clearancePenalty + pending > bound) return;
      }
      for (let f = 0; f < SAMPLE_FRACTIONS.length; f++) {
        const sample = surface(probe.copy(origin).addScaledVector(direction, SAMPLE_FRACTIONS[f]));
        if (f === SAMPLE_FRACTIONS.length - 1) {
          if (k < 2) nextBoundary = sample;
          else tipSurface = sample;
        }
        if (sample < gap) {
          gap = sample;
          if (prune && gap < .007) {
            const pending = (.007 - gap) * 6000 + (gap < 0 ? 12 : 0);
            if (floor + clearancePenalty + pending > bound) return;
          }
        }
      }
      if (gap < .007) {
        clearancePenalty += (.007 - gap) * 6000 + (gap < 0 ? 12 : 0);
        if (prune && floor + clearancePenalty > bound) return;
      }
      boundaryGap = nextBoundary;
    }
    if (tipSurface < .007) clearancePenalty += (.007 - tipSurface) * 7000;
    const score = contact + alignment * .55 + clearancePenalty + angle;
    if (score < bestScore || (score === bestScore && ordinal < bestOrdinal)) {
      bestScore = score;
      bestOrdinal = ordinal;
      best = { thetas: [a1, a2, a3], splay, dirs: dirs.map(vector => vector.clone()) };
    }
  };

  const a1Order = ordered(FIT_STEPS, 's', desired[0]);
  const a2Order = ordered(FIT_STEPS, 's', desired[1] - desired[0]);
  const a3Order = ordered(FIT_STEPS, 's', desired[2] - desired[1]);
  const splayOrder = ordered(FIT_SPLAYS, 'p', 0);

  // Initial 5x5x5x5 grid. Rotations, joints and the first two segments are
  // hoisted out of the inner loops: they depend only on the cumulative angles
  // and splay, so each is probed once instead of once per a3 (or a2, a3).
  // The flexion rotation only depends on the cumulative angle (a few dozen
  // distinct values), so it is shared across candidates and splays too.
  const spun = [new Map(), new Map(), new Map()];
  const spinRest = (index, angle) => {
    let vector = spun[index].get(angle);
    if (!vector) {
      spin.setFromAxisAngle(flexion, angle);
      vector = rest[index].clone().applyQuaternion(spin);
      spun[index].set(angle, vector);
    }
    return vector;
  };
  const dir0 = new THREE.Vector3(), dir1 = new THREE.Vector3(), dir2 = new THREE.Vector3();
  const joint1 = new THREE.Vector3(), joint2 = new THREE.Vector3(), tip = new THREE.Vector3();
  const sample = new THREE.Vector3();
  for (const splay of splayOrder) {
    const splayOrdinal = splayIndex.get(splay);
    const splayAngle = Math.abs(splay) * .05;
    if (prune && splayAngle + rootPenalty > bestScore + BOUND_SLACK) continue;
    tilt.setFromAxisAngle(handNormal, splay);
    for (const a1 of a1Order) {
      const i1 = stepIndex.get(a1);
      const angle1 = Math.abs(a1 - desired[0]) * .06;
      if (prune && angle1 + splayAngle + rootPenalty > bestScore + BOUND_SLACK) continue;
      dir0.copy(spinRest(0, a1)).applyQuaternion(tilt);
      joint1.copy(root).add(dir0);
      let seg0Gap = null, joint1Gap = Infinity;
      for (const a2 of a2Order) {
        const i2 = stepIndex.get(a2);
        const sum12 = a1 + a2;
        const angle2 = angle1 + Math.abs(sum12 - desired[1]) * .05;
        if (prune && angle2 + splayAngle + rootPenalty > bestScore + BOUND_SLACK) continue;
        dir1.copy(spinRest(1, sum12)).applyQuaternion(tilt);
        joint2.copy(joint1).add(dir1);
        let seg1Gap = null, joint2Gap = Infinity;
        for (const a3 of a3Order) {
          const i3 = stepIndex.get(a3);
          const sum123 = sum12 + a3;
          const angle = angle2 + Math.abs(sum123 - desired[2]) * .04 + splayAngle;
          const bound = prune ? bestScore + BOUND_SLACK : Infinity;
          if (angle + rootPenalty > bound) continue;
          const ordinal = ((i1 * FIT_STEPS.length + i2) * FIT_STEPS.length + i3) * FIT_SPLAYS.length + splayOrdinal;
          dir2.copy(spinRest(2, sum123)).applyQuaternion(tilt);
          tip.copy(joint2).add(dir2);
          const tipGap = fitSurface(tip);
          tipDirection.copy(tip).sub(center);
          if (tipDirection.lengthSq() < 1e-9) tipDirection.copy(desiredDir);
          tipDirection.normalize();
          const alignment = 1 - tipDirection.dot(desiredDir);
          const contact = Math.abs(tipGap - (radius + .002)) * 110 + Math.max(0, tipGap - .014) * 80;
          const floor = contact + alignment * .55 + angle;
          if (floor + rootPenalty > bound) continue;
          if (seg0Gap === null) {
            let gap = rootGap;
            for (let f = 0; f < SAMPLE_FRACTIONS.length; f++) {
              const value = surface(sample.copy(root).addScaledVector(dir0, SAMPLE_FRACTIONS[f]));
              if (f === SAMPLE_FRACTIONS.length - 1) joint1Gap = value;
              if (value < gap) gap = value;
            }
            seg0Gap = gap;
          }
          if (seg1Gap === null) {
            let gap = joint1Gap;
            for (let f = 0; f < SAMPLE_FRACTIONS.length; f++) {
              const value = surface(sample.copy(joint1).addScaledVector(dir1, SAMPLE_FRACTIONS[f]));
              if (f === SAMPLE_FRACTIONS.length - 1) joint2Gap = value;
              if (value < gap) gap = value;
            }
            seg1Gap = gap;
          }
          let clearancePenalty = 0;
          if (seg0Gap < .007) {
            clearancePenalty += (.007 - seg0Gap) * 6000 + (seg0Gap < 0 ? 12 : 0);
            if (prune && floor + clearancePenalty > bound) continue;
          }
          if (seg1Gap < .007) {
            clearancePenalty += (.007 - seg1Gap) * 6000 + (seg1Gap < 0 ? 12 : 0);
            if (prune && floor + clearancePenalty > bound) continue;
          }
          let gap2 = joint2Gap;
          let tipSurface = Infinity;
          let pruned = false;
          if (prune && gap2 < .007) {
            const pending = (.007 - gap2) * 6000 + (gap2 < 0 ? 12 : 0);
            if (floor + clearancePenalty + pending > bound) pruned = true;
          }
          for (let f = 0; !pruned && f < SAMPLE_FRACTIONS.length - 1; f++) {
            const value = surface(sample.copy(joint2).addScaledVector(dir2, SAMPLE_FRACTIONS[f]));
            if (value < gap2) {
              gap2 = value;
              if (prune && gap2 < .007) {
                const pending = (.007 - gap2) * 6000 + (gap2 < 0 ? 12 : 0);
                if (floor + clearancePenalty + pending > bound) pruned = true;
              }
            }
          }
          if (pruned) continue;
          tipSurface = surface(tip);
          if (tipSurface < gap2) gap2 = tipSurface;
          if (gap2 < .007) {
            clearancePenalty += (.007 - gap2) * 6000 + (gap2 < 0 ? 12 : 0);
            if (prune && floor + clearancePenalty > bound) continue;
          }
          if (tipSurface < .007) clearancePenalty += (.007 - tipSurface) * 7000;
          const score = contact + alignment * .55 + clearancePenalty + angle;
          if (score < bestScore || (score === bestScore && ordinal < bestOrdinal)) {
            bestScore = score;
            bestOrdinal = ordinal;
            best = { thetas: [a1, a2, a3], splay,
              dirs: [dir0.clone(), dir1.clone(), dir2.clone()] };
          }
        }
      }
    }
  }

  if (best) {
    const seed = best;
    let ordinal = FIT_STEPS.length ** 3 * FIT_SPLAYS.length;
    for (const da of FINE_DELTAS) for (const db of FINE_DELTAS) for (const dc of FINE_DELTAS)
      for (const ds of FINE_DELTAS) {
        evaluate(THREE.MathUtils.clamp(seed.thetas[0] + da, 0, 1.55),
          THREE.MathUtils.clamp(seed.thetas[1] + db, 0, 1.55),
          THREE.MathUtils.clamp(seed.thetas[2] + dc, 0, 1.45),
          THREE.MathUtils.clamp(seed.splay + ds, -1.1, 1.1), ordinal++);
      }
  }
  return best;
}
