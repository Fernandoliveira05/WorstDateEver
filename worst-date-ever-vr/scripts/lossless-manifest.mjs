// Record of which shipped GLBs went through the lossless pipeline
// (scripts/optimize-assets.mjs). No third-party imports, so the check runs
// in a pre-commit hook or CI without installing the optimizer's dependencies.
//
// content/shared/lossless-assets.json maps every shipped GLB under
// public/assets to the sha256 of the bytes the optimizer wrote. A GLB that is
// new, re-exported or edited by hand no longer matches and fails the check
// until `npm run assets:ensure` (or the pre-commit hook) optimizes it.
//
// Usage: node scripts/lossless-manifest.mjs [--quiet] [files...]   exit 1 on drift

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

export const ROOT = new URL('..', import.meta.url).pathname;
export const PUBLIC = join(ROOT, 'public/assets');
export const MANIFEST = join(ROOT, 'content/shared/lossless-assets.json');
// Bump when the pipeline itself changes in a way every asset must be re-run for.
export const PIPELINE_VERSION = 1;

export const isAsset = path => /\.glb(\.gz)?$/.test(path);

/** Every GLB under public/assets (or under `path`, relative to it). */
export function listGlbs(path = '.') {
  const full = join(PUBLIC, path);
  if (!existsSync(full)) return [];
  if (statSync(full).isFile()) return isAsset(full) ? [full] : [];
  return readdirSync(full, { withFileTypes: true }).flatMap(entry => {
    const child = join(full, entry.name);
    if (entry.isDirectory()) return listGlbs(relative(PUBLIC, child));
    return isAsset(entry.name) ? [child] : [];
  });
}

/**
 * CC0 downloads pinned by sha256 in content/shared/sourced-assets.json ship the
 * publisher's exact bytes (tests/sourced-art.test.mjs checks provenance), so
 * they are never re-encoded and are exempt from the manifest.
 */
/**
 * Canonical uncompressed build inputs under public/assets. The wardrobe prop
 * GLBs are merged into scene.glb.gz by tools/bedroom-build/build-bedroom.mjs;
 * they are source inputs (not runtime assets) and must never be re-encoded in
 * place (the packed output lives in scene.glb.gz).
 */
export const BUILD_INPUT_PREFIXES = ['public/assets/bedroom/props/'];
export const isBuildInput = file => {
  const rel = key(file);
  return BUILD_INPUT_PREFIXES.some(prefix => rel.startsWith(prefix));
};

export const PINNED = new Set((() => {
  try {
    return JSON.parse(readFileSync(join(ROOT, 'content/shared/sourced-assets.json'), 'utf8')).items
      .filter(item => item.sha256).map(item => join(ROOT, 'public', item.file));
  } catch { return []; }
})());

export const key = file => relative(ROOT, resolve(file));
export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
export const isShipped = file => resolve(file).startsWith(PUBLIC + '/') && isAsset(file);

export function loadManifest() {
  try {
    const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8'));
    if (manifest.pipelineVersion === PIPELINE_VERSION) return manifest;
  } catch {}
  return { pipelineVersion: PIPELINE_VERSION, files: {} };
}

export function saveManifest(manifest) {
  // Drop entries whose file is gone; sort for stable diffs.
  const files = Object.fromEntries(Object.entries(manifest.files)
    .filter(([path]) => existsSync(join(ROOT, path))).sort(([a], [b]) => a.localeCompare(b)));
  const header = 'Written by scripts/optimize-assets.mjs: sha256 of every shipped GLB after the lossless pipeline. Do not edit; run npm run assets:ensure.';
  writeFileSync(MANIFEST, JSON.stringify({ _comment: header, pipelineVersion: PIPELINE_VERSION, files }, null, 2) + '\n');
}

export function record(manifest, file, bytes) {
  if (isShipped(file)) manifest.files[key(file)] = sha256(bytes);
}

/** Shipped, unpinned GLBs whose bytes are not the optimizer's output. */
export function stale(files = listGlbs(), manifest = loadManifest()) {
  return files.map(file => resolve(file))
    .filter(file => isShipped(file) && !PINNED.has(file) && !isBuildInput(file) && existsSync(file))
    .filter(file => manifest.files[key(file)] !== sha256(readFileSync(file)));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const named = args.filter(arg => !arg.startsWith('--'));
  const bad = stale(named.length ? named : listGlbs());
  if (bad.length) {
    console.error(`${bad.length} GLB(s) have not been through the lossless pipeline:`);
    for (const file of bad) console.error('  ' + key(file));
    console.error('Fix: npm run assets:ensure   (optimizes exactly these files and records them)');
    process.exitCode = 1;
  } else if (!args.includes('--quiet')) {
    console.log('lossless manifest: every shipped GLB is optimized');
  }
}
