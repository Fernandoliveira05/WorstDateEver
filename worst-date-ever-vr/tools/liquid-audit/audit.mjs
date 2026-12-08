/**
 * Audit every LiquidContainer against the real vessel mesh.
 *
 * The game draws the liquid as a lathe of the profile `interior` rings.  A ring
 * that is wider than the real inner wall lets the hull poke through the glass,
 * which is visible now that the shells are see-through.  This tool slices the
 * actual runtime mesh (GLB or code-built) in the same prop-local frame the
 * liquid group uses, measures the minimum inner radius per height, and fits a
 * conservative ring profile with a safety inset.
 *
 * Node only: `node tools/liquid-audit/audit.mjs [--write] [--fixture] [--json]`.
 */
import * as THREE from 'three';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadGlb } from './_glb.mjs';
import { interactableProfile, INTERACTABLE_IDS } from '../../src/interaction/profiles.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const profilesPath = path.join(root, 'content/shared/interaction-profiles.json');

const SIZE = {
  // Historical placement boxes (git 2725f9d^ foodStations): dead catalogue
  // entries still get the mesh they were authored against.
  cup: [.115, .18, .115],
  'venue-side-mug': [.14, .124, .10],
  'sake-flask': [.10, .28, .10],
  'shoyu-dish': [.18, .05, .18],
  'sushi-ramen': [.19, .12, .19],
  'sake-cup': [.065, .065, .065],
  'coffee-cup': [.16, .16, .16],
  'bistro-sauce': [.072, .18, .072],
  'wine-glass': [.089, .204, .092],
  'water-glass': [.080, .112, .080],
  'bar-bottle': [.065, .224, .065],
  'beer-mug': [.17, .25, .17],
  'hot-sauce': [.075, .21, .075],
  'bistro-mustard': [.065, .18, .065],
  'flower-vase': [.22, .35, .22]
};

const BEDROOM = {};
const GLBS = {};

async function glb(key, file) {
  GLBS[key] ??= await loadGlb(path.join(root, file));
  return GLBS[key];
}

function materialNames(mesh) {
  return (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).map(m => m?.name).filter(Boolean);
}

function collect(rootObject, frame = new THREE.Matrix4(), { onlyMaterials = null, skipAncestors = [] } = {}) {
  const meshes = [];
  rootObject.updateMatrixWorld(true);
  const inverse = frame.clone().invert();
  rootObject.traverse(node => {
    if (!node.isMesh) return;
    for (let p = node; p; p = p.parent) if (skipAncestors.includes(p.name)) return;
    if (onlyMaterials) {
      const names = materialNames(node);
      if (!names.some(name => onlyMaterials.includes(name))) return;
    }
    const matrix = inverse.clone().multiply(node.matrixWorld);
    meshes.push({ geometry: node.geometry, matrix, materials: materialNames(node) });
  });
  return meshes;
}

function applyMatrix(meshes, matrix) {
  return meshes.map(({ geometry, matrix: own, materials }) => ({ geometry, matrix: matrix.clone().multiply(own), materials }));
}

function onlyShells(meshes, shellMaterials) {
  if (!shellMaterials?.length) return meshes;
  return meshes.filter(({ materials = [] }) => materials.some(name => shellMaterials.includes(name)));
}

export function triangles(meshes) {
  const out = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (const { geometry, matrix } of meshes) {
    const position = geometry.getAttribute('position');
    const index = geometry.getIndex();
    const count = index ? index.count : position.count;
    for (let i = 0; i < count; i += 3) {
      const ia = index ? index.getX(i) : i;
      const ib = index ? index.getX(i + 1) : i + 1;
      const ic = index ? index.getX(i + 2) : i + 2;
      a.fromBufferAttribute(position, ia).applyMatrix4(matrix);
      b.fromBufferAttribute(position, ib).applyMatrix4(matrix);
      c.fromBufferAttribute(position, ic).applyMatrix4(matrix);
      out.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    }
  }
  return Float64Array.from(out);
}

export function bounds(tris) {
  const box = new THREE.Box3();
  for (let i = 0; i < tris.length; i += 3) box.expandByPoint(new THREE.Vector3(tris[i], tris[i + 1], tris[i + 2]));
  return box;
}

// Scan each welded component separately so toppings, stems, handles and lids
// cannot be mistaken for the rim of the vessel underneath them.
function baseShell(tris) {
  const roots = new Map();
  function root(key) {
    let parent = key;
    while (roots.has(parent)) parent = roots.get(parent);
    while (roots.has(key) && roots.get(key) !== parent) {
      const next = roots.get(key);
      roots.set(key, parent);
      key = next;
    }
    return parent;
  }
  const keys = [];
  let floor = Infinity, base;
  for (let i = 0; i < tris.length; i += 3) {
    const vertex = [tris[i], tris[i + 1], tris[i + 2]];
    const key = vertex.map(value => Math.round(value * 1e6)).join();
    keys.push(key);
    if (vertex[1] < floor) {
      floor = vertex[1];
      base = key;
    }
  }
  for (let i = 0; i < keys.length; i += 3) {
    const a = root(keys[i]);
    for (const key of [keys[i + 1], keys[i + 2]]) {
      const other = root(key);
      if (other !== a) roots.set(other, a);
    }
  }
  const bottom = root(base);
  const shell = [];
  for (let i = 0; i < keys.length; i += 3) {
    if (root(keys[i]) === bottom) shell.push(...tris.subarray(i * 3, i * 3 + 9));
  }
  return Float64Array.from(shell);
}

