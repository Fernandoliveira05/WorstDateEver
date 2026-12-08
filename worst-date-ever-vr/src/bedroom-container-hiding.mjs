/**
 * Keep the inside of closed containers out of the render list.
 *
 * Dresser drawers, the nightstand drawer and the wardrobe hold most of the
 * bedroom's small props (20 rubber balls, folded shirts, a frog, ...). When the
 * container is shut those meshes are inside a solid box and cannot be seen, yet
 * the drawer's contents used to be drawn every frame. This module hides the
 * contents (and the wardrobe interior) until the drawer/wardrobe opens a few
 * centimetres, then shows them again. The props stay simulated: physics, the
 * grasp proxy and the audio keep working, and a prop that is picked up or
 * carried out of the box becomes visible immediately.
 */
export const DEFAULT_OPEN_METRES = .035;

/**
 * @param {object} options
 * @param {object} options.THREE three namespace
 * @param {Array<object>} options.containers `{ id, object, isOpen }`
 *   `object` is the moving part (drawer tray) or the wardrobe cavity; `isOpen`
 *   returns true once the opening is wide enough to see inside.
 * @param {Array<object>} options.objects `{ object, isActive?, isHeld? }`
 * @param {number} options.padding metres added around each container box
 * @param {Array<object>} options.extras `{ object, isOpen }` static groups
 *   (wardrobe interior) that are only rendered while the container is open
 */
export function createContainerHiding(THREE, {
  containers = [],
  objects = [],
  padding = .03,
  extras = []
} = {}) {
  const workBox = new THREE.Box3();
  const position = new THREE.Vector3();

  // The container box is kept in the part's local frame so it follows a drawer
  // sliding on its rail without measuring the (moving) contents every frame.
  for (const container of containers) {
    const object = container.object;
    if (!object) continue;
    object.updateWorldMatrix(true, true);
    const world = new THREE.Box3().setFromObject(object);
    if (world.isEmpty()) { container.localBox = null; continue; }
    world.expandByScalar(padding);
    const inverse = new THREE.Matrix4().copy(object.matrixWorld).invert();
    container.localBox = world.applyMatrix4(inverse);
  }
  const usable = containers.filter(container => container.localBox);

  const members = [];
  for (const entry of objects) {
    const object = entry.object;
    if (!object) continue;
    object.updateWorldMatrix(true, true);
    object.getWorldPosition(position);
    const inside = usable.filter(container => {
      workBox.copy(container.localBox).applyMatrix4(container.object.matrixWorld);
      return workBox.containsPoint(position);
    });
    if (inside.length) members.push({ ...entry, containers: inside, shown: object.visible });
  }

  const active = entry => (entry.isActive ? entry.isActive() : true);
  const held = entry => (entry.isHeld ? entry.isHeld() : false);

  let hidden = 0;

  function update() {
    let nextHidden = 0;
    let changed = false;
    for (const entry of members) {
      if (!active(entry)) continue;
      const object = entry.object;
      if (held(entry)) { if (!object.visible) { object.visible = true; changed = true; } continue; }
      object.getWorldPosition(position);
      let inside = false;
      let open = false;
      for (const container of entry.containers) {
        workBox.copy(container.localBox).applyMatrix4(container.object.matrixWorld);
        if (workBox.containsPoint(position)) { inside = true; if (container.isOpen()) open = true; }
        else if (container.isOpen()) open = true;
      }
      const visible = !inside || open;
      if (object.visible !== visible) { object.visible = visible; changed = true; }
      if (!visible) nextHidden++;
    }
    for (const extra of extras) {
      const visible = Boolean(extra.isOpen());
      if (extra.object.visible !== visible) { extra.object.visible = visible; changed = true; }
    }
    hidden = nextHidden;
    return changed;
  }

  update();

  return {
    members,
    containers: usable,
    update,
    get hidden() { return hidden; },
    get total() { return members.length; }
  };
}

/**
 * Small helper for mechanism-backed containers. A slider opens in metres; a
 * hinge opens in radians. Both are converted to "visible past this much".
 */
export function containerOpening(kind, mechanism, { metres = DEFAULT_OPEN_METRES, fraction = .02 } = {}) {
  if (!mechanism) return () => false;
  if (kind === 'slider') return () => Math.abs(mechanism.value) > metres;
  if (typeof mechanism.open === 'function') return () => Math.abs(mechanism.open()) > fraction;
  return () => Math.abs(mechanism.value) > metres;
}
