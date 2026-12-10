#!/usr/bin/env node
// Inspect vessel rims upright and at 60° using the production scene and shaders.
//
// Usage:
//   npx vite build --outDir dist-liq2
//   WDE_QA_DIST=dist-liq2 node tools/game-qa/liquid-containment.mjs
//   Set WDE_QA_NUMBERS_ONLY=1 to check containment without taking screenshots.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import cantina from '../../content/shared/cantina-layout.json' with { type: 'json' };
import { sceneProfile } from '../../src/interaction/scene-coverage.mjs';
import { loadGlb } from '../liquid-audit/_glb.mjs';
import { freePort, withGame } from './lib/harness.mjs';
import { installPageApi } from './lib/page-api.mjs';
import { launchChromium, openPage, serveDist, sleep } from '../perf/cdp-session.mjs';

const ROOT = new URL('../../', import.meta.url).pathname;
const DIST = process.env.WDE_QA_DIST || join(ROOT, 'dist-liq2');
const EVIDENCE = process.env.WDE_QA_EVIDENCE || join(ROOT, 'docs/evidence/interaction-framework/liquids/containment');
const screenshots = process.env.WDE_QA_NUMBERS_ONLY !== '1';
const saved = [];
const failures = [];

async function save(buffer, name) {
  await mkdir(EVIDENCE, { recursive: true });
  const file = join(EVIDENCE, `${name}.png`);
  await writeFile(file, buffer);
  saved.push(file);
  return file;
}

async function saveFrames(evaluate, name) {
  const frames = await evaluate('window.__qa.frames.splice(0)');
  if (!frames.length) throw new Error('no frame for ' + name);
  return save(Buffer.from(frames[0], 'base64'), name);
}

async function captureBedroom() {
  await withGame(async ({ evaluate }) => {
    await evaluate(installPageApi);
    await evaluate(String.raw`(() => {
      const q = window.__qa;
      const THREE = q.THREE;
      const deg = THREE.MathUtils.degToRad;
      const stage = new THREE.Vector3(.15, 1.25, .55);
      window.__cq = {
        stage,
        prepare(id) {
          const prop = q.prop(id);
          if (!prop) return { error: 'unknown prop ' + id };
          if (q.physics.hand.has('mouse')) q.physics.release('mouse', false, 'input');
          q.place(prop, stage.clone());
          q.tick(2);
          return { grabbed: q.grabMouse('mouse', prop) };
        },
        hold(tiltDeg, frames = 90) {
          const orientation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), deg(tiltDeg));
          for (let i = 0; i < frames; i++) {
            q.aimMouse('mouse', stage.clone(), orientation);
            q.tick(1);
          }
        },
        capture() {
          const prop = q.prop('wde_78');
          const surface = q.liquidSurface(prop);
          const water = surface
            ? surface.center.clone().addScaledVector(surface.normal, surface.offset)
            : new THREE.Vector3().copy(prop.body.position);
          const eye = water.clone().add(new THREE.Vector3(.28, .14, .06));
          q.capture(eye, water, {});
        }
      };
    })()`);
    const prepared = await evaluate('window.__cq.prepare("wde_78")');
    if (!prepared?.grabbed) throw new Error('mug was not grabbed');
    for (const [label, tilt] of [['upright', 0], ['60', 60]]) {
      await evaluate(`window.__cq.hold(${tilt}, 100)`);
      if (screenshots) {
        await evaluate('window.__cq.capture()');
        await saveFrames(evaluate, `mug-wde_78-${label}`);
      }
    }
  });
}

async function withVenue(venue, run) {
  const httpPort = await freePort();
  const cdpPort = await freePort();
  const server = await serveDist(DIST, httpPort);
  const browser = await launchChromium(cdpPort, { gpu: 'swiftshader',
    width: screenshots ? 1280 : 640, height: screenshots ? 720 : 360 });
  let page;
  try {
    page = await openPage(cdpPort, `${server.url}?perf&venue=${venue}`, {
      onLog: text => { if (/^EXCEPTION /.test(text)) console.error(text); }
    });
    await page.waitFor('document.readyState !== "loading"', 30000, 'page load');
    await page.waitFor('Boolean(window.__wde?.date?.active?.())', 180000, 'venue active');
    await page.waitFor('!window.__wde.date.starting()', 60000, 'date entry fade');
    await sleep(160);
    await page.evaluate('window.__wde.menu.close()');
    await page.evaluate('window.__wde.scene.pause()');
    await page.evaluate('window.__wde.scene.camera.layers.mask = 1');
    await run({ evaluate: page.evaluate.bind(page), page });
  } finally {
    try { await page?.close(); } catch { /* already gone */ }
    browser.close();
    server.close();
    await sleep(80);
  }
}