/** Segments where the horizontal plane y crosses each surface triangle. */
function segmentsAt(tris, y) {
  const segments = [];
  const epsilon = 1e-9;
  for (let i = 0; i < tris.length; i += 9) {
    const ys = [tris[i + 1], tris[i + 4], tris[i + 7]];
    const xs = [tris[i], tris[i + 3], tris[i + 6]];
    const zs = [tris[i + 2], tris[i + 5], tris[i + 8]];
    if ((ys[0] - y) * (ys[1] - y) >= 0 && (ys[1] - y) * (ys[2] - y) >= 0) continue;
    const crossings = [];
    for (const [j, k] of [[0, 1], [1, 2], [2, 0]]) {
      const d0 = ys[j] - y, d1 = ys[k] - y;
      if (Math.abs(d1 - d0) < epsilon) continue;
      if (d0 === 0 && d1 === 0) continue;
      if ((d0 <= 0 && d1 >= 0) || (d0 >= 0 && d1 <= 0)) {
        const t = d0 / (d0 - d1);
        if (t < -epsilon || t > 1 + epsilon) continue;
        crossings.push([xs[j] + (xs[k] - xs[j]) * t, zs[j] + (zs[k] - zs[j]) * t]);
      }
    }
    if (crossings.length === 2) {
      const [a, b] = crossings;
      if (Math.abs(a[0] - b[0]) > 1e-9 || Math.abs(a[1] - b[1]) > 1e-9) segments.push([a, b]);
    }
  }
  return segments;
}

const key = p => `${Math.round(p[0] * 1e6)},${Math.round(p[1] * 1e6)}`;

/** Stitch the plane's segments into closed contours. */
function stitch(segments) {
  const byKey = new Map();
  segments.forEach(([a, b], index) => {
    for (const p of [a, b]) {
      const k = key(p);
      if (!byKey.has(k)) byKey.set(k, []);
      byKey.get(k).push(index);
    }
  });
  const used = new Set();
  const loops = [];
  for (let start = 0; start < segments.length; start++) {
    if (used.has(start)) continue;
    used.add(start);
    const [a, b] = segments[start];
    const points = [a, b];
    let current = b;
    let guard = 0;
    while (guard++ < segments.length) {
      const candidates = byKey.get(key(current)) ?? [];
      const next = candidates.find(index => !used.has(index));
      if (next === undefined) break;
      used.add(next);
      const [c, d] = segments[next];
      current = key(c) === key(current) ? d : c;
      if (key(current) === key(points[0])) break;
      points.push(current);
    }
    if (points.length >= 3) loops.push(points);
  }
  return loops;
}

export function polygonArea(points) {
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const [x0, z0] = points[i], [x1, z1] = points[(i + 1) % points.length];
    area += x0 * z1 - x1 * z0;
  }
  return area * .5;
}

