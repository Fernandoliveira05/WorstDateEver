#!/usr/bin/env node
// Verifies the bar restroom door against the authored boteco room geometry.
//
//   npx vite build --outDir /tmp/wde-doors
//   node tools/game-qa/bar-doors.mjs --dist /tmp/wde-doors
//
// The script raycasts the room mesh around the restroom wall to find the real
// door opening, measures the closed/open door leaf, saves evidence screenshots
// to docs/evidence/bar-doors/ and exits non-zero when any check fails.

import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { freePort } from './lib/harness.mjs';
import { launchChromium, openPage, serveDist } from '../perf/cdp-session.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf('--' + name);
  return index >= 0 ? args[index + 1] : fallback;
};
const positional = args.find((value, index) =>
  !value.startsWith('--') && !(index > 0 && args[index - 1].startsWith('--')));
const dist = resolve(option('dist', positional ?? 'dist'));
const outDir = resolve(option('out', 'docs/evidence/bar-doors'));
const gpu = option('gpu', 'gl');

const EPS = 1e-7;
const TOLERANCE_SIDE = .02;
const TOLERANCE_HINGE = .01;
const TOLERANCE_SIGN = .05;
const PENETRATION_SHRINK = .001;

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

function inspectBarScene() {
  const stage = window.__wde.date.active();
  const THREE = AFRAME.THREE;
  const door = stage.mechanisms.get('venue-door-restroom');
  if (!door) throw new Error('venue-door-restroom mechanism is missing');
  const pivot = door.object;
  const root = stage.group;
  root.updateMatrixWorld(true);

  const boxFromList = (min, max) => ({ min, max });
  const extend = (box, v) => {
    for (let i = 0; i < 3; i++) {
      box.min[i] = Math.min(box.min[i], v.getComponent(i));
      box.max[i] = Math.max(box.max[i], v.getComponent(i));
    }
  };
  const emptyBox = () => ({ min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] });

  function leafMeshes() {
    const result = [];
    pivot.traverse(node => {
      if (!node.isMesh) return;
      let cursor = node;
      while (cursor && cursor !== pivot) {
        if (cursor.name === 'venue-door-handle') return;
        cursor = cursor.parent;
      }
      result.push(node);
    });
    return result;
  }

  function leafBounds() {
    const world = emptyBox();
    const local = emptyBox();
    const inversePivot = new THREE.Matrix4().copy(pivot.matrixWorld).invert();
    const v = new THREE.Vector3();
    for (const mesh of leafMeshes()) {
      mesh.updateWorldMatrix(true, false);
      const position = mesh.geometry.getAttribute('position');
      for (let i = 0; i < position.count; i++) {
        v.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
        extend(world, v);
        v.applyMatrix4(inversePivot);
        extend(local, v);
      }
    }
    return { world, local };
  }

  const closed = leafBounds();
  const center = closed.world.min.map((value, i) => (value + closed.world.max[i]) / 2);
  const region = {
    min: [center[0] - .55, -.15, center[2] - .92],
    max: [center[0] + .55, 2.75, center[2] + .92]
  };
  const overlapsRegion = (min, max) => !(max[0] < region.min[0] || min[0] > region.max[0] ||
    max[1] < region.min[1] || min[1] > region.max[1] ||
    max[2] < region.min[2] || min[2] > region.max[2]);

  const architecture = root.getObjectByName('Venue architecture');
  if (!architecture) throw new Error('Venue architecture group is missing');
  const roomTris = [];
  const roomMeshes = [];
  const v = new THREE.Vector3();
  let meshCount = 0;
  architecture.traverse(node => {
    if (!node.isMesh || Array.isArray(node.material)) return;
    if (!String(node.material?.name ?? '').startsWith('Boteco_')) return;
    meshCount++;
    const geometry = node.geometry;
    const position = geometry.getAttribute('position');
    if (!position) return;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const meshBox = geometry.boundingBox.clone().applyMatrix4(node.matrixWorld);
    if (!overlapsRegion(meshBox.min.toArray(), meshBox.max.toArray())) return;
    const index = geometry.getIndex();
    const triangleCount = (index ? index.count : position.count) / 3;
    let kept = 0;
    for (let t = 0; t < triangleCount; t++) {
      const ia = index ? index.getX(t * 3) : t * 3;
      const ib = index ? index.getX(t * 3 + 1) : t * 3 + 1;
      const ic = index ? index.getX(t * 3 + 2) : t * 3 + 2;
      const tri = [];
      const min = [Infinity, Infinity, Infinity];
      const max = [-Infinity, -Infinity, -Infinity];
      for (const vertex of [ia, ib, ic]) {
        v.fromBufferAttribute(position, vertex).applyMatrix4(node.matrixWorld);
        const p = [v.x, v.y, v.z];
        tri.push(p);
        for (let i = 0; i < 3; i++) {
          min[i] = Math.min(min[i], p[i]);
          max[i] = Math.max(max[i], p[i]);
        }
      }
      if (!overlapsRegion(min, max)) continue;
      roomTris.push(tri);
      kept++;
    }
    roomMeshes.push({ name: node.name, material: node.material.name, triangles: kept });
  });

  const signs = [];
  root.traverse(node => {
    if (!node.isMesh) return;
    const image = node.material?.map?.image;
    if (!image || image.width !== 208 || image.height !== 72) return;
    const box = new THREE.Box3().setFromObject(node);
    signs.push({
      position: node.position.toArray(),
      rotationY: node.rotation.y,
      size: [node.geometry.parameters?.width, node.geometry.parameters?.height],
      min: box.min.toArray(),
      max: box.max.toArray(),
      center: box.getCenter(new THREE.Vector3()).toArray()
    });
  });

  return {
    region,
    roomMeshCount: meshCount,
    roomMeshes,
    roomTriangles: roomTris.length,
    roomTris,
    leafLocal: closed.local,
    leafClosed: closed.world,
    matrixClosed: pivot.matrixWorld.elements.slice(),
    sign: signs[0] ?? null,
    signCount: signs.length,
    doorValue: door.value
  };
}

