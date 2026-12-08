#!/usr/bin/env node
// Close-up evidence capture for liquid containment.
//
// Loads the production scene in a headless Chromium, places a vessel in front of
// a dedicated evidence camera (25-40 cm away, side + slightly above), tilts it
// upright and 60 degrees, and writes the rendered canvas (no DOM/HUD) as PNG.
//
// Unlike liquid-containment.mjs this renders through a standalone
// PerspectiveCamera and reads the canvas synchronously, so the frame cannot be
// overwritten by the game's own render loop before it is saved.
//
// Usage (from the project root):
//   WDE_QA_OUT=... node tools/game-qa/liquid-closeup.mjs [after|before|all]
//
// The AFTER build is captured first; its camera pose per vessel/tilt is reused
// verbatim for the BEFORE build so the two frames are comparable.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { freePort } from './lib/harness.mjs';
import { installPageApi } from './lib/page-api.mjs';
import { launchChromium, openPage, serveDist, sleep } from '../perf/cdp-session.mjs';

const ROOT = new URL('../../', import.meta.url).pathname;
const AFTER_DIST = process.env.WDE_QA_AFTER || join(ROOT, 'dist-integration');
const BEFORE_DIST = process.env.WDE_QA_BEFORE ||
  '/tmp/claude-1000/-home-archvarius/ce518030-7da9-4a7f-9c62-ac926508a633/scratchpad/dist-before';
const OUT = process.env.WDE_QA_OUT ||
  '/tmp/claude-1000/-home-archvarius/ce518030-7da9-4a7f-9c62-ac926508a633/scratchpad/proof/liquid';
const MEASUREMENTS = join(OUT, 'measurements.json');

const VIEW = { fov: 30 };
const TILTS = [['upright', 0], ['60', 60]];
const VENUES = {
  sushi: [
    { vessel: 'ramen', name: 'sushi-ramen', distance: 0.30, elevation: 38, azimuth: 0, targetLerp: 0.5 },
    { vessel: 'flower-vase-sushi', name: 'flower-vase', distance: 0.26, elevation: 20, azimuth: 0, targetLerp: 1.0 },
    { vessel: 'teapot-sushi', name: 'sake-flask', distance: 0.40, elevation: 40, azimuth: 35, targetLerp: 0.5 }
  ]
};
const MUG = { distance: 0.26, elevation: 55, azimuth: 0, targetLerp: 0.5 };
const ONLY = process.env.WDE_QA_ONLY
  ? new Set(process.env.WDE_QA_ONLY.split(',').map(name => name.trim()))
  : null;
const wanted = name => !ONLY || ONLY.has(name);
// name -> camera pose captured from the AFTER build, keyed "<vessel>-<tilt>".
const poses = new Map();
const measurements = [];

