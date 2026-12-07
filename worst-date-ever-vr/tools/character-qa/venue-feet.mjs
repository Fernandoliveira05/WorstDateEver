#!/usr/bin/env node
// Runtime foot-grounding probe for the venue NPCs (built game, headless).
//   node tools/character-qa/venue-feet.mjs <dist> <out-dir> [venue=picnic] [feet|body]
// Ticks the date, then for every visible venue actor reports the lowest
// skinned vertex (world y), the ground height under it (raycast against the
// venue floor) and the gap, and saves a close-up of the feet of each walker.
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { launchChromium, openPage, serveDist } from '../perf/cdp-session.mjs';

const [dist = 'dist-characters', outDir = '/tmp/wde-feet', venue = 'picnic', framing = 'feet'] = process.argv.slice(2);

function probe(steps, render, framing) {
  const T = AFRAME.THREE;
  const { date, scene } = window.__wde;
  for (let i = 0; i < steps; i++) date.tick(1 / 30);
  const stage = date.active();
  const ground = [];
  scene.object3D.traverse(node => {
    if (node.isMesh && /^(ParkStatic|.*[Ff]loor.*|.*[Cc]hão.*)$/.test(node.name)) ground.push(node);
  });
  const ray = new T.Raycaster();
  const rows = [];
  const images = [];
  stage.group.traverse(node => {
    if (!/^(Venue actor \d+|Event visitor for .*)$/.test(node.name) || !node.visible) return;
    node.updateWorldMatrix(true, true);
    const box = new T.Box3().setFromObject(node, true);
    const centre = box.getCenter(new T.Vector3());
    ray.set(new T.Vector3(centre.x, 3, centre.z), new T.Vector3(0, -1, 0));
    const hit = ray.intersectObjects(ground, false).find(item => item.point.y < .5);
    const groundY = hit ? hit.point.y : 0;
    const row = { name: node.name, x: +centre.x.toFixed(2), z: +centre.z.toFixed(2), actorY: +node.position.y.toFixed(3),
      feetY: +box.min.y.toFixed(3), groundY: +groundY.toFixed(3), gap: +(box.min.y - groundY).toFixed(3),
      height: +(box.max.y - box.min.y).toFixed(3) };
    rows.push(row);
    if (render) {
      const camera = new T.PerspectiveCamera(35, scene.canvas.width / scene.canvas.height, .05, 60);
      const side = new T.Vector3(1, 0, 0).applyQuaternion(node.getWorldQuaternion(new T.Quaternion()));
      const body = framing === 'body';
      camera.position.set(centre.x, groundY + (body ? 1.0 : .35), centre.z).addScaledVector(side, body ? 3.6 : 2.2);
      camera.lookAt(centre.x, groundY + (body ? .8 : .3), centre.z);
      camera.updateMatrixWorld();
      scene.renderer.render(scene.object3D, camera);
      images.push([node.name, scene.canvas.toDataURL('image/png').split(',')[1]]);
    }
  });
  return { rows, images };
}

await mkdir(outDir, { recursive: true });
const server = await serveDist(dist, 0);
const browser = await launchChromium(9500 + Math.floor(Math.random() * 90), { gpu: 'swiftshader', width: 900, height: 600 });
try {
  const page = await openPage(browser.cdpPort, server.url + '?perf&venue=' + venue);
  await page.waitFor("document.getElementById('loading')?.hidden && !!window.__wde?.date?.active() && !window.__wde.date.starting()",
    180000, venue);
  const all = [];
  for (const [index, steps] of [30, 45, 45, 60].entries()) {
    const { rows, images } = await page.evaluate(`(${probe})(${steps}, ${index === 1}, ${JSON.stringify(framing)})`);
    for (const row of rows) all.push({ sample: index, ...row });
    for (const [name, png] of images)
      await writeFile(resolve(outDir, `${venue}-${name.replace(/\W+/g, '-')}.png`), Buffer.from(png, 'base64'));
  }
  console.table(all);
  await writeFile(resolve(outDir, `${venue}-feet.json`), JSON.stringify(all, null, 2));
  const exceptions = page.logs.filter(line => line.startsWith('EXCEPTION '));
  if (exceptions.length) console.log(exceptions.slice(0, 5).join('\n'));
  await page.close();
} finally {
  browser.close();
  server.close();
}
