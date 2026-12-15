#!/usr/bin/env node
// Dump the prop-batch and material landscape of the bedroom for atlas planning.
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serveDist, launchChromium, openPage, sleep } from './perf/cdp-session.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const dist = resolve(root, process.argv[2] || 'dist');

const server = await serveDist(dist, 0);
const browser = await launchChromium(9900 + Math.floor(Math.random() * 60), { gpu: 'gl' });
const page = await openPage(browser.cdpPort, server.url + '?perf', { onLog() {} });
const B = `document.querySelector('a-scene')?.components['wde-bedroom']?.bedroom`;

const PROBE = `(() => {
  const bedroom = ${B};
  const root = bedroom.root;
  const THREE = window.__wde.THREE ?? window.THREE;
  const out = { batches: [], groups: {} };
  const slots = ['map','normalMap','roughnessMap','metalnessMap','aoMap','emissiveMap','alphaMap','bumpMap'];
  const matInfo = m => {
    if (!m) return null;
    return {
      type: m.type, name: m.name || '', color: m.color?.getHexString?.() ?? '',
      roughness: m.roughness, metalness: m.metalness, transparent: m.transparent,
      vertexColors: m.vertexColors, emissive: m.emissive?.getHexString?.() ?? '',
      side: m.side, custom: Object.hasOwn(m,'onBeforeCompile')||Object.hasOwn(m,'customProgramCacheKey'),
      textures: slots.filter(s => m[s]).map(s => s + ':' + (m[s].name || m[s].uuid.slice(0,6)))
    };
  };
  root.traverse(o => {
    if (o.isBatchedMesh) {
      out.batches.push({ name: o.name, instances: o.instanceCount ?? o._instances?.length ?? 0, mat: matInfo(o.material) });
    }
  });
  for (const gname of ['Loose props','Objetos do guia do quarto','Clothing and bedding','Phone and preparation','Window and mirror']) {
    const g = root.getObjectByName(gname);
    if (!g) { out.groups[gname] = null; continue; }
    const list = [];
    g.traverse(o => {
      if (!o.isMesh || o.isSkinnedMesh) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) list.push({ mesh: o.name, mat: matInfo(m) });
    });
    out.groups[gname] = list;
  }
  return out;
})()`;

try {
  await page.waitFor(`document.getElementById('loading')?.hidden === true && !!(${B})`, 240000, 'bedroom');
  await sleep(4000);
  const data = await page.evaluate(PROBE);
  console.log('=== BatchedMesh instances ===');
  const byMat = new Map();
  for (const b of data.batches) {
    const key = JSON.stringify(b.mat);
    byMat.set(key, (byMat.get(key) || 0) + b.instances);
  }
  console.log('batches:', data.batches.length);
  for (const b of data.batches.sort((a, b) => b.instances - a.instances)) {
    console.log(`  ${String(b.instances).padStart(4)} inst  ${b.name}  ${JSON.stringify(b.mat)}`);
  }
  console.log('\n=== group material breakdown ===');
  for (const [gname, list] of Object.entries(data.groups)) {
    console.log('\n## ' + gname, list ? '(' + list.length + ' meshes)' : '(missing)');
    if (!list) continue;
    const counts = new Map();
    for (const item of list) {
      const key = JSON.stringify(item.mat);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    for (const [key, n] of [...counts].sort((a, b) => b[1] - a[1])) {
      console.log(`  ${String(n).padStart(4)}x  ${key}`);
    }
  }
} catch (e) {
  console.error('probe error:', e.message);
  process.exitCode = 1;
} finally {
  await page.close(); browser.close(); server.close();
}