const sceneApi = String.raw`
(() => {
  if (window.__LC) return true;
  const THREE = window.AFRAME.THREE;
  const state = { object: null, stage: null, centre: null, surfaceMaterial: null,
    surfaceMesh: null, rim: null, view: null, ray: null, stagePoint: null };
  const api = {
    setup(name) {
      const wde = window.__wde;
      const stage = wde.date.active();
      const group = stage.group.getObjectByName('Table props');
      const object = group && group.children.find(child => child.name === name);
      if (!object) return { error: 'object ' + name + ' not found' };
      const centre = object.getWorldPosition(new THREE.Vector3());
      let surfaceMaterial = null, surfaceMesh = null;
      object.traverse(mesh => {
        if (surfaceMaterial || !mesh.isMesh) return;
        const material = mesh.material;
        const source = material && material.onBeforeCompile && material.onBeforeCompile.toString();
        if (source && source.includes('liquidCenter')) {
          surfaceMaterial = material; surfaceMesh = mesh;
        }
      });
      const ray = new THREE.Raycaster(centre.clone().add(new THREE.Vector3(0, 0, .4)),
        new THREE.Vector3(0, 0, -1));
      Object.assign(state, {
        object, stage, centre, surfaceMaterial, surfaceMesh,
        rim: surfaceMesh ? surfaceMesh.geometry.parameters.points.at(-1) : null,
        view: { ...wde.date.getView(), worldDelta: 1 / 72, time: 2 },
        ray, stagePoint: centre.clone().add(new THREE.Vector3(0, .18, 0))
      });
      let prop = null;
      for (const candidate of window.__wde.scenePhysics.props.values()) {
        if (candidate.object === object || candidate.mesh === object) { prop = candidate; break; }
      }
      state.prop = prop || stage.nearestGrabbable(centre);
      const grabbed = stage.grabNear('mouse', centre.clone(), new THREE.Quaternion(),
        ray.ray.origin.clone(), undefined, .07);
      return { grabbed: Boolean(grabbed), liquid: Boolean(surfaceMaterial),
        propId: state.prop?.id ?? null, propMatches: state.prop?.object === object,
        rim: state.rim ? { radius: state.rim.x, y: state.rim.y } : null };
    },
    hideHud() {
      const roots = new Set();
      window.__wde.scene.object3D.traverse(object => {
        if (/Dance rhythm lanes|Juggle catch field|venue-cinematic-caption/i.test(object.name)) {
          roots.add(object);
        }
      });
      let hidden = 0;
      for (const object of roots) {
        // The cinematic caption's parent group also carries its name plate.
        const target = /venue-cinematic-caption/i.test(object.name) && object.parent
          ? object.parent : object;
        if (target.visible) { target.visible = false; hidden++; }
      }
      return hidden;
    },
    tilt(deg, frames, anchor) {
      // Lean the vessel about +X: its rim drops toward +Z, where the camera sits,
      // so the opening faces the camera and the spill side is the near rim.
      const tilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0),
        deg * Math.PI / 180);
      const body = state.prop && state.prop.body;
      let minClearance = null;
      let aligned = false;
      // The older build's held body rests on the table, and the contact cancels
      // the vertical part of the hand target. Let it lift clear for a moment,
      // then restore collisions and keep the same hand pose as the AFTER build.
      if (body) body.collisionResponse = false;
      for (let i = 0; i < frames; i++) {
        state.stage.move('mouse', state.ray, tilt, state.stagePoint.clone());
        state.stage.tick(1 / 72, state.view);
        state.view.time += 1 / 72;
        if (anchor && !aligned && i === 10) {
          const now = state.object.getWorldPosition(new THREE.Vector3());
          const delta = new THREE.Vector3(anchor[0] - now.x, anchor[1] - now.y,
            anchor[2] - now.z);
          state.ray.ray.origin.add(delta);
          state.stagePoint.add(delta);
          aligned = true;
        }
        if (body && i === 22) body.collisionResponse = true;
        const clearance = this.clearance(this.surface());
        if (clearance !== null) minClearance = Math.min(minClearance ?? Infinity, clearance);
      }
      if (body) body.collisionResponse = true;
      return minClearance;
    },
    surface() {
      const material = state.surfaceMaterial;
      if (!material) return null;
      const shader = { uniforms: {}, vertexShader: '#include <begin_vertex>',
        fragmentShader: '#include <color_fragment>' };
      material.onBeforeCompile(shader);
      return {
        center: shader.uniforms.liquidCenter.value.clone(),
        normal: shader.uniforms.liquidNormal.value.clone(),
        offset: shader.uniforms.liquidOffset.value
      };
    },
    rimPoint() {
      if (!state.rim) return null;
      state.object.updateWorldMatrix(true, true);
      return state.surfaceMesh.localToWorld(new THREE.Vector3(0, state.rim.y, 0));
    },
    clearance(surface) {
      if (!surface || !state.rim) return null;
      state.surfaceMesh.updateWorldMatrix(true, false);
      const point = new THREE.Vector3();
      let minimum = Infinity;
      for (let i = 0; i < 72; i++) {
        const angle = i * Math.PI / 36;
        point.set(state.rim.x * Math.sin(angle), state.rim.y, state.rim.x * Math.cos(angle));
        state.surfaceMesh.localToWorld(point);
        minimum = Math.min(minimum, surface.normal.dot(point.sub(surface.center)) - surface.offset);
      }
      return minimum;
    },
    measure(deg) {
      const surface = this.surface();
      const rimPoint = this.rimPoint();
      if (!rimPoint) return { error: 'no rim geometry' };
      const water = surface
        ? surface.center.clone().addScaledVector(surface.normal, surface.offset)
        : rimPoint.clone();
      const clearance = this.clearance(surface);
      return {
        liquidVisible: Boolean(surface),
        clearanceMm: clearance === null ? null : +(clearance * 1000).toFixed(3),
        surface: surface ? {
          center: surface.center.toArray(), normal: surface.normal.toArray(),
          offset: surface.offset, water: water.toArray()
        } : null,
        rimWorld: rimPoint.toArray(),
        objectPosition: state.object.position.toArray(),
        objectQuaternion: state.object.quaternion.toArray(),
        tiltDeg: deg
      };
    },
    pose(distance, elevationDeg, azimuthDeg, targetLerp) {
      const surface = this.surface();
      const rimPoint = this.rimPoint();
      if (!rimPoint) return null;
      const water = surface
        ? surface.center.clone().addScaledVector(surface.normal, surface.offset)
        : rimPoint.clone();
      const target = rimPoint.clone().lerp(water, targetLerp);
      const radius = state.rim ? Math.abs(state.rim.x) : .05;
      const elevation = elevationDeg * Math.PI / 180;
      const azimuth = azimuthDeg * Math.PI / 180;
      const eye = target.clone().add(new THREE.Vector3(
        Math.sin(azimuth) * Math.cos(elevation) * distance,
        Math.sin(elevation) * distance,
        Math.cos(azimuth) * Math.cos(elevation) * distance));
      return {
        eye: eye.toArray(), target: target.toArray(), fov: ${VIEW.fov},
        distanceM: +distance.toFixed(4), rimRadiusM: +radius.toFixed(4),
        elevationDeg, azimuthDeg
      };
    },
    capture(eye, target, fov) {
      const wde = window.__wde;
      const renderer = wde.scene.renderer;
      const canvas = renderer.domElement;
      const camera = new THREE.PerspectiveCamera(fov,
        canvas.width / Math.max(1, canvas.height), .01, 100);
      camera.position.set(eye[0], eye[1], eye[2]);
      camera.lookAt(new THREE.Vector3(target[0], target[1], target[2]));
      camera.updateMatrixWorld(true);
      renderer.render(wde.scene.object3D, camera);
      return canvas.toDataURL('image/png').split(',')[1];
    },
    release() { state.stage.release('mouse', false); },
    park() {
      // Remove the finished vessel from the shared table so it cannot bump the
      // next one (and its grab ray), without changing any game source.
      state.stage.release('mouse', false);
      const body = state.prop && state.prop.body;
      if (body) {
        body.collisionResponse = false;
        body.position.set(0, 8, 0);
        body.velocity.setZero();
        body.angularVelocity.setZero();
        body.sleep();
      }
      state.object.visible = false;
      return true;
    }
  };
  window.__LC = api;
  return true;
})()
`;

