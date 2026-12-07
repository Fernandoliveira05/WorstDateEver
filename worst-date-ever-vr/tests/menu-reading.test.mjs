import { test } from 'node:test';
import assert from 'node:assert/strict';
import { menuInReadingRange } from '../src/date/menu-reading.mjs';

const eye = { x: 0, y: 1.24, z: 0 };
const forward = { x: 0, y: 0, z: -1 };
const at = (x, y, z) => ({ x, y, z });

test('a menu opens in front of the player at reading height', () => {
  assert.equal(menuInReadingRange(eye, forward, at(.16, 1, -.5), false), true);
  assert.equal(menuInReadingRange(eye, forward, at(.16, .71, -.5), false), false);
  assert.equal(menuInReadingRange(eye, forward, at(.16, 1, .5), false), false);
  assert.equal(menuInReadingRange(eye, forward, at(.5, 1, -.1), false), false);
  assert.equal(menuInReadingRange(eye, forward, at(0, 1.24, -.05), false), false);
});

test('opening and closing thresholds give the reader room to move', () => {
  const book = at(.09, .72, -.71);
  assert.equal(menuInReadingRange(eye, forward, book, false), false);
  assert.equal(menuInReadingRange(eye, forward, book, true), true);
  assert.equal(menuInReadingRange(eye, forward, at(.09, .55, -.71), true), false);
});
