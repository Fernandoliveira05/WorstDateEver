import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MIRROR_TEXTURE_SIZE, mirrorFacing, mirrorFrameDue, mirrorRenderInterval } from '../src/mirror-budget.mjs';

const source = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('the mirror renders less often when far or when the player looks away', () => {
  const looking = mirrorRenderInterval({ distance: 1.4, facing: .8 });
  const near = mirrorRenderInterval({ distance: 2.5, facing: .05 });
  const mid = mirrorRenderInterval({ distance: 5, facing: -.4 });
  const far = mirrorRenderInterval({ distance: 20, facing: .9 });
  assert.equal(looking, 2, 'near and facing updates every other frame');
  assert.equal(near, 4);
  assert.equal(mid, 4);
  assert.equal(far, 12);
  assert.ok(looking < near && near < far);
});

test('frame scheduling accepts the first frame and then the interval', () => {
  assert.equal(mirrorFrameDue(10, -1, 4), true);
  assert.equal(mirrorFrameDue(10, 7, 4), false);
  assert.equal(mirrorFrameDue(11, 7, 4), true);
  assert.equal(mirrorFrameDue(11, 9, 2), true);
});

test('facing is positive only when the mirror is in front of the view', () => {
  const camera = { x: 0, y: 1.6, z: 2 };
  const mirror = { x: 0, y: 1.4, z: -1 };
  assert.ok(mirrorFacing(camera, { x: 0, y: 0, z: -1 }, mirror) > .9);
  assert.ok(mirrorFacing(camera, { x: 0, y: 0, z: 1 }, mirror) < -.9);
  assert.equal(mirrorFacing(null, null, null), -1);
});

test('the reflection target resolves the mirror at 1-2 m without matching the full frame', () => {
  // Justification: the Reflector renders the full camera frustum into the
  // target, so the 0.59 x 1.65 m mirror pane only gets a small fraction of
  // the texels. 256x400 left ~30 horizontal texels on the pane at 1280x720
  // (visibly blocky); 640x640 gives ~75 x ~330 texels, still ~0.4x of the
  // full frame, while the 128 px stereo cubemap handles Quest XR.
  assert.ok(MIRROR_TEXTURE_SIZE.width >= 512 && MIRROR_TEXTURE_SIZE.width <= 768);
  assert.ok(MIRROR_TEXTURE_SIZE.height >= 512 && MIRROR_TEXTURE_SIZE.height <= 768);
  assert.ok(MIRROR_TEXTURE_SIZE.width * MIRROR_TEXTURE_SIZE.height < 1280 * 720 * .6);
});

test('the bedroom mirror uses the budget and a reduced layer set', () => {
  const scenery = source('src/bedroom-scenery.js');
  assert.match(scenery, /MIRROR_TEXTURE_SIZE/);
  assert.match(scenery, /mirrorFrameDue\(frame, lastFrame, interval\)/);
  assert.match(scenery, /mirrorRenderInterval\(\{ distance, facing \}\)/);
  assert.match(scenery, /if \(facing <= 0\) return;/);
  assert.match(scenery, /radius >= \.50/);
  assert.match(scenery, /renderer\.xr\.isPresenting/);
  assert.match(scenery, /intersectsBox\(mirrorBounds\)/);
});

test('the Quest stereo mirror uses a live low-res cubemap instead of a flat grey pane', () => {
  const scenery = source('src/bedroom-scenery.js');
  assert.match(scenery, /WebGLCubeRenderTarget/);
  assert.match(scenery, /new THREE\.CubeCamera/);
  assert.match(scenery, /Mirror cube reflection/);
  assert.match(scenery, /envMap: mirrorCubeTarget\.texture/);
  assert.match(scenery, /captureMirrorCube/);
});