const bedroomApi = String.raw`
(() => {
  if (window.__LQ) return true;
  const THREE = window.AFRAME.THREE;
  const q = window.__qa;
  const stage = new THREE.Vector3(.15, 1.25, .55);
  const state = { prop: null, object: null, surfaceMesh: null, rim: null };
  const api = {
    setup(id) {
      const prop = q.prop(id);
      if (!prop) return { error: 'unknown prop ' + id };
      if (q.physics.hand.has('mouse')) q.physics.release('mouse', false, 'input');
      q.place(prop, stage.clone(), q.cq(0, 0, 0, 1));
      q.tick(2);
      const grabbed = q.grabMouse('mouse', prop);
      let surfaceMesh = null;
      prop.object.traverse(mesh => {
        if (surfaceMesh || !mesh.isMesh) return;
        const source = mesh.material && mesh.material.onBeforeCompile &&
          mesh.material.onBeforeCompile.toString();
        if (source && source.includes('liquidCenter')) surfaceMesh = mesh;
      });
      Object.assign(state, { prop, object: prop.object, surfaceMesh,
        rim: surfaceMesh ? surfaceMesh.geometry.parameters.points.at(-1) : null });
      return { grabbed: Boolean(grabbed), liquid: Boolean(surfaceMesh),
        rim: state.rim ? { radius: state.rim.x, y: state.rim.y } : null };
    },
    hideHud() {
      const roots = new Set();
      q.scene.object3D.traverse(object => {
        if (/Dance rhythm lanes|Juggle catch field|venue-cinematic-caption/i.test(object.name)) {
          roots.add(object);
        }
      });
      let hidden = 0;
      for (const object of roots) {
        const target = /venue-cinematic-caption/i.test(object.name) && object.parent
          ? object.parent : object;
        if (target.visible) { target.visible = false; hidden++; }
      }
      return hidden;
    },
    tilt(deg, frames) {
      // Lean about +X so the rim drops toward +Z, where the camera sits.
      const orientation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0),
        deg * Math.PI / 180);
      for (let i = 0; i < frames; i++) {
        q.aimMouse('mouse', stage.clone(), orientation);
        q.tick(1);
      }
    },
    surface() { return q.liquidSurface(state.prop); },
    rimPoint() {
      if (!state.rim) return null;
      state.object.updateWorldMatrix(true, true);
      return state.surfaceMesh.localToWorld(new THREE.Vector3(0, state.rim.y, 0));
    },
    clearance(surface) {
      if (!surface || !state.rim) return null;
      state.surfaceMesh.updateWorldMatrix(true, false);
      const point = new THREE.Vector3();
      let minimum = Infinity;
      for (let i = 0; i < 72; i++) {
        const angle = i * Math.PI / 36;
        point.set(state.rim.x * Math.sin(angle), state.rim.y, state.rim.x * Math.cos(angle));
        state.surfaceMesh.localToWorld(point);
        minimum = Math.min(minimum, surface.normal.dot(point.sub(surface.center)) - surface.offset);
      }
      return minimum;
    },
    measure(deg) {
      const surface = this.surface();
      const rimPoint = this.rimPoint();
      if (!rimPoint) return { error: 'no rim geometry' };
      const water = surface
        ? surface.center.clone().addScaledVector(surface.normal, surface.offset)
        : rimPoint.clone();
      const clearance = this.clearance(surface);
      return {
        liquidVisible: Boolean(surface),
        clearanceMm: clearance === null ? null : +(clearance * 1000).toFixed(3),
        surface: surface ? {
          center: surface.center.toArray(), normal: surface.normal.toArray(),
          offset: surface.offset, water: water.toArray()
        } : null,
        rimWorld: rimPoint.toArray(),
        objectPosition: state.object.position.toArray(),
        objectQuaternion: state.object.quaternion.toArray(),
        tiltDeg: deg
      };
    },
    pose(distance, elevationDeg, azimuthDeg, targetLerp) {
      const surface = this.surface();
      const rimPoint = this.rimPoint();
      if (!rimPoint) return null;
      const water = surface
        ? surface.center.clone().addScaledVector(surface.normal, surface.offset)
        : rimPoint.clone();
      const target = rimPoint.clone().lerp(water, targetLerp);
      const radius = state.rim ? Math.abs(state.rim.x) : .05;
      const elevation = elevationDeg * Math.PI / 180;
      const azimuth = azimuthDeg * Math.PI / 180;
      const eye = target.clone().add(new THREE.Vector3(
        Math.sin(azimuth) * Math.cos(elevation) * distance,
        Math.sin(elevation) * distance,
        Math.cos(azimuth) * Math.cos(elevation) * distance));
      return {
        eye: eye.toArray(), target: target.toArray(), fov: ${VIEW.fov},
        distanceM: +distance.toFixed(4), rimRadiusM: +radius.toFixed(4),
        elevationDeg, azimuthDeg
      };
    },
    capture(eye, target, fov) {
      const renderer = q.scene.renderer;
      const canvas = renderer.domElement;
      const camera = new THREE.PerspectiveCamera(fov,
        canvas.width / Math.max(1, canvas.height), .01, 100);
      camera.position.set(eye[0], eye[1], eye[2]);
      camera.lookAt(new THREE.Vector3(target[0], target[1], target[2]));
      camera.updateMatrixWorld(true);
      renderer.render(q.scene.object3D, camera);
      return canvas.toDataURL('image/png').split(',')[1];
    },
    release() { q.physics.release('mouse', false, 'cancel'); }
  };
  window.__LQ = api;
  return true;
})()
`;

