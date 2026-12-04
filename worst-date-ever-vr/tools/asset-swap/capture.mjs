#!/usr/bin/env node
// Camera-matched venue captures for the asset swap (docs/evidence/asset-swap).
//
//   npx vite build --outDir /tmp/wde-dist
//   node tools/asset-swap/capture.mjs --dist /tmp/wde-dist --venue rafa --out /tmp/shots
//
// For each date it opens the production build headless, starts the date, hides
// the HUD/DOM overlays and renders from fixed venue-local cameras (the same
// position, direction and field of view as the Blender cameras that produced
// the lighting targets), then one close-up per character in the venue.
//
// Options: --dist <dir> (default dist/), --venue rafa,luiza,bia,caio,
//          --out <dir>, --wait <s> seconds of date time before the shots (8),
//          --gpu gl|vulkan|swiftshader, --no-closeups.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serveDist, launchChromium, openPage, sleep } from '../perf/cdp-session.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : fallback;
};
const dist = resolve(root, option('--dist', 'dist'));
const venues = option('--venue', 'rafa,luiza,bia,caio').split(',').filter(Boolean);
const out = resolve(option('--out', 'docs/evidence/asset-swap/captures'));
const waitSeconds = Number(option('--wait', 8));
const gpu = option('--gpu', 'gl');
const closeups = !args.includes('--no-closeups');
// --cameras '<json array>' replaces the venue cameras (for framing iterations).
const cameraOverride = option('--cameras', null);
const picks = JSON.parse(option('--pick', '[]'));
const [width, height] = [1600, 900];

// Venue-local cameras: position, yaw (rad, 0 looks toward -Z), pitch (rad),
// horizontal field of view (deg). The first one of each venue reproduces the
// Blender camera of its lighting target (18 mm on a 36 mm sensor = 90°).
const CAMERAS = {
  rafa: [
    { name: 'sushi-japones', position: [0, 1.2, .48], yaw: 0, pitch: -.1745, hfov: 90 },
    { name: 'sushi-room-wide', position: [3.9, 2.2, 1.4], yaw: .55, pitch: -.32, hfov: 90 }
  ],
  // The street-level target is Isa's 04_deck_mesas render (from the far end
  // of the deck, looking back); the date's own seat is Camera_Jogador.
  luiza: [
    { name: 'bar-boteco-street-level', position: [.6, 1.6, -11.0], yaw: 2.79, pitch: -.1, hfov: 90 },
    { name: 'bar-boteco-da-esquina', position: [8, 9, -20], yaw: 2.3, pitch: -.5, hfov: 70 },
    { name: 'bar-player-seat', position: [0, 1.15, .48], yaw: -.175, pitch: -.14, hfov: 90 }
  ],
  bia: [{ name: 'bistro-player', position: [-4.0, 1.24, 2.4], yaw: 0, pitch: -.12, hfov: 90 }],
  caio: [{ name: 'park-player', position: [0, .96, 1.2], yaw: 0, pitch: -.12, hfov: 90 }]
};

const HANDOFF = matchId => JSON.stringify({ schemaVersion: 1, phase: 'exit', avatarGender: 'male',
  preference: 'all', matchId, substance: 'none' });