function pointInPolygon([x, z], points) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, zi] = points[i], [xj, zj] = points[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function loopCentroid(points) {
  let area = 0, x = 0, z = 0;
  for (let i = 0; i < points.length; i++) {
    const [x0, z0] = points[i], [x1, z1] = points[(i + 1) % points.length];
    const cross = x0 * z1 - x1 * z0;
    area += cross;
    x += (x0 + x1) * cross;
    z += (z0 + z1) * cross;
  }
  area *= .5;
  if (Math.abs(area) < 1e-12) {
    const n = points.length;
    return [points.reduce((s, p) => s + p[0], 0) / n, points.reduce((s, p) => s + p[1], 0) / n];
  }
  return [x / (6 * area), z / (6 * area)];
}

/**
 * The cavity contour.  The biggest loop is the outside of the body; if a second
 * loop is contained just inside it (the inner wall of a thick vessel), that is
 * the wall the liquid must respect.  Handles sit outside and fruit/stems/ice
 * are much smaller, so a radius test separates them.
 */
export function cavityLoop(loops) {
  const candidates = loops.map(points => ({ points, area: Math.abs(polygonArea(points)),
    centroid: loopCentroid(points) })).filter(loop => loop.area > 1e-8);
  if (!candidates.length) return null;
  const outer = candidates.slice().sort((a, b) => b.area - a.area)[0];
  const middle = loopCentroid(outer.points);
  const medianRadius = loop => {
    const values = loop.points.map(p => Math.hypot(p[0] - middle[0], p[1] - middle[1])).sort((a, b) => a - b);
    return values[Math.floor(values.length / 2)];
  };
  const outerRadius = medianRadius(outer);
  let inner = null;
  for (const loop of candidates) {
    if (loop === outer) continue;
    if (!pointInPolygon(loop.centroid, outer.points)) continue;
    const radius = medianRadius(loop);
    if (radius > outerRadius * .8 && (!inner || radius > inner.radius)) inner = { loop, radius };
  }
  return inner ? inner.loop : outer;
}

export function sliceLoops(tris, y) {
  return stitch(segmentsAt(tris, y));
}

export function slice(tris, y) {
  const points = [];
  for (const [a, b] of segmentsAt(tris, y)) points.push(a, b);
  return points;
}

function radial(points, ax, az) {
  let min = Infinity, max = -Infinity;
  for (const [x, z] of points) {
    const r = Math.hypot(x - ax, z - az);
    if (r < min) min = r;
    if (r > max) max = r;
  }
  return { min, max };
}

/** Is the axis point inside the solid at this height? Cast horizontal rays a few
 * ways so a tangent or a thin label does not flip the parity. */
function axisInside(tris, ax, az, y) {
  let inside = 0, votes = 0;
  for (let k = 0; k < 5; k++) {
    const angle = .19 + k * 1.37;
    const dx = Math.cos(angle), dz = Math.sin(angle);
    let hits = 0;
    for (let i = 0; i < tris.length; i += 9) {
      // Möller–Trumbore, general direction.
      const e1x = tris[i + 3] - tris[i], e1y = tris[i + 4] - tris[i + 1], e1z = tris[i + 5] - tris[i + 2];
      const e2x = tris[i + 6] - tris[i], e2y = tris[i + 7] - tris[i + 1], e2z = tris[i + 8] - tris[i + 2];
      const px = dx, py = 0, pz = dz;
      const hx = py * e2z - pz * e2y, hy = pz * e2x - px * e2z, hz = px * e2y - py * e2x;
      const det = e1x * hx + e1y * hy + e1z * hz;
      if (Math.abs(det) < 1e-12) continue;
      const inv = 1 / det;
      const sx = ax - tris[i], sy = y - tris[i + 1], sz = az - tris[i + 2];
      const u = (sx * hx + sy * hy + sz * hz) * inv;
      if (u < -1e-9 || u > 1 + 1e-9) continue;
      const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
      const v = (px * qx + py * qy + pz * qz) * inv;
      if (v < -1e-9 || u + v > 1 + 1e-9) continue;
      const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
      if (t > 1e-6) hits++;
    }
    votes++;
    if (hits % 2 === 1) inside++;
  }
  return inside > votes / 2;
}

/**
 * Inner floor: the highest horizontal surface the axis crosses in the bottom
 * band.  That is the cup's inner base, not the outer bottom (below it) and not
 * a baked liquid surface or shoulder higher up.
 */
function bottomFloor(tris, ax, az, box, top) {
  const hits = [];
  const oy = box.max.y + .01;
  for (let i = 0; i < tris.length; i += 9) {
    const e1x = tris[i + 3] - tris[i], e1y = tris[i + 4] - tris[i + 1], e1z = tris[i + 5] - tris[i + 2];
    const e2x = tris[i + 6] - tris[i], e2y = tris[i + 7] - tris[i + 1], e2z = tris[i + 8] - tris[i + 2];
    const hx = -e2z, hy = 0, hz = e2x;
    const det = e1x * hx + e1y * hy + e1z * hz;
    if (Math.abs(det) < 1e-12) continue;
    const inv = 1 / det;
    const sx = ax - tris[i], sy = oy - tris[i + 1], sz = az - tris[i + 2];
    const u = (sx * hx + sy * hy + sz * hz) * inv;
    if (u < -1e-9 || u > 1 + 1e-9) continue;
    const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
    const v = -qy * inv;
    if (v < -1e-9 || u + v > 1 + 1e-9) continue;
    const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
    if (t > 1e-6) hits.push(oy - t);
  }
  if (!hits.length) return null;
  const band = Math.max(.012, Math.min(.03, (top - box.min.y) * .2));
  const limit = box.min.y + band;
  const candidates = hits.filter(y => y <= limit);
  return candidates.length ? Math.max(...candidates) : Math.min(...hits);
}

/** First hit of the vertical ray at the axis, i.e. the inner floor height. */
function floorAt(tris, ax, az, startY) {
  let hit = -Infinity;
  const ox = ax, oz = az, oy = startY, dy = -1;
  for (let i = 0; i < tris.length; i += 9) {
    // Möller–Trumbore with direction (0,-1,0).
    const e1x = tris[i + 3] - tris[i], e1y = tris[i + 4] - tris[i + 1], e1z = tris[i + 5] - tris[i + 2];
    const e2x = tris[i + 6] - tris[i], e2y = tris[i + 7] - tris[i + 1], e2z = tris[i + 8] - tris[i + 2];
    const hx = dy * e2z - 0 * e2y, hy = 0 * e2x - 0 * e2z, hz = 0 * e2y - dy * e2x;
    const det = e1x * hx + e1y * hy + e1z * hz;
    if (Math.abs(det) < 1e-12) continue;
    const inv = 1 / det;
    const sx = ox - tris[i], sy = oy - tris[i + 1], sz = oz - tris[i + 2];
    const u = (sx * hx + sy * hy + sz * hz) * inv;
    if (u < -1e-9 || u > 1 + 1e-9) continue;
    const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
    const v = (0 * qx + dy * qy + 0 * qz) * inv;
    if (v < -1e-9 || u + v > 1 + 1e-9) continue;
    const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
    if (t > 1e-6) {
      const y = oy - t;
      if (y > hit) hit = y;
    }
  }
  return hit === -Infinity ? null : hit;
}

function fitSourced(gltf, size) {
  const source = gltf.scene;
  source.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(source, true);
  const center = box.getCenter(new THREE.Vector3());
  const extent = box.getSize(new THREE.Vector3());
  const scale = new THREE.Vector3(...size).divide(extent);
  const matrix = new THREE.Matrix4().makeScale(scale.x, scale.y, scale.z)
    .multiply(new THREE.Matrix4().makeTranslation(-center.x, -center.y, -center.z));
  return applyMatrix(collect(source), matrix);
}

/** Fit one live authored node into a historical placement box (dead entries). */
function fitNode(gltf, name, size) {
  const node = gltf.scene.getObjectByName(name);
  if (!node) throw new Error('missing proxy node ' + name);
  node.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(node, true);
  const center = box.getCenter(new THREE.Vector3());
  const extent = box.getSize(new THREE.Vector3());
  const scale = new THREE.Vector3(...size).divide(extent);
  const matrix = new THREE.Matrix4().makeScale(scale.x, scale.y, scale.z)
    .multiply(new THREE.Matrix4().makeTranslation(-center.x, -center.y, -center.z));
  return applyMatrix(collect(node, new THREE.Matrix4()), matrix);
}

function fitCrockery(bedroom, size, fractures) {
  const source = bedroom.getObjectByName('wde_78');
  const inverse = source.matrixWorld.clone().invert();
  const group = new THREE.Group();
  source.traverse(object => {
    if (!object.isMesh) return;
    if (!/cerâmica[ _]inteira|alça[ _]curva/i.test(object.name)) return;
    for (let p = object; p; p = p.parent) if (fractures.includes(p.name)) return;
    const matrix = inverse.clone().multiply(object.matrixWorld);
    const copy = new THREE.Mesh(object.geometry, object.material);
    copy.applyMatrix4(matrix);
    group.add(copy);
  });
  group.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(group, true);
  const center = box.getCenter(new THREE.Vector3());
  const extent = box.getSize(new THREE.Vector3());
  const scale = new THREE.Vector3(...size).divide(extent);
  const matrix = new THREE.Matrix4().makeScale(scale.x, scale.y, scale.z)
    .multiply(new THREE.Matrix4().makeTranslation(-center.x, -center.y, -center.z));
  const meshes = [];
  group.traverse(object => {
    if (object.isMesh) meshes.push({ geometry: object.geometry, matrix: object.matrixWorld.clone(),
      materials: materialNames(object) });
  });
  return applyMatrix(meshes, matrix);
}

function lathe(points, segments = 64) {
  // The authored profile arrays are [radius, height], the LatheGeometry order.
  const geometry = new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), segments);
  return [{ geometry, matrix: new THREE.Matrix4(), materials: ['Bottle_Glass'] }];
}

