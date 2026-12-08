#!/usr/bin/env node
// Player-eye close-up of the bistro's wine bottle and glass for A/B evidence.
//   node tools/wine-fit/table-eye.mjs <dist> <out.png>
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { freePort } from '../game-qa/lib/harness.mjs';
import { launchChromium, openPage, serveDist, sleep } from '../perf/cdp-session.mjs';

const dist = resolve(process.argv[2] || 'dist-probe');
const out = resolve(process.argv[3] || '/tmp/bistro-wine-eye.png');
const server = await serveDist(dist, 0);
const browser = await launchChromium(await freePort(), { gpu: 'swiftshader', width: 1280, height: 720 });
try {
  const page = await openPage(browser.cdpPort, server.url + '?perf&venue=bistro');
  await page.waitFor("document.getElementById('loading')?.hidden && !!window.__wde?.date?.active() && !window.__wde.date.starting()",
    180000, 'bistro');
  await sleep(400);
  await page.evaluate('window.__wde.menu.close()');
  await page.evaluate('window.__wde.scene.pause()');
  const png = await page.evaluate(`(() => {
    const THREE = AFRAME.THREE;
    const scene = window.__wde.scene;
    const stage = window.__wde.date.active();
    const table = stage.group.getObjectByName('Table props');
    const bottle = table.children.find(child => child.name === 'cantina-wine-bottle');
    const glass = table.children.find(child => child.name === 'cantina-wine-glass');
    const box = new THREE.Box3();
    for (const node of [bottle, glass]) if (node) box.expandByObject(node);
    const target = box.getCenter(new THREE.Vector3());
    const eye = target.clone().add(new THREE.Vector3(.32, .34, .72));
    const camera = new THREE.PerspectiveCamera(50, scene.canvas.width / scene.canvas.height, .02, 20);
    camera.position.copy(eye);
    camera.lookAt(target);
    camera.updateMatrixWorld();
    const hidden = [];
    scene.object3D.traverseVisible(node => {
      const caption = node.parent === scene.camera.parent && node.material?.depthTest === false;
      if (node.name !== 'Menu 3D' && node.renderOrder < 10000 && !caption) return;
      hidden.push(node);
      node.visible = false;
    });
    try {
      scene.renderer.render(scene.object3D, camera);
      return scene.canvas.toDataURL('image/png').split(',')[1];
    } finally {
      for (const node of hidden) node.visible = true;
    }
  })()`);
  await writeFile(out, Buffer.from(png, 'base64'));
  console.log(out);
} finally {
  browser.close();
  server.close();
  await sleep(100);
}
