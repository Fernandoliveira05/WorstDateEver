import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'src');

function sources(dir) {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(m?js)$/.test(name) ? [path] : [];
  });
}

// A shared helper called but never imported only fails at runtime, deep inside
// scene setup (the date venue once died with "sceneProfile is not defined").
test('every call to a scene-coverage export is imported or declared in its file', () => {
  const coverage = readFileSync(join(root, 'interaction/scene-coverage.mjs'), 'utf8');
  const exported = [...coverage.matchAll(/export (?:async )?function (\w+)/g)].map(match => match[1]);
  const missing = [];
  for (const file of sources(root)) {
    if (file.endsWith('scene-coverage.mjs')) continue;
    const text = readFileSync(file, 'utf8');
    for (const name of exported) {
      if (!new RegExp(`(?<![\\w.])${name}\\(`).test(text)) continue;
      const imported = new RegExp(`import\\s*\\{[^}]*\\b${name}\\b[^}]*\\}`).test(text);
      const declared = new RegExp(`(?:function|const|let)\\s+${name}\\b`).test(text);
      if (!imported && !declared) missing.push(`${file.slice(root.length + 1)}: ${name}`);
    }
  }
  assert.deepEqual(missing, []);
});
