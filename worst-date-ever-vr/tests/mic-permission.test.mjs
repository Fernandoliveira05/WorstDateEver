import test from 'node:test';
import assert from 'node:assert/strict';
import { wireMicPermission } from '../src/mic-permission.js';

function element() {
  const listeners = {};
  return { hidden: false, disabled: false, textContent: '',
    addEventListener: (name, fn) => { listeners[name] = fn; }, click: () => listeners.click() };
}

function browser({ state = 'prompt', allow = true } = {}) {
  const calls = [];
  return { calls, isSecureContext: true, navigator: {
    permissions: { query: async () => ({ state }) },
    mediaDevices: { getUserMedia: async constraints => {
      calls.push(constraints);
      if (!allow) throw new Error('denied');
      return { getTracks: () => [{ stop: () => calls.push('stopped') }] };
    } }
  } };
}

test('the page asks for the microphone before VR and releases it right away', async () => {
  const button = element(), status = element(), fake = browser();
  const opening = { button: element(), status: element() };
  const mic = wireMicPermission(button, status, fake, opening);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(button.hidden, false);
  assert.equal(opening.button.hidden, false);
  await opening.button.click();
  assert.deepEqual(fake.calls, [{ audio: true }, 'stopped']);
  assert.equal(mic.granted(), true);
  assert.equal(button.hidden, true);
  assert.equal(opening.button.hidden, true);
  assert.match(opening.status.textContent, /Microfone liberado/);
});

test('an already granted microphone hides the button', async () => {
  const button = element();
  wireMicPermission(button, element(), browser({ state: 'granted' }));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(button.hidden, true);
});

test('a refused microphone explains how to unblock it', async () => {
  const button = element(), status = element();
  wireMicPermission(button, status, browser({ allow: false }));
  await button.click();
  assert.equal(button.textContent, 'Microfone bloqueado');
  assert.match(status.textContent, /bloqueado/);
});
