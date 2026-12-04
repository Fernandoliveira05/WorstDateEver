import { Box, ConvexPolyhedron, Sphere, Trimesh, Vec3 } from 'cannon-es';

const geometryQueries = new WeakMap();

// Convex face planes give a conservative clearance at edges and corners.
// Cannon's Cylinder is a ConvexPolyhedron with its axis along local Y.
function convexQuery(shape) {
  const planes = shape.faceNormals.map((normal, i) => ({
    normal, offset: normal.dot(shape.vertices[shape.faces[i][0]])
  }));
  return point => {
    let distance = -Infinity;
    for (const { normal, offset } of planes) distance = Math.max(distance, normal.dot(point) - offset);
    return distance;
  };
}

function trimeshQuery(THREE, shape) {
  const a = new Vec3(), b = new Vec3(), c = new Vec3();
  const triangle = new THREE.Triangle(), closest = new THREE.Vector3();
  const bounds = new THREE.Box3().makeEmpty();
  const triangles = Array.from({ length: shape.indices.length / 3 }, (_, i) => {
    shape.getTriangleVertices(i, a, b, c);
    const face = new THREE.Triangle(new THREE.Vector3().copy(a), new THREE.Vector3().copy(b),
      new THREE.Vector3().copy(c));
    for (const vertex of [face.a, face.b, face.c]) bounds.expandByPoint(vertex);
    return face;
  });
  const ray = new THREE.Ray(new THREE.Vector3(), new THREE.Vector3(1, .371, .157).normalize());
  const near = new THREE.Vector3();
  // Winding determines whether the mesh encloses volume. Open triangle
  // surfaces (such as a single panel) use two-sided, unsigned clearance.
  const edges = new Map();
  for (const { a, b, c } of triangles) {
    for (const [u, v] of [[a, b], [b, c], [c, a]]) {
      const first = u.toArray().join(','), second = v.toArray().join(',');
      const key = first < second ? first + ';' + second : second + ';' + first;
      const [count, sum] = edges.get(key) ?? [0, 0];
      edges.set(key, [count + 1, sum + (first < second ? 1 : -1)]);
    }
  }
  const closed = triangles.length > 0 && [...edges.values()].every(([count, sum]) => count === 2 && sum === 0);
  const outer = new THREE.Vector3();
  return point => {
    const bound = bounds.clampPoint(point, outer).distanceTo(point);
    if (bound > .025) return bound;
    let distance = Infinity, hits = 0;
    const insideBounds = closed && bounds.containsPoint(point);
    ray.origin.copy(point);
    for (const face of triangles) {
      distance = Math.min(distance, triangle.copy(face).closestPointToPoint(point, closest).distanceToSquared(point));
      if (insideBounds && ray.intersectTriangle(face.a, face.b, face.c, false, near)) hits++;
    }
    return Math.sqrt(distance) * (hits % 2 ? -1 : 1);
  };
}

function shapeQuery(THREE, shape) {
  if (shape instanceof Sphere) return point => point.length() - shape.radius;
  if (shape instanceof Box) {
    const half = shape.halfExtents;
    return point => {
      const x = Math.abs(point.x) - half.x, y = Math.abs(point.y) - half.y, z = Math.abs(point.z) - half.z;
      return Math.hypot(Math.max(0, x), Math.max(0, y), Math.max(0, z)) + Math.min(0, Math.max(x, y, z));
    };
  }
  if (shape instanceof ConvexPolyhedron || shape instanceof Trimesh) {
    const scale = shape instanceof Trimesh ? shape.scale.toString() : undefined;
    let cached = geometryQueries.get(shape);
    if (!cached || cached.scale !== scale) {
      cached = { scale, distance: shape instanceof Trimesh ? trimeshQuery(THREE, shape) : convexQuery(shape) };
      geometryQueries.set(shape, cached);
    }
    return cached.distance;
  }
  return null;
}

