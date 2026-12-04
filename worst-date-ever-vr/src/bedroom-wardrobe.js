import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { bedroomPalette } from './bedroom-style.js';

const PALETTE = bedroomPalette;
const MODEL_BASE = .20;
const WIDTH = 1.22;
const DEPTH = .617;
const HEIGHT = 2.025;
const DRAWER_TRAVEL = .46;

/**
 * Replace the room's anonymous wardrobe shell with the authored 2-door model,
 * give it a clean bottom drawer, and populate the interior with grabbable,
 * throwable contents (folded shirts, hanging shirts on hangers on a rail, a
 * shoe box, a hat, a scarf and storage boxes).
 *
 * The returned `physics` descriptor tells the scene physics world how to build
 * the mechanism bodies (two hinge doors, one slider drawer) and the dynamic
 * content bodies; `createWardrobe` only authors the meshes and the numbers, so
 * it stays free of cannon-es.
 */
export function createWardrobe(THREE, root, data, gltf) {
  for (const name of ['room_carcass', 'room_clay_2', 'room_mustard_1', 'room_sage_1']) {
    const old = root.getObjectByName(name);
    if (old) old.visible = false;
  }
  const oldDoors = root.getObjectByName('Portas do armário');
  if (oldDoors) oldDoors.visible = false;
  root.updateMatrixWorld(true);
  const oldVolume = new THREE.Box3(new THREE.Vector3(.90, .15, -2.25),
    new THREE.Vector3(2.25, 2.22, -1.55));
  const bound = new THREE.Box3();
  root.traverse(object => {
    if (!object.isMesh || !object.visible) return;
    bound.setFromObject(object);
    if (oldVolume.containsPoint(bound.getCenter(new THREE.Vector3()))) object.visible = false;
  });

  const model = gltf.scene;
  model.name = 'Armário de dois batentes';
  model.position.set(1.58, MODEL_BASE, -1.85);
  root.add(model);

  const materialColors = {
    carcass: PALETTE.deepTeal,
    walnut: PALETTE.honey,
    oak: PALETTE.honey,
    metal: PALETTE.brass,
    black: PALETTE.brass
  };
  const recolored = new Map();
  const material = source => {
    if (recolored.has(source)) return recolored.get(source);
    const finish = source.clone();
    finish.color.setHex(materialColors[source.name] ?? PALETTE.teal);
    finish.map = null;
    finish.roughness = source.name === 'metal' ? .44 : .78;
    finish.metalness = source.name === 'metal' ? .34 : 0;
    recolored.set(source, finish);
    return finish;
  };
  model.traverse(object => {
    if (!object.isMesh) return;
    object.material = Array.isArray(object.material)
      ? object.material.map(material)
      : material(object.material);
    object.castShadow = object.receiveShadow = true;
    object.layers.enable(27);
  });

  // Interior back panel and centre stile (visual), plus a rail and shelves the
  // contents rest on.
  const inner = new THREE.Group();
  inner.name = 'Interior do armário';
  model.add(inner);
  const innerBack = new THREE.Mesh(new THREE.PlaneGeometry(1.14, 1.86),
    new THREE.MeshStandardMaterial({ color: PALETTE.teal, roughness: .9, side: THREE.DoubleSide }));
  innerBack.position.set(0, 1.0, -.02);
  innerBack.receiveShadow = true;
  inner.add(innerBack);
  const stile = new THREE.Mesh(new THREE.BoxGeometry(.042, 1.9, .02),
    new THREE.MeshStandardMaterial({ color: PALETTE.deepTeal, roughness: .84 }));
  stile.position.set(0, 1.0, .285);
  stile.receiveShadow = true;
  inner.add(stile);

  // The rail (rod) hangs across the interior; hangers rest on it and can be
  // lifted off. It is a thin static collider for the physics world.
  const rail = new THREE.Mesh(new THREE.CylinderGeometry(.012, .012, 1.08, 8),
    new THREE.MeshStandardMaterial({ color: PALETTE.brass, roughness: .4, metalness: .55 }));
  rail.rotation.z = Math.PI / 2;
  rail.position.set(0, 1.82, .06);
  rail.castShadow = true;
  inner.add(rail);
  const shelfY = [.58, 1.06];
  const shelves = shelfY.map(y => {
    const shelf = new THREE.Mesh(new THREE.BoxGeometry(1.10, .02, .44),
      new THREE.MeshStandardMaterial({ color: PALETTE.teal, roughness: .85 }));
    shelf.position.set(0, y, .08);
    shelf.receiveShadow = true;
    inner.add(shelf);
    return shelf;
  });

  // --- Grabbable contents --------------------------------------------------
  const pickables = [];
  const contents = [];
  const tmpPos = new THREE.Vector3();
  const tmpQuat = new THREE.Quaternion();

  const clothColors = [PALETTE.plum, PALETTE.cream, PALETTE.rose, PALETTE.teal, PALETTE.mustard];
  const clothMaterial = new THREE.MeshStandardMaterial({ color: PALETTE.plum, roughness: .9 });
  const add = (parent, geometry, finish, position) => {
    const mesh = new THREE.Mesh(geometry, finish);
    mesh.position.fromArray(position);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.layers.enable(27);
    parent.add(mesh);
    return mesh;
  };

  // A content is a mesh that becomes a dynamic body; its world pose and a
  // simple box collider size are reported to the physics world.
  function content({ id, profileId, size, position, parent = inner, rotation = [0, 0, 0, 1], geometry = null, color = PALETTE.plum }) {
    const mesh = new THREE.Mesh(geometry ?? new RoundedBoxGeometry(size[0], size[1], size[2], 2, .012),
      new THREE.MeshStandardMaterial({ color, roughness: .9 }));
    mesh.name = id;
    mesh.userData.profileId = profileId;
    mesh.position.fromArray(position);
    if (rotation) mesh.quaternion.fromArray(rotation);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.layers.enable(27);
    parent.add(mesh);
    pickables.push(mesh);
    contents.push({ id, profileId, size, position: position.slice(), rotation: rotation.slice(), object: mesh });
    return mesh;
  }

  // Folded shirts on the shelves.
  [0, 1, 2].forEach((index, i) => {
    content({
      id: `wardrobe-shirt-${i + 1}`,
      profileId: `wardrobe-shirt-${i + 1}`,
      size: [.24, .07, .18],
      position: [(index - 1) * .30, shelfY[index === 2 ? 1 : 0] + .055, .08],
      color: clothColors[index % clothColors.length]
    });
  });

  // Hanging shirts on hangers on the rail (one body each: hanger + shirt).
  [-1, 0, 1].forEach((column, i) => {
    const x = column * .30;
    const shirt = new THREE.Group();
    shirt.name = `wardrobe-hanging-shirt-${i + 1}`;
    shirt.position.set(x, 1.82, .06);
    inner.add(shirt);
    const cloth = new THREE.Mesh(new RoundedBoxGeometry(.34, .62, .05, 2, .02),
      new THREE.MeshStandardMaterial({ color: clothColors[(i + 2) % clothColors.length], roughness: .92 }));
    cloth.position.set(0, -.36, 0);
    cloth.castShadow = cloth.receiveShadow = true;
    shirt.add(cloth);
    const hook = new THREE.Mesh(new THREE.TorusGeometry(.035, .005, 5, 14, Math.PI),
      new THREE.MeshStandardMaterial({ color: PALETTE.brass, roughness: .44, metalness: .34 }));
    hook.position.set(0, .03, 0);
    shirt.add(hook);
    shirt.userData.profileId = `wardrobe-hanging-shirt-${i + 1}`;
    shirt.layers.enable(27);
    pickables.push(shirt);
    contents.push({ id: `wardrobe-hanging-shirt-${i + 1}`, profileId: `wardrobe-hanging-shirt-${i + 1}`, size: [.34, .66, .08], position: [x, 1.50, .06], rotation: [0, 0, 0, 1], object: shirt });
  });

  // Shoe box on the wardrobe floor.
  content({
    id: 'wardrobe-shoe-box',
    profileId: 'wardrobe-shoe-box',
    size: [.34, .14, .24],
    position: [-.26, .13, .02],
    color: 0x6b4f3a
  });
  // Hat on the lower shelf.
  content({
    id: 'wardrobe-hat',
    profileId: 'wardrobe-hat',
    size: [.28, .11, .28],
    position: [.28, shelfY[0] + .07, .10],
    color: 0x3c2b3f
  });
  // Scarf folded on the lower shelf.
  content({
    id: 'wardrobe-scarf',
    profileId: 'wardrobe-scarf',
    size: [.30, .06, .16],
    position: [0, shelfY[0] + .05, .16],
    color: 0x7a5c4a
  });
  // Two storage boxes on the upper shelf.
  [-1, 1].forEach((side, i) => {
    content({
      id: `wardrobe-storage-box-${i + 1}`,
      profileId: `wardrobe-storage-box-${i + 1}`,
      size: [.30, .20, .30],
      position: [side * .32, shelfY[1] + .13, .06],
      color: side < 0 ? PALETTE.plum : PALETTE.cream
    });
  });

  // --- Doors (hinges) ------------------------------------------------------
  model.updateMatrixWorld(true);
  const doors = new Map();
  const doorLimit = THREE.MathUtils.degToRad(95);
  const doorPhysics = [];
  for (const [side, nudge, direction] of [['door-left', -.0025, -1],
    ['door-right', .0025, 1]]) {
    const door = model.getObjectByName(side);
    if (!door) continue;
    door.position.x += nudge;
    const state = { side, progress: 0, target: 0, dragging: false, startProgress: 0,
      startX: 0, velocity: 0, lastX: 0, lastAt: 0 };
    const doorHandle = {
      side,
      get progress() { return state.progress; },
      get velocity() { return state.velocity; },
      get dragging() { return state.dragging; },
      // Signed angle in radians the hinge should be at (0 = closed, ±95° open).
      get angle() { return doorLimit * state.progress * direction; },
      begin(point) {
        state.dragging = true;
        state.startProgress = state.progress;
        state.startX = state.lastX = point.x;
        state.lastAt = performance.now();
        state.velocity = 0;
      },
      drag(point) {
        if (!state.dragging) return;
        const dx = point.x - state.startX;
        const progress = THREE.MathUtils.clamp(state.startProgress + dx * direction * 1.35, 0, 1);
        const now = performance.now();
        const dt = Math.max(.008, (now - state.lastAt) / 1000);
        state.velocity = (progress - state.progress) / dt;
        state.progress = progress;
        state.lastAt = now;
      },
      end() {
        if (!state.dragging) return;
        state.dragging = false;
        if (Math.abs(state.velocity) > .75) state.target = state.velocity > 0 ? 1 : 0;
        else if (state.progress < .10) state.target = 0;
        else if (state.progress > .90) state.target = 1;
        else state.target = state.progress;
      }
    };
    doors.set(side, { door, state, doorHandle });
    door.traverse(object => {
      if (!object.isMesh) return;
      object.userData.wardrobeDoor = doorHandle;
      pickables.push(object);
    });
    door.updateMatrixWorld(true);
    const pivot = door.getWorldPosition(new THREE.Vector3()).toArray();
    const quat = door.getWorldQuaternion(new THREE.Quaternion()).toArray();
    doorPhysics.push({
      id: `wardrobe-door-${side === 'door-left' ? 'left' : 'right'}`,
      object: door,
      axis: [0, 1, 0],
      pivot,
      baseQuaternion: quat,
      closedValue: 0,
      limitsDeg: side === 'door-left' ? [-95, 0] : [0, 95],
      direction
    });
  }

  // --- Bottom drawer (slider) ----------------------------------------------
  const base = new THREE.Group();
  base.name = 'Gaveta inferior do armário';
  base.position.set(1.58, 0, -1.85);
  root.add(base);
  const teal = new THREE.MeshStandardMaterial({ color: PALETTE.deepTeal, roughness: .8 });
  const panel = new THREE.MeshStandardMaterial({ color: PALETTE.teal, roughness: .82 });
  const brass = new THREE.MeshStandardMaterial({ color: PALETTE.brass, roughness: .44, metalness: .34 });
  add(base, new RoundedBoxGeometry(WIDTH, MODEL_BASE, DEPTH, 2, .012), teal, [0, MODEL_BASE / 2, 0]);
  const drawer = new THREE.Group();
  drawer.name = 'Gaveta de base';
  drawer.position.set(0, MODEL_BASE / 2, DEPTH / 2);
  base.add(drawer);
  const front = add(drawer, new RoundedBoxGeometry(WIDTH - .06, .17, .03, 2, .008), panel, [0, 0, 0]);
  const handle = add(drawer, new RoundedBoxGeometry(.34, .024, .026, 2, .006), brass, [0, 0, .026]);
  const tray = add(drawer, new RoundedBoxGeometry(WIDTH - .12, .13, .46, 2, .008), teal, [0, -.015, -.25]);
  let drawerOpen = false;
  function toggleDrawer() {
    drawerOpen = !drawerOpen;
  }
  for (const mesh of [front, handle, tray]) {
    mesh.userData.roomAction = toggleDrawer;
    mesh.userData.profileId = 'wardrobe-drawer';
    pickables.push(mesh);
  }
  drawer.updateMatrixWorld(true);
  const drawerPose = drawer.getWorldPosition(new THREE.Vector3());
  const drawerQuat = drawer.getWorldQuaternion(new THREE.Quaternion());

  data.colliders.push({
    profileId: 'wardrobe',
    position: [1.58, MODEL_BASE / 2, -1.85], rotation: [0, 0, 0, 1],
    shape: { size: [WIDTH, MODEL_BASE, DEPTH], position: [0, 0, 0], rotation: [0, 0, 0, 1], friction: .62, bounce: .03 }
  });
  data.colliders.push({
    profileId: 'wardrobe',
    position: [1.58, MODEL_BASE + HEIGHT / 2, -1.85], rotation: [0, 0, 0, 1],
    shape: { size: [WIDTH, HEIGHT, DEPTH], position: [0, 0, 0], rotation: [0, 0, 0, 1], friction: .62, bounce: .03 }
  });
  // Rail collider so hangers rest on the rod and can be lifted off.
  data.colliders.push({
    profileId: 'room-structure',
    position: rail.getWorldPosition(tmpPos).toArray(), rotation: [0, 0, 0, 1],
    shape: { size: [.02, .02, 1.08], position: [0, 0, 0], rotation: [0, 0, 0, 1], friction: .5, bounce: .02 }
  });

  root.updateMatrixWorld(true);

  return {
    model,
    pickables,
    toggleDrawer,
    doors,
    get open() { return [...doors.values()].every(({ state }) => state.progress > .9); },
    get drawerOpen() { return drawerOpen; },
    physics: {
      doors: doorPhysics,
      drawer: {
        id: 'wardrobe-drawer',
        object: drawer,
        axis: [0, 0, 1],
        basePosition: drawerPose.toArray(),
        baseQuaternion: drawerQuat.toArray(),
        travel: DRAWER_TRAVEL
      },
      contents
    },
    tick() {
      // The doors and bottom drawer are driven by the physics mechanisms; the
      // desktop drag/toggle writes their targets through the scene physics
      // (see main.js), so there is no separate visual animation here.
    }
  };
}
