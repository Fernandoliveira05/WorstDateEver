// The new room model ships the desk chair and monitor as their own nodes.
// Return them as movable furniture props with compound box colliders measured
// from the authored meshes (local to each node origin).
export function extractFurniture(THREE, root) {
  const find = name => root.getObjectByName?.(name);
  const results = [];
  const chair = find('Cadeira_Escritorio');
  if (chair) {
    const shapes = [
      [[0, -0.488, 0], [0.62, 0.092, 0.60]],
      [[0, -0.20, 0], [0.10, 0.50, 0.11]],
      [[0, 0.04, 0], [0.48, 0.10, 0.46]],
      [[0, 0.31, -0.24], [0.46, 0.44, 0.08]]
    ].map(([position, size]) => ({ position, rotation: [0, 0, 0, 1], size, friction: .65, bounce: .035 }));
    results.push({ object: chair, def: { id: 'desk-chair', name: 'Cadeira', shapes } });
  }
  const monitor = find('Monitor');
  if (monitor) {
    const shapes = [
      [[0, 0.08, 0], [0.56, 0.34, 0.07]],
      [[0, -0.15, 0], [0.05, 0.16, 0.05]],
      [[0, -0.235, 0.005], [0.22, 0.03, 0.16]]
    ].map(([position, size]) => ({ position, rotation: [0, 0, 0, 1], size, friction: .65, bounce: .035 }));
    results.push({ object: monitor, def: { id: 'desk-monitor', name: 'Monitor', shapes } });
  }
  return results;
}