// Freeze transforms for a solve. Linked moving panels are passed alongside
// the held body, using their actual positions at the moment of capture.
export function contactSurface(THREE, bodies, feature = null) {
  const shapes = bodies.flatMap(body => {
    const rotation = new THREE.Quaternion().copy(body.quaternion);
    return body.shapes.flatMap((shape, i) => {
      const distance = shapeQuery(THREE, shape);
      if (!distance) return [];
      return [{
        distance,
        center: new THREE.Vector3().copy(body.shapeOffsets[i]).applyQuaternion(rotation).add(body.position),
        inverse: rotation.clone().multiply(new THREE.Quaternion().copy(body.shapeOrientations[i])).invert()
      }];
    });
  });
  const local = new THREE.Vector3();
  function distanceTo(shape, point) {
    local.copy(point).sub(shape.center).applyQuaternion(shape.inverse);
    return shape.distance(local);
  }
  if (feature && shapes.length) {
    const nearest = shapes.reduce((a, b) => distanceTo(a, feature) < distanceTo(b, feature) ? a : b);
    return point => distanceTo(nearest, point);
  }
  return point => {
    let distance = Infinity;
    for (const shape of shapes) distance = Math.min(distance, distanceTo(shape, point));
    return distance;
  };
}

// Test the whole phalanx. Half the sample spacing is included in the
// clearance so even a thin collider between two samples stops the sweep.
export function segmentClearance(THREE, surface, spacing = .004) {
  const sample = new THREE.Vector3();
  return (origin, vector) => {
    const length = vector.length();
    const steps = Math.max(1, Math.ceil(length / spacing));
    let gap = Infinity;
    for (let i = 0; i <= steps; i++)
      gap = Math.min(gap, surface(sample.copy(origin).addScaledVector(vector, i / steps)));
    return gap - length / (steps * 2);
  };
}

// Follow the arc from the open direction toward closure and refine the
// earliest contact. A free final direction cannot skip an intervening wall.
export function closePhalanx(THREE, origin, open, axis, limit, clearance, radius, result) {
  const rotation = new THREE.Quaternion(), trial = new THREE.Vector3();
  const set = (angle, vector) => vector.copy(open).applyQuaternion(rotation.setFromAxisAngle(axis, angle));
  const gap = angle => clearance(origin, set(angle, trial)) - radius;
  let safe = 0;
  if (gap(0) < 0) {
    // A curled parent can leave the next segment tangent to the surface.
    // Find a free starting angle on the extension side first.
    for (let i = 1; i <= 12; i++) {
      safe = -.10 * i;
      if (gap(safe) >= 0) break;
    }
    if (gap(safe) < 0) {
      result.copy(open);
      return false;
    }
  }
  const steps = Math.max(1, Math.ceil((limit - safe) * open.length() / .003));
  const start = safe;
  for (let i = 1; i <= steps; i++) {
    let blocked = start + (limit - start) * i / steps;
    if (gap(blocked) < 0) {
      for (let j = 0; j < 7; j++) {
        const mid = (safe + blocked) / 2;
        if (gap(mid) >= 0) safe = mid;
        else blocked = mid;
      }
      set(safe, result);
      return true;
    }
    safe = blocked;
  }
  set(safe, result);
  return true;
}

// A phalanx blocked in every flexion plane can still lift away from a
// close panel. Preserve its length and keep the smallest clear departure.
export function clearPhalanx(THREE, origin, open, outward, clearance, radius, result) {
  const away = outward.clone().normalize().multiplyScalar(open.length());
  const trial = new THREE.Vector3();
  for (const bend of [.20, .35, .50, .65, .80, 1]) {
    trial.copy(open).lerp(away, bend).setLength(open.length());
    if (clearance(origin, trial) < radius) continue;
    result.copy(trial);
    return true;
  }
  return false;
}

export function oppositionDirection(THREE, feature, fingerContact, featureAxis, fallback) {
  const direction = new THREE.Vector3().subVectors(feature, fingerContact).projectOnPlane(featureAxis);
  return direction.lengthSq() > 1e-6 ? direction.normalize() : direction.copy(fallback);
}