async function captureObject({ evaluate, page }, objectName, label, side = [.28, .13, .06], closed = false) {
  await evaluate(String.raw`(() => {
    const THREE = window.AFRAME.THREE;
    const wde = window.__wde;
    const stage = wde.date.active();
    const deg = THREE.MathUtils.degToRad;
    const object = stage.group.getObjectByName('Table props')?.children
      .find(candidate => candidate.name === ${JSON.stringify(objectName)});
    if (!object) { window.__vq = null; return; }
    let surfaceMaterial = null, surfaceMesh = null;
    object.traverse(mesh => {
      if (surfaceMaterial || !mesh.isMesh) return;
      const material = mesh.material;
      const source = material && material.onBeforeCompile && material.onBeforeCompile.toString();
      if (source && source.includes('liquidCenter')) { surfaceMaterial = material; surfaceMesh = mesh; }
    });
    const centre = object.getWorldPosition(new THREE.Vector3());
    const stagePoint = centre.clone().add(new THREE.Vector3(0, .18, 0));
    const view = { ...wde.date.getView(), worldDelta: 1 / 72, time: 2 };
    const ray = new THREE.Raycaster(centre.clone().add(new THREE.Vector3(0, 0, .4)),
      new THREE.Vector3(0, 0, -1));
    const camera = wde.scene.camera;
    window.__vq = {
      object, centre, stagePoint, view, ray, camera, surfaceMaterial, surfaceMesh,
      side: new THREE.Vector3(${side[0]}, ${side[1]}, ${side[2]}),
      grab() {
        return stage.grabNear('mouse', centre.clone(), new THREE.Quaternion(),
          ray.ray.origin.clone(), undefined, .07);
      },
      tick(frames, tiltDeg) {
        const tilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), deg(tiltDeg));
        let clearance = Infinity;
        for (let i = 0; i < frames; i++) {
          stage.move('mouse', ray, tilt, stagePoint.clone());
          stage.tick(1 / 72, this.view);
          this.view.time += 1 / 72;
          clearance = Math.min(clearance, this.rimClearance(this.surface()) ?? Infinity);
        }
        return Number.isFinite(clearance) ? +(clearance * 1000).toFixed(3) : null;
      },
      surface() {
        if (!this.surfaceMaterial || !this.surfaceMesh.parent.visible) return null;
        const shader = { uniforms: {}, vertexShader: '#include <begin_vertex>', fragmentShader: '#include <color_fragment>' };
        this.surfaceMaterial.onBeforeCompile(shader);
        return {
          center: shader.uniforms.liquidCenter.value.clone(),
          normal: shader.uniforms.liquidNormal.value.clone(),
          offset: shader.uniforms.liquidOffset.value
        };
      },
      rimClearance(surface) {
        if (!surface || ${closed}) return null;
        const rim = this.surfaceMesh.geometry.parameters.points.at(-1);
        const point = new THREE.Vector3();
        let clearance = Infinity;
        for (let i = 0; i < 72; i++) {
          const angle = i * Math.PI / 36;
          point.set(rim.x * Math.sin(angle), rim.y, rim.x * Math.cos(angle));
          this.surfaceMesh.localToWorld(point);
          clearance = Math.min(clearance,
            surface.normal.dot(point.sub(surface.center)) - surface.offset);
        }
        return clearance;
      },
      capture() {
        const surface = this.surface();
        const water = surface
          ? surface.center.clone().addScaledVector(surface.normal, surface.offset)
          : this.stagePoint.clone();
        const eye = water.clone().add(this.side);
        camera.position.copy(camera.parent.worldToLocal(eye.clone()));
        camera.updateMatrixWorld(true);
        camera.lookAt(water);
        camera.updateMatrixWorld(true);
        wde.scene.renderer.render(wde.scene.object3D, camera);
      }
    };
  })()`);
  const initial = await evaluate(`window.__vq ? {
    visible: window.__vq.object.visible, position: window.__vq.centre.toArray(),
    liquid: Boolean(window.__vq.surfaceMaterial),
    grabbed: Boolean(window.__vq.object.visible && window.__vq.grab())
  } : null`);
  console.log(JSON.stringify({ label, initial }));
  if (!initial?.visible || !initial.liquid || !initial.grabbed) {
    failures.push(label);
    await evaluate('window.__wde.date.active().release("mouse", false)');
    return;
  }
  for (const [angle, tilt] of [['upright', 0], ['60', 60]]) {
    const minClearanceMm = await evaluate(`window.__vq.tick(120, ${tilt})`);
    const pose = await evaluate(`(() => {
      const vessel = window.__vq;
      const surface = vessel.surface();
      const clearance = vessel.rimClearance(surface);
      return {
        position: vessel.object.position.toArray(),
        quaternion: vessel.object.quaternion.toArray(),
        liquidVisible: Boolean(surface),
        clearanceMm: clearance === null ? null : +(clearance * 1000).toFixed(3)
      };
    })()`);
    if (minClearanceMm !== null && minClearanceMm < -.1) failures.push(`${label}-${angle}-rim`);
    if (angle === 'upright' && pose.position[1] - initial.position[1] < .1)
      failures.push(`${label}-lift`);
    console.log(JSON.stringify({ label, angle, pose, minClearanceMm }));
    if (screenshots) {
      await evaluate('window.__vq.capture()');
      await page.screenshot(); // flush the frozen frame to the canvas
      await save(await page.screenshot(), `${label}-${angle}`);
    }
  }
  await evaluate('window.__wde.date.active().release("mouse", false)');
}

