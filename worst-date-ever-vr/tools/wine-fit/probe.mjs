import { freePort } from '../game-qa/lib/harness.mjs';
import { launchChromium, openPage, serveDist, sleep } from '../perf/cdp-session.mjs';

const DIST = new URL('../../dist-probe/', import.meta.url).pathname;
const venue = process.argv[2] || 'bistro';
const httpPort = await freePort();
const cdpPort = await freePort();
const server = await serveDist(DIST, httpPort);
const browser = await launchChromium(cdpPort, { gpu: 'swiftshader', width: 1280, height: 720 });
try {
  const page = await openPage(cdpPort, `${server.url}?perf&venue=${venue}`, {
    onLog: text => { if (/^EXCEPTION /.test(text)) console.error(text.slice(0, 600)); }
  });
  await page.waitFor('document.readyState !== "loading"', 30000, 'page load');
  await page.waitFor('Boolean(window.__wde?.date?.active?.())', 180000, 'venue active');
  await page.waitFor('!window.__wde.date.starting()', 60000, 'date entry fade');
  await sleep(300);
  await page.evaluate('window.__wde.menu.close()');
  await page.evaluate('window.__wde.scene.pause()');
  const data = await page.evaluate(`(() => {
    const THREE = window.AFRAME.THREE;
    const stage = window.__wde.date.active();
    const table = stage.group.getObjectByName('Table props');
    const boxOf = node => {
      const box = new THREE.Box3();
      let has = false;
      node.updateWorldMatrix(true, true);
      node.traverse(mesh => {
        if (!mesh.isMesh || mesh.visible === false) return;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        if (mats.some(m => m && m.onBeforeCompile && m.onBeforeCompile.toString().includes('liquidCenter'))) return;
        if (!mesh.geometry) return;
        mesh.geometry.computeBoundingBox();
        const b = mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld);
        box.union(b); has = true;
      });
      return has ? { min: box.min.toArray().map(v=>+v.toFixed(4)), max: box.max.toArray().map(v=>+v.toFixed(4)) } : null;
    };
    const liquidOf = node => {
      const box = new THREE.Box3();
      let has = false;
      node.traverse(mesh => {
        if (!mesh.isMesh || mesh.visible === false) return;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        if (!mats.some(m => m && m.onBeforeCompile && m.onBeforeCompile.toString().includes('liquidCenter'))) return;
        mesh.geometry.computeBoundingBox();
        const b = mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld);
        box.union(b); has = true;
      });
      return has ? { min: box.min.toArray().map(v=>+v.toFixed(4)), max: box.max.toArray().map(v=>+v.toFixed(4)) } : null;
    };
    const out = [];
    for (const child of table.children) {
      out.push({ name: child.name, visible: child.visible, pos: child.position.toArray().map(v=>+v.toFixed(4)),
        visual: boxOf(child), liquid: liquidOf(child),
        children: child.children.map(c => ({ name: c.name, pos: c.position.toArray().map(v=>+v.toFixed(4)) })) });
    }
    return out;
  })()`);
  console.log(JSON.stringify(data, null, 1));
} finally {
  browser.close();
  server.close();
  await sleep(120);
}