const SETUP = `(() => {
  const sceneEl = document.querySelector('a-scene');
  const THREE = window.AFRAME.THREE;
  const renderer = sceneEl.renderer;
  const style = document.createElement('style');
  style.textContent = 'body > *:not(a-scene), .a-enter-vr, .a-orientation-modal, #loading { display: none !important; }';
  document.head.appendChild(style);
  const camera = new THREE.PerspectiveCamera(60, ${width} / ${height}, .03, 600);
  camera.rotation.order = 'YXZ';
  const render = renderer.render.bind(renderer);
  // The game re-shows its HUD every frame, so the HUD roots are hidden
  // around each render call instead of once.
  const hudRoots = () => {
    const date = sceneEl.components['wde-bedroom'].bedroom.date.active();
    return [sceneEl.object3D.getObjectByName('Menu 3D'), sceneEl.object3D.getObjectByName('Avatar do jogador'),
      date?.group.getObjectByName('Conversation and feedback'),
      ...sceneEl.camera.parent.children.filter(child => child !== sceneEl.camera)].filter(Boolean);
  };
  renderer.render = (scene, view) => {
    if (!window.__shot.active) return render(scene, view);
    const roots = hudRoots();
    const visible = roots.map(root => root.visible);
    roots.forEach(root => { root.visible = false; });
    render(scene, camera);
    roots.forEach((root, index) => { root.visible = visible[index]; });
  };
  window.__shot = { active: false, camera,
    hud() {},
    // Name the first mesh under a screen pixel (debugging what a shot shows).
    pick(x, y) {
      const date = sceneEl.components['wde-bedroom'].bedroom.date.active();
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(x / ${width} * 2 - 1, 1 - y / ${height} * 2), camera);
      const hit = ray.intersectObject(date.group, true).find(item => item.object.visible);
      if (!hit) return null;
      const path = [];
      for (let node = hit.object; node && node !== date.group; node = node.parent) path.push(node.name || node.type);
      const material = Array.isArray(hit.object.material) ? hit.object.material[0] : hit.object.material;
      return { path: path.reverse().join('/'), material: material?.name, point: hit.point.toArray().map(v => +v.toFixed(2)), face: hit.faceIndex };
    },
    place(spec) {
      const date = sceneEl.components['wde-bedroom'].bedroom.date.active();
      const group = date.group;
      group.updateWorldMatrix(true, true);
      camera.position.fromArray(spec.position).applyMatrix4(group.matrixWorld);
      const yaw = new THREE.Euler().setFromRotationMatrix(group.matrixWorld, 'YXZ').y;
      camera.rotation.set(spec.pitch, yaw + spec.yaw, 0, 'YXZ');
      const vertical = 2 * Math.atan(Math.tan(spec.hfov * Math.PI / 360) * ${height} / ${width});
      camera.fov = vertical * 180 / Math.PI;
      camera.aspect = ${width} / ${height};
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
      this.hud(false);
      this.active = true;
    },
    actors() {
      const date = sceneEl.components['wde-bedroom'].bedroom.date.active();
      const found = [];
      date.group.traverse(node => {
        if (/^Venue actor \\d+$/.test(node.name) || node.name === 'Park Dalmatian') found.push(node);
      });
      return found.map((node, index) => [node, index]).filter(([node]) => node.visible).map(([node, index]) => {
        const box = new THREE.Box3().setFromObject(node);
        return { index, name: node.name, min: box.min.toArray(), max: box.max.toArray(),
          character: (() => { let name = ''; node.traverse(child => { if (child.isSkinnedMesh && !name) name = child.name; }); return name; })() };
      });
    },
    // Camera around the character's Head bone (or the dog's body centre).
    // view 0 looks at the actor's +Z side, 1 its +X side, 2 -Z, 3 -X.
    closeup(index, view = 0) {
      const date = sceneEl.components['wde-bedroom'].bedroom.date.active();
      const nodes = [];
      date.group.traverse(node => {
        if (/^Venue actor \\d+$/.test(node.name) || node.name === 'Park Dalmatian') nodes.push(node);
      });
      const node = nodes[index];
      if (!node) return null;
      node.updateWorldMatrix(true, true);
      let head = null;
      node.traverse(child => { if (!head && child.isBone && /^head$/i.test(child.name.replace(/[^a-z]/gi, ''))) head = child; });
      const box = new THREE.Box3().setFromObject(node);
      const focus = head ? head.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, .06, 0)) :
        box.getCenter(new THREE.Vector3());
      const yaw = new THREE.Euler().setFromQuaternion(node.getWorldQuaternion(new THREE.Quaternion()), 'YXZ').y;
      const angle = yaw + view * Math.PI / 2;
      const distance = head ? .95 : 1.6;
      camera.position.set(focus.x + Math.sin(angle) * distance, focus.y + .08, focus.z + Math.cos(angle) * distance);
      camera.fov = head ? 38 : 45;
      camera.aspect = ${width} / ${height};
      camera.updateProjectionMatrix();
      camera.lookAt(focus.x, focus.y - (head ? .18 : 0), focus.z);
      camera.updateMatrixWorld(true);
      this.hud(false);
      this.active = true;
      return node.name;
    }
  };
  return true;
})()`;

mkdirSync(out, { recursive: true });
const server = await serveDist(dist, 0);
const cdpPort = 9400 + Math.floor(Math.random() * 400);
const browser = await launchChromium(cdpPort, { width, height, gpu });
const page = await openPage(cdpPort, server.url + '?perf', {
  onLog: text => { if (/EXCEPTION|Uncaught/.test(text)) console.log('  page:', text.slice(0, 400)); }
});
const B = `document.querySelector('a-scene')?.components['wde-bedroom']?.bedroom`;
const save = async name => {
  await sleep(600);
  const file = join(out, name + '.png');
  writeFileSync(file, await page.screenshot());
  console.log(file);
};
try {
  await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await page.waitFor(`document.getElementById('loading')?.hidden === true && !!(${B})`, 240000, 'the bedroom');
  await page.evaluate(SETUP);
  for (const venue of venues) {
    await page.evaluate(`(${B}).date.start(${HANDOFF(venue)}), true`);
    await page.waitFor(`!!(${B}).date.active() && !(${B}).date.starting()`, 180000, `the ${venue} date`);
    await sleep(waitSeconds * 1000);
    for (const spec of cameraOverride ? JSON.parse(cameraOverride) : CAMERAS[venue] ?? []) {
      await page.evaluate(`window.__shot.place(${JSON.stringify(spec)})`);
      await save(spec.name);
      for (const [x, y] of picks) console.log(spec.name, x, y, JSON.stringify(await page.evaluate(`window.__shot.pick(${x}, ${y})`)));
    }
    if (closeups) {
      const actors = await page.evaluate('window.__shot.actors()');
      writeFileSync(join(out, venue + '-actors.json'), JSON.stringify(actors, null, 2));
      for (const actor of actors) {
        const label = (actor.character || actor.name).replace(/ merged$/, '').replace(/[^a-z0-9]+/gi, '-').toLowerCase();
        for (const view of [0, 1, 2, 3]) {
          await page.evaluate(`window.__shot.closeup(${actor.index}, ${view})`);
          await save(`${venue}-closeup-${actor.index}-${label}-v${view}`);
        }
      }
    }
    await page.evaluate('window.__shot.active = false, window.__shot.hud(true), true');
    await page.evaluate(`(${B}).date.restart(), true`);
    await page.waitFor(`!(${B}).date.active() && !(${B}).date.starting()`, 60000, 'the bedroom');
    await sleep(1000);
  }
} finally {
  const exceptions = page.logs.filter(line => line.startsWith('EXCEPTION'));
  if (exceptions.length) console.log(`page exceptions: ${exceptions.length}\n` + exceptions.slice(0, 5).join('\n'));
  await page.close();
  browser.close();
  server.close();
}