// Find the opposing pad position by approaching the feature from the side
// away from the curled fingers. Try positions toward the index first.
export function thumbContact(THREE, feature, axis, direction, along, surface, radius,
  obstacleSurface = surface) {
  const point = new THREE.Vector3(), radial = new THREE.Vector3();
  let candidate;
  for (const angle of [0, .35, -.35, .72, -.72, 1.10, -1.10]) {
    radial.copy(direction).applyAxisAngle(axis, angle);
    for (const station of [along, along * .65, along * .3, 0]) {
      for (let distance = .085; distance >= 0; distance -= .002) {
        point.copy(feature).addScaledVector(axis, station).addScaledVector(radial, distance);
        if (surface(point) > radius) continue;
        point.addScaledVector(radial, .003);
        candidate ??= point.clone();
        if (obstacleSurface(point) >= radius) return point;
        break;
      }
    }
  }
  return candidate ?? point.copy(feature).addScaledVector(direction, radius);
}

// Oppose with the whole thumb. The CMC can abduct as well as flex. Two
// elbow circles let the MCP and IP stay bent without aiming each bone
// independently at the pad and folding back on itself.
export function fitThumb(THREE, root, segments, target, clearance, radius) {
  const [first, second, last] = segments;
  const [a, b, c] = segments.map(segment => segment.length());
  const aim = target.clone().sub(root);
  const length = aim.length();
  if (length < 1e-5) return segments;
  aim.multiplyScalar(1 / length);
  const wing = first.clone().projectOnPlane(aim).normalize();
  if (wing.lengthSq() < .5) wing.set(0, 1, 0).projectOnPlane(aim).normalize();
  if (wing.lengthSq() < .5) wing.set(1, 0, 0);
  const upper = new THREE.Vector3(), lower = new THREE.Vector3(), tip = new THREE.Vector3();
  const wristSide = new THREE.Vector3(), joint = new THREE.Vector3(), pad = new THREE.Vector3();
  const reach = new THREE.Vector3(), lean = new THREE.Vector3(), elbow = new THREE.Vector3();
  const finish = new THREE.Vector3(), rotation = new THREE.Quaternion();
  const neutralFirst = first.clone().normalize();
  let best = segments, score = Infinity;

  for (const miss of [0, .006, .013, .023]) {
    const d = THREE.MathUtils.clamp(length - miss, .015, a + b + c - .0005);
    finish.copy(root).addScaledVector(aim, d);
    const max = Math.acos(THREE.MathUtils.clamp((a * a + d * d - (b + c) ** 2) / (2 * a * d), -1, 1));
    for (const bend of [.22, .50, .73, .90, .98]) {
      const angle = max * bend;
      for (const swing of [0, -.48, .48, -.95, .95, -1.48, 1.48]) {
        wristSide.copy(wing).applyAxisAngle(aim, swing);
        upper.copy(aim).multiplyScalar(a * Math.cos(angle)).addScaledVector(wristSide, a * Math.sin(angle));
        if (clearance(root, upper) < radius) continue;
        joint.copy(root).add(upper);
        reach.copy(finish).sub(joint);
        const span = reach.length();
        if (span < Math.abs(b - c) + 1e-5 || span > b + c) continue;
        reach.divideScalar(span);
        rotation.setFromUnitVectors(neutralFirst, wristSide.copy(upper).normalize());
        lean.copy(second).applyQuaternion(rotation).projectOnPlane(reach).normalize();
        if (lean.lengthSq() < .5) lean.copy(wing).projectOnPlane(reach).normalize();
        const advance = (b * b + span * span - c * c) / (2 * span);
        const spread = Math.sqrt(Math.max(0, b * b - advance * advance));
        for (const roll of [0, -.55, .55, -1.12, 1.12, -2.05, 2.05, Math.PI]) {
          elbow.copy(lean).applyAxisAngle(reach, roll);
          lower.copy(reach).multiplyScalar(advance).addScaledVector(elbow, spread);
          pad.copy(joint).add(lower);
          tip.copy(finish).sub(pad);
          if (upper.angleTo(lower) > 1.48 || lower.angleTo(tip) > 1.44 ||
              clearance(joint, lower) < radius || clearance(pad, tip) < radius) continue;
          const error = finish.distanceTo(target) +
            .004 * (neutralFirst.angleTo(upper) + Math.abs(roll) * .3);
          if (error >= score) continue;
          score = error;
          best = [upper.clone(), lower.clone(), tip.clone()];
        }
      }
    }
    if (score < .007 + miss) break;
  }
  return best;
}
