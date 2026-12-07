import { test } from 'node:test';
import assert from 'node:assert/strict';
import generic from '../content/shared/venue-layout.json' with { type: 'json' };
import boteco from '../content/shared/boteco-layout.json' with { type: 'json' };
import sushi from '../content/shared/sushi-layout.json' with { type: 'json' };
import { menuInReadingRange } from '../src/date/menu-reading.mjs';

const eye = { x: 0, y: 1.24, z: 0 };
const forward = { x: 0, y: 0, z: -1 };
const at = (x, y, z) => ({ x, y, z });

test('a menu opens in front of the player at reading height', () => {
  assert.equal(menuInReadingRange(eye, forward, at(.16, 1, -.5), .74, false), true);
  assert.equal(menuInReadingRange(eye, forward, at(.16, 1, -.5), .97, false), false);
  assert.equal(menuInReadingRange(eye, forward, at(.16, .71, -.5), .5, false), false);
  assert.equal(menuInReadingRange(eye, forward, at(.16, 1, .5), .74, false), false);
  assert.equal(menuInReadingRange(eye, forward, at(.5, 1, -.1), .74, false), false);
  assert.equal(menuInReadingRange(eye, forward, at(0, 1.24, -.05), .74, false), false);
});

test('opening and closing thresholds give the reader room to move', () => {
  const book = at(.09, .72, -.71);
  assert.equal(menuInReadingRange(eye, forward, book, .65, false), false);
  assert.equal(menuInReadingRange(eye, forward, book, .65, true), true);
  assert.equal(menuInReadingRange(eye, forward, at(.09, .55, -.71), .4, true), false);
});

test('the Sushi and Bar menus have clear footprints on the player table', () => {
  const [width, height, length] = generic.props.find(prop => prop.id === 'menu').size;
  for (const venue of [boteco, sushi]) {
    const surface = venue.colliders.find(body => body.profile === 'venue-table');
    const c = Math.abs(Math.cos(venue.menuYaw));
    const s = Math.abs(Math.sin(venue.menuYaw));
    const half = [(width * c + length * s) / 2, height / 2, (width * s + length * c) / 2];
    assert.ok(Math.abs(venue.menu[1] - half[1] - venue.tableHeight) < .002);
    for (const axis of [0, 2]) {
      assert.ok(Math.abs(venue.menu[axis] - surface.position[axis]) + half[axis] < surface.size[axis] / 2);
    }
    for (const prop of venue.props) {
      assert.ok(venue.menu.some((value, axis) =>
        Math.abs(value - prop.position[axis]) >= half[axis] + prop.size[axis] / 2),
      `menu overlaps ${prop.id}`);
    }
  }
});
