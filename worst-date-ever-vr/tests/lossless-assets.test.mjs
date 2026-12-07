import test from 'node:test';
import assert from 'node:assert/strict';
import { key, listGlbs, stale } from '../scripts/lossless-manifest.mjs';

test('every shipped GLB went through the lossless pipeline (npm run assets:ensure)', () => {
  assert.ok(listGlbs().length > 0, 'public/assets has GLBs');
  assert.deepEqual(stale().map(key), []);
});
