import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { bedroomPalette } from './bedroom-style.js';

const PALETTE = bedroomPalette;
const MODEL_BASE = .20;
const WIDTH = 1.22;
const DEPTH = .617;
const HEIGHT = 2.025;
const DRAWER_TRAVEL = .46;
const boxShape = (size, position) => ({ size, position, rotation: [0, 0, 0, 1], friction: .6, bounce: .02 });

// The GLB ships a pull bar only 1 mm off the door leaf, so the fingers cannot
// pass behind it. The authored replacement keeps the same X/Y station but
// stands the bar 25 mm off the face, with two posts and feet back to the leaf.
export const WARDROBE_HANDLE = Object.freeze({
  gapM: .025,
  radiusM: .008,
  lengthM: .16,
  centerZM: .033,
  postOffsetM: .058,
  postRadiusM: .005,
  footRadiusM: .011,
  footDepthM: .006
});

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
  const newLeft = root.getObjectByName('Guarda_Roupa_Porta_Esq');
  const newRight = root.getObjectByName('Guarda_Roupa_Porta_Dir');
  const newDrawer = root.getObjectByName('Guarda_Roupa_Gaveta');
  const newModel = root.getObjectByName('Guarda_Roupa');
  if (newLeft && newRight && newDrawer && newModel) {
    return createNewWardrobe(THREE, root, data, { left: newLeft, right: newRight, drawerNode: newDrawer, model: newModel });
  }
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
  innerBack.position.set(0, 1.0, -.274);
  innerBack.receiveShadow = true;
  inner.add(innerBack);
  const stile = new THREE.Mesh(new THREE.BoxGeometry(.042, 1.9, .02),
    new THREE.MeshStandardMaterial({ color: PALETTE.deepTeal, roughness: .84 }));
  stile.position.set(0, 1.0, .244);
  stile.receiveShadow = true;
  inner.add(stile);

  // The rail (rod) hangs across the interior; hangers rest on it and can be
  // lifted off. It is a thin static collider for the physics world.
  const rail = new THREE.Mesh(new THREE.CylinderGeometry(.012, .012, 1.08, 8),
    new THREE.MeshStandardMaterial({ color: PALETTE.brass, roughness: .4, metalness: .55 }));
  rail.rotation.z = Math.PI / 2;
  rail.position.set(0, 1.82, .18);
  const oldRail = model.getObjectByName('wardrobe-2-door_3');
  if (oldRail) oldRail.visible = false;
  rail.castShadow = true;
  inner.add(rail);
  const shelfY = [.58, 1.06];
  const shelves = shelfY.map(y => {
    const shelf = new THREE.Mesh(new THREE.BoxGeometry(1.10, .02, .44),
      new THREE.MeshStandardMaterial({ color: PALETTE.teal, roughness: .85 }));
    shelf.position.set(0, y, .025);
    shelf.receiveShadow = true;
    inner.add(shelf);
    return shelf;
  });

  // --- Grabbable contents --------------------------------------------------
  const pickables = [];
  const contents = [];

  const clothColors = [PALETTE.plum, PALETTE.cream, PALETTE.rose, PALETTE.teal, PALETTE.honey];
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
  [-.30, 0, 0].forEach((x, i) => {
    content({
      id: `wardrobe-shirt-${i + 1}`,
      profileId: `wardrobe-shirt-${i + 1}`,
      size: [.24, .07, .18],
      position: [x, shelfY[i === 2 ? 1 : 0] + .046, .005],
      color: clothColors[i]
    });
  });

  // Hanging shirts on hangers on the rail (one body each: hanger + shirt).
  [-1, 0, 1].forEach((column, i) => {
    const x = column * .30;
    const shirt = new THREE.Group();
    shirt.name = `wardrobe-hanging-shirt-${i + 1}`;
    shirt.position.set(x, 1.77, .18);
    inner.add(shirt);
    const cloth = new THREE.Mesh(new RoundedBoxGeometry(.28, .62, .05, 2, .02),
      new THREE.MeshStandardMaterial({ color: clothColors[(i + 2) % clothColors.length], roughness: .92 }));
    cloth.position.set(0, -.36, 0);
    cloth.castShadow = cloth.receiveShadow = true;
    shirt.add(cloth);
    const hook = new THREE.Mesh(new THREE.TorusGeometry(.035, .005, 5, 14, Math.PI),
      new THREE.MeshStandardMaterial({ color: PALETTE.brass, roughness: .44, metalness: .34 }));
    hook.position.set(0, .03, 0);
    hook.rotation.y = Math.PI / 2;
    shirt.add(hook);
    // Run one end of the hook into the collar so the cloth and hardware read
    // as a single assembly when the player lifts it by the hook.
    const stemTop = new THREE.Vector3(0, .032, -.035);
    const stemBottom = new THREE.Vector3(0, -.058, 0);
    const stemAxis = stemTop.clone().sub(stemBottom);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(.005, .005, stemAxis.length(), 8), hook.material);
    stem.position.copy(stemBottom).lerp(stemTop, .5);
    stem.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), stemAxis.normalize());
    shirt.add(stem);
    shirt.userData.profileId = `wardrobe-hanging-shirt-${i + 1}`;
    shirt.layers.enable(27);
    pickables.push(shirt);
    contents.push({ id: shirt.name, profileId: shirt.name, object: shirt, shapes: [
      boxShape([.28, .62, .05], [0, -.36, 0]),
      boxShape([.012, .009, .054], [0, .067, 0]),
      ...[-1, 1].map(side => boxShape([.012, .026, .008], [0, .053, side * .030]))
    ] });
  });

  // Shoe box on the wardrobe floor.
  content({
    id: 'wardrobe-shoe-box',
    profileId: 'wardrobe-shoe-box',
    size: [.34, .14, .24],
    position: [-.26, .161, .02],
    color: 0x6b4f3a
  });
  // Hat on the lower shelf.
  content({
    id: 'wardrobe-hat',
    profileId: 'wardrobe-hat',
    size: [.28, .11, .28],
    position: [.32, shelfY[0] + .066, .035],
    color: 0x3c2b3f
  });
  // Scarf folded on the lower shelf.
  content({
    id: 'wardrobe-scarf',
    profileId: 'wardrobe-scarf',
    size: [.28, .06, .10],
    position: [0, shelfY[0] + .041, .175],
    color: 0x7a5c4a
  });
  // Two storage boxes on the upper shelf.
  [-1, 1].forEach((side, i) => {
    content({
      id: `wardrobe-storage-box-${i + 1}`,
      profileId: `wardrobe-storage-box-${i + 1}`,
      size: [.30, .20, .30],
      position: [side * .32, shelfY[1] + .111, -.08],
      color: side < 0 ? PALETTE.plum : PALETTE.cream
    });
  });

  // --- Doors (hinges) ------------------------------------------------------
  model.updateMatrixWorld(true);
  const doors = new Map();
  const doorLimit = THREE.MathUtils.degToRad(95);
  const doorPhysics = [];
  const handleMaterial = new THREE.MeshStandardMaterial({
    color: PALETTE.brass, roughness: .4, metalness: .45
  });
  function handleMount(handle, name, radius, depth, y, z, segments) {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, depth, segments), handleMaterial);
    mesh.name = name;
    mesh.position.set(0, y, z);
    mesh.rotation.x = Math.PI / 2;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.layers.enable(27);
    handle.add(mesh);
  }
  for (const [side, nudge, direction] of [['door-left', -.0025, -1],
    ['door-right', .0025, 1]]) {
    const door = model.getObjectByName(side);
    if (!door) continue;
    door.position.x += nudge;
    // The shipped handle is one mesh on each leaf. Measure its station in the
    // door frame, then hide it: the procedural bar replaces it.
    door.updateWorldMatrix(true, false);
    const originalHandle = door.children.find(child => child.isMesh && child.name.endsWith('black'));
    let handleX = side === 'door-left' ? .538 : -.538;
    let handleY = .9425;
    if (originalHandle) {
      originalHandle.updateWorldMatrix(true, false);
      const toDoor = door.matrixWorld.clone().invert().multiply(originalHandle.matrixWorld);
      const box = new THREE.Box3();
      const point = new THREE.Vector3();
      const vertices = originalHandle.geometry.attributes.position;
      for (let i = 0; i < vertices.count; i++)
        box.expandByPoint(point.fromBufferAttribute(vertices, i).applyMatrix4(toDoor));
      const center = box.getCenter(new THREE.Vector3());
      handleX = center.x;
      handleY = center.y;
      originalHandle.removeFromParent();
    }
    const state = { side, progress: 0, target: 0, dragging: false, startProgress: 0,
      startX: 0, velocity: 0, lastX: 0, lastAt: 0 };
    const doorHandle = {
      side,
      get progress() { return state.progress; },
      get velocity() { return state.velocity; },
      get dragging() { return state.dragging; },
      // Signed angle in radians the hinge should be at (0 = closed, ±95° open).
      get angle() { return doorLimit * state.progress * direction; },
      begin(point, angle = 0) {
        state.dragging = true;
        state.startProgress = state.progress = Math.abs(angle) / doorLimit;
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
    // The leaf collider skips this entire group. The grip measures only the bar.
    const handle = new THREE.Group();
    handle.name = side + '-handle';
    handle.position.set(handleX, handleY, 0);
    door.add(handle);
    const bar = new THREE.Mesh(new THREE.CapsuleGeometry(WARDROBE_HANDLE.radiusM,
      WARDROBE_HANDLE.lengthM - 2 * WARDROBE_HANDLE.radiusM, 6, 16), handleMaterial);
    bar.name = side + '-handle-bar';
    bar.position.set(0, 0, WARDROBE_HANDLE.centerZM);
    bar.castShadow = bar.receiveShadow = true;
    bar.layers.enable(27);
    handle.add(bar);
    const postDepth = WARDROBE_HANDLE.centerZM - WARDROBE_HANDLE.footDepthM;
    for (const sign of [-1, 1]) {
      const y = sign * WARDROBE_HANDLE.postOffsetM;
      handleMount(handle, side + '-handle-post', WARDROBE_HANDLE.postRadiusM,
        postDepth, y, WARDROBE_HANDLE.footDepthM + postDepth / 2, 12);
      handleMount(handle, side + '-handle-foot', WARDROBE_HANDLE.footRadiusM,
        WARDROBE_HANDLE.footDepthM, y, WARDROBE_HANDLE.footDepthM / 2, 16);
    }
    const id = side === 'door-left' ? 'wardrobe-door-left' : 'wardrobe-door-right';
    doors.set(side, { id, door, handle, bar, state, doorHandle });
    door.traverse(object => {
      if (!object.isMesh) return;
      object.userData.wardrobeDoor = doorHandle;
      pickables.push(object);
    });
    door.updateMatrixWorld(true);
    const pivot = door.getWorldPosition(new THREE.Vector3()).toArray();
    const quat = door.getWorldQuaternion(new THREE.Quaternion()).toArray();
    doorPhysics.push({
      id,
      hardware: handle,
      handle: bar,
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
  const plinth = [
    boxShape([WIDTH, .012, DEPTH], [0, .006, 0]),
    boxShape([WIDTH, MODEL_BASE, .024], [0, MODEL_BASE / 2, -DEPTH / 2 + .012]),
    ...[-1, 1].map(side => boxShape([.024, MODEL_BASE, DEPTH], [side * (WIDTH / 2 - .012), MODEL_BASE / 2, 0]))
  ];
  for (const shape of plinth) add(base, new RoundedBoxGeometry(...shape.size, 2, .005), teal, shape.position);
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

  function staticShapes(frame, shapes) {
    const rotation = frame.getWorldQuaternion(new THREE.Quaternion()).toArray();
    for (const shape of shapes) {
      const position = frame.localToWorld(new THREE.Vector3(...shape.position)).toArray();
      data.colliders.push({ profileId: 'wardrobe', position, rotation, shape: { ...shape, position: [0, 0, 0] } });
    }
  }
  staticShapes(base, plinth);
  staticShapes(model, [
    boxShape([1.20, 1.91, .025], [0, 1.045, -.2875]),
    boxShape([1.20, .09, .535], [0, .045, -.0075]),
    boxShape([WIDTH, .025, DEPTH], [0, 2.0125, 0]),
    ...[-1, 1].map(side => boxShape([.024, 1.91, .54], [side * .588, 1.045, -.017])),
    boxShape([.042, 1.9, .02], stile.position.toArray()),
    ...shelves.map(shelf => boxShape([1.10, .02, .44], shelf.position.toArray())),
    boxShape([1.08, .024, .024], rail.position.toArray())
  ]);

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
        travel: DRAWER_TRAVEL,
        shapes: [
          boxShape([WIDTH - .06, .17, .03], front.position.toArray()),
          boxShape([.34, .024, .026], handle.position.toArray()),
          boxShape([WIDTH - .12, .13, .46], tray.position.toArray())
        ]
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

function createNewWardrobe(THREE, root, data, { left, right, drawerNode, model }) {
  const pickables = [];
  const contents = [];
  const inner = new THREE.Group();
  inner.name = 'Interior do armário';
  root.add(inner);

  const placements = {
    'wardrobe-shirt-1': [-1.298, 1.5945, 2.102],
    'wardrobe-shirt-2': [-0.996, 1.5945, 2.102],
    'wardrobe-shirt-3': [-1.298, 1.5945, 2.376],
    'wardrobe-hanging-shirt-1': [-1.140, 1.430, 2.200],
    'wardrobe-hanging-shirt-2': [-0.700, 1.700, 2.200],
    'wardrobe-hanging-shirt-3': [-0.420, 1.700, 2.200],
    'wardrobe-shoe-box': [-0.560, 0.280, 2.310],
    'wardrobe-hat': [-1.004, 1.6145, 2.3325],
    'wardrobe-scarf': [-1.273, 1.590, 1.9685],
    'wardrobe-storage-box-1': [-1.140, 0.310, 2.320],
    'wardrobe-storage-box-2': [-1.140, 0.510, 2.320]
  };
  const fallbackSizes = {
    'wardrobe-shirt-1': [.24, .07, .18], 'wardrobe-shirt-2': [.24, .07, .18],
    'wardrobe-shirt-3': [.24, .07, .18],
    'wardrobe-hanging-shirt-1': null, 'wardrobe-hanging-shirt-2': null, 'wardrobe-hanging-shirt-3': null,
    'wardrobe-shoe-box': [.34, .14, .24], 'wardrobe-hat': [.28, .11, .28],
    'wardrobe-scarf': [.28, .06, .10], 'wardrobe-storage-box-1': [.30, .20, .30],
    'wardrobe-storage-box-2': [.30, .20, .30]
  };
  const boxShape = (size, position) => ({ size, position, rotation: [0, 0, 0, 1], friction: .62, bounce: .02 });
  const idOrder = ['wardrobe-shirt-1', 'wardrobe-shirt-2', 'wardrobe-shirt-3',
    'wardrobe-hanging-shirt-1', 'wardrobe-hanging-shirt-2', 'wardrobe-hanging-shirt-3',
    'wardrobe-shoe-box', 'wardrobe-hat', 'wardrobe-scarf',
    'wardrobe-storage-box-1', 'wardrobe-storage-box-2'];
  for (const id of idOrder) {
    let object = root.getObjectByName(id);
    if (object) {
      // Keep the world placement authored by the build pipeline (props GLBs)
      // and move the node under the hiding group without changing its pose.
      inner.attach(object);
      object.updateMatrixWorld(true);
    } else {
      const size = fallbackSizes[id];
      if (id.startsWith('wardrobe-hanging-shirt')) {
        const shirt = new THREE.Group();
        shirt.name = id;
        const cloth = new THREE.Mesh(new RoundedBoxGeometry(.28, .62, .05, 2, .02),
          new THREE.MeshStandardMaterial({ color: 0x8a6a7a, roughness: .92 }));
        cloth.position.set(0, -.25, 0);
        shirt.add(cloth);
        shirt.position.fromArray(placements[id]);
        inner.add(shirt);
        object = shirt;
      } else {
        const box = new THREE.Mesh(new RoundedBoxGeometry(...size, 2, .012),
          new THREE.MeshStandardMaterial({ color: 0x7a6070, roughness: .9 }));
        box.name = id;
        box.position.fromArray(placements[id]);
        inner.add(box);
        object = box;
      }
    }
    object.traverse(mesh => {
      if (!mesh.isMesh) return;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.layers.enable(27);
    });
    const shapes = object.userData?.colliderShapes?.length
      ? object.userData.colliderShapes
      : (fallbackSizes[id]
        ? [boxShape(fallbackSizes[id], [0, 0, 0])]
        : [boxShape([.28, .62, .05], [0, -0.25, 0]), boxShape([.012, .009, .054], [0, .1, 0]),
          ...[-1, 1].map(side => boxShape([.012, .026, .008], [0, .09, side * .03]))]);
    object.userData.profileId = id;
    pickables.push(object);
    contents.push({ id, profileId: id, object, shapes });
  }

  const doors = new Map();
  const doorLimit = THREE.MathUtils.degToRad(95);
  const doorPhysics = [];
  const handleMaterial = new THREE.MeshStandardMaterial({ color: PALETTE.brass, roughness: .4, metalness: .45 });
  for (const [sideNode, id, direction, limitsDeg, handleName] of [
    [left, 'wardrobe-door-right', 1, [0, 95], 'Guarda_Roupa_Porta_Esq_Handle'],
    [right, 'wardrobe-door-left', -1, [-95, 0], 'Guarda_Roupa_Porta_Dir_Handle']
  ]) {
    const door = sideNode;
    const handle = door.getObjectByName(handleName) ?? door.children.find(child => child.isMesh && child.material?.name === 'QT_Latao') ?? null;
    const state = { side: id, progress: 0, target: 0, dragging: false, startProgress: 0,
      startX: 0, velocity: 0, lastX: 0, lastAt: 0 };
    const doorHandle = {
      side: id,
      get progress() { return state.progress; },
      get velocity() { return state.velocity; },
      get dragging() { return state.dragging; },
      get angle() { return doorLimit * state.progress * direction; },
      begin(point, angle = 0) {
        state.dragging = true;
        state.startProgress = state.progress = Math.abs(angle) / doorLimit;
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
    door.traverse(object => {
      if (!object.isMesh) return;
      object.userData.wardrobeDoor = doorHandle;
      object.castShadow = object.receiveShadow = true;
      object.layers.enable(27);
      pickables.push(object);
    });
    door.updateWorldMatrix(true, false);
    const pivot = door.getWorldPosition(new THREE.Vector3()).toArray();
    const quat = door.getWorldQuaternion(new THREE.Quaternion()).toArray();
    doors.set(id, { id, door, handle, bar: handle, state, doorHandle });
    doorPhysics.push({ id, hardware: handle, handle, object: door, axis: [0, 1, 0],
      pivot, baseQuaternion: quat, closedValue: 0, limitsDeg, direction, outward: -1 });
  }

  // Bottom plinth drawer (new model node, opens toward -Z, travel .52 m).
  const drawerObject = drawerNode;
  const shapes = [
    boxShape([1.14, .13, .02], [0, 0, .01]),
    boxShape([1.088, .016, .484], [0, -.047, .262]),
    boxShape([.016, .074, .484], [.552, -.002, .262]),
    boxShape([.016, .074, .484], [-.552, -.002, .262]),
    boxShape([1.088, .074, .016], [0, -.002, .512])
  ];
  drawerObject.updateWorldMatrix(true, false);
  const drawerPose = drawerObject.getWorldPosition(new THREE.Vector3());
  const drawerQuat = drawerObject.getWorldQuaternion(new THREE.Quaternion());
  let drawerOpen = false;
  function toggleDrawer() { drawerOpen = !drawerOpen; }
  drawerObject.traverse(mesh => {
    if (!mesh.isMesh) return;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.layers.enable(27);
    mesh.userData.profileId = 'wardrobe-drawer';
    mesh.userData.roomAction = toggleDrawer;
    pickables.push(mesh);
  });

  root.updateMatrixWorld(true);
  const doorEntries = doors.values();
  return {
    model, pickables, toggleDrawer, doors,
    get open() { return [...doors.values()].every(({ state }) => state.progress > .9); },
    get drawerOpen() { return drawerOpen; },
    physics: {
      doors: doorPhysics,
      drawer: {
        id: 'wardrobe-drawer',
        object: drawerObject,
        axis: [0, 0, -1],
        basePosition: drawerPose.toArray(),
        baseQuaternion: drawerQuat.toArray(),
        travel: .52,
        shapes
      },
      contents
    },
    tick() {}
  };
}

/** Attach desktop input to the same mechanisms that XR and physics drive. */
export function bindWardrobeControls(wardrobe, mechanisms) {
  const byId = new Map(mechanisms.map(item => [item.id, item]));
  for (const { id, doorHandle: handle } of wardrobe.doors.values()) {
    const item = byId.get(id);
    if (!item) continue;
    const { begin, drag, end } = handle;
    handle.begin = point => {
      begin(point, item.mech.value);
      item.target = handle.angle;
    };
    handle.drag = point => {
      drag(point);
      item.target = handle.angle;
    };
    handle.end = () => {
      end();
      item.target = null;
    };
  }
  const drawer = byId.get(wardrobe.physics.drawer.id);
  if (drawer) {
    const toggle = () => {
      const open = drawer.target == null ? drawer.mech.value > drawer.travel / 2 : drawer.target > 0;
      drawer.target = open ? 0 : drawer.travel;
    };
    for (const mesh of wardrobe.pickables) {
      if (mesh.userData.profileId === drawer.id) mesh.userData.roomAction = toggle;
    }
  }
}
