#!/usr/bin/env node
// Diagnose the a4c2ac5 "Added geometry missing color" exception: list the
// geometry/material state of every fracture-piece mesh so we can see which
// palette (vertex-color) material shares a signature with a colourless one.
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
  const phys = bedroom.scenePhysics;
  const out = [];
  const slots = ['map','normalMap','roughnessMap','metalnessMap','aoMap','emissiveMap','alphaMap','bumpMap'];
  for (const prop of phys.props.values()) {
    const def = prop.def ?? {};
    if (!def.fractures) continue;
    for (const pattern of def.fractures) for (const f of pattern) {
      const piece = bedroom.node(f.id);
      if (!piece) continue;
      piece.traverse(m => {
        if (!m.isMesh) return;
        const mat = m.material;
        const g = m.geometry;
        out.push({
          prop: def.id, frag: f.id, mesh: m.name,
          matType: mat?.type, matName: mat?.name, vc: mat?.vertexColors,
          matColor: mat?.color?.getHexString?.(), r: mat?.roughness, m: mat?.metalness,
          tex: slots.filter(s => mat?.[s]).length,
          hasColor: !!g?.attributes?.color, colorCount: g?.attributes?.color?.count ?? 0,
          verts: g?.attributes?.position?.count ?? 0,
          geoUuid: g?.uuid?.slice(0,8)
        });
      });
    }
  }
  return out;
})()`;

try {
  await page.waitFor(`document.getElementById('loading')?.hidden === true && !!(${B})`, 240000, 'bedroom');
  await sleep(4000);
  const data = await page.evaluate(PROBE);
  console.log('fracture pieces inspected:', data.length);
  // Group by (material signature-ish): vc + matName
  const byMat = new Map();
  for (const d of data) {
    const key = [d.matType, d.vc, d.matColor, d.r, d.m, d.tex].join('|');
    if (!byMat.has(key)) byMat.set(key, []);
    byMat.get(key).push(d);
  }
  for (const [key, list] of byMat) {
    const hasColor = list.some(d => d.hasColor);
    const lacksColor = list.some(d => !d.hasColor);
    console.log(`\nMAT ${key}  (${list.length} meshes)  mixedColor=${hasColor && lacksColor}`);
    for (const d of list.slice(0, 6)) {
      console.log(`   ${d.prop}/${d.frag}/${d.mesh} vc=${d.vc} hasColor=${d.hasColor} n=${d.colorCount} verts=${d.verts} geo=${d.geoUuid} mat=${d.matName}`);
    }
  }
} catch (e) {
  console.error('probe error:', e.message);
  process.exitCode = 1;
} finally {
  await page.close(); browser.close(); server.close();
}
