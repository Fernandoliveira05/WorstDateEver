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
  const handleMounts = new THREE.Group();
  handleMounts.name = 'Fixações dos puxadores';
  model.add(handleMounts);
  const handleMaterial = new THREE.MeshStandardMaterial({
    color: PALETTE.brass, roughness: .4, metalness: .45
  });
  // Posts and feet stay outside the door hierarchy: the door body measures
  // every descendant mesh, so bolting them to the leaf would rebuild the solid
  // slab that closed the gap behind the bar. Their matrix follows the leaf.
  function handleMount(door, geometry, local) {
    const mesh = new THREE.Mesh(geometry, handleMaterial);
    mesh.matrixAutoUpdate = false;
    mesh.matrixWorldAutoUpdate = false;
    mesh.frustumCulled = false;
    mesh.matrix.copy(door.matrix).multiply(local);
    mesh.matrixWorld.multiplyMatrices(door.matrixWorld, local);
    mesh.onBeforeRender = () => mesh.matrixWorld.multiplyMatrices(door.matrixWorld, local);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.layers.enable(27);
    handleMounts.add(mesh);
    return mesh;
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
    // Visible pull: the bar is the only child measured for the grip body, so
    // the collider is the bar itself and the 25 mm behind it stays open.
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
    const posts = [];
    for (const sign of [-1, 1]) {
      const post = new THREE.Vector3(handleX, handleY + sign * WARDROBE_HANDLE.postOffsetM,
        WARDROBE_HANDLE.centerZM / 2);
      const postGeometry = new THREE.CylinderGeometry(WARDROBE_HANDLE.postRadiusM,
        WARDROBE_HANDLE.postRadiusM, WARDROBE_HANDLE.centerZM, 12);
      posts.push(handleMount(door, postGeometry, new THREE.Matrix4().compose(post,
        new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)),
        new THREE.Vector3(1, 1, 1))));
      const foot = new THREE.Vector3(handleX, handleY + sign * WARDROBE_HANDLE.postOffsetM,
        WARDROBE_HANDLE.footDepthM / 2);
      const footGeometry = new THREE.CylinderGeometry(WARDROBE_HANDLE.footRadiusM,
        WARDROBE_HANDLE.footRadiusM, WARDROBE_HANDLE.footDepthM, 16);
      posts.push(handleMount(door, footGeometry, new THREE.Matrix4().compose(foot,
        new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)),
        new THREE.Vector3(1, 1, 1))));
    }
    const id = side === 'door-left' ? 'wardrobe-door-left' : 'wardrobe-door-right';
    doors.set(side, { id, door, handle, bar, state, doorHandle });
    door.traverse(object => {
      if (!object.isMesh) return;
      object.userData.wardrobeDoor = doorHandle;
      pickables.push(object);
    });
    for (const mesh of posts) {
      mesh.userData.wardrobeDoor = doorHandle;
      pickables.push(mesh);
    }
    door.updateMatrixWorld(true);
    const pivot = door.getWorldPosition(new THREE.Vector3()).toArray();
    const quat = door.getWorldQuaternion(new THREE.Quaternion()).toArray();
    doorPhysics.push({
      id,
      // The bar mesh itself is the one visual excluded from the door body.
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
