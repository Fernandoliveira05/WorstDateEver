#!/usr/bin/env node
// See-through liquid vessels in the running bedroom.
//
// Stages every bedroom LiquidContainer that owns a transparent shell, captures
// it upright, tilted 45 degrees and after pouring, and asserts numerically:
// the gravity surface stays level, pour reduces the fill, and the running
// shell materials are transparent with the catalog opacity and draw order.
//
// Usage:
//   npx vite build --outDir dist-liquid
//   WDE_QA_DIST=dist-liquid node tools/game-qa/liquid-glass.mjs

import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { runScenario } from './lib/harness.mjs';
import { installPageApi } from './lib/page-api.mjs';

const ROOT = new URL('../../', import.meta.url).pathname;
const EVIDENCE = join(ROOT, 'docs/evidence/interaction-framework/liquids');

const VESSELS = [
  { id: 'desk-water-bottle', label: 'desk-water-bottle', pourable: true },
  { id: 'wde_137', label: 'alcohol-bottle', pourable: true },
  // A lava lamp is not a dynamic prop: its wax is the visible liquid and a
  // free surface would hide it. Capture its see-through glass in place.
  { id: 'Luminária de lava', label: 'lava-lamp', static: true }
];

async function saveFrames(evaluate, name) {
  const frames = await evaluate('window.__qa.frames.splice(0)');
  if (!frames.length) throw new Error('No render checkpoint for ' + name);
  const images = frames.map(frame => Buffer.from(frame, 'base64'));
  let png = images[0];
  if (images.length > 1) {
    const { width, height } = await sharp(png).metadata();
    const gutter = 4;
    png = await sharp({ create: {
      width: (width + gutter) * images.length - gutter, height,
      channels: 3, background: '#231f25'
    } }).composite(images.map((input, index) => ({
      input, left: index * (width + gutter), top: 0
    }))).png().toBuffer();
  }
  await mkdir(EVIDENCE, { recursive: true });
  const file = join(EVIDENCE, `${name}.png`);
  await writeFile(file, png);
  return file;
}