async function providers() {
  const bedroom = (await glb('bedroom', 'public/assets/bedroom/scene.glb.gz')).scene;
  BEDROOM.scene = bedroom;
  const sceneData = JSON.parse(await fs.readFile(path.join(root, 'public/assets/bedroom/scene.json'), 'utf8'));
  const fractures = (sceneData.props.find(prop => prop.id === 'wde_78')?.fractures ?? [])
    .flat().map(fragment => fragment.id);
  const sushiGltf = await glb('sushi', 'public/assets/sushi/props.glb');
  const sushi = sushiGltf.scene;
  const boteco = (await glb('boteco', 'public/assets/boteco/props.glb')).scene;
  const cantina = (await glb('cantina', 'public/assets/cantina/cantina-props.glb')).scene;
  const park = (await glb('park', 'public/assets/park/park-props.glb')).scene;
  const sourced = {};
  for (const id of ['wine-glass', 'water-glass', 'bar-bottle', 'beer-mug', 'hot-sauce',
    'bistro-mustard', 'flower-vase', 'coffee-cup', 'bistro-sauce', 'sushi-ramen']) {
    sourced[id] = await glb('src-' + id, `public/assets/sourced/${id}.glb`);
  }
  const shoyu = await glb('shoyu', 'assets/hand-qa/candidates/shoyu-dish.glb');

  const nodeFrame = (scene, name, { zeroPosition = false, centerNode = false, holderY = 0 } = {}) => {
    const node = scene.getObjectByName(name);
    if (!node) throw new Error('missing node ' + name);
    const nodeWorld = node.matrixWorld.clone();
    const frame = new THREE.Matrix4();
    if (zeroPosition) {
      frame.makeScale(...node.scale.toArray());
      const inverse = nodeWorld.clone().invert();
      const meshes = collect(node).map(m => ({ geometry: m.geometry, materials: m.materials,
        matrix: frame.clone().multiply(inverse).multiply(m.matrix) }));
      // CantinaGLB nodes keep their origin at the base while the game places
      // the prop, its body and its liquid profile around the bounding-box
      // centre.  Mirror that re-centre here so the fixture is in the same
      // frame the renderer uses.
      if (centerNode && meshes.length) {
        const centre = bounds(triangles(meshes)).getCenter(new THREE.Vector3());
        const shift = new THREE.Matrix4().makeTranslation(-centre.x, -centre.y, -centre.z);
        for (const m of meshes) m.matrix.premultiply(shift);
      }
      if (holderY) for (const m of meshes) m.matrix.premultiply(new THREE.Matrix4().makeTranslation(0, holderY, 0));
      return meshes;
    }
    const identity = new THREE.Matrix4();
    const meshes = collect(node, identity);
    if (holderY) for (const m of meshes) m.matrix.premultiply(new THREE.Matrix4().makeTranslation(0, holderY, 0));
    return meshes;
  };

  return {
    bedroomScene: bedroom,
    built: {
      wde_78: () => collect(bedroom.getObjectByName('wde_78'), bedroom.getObjectByName('wde_78').matrixWorld,
        { skipAncestors: fractures, onlyMaterials: null }),
      wde_137: () => collect(bedroom.getObjectByName('wde_137'), bedroom.getObjectByName('wde_137').matrixWorld,
        { skipAncestors: ['Tampa'] }),
      'desk-water-bottle': () => lathe([[0, .001], [.040, .001], [.040, .008], [.036, .159],
        [.024, .189], [.023, .215], [.019, .215], [.019, .189], [.032, .159], [.035, .008], [0, .008]]),
      cup: () => fitCrockery(bedroom, SIZE.cup, fractures),
      'venue-side-mug': () => fitCrockery(bedroom, SIZE['venue-side-mug'], fractures),
      // The old sake GLBs were removed from the build with the authored sushi
      // set; the live teapot and tea cup of the same family are the closest
      // real interior and keep these catalogue entries honest.
      'sake-flask': () => fitNode(sushiGltf, 'Sushi_Bule', SIZE['sake-flask']),
      'sake-cup': () => fitNode(sushiGltf, 'Sushi_Xicara_Date', SIZE['sake-cup']),
      'shoyu-dish': () => fitSourced(shoyu, SIZE['shoyu-dish']),
      'sushi-ramen': () => fitSourced(sourced['sushi-ramen'], SIZE['sushi-ramen']),
      'coffee-cup': () => fitSourced(sourced['coffee-cup'], SIZE['coffee-cup']),
      'bistro-sauce': () => fitSourced(sourced['bistro-sauce'], SIZE['bistro-sauce']),
      'wine-glass': () => fitSourced(sourced['wine-glass'], SIZE['wine-glass']),
      'water-glass': () => fitSourced(sourced['water-glass'], SIZE['water-glass']),
      'bar-bottle': () => fitSourced(sourced['bar-bottle'], SIZE['bar-bottle']),
      'beer-mug': () => fitSourced(sourced['beer-mug'], SIZE['beer-mug']),
      'hot-sauce': () => fitSourced(sourced['hot-sauce'], SIZE['hot-sauce']),
      'bistro-mustard': () => fitSourced(sourced['bistro-mustard'], SIZE['bistro-mustard']),
      'flower-vase': () => fitSourced(sourced['flower-vase'], SIZE['flower-vase'])
    },
    nodeFrame
  };
}

