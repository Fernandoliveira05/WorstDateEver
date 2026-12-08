import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { containerOpening, createContainerHiding } from '../src/bedroom-container-hiding.mjs';

function prop(position) {
  const object = new THREE.Group();
  object.add(new THREE.Mesh(new THREE.BoxGeometry(.05, .05, .05), new THREE.MeshBasicMaterial()));
  object.position.fromArray(position);
  return object;
}

function drawer() {
  const tray = new THREE.Mesh(new THREE.BoxGeometry(.3, .1, .4), new THREE.MeshBasicMaterial());
  tray.position.set(0, .1, 0);
  return tray;
}

test('a closed container hides its contents until it opens a few centimetres', () => {
  const root = new THREE.Group();
  const tray = drawer();
  root.add(tray);
  const inside = prop([0, .1, 0]);
  const outside = prop([0, 1.2, 0]);
  root.add(inside, outside);
  let open = false;
  const hiding = createContainerHiding(THREE, {
    containers: [{ id: 'drawer', object: tray, isOpen: () => open }],
    objects: [{ object: inside }, { object: outside }]
  });
  assert.equal(hiding.hidden, 1);
  assert.equal(inside.visible, false);
  assert.equal(outside.visible, true);

  open = true;
  hiding.update();
  assert.equal(hiding.hidden, 0);
  assert.equal(inside.visible, true);
});

test('a held or discarded prop is shown even when the drawer is shut', () => {
  const root = new THREE.Group();
  const tray = drawer();
  root.add(tray);
  const held = prop([0, .1, 0]);
  const carried = prop([0, .1, 0]);
  const broken = prop([0, .1, 0]);
  root.add(held, carried, broken);
  const hiding = createContainerHiding(THREE, {
    containers: [{ id: 'drawer', object: tray, isOpen: () => false }],
    objects: [
      { object: held, isHeld: () => true },
      { object: carried },
      { object: broken, isActive: () => false }
    ]
  });
  assert.equal(held.visible, true);
  assert.equal(carried.visible, false);
  // Inactive props are left alone: the physics layer owns their visibility.
  assert.equal(broken.visible, true);

  // A prop carried out of the box is visible even after the drawer closes.
  carried.position.set(0, .8, 0);
  hiding.update();
  assert.equal(carried.visible, true);
});

test('containerOpening waits for a few centimetres of slider travel', () => {
  let value = 0;
  const slider = { value };
  const isOpen = containerOpening('slider', slider);
  assert.equal(isOpen(), false);
  value = .02; slider.value = value;
  assert.equal(isOpen(), false);
  value = .05; slider.value = value;
  assert.equal(isOpen(), true);

  const hinge = { value: 0, open: () => 0 };
  const door = containerOpening('hinge', hinge);
  assert.equal(door(), false);
  hinge.open = () => .1;
  assert.equal(door(), true);
});

test('the wardrobe interior is hidden while both doors are shut', () => {
  const root = new THREE.Group();
  const cavity = new THREE.Mesh(new THREE.BoxGeometry(1, 2, .5), new THREE.MeshBasicMaterial());
  root.add(cavity);
  const shirt = prop([0, 1, 0]);
  root.add(shirt);
  let open = false;
  const hiding = createContainerHiding(THREE, {
    containers: [{ id: 'wardrobe', object: cavity, isOpen: () => open }],
    objects: [{ object: shirt }],
    extras: [{ object: cavity, isOpen: () => open }]
  });
  assert.equal(shirt.visible, false);
  assert.equal(cavity.visible, false);
  open = true;
  hiding.update();
  assert.equal(shirt.visible, true);
  assert.equal(cavity.visible, true);
});
