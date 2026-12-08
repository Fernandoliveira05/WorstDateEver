#!/usr/bin/env node
// See-through liquid vessels in the running game.
//
// Captures each vessel upright, tilted 30, tilted 60 and after pouring from a
// close side camera (about 30 cm), then samples the rendered pixels just above
// and just below the projected liquid plane. The filled and empty parts must
// differ by at least 12% in luminance or RGB distance; the wine glass has a
// stricter 20% budget because it is the smallest dark fill in the set.
//
// Bedroom vessels run through the game-qa harness; wine-glass and bar-bottle
// run inside the bistro/bar venue with the venue's own grab/liquid runtime.
//
// Usage:
//   npx vite build --outDir dist-liquid
//   WDE_QA_DIST=dist-liquid node tools/game-qa/liquid-glass.mjs

import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { freePort, withGame } from './lib/harness.mjs';
import { installPageApi } from './lib/page-api.mjs';
import { launchChromium, openPage, serveDist, sleep } from '../perf/cdp-session.mjs';

const ROOT = new URL('../../', import.meta.url).pathname;
const DIST = process.env.WDE_QA_DIST || join(ROOT, 'dist-qa');
const EVIDENCE = join(ROOT, 'docs/evidence/interaction-framework/liquids');
const MIN_CONTRAST = .12;
// Wine is the hardest vessel against the cantina's pale tables, so it gets the
// stricter waterline budget the task asks for.
const WINE_CONTRAST = .20;

const result = { pass: true, checks: {}, vessels: {}, evidence: [] };
const check = (name, ok, detail) => {
  result.checks[name] = Boolean(ok);
  if (!ok) result.pass = false;
  if (detail !== undefined) result.vessels[name] = detail;
};

async function saveFrames(evaluate, name) {
  const frames = await evaluate('window.__qa.frames.splice(0)');
  return saveImages(frames, name);
}

async function saveBuffer(buffer, name) {
  await mkdir(EVIDENCE, { recursive: true });
  const file = join(EVIDENCE, `${name}.png`);
  await writeFile(file, buffer);
  result.evidence.push(file);
  return file;
}

async function saveImages(frames, name) {
  if (!frames.length) throw new Error('No render checkpoint for ' + name);
  await mkdir(EVIDENCE, { recursive: true });
  const file = join(EVIDENCE, `${name}.png`);
  await writeFile(file, Buffer.from(frames[0], 'base64'));
  result.evidence.push(file);
  return file;
}

async function contrastAt(file, sample, minimum = MIN_CONTRAST) {
  const image = sharp(file);
  const { data, info } = await image.raw().toBuffer({ resolveWithObject: true });
  const channels = info.channels;
  const baseX = Math.max(4, Math.min(info.width - 5, Math.round(sample.x)));
  const base = Math.max(4, Math.min(info.height - 5, Math.round(sample.y)));
  const patch = (cx, cy) => {
    const total = [0, 0, 0];
    let count = 0;
    for (let py = cy - 4; py <= cy + 4; py++) {
      for (let px = cx - 4; px <= cx + 4; px++) {
        if (px < 0 || py < 0 || px >= info.width || py >= info.height) continue;
        const offset = (py * info.width + px) * channels;
        total[0] += data[offset];
        total[1] += data[offset + 1];
        total[2] += data[offset + 2];
        count++;
      }
    }
    return total.map(value => value / Math.max(1, count));
  };
  const luminance = rgb => .2126 * rgb[0] + .7152 * rgb[1] + .0722 * rgb[2];
  let best = null;
  // Sample along the projected waterline; the axis can sit on a dark rim or
  // stem, so choose the strongest filled/empty transition on the same line.
  for (const offset of [0, -16, 16, -28, 28, -40, 40]) {
    const x = Math.max(4, Math.min(info.width - 5, baseX + offset));
    const above = patch(x, Math.max(0, base - 14));
    const below = patch(x, Math.min(info.height - 1, base + 14));
    const lumAbove = luminance(above), lumBelow = luminance(below);
    const relative = Math.abs(lumBelow - lumAbove) / Math.max(1, lumAbove, lumBelow);
    const rgbDistance = Math.hypot(below[0] - above[0], below[1] - above[1], below[2] - above[2]) /
      (255 * Math.sqrt(3));
    const score = Math.max(relative, rgbDistance);
    if (!best || score > best.score) {
      best = {
        x, offset, y: base, above: above.map(value => +value.toFixed(1)),
        below: below.map(value => +value.toFixed(1)),
        luminanceAbove: +lumAbove.toFixed(1), luminanceBelow: +lumBelow.toFixed(1),
        relativeLuminance: +relative.toFixed(4), rgbDistance: +rgbDistance.toFixed(4),
        score, pass: score >= minimum
      };
    }
  }
  delete best.score;
  return best;
}

