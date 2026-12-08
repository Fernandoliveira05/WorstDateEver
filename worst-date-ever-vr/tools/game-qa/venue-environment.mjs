import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { freePort } from './lib/harness.mjs';
import { launchChromium, openPage, serveDist } from '../perf/cdp-session.mjs';
import { venueNpcRoutes } from '../../src/date/npc-traffic.mjs';

const views = {
  bistro: [
    ['room', [-3.9, 1.65, 5.4], [0, 1.9, -3]],
    ['east', [2.2, 1.6, -4.7], [4.7, 1.3, 5.5]],
    ['fan', [-1.75, 2.15, 3], [-1.2, 2.95, 1.56]]
  ],
  picnic: [
    ['path', [-1.5, 1.8, -.2], [-6.5, 1, -3.2]],
    ['blanket', [1.85, 1.53, 2.15], [0, .3, -.6]]
  ]
};

function renderShot(scene, eye, at) {
  const camera = new AFRAME.THREE.PerspectiveCamera(61, scene.canvas.width / scene.canvas.height, .05, 250);
  camera.position.fromArray(eye);
  camera.lookAt(...at);
  camera.updateMatrixWorld();
  const hidden = [];
  scene.object3D.traverseVisible(node => {
    const cameraCaption = node.parent === scene.camera.parent && node.material?.depthTest === false;
    if (node.name !== 'Menu 3D' && node.renderOrder < 10000 && !cameraCaption) return;
    hidden.push(node);
    node.visible = false;
  });
  try {
    scene.renderer.render(scene.object3D, camera);
    return scene.canvas.toDataURL('image/png').split(',')[1];
  } finally {
    for (const node of hidden) node.visible = true;
  }
}

function sceneChecks(venue, parkEndpoint) {
  const stage = window.__wde.date.active();
  const T = AFRAME.THREE;
  const check = (pass, message) => { if (!pass) throw new Error(message); };
  if (venue === 'picnic') {
    const handle = stage.group.getObjectByName('venue-door-handle');
    const ghostDoor = stage.npcPhysics.world.bodies.some(body =>
      body.userData?.interactionId?.startsWith('venue-door'));
    check(!handle && !ghostDoor && !stage.mechanisms.doors.size, 'Park still contains a room door');
    const view = window.__wde.date.getView();
    // Inject the choice window to exercise the marker at a deterministic time.
    stage.tick(.1, { ...view, qte: null, beat: { definition: { id: 'bathroom_mishap' },
      phase: 'choice_window', at: view.time - .4, closesAt: view.time + 3, presentation: {} } });
    const marker = stage.group.getObjectByName('Venue event marker');
    check(marker.visible && marker.position.x === parkEndpoint[0] && marker.position.z === parkEndpoint[2],
      'Park lost the restroom beat target');
  } else if (venue === 'bistro') {
    const fan = stage.group.getObjectByName('Ventilador_1_Pas');
    const center = fan.getWorldPosition(new T.Vector3());
    const before = fan.rotation.y;
    window.__wde.date.tick(1 / 10);
    check(fan.rotation.y !== before, 'Bistro fan did not spin');
    check(fan.getWorldPosition(new T.Vector3()).distanceTo(center) < 1e-6, 'Bistro fan axis moved');
    check(stage.mechanisms.get('venue-door-restroom')?.object.position.x < 4.95, 'Bistro door is behind the east wall');
  }
}

