#!/usr/bin/env node
// Capture one held-in-hand studio screenshot per drawer/wardrobe object listed
// in docs/pietra-bedroom/AUDIT-DRAWERS.md §3 into
// docs/pietra-bedroom/evidence/grips/. Uses the same Vite dev page and
// Chromium CDP plumbing as the existing hand-QA captures; the screenshot is a
// neutral studio render of the real runtime prop geometry and the real posed
// avatar hand mesh (not a mock-up).
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { connect } from 'node:net';
import { launchChromium, openPage, sleep } from '../perf/cdp-session.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const out = resolve(root, 'docs/pietra-bedroom/evidence/grips');
const port = Number(process.env.WDE_QA_PORT ?? 4190);
const server = spawn(process.execPath, ['tools/hand-qa/serve.mjs'], {
  cwd: root, env: { ...process.env, WDE_QA_PORT: String(port) }, stdio: 'ignore'
});
const portOpen = () => new Promise(done => {
  const socket = connect({ host: '127.0.0.1', port });
  socket.once('connect', () => { socket.destroy(); done(true); });
  socket.once('error', () => done(false));
});
let ready = false;
for (let i = 0; i < 600 && !ready; i++) {
  ready = await portOpen();
  if (!ready) await sleep(250);
}
if (!ready) { server.kill('SIGKILL'); throw new Error('hand-QA dev server did not start'); }
await sleep(1500);

const targets = [
  ['wde_47', 'edge-0'], ['wde_48', 'edge-0', 'wde_47'], ['wde_49', 'edge-1', 'wde_47'],
  ['wde_53', 'knob'], ['wde_55', 'side-0'],
  ...Array.from({ length: 20 }, (_, i) => ['wde_' + (57 + i), 'sphere-4']),
  ['wde_140', 'edge-0'], ['wde_141', 'edge-0', 'wde_140'], ['wde_142', 'edge-1', 'wde_140'],
  ['wde_143', 'edge-0'], ['wde_144', 'edge-0', 'wde_143'], ['wde_145', 'edge-1', 'wde_143'],
  ['wde_146', 'edge-0'], ['wde_147', 'edge-0', 'wde_146'], ['wde_148', 'edge-1', 'wde_146'],
  ['wde_150', 'side-0'],
  ['wardrobe-shirt-1', 'edge-0'], ['wardrobe-shirt-2', 'edge-0'], ['wardrobe-shirt-3', 'edge-0'],
  ['wardrobe-hanging-shirt-1', 'hanger'], ['wardrobe-hanging-shirt-2', 'hanger'], ['wardrobe-hanging-shirt-3', 'hanger'],
  ['wardrobe-shoe-box', 'edge-0'], ['wardrobe-hat', 'edge-0'], ['wardrobe-scarf', 'edge-0'],
  ['wardrobe-storage-box-1', 'edge-0'], ['wardrobe-storage-box-2', 'edge-0']
];

