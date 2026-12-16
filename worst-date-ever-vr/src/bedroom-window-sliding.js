// The north window as a two-leaf sliding window (janela de correr), west leaf
// slid open behind the east one.
//
// The room model has one fixed glass sheet behind a walnut sash with a centre
// mullion and a transom, so the window could not open: the opening's bird
// (which lands outside the west half and hops in, bedroom-anchors.mjs 'far'
// pane / city 'west' pane) and the camera that follows it went through glass.
// A Brazilian bedroom window slides: here the walnut sash is rebuilt as a
// fixed outer frame on two tracks plus two glazed leaves, and the west leaf
// sits slid behind the east leaf, leaving the whole west half open. The green
// exterior shutters stay as they are.
//
// Everything is measured from the live Janela_Vidro bounds. Built before the
// static batching (main.js), so the new frame batches like the rest of the room.

const FRAME = .045;      // fixed frame bar width
const TRACK = .022;      // distance of each track from the glass plane
const LEAF_BAR = .04;    // leaf stile/rail width
const LEAF_DEPTH = .026;
// Clearance from the wall opening's jambs/head/sill and the wall's inner face,
// so no frame face is coplanar with the room shell (z-fighting).
const INSET = .004;
const MUNTIN = .024;     // horizontal glazing bar (keeps the transom line)
const MUNTIN_Y = 1.75;
const CLEARANCE = .003; // gap between the leaves and the fixed frame
const OVERLAP = .03;     // meeting stiles overlap when closed

export function buildSlidingWindow(THREE, node) {
  const glassNode = node('Janela_Vidro');
  const frameNode = node('Janela_Moldura');
  if (!glassNode || !frameNode) return null;
  const glassMesh = findMesh(glassNode, () => true);
  const sash = findMesh(frameNode, mesh => /Janela_Madeira/.test(materialOf(mesh)?.name ?? ''));
  if (!glassMesh || !sash) return null;
  const parent = glassNode.parent;
  parent.updateWorldMatrix(true, true);
  const glassBox = new THREE.Box3().setFromObject(glassNode);
  const x0 = glassBox.min.x + INSET, x1 = glassBox.max.x - INSET, y0 = glassBox.min.y + INSET, y1 = glassBox.max.y - INSET;
  const z = (glassBox.min.z + glassBox.max.z) / 2;
  // Room side of the window: the room centre lies toward +z from the north wall.
  const inward = -Math.sign(z) || 1;
  const wood = materialOf(sash);
  const glass = materialOf(glassMesh);
  // The old fixed sash (stiles, mullion, transom) and the single glass sheet go.
  sash.removeFromParent();
  glassNode.visible = false;

  const group = new THREE.Group();
  group.name = 'Janela_Correr';
  parent.add(group);
  const toParent = new THREE.Matrix4().copy(parent.matrixWorld).invert();
  const at = (x, y, zz) => new THREE.Vector3(x, y, zz).applyMatrix4(toParent);
  const box = (target, size, position, material = wood) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
    mesh.position.copy(position);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.layers.enable(27);
    target.add(mesh);
    return mesh;
  };
  const pane = (target, w, h, position, order = 0) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), glass);
    mesh.name = 'Janela_Vidro_Folha';
    mesh.position.copy(position);
    mesh.renderOrder = glassMesh.renderOrder + order;
    target.add(mesh);
    return mesh;
  };

  // Fixed frame around the opening, deep enough to carry both tracks.
  const depth = 2 * TRACK + LEAF_DEPTH + .006;   // ~7.6 cm: well inside the 13 cm wall
  const midY = (y0 + y1) / 2, midX = (x0 + x1) / 2;
  box(group, [FRAME, y1 - y0, depth], at(x0 + FRAME / 2, midY, z));
  box(group, [FRAME, y1 - y0, depth], at(x1 - FRAME / 2, midY, z));
  box(group, [x1 - x0 - 2 * FRAME, FRAME, depth], at(midX, y1 - FRAME / 2, z));
  box(group, [x1 - x0 - 2 * FRAME, FRAME, depth], at(midX, y0 + FRAME / 2, z));

  // Two leaves; both end up over the east half (the east leaf on the outer
  // track, the west leaf slid behind it on the inner track).
  // The leaves keep a few mm of running clearance from the fixed frame: flush,
  // their outer faces lay on the frame's inner faces and flickered against
  // them at grazing angles.
  const innerW = x1 - x0 - 2 * FRAME, innerH = y1 - y0 - 2 * FRAME - 2 * CLEARANCE;
  const leafW = innerW / 2 + OVERLAP / 2 - CLEARANCE;
  const leafX = x1 - FRAME - CLEARANCE - leafW / 2;
  const leaf = (name, track, order) => {
    const g = new THREE.Group();
    g.name = name;
    g.position.copy(at(leafX, midY, z + inward * track));
    group.add(g);
    const v = (x, y) => new THREE.Vector3(x, y, 0);
    box(g, [LEAF_BAR, innerH, LEAF_DEPTH], v(-leafW / 2 + LEAF_BAR / 2, 0));
    box(g, [LEAF_BAR, innerH, LEAF_DEPTH], v(leafW / 2 - LEAF_BAR / 2, 0));
    box(g, [leafW - 2 * LEAF_BAR, LEAF_BAR, LEAF_DEPTH], v(0, innerH / 2 - LEAF_BAR / 2));
    box(g, [leafW - 2 * LEAF_BAR, LEAF_BAR, LEAF_DEPTH], v(0, -innerH / 2 + LEAF_BAR / 2));
    const muntin = MUNTIN_Y - midY;
    box(g, [leafW - 2 * LEAF_BAR, MUNTIN, LEAF_DEPTH * .8], v(0, muntin));
    const glassW = leafW - 2 * LEAF_BAR + .004;
    const top = innerH / 2 - LEAF_BAR, bottom = -innerH / 2 + LEAF_BAR;
    const upper = [muntin + MUNTIN / 2, top], lower = [bottom, muntin - MUNTIN / 2];
    for (const [a, b] of [upper, lower]) pane(g, glassW, b - a + .004, v(0, (a + b) / 2), order);
    return g;
  };
  // Fixed draw order for the stacked panes (outer, then room side): sorted by
  // distance they swapped from frame to frame, the two sheets only 4.4 cm apart.
  const east = leaf('Janela_Folha_Leste', -TRACK, 0);
  const west = leaf('Janela_Folha_Oeste', TRACK, 1);
  group.updateMatrixWorld(true);
  return {
    group, east, west,
    /** The clear west half (world): where the bird and the opening camera pass. */
    open: { xMin: x0 + FRAME, xMax: x1 - FRAME - CLEARANCE - leafW, yMin: y0 + FRAME, yMax: y1 - FRAME, z }
  };
}

function materialOf(mesh) {
  return Array.isArray(mesh?.material) ? mesh.material[0] : mesh?.material;
}

function findMesh(object, test) {
  let found = null;
  object.traverse(child => { if (!found && child.isMesh && test(child)) found = child; });
  return found;
}