export async function measureAll() {
  const p = await providers();
  const layouts = {
    sushi: JSON.parse(await fs.readFile(path.join(root, 'content/shared/sushi-layout.json'), 'utf8')),
    boteco: JSON.parse(await fs.readFile(path.join(root, 'content/shared/boteco-layout.json'), 'utf8')),
    cantina: JSON.parse(await fs.readFile(path.join(root, 'content/shared/cantina-layout.json'), 'utf8')),
    park: JSON.parse(await fs.readFile(path.join(root, 'content/shared/park-layout.json'), 'utf8'))
  };
  const byProfile = (layout) => Object.fromEntries(layout.props
    .map(prop => [prop.profileId ?? prop.id, prop]));
  const sushiProps = byProfile(layouts.sushi);
  const botecoProps = byProfile(layouts.boteco);
  const cantinaProps = byProfile(layouts.cantina);
  const parkProps = Object.fromEntries(layouts.park.props.map(prop => [prop.id, prop]));
  const sushiScene = (await glb('sushi', 'public/assets/sushi/props.glb')).scene;
  const botecoScene = (await glb('boteco', 'public/assets/boteco/props.glb')).scene;
  const cantinaScene = (await glb('cantina', 'public/assets/cantina/cantina-props.glb')).scene;
  const parkScene = (await glb('park', 'public/assets/park/park-props.glb')).scene;

  const sources = {};
  for (const id of INTERACTABLE_IDS) {
    const profile = interactableProfile(id);
    const module = profile.modules.LiquidContainer;
    if (!module?.interior?.length) continue;
    let meshes;
    let source;
    if (sushiProps[id]) {
      const def = sushiProps[id];
      meshes = p.nodeFrame(sushiScene, def.node);
      source = `sushi/props.glb#${def.node}`;
    } else if (botecoProps[id]) {
      const def = botecoProps[id];
      meshes = p.nodeFrame(botecoScene, def.node);
      source = `boteco/props.glb#${def.node}`;
    } else if (cantinaProps[id]) {
      const def = cantinaProps[id];
      meshes = p.nodeFrame(cantinaScene, def.node, { zeroPosition: true, centerNode: true });
      source = `cantina/cantina-props.glb#${def.node} (position zeroed, centred)`;
    } else if (parkProps[id]) {
      const def = parkProps[id];
      meshes = p.nodeFrame(parkScene, def.node, { holderY: -def.size[1] / 2 });
      source = `park/park-props.glb#${def.node} (holder -h/2)`;
    } else if (p.built[id]) {
      meshes = p.built[id]();
      source = 'built/' + id;
    } else {
      throw new Error('no mesh provider for ' + id);
    }
    meshes = onlyShells(meshes, module.shellMaterials);
    sources[id] = { profile, module, meshes, source };
  }
  return sources;
}

export function debugVessel(meshes, module) {
  const tris = triangles(meshes);
  const box = bounds(tris);
  const ax = module.center?.[0] ?? 0, az = module.center?.[2] ?? 0;
  const rows = [];
  for (let y = box.min.y; y <= box.max.y + 1e-9; y += .005) {
    const points = slice(tris, y);
    const r = points.length ? radial(points, ax, az) : null;
    rows.push({ y: +y.toFixed(4), inside: axisInside(tris, ax, az, y), points: points.length,
      min: r ? +r.min.toFixed(4) : null, max: r ? +r.max.toFixed(4) : null });
  }
  return rows;
}

export function interpolate(table, y) {
  if (!table.length) return NaN;
  if (y <= table[0][0]) return table[0][1];
  if (y >= table.at(-1)[0]) return table.at(-1)[1];
  let low = 0, high = table.length - 1;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (table[middle][0] <= y) low = middle; else high = middle;
  }
  const [y0, r0] = table[low], [y1, r1] = table[high];
  return r0 + (r1 - r0) * (y - y0) / Math.max(1e-12, y1 - y0);
}

function hullRadiusAt(rings, y) {
  if (y < rings[0][0] || y > rings.at(-1)[0]) return null;
  for (let i = 1; i < rings.length; i++) {
    const [y0, r0] = rings[i - 1], [y1, r1] = rings[i];
    if (y <= y1 + 1e-12) return r0 + (r1 - r0) * (y - y0) / Math.max(1e-12, y1 - y0);
  }
  return rings.at(-1)[1];
}

/** Penetration of the *old* hull, transformed from its own frame into the new
 * measured frame, so a wrong centre or a missed tilt shows up in the report. */
export function penetrationOld(rings, oldCenter, oldQuaternion, newCenter, newQuaternion, wall, floor, top) {
  const inverse = newQuaternion.clone().invert();
  const point = new THREE.Vector3();
  const local = new THREE.Vector3();
  const old = new THREE.Vector3(...oldCenter);
  const newOrigin = new THREE.Vector3(...newCenter);
  let worst = { depth: 0, y: null, kind: 'none' };
  const note = (p, kind) => {
    if (p.y < floor - 1e-9) { if (floor - p.y > worst.depth) worst = { depth: floor - p.y, y: p.y, kind: 'below-floor' }; return; }
    if (p.y > top + 1e-9) { if (p.y - top > worst.depth) worst = { depth: p.y - top, y: p.y, kind: 'above-rim' }; return; }
    const r = Math.hypot(p.x, p.z);
    const depth = r - interpolate(wall, p.y);
    if (depth > worst.depth) worst = { depth, y: p.y, kind };
  };
  const segments = 32;
  for (let i = 1; i < rings.length; i++) {
    const [y0, r0] = rings[i - 1], [y1, r1] = rings[i];
    const steps = Math.max(1, Math.ceil((y1 - y0) / .002));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const y = y0 + (y1 - y0) * t;
      const r = r0 + (r1 - r0) * t;
      for (let k = 0; k < segments; k++) {
        const angle = k / segments * Math.PI * 2;
        point.set(Math.sin(angle) * r, y, Math.cos(angle) * r).applyQuaternion(oldQuaternion).add(old);
        local.copy(point).sub(newOrigin).applyQuaternion(inverse);
        note(local, 'radial');
      }
    }
  }
  for (let k = 0; k < segments; k++) {
    const angle = k / segments * Math.PI * 2;
    for (let s = 0; s <= 8; s++) {
      const r = rings[0][1] * s / 8;
      point.set(Math.sin(angle) * r, rings[0][0], Math.cos(angle) * r).applyQuaternion(oldQuaternion).add(old);
      local.copy(point).sub(newOrigin).applyQuaternion(inverse);
      note(local, 'bottom');
    }
  }
  return worst;
}

export function penetration(rings, wall, floor, top) {
  let worst = { depth: 0, y: null, kind: 'none' };
  const note = (depth, y, kind) => { if (depth > worst.depth) worst = { depth, y, kind }; };
  if (rings[0][0] < floor) note(floor - rings[0][0], rings[0][0], 'below-floor');
  if (rings.at(-1)[0] > top) note(rings.at(-1)[0] - top, rings.at(-1)[0], 'above-rim');
  const low = Math.max(rings[0][0], wall[0][0]);
  const high = Math.min(rings.at(-1)[0], wall.at(-1)[0]);
  const steps = Math.max(2, Math.ceil((high - low) / .00025));
  for (let i = 0; i <= steps; i++) {
    const y = low + (high - low) * i / steps;
    const hull = hullRadiusAt(rings, y);
    if (hull === null) continue;
    note(hull - interpolate(wall, y), y, 'radial');
  }
  return worst;
}