const browser = await launchChromium(9444 + Math.floor(Math.random() * 200), { gpu: 'swiftshader' });
let page;
try {
  page = await openPage(browser.cdpPort, `http://127.0.0.1:${port}/?assetQA=bedroom-folded-shirt`, {
    onLog(message) { if (!message.startsWith('[vite]')) console.error('PAGE', message.slice(0, 300)); }
  });
  await page.waitFor(`document.getElementById('loading')?.hidden === true && !!document.querySelector('a-scene')?.components?.['wde-bedroom']?.bedroom`, 180000, 'bedroom');
  await page.evaluate(`(async () => {
    const T = AFRAME.THREE;
    const sceneEl = document.querySelector('a-scene');
    const game = sceneEl.components['wde-bedroom'].bedroom;
    const physics = game.scenePhysics;
    const { authoredGrip, palmSign, heldGripPose } = await import('/src/grip-pose.mjs');
    await game.avatar.ready;
    game.menu?.close?.();
    game.avatar.setImmersive(true);
    sceneEl.pause();
    sceneEl.renderer.setAnimationLoop(null);

    const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(584, 464);
    renderer.toneMapping = T.ACESFilmicToneMapping;
    const studio = new T.Scene();
    studio.background = new T.Color(0x35273a);
    studio.add(new T.HemisphereLight(0xffead5, 0x9a8ea3, 2.3));
    const lamp = new T.DirectionalLight(0xffe4c7, 2.4);
    studio.add(lamp);
    const camera = new T.PerspectiveCamera(34, 584 / 464, .01, 20);
    const temp = new T.Vector3();

    function snapshot(source, nameFilter = null) {
      const pieces = [];
      source.updateWorldMatrix(true, true);
      source.traverse(child => {
        if (!child.isMesh || !child.geometry?.attributes?.position) return;
        if (nameFilter && child.name !== nameFilter) return;
        const geometry = child.geometry;
        const index = geometry.index;
        const uv = geometry.getAttribute('uv');
        const count = index?.count ?? geometry.getAttribute('position').count;
        const positions = new Float32Array(count * 3);
        const texcoords = uv ? new Float32Array(count * 2) : null;
        const colorSource = geometry.getAttribute('color');
        const colors = colorSource ? new Float32Array(count * 3) : null;
        for (let i = 0; i < count; i++) {
          const vertex = index ? index.getX(i) : i;
          if (child.getVertexPosition) child.getVertexPosition(vertex, temp);
          else temp.fromBufferAttribute(geometry.getAttribute('position'), vertex);
          temp.applyMatrix4(child.matrixWorld).toArray(positions, i * 3);
          if (uv) {
            texcoords[i * 2] = uv.getX(vertex);
            texcoords[i * 2 + 1] = uv.getY(vertex);
          }
          if (colors) {
            colors[i * 3] = colorSource.getX(vertex);
            colors[i * 3 + 1] = colorSource.getY(vertex);
            colors[i * 3 + 2] = colorSource.getZ(vertex);
          }
        }
        const out = new T.BufferGeometry();
        out.setAttribute('position', new T.BufferAttribute(positions, 3));
        if (texcoords) out.setAttribute('uv', new T.BufferAttribute(texcoords, 2));
        if (colors) out.setAttribute('color', new T.BufferAttribute(colors, 3));
        out.computeVertexNormals();
        out.computeBoundingBox();
        const sourceMaterial = Array.isArray(child.material) ? child.material[0] : child.material;
        const material = sourceMaterial?.clone ? sourceMaterial.clone() : sourceMaterial;
        if (material) {
          material.side = T.DoubleSide;
          if (colors) material.vertexColors = true;
        }
        const mesh = new T.Mesh(out, material);
        mesh.name = 'studio ' + child.name;
        pieces.push(mesh);
      });
      return pieces;
    }

    window.__gripQA = {
      capture(id, zoneId, assistantSide = 'right', coreId = null) {
        const prop = physics.props.get(id);
        if (!prop) throw new Error('missing prop ' + id);
        const zone = prop.def.gripZones?.find(entry => entry.zone_id === zoneId) ?? prop.def.gripZones?.[0];
        if (!zone) throw new Error('missing zone ' + id + ' ' + zoneId);
        const side = assistantSide;
        const suffix = side === 'left' ? 'L' : 'R';
        const bodyQ = new T.Quaternion().copy(prop.body.quaternion);
        const bodyPos = new T.Vector3().copy(prop.body.position);
        const normalLocal = new T.Vector3(...zone.local_normal).normalize();
        const tangentLocal = new T.Vector3(...zone.local_tangent).projectOnPlane(normalLocal).normalize();
        const soft = zone.finger_pose === 'soft_pinch';
        const precision = zone.finger_pose === 'precision';
        let backward = tangentLocal.clone();
        if (zone.finger_pose === 'handle_hook') backward.crossVectors(normalLocal, tangentLocal).normalize();
        if (soft || precision) backward.copy(normalLocal);
        const outward = zone.local_palm_normal ? new T.Vector3(...zone.local_palm_normal).normalize()
          : soft || precision ? new T.Vector3(0, 1, 0) : normalLocal.clone();
        if (zone.local_wrist_direction) backward.set(...zone.local_wrist_direction).projectOnPlane(outward).normalize();
        else backward.projectOnPlane(outward).normalize();
        const palmVector = outward.clone().multiplyScalar(-palmSign(side));
        const thumbVector = palmVector.clone().cross(backward);
        if (zone.thumb_up && thumbVector.y < 0) { thumbVector.negate(); backward.negate(); }
        const localBasis = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(
          thumbVector, palmVector, backward));
        const basis = bodyQ.clone().multiply(localBasis);
        const normal = normalLocal.applyQuaternion(bodyQ).normalize();
        const contact = new T.Vector3(...zone.local_position_m).applyQuaternion(bodyQ).add(bodyPos);
        const from = contact.clone().addScaledVector(normal, .05);
        const grabbed = physics.grab(side, contact, basis, prop, { contact, from });
        if (!grabbed) throw new Error('grab failed ' + id + ' ' + zoneId);
        const hold = physics.hand.get(side);
        const posed = physics.handOnObject(side, { position: contact, orientation: basis, squeeze: 1 });
        if (posed?.heldBody && posed.preset && posed.tracked) posed.tracked = null;
        game.avatar.poseHands({ [side]: posed }, true);
        game.avatar.object.updateMatrixWorld(true);

        const source = coreId ? physics.props.get(coreId).object : prop.object;
        const art = snapshot(source);
        const handPieces = snapshot(game.avatar.object, 'First-person hand ' + suffix);
        for (const piece of [...art, ...handPieces]) studio.add(piece);
        const bounds = new T.Box3();
        for (const piece of [...art, ...handPieces]) bounds.union(piece.geometry.boundingBox);
        const center = bounds.getCenter(new T.Vector3());
        const size = bounds.getSize(new T.Vector3());
        const span = Math.max(size.x, size.y, size.z, .12);
        const view = new T.Vector3(.52, .42, 1).normalize();
        camera.position.copy(center).addScaledVector(view, Math.max(span * 1.75, .36));
        camera.lookAt(center);
        lamp.position.copy(center).add(new T.Vector3(1, 2.2, 1.6));
        renderer.render(studio, camera);
        const png = renderer.domElement.toDataURL('image/png').split(',')[1];
        for (const piece of [...art, ...handPieces]) {
          studio.remove(piece);
          piece.geometry.dispose();
        }
        physics.release(side, false);
        return {
          png,
          metadata: {
            id, zone: hold.grip.zone, profile: hold.grip.profile, hand: side,
            camera_position: camera.position.toArray(), camera_target: center.toArray(),
            bounds_size: size.toArray(), renderer: 'WebGL', engine: 'A-Frame / Three.js r' + T.REVISION,
            scene: 'bedroom runtime neutral studio', units: 'meters'
          }
        };
      }
    };
    return true;
  })()`);
  await mkdir(out, { recursive: true });
  const manifest = [];
  const only = process.env.GRIP_CAPTURE_ONLY?.split(',');
  for (const [id, zoneId, coreId] of targets) {
    if (only && !only.includes(id)) continue;
    const result = await page.evaluate(`window.__gripQA.capture(${JSON.stringify(id)}, ${JSON.stringify(zoneId)}, 'right', ${JSON.stringify(coreId ?? null)})`);
    const file = id + '.png';
    await writeFile(resolve(out, file), Buffer.from(result.png, 'base64'));
    manifest.push({ id, file, ...result.metadata });
    console.log('captured', id, zoneId, result.metadata.zone);
  }
  await writeFile(resolve(out, 'manifest.json'), JSON.stringify({
    generatedBy: 'tools/hand-qa/capture-drawer-grips.mjs',
    view: 'held in right hand, authored zone, neutral studio render of actual runtime geometry and posed avatar hand mesh',
    captures: manifest
  }, null, 2) + '\n');
} finally {
  await page?.close().catch(() => {});
  browser.close();
  server.kill('SIGTERM');
}
