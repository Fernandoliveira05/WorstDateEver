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
  const seen = new Set();
  const out = [];
  root.traverse(m => {
    if (!m.isMesh) return;
    const mat = m.material; if (Array.isArray(mat)) return;
    if (!mat.name || !mat.name.startsWith('Prop palette')) return;
    if (seen.has(mat.uuid)) return;
    seen.add(mat.uuid);
    out.push({ name: mat.name, hex: mat.color.getHexString(), rgb: [mat.color.r.toFixed(3),mat.color.g.toFixed(3),mat.color.b.toFixed(3)], vc: mat.vertexColors });
  });
  return out;
})()`;
try {
  await page.waitFor(`document.getElementById('loading')?.hidden === true && !!(${B})`, 240000, 'bedroom');
  await sleep(4000);
  for (const d of await page.evaluate(PROBE)) console.log(JSON.stringify(d));
} catch (e) { console.error(e.message); process.exitCode = 1; }
finally { await page.close(); browser.close(); server.close(); }
