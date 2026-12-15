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
  const root = ${B}.root;
  const slots = ['map','normalMap','roughnessMap','metalnessMap','aoMap','emissiveMap','alphaMap','bumpMap','displacementMap','lightMap','envMap','specularMap','gradientMap'];
  const seen = new Set();
  const out = [];
  root.traverse(m => {
    if (!m.isMesh) return;
    const mat = m.material;
    if (Array.isArray(mat)) return;
    if (mat.vertexColors) return;
    if (!mat.isMeshStandardMaterial && !mat.isMeshBasicMaterial) return;
    if (mat.emissive && mat.emissive.getHex() !== 0) return;
    if (slots.some(s => mat[s])) return;
    const key = mat.type + ':' + mat.color.getHexString() + ':' + (mat.roughness||'') + ':' + (mat.metalness||'');
    if (seen.has(key)) return;
    seen.add(key);
    // report why this mesh might not be baked: ancestors + names
    const chain = [];
    for (let o = m; o && o !== root; o = o.parent) chain.push(o.name + '[' + o.type + ']');
    out.push({ key, mat: mat.name, color: mat.color.getHexString(), r: mat.roughness, m: mat.metalness,
      skinned: m.isSkinnedMesh, instanced: m.isInstancedMesh,
      morph: Object.keys(m.geometry?.morphAttributes||{}).length,
      hasColor: !!m.geometry?.attributes?.color,
      trans: mat.transparent, vis: mat.visible, dw: mat.depthWrite,
      chain: chain.slice(0,4).join(' < ') });
  });
  return out;
})()`;
try {
  await page.waitFor(`document.getElementById('loading')?.hidden === true && !!(${B})`, 240000, 'bedroom');
  await sleep(4000);
  const data = await page.evaluate(PROBE);
  for (const d of data) console.log(JSON.stringify(d));
} catch (e) { console.error(e.message); process.exitCode = 1; }
finally { await page.close(); browser.close(); server.close(); }
