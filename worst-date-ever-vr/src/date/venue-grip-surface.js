// Snapshot the visible triangles in the prop's frame. Physics hulls can span
// the opening in a handle or the inside of a glass.
export function venueGripSurface(THREE, model, body) {
  model.updateWorldMatrix(true, true);
  const inverse = new THREE.Matrix4().compose(
    new THREE.Vector3().copy(body.position),
    new THREE.Quaternion().copy(body.quaternion),
    new THREE.Vector3(1, 1, 1)
  ).invert();
  const triangles = [];
  model.traverseVisible(mesh => {
    const geometry = mesh.geometry;
    const positions = geometry?.getAttribute('position');
    if (!mesh.isMesh || !positions) return;
    const matrix = inverse.clone().multiply(mesh.matrixWorld);
    for (let i = 0; i + 2 < (geometry.index?.count ?? positions.count); i += 3) {
      const vertex = j => new THREE.Vector3()
        .fromBufferAttribute(positions, geometry.index ? geometry.index.getX(j) : j)
        .applyMatrix4(matrix);
      const triangle = new THREE.Triangle(vertex(i), vertex(i + 1), vertex(i + 2));
      if (triangle.getArea() > 0) triangles.push(triangle);
    }
  });
  if (!triangles.length) return null;

  function partition(faces) {
    const bounds = new THREE.Box3();
    for (const { a, b, c } of faces) bounds.expandByPoint(a).expandByPoint(b).expandByPoint(c);
    if (faces.length <= 12) return { bounds, faces };
    const { x, y, z } = bounds.getSize(new THREE.Vector3());
    const axis = x >= y && x >= z ? 'x' : y >= z ? 'y' : 'z';
    const center = ({ a, b, c }) => a[axis] + b[axis] + c[axis];
    faces.sort((a, b) => center(a) - center(b));
    const middle = faces.length >> 1;
    return { bounds, left: partition(faces.slice(0, middle)), right: partition(faces.slice(middle)) };
  }

  const tree = partition(triangles);
  const ray = new THREE.Ray();
  const trial = new THREE.Vector3();
  const closest = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const offset = new THREE.Vector3();

  return {
    bounds: tree.bounds,
    hit(origin, direction) {
      ray.set(origin, direction);
      let nearest = Infinity;
      let hit = null;
      for (const { a, b, c } of triangles) {
        if (!ray.intersectTriangle(a, b, c, false, trial)) continue;
        const distance = origin.distanceToSquared(trial);
        if (distance >= nearest) continue;
        nearest = distance;
        hit = trial.clone();
      }
      return hit;
    },
    signedDistance(point, padTarget) {
      let nearest = Infinity;
      let face;
      function visit(node) {
        if (node.bounds.clampPoint(point, trial).distanceToSquared(point) > nearest) return;
        if (!node.faces) {
          const leftGap = node.left.bounds.clampPoint(point, trial).distanceToSquared(point);
          const rightGap = node.right.bounds.clampPoint(point, trial).distanceToSquared(point);
          if (leftGap <= rightGap) {
            visit(node.left);
            visit(node.right);
          } else {
            visit(node.right);
            visit(node.left);
          }
          return;
        }
        for (const triangle of node.faces) {
          triangle.closestPointToPoint(point, trial);
          const distance = trial.distanceToSquared(point);
          if (distance >= nearest) continue;
          nearest = distance;
          closest.copy(trial);
          face = triangle;
        }
      }
      visit(tree);
      // Use the nearest face's orientation. Open shells still measure
      // distance, with the back of the nearest face treated as penetration.
      face.getNormal(normal);
      if (padTarget) padTarget.copy(closest).addScaledVector(normal, .010);
      const sign = offset.subVectors(point, closest).dot(normal) < -1e-8 ? -1 : 1;
      return sign * Math.sqrt(nearest);
    }
  };
}