/**
 * Fit the vessel axis line through the body's outer contours.  Most vessels are
 * upright; the boteco 600 ml bottle is authored leaning ~11°, and a vertical
 * lathe cannot follow it.  A tilt above four degrees becomes an explicit frame
 * rotation, so the liquid rings turn with the real bottle.
 */
function axisFrame(tris, box) {
  const height = box.max.y - box.min.y;
  const rows = [];
  for (let f = .15; f <= .65; f += .025) {
    const y = box.min.y + height * f + 1.3e-7;
    const loops = sliceLoops(tris, y);
    let best = null;
    for (const points of loops) {
      const area = Math.abs(polygonArea(points));
      if (!best || area > best.area) best = { area, points };
    }
    if (!best) continue;
    const xs = best.points.map(p => p[0]), zs = best.points.map(p => p[1]);
    rows.push({ y, area: best.area, x: (Math.min(...xs) + Math.max(...xs)) / 2,
      z: (Math.min(...zs) + Math.max(...zs)) / 2 });
  }
  if (rows.length < 3) return { center: [0, 0, 0], quaternion: new THREE.Quaternion(), tilt: 0 };
  const maxArea = Math.max(...rows.map(row => row.area ?? 1));
  const usable = rows.filter(row => (row.area ?? 1) >= maxArea * .5);
  const n = usable.length;
  const meanY = usable.reduce((s, r) => s + r.y, 0) / n;
  const meanX = usable.reduce((s, r) => s + r.x, 0) / n;
  const meanZ = usable.reduce((s, r) => s + r.z, 0) / n;
  let syy = 0, sxy = 0, szy = 0;
  for (const row of usable) {
    syy += (row.y - meanY) ** 2;
    sxy += (row.y - meanY) * (row.x - meanX);
    szy += (row.y - meanY) * (row.z - meanZ);
  }
  const a = syy > 1e-12 ? sxy / syy : 0;
  const c = syy > 1e-12 ? szy / syy : 0;
  const tilt = Math.atan(Math.hypot(a, c));
  const center = [meanX - a * meanY, 0, meanZ - c * meanY];
  if (tilt < .07) return { center, quaternion: new THREE.Quaternion(), tilt: 0 };
  const up = new THREE.Vector3(0, 1, 0);
  const direction = new THREE.Vector3(a, 1, c).normalize();
  return { center, quaternion: new THREE.Quaternion().setFromUnitVectors(up, direction), tilt };
}

function transformTriangles(tris, matrix) {
  const out = new Float64Array(tris.length);
  const point = new THREE.Vector3();
  for (let i = 0; i < tris.length; i += 3) {
    point.set(tris[i], tris[i + 1], tris[i + 2]).applyMatrix4(matrix);
    out[i] = point.x; out[i + 1] = point.y; out[i + 2] = point.z;
  }
  return out;
}

function localFrame(center, quaternion) {
  return new THREE.Matrix4().makeRotationFromQuaternion(quaternion.clone().invert())
    .multiply(new THREE.Matrix4().makeTranslation(-center[0], -center[1], -center[2]));
}

/**
 * Measure the minimum inner radius per height using the cavity contour.  The
 * smallest distance from the axis is the conservative inner radius for
 * non-round vessels.
 */
function measureWall(tris, ax, az, floor, top) {
  const height = Math.max(.0005, top - floor);
  const steps = Math.max(40, Math.min(900, Math.ceil(height / .00025)));
  const band = Math.min(.008, Math.max(.003, height * .25));
  const table = [];
  for (let i = 0; i <= steps; i++) {
    const y = floor + height * i / steps + 1.3e-7;
    const loops = sliceLoops(tris, y);
    const loop = cavityLoop(loops);
    if (!loop) continue;
    const points = loop.points;
    // Near the floor the bottom surface itself is the limiting radius of the
    // bottom disk: a bowl curves up and a wider disk would sink into the base.
    let limit = Infinity;
    for (let j = 0; j < points.length; j++) {
      const [x0, z0] = points[j];
      const [x1, z1] = points[(j + 1) % points.length];
      const dx = x1 - x0, dz = z1 - z0;
      const lengthSquared = dx * dx + dz * dz;
      const t = lengthSquared ? Math.max(0, Math.min(1, ((ax - x0) * dx + (az - z0) * dz) / lengthSquared)) : 0;
      limit = Math.min(limit, Math.hypot(x0 + t * dx - ax, z0 + t * dz - az));
    }
    if (y <= floor + band) {
      for (const points of loops) {
        const all = radial(points, ax, az).min;
        if (Number.isFinite(all)) limit = Math.min(limit, all);
      }
    }
    table.push([y, Math.max(.0002, limit)]);
  }
  return table;
}

function fitRings(wall, floor, top) {
  if (wall.length < 2) return null;
  const low = Math.min(top - .0005, floor + .001);
  const usable = wall.filter(([y]) => y >= low - 1e-9 && y <= top + 1e-9);
  if (usable.length < 2) return null;
  const radiusAt = y => interpolate(wall, y);
  const inset = r => Math.max(.0015, r * .04);
  const ring = y => {
    const r = Math.max(0, radiusAt(y) - inset(radiusAt(y)));
    return [y, Math.max(.0004, r)];
  };
  let rings = [ring(low),
    ring(low + (top - low) / 3), ring(low + (top - low) * 2 / 3), ring(top)];
  rings.sort((a, b) => a[0] - b[0]);
  const deviation = (candidate, y) => {
    const hull = hullRadiusAt(candidate, y);
    return hull === null ? -Infinity : hull - radiusAt(y);
  };
  const addWorst = (candidate, predicate, mostNegative) => {
    let best = null;
    for (const [y] of usable) {
      if (candidate.some(([ringY]) => Math.abs(ringY - y) < .0002)) continue;
      const value = deviation(candidate, y);
      if (!predicate(value)) continue;
      if (!best || (mostNegative ? value < best.value : value > best.value)) best = { y, value };
    }
    if (!best) return false;
    candidate.push(ring(best.y));
    candidate.sort((a, b) => a[0] - b[0]);
    return true;
  };
  // Containment first: every chord must stay inside the measured wall.  The
  // curved bottom and the bottle shoulder consume most of the ring budget.
  for (let i = 0; i < 24 && rings.length < 10; i++) {
    const candidate = rings.map(pair => [...pair]);
    if (!addWorst(candidate, value => value > 0, false)) break;
    rings = candidate;
  }
  // Then follow the shoulder/neck bowl with any remaining ring, but only where
  // the shape actually deviates by a visible amount.
  for (let i = 0; i < 4 && rings.length < 10; i++) {
    const candidate = rings.map(pair => [...pair]);
    if (!addWorst(candidate, value => value < -.002, true)) break;
    rings = candidate;
  }
  // Keep the first and last rings exactly at the requested bounds.
  rings[0] = ring(low);
  rings[rings.length - 1] = ring(top);
  rings.sort((a, b) => a[0] - b[0]);
  return rings;
}