async function recordContrast(label, angle, file, sample, minimum = MIN_CONTRAST) {
  const contrast = await contrastAt(file, sample, minimum);
  check(`${label}.${angle}.readable`, contrast.pass, {
    ...contrast,
    waterline: sample.waterline,
    fillL: sample.fillL
  });
  return contrast;
}

async function captureBedroom() {
  await withGame(async ({ evaluate }) => {
    await evaluate(installPageApi);
    await evaluate(String.raw`(() => {
      const q = window.__qa;
      const THREE = q.THREE;
      const deg = THREE.MathUtils.degToRad;
      const stage = new THREE.Vector3(.15, 1.25, .55);
      window.__lq = {
        stage,
        prepare(id) {
          const prop = q.prop(id);
          if (!prop) return { error: 'unknown prop ' + id };
          if (q.physics.hand.has('mouse')) q.physics.release('mouse', false, 'input');
          q.place(prop, stage.clone());
          q.tick(2);
          const grabbed = q.grabMouse('mouse', prop);
          q.tick(4);
          return { grabbed };
        },
        hold(id, tiltDeg, frames = 90) {
          const prop = q.prop(id);
          const orientation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), deg(tiltDeg));
          for (let i = 0; i < frames; i++) {
            q.aimMouse('mouse', stage.clone(), orientation);
            q.tick(1);
          }
          return { fillL: prop.liquid?.fillL };
        },
        pour(id, frames = 150) {
          const prop = q.prop(id);
          const before = prop.liquid?.fillL ?? 0;
          const orientation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), deg(82));
          let ticks = 0;
          while (ticks++ < frames) {
            q.aimMouse('mouse', stage.clone(), orientation);
            q.tick(1);
            if ((prop.liquid?.fillL ?? 0) <= before * .55 || (prop.liquid?.fillL ?? 0) <= .005) break;
          }
          return { ticks, fillL: prop.liquid?.fillL };
        },
        capture(id) {
          const prop = q.prop(id);
          const surface = q.liquidSurface(prop);
          const water = surface
            ? surface.center.clone().addScaledVector(surface.normal, surface.offset)
            : new THREE.Vector3().copy(prop.body.position);
          const eye = water.clone().add(new THREE.Vector3(.30, .02, 0));
          q.capture(eye, water, {});
          const projected = water.clone().project(q.camera);
          const canvas = q.scene.renderer.domElement;
          return {
            x: (projected.x * .5 + .5) * canvas.width,
            y: (-projected.y * .5 + .5) * canvas.height,
            waterline: water.toArray(),
            fillL: prop.liquid?.fillL
          };
        }
      };
    })()`);

    for (const { id, label } of [
      { id: 'desk-water-bottle', label: 'desk-water-bottle' },
      { id: 'wde_137', label: 'alcohol-bottle' }
    ]) {
      const prepared = await evaluate(`window.__lq.prepare(${JSON.stringify(id)})`);
      if (!prepared?.grabbed) { check(`${label}.grabbed`, false, prepared); continue; }
      let tiltedFill = 0;
      for (const [angle, tilt, frames] of [['upright', 0, 100], ['tilted-30', 30, 100], ['tilted-60', 60, 100]]) {
        const held = await evaluate(`window.__lq.hold(${JSON.stringify(id)}, ${tilt}, ${frames})`);
        const sample = await evaluate(`window.__lq.capture(${JSON.stringify(id)})`);
        const file = await saveFrames(evaluate, `${label}-${angle}`);
        sample.fillL = held.fillL;
        if (angle === 'tilted-60') tiltedFill = held.fillL;
        await recordContrast(label, angle, file, sample);
      }
      const poured = await evaluate(`window.__lq.pour(${JSON.stringify(id)})`);
      const sample = await evaluate(`window.__lq.capture(${JSON.stringify(id)})`);
      const file = await saveFrames(evaluate, `${label}-after-pour`);
      sample.fillL = poured.fillL;
      await recordContrast(label, 'after-pour', file, sample);
      check(`${label}.pourDropped`, poured.fillL < tiltedFill - .003,
        { before: tiltedFill, after: poured.fillL, ticks: poured.ticks });
    }
  });
}

