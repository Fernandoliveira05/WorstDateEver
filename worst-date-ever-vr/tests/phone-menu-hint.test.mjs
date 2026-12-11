import test from 'node:test';
import assert from 'node:assert/strict';
import { createPhoneScreenMenu, PHONE_MENU_HINT, PHONE_MENU_HINT_BOX, PHONE_MENU_HINT_LINES } from '../src/cinematic/phone-screen-menu.js';

// A canvas context that records the text it is asked to draw.
function recorder() {
  const texts = [];
  const gradient = { addColorStop() {} };
  const ctx = new Proxy({ texts }, {
    get(target, key) {
      if (key in target) return target[key];
      if (key === 'fillText') return value => texts.push(value);
      if (key === 'measureText') return value => ({ width: String(value).length * 10 });
      if (key === 'createLinearGradient') return () => gradient;
      return () => {};
    },
    set() { return true; }
  });
  return ctx;
}

function menuOnScreen() {
  let painter;
  const phone = { setOverlay(fn) { painter = fn; }, draw() {}, getState: () => ({}) };
  const menu = createPhoneScreenMenu({ phone });
  const kit = { WIDTH: 420, HEIGHT: 800, box() {} };
  const paint = () => { const ctx = recorder(); painter(ctx, kit); return ctx.texts; };
  return { menu, paint };
}

test('the phone menu shows the press hint, verbatim, below its buttons', () => {
  assert.equal(PHONE_MENU_HINT_LINES.join(' '), 'Você pode aproximar o dedo ou utilizar o gatilho para clicar');
  assert.equal(PHONE_MENU_HINT, PHONE_MENU_HINT_LINES.join(' '));
  const { menu, paint } = menuOnScreen();
  menu.show('menu');
  menu.tick(1);
  const texts = paint();
  for (const line of PHONE_MENU_HINT_LINES) assert.ok(texts.includes(line), line);
  const box = PHONE_MENU_HINT_BOX;
  for (const hit of menu.buttons()) {
    const apart = hit.x + hit.w <= box.x || box.x + box.w <= hit.x || hit.y + hit.h <= box.y || box.y + box.h <= hit.y;
    assert.ok(apart, `the hint stays clear of ${hit.id}`);
  }
  // Inside the screen and above the home bar (y = 762).
  assert.ok(box.x >= 0 && box.x + box.w <= 420 && box.y + box.h < 762);
  // The hint is not a button: pressing on it does nothing.
  assert.equal(menu.press({ x: 210, y: box.y + box.h / 2, inside: true }), false);
});

test('the hint fades out after the first press', () => {
  const { menu, paint } = menuOnScreen();
  menu.show('menu');
  menu.tick(1);
  paint();
  const settings = menu.buttons().find(hit => hit.id === 'settings');
  const at = { x: settings.x + 10, y: settings.y + 10, inside: true };
  assert.ok(menu.press(at));
  assert.equal(menu.up(at), 'settings');
  menu.show('menu');
  menu.tick(1);
  assert.ok(!paint().includes(PHONE_MENU_HINT_LINES[0]));
});