/** Stemware: the base/stem is not a liquid cavity; start at the bowl bottom.
 * Only applies when the rim is wide and a narrow stem sits underneath. */
function stemFloor(wall, floor, top) {
  if (wall.length < 10) return floor;
  const maxR = Math.max(...wall.map(([, r]) => r));
  const topBand = wall.filter(([y]) => y >= top - (top - floor) * .12);
  const topRadius = topBand.reduce((s, [, r]) => s + r, 0) / Math.max(1, topBand.length);
  if (topRadius < maxR * .55) return floor;
  let waist = -1;
  for (let i = wall.length - 1; i >= 0; i--) {
    if (wall[i][1] < maxR * .32) { waist = i; break; }
  }
  if (waist < 0) return floor;
  for (let i = waist; i < wall.length; i++) {
    if (wall[i][1] > maxR * .5) return Math.max(floor, wall[i][0] - .001);
  }
  return floor;
}

/** Pull only the rings around a violating chord inward, so one sharp shoulder
 * does not thin the whole vessel. */
function containRings(rings, wall, floor, top) {
  for (let pass = 0; pass < 80; pass++) {
    let worst = null;
    const low = Math.max(rings[0][0], wall[0][0]);
    const high = Math.min(rings.at(-1)[0], wall.at(-1)[0]);
    const steps = Math.max(2, Math.ceil((high - low) / .00025));
    for (let i = 0; i <= steps; i++) {
      const y = low + (high - low) * i / steps;
      const hull = hullRadiusAt(rings, y);
      if (hull === null) continue;
      const depth = hull - interpolate(wall, y);
      if (!worst || depth > worst.depth) worst = { depth, y };
    }
    if (!worst || worst.depth <= 1e-5) break;
    let segment = 1;
    for (let i = 1; i < rings.length; i++) if (worst.y <= rings[i][0] + 1e-12) { segment = i; break; }
    const amount = worst.depth * 1.2 + 1e-5;
    for (const index of [segment - 1, segment]) {
      rings[index][1] = Math.max(.00005, rings[index][1] - amount);
    }
  }
  return rings;
}

function frustumVolumeLiters(rings) {
  let volume = 0;
  for (let i = 1; i < rings.length; i++) {
    const [y0, r0] = rings[i - 1], [y1, r1] = rings[i];
    volume += Math.PI / 3 * (r0 * r0 + r0 * r1 + r1 * r1) * (y1 - y0);
  }
  return volume * 1000;
}

export async function auditAll({ verbose = false } = {}) {
  const sources = await measureAll();
  const results = {};
  for (const [id, entry] of Object.entries(sources)) {
    const { profile, module, meshes, source } = entry;
    if (!meshes.length) throw new Error('no meshes for ' + id);
    const allTriangles = triangles(meshes);
    const original = ['sushi-ramen', 'flower-vase', 'cantina-flower-vase', 'sushi-teapot'].includes(id)
      ? baseShell(allTriangles) : allTriangles;
    const originalBox = bounds(original);
    const frame = axisFrame(original, originalBox);
    const tris = transformTriangles(original, localFrame(frame.center, frame.quaternion));
    const box = bounds(tris);
    const rotated = frame.tilt > 0;
    const currentTop = module.interior.at(-1)[0];
    const top = rotated
      ? Math.max(box.min.y + .001, box.max.y - .0005)
      : Math.max(box.min.y + .001, Math.min(currentTop, box.max.y - .0001));
    const probeY = Math.min(box.max.y - .00005, top + .004);
    let floor = bottomFloor(tris, 0, 0, box, top);
    if (floor === null || floor < box.min.y - .002 || floor > top - .0005) floor = floorAt(tris, 0, 0, probeY);
    if (floor === null || floor < box.min.y - .002 || floor > top - .0005) floor = box.min.y + .0005;
    let wall = measureWall(tris, 0, 0, floor, top);
    if (wall.length < 2) throw new Error(id + ': empty wall slice');
    const bowlFloor = stemFloor(wall, floor, top);
    if (bowlFloor > floor + .0005) {
      floor = bowlFloor;
      wall = measureWall(tris, 0, 0, floor, top);
    }
    const oldCenter = module.center ?? [0, 0, 0];
    const oldQuaternion = module.rotation?.length === 4
      ? new THREE.Quaternion().fromArray(module.rotation) : new THREE.Quaternion();
    const before = penetrationOld(module.interior, oldCenter, oldQuaternion,
      frame.center, frame.quaternion, wall, floor, top);
    let rings = fitRings(wall, floor, top) ?? module.interior.map(pair => [...pair]);
    rings = rings.map(([y, r]) => [y, Math.min(r, Math.max(.00005, interpolate(wall, y) - .0005))]);
    containRings(rings, wall, floor, top);
    const after = penetration(rings, wall, floor, top);
    const volumeL = frustumVolumeLiters(rings);
    const fillL = Math.min(module.fillL, volumeL);
    const result = {
      id, name: profile.name, scene: profile.scene, source,
      center: frame.center.map(value => +value.toFixed(5)),
      rotation: rotated ? frame.quaternion.toArray().map(value => +value.toFixed(6)) : null,
      tiltDeg: +(frame.tilt * 180 / Math.PI).toFixed(2),
      floor: +floor.toFixed(5), top: +top.toFixed(5),
      wall: wall.map(([y, r]) => [+y.toFixed(5), +r.toFixed(5)]),
      before: { depth: +(before.depth * 1000).toFixed(2), y: before.y === null ? null : +before.y.toFixed(4), kind: before.kind },
      after: { depth: +(after.depth * 1000).toFixed(2), y: after.y === null ? null : +after.y.toFixed(4), kind: after.kind },
      rings: rings.map(([y, r]) => [+y.toFixed(5), +r.toFixed(5)]),
      volumeL: +volumeL.toFixed(4),
      fillBefore: module.fillL, fillAfter: +fillL.toFixed(5),
      fillReduced: fillL < module.fillL - 1e-9,
      capacityL: module.capacityL
    };
    results[id] = result;
    if (verbose) console.log(id, 'tilt', result.tiltDeg + '°', 'floor', result.floor, 'top', result.top,
      'before', result.before, 'after', result.after, 'vol', result.volumeL, 'fill', result.fillBefore, '->', result.fillAfter);
  }
  return results;
}