const only = process.argv[2] ? new Set(process.argv[2].split(',')) : null;
const wanted = name => !only || only.has(name);
if (wanted('bedroom')) await captureBedroom();
if (wanted('sushi')) await withVenue('sushi', async context => {
  await captureObject(context, 'sushi-ramen', 'ramen', [.28, .13, .06]);
  await captureObject(context, 'flower-vase', 'flower-vase-sushi', [.26, .13, .05]);
  await captureObject(context, 'sake-flask', 'teapot-sushi', [.28, .13, .05], true);
});
if (wanted('bistro')) await withVenue('bistro', async context => {
  const THREE = await import('three');
  const { scene: room } = await loadGlb(join(ROOT, 'public/assets/cantina/cantina-room.glb'));
  room.position.z = cantina.transform.z;
  room.updateMatrixWorld(true);
  const ray = new THREE.Raycaster(undefined, new THREE.Vector3(0, -1, 0), 0, .06);
  const vessels = cantina.props.flatMap(prop => {
    const liquid = sceneProfile(prop.profileId ?? prop.id)?.modules.LiquidContainer;
    if (!liquid?.interior?.length) return [];
    const [x, y, z] = prop.position;
    ray.ray.origin.set(x, y + ray.far / 2, z);
    const meshTop = ray.intersectObject(room, true)[0]?.point.y ?? null;
    return [{ id: prop.id, meshTop, closed: Boolean(liquid.outlet) }];
  });
  // Sample every home position before the first grab can disturb neighbouring props.
  const spawns = await context.evaluate(`(() => {
    const stage = window.__wde.date.active();
    const props = stage.group.getObjectByName('Table props');
    const size = value => +(value * 1000).toFixed(3);
    return ${JSON.stringify(vessels)}.map(({ id, meshTop }) => {
      const object = props.children.find(child => child.name === id);
      const prop = object && stage.nearestGrabbable(object.position);
      if (meshTop === null || !prop || prop.mesh !== object)
        return { id, visible: Boolean(object?.visible), missingSupport: true };
      const body = prop.body;
      body.updateAABB();
      const bottom = body.aabb.lowerBound.y;
      const { x, z } = body.position;
      let colliderTop = -Infinity;
      for (const candidate of body.world.bodies) {
        if (candidate.type !== candidate.constructor.STATIC || !candidate.collisionResponse) continue;
        candidate.updateAABB();
        const { lowerBound: min, upperBound: max } = candidate.aabb;
        if (x >= min.x && x <= max.x && z >= min.z && z <= max.z && Math.abs(max.y - meshTop) < .05)
          colliderTop = Math.max(colliderTop, max.y);
      }
      return { id, visible: object.visible, meshOffsetMm: size(bottom - meshTop),
        colliderOffsetMm: Number.isFinite(colliderTop) ? size(bottom - colliderTop) : null };
    });
  })()`);
  for (const spawn of spawns) {
    console.log(JSON.stringify({ spawn }));
    if (!spawn.visible || spawn.missingSupport || spawn.colliderOffsetMm === null ||
        Math.max(Math.abs(spawn.meshOffsetMm), Math.abs(spawn.colliderOffsetMm)) > 3)
      failures.push(`${spawn.id}-spawn`);
  }
  for (const vessel of vessels) {
    await captureObject(context, vessel.id, vessel.id, [.26, .13, .05], vessel.closed);
  }
});
if (wanted('bar')) await withVenue('bar', async context => {
  await captureObject(context, 'bar-bottle', 'beer-bottle', [.28, .13, .05]);
});
if (wanted('picnic')) await withVenue('picnic', async context => {
  await captureObject(context, 'park-cup-0', 'park-cup', [.26, .13, .05]);
  await captureObject(context, 'picnic_kombucha', 'park-kombucha', [.26, .13, .05]);
});

console.log(JSON.stringify({ saved, failures }, null, 2));
if (failures.length) process.exitCode = 1;