async function withVenue(venue, run) {
  const httpPort = await freePort();
  const cdpPort = await freePort();
  const server = await serveDist(DIST, httpPort);
  const browser = await launchChromium(cdpPort, { gpu: 'swiftshader', width: 1280, height: 720 });
  let page;
  try {
    page = await openPage(cdpPort, `${server.url}?perf&venue=${venue}`, {
      onLog: text => { if (/^EXCEPTION /.test(text)) result.pageErrors = [...(result.pageErrors ?? []), text]; }
    });
    await page.waitFor('document.readyState !== "loading"', 30000, 'page load');
    await page.waitFor('Boolean(window.__wde?.date?.active?.())', 180000, 'venue active');
    // The date entry uses a camera-mounted black fade. Waiting only for
    // `active()` caught the bistro mid-fade, so its first close-up rendered a
    // flat dark frame and the wine looked empty. Wait until the coordinator has
    // finished the fade before freezing the render loop.
    await page.waitFor('!window.__wde.date.starting()', 60000, 'date entry fade');
    await sleep(160);
    await page.evaluate('window.__wde.menu.close()');
    // Freeze A-Frame's render loop so the close-up render below stays on the
    // canvas for the compositor screenshot; the venue tick is driven by hand.
    await page.evaluate('window.__wde.scene.pause()');
    // A warm-up can leave the camera on the fade-only layer; restore layer 0
    // so the venue geometry is renderable for the captures.
    await page.evaluate('window.__wde.scene.camera.layers.mask = 1');
    await run({ evaluate: page.evaluate.bind(page), page });
  } finally {
    try { await page?.close(); } catch { /* already gone */ }
    browser.close();
    server.close();
    await sleep(80);
  }
}