async function savePng(base64, file) {
  await mkdir(OUT, { recursive: true });
  await writeFile(file, Buffer.from(base64, 'base64'));
}

async function flush() {
  await mkdir(OUT, { recursive: true });
  await writeFile(MEASUREMENTS, JSON.stringify(measurements, null, 2) + '\n');
}

async function runSession({ build, dist, venue = null, viewport, run }) {
  const httpPort = await freePort();
  const cdpPort = await freePort();
  const server = await serveDist(dist, httpPort);
  const browser = await launchChromium(cdpPort, { gpu: 'swiftshader', ...viewport });
  let page;
  try {
    const suffix = venue ? `?perf&venue=${venue}` : '?perf';
    page = await openPage(cdpPort, `${server.url}${suffix}`, {
      onLog: text => { if (/^EXCEPTION /.test(text)) console.error(text.slice(0, 500)); }
    });
    await page.waitFor('document.readyState !== "loading"', 30000, 'page load');
    if (venue) {
      await page.waitFor('Boolean(window.__wde?.date?.active?.())', 180000, 'venue active');
      await page.waitFor('!window.__wde.date.starting()', 60000, 'date entry fade');
      await sleep(200);
      await page.evaluate('window.__wde.menu.close()');
      await page.evaluate('window.__wde.scene.pause()');
      await page.evaluate('window.__wde.scene.camera.layers.mask = 1');
      await page.evaluate(sceneApi);
    } else {
      await page.waitFor(`(() => {
        const scene = document.querySelector('a-scene');
        const component = scene && scene.components && scene.components['wde-bedroom'];
        const bedroom = component && component.bedroom;
        return Boolean(bedroom && bedroom.scenePhysics && bedroom.scenePhysics.props &&
          bedroom.scenePhysics.props.size);
      })()`, 180000, 'the bedroom controller');
      await page.waitFor('document.querySelector("#loading")?.hidden && ' +
        'document.querySelector("a-scene").components["wde-bedroom"].bedroom.avatar.object.children.length > 1',
        180000, 'the first frame and avatar');
      await page.evaluate(`(() => {
        const scene = document.querySelector('a-scene');
        scene.components['wde-bedroom'].tick = function () {};
        return true;
      })()`);
      await page.evaluate(installPageApi);
      await page.evaluate(bedroomApi);
    }
    return await run({ page, evaluate: page.evaluate.bind(page) });
  } finally {
    try { await page?.close(); } catch { /* already gone */ }
    browser.close();
    server.close();
    await sleep(120);
  }
}