function inspectOpenDoor() {
  const stage = window.__wde.date.active();
  const THREE = AFRAME.THREE;
  const door = stage.mechanisms.get('venue-door-restroom');
  const pivot = door.object;
  stage.group.updateMatrixWorld(true);
  pivot.updateWorldMatrix(true, true);

  const box = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  const v = new THREE.Vector3();
  pivot.traverse(node => {
    if (!node.isMesh) return;
    let cursor = node;
    while (cursor && cursor !== pivot) {
      if (cursor.name === 'venue-door-handle') return;
      cursor = cursor.parent;
    }
    node.updateWorldMatrix(true, false);
    const position = node.geometry.getAttribute('position');
    for (let i = 0; i < position.count; i++) {
      v.fromBufferAttribute(position, i).applyMatrix4(node.matrixWorld);
      for (let k = 0; k < 3; k++) {
        box.min[k] = Math.min(box.min[k], v.getComponent(k));
        box.max[k] = Math.max(box.max[k], v.getComponent(k));
      }
    }
  });
  return {
    leafOpen: box,
    matrixOpen: pivot.matrixWorld.elements.slice(),
    doorValue: door.value,
    latched: door.latched
  };
}

// --- Geometry helpers (Node side) ------------------------------------------
function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }

function xHitsAt(tris, z, y) {
  const hits = [];
  for (const [a, b, c] of tris) {
    const d = (b[1] - c[1]) * (a[2] - c[2]) + (c[2] - b[2]) * (a[1] - c[1]);
    if (Math.abs(d) < 1e-12) continue;
    const u = ((b[1] - c[1]) * (z - c[2]) + (c[2] - b[2]) * (y - c[1])) / d;
    const w = ((c[1] - a[1]) * (z - c[2]) + (a[2] - c[2]) * (y - c[1])) / d;
    const q = 1 - u - w;
    if (u < -1e-9 || w < -1e-9 || q < -1e-9) continue;
    hits.push(u * a[0] + w * b[0] + q * c[0]);
  }
  return hits.sort((left, right) => right - left);
}