async function captureVenue(venue, objectName, label, side = [.30, 0], minimum = MIN_CONTRAST) {
  await withVenue(venue, async ({ evaluate, page }) => {
    await evaluate(String.raw`(() => {
      const THREE = window.AFRAME.THREE;
      const wde = window.__wde;
      const stage = wde.date.active();
      const deg = THREE.MathUtils.degToRad;
      let object = null;
      stage.group.traverse(candidate => {
        if (!object && candidate.name === ${JSON.stringify(objectName)} &&
            candidate.type === 'Group' && candidate.position.y > .5) object = candidate;
      });
      if (!object) return;
      let surfaceMaterial = null;
      let surfaceMesh = null;
      object.traverse(mesh => {
        if (surfaceMaterial || !mesh.isMesh) return;
        const material = mesh.material;
        const source = material && material.onBeforeCompile && material.onBeforeCompile.toString();
        if (source && source.includes('liquidCenter')) { surfaceMaterial = material; surfaceMesh = mesh; }
      });
      const centre = object.getWorldPosition(new THREE.Vector3());
      const stagePoint = centre.clone().add(new THREE.Vector3(0, .22, 0));
      const view = { ...wde.date.getView(), worldDelta: 1 / 72, time: 2 };
      const ray = new THREE.Raycaster(centre.clone().add(new THREE.Vector3(0, 0, .4)),
        new THREE.Vector3(0, 0, -1));
      const camera = wde.scene.camera;
      window.__vq = {
        object, centre, stagePoint, view, ray, camera, surfaceMaterial, surfaceMesh,
        grabbed: false,
        side: new THREE.Vector3(.30, .02, 0),
        setSide(x, z) { this.side.set(x, .02, z); },
        grab() {
          // Closed-hand grab without a wrist: press would seat the vessel in
          // the tracked-hand grip and rotate the wine glass on its side before
          // the waterline capture. grabNear also prefers the smaller of two
          // overlapping bodies, so the bar bottle wins over its ice bucket.
          this.grabbed = stage.grabNear('mouse', centre.clone(), new THREE.Quaternion(),
            ray.ray.origin.clone(), undefined, .07);
          return this.grabbed;
        },
        tick(frames, tiltDeg) {
          const tilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), deg(tiltDeg));
          for (let i = 0; i < frames; i++) {
            stage.move('mouse', ray, tilt, stagePoint.clone());
            stage.tick(1 / 72, this.view);
            this.view.time += 1 / 72;
          }
        },
        surface() {
          if (!this.surfaceMaterial) return null;
          const shader = { uniforms: {}, vertexShader: '#include <begin_vertex>', fragmentShader: '#include <color_fragment>' };
          this.surfaceMaterial.onBeforeCompile(shader);
          return {
            center: shader.uniforms.liquidCenter.value.clone(),
            normal: shader.uniforms.liquidNormal.value.clone(),
            offset: shader.uniforms.liquidOffset.value,
            visible: this.surfaceMesh?.parent?.visible ?? null
          };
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
          const projected = water.clone().project(camera);
          const canvas = wde.scene.renderer.domElement;
          return {
            x: (projected.x * .5 + .5) * canvas.width,
            y: (-projected.y * .5 + .5) * canvas.height,
            waterline: water.toArray(),
            offset: surface?.offset ?? null
          };
        }
      };
    })()`);
    const exists = await evaluate('Boolean(window.__vq)');
    if (!exists) { check(`${label}.found`, false); return; }
    await evaluate(`window.__vq.setSide(${Number(side[0])}, ${Number(side[1])})`);
    const grabbed = await evaluate('window.__vq.grab()');
    if (!grabbed) { check(`${label}.grabbed`, false); return; }
    await evaluate('window.__vq.tick(120, 0)');
    for (const [angle, tilt, frames] of [['upright', 0, 120], ['tilted-30', 30, 120], ['tilted-60', 60, 120]]) {
      await evaluate(`window.__vq.tick(${frames}, ${tilt})`);
      await evaluate('window.__vq.capture()');
      await page.screenshot();
      const sample = await evaluate('window.__vq.capture()');
      await sleep(120);
      const file = await saveBuffer(await page.screenshot(), `${label}-${angle}`);
      await recordContrast(label, angle, file, sample, minimum);
    }
    const before = await evaluate('window.__vq.surface()');
    await evaluate('window.__vq.tick(240, 86)');
    const after = await evaluate('window.__vq.surface()');
    await evaluate('window.__vq.capture()');
    await page.screenshot();
    const sample = await evaluate('window.__vq.capture()');
    await sleep(120);
    const file = await saveBuffer(await page.screenshot(), `${label}-after-pour`);
    await recordContrast(label, 'after-pour', file, sample, minimum);
    check(`${label}.pourDropped`, Boolean(after && (after.visible === false ||
      (before?.visible !== false && after.offset < before.offset - .001))),
      { before, after });
    await evaluate('window.__wde.date.active().release("mouse", false)');
  });
}

await captureBedroom();
await captureVenue('bistro', 'cantina-wine-glass', 'wine-glass', [0, .30], WINE_CONTRAST);
// The bar bottle lives inside the ice bucket; the pointer grab now prefers the
// smaller overlapping body (see `press` in date/venue.js) instead of lifting
// the bucket through it. Capture the real Boteco bottle, not a bistro stand-in.
await captureVenue('bar', 'bar-bottle', 'bar-bottle', [0, .30]);

if (result.pageErrors?.length) result.pass = false;
console.log(JSON.stringify(result, null, 2));
if (!result.pass) process.exitCode = 1;
