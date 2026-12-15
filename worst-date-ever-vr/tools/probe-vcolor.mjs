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
  const out = [];
  const targets = ['Paint-668F4A','Paint-AB824A','Exterior-EBC2A6','Horizon-Mountain-576973','Paint-D2CBAC'];
  const byName = new Map();
  root.traverse(m => {
    if (!m.isMesh) return;
    const mat = m.material; if (Array.isArray(mat)) return;
    if (!targets.includes(mat.name)) return;
    const g = m.geometry;
    const c = g.attributes.color;
    if (!c) return;
    const n = c.count; 
    let min = [9,9,9], max=[-9,-9,-9];
    for (let i=0;i<n;i++){ for(let k=0;k<3;k++){ const v=c.getX?c.getX(i):0; } }
    // sample first 3 vertices
    const first = [c.getX(0),c.getY(0),c.getZ(0)].map(v=>v.toFixed(3));
    const mid = [c.getX(Math.floor(n/2)),c.getY(Math.floor(n/2)),c.getZ(Math.floor(n/2))].map(v=>v.toFixed(3));
    const last = [c.getX(n-1),c.getY(n-1),c.getZ(n-1)].map(v=>v.toFixed(3));
    const matrgb = [mat.color.r,mat.color.g,mat.color.b].map(v=>v.toFixed(3));
    out.push({ mat: mat.name, n, normalized: c.normalized, itemSize: c.itemSize, matColor: matrgb, v0:first, vmid:mid, vlast:last, vertexColors: mat.vertexColors });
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