await runScenario('liquid-glass', async ({ evaluate, pageErrors }) => {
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
        q.tick(3);
        return { grabbed, position: prop.body.position.toArray() };
      },
      hold(id, tiltDeg, frames = 100) {
        const prop = q.prop(id);
        const orientation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), deg(tiltDeg));
        for (let i = 0; i < frames; i++) {
          q.aimMouse('mouse', stage.clone(), orientation);
          q.tick(1);
        }
        return { position: prop.body.position.toArray(), fillL: prop.liquid?.fillL };
      },
      pour(id, before, frames = 160) {
        const prop = q.prop(id);
        const orientation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), deg(68));
        let ticks = 0;
        while (ticks++ < frames) {
          q.aimMouse('mouse', stage.clone(), orientation);
          q.tick(1);
          if ((prop.liquid?.fillL ?? 0) <= before * .62 || (prop.liquid?.fillL ?? 0) <= .005) break;
        }
        return { ticks, fillL: prop.liquid?.fillL };
      },
      read(id) {
        const prop = q.prop(id);
        const profile = prop.profile.modules.LiquidContainer;
        const surface = q.liquidSurface(prop);
        const shells = [];
        let hull = null;
        prop.object.traverse(object => {
          if (!object.isMesh) return;
          const materials = Array.isArray(object.material) ? object.material : [object.material];
          for (const material of materials) {
            if (!material) continue;
            if ((profile.shellMaterials ?? []).includes(material.name)) {
              shells.push({ name: material.name, transparent: material.transparent,
                opacity: material.opacity, depthWrite: material.depthWrite,
                renderOrder: material.renderOrder, meshRenderOrder: object.renderOrder,
                layer: object.layers.mask });
            }
            const hook = material.onBeforeCompile?.toString?.() ?? '';
            if (hook.includes('liquidCenter')) {
              hull = { depthWrite: material.depthWrite, opaque: material.transparent !== true,
                meshRenderOrder: object.renderOrder };
            }
          }
        });
        const cover = [profile.openingCover ?? []].flat()
          .map(name => ({ name, visible: prop.object.getObjectByName(name)?.visible ?? null }));
        return {
          fillL: prop.liquid?.fillL,
          surface: surface ? { normal: surface.normal.toArray(), offset: surface.offset } : null,
          shells, hull, cover
        };
      },
      capture(id) {
        const prop = q.prop(id);
        const centre = new THREE.Vector3().copy(prop.body.position);
        const eye = centre.clone().add(new THREE.Vector3(.38, .20, .52));
        q.capture(eye, centre.clone().add(new THREE.Vector3(0, -.01, 0)), {});
      },
      staticObject(name) {
        return q.bedroom.root.getObjectByName(name);
      },
      readStatic(name) {
        const object = this.staticObject(name);
        if (!object) return { error: 'unknown static object ' + name };
        const shells = [];
        object.traverse(mesh => {
          if (!mesh.isMesh) return;
          const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const material of materials) {
            if (!material || material.name !== 'Lava_Glass') continue;
            shells.push({ name: material.name, transparent: material.transparent,
              opacity: material.opacity, depthWrite: material.depthWrite });
          }
        });
        return { shells };
      },
      captureStatic(name) {
        const object = this.staticObject(name);
        if (!object) return false;
        const centre = object.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, .2, 0));
        const eye = centre.clone().add(new THREE.Vector3(.34, .18, -.52));
        q.capture(eye, centre, {});
        return true;
      }
    };
  })()`);

  const result = { pass: true, checks: {}, vessels: {}, evidence: [] };
  const check = (name, ok, detail) => {
    result.checks[name] = ok;
    if (!ok) result.pass = false;
    if (detail !== undefined) result.vessels[name] = detail;
  };
  const near = (a, b, tolerance) => Math.abs(a - b) <= tolerance;

  for (const vessel of VESSELS) {
    if (vessel.static) {
      const captured = await evaluate(`window.__lq.captureStatic(${JSON.stringify(vessel.id)})`);
      if (!captured) { check(`${vessel.label}.captured`, false); continue; }
      result.evidence.push(await saveFrames(evaluate, `${vessel.label}-in-place`));
      const shell = await evaluate(`window.__lq.readStatic(${JSON.stringify(vessel.id)})`);
      const glassOk = shell.shells?.length > 0 && shell.shells.every(entry =>
        entry.transparent === true && near(entry.opacity, .4, 1e-6) && entry.depthWrite === false);
      check(`${vessel.label}.glass`, glassOk, shell);
      continue;
    }
    const prepared = await evaluate(`window.__lq.prepare(${JSON.stringify(vessel.id)})`);
    if (!prepared?.grabbed) {
      check(`${vessel.label}.grabbed`, false, prepared);
      continue;
    }
    await evaluate(`window.__lq.hold(${JSON.stringify(vessel.id)}, 0, 120)`);
    await evaluate(`window.__lq.capture(${JSON.stringify(vessel.id)})`);
    result.evidence.push(await saveFrames(evaluate, `${vessel.label}-upright`));
    const upright = await evaluate(`window.__lq.read(${JSON.stringify(vessel.id)})`);

    await evaluate(`window.__lq.hold(${JSON.stringify(vessel.id)}, 45, 120)`);
    await evaluate(`window.__lq.capture(${JSON.stringify(vessel.id)})`);
    result.evidence.push(await saveFrames(evaluate, `${vessel.label}-tilted-45`));
    const tilted = await evaluate(`window.__lq.read(${JSON.stringify(vessel.id)})`);

    let poured = null;
    if (vessel.pourable) {
      poured = await evaluate(`window.__lq.pour(${JSON.stringify(vessel.id)}, ${tilted.fillL})`);
      await evaluate(`window.__lq.capture(${JSON.stringify(vessel.id)})`);
      result.evidence.push(await saveFrames(evaluate, `${vessel.label}-after-pour`));
      poured.read = await evaluate(`window.__lq.read(${JSON.stringify(vessel.id)})`);
    }

    const profile = await evaluate(`window.__qa.prop(${JSON.stringify(vessel.id)}).profile.modules.LiquidContainer`);
    const shells = [...upright.shells, ...tilted.shells, ...(poured?.read?.shells ?? [])];
    const shellOk = shells.length > 0 && shells.every(shell =>
      shell.transparent === true &&
      near(shell.opacity, profile.shellOpacity, 1e-6) &&
      shell.depthWrite === false &&
      shell.renderOrder === 2 &&
      shell.meshRenderOrder === 2);
    const hullOk = upright.hull && upright.hull.depthWrite === true &&
      upright.hull.opaque === true && upright.hull.meshRenderOrder === 1;
    const coverOk = upright.cover.every(entry => entry.visible !== true);
    const normalY = tilted.surface?.normal?.[1] ?? 0;
    const levelOk = normalY >= Math.cos(5 * Math.PI / 180);
    const pourOk = vessel.pourable
      ? poured && poured.read.fillL < tilted.fillL - .003
      : true;

    check(`${vessel.label}.shell`, shellOk,
      { shellOpacity: profile.shellOpacity, shells });
    check(`${vessel.label}.drawOrder`, Boolean(hullOk), upright.hull);
    check(`${vessel.label}.coverHidden`, coverOk, upright.cover);
    check(`${vessel.label}.surfaceLevel`, levelOk,
      { normalY, angleDeg: +(Math.acos(Math.min(1, normalY)) * 180 / Math.PI).toFixed(2) });
    check(`${vessel.label}.pourDropsFill`, pourOk,
      vessel.pourable ? { before: tilted.fillL, after: poured?.read?.fillL, ticks: poured?.ticks } : 'not pourable');
  }

  result.pageErrors = pageErrors;
  if (pageErrors.length) result.pass = false;
  result.evidence = [...new Set(result.evidence)];
  return result;
}, { viewport: { width: 1280, height: 720 } });