function findOpening(tris, seedZ, seedY) {
  const open = (z, y) => xHitsAt(tris, z, y).length === 0;
  if (!open(seedZ, seedY)) {
    throw new Error(`wall opening is blocked at the closed door centre (${seedZ.toFixed(3)}, ${seedY.toFixed(3)}); baked door geometry may still be present`);
  }
  const boundary = direction => {
    const step = .004;
    let openPoint = 0;
    let blockedPoint = null;
    for (let distance = step; distance <= 2.2; distance += step) {
      const z = seedZ + direction[1] * distance;
      const y = seedY + direction[0] * distance;
      if (!open(z, y)) { blockedPoint = distance; break; }
      openPoint = distance;
    }
    if (blockedPoint === null) throw new Error('opening boundary was not found within 2.2 m');
    let low = openPoint;
    let high = blockedPoint;
    for (let i = 0; i < 52; i++) {
      const mid = (low + high) / 2;
      const z = seedZ + direction[1] * mid;
      const y = seedY + direction[0] * mid;
      if (open(z, y)) low = mid;
      else high = mid;
    }
    return low;
  };
  const zMin = seedZ - boundary([0, -1]);
  const zMax = seedZ + boundary([0, 1]);
  const yMin = seedY - boundary([-1, 0]);
  const yMax = seedY + boundary([1, 0]);

  // Horizontal edges are the wall faces: cast just outside the empty rectangle.
  const wallHits = xHitsAt(tris, zMin - .003, seedY).concat(xHitsAt(tris, zMax + .003, seedY));
  const wallXMin = Math.min(...wallHits);
  const wallXMax = Math.max(...wallHits);
  if (!Number.isFinite(wallXMin) || !Number.isFinite(wallXMax)) throw new Error('could not determine wall depth around the opening');

  // Cast the same grid from the room side and from the restroom side. A ray
  // segment crossing the wall slab is blocked when any room triangle lies on it.
  const slabMin = wallXMin - .25;
  const slabMax = wallXMax + .25;
  const blockedFrom = (z, y, fromRoom) => {
    const origin = fromRoom ? slabMax : slabMin;
    const end = fromRoom ? slabMin : slabMax;
    return xHitsAt(tris, z, y).some(x => fromRoom
      ? x <= origin && x >= end
      : x >= origin && x <= end);
  };

  // Sample the rectangle and verify the whole opening is empty.
  let interiorBlocked = 0;
  let samples = 0;
  const inset = .005;
  for (let zi = 0; zi < 24; zi++) {
    for (let yi = 0; yi < 32; yi++) {
      const z = zMin + inset + (zMax - zMin - 2 * inset) * (zi / 23);
      const y = yMin + inset + (yMax - yMin - 2 * inset) * (yi / 31);
      samples++;
      if (blockedFrom(z, y, true) || blockedFrom(z, y, false)) interiorBlocked++;
    }
  }
  const cornersOpen = [
    [zMin + .002, yMin + .002], [zMax - .002, yMin + .002],
    [zMin + .002, yMax - .002], [zMax - .002, yMax - .002]
  ].every(([z, y]) => open(z, y));

  // Dense grid verification from both sides around the opening (1 cm pitch).
  let bothSidesSamples = 0;
  let bothSidesMismatch = 0;
  for (let z = zMin - .1; z <= zMax + .1; z += .01) {
    for (let y = Math.max(0, yMin - .1); y <= yMax + .1; y += .01) {
      const blockedFromRoom = blockedFrom(z, y, true);
      const blockedFromRestroom = blockedFrom(z, y, false);
      bothSidesSamples++;
      if (blockedFromRoom !== blockedFromRestroom) bothSidesMismatch++;
    }
  }

  const centerZ = (zMin + zMax) / 2;
  const centerY = (yMin + yMax) / 2;
  return {
    min: [wallXMin, yMin, zMin],
    max: [wallXMax, yMax, zMax],
    wallX: [wallXMin, wallXMax],
    slabX: [slabMin, slabMax],
    zMin, zMax, yMin, yMax,
    width: zMax - zMin,
    height: yMax - yMin,
    center: [(wallXMin + wallXMax) / 2, centerY, centerZ],
    centerZ, centerY,
    cornersOpen,
    interiorBlocked,
    interiorSamples: samples,
    gridSamples: bothSidesSamples,
    gridMismatch: bothSidesMismatch
  };
}

// Transform a local point by a column-major THREE matrixWorld elements array.
function transformPoint(m, p) {
  const x = p[0], y = p[1], z = p[2];
  const w = m[3] * x + m[7] * y + m[11] * z + m[15];
  return [
    (m[0] * x + m[4] * y + m[8] * z + m[12]) / w,
    (m[1] * x + m[5] * y + m[9] * z + m[13]) / w,
    (m[2] * x + m[6] * y + m[10] * z + m[14]) / w
  ];
}

