import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CORRIDOR, STRUCTURE, DOORS, BASEBOARDS, CONDUIT, SIGNS, DECALS, PIPES,
  LAMP_PARTS, DOOR_GEOMETRY, SHOP, corridorContains, atCandyMachine,
  wallFace, inward, doorFrameBoxes, doorLeafWorldBoxes, doorKnobWorldBoxes
} from '../src/corridor-layout.js';

const boxOf = ({ size, position }) => ({
  min: position.map((value, axis) => value - size[axis] / 2),
  max: position.map((value, axis) => value + size[axis] / 2)
});

function overlaps(a, b, epsilon = 0.0004) {
  return [0, 1, 2].every(axis =>
    Math.min(a.max[axis], b.max[axis]) - Math.max(a.min[axis], b.min[axis]) > epsilon);
}

// Gap between a wall-mounted box and the wall it is mounted on, measured along
// the inward normal. Positive means the part is proud of the wall.
function wallGap(box, side) {
  const face = wallFace(side);
  const dir = inward(side);
  const back = box.min[2] + (dir > 0 ? 0 : box.max[2] - box.min[2]);
  return (back - face) * dir;
}

function signBox(sign) {
  const face = wallFace(sign.side);
  const dir = inward(sign.side);
  return boxOf({
    size: [sign.width, sign.height, 0.014],
    position: [sign.x, sign.y, face + dir * (0.004 + 0.007)]
  });
}

function decalBox(decal) {
  const face = wallFace(decal.side);
  const dir = inward(decal.side);
  return boxOf({
    size: [decal.width, decal.height, 0.001],
    position: [decal.x, decal.y, face + dir * 0.006]
  });
}

test('the corridor bounds still cover the vestibule, hall and vending machine', () => {
  assert.equal(corridorContains({ x: -1.55, z: 3.5 }), true);
  assert.equal(corridorContains({ x: -1.55, z: 5.2 }), true);
  assert.equal(corridorContains({ x: -6.0, z: 5.04 }), true);
  assert.equal(corridorContains({ x: -11.2, z: 5.04 }), true);
  assert.equal(corridorContains({ x: 0, z: 0 }), false);
  assert.equal(corridorContains({ x: -1.55, z: 3.30 }), false);
  assert.equal(corridorContains({ x: -11.9, z: 5.04 }), false);
  assert.equal(corridorContains({ x: -6.0, z: 4.20 }), false);
  assert.equal(atCandyMachine({ x: -10.8, z: 5.04 }), true);
  assert.equal(atCandyMachine({ x: -8.0, z: 5.04 }), false);
});

test('corridor walls, floor and ceiling meet edge-to-edge without shared planes', () => {
  const wallTops = STRUCTURE.filter(part => part.key === 'brick').map(part => part.position[1] + part.size[1] / 2);
  const ceilingBottoms = STRUCTURE.filter(part => part.key === 'ceiling').map(part => part.position[1] - part.size[1] / 2);
  const floorTops = STRUCTURE.filter(part => part.key === 'floor').map(part => part.position[1] + part.size[1] / 2);
  for (const top of wallTops) assert.ok(Math.abs(top - CORRIDOR.ceilingY) < 1e-9);
  for (const bottom of ceilingBottoms) assert.ok(Math.abs(bottom - CORRIDOR.ceilingY) < 1e-9);
  for (const top of floorTops) assert.ok(Math.abs(top - CORRIDOR.floorY) < 1e-9);

  const hallFloor = STRUCTURE[0], vestFloor = STRUCTURE[1];
  assert.ok(Math.abs((hallFloor.position[0] + hallFloor.size[0] / 2) -
    (vestFloor.position[0] - vestFloor.size[0] / 2)) < 1e-9);
  // The inner wall faces define the walkable width used by corridorContains.
  assert.ok(Math.abs(wallFace(-1) - CORRIDOR.innerLowZ) < 1e-9);
  assert.ok(Math.abs(wallFace(1) - CORRIDOR.innerHighZ) < 1e-9);
});

test('door frames and knobs sit proud of the wall and never enter it', () => {
  for (const door of DOORS) {
    for (const frame of doorFrameBoxes(door)) {
      const box = boxOf(frame);
      assert.ok(wallGap(box, door.side) >= 0.0035,
        `frame ${door.kind}@${door.x} is ${wallGap(box, door.side)} m from the wall`);
    }
    for (const leaf of doorLeafWorldBoxes(door)) {
      assert.ok(wallGap(boxOf(leaf), door.side) >= 0.004,
        `leaf ${door.kind}@${door.x} intersects the wall`);
    }
    const frameFront = wallFace(door.side) + inward(door.side) *
      (DOOR_GEOMETRY.wallGap + DOOR_GEOMETRY.frameDepth);
    for (const knob of doorKnobWorldBoxes(door)) {
      const box = boxOf(knob);
      assert.ok(wallGap(box, door.side) >= 0.005, `knob ${door.kind}@${door.x} is buried in the leaf`);
      const front = inward(door.side) > 0 ? box.max[2] : box.min[2];
      const reach = (front - frameFront) * inward(door.side);
      assert.ok(reach <= 0.001, `knob ${door.kind}@${door.x} pokes through the frame by ${reach} m`);
    }
  }
});

test('door frames do not overlap each other on a wall or across the corridor', () => {
  const frames = DOORS.flatMap(door => doorFrameBoxes(door).map(frame => ({ door, box: boxOf(frame) })));
  for (let i = 0; i < frames.length; i++) {
    for (let j = i + 1; j < frames.length; j++) {
      assert.equal(overlaps(frames[i].box, frames[j].box), false,
        `door frames overlap at x=${frames[i].door.x} and x=${frames[j].door.x}`);
    }
  }
});