function menuChecks(venue, shot) {
  const wde = window.__wde;
  const { date, scene } = wde;
  const stage = date.active();
  const T = AFRAME.THREE;
  const check = (pass, message) => { if (!pass) throw new Error(message); };
  const tick = n => { for (let i = 0; i < n; i++) date.tick(1 / 72); };
  const hinge = stage.group.getObjectByName('Menu cover hinge');
  const book = hinge.parent;
  const page = book.getObjectByName('Menu left page');
  if (venue === 'picnic')
    check(Math.hypot(book.position.x - stage.player.x, book.position.z - stage.player.z) < .6,
      'Park menu is beyond the player cushion');
  if (venue === 'bistro') {
    const desktopRay = new T.Raycaster(book.position.clone().add(new T.Vector3(0, .5, 0)),
      new T.Vector3(0, -1, 0));
    check(stage.press('mouse', desktopRay, new T.Quaternion(), null, false) &&
      stage.observe().menu.held, 'Desktop menu ray missed the cover');
    tick(60);
    check(page.visible && stage.menuHands(), 'Desktop menu did not open for reading');
    stage.release('mouse', false);
    tick(60);
    check(!page.visible && !stage.observe().menu.held, 'Desktop menu did not close and return');
  }
  const session = new EventTarget();
  session.inputSources = [];
  const oldSession = scene.xrSession;
  scene.xrSession = session;
  scene.emit('enter-vr');
  try {
    const ray = new T.Raycaster();
    ray.set(book.position.clone().add(new T.Vector3(0, .5, 0)), new T.Vector3(0, -1, 0));
    const orientation = new T.Quaternion();
    const originalBook = book.position.clone();
    const returnRotation = book.quaternion.clone();
    const touch = originalBook.clone().add(new T.Vector3(.07, 0, 0));
    const controller = venue === 'bistro' || venue === 'bar';
    const id = controller ? 'controller-right' : 'left';
    const grabbed = controller ? stage.press(id, ray, orientation, touch, true) : stage.grabNear(id, touch, orientation);
    check(grabbed && stage.observe().menu.held, 'Menu grab failed');
    check(!stage.menuHands(), 'VR replaced the real hands');
    const eye = originalBook.clone().add(new T.Vector3(0, .65, .69));
    const forward = new T.Vector3(0, 0, -1);
    scene.camera.parent.worldToLocal(scene.camera.position.copy(eye));
    const worldCameraRotation = scene.camera.parent.getWorldQuaternion(new T.Quaternion()).invert();
    scene.camera.quaternion.copy(worldCameraRotation);
    scene.camera.updateWorldMatrix(true, false);
    tick(12);
    check(hinge.rotation.z < -3 && !page.visible, 'Menu opened before the player lifted it');
    const read = eye.clone().addScaledVector(forward, .45).add(new T.Vector3(.07, -.24, 0));
    orientation.setFromAxisAngle(new T.Vector3(1, 0, 0), .86).multiply(returnRotation.clone().invert());
    stage.move(id, ray, orientation, read);
    tick(55);
    check(Math.abs(hinge.rotation.z) < .1 && page.visible, 'Lifted menu did not open');
    check(book.position.distanceTo(read) < .10, 'Menu left the hand when opening');
    const startPage = stage.observe().menu.page;
    for (let i = 1; i <= 9; i++) {
      stage.move(id, ray, orientation, read.clone().add(new T.Vector3(-.02 * i, 0, 0)));
      tick(1);
    }
    check(stage.observe().menu.page !== startPage, 'Open menu did not turn a page on swipe');
    const center = book.localToWorld(new T.Vector3(-.105, 0, 0));
    const image = shot(scene, eye.toArray(), center.toArray());

    stage.move(id, ray, new T.Quaternion(), touch);
    tick(55);
    check(hinge.rotation.z < -3 && !page.visible, 'Lowering the menu did not close it');
    stage.move(id, ray, orientation, read);
    tick(55);
    check(page.visible, 'The menu did not reopen');
    stage.release(id, false);
    tick(40);
    check(!stage.observe().menu.held && !page.visible, 'Releasing the open menu did not close and drop it');
    return image;
  } finally {
    scene.xrSession = oldSession;
    scene.emit('exit-vr');
  }
}

export async function captureVenueEnvironment(dist, outDir, { baseline = false, venues } = {}) {
  await mkdir(outDir, { recursive: true });
  const server = await serveDist(dist, 0);
  let browser, page;
  try {
    browser = await launchChromium(await freePort(), { gpu: 'swiftshader', width: 1000, height: 700 });
    for (const venue of venues ?? (baseline ? ['bistro', 'picnic'] : ['bistro', 'picnic', 'sushi', 'bar'])) {
      page = await openPage(browser.cdpPort, server.url + '?perf&venue=' + venue);
      await page.waitFor("document.getElementById('loading')?.hidden && !!window.__wde?.date?.active() && !window.__wde.date.starting()",
        150000, venue);
      for (const [label, eye, at] of views[venue] ?? []) {
        const png = await page.evaluate(`(${renderShot})(window.__wde.scene, ${JSON.stringify(eye)}, ${JSON.stringify(at)})`);
        await writeFile(resolve(outDir, venue + '-' + label + '.png'), Buffer.from(png, 'base64'));
      }
      if (!baseline) {
        await page.evaluate(`(${sceneChecks})(${JSON.stringify(venue)}, ${JSON.stringify(venueNpcRoutes(true).restroom.at(-1))})`);
        const png = await page.evaluate(`(${menuChecks})(${JSON.stringify(venue)}, ${renderShot})`);
        await writeFile(resolve(outDir, venue + '-menu.png'), Buffer.from(png, 'base64'));
        assert.deepEqual(page.logs.filter(line => line.startsWith('EXCEPTION ')), []);
      }
      console.log(venue, baseline ? 'captured' : 'passed');
      await page.close();
      page = null;
    }
  } finally {
    try { await page?.close(); }
    finally { browser?.close(); server.close(); }
  }
}
