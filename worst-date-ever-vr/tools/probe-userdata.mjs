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
  root.traverse(m => {
    if (!m.isMesh) return;
    const mat = m.material;
    if (Array.isArray(mat)) return;
    if (mat.name && mat.name.startsWith('Paint-')) {
      out.push({ name: mat.name, color: mat.color.getHexString(), hasUD: Object.keys(mat.userData||{}), ud: mat.userData });
    }
  });
  return out.slice(0, 15);
})()`;
try {
  await page.waitFor(`document.getElementById('loading')?.hidden === true && !!(${B})`, 240000, 'bedroom');
  await sleep(4000);
  const data = await page.evaluate(PROBE);
  for (const d of data) console.log(JSON.stringify(d));
} catch (e) { console.error(e.message); process.exitCode = 1; }
finally { await page.close(); browser.close(); server.close(); }