async function captureVessel({ evaluate, page }, { vessel, tiltLabel, tiltDeg, build, venue, session, config }) {
  const apiName = session === 'bedroom' ? 'window.__LQ' : 'window.__LC';
  const key = `${vessel}-${tiltLabel}`;
  const record = {
    build, vessel, venue, tilt: tiltLabel, tiltDeg,
    file: `${vessel}-${tiltLabel}-${build}.png`,
    captured: false, error: null, camera: null
  };
  try {
    const anchor = poses.get(key)?.objectPosition ?? null;
    await evaluate(`${apiName}.tilt(${tiltDeg}, 120, ` +
      `${anchor ? JSON.stringify(anchor) : 'null'})`);
    const measured = await evaluate(`${apiName}.measure(${tiltDeg})`);
    if (measured?.error) throw new Error(measured.error);
    let pose = poses.get(key);
    if (!pose) {
      pose = await evaluate(`${apiName}.pose(${config.distance}, ${config.elevation}, ` +
        `${config.azimuth}, ${config.targetLerp})`);
      if (!pose) throw new Error('no camera pose');
      pose.objectPosition = measured.objectPosition;
      poses.set(key, pose);
      record.cameraGenerated = true;
    }
    record.camera = pose;
    const frame = await evaluate(`${apiName}.capture(${JSON.stringify(pose.eye)}, ` +
      `${JSON.stringify(pose.target)}, ${pose.fov})`);
    if (!frame || frame.length < 1000) throw new Error('empty render');
    await savePng(frame, join(OUT, record.file));
    record.captured = true;
    record.liquidVisible = measured.liquidVisible;
    record.clearanceMm = measured.clearanceMm;
    record.surfaceAboveRimMm = measured.clearanceMm === null
      ? null : +(measured.clearanceMm * -1).toFixed(3);
    record.surface = measured.surface;
    record.rimWorld = measured.rimWorld;
    record.objectPosition = measured.objectPosition;
    record.objectQuaternion = measured.objectQuaternion;
    console.log(JSON.stringify({ capture: record.file, clearanceMm: record.clearanceMm,
      distanceM: pose.distanceM, liquid: record.liquidVisible }));
  } catch (error) {
    record.error = error.message;
    console.error(JSON.stringify({ capture: record.file, error: error.message }));
  }
  measurements.push(record);
  await flush();
  return record;
}