test('wall dressing clears door frames and never shares a plane with the wall', () => {
  const frames = DOORS.flatMap(door => doorFrameBoxes(door).map(frame => boxOf(frame)));
  const decor = [
    ...BASEBOARDS.map(part => {
      const alongX = part.size[0] > part.size[2];
      return { name: 'baseboard', box: boxOf(part), side: alongX && part.position[2] < CORRIDOR.hallZ ? -1
        : alongX ? 1 : null };
    }),
    ...CONDUIT.map(part => ({ name: 'conduit', box: boxOf(part), side: -1 })),
    ...SIGNS.map(sign => ({ name: 'sign', box: signBox(sign), side: sign.side })),
    ...DECALS.map(decal => ({ name: 'decal', box: decalBox(decal), side: decal.side }))
  ];
  for (const item of decor) {
    assert.ok(item.box.min[1] >= CORRIDOR.floorY - 1e-9, `${item.name} sinks into the floor`);
    assert.ok(item.box.max[1] <= CORRIDOR.ceilingY + 1e-9, `${item.name} enters the ceiling`);
    if (item.side === null) {
      // Returns mounted on the vestibule side walls (x-facing).
      const face = item.box.max[0] < -1 ? CORRIDOR.entryX : CORRIDOR.vestRightX;
      const gap = item.box.max[0] < -1 ? item.box.max[0] - face : face - item.box.min[0];
      assert.ok(gap >= 0.001, `${item.name} intersects the vestibule wall (gap ${gap} m)`);
    } else {
      const gap = wallGap(item.box, item.side);
      assert.ok(gap >= 0.001, `${item.name} intersects the wall (gap ${gap} m)`);
    }
    for (const frame of frames)
      assert.equal(overlaps(item.box, frame), false, `${item.name} overlaps a door frame`);
  }
  for (let i = 0; i < decor.length; i++) {
    for (let j = i + 1; j < decor.length; j++) {
      assert.equal(overlaps(decor[i].box, decor[j].box), false,
        `${decor[i].name} overlaps ${decor[j].name}`);
    }
  }
});

test('pipes, lamps and rubble stay inside the corridor envelope', () => {
  for (const pipe of PIPES) {
    assert.ok(pipe.position[1] + pipe.radius < CORRIDOR.ceilingY);
    assert.ok(pipe.position[1] - pipe.radius > 2.0);
    assert.ok(pipe.position[0] - pipe.length / 2 > CORRIDOR.endX);
    assert.ok(pipe.position[0] + pipe.length / 2 < CORRIDOR.entryX);
  }
  for (const part of LAMP_PARTS) {
    const box = boxOf(part);
    assert.ok(box.min[1] >= CORRIDOR.floorY && box.max[1] <= CORRIDOR.ceilingY + 1e-9);
    assert.ok(box.min[2] > CORRIDOR.innerLowZ && box.max[2] < CORRIDOR.innerHighZ);
  }
  // The shop back sits 6 mm off the end wall and its feet touch the floor.
  const shopBack = SHOP.position[0] - SHOP.depth / 2;
  assert.ok(shopBack - CORRIDOR.endX >= 0.004 && shopBack - CORRIDOR.endX <= 0.010);
  assert.ok(Math.abs(SHOP.position[1] - CORRIDOR.floorY) < 1e-9);
});

test('the assembled corridor has usable knobs, finite animation and a modest mesh count', async () => {
  const THREE = await import('three');
  const { buildCorridorShell } = await import('../src/corridor-shell.js');
  const corridor = new THREE.Group();
  const data = { colliders: [], props: [] };
  const shell = buildCorridorShell(THREE, corridor, data, {});
  assert.equal(shell.lockedHandles.length, DOORS.length);
  assert.ok(data.colliders.length >= STRUCTURE.length);
  for (const handle of shell.lockedHandles) {
    assert.equal(handle.userData.lockedDoorSide, 1);
    assert.equal(typeof handle.userData.corridorDoor?.rattle, 'function');
    assert.ok(handle.geometry.attributes.position.count > 0);
  }
  shell.tick(1 / 60, 1);
  for (const state of shell.doorStates)
    assert.ok(Number.isFinite(state.leaf.position.z), 'door leaf became NaN after the first tick');
  const state = shell.doorStates[0];
  const rest = state.leaf.position.z;
  state.rattle();
  shell.tick(1 / 60, 1.05);
  assert.ok(Number.isFinite(state.leaf.position.z));
  assert.notEqual(state.leaf.position.z, rest);
  let meshes = 0;
  corridor.traverse(object => { if (object.isMesh) meshes++; });
  assert.ok(meshes < 80, `corridor builds ${meshes} meshes`);
});

test('each corridor knob is a grabbable face for fingertips and the ray target', async () => {
  const THREE = await import('three');
  const { crossesButtonFace } = await import('../src/scene-objects.js');
  const { buildCorridorShell } = await import('../src/corridor-shell.js');
  const corridor = new THREE.Group();
  const data = { colliders: [], props: [] };
  const shell = buildCorridorShell(THREE, corridor, data, {});
  corridor.updateMatrixWorld(true);
  for (const handle of shell.lockedHandles) {
    const from = handle.localToWorld(new THREE.Vector3(0, 0, .06));
    const to = handle.localToWorld(new THREE.Vector3(0, 0, -.02));
    assert.equal(crossesButtonFace(handle, from, to, 1), true,
      'a fingertip approaching the knob face is not detected');
    assert.equal(handle.userData.lockedDoorSide, 1);
  }
});
