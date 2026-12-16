import test from 'node:test';
import assert from 'node:assert/strict';
import { propFromHit } from '../src/date/prop-from-hit.mjs';

const prop = { id: 'cup' };
const leaf = { name: 'mesh leaf', parent: null };
const propMesh = { name: 'prop mesh', children: [leaf], parent: null };
leaf.parent = propMesh;
const tableProps = { name: 'Table props', children: [propMesh], parent: null };
propMesh.parent = tableProps;
const furniture = { name: 'Pushable furniture', parent: null };
const chair = { name: 'chair', parent: furniture };
const chairMesh = { name: 'chair mesh', parent: chair };
const chairVisual = { name: 'chair visual', parent: null };
chairVisual.parent = { name: 'dynamic root', parent: null };
const meshToProp = new Map([[propMesh, prop]]);

test('propFromHit walks up to the registered prop mesh', () => {
  assert.equal(propFromHit(propMesh, meshToProp), prop);
  assert.equal(propFromHit(leaf, meshToProp), prop);
});

test('propFromHit returns null when the chain never reaches a prop mesh', () => {
  assert.equal(propFromHit(chairMesh, meshToProp), null);
  assert.equal(propFromHit(chairVisual, meshToProp), null);
  assert.equal(propFromHit(null, meshToProp), null);
  assert.equal(propFromHit(undefined, meshToProp), null);
});