async function captureBuild({ build, dist }) {
  const viewport = { width: 1280, height: 720 };
  // Bedroom mug (its own page, own physics API).
  if (wanted('mug-wde_78')) try {
    await runSession({ build, dist, viewport, run: async context => {
      const setup = await context.evaluate('window.__LQ.setup("wde_78")');
      console.log(JSON.stringify({ build, vessel: 'mug', setup }));
      console.log(JSON.stringify({ build, hiddenHud: await context.evaluate('window.__LQ.hideHud()') }));
      if (setup?.error || !setup?.grabbed) {
        for (const [tiltLabel, tiltDeg] of TILTS) {
          measurements.push({ build, vessel: 'mug-wde_78', venue: 'bedroom', tilt: tiltLabel,
            tiltDeg, file: `mug-wde_78-${tiltLabel}-${build}.png`, captured: false,
            error: setup?.error || 'vessel was not grabbed' });
        }
        await flush();
        return;
      }
      for (const [tiltLabel, tiltDeg] of TILTS) {
        await captureVessel(context, { vessel: 'mug-wde_78', tiltLabel, tiltDeg, build,
          venue: 'bedroom', session: 'bedroom', config: MUG });
      }
      await context.evaluate('window.__LQ.release()');
    }});
  } catch (error) {
    console.error(JSON.stringify({ build, venue: 'bedroom', error: error.message }));
    for (const [tiltLabel, tiltDeg] of TILTS) {
      if (measurements.some(m => m.build === build && m.vessel === 'mug-wde_78' && m.tilt === tiltLabel)) continue;
      measurements.push({ build, vessel: 'mug-wde_78', venue: 'bedroom', tilt: tiltLabel,
        tiltDeg, file: `mug-wde_78-${tiltLabel}-${build}.png`, captured: false,
        error: error.message });
    }
    await flush();
  }
  // Sushi venue vessels (one page for all three).
  try {
    await runSession({ build, dist, venue: 'sushi', viewport, run: async context => {
      for (const { vessel, name, distance, elevation, azimuth, targetLerp } of VENUES.sushi) {
        if (!wanted(vessel)) continue;
        let setup = await context.evaluate(`window.__LC.setup(${JSON.stringify(name)})`);
        for (let attempt = 0; attempt < 2 && !setup?.grabbed; attempt++) {
          await sleep(400);
          setup = await context.evaluate(`window.__LC.setup(${JSON.stringify(name)})`);
        }
        console.log(JSON.stringify({ build, vessel, setup }));
        console.log(JSON.stringify({ build, hiddenHud: await context.evaluate('window.__LC.hideHud()') }));
        if (setup?.error || !setup?.grabbed) {
          for (const [tiltLabel, tiltDeg] of TILTS) {
            measurements.push({ build, vessel, venue: 'sushi', tilt: tiltLabel, tiltDeg,
              file: `${vessel}-${tiltLabel}-${build}.png`, captured: false,
              error: setup?.error || 'vessel was not grabbed' });
          }
          await flush();
          continue;
        }
        for (const [tiltLabel, tiltDeg] of TILTS) {
          await captureVessel(context, { vessel, tiltLabel, tiltDeg, build,
            venue: 'sushi', session: 'venue',
            config: { distance, elevation, azimuth, targetLerp } });
        }
        await context.evaluate('window.__LC.park()');
        await sleep(120);
      }
    }});
  } catch (error) {
    console.error(JSON.stringify({ build, venue: 'sushi', error: error.message }));
    for (const { vessel } of VENUES.sushi) {
      for (const [tiltLabel, tiltDeg] of TILTS) {
        if (measurements.some(m => m.build === build && m.vessel === vessel && m.tilt === tiltLabel)) continue;
        measurements.push({ build, vessel, venue: 'sushi', tilt: tiltLabel, tiltDeg,
          file: `${vessel}-${tiltLabel}-${build}.png`, captured: false, error: error.message });
      }
    }
    await flush();
  }
}

const mode = process.argv[2] || 'all';
await mkdir(OUT, { recursive: true });
if (mode === 'all' || mode === 'after') await captureBuild({ build: 'after', dist: AFTER_DIST });
if (mode === 'all' || mode === 'before') await captureBuild({ build: 'before', dist: BEFORE_DIST });
await flush();
console.log(JSON.stringify({
  output: OUT,
  captures: measurements.length,
  written: measurements.filter(m => m.captured).map(m => m.file),
  failed: measurements.filter(m => !m.captured).map(m => ({ file: m.file, error: m.error }))
}, null, 2));
if (measurements.some(m => !m.captured)) process.exitCode = 1;