// SAT triangle vs oriented box computed from a pivot matrix and local box.
function triangleIntersectsObb(tri, matrix, localBox, shrink) {
  const centerLocal = localBox.min.map((value, i) => (value + localBox.max[i]) / 2);
  const half = localBox.min.map((value, i) => (localBox.max[i] - value) / 2 - shrink);
  if (half.some(value => value <= 0)) return false;
  const center = transformPoint(matrix, centerLocal);
  // Columns of the rotation part of matrixWorld.
  const axes = [
    [matrix[0], matrix[1], matrix[2]],
    [matrix[4], matrix[5], matrix[6]],
    [matrix[8], matrix[9], matrix[10]]
  ];
  for (const axis of axes) {
    const length = Math.hypot(...axis);
    for (let i = 0; i < 3; i++) axis[i] /= length;
  }
  // Transform triangle into the OBB local frame.
  const local = tri.map(vertex => {
    const d = sub(vertex, center);
    return [dot(d, axes[0]), dot(d, axes[1]), dot(d, axes[2])];
  });
  const a = local[0], b = local[1], c = local[2];
  const edges = [sub(b, a), sub(c, b), sub(a, c)];
  const normal = cross(edges[0], sub(c, a));
  const candidates = [[1, 0, 0], [0, 1, 0], [0, 0, 1], normal];
  for (const axis of [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) {
    for (const edge of edges) {
      const candidate = cross(axis, edge);
      if (Math.hypot(...candidate) > 1e-9) candidates.push(candidate);
    }
  }
  for (const axis of candidates) {
    const length = Math.hypot(...axis);
    if (length < 1e-9) continue;
    const nx = axis[0] / length, ny = axis[1] / length, nz = axis[2] / length;
    const p = local.map(v => v[0] * nx + v[1] * ny + v[2] * nz);
    const radius = Math.abs(nx) * half[0] + Math.abs(ny) * half[1] + Math.abs(nz) * half[2];
    if (Math.max(...p) < -radius - EPS || Math.min(...p) > radius + EPS) return false;
  }
  return true;
}

function countPenetrations(tris, matrix, localBox, shrink) {
  let count = 0;
  for (const tri of tris) if (triangleIntersectsObb(tri, matrix, localBox, shrink)) count++;
  return count;
}

function boxCenter(box) {
  return box.min.map((value, i) => (value + box.max[i]) / 2);
}

function sideMargin(leafMin, leafMax, openingMin, openingMax) {
  const minGap = Math.max(0, leafMin - openingMin);
  const minOverlap = Math.max(0, openingMin - leafMin);
  const maxGap = Math.max(0, openingMax - leafMax);
  const maxOverlap = Math.max(0, leafMax - openingMax);
  return {
    minGap, minOverlap, maxGap, maxOverlap,
    gap: Math.max(minGap, maxGap),
    overlap: Math.max(minOverlap, maxOverlap)
  };
}

async function main() {
  await mkdir(outDir, { recursive: true });
  const server = await serveDist(dist, 0);
  let browser;
  let page;
  try {
    browser = await launchChromium(await freePort(), { gpu, width: 1000, height: 700 });
    page = await openPage(browser.cdpPort, server.url + '?perf&venue=bar');
    await page.waitFor("document.getElementById('loading')?.hidden && !!window.__wde?.date?.active() && !window.__wde.date.starting()",
      150000, 'bar venue');

    const closed = await page.evaluate(`(${inspectBarScene})()`);
    const opening = findOpening(closed.roomTris, boxCenter(closed.leafClosed)[2], boxCenter(closed.leafClosed)[1]);
    const leafClosed = closed.leafClosed;

    const center = opening.center;
    const closedFront = { eye: [0.05, 1.5, opening.centerZ], at: [opening.wallX[1] + .05, 1.2, opening.centerZ] };
    const closedOblique = { eye: [0.55, 1.75, opening.centerZ + .55], at: [opening.wallX[1] + .03, 1.22, opening.centerZ - .08] };
    const shots = [
      ['closed-front.png', closedFront],
      ['closed-oblique.png', closedOblique]
    ];
    for (const [name, view] of shots) {
      const png = await page.evaluate(`(${renderShot})(window.__wde.scene, ${JSON.stringify(view.eye)}, ${JSON.stringify(view.at)})`);
      await writeFile(resolve(outDir, name), Buffer.from(png, 'base64'));
    }

    const targetAngle = -Math.PI * 80 / 180;
    await page.evaluate(`(() => {
      const door = window.__wde.date.active().mechanisms.get('venue-door-restroom');
      door.unlatch();
      door.drive(${targetAngle}, { force: true });
      // Step the mechanism directly: the venue tick releases the scripted
      // drive every frame unless a bathroom event is on screen.
      for (let i = 0; i < 460; i++) door.step(1 / 72);
      door.sync();
      return door.value;
    })()`);
    const opened = await page.evaluate(`(${inspectOpenDoor})()`);
    const openShot = { eye: [0.55, 1.75, opening.centerZ + .55], at: [opening.wallX[1] + .03, 1.22, opening.centerZ - .08] };
    {
      const png = await page.evaluate(`(${renderShot})(window.__wde.scene, ${JSON.stringify(openShot.eye)}, ${JSON.stringify(openShot.at)})`);
      await writeFile(resolve(outDir, 'open-80.png'), Buffer.from(png, 'base64'));
    }

    const localBox = closed.leafLocal;
    // Hinge axis point on the leaf: closes to the pivot axis (local origin) in
    // x/z, at mid height. With a thickness offset the axis sits on one face,
    // which is the face corner that must stay fixed while the slab swings.
    const closestToAxis = (value, min, max) => Math.min(max, Math.max(min, value));
    const hingeLocal = [
      closestToAxis(0, localBox.min[0], localBox.max[0]),
      (localBox.min[1] + localBox.max[1]) / 2,
      closestToAxis(0, localBox.min[2], localBox.max[2])
    ];
    const hingeClosed = transformPoint(closed.matrixClosed, hingeLocal);
    const hingeOpen = transformPoint(opened.matrixOpen, hingeLocal);
    const hingeDrift = Math.hypot(...sub(hingeOpen, hingeClosed));

    const horizontal = sideMargin(leafClosed.min[2], leafClosed.max[2], opening.zMin, opening.zMax);
    const vertical = sideMargin(leafClosed.min[1], leafClosed.max[1], opening.yMin, opening.yMax);
    const closedPenetrations = countPenetrations(closed.roomTris, closed.matrixClosed, localBox, PENETRATION_SHRINK);
    const openPenetrations = countPenetrations(closed.roomTris, opened.matrixOpen, localBox, PENETRATION_SHRINK);

    const signHorizontalOffset = closed.sign
      ? Math.abs(boxCenter({ min: closed.sign.min, max: closed.sign.max })[2] - opening.centerZ)
      : Infinity;

    const checks = {
      openingFound: opening.width > .5 && opening.height > 1.5 && opening.cornersOpen &&
        opening.interiorBlocked === 0 && opening.gridMismatch === 0,
      closedLeafInsideOpening: horizontal.gap <= TOLERANCE_SIDE && horizontal.overlap <= TOLERANCE_SIDE &&
        vertical.gap <= TOLERANCE_SIDE && vertical.overlap <= TOLERANCE_SIDE,
      hingeEdgeStaysPut: hingeDrift < TOLERANCE_HINGE,
      openLeafDoesNotPenetrateWall: openPenetrations === 0,
      closedLeafDoesNotPenetrateWall: closedPenetrations === 0,
      noWcSign: closed.signCount === 0
    };
    const failures = Object.entries(checks).filter(([, ok]) => !ok).map(([name]) => name);
    const report = {
      opening: {
        worldBBox: { min: opening.min, max: opening.max },
        wallX: opening.wallX,
        zRange: [opening.zMin, opening.zMax],
        yRange: [opening.yMin, opening.yMax],
        width: opening.width,
        height: opening.height,
        centerZ: opening.centerZ,
        cornersOpen: opening.cornersOpen,
        interiorBlocked: opening.interiorBlocked,
        bothSidesGridMismatch: opening.gridMismatch
      },
      leafClosed: { min: leafClosed.min, max: leafClosed.max, size: leafClosed.max.map((v, i) => v - leafClosed.min[i]) },
      leafOpen: {
        min: opened.leafOpen.min,
        max: opened.leafOpen.max,
        angleDeg: opened.doorValue * 180 / Math.PI,
        hingeClosed,
        hingeOpen,
        hingeDrift
      },
      margins: { horizontal, vertical },
      wallPenetration: { closedTriangles: closedPenetrations, openTriangles: openPenetrations, tolerance: PENETRATION_SHRINK },
      sign: {
        present: closed.sign,
        horizontalOffset: signHorizontalOffset
      },
      geometry: {
        roomMeshes: closed.roomMeshCount,
        regionTriangles: closed.roomTriangles,
        meshes: closed.roomMeshes
      },
      screenshots: shots.map(([name]) => resolve(outDir, name)).concat(resolve(outDir, 'open-80.png')),
      checks,
      failures
    };
    console.log(JSON.stringify(report, null, 2));
    if (failures.length) {
      console.error('FAILED: ' + failures.join(', '));
      process.exitCode = 1;
    } else {
      console.log('PASS: bar restroom door checks');
    }
  } finally {
    try { await page?.close(); } catch { /* already closed */ }
    browser?.close();
    server.close();
  }
}

main().catch(error => {
  console.error(error?.stack ?? error);
  process.exitCode = 1;
});