/** Minimal JSON range parser: edit only the liquid values, keeping the file's
 * existing formatting for every other line. */
function parseRanges(text) {
  let i = 0;
  const ws = () => { while (i < text.length && /\s/.test(text[i])) i++; };
  const string = () => {
    const start = i++; let value = '';
    while (i < text.length) {
      const c = text[i++];
      if (c === '"') break;
      if (c === '\\') { value += text[i - 1] + text[i]; i++; }
      else value += c;
    }
    return { start, end: i, value: JSON.parse('"' + value + '"') };
  };
  const value = () => {
    ws();
    const start = i;
    if (text[i] === '"') return { ...string(), type: 'string', start, end: i };
    if (text[i] === '{') {
      i++; const props = new Map(); ws();
      while (text[i] !== '}') {
        const key = string(); ws(); i++; // colon
        const child = value(); props.set(key.value, child); ws();
        if (text[i] === ',') { i++; ws(); }
      }
      i++; return { start, end: i, type: 'object', props };
    }
    if (text[i] === '[') {
      i++; const items = []; ws();
      while (text[i] !== ']') {
        items.push(value()); ws();
        if (text[i] === ',') { i++; ws(); }
      }
      i++; return { start, end: i, type: 'array', items };
    }
    const match = /^(?:-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)/.exec(text.slice(i));
    i += match[0].length;
    return { start, end: i, type: 'primitive' };
  };
  return value();
}

function formatArray(value, indent) {
  const lines = JSON.stringify(value, null, 2).split('\n');
  return [lines[0], ...lines.slice(1).map(line => indent + line)].join('\n');
}

export async function writeProfiles(results) {
  let text = await fs.readFile(profilesPath, 'utf8');
  const root = parseRanges(text);
  const objects = root.props.get('objects');
  const edits = [];
  const inline = value => Array.isArray(value)
    ? '[' + value.join(', ') + ']' : JSON.stringify(value);
  for (const [id, result] of Object.entries(results)) {
    const object = objects.props.get(id);
    if (!object) throw new Error('profile object missing for ' + id);
    const liquid = object.props.get('liquid');
    if (!liquid) throw new Error('profile liquid missing for ' + id);
    const indent = text.slice(text.lastIndexOf('\n', liquid.start) + 1, liquid.start)
      .match(/^[ \t]*/)[0] + '  ';
    const set = (key, value, formatter = v => JSON.stringify(v)) => {
      const node = liquid.props.get(key);
      if (node) edits.push({ start: node.start, end: node.end, text: formatter(value) });
      return node;
    };
    set('interior', result.rings, value => formatArray(value, indent));
    set('fillL', +result.fillAfter.toFixed(5));
    const centerNode = set('center', result.center, inline);
    const rotationNode = result.rotation ? set('rotation', result.rotation, inline) : null;
    const missing = [];
    if (!centerNode) missing.push(['center', result.center]);
    if (result.rotation && !rotationNode) missing.push(['rotation', result.rotation]);
    if (missing.length) {
      const anchor = liquid.props.get('interior') ?? liquid.props.get('fillL') ??
        liquid.props.get('capacityL') ?? liquid.props.get('enabled');
      edits.push({ start: anchor.end, end: anchor.end,
        text: missing.map(([key, value]) => ',\n' + indent + JSON.stringify(key) + ': ' +
          JSON.stringify(value)).join('') });
    }
  }
  edits.sort((a, b) => b.start - a.start);
  for (const edit of edits) text = text.slice(0, edit.start) + edit.text + text.slice(edit.end);
  await fs.writeFile(profilesPath, text);
}

export async function writeFixture(results) {
  const rows = [];
  for (const [id, result] of Object.entries(results)) {
    const wall = result.wall;
    rows.push('    ' + JSON.stringify(id) + ': {\n' +
      '      "center": ' + JSON.stringify(result.center) + ',\n' +
      '      "rotation": ' + JSON.stringify(result.rotation) + ',\n' +
      '      "tiltDeg": ' + result.tiltDeg + ',\n' +
      '      "floor": ' + result.floor + ',\n' +
      '      "top": ' + result.top + ',\n' +
      '      "wall": [' + wall.map(([y, r]) => `[${y},${r}]`).join(',') + ']\n' +
      '    }');
  }
  const text = '{\n' +
    '  "generatedBy": "tools/liquid-audit/audit.mjs",\n' +
    '  "note": "Conservative inner wall: minimum radial distance per height, in the liquid local frame.",\n' +
    '  "vessels": {\n' + rows.join(',\n') + '\n  }\n}\n';
  const file = path.join(root, 'tests/fixtures/liquid-containers.json');
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, text);
  return file;
}

// Keep this module importable without running the audit.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const results = await auditAll({ verbose: !process.argv.includes('--json') });
  if (process.argv.includes('--write')) {
    await writeProfiles(results);
    console.log('updated', profilesPath);
  }
  if (process.argv.includes('--fixture')) {
    console.log('wrote', await writeFixture(results));
  }
  if (process.argv.includes('--json')) console.log(JSON.stringify(results, null, 2));
}
