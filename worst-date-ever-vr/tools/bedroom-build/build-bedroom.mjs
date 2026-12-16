#!/usr/bin/env node
// Reproducible bedroom build: new bedroom.glb + legacy exterior/content source
// -> public/assets/bedroom/scene.glb.gz + scene.json (meshopt compressed).
//
//   node tools/bedroom-build/build-bedroom.mjs
//
// The new model's node names stay the source of truth; the build maps them to
// the stable wde_* gameplay ids from the old export, keeps the legacy exterior
// (city/street/sky/horizon) aligned to the new north window, keeps the
// original phone wde_51, and moves the old drawer contents/soft rigs into the
// mapped new drawers.
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { copyToDocument, createDefaultPropertyResolver, dedup, mergeDocuments, prune, reorder, unpartition, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import * as THREE from 'three';

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

const rootDir = fileURLToPath(new URL('../../', import.meta.url));
const here = path => fileURLToPath(new URL(path, import.meta.url));
const LEGACY_GLB = here('./legacy-exterior.glb.gz');
const LEGACY_JSON = here('./legacy-scene.json');
const LAYOUT = JSON.parse(readFileSync(here('./layout.json'), 'utf8'));
const NEW_GLB = rootDir + 'assets/source/scenarios/bedroom.glb';
const PROPS_DIR = rootDir + 'public/assets/bedroom/props';
const OUT_GLB = rootDir + 'public/assets/bedroom/scene.glb.gz';
const OUT_JSON = rootDir + 'public/assets/bedroom/scene.json';

// Old window centre (colliders/city anchor) -> new north-window centre.
// Rotating 180° about Y maps the old +Z street view onto the new -Z window.
const OLD_WINDOW_CENTER = [1.235, 1.605, 3.475];
const NEW_WINDOW_CENTER = [-1.0, 1.60, -2.55];
const ALIGN_Q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
const ALIGN_T = new THREE.Vector3(
  NEW_WINDOW_CENTER[0] - OLD_WINDOW_CENTER[0] * -1, // see formula below
  NEW_WINDOW_CENTER[1] - OLD_WINDOW_CENTER[1],
  NEW_WINDOW_CENTER[2] - OLD_WINDOW_CENTER[2] * -1
);
// R_y(pi) * (x,y,z) = (-x, y, -z); p' = R p + T => T = new - R old
ALIGN_T.set(
  NEW_WINDOW_CENTER[0] + OLD_WINDOW_CENTER[0],
  NEW_WINDOW_CENTER[1] - OLD_WINDOW_CENTER[1],
  NEW_WINDOW_CENTER[2] + OLD_WINDOW_CENTER[2]
);
const alignPoint = ([x, y, z]) => [
  Math.round((-x + ALIGN_T.x) * 1e5) / 1e5,
  Math.round((y + ALIGN_T.y) * 1e5) / 1e5,
  Math.round((-z + ALIGN_T.z) * 1e5) / 1e5
];
const alignDir = ([x, y, z]) => [-x, y, -z];
const alignMatrix = new THREE.Matrix4().compose(ALIGN_T, ALIGN_Q, new THREE.Vector3(1, 1, 1));

const legacyJson = JSON.parse(readFileSync(LEGACY_JSON, 'utf8'));
const legacyBytes = gunzipSync(readFileSync(LEGACY_GLB));
const legacyDoc = await io.readBinary(new Uint8Array(legacyBytes));
const newBytes = readFileSync(NEW_GLB);
const newDoc = await io.readBinary(new Uint8Array(newBytes));

// --- merge new room into the legacy document --------------------------------
mergeDocuments(legacyDoc, newDoc);
const doc = legacyDoc;
const gltfRoot = doc.getRoot();
const scene = gltfRoot.listScenes().find(s => s.getName() === 'Bedroom and neighborhood')
  ?? gltfRoot.listScenes()[0];
const exportRoot = scene.listChildren().find(n => n.getName() === 'Worst Date Ever Web Export')
  ?? scene.listChildren()[0];
const newScene = gltfRoot.listScenes().find(s => s.getName() === 'Scene');
const newTop = [];
if (newScene) {
  for (const child of [...newScene.listChildren()]) {
    newScene.removeChild(child);
    exportRoot.addChild(child);
    newTop.push(child);
  }
  newScene.dispose();
}
const byName = new Map();
function indexNames(node) {
  if (node.getName()) byName.set(node.getName(), node);
  for (const child of node.listChildren()) indexNames(child);
}
for (const child of exportRoot.listChildren()) indexNames(child);
const node = name => byName.get(name);
const buffer = gltfRoot.listBuffers()[0] ?? doc.createBuffer();

// --- render/material helpers ------------------------------------------------
const V3 = {
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  rotateY: (p, s) => [p[0] * Math.cos(s), p[1], -p[0] * Math.sin(s) + p[2] * Math.cos(s)]
};
function rotateVecY(v, angle, center = [0, 0, 0], inverse = false) {
  const a = inverse ? -angle : angle;
  const x = v[0] - center[0], z = v[2] - center[2];
  const c = Math.cos(a), s = Math.sin(a);
  return [center[0] + x * c + z * s, v[1], center[2] - x * s + z * c];
}
function rotateDirY(v, angle, inverse = false) {
  const a = inverse ? -angle : angle;
  const c = Math.cos(a), s = Math.sin(a);
  return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c];
}
function copyAccessor(src, { position, normal } = {}) {
  const arr = src.getArray().slice();
  if (position && src.getType() === 'VEC3') {
    for (let i = 0; i < arr.length; i += 3) {
      const p = position([arr[i], arr[i + 1], arr[i + 2]]);
      arr[i] = p[0]; arr[i + 1] = p[1]; arr[i + 2] = p[2];
    }
  }
  if (normal && src.getType() === 'VEC3') {
    for (let i = 0; i < arr.length; i += 3) {
      const p = normal([arr[i], arr[i + 1], arr[i + 2]]);
      arr[i] = p[0]; arr[i + 1] = p[1]; arr[i + 2] = p[2];
    }
  }
  return doc.createAccessor(src.getName() || '')
    .setType(src.getType()).setNormalized(src.getNormalized()).setArray(arr).setBuffer(buffer);
}
function clonePrimitive(src, opts = {}) {
  const prim = doc.createPrimitive();
  for (const semantic of src.listSemantics()) {
    const acc = src.getAttribute(semantic);
    const isPos = semantic === 'POSITION';
    const isN = semantic === 'NORMAL' || semantic === 'TANGENT';
    prim.setAttribute(semantic, copyAccessor(acc, {
      position: isPos ? opts.position : null,
      normal: isN ? opts.normal : null
    }));
  }
  if (src.getIndices()) prim.setIndices(copyAccessor(src.getIndices()));
  prim.setMaterial(src.getMaterial());
  prim.setMode(src.getMode());
  for (const target of src.listTargets()) {
    const t = doc.createPrimitiveTarget();
    for (const semantic of target.listSemantics()) {
      t.setAttribute(semantic, copyAccessor(target.getAttribute(semantic)));
    }
    prim.addTarget(t);
  }
  return prim;
}
function meshBounds(prims, usedIndices = null) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const prim of prims) {
    const pos = prim.getAttribute('POSITION');
    if (!pos) continue;
    const arr = pos.getArray();
    const idx = usedIndices ?? prim.getIndices()?.getArray() ?? null;
    const visit = (vi) => {
      for (let k = 0; k < 3; k++) {
        const v = arr[vi * 3 + k];
        if (v < min[k]) min[k] = v;
        if (v > max[k]) max[k] = v;
      }
    };
    if (idx) for (let i = 0; i < idx.length; i++) visit(idx[i]);
    else for (let vi = 0; vi < pos.getCount(); vi++) visit(vi);
  }
  return { min, max, center: min.map((v, i) => (v + max[i]) / 2) };
}
/** Split a single-primitive node into connected geometry components. */
function splitByComponents(nodeToSplit, choose, newName, { rotateY = 0, recenter = false } = {}) {
  const mesh = nodeToSplit.getMesh();
  const prim = mesh.listPrimitives()[0];
  const pos = prim.getAttribute('POSITION');
  const pa = pos.getArray();
  const idx = Array.from(prim.getIndices().getArray());
  const keys = new Map();
  const parent = new Map();
  const find = x => parent.get(x) === x ? x : (parent.set(x, find(parent.get(x))), parent.get(x));
  const union = (a, b) => { a = find(a); b = find(b); if (a !== b) parent.set(b, a); };
  for (let i = 0; i < pos.getCount(); i++) {
    parent.set(i, i);
    const k = [pa[i * 3], pa[i * 3 + 1], pa[i * 3 + 2]].map(v => Math.round(v * 1e4)).join(',');
    if (!keys.has(k)) keys.set(k, i); else union(i, keys.get(k));
  }
  for (let i = 0; i < idx.length; i += 3) { union(idx[i], idx[i + 1]); union(idx[i], idx[i + 2]); }
  const comps = new Map();
  for (let i = 0; i < idx.length; i += 3) {
    const r = find(idx[i]);
    if (!comps.has(r)) comps.set(r, { tris: [] });
    comps.get(r).tris.push(idx[i], idx[i + 1], idx[i + 2]);
  }
  const list = [...comps.values()].map(c => ({ ...c, bounds: meshBounds([prim], c.tris) }));
  const movedComp = choose(list);
  const movedSet = new Set(movedComp.tris);
  const kept = [];
  for (let i = 0; i < idx.length; i += 3) {
    if (!movedSet.has(idx[i])) kept.push(idx[i], idx[i + 1], idx[i + 2]);
  }
  const movedCompBounds = movedComp.bounds;
  const center = recenter ? movedCompBounds.center : [0, 0, 0];
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotateY);
  const xf = p => {
    let v = V3.sub(p, center);
    if (rotateY) v = rotateVecY(v, rotateY);
    return v;
  };
  // moved primitive
  const movedPrim = clonePrimitive(prim, {
    position: xf,
    normal: rotateY ? (n => rotateDirY(n, rotateY)) : undefined
  });
  movedPrim.setIndices(doc.createAccessor().setType('SCALAR')
    .setArray(new (movedComp.tris.length > 65535 ? Uint32Array : Uint16Array)(movedComp.tris)).setBuffer(buffer));
  // kept primitive (same full vertex buffer, remaining indices)
  const keptPrim = clonePrimitive(prim, {
    position: rotateY ? (p => rotateVecY(p, rotateY)) : undefined,
    normal: rotateY ? (n => rotateDirY(n, rotateY)) : undefined
  });
  keptPrim.setIndices(doc.createAccessor().setType('SCALAR')
    .setArray(new (kept.length > 65535 ? Uint32Array : Uint16Array)(kept)).setBuffer(buffer));
  const keptMesh = doc.createMesh(nodeToSplit.getName() + '_mesh').addPrimitive(keptPrim);
  nodeToSplit.setMesh(keptMesh);
  const movedMesh = doc.createMesh(newName + '_mesh').addPrimitive(movedPrim);
  const newNode = doc.createNode(newName).setMesh(movedMesh)
    .setTranslation(center).setRotation([q.x, q.y, q.z, q.w]);
  nodeToSplit.addChild(newNode);
  mesh.removePrimitive(prim); prim.dispose();
  return newNode;
}
/** Split primitives matching materialName(s) from node into a new child node. */
function splitPrimitives(nodeToSplit, materialPredicate, newName, { rotationY = 0, recenter = true } = {}) {
  const mesh = nodeToSplit.getMesh();
  if (!mesh) return null;
  const matched = mesh.listPrimitives().filter(p => materialPredicate(p.getMaterial()?.getName() ?? ''));
  if (!matched.length) return null;
  const bounds = meshBounds(matched);
  const center = recenter ? bounds.center : [0, 0, 0];
  const R = rotationY;
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), R);
  const position = p => rotateVecY(V3.sub(p, center), R, [0, 0, 0], true);
  const normal = n => rotateDirY(n, R, true);
  const newMesh = doc.createMesh(newName + '_mesh');
  for (const prim of matched) {
    const posAcc = prim.getAttribute('POSITION');
    // recenter/rotate using accessor values directly: clonePrimitive expects a transform
    const copy = clonePrimitive(prim, {
      position: p => rotateVecY(V3.sub(p, center), R, [0, 0, 0], true),
      normal: n => rotateDirY(n, R, true)
    });
    newMesh.addPrimitive(copy);
    mesh.removePrimitive(prim);
    prim.dispose();
  }
  const newNode = doc.createNode(newName).setMesh(newMesh);
  newNode.setTranslation(center);
  newNode.setRotation([q.x, q.y, q.z, q.w]);
  nodeToSplit.addChild(newNode);
  if (nodeToSplit.getMesh()?.listPrimitives().length === 0) nodeToSplit.setMesh(null);
  return newNode;
}
/** Split one primitive's triangles matching predicate into a new child node. */
function splitTriangles(nodeToSplit, test, newName, { rotationY = 0, recenter = true } = {}) {
  const mesh = nodeToSplit.getMesh();
  if (!mesh) return null;
  const prims = mesh.listPrimitives();
  if (prims.length !== 1) throw new Error(`${nodeToSplit.getName()} splitTriangles expects one primitive`);
  const prim = prims[0];
  const pos = prim.getAttribute('POSITION');
  const arr = pos.getArray();
  let idxAcc = prim.getIndices();
  let indices;
  if (idxAcc) indices = Array.from(idxAcc.getArray());
  else indices = Array.from({ length: pos.getCount() }, (_, i) => i);
  const kept = [], moved = [];
  for (let i = 0; i < indices.length; i += 3) {
    const ps = [0, 1, 2].map(k => {
      const vi = indices[i + k];
      return [arr[vi * 3], arr[vi * 3 + 1], arr[vi * 3 + 2]];
    });
    (test(ps) ? moved : kept).push(indices[i], indices[i + 1], indices[i + 2]);
  }
  if (!moved.length) return null;
  const movedPrim = clonePrimitive(prim);
  const mvPos = movedPrim.getAttribute('POSITION').getArray();
  for (let i = 0; i < mvPos.length; i += 3) {
    const p = [mvPos[i], mvPos[i + 1], mvPos[i + 2]];
    const r = rotateVecY(p, rotationY);
    mvPos[i] = r[0]; mvPos[i + 1] = r[1]; mvPos[i + 2] = r[2];
  }
  movedPrim.setIndices(doc.createAccessor().setType('SCALAR').setArray(new (moved.length > 65535 ? Uint32Array : Uint16Array)(moved)).setBuffer(buffer));
  if (rotationY) {
    const nAcc = movedPrim.getAttribute('NORMAL');
    if (nAcc) {
      const na = nAcc.getArray();
      for (let i = 0; i < na.length; i += 3) {
        const r = rotateDirY([na[i], na[i + 1], na[i + 2]], rotationY);
        na[i] = r[0]; na[i + 1] = r[1]; na[i + 2] = r[2];
      }
    }
  }
  // recenter the moved primitive relative to its bbox center
  const mb = meshBounds([movedPrim]);
  const center = recenter ? mb.center : [0, 0, 0];
  if (recenter) {
    for (let i = 0; i < mvPos.length; i += 3) {
      mvPos[i] -= center[0]; mvPos[i + 1] -= center[1]; mvPos[i + 2] -= center[2];
    }
  }
  const newMesh = doc.createMesh(newName + '_mesh').addPrimitive(movedPrim);
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotationY);
  const newNode = doc.createNode(newName).setMesh(newMesh)
    .setTranslation(center).setRotation([q.x, q.y, q.z, q.w]);
  nodeToSplit.addChild(newNode);
  // keep remaining indices on original
  prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(new (kept.length > 65535 ? Uint32Array : Uint16Array)(kept)).setBuffer(buffer));
  return newNode;
}
function transformNodeGeometry(nodeToTransform, { rotateY = 0, translate = [0, 0, 0] } = {}) {
  const mesh = nodeToTransform.getMesh();
  if (!mesh) return;
  for (const prim of mesh.listPrimitives()) {
    const pos = prim.getAttribute('POSITION');
    const arr = pos.getArray();
    for (let i = 0; i < arr.length; i += 3) {
      let p = [arr[i] + translate[0], arr[i + 1] + translate[1], arr[i + 2] + translate[2]];
      if (rotateY) p = rotateVecY(p, rotateY);
      arr[i] = p[0]; arr[i + 1] = p[1]; arr[i + 2] = p[2];
    }
    if (rotateY) {
      for (const semantic of ['NORMAL', 'TANGENT']) {
        const acc = prim.getAttribute(semantic);
        if (!acc) continue;
        const a = acc.getArray();
        for (let i = 0; i < a.length; i += 3) {
          const r = rotateDirY([a[i], a[i + 1], a[i + 2]], rotateY);
          a[i] = r[0]; a[i + 1] = r[1]; a[i + 2] = r[2];
        }
      }
    }
  }
}
function removeNode(n) { if (n) n.dispose(); }
function setPose(n, position, rotationY = 0) {
  n.setTranslation(position);
  if (rotationY) {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotationY);
    n.setRotation([q.x, q.y, q.z, q.w]);
  } else n.setRotation([0, 0, 0, 1]);
  n.setScale([1, 1, 1]);
}
function worldBoundsOfNode(n) {
  // new nodes have identity rotation/scale, so geometry local bbox + translation
  const mesh = n.getMesh();
  if (!mesh) return null;
  const b = meshBounds(mesh.listPrimitives());
  const t = n.getTranslation();
  return { min: b.min.map((v, i) => v + t[i]), max: b.max.map((v, i) => v + t[i]), center: b.center.map((v, i) => v + t[i]),
    size: b.max.map((v, i) => v - b.min[i]) };
}
const round = v => Math.round(v * 1e5) / 1e5;
const shapeBox = (size, position = [0, 0, 0], extra = {}) => ({
  position: position.map(round), rotation: [0, 0, 0, 1], size: size.map(round),
  sphere: false, friction: .56, bounce: .06, ...extra
});
function hollowShapes([w, h, d], thickness, centerY = 0) {
  // closed/open box with bottom at centerY - h/2, four walls and a base.
  const y0 = centerY - h / 2;
  return [
    shapeBox([w, thickness, d], [0, y0 + thickness / 2, 0]),
    ...[-1, 1].flatMap(side => [
      shapeBox([w, h - thickness, thickness], [0, y0 + (h + thickness) / 2, side * (d - thickness) / 2]),
      shapeBox([thickness, h - thickness, d - 2 * thickness], [side * (w - thickness) / 2, y0 + (h + thickness) / 2, 0])
    ])
  ];
}

// --- map new nodes to stable gameplay names --------------------------------
const renameMap = {
  Criado_Mudo_Gaveta: 'wde_181',
  Escrivaninha_Gaveta_3: 'wde_182',
  Escrivaninha_Gaveta_2: 'wde_183',
  Escrivaninha_Gaveta_1: 'wde_184',
  Comoda_Gaveta_2: 'wde_185',
  Comoda_Gaveta_1: 'wde_186',
  Porta: 'wde_187',
  Ventilador_Cordinha: 'wde_50_split',
  Cortina_Esq: 'wde_35',
  Cortina_Dir: 'wde_34',
  Caneca: 'wde_78',
  Prato: 'wde_106',
  Mouse: 'wde_77',
  Teclado: 'wde_132',
  Caderno_1: 'wde_131',
  Livro_1: 'shelf-book-1',
  Livro_2: 'shelf-book-2',
  Livro_3: 'shelf-book-3',
  Livro_4: 'shelf-book-4',
  Livro_5: 'shelf-book-5',
  Planta_Vaso: 'shelf-plant',
  Caixa_Rosa: 'wardrobe-box-rose',
  Caixa_Roxa: 'wardrobe-box-plum',
  Cesto_Roupa: 'laundry-basket',
  Despertador: 'bedside-clock',
  Luminaria_Lava: 'Luminária de lava',
  Quadro_Lua: 'picture-1',
  Quadro_Paisagem_Grande: 'picture-2',
  Quadro_Gato: 'picture-3',
  Quadro_Por_do_Sol: 'picture-4',
  Quadro_Paisagem: 'picture-5'
};
// record source bounds for scene.json shapes before splitting/mutating
const newBounds = new Map();
for (const child of newTop) {
  const name = child.getName();
  if (name) newBounds.set(name, worldBoundsOfNode(child));
}
for (const child of newTop) {
  const name = child.getName();
  if (!name) continue;
  if (renameMap[name]) {
    child.setName(renameMap[name]);
    byName.set(renameMap[name], child);
  }
}
// The legacy source also carried old unpaired notebook/keyboard geometry
// (wde_131/wde_132) that the new model replaces; drop any legacy top-level
// node whose gameplay id now belongs to a mapped new-model node.
{
  const newTopSet = new Set(newTop);
  const newTopNames = new Set(newTop.map(child => child.getName()).filter(Boolean));
  for (const child of [...exportRoot.listChildren()]) {
    if (newTopSet.has(child)) continue;
    const name = child.getName();
    if (!name || !newTopNames.has(name)) continue;
    if (/^wde_\d+$/.test(name) || Object.values(renameMap).includes(name)) {
      child.dispose();
      if (byName.get(name) === child) byName.delete(name);
    }
  }
}

// --- source wall boxes carry smoothed diagonal corner normals ---------------
// The authored wall/ceiling/floor boxes already split vertices per face (24
// verts for 8 box corners), but their NORMAL accessor averages the adjacent
// box faces. That makes the lit faces (west/north) shade like the dark
// exterior faces. Recompute true flat face normals from the triangle winding.
function flattenPrimitiveNormals(prim) {
  const pos = prim.getAttribute('POSITION');
  const nor = prim.getAttribute('NORMAL');
  if (!pos || !nor) return;
  const pa = pos.getArray(), na = nor.getArray();
  const indices = prim.getIndices()?.getArray();
  const triangles = indices ? indices.length / 3 : pos.getCount() / 3;
  const at = i => indices ? indices[i] : i;
  for (let t = 0; t < triangles; t++) {
    const i0 = at(t * 3), i1 = at(t * 3 + 1), i2 = at(t * 3 + 2);
    const ax = pa[i0 * 3], ay = pa[i0 * 3 + 1], az = pa[i0 * 3 + 2];
    const ux = pa[i1 * 3] - ax, uy = pa[i1 * 3 + 1] - ay, uz = pa[i1 * 3 + 2] - az;
    const vx = pa[i2 * 3] - ax, vy = pa[i2 * 3 + 1] - ay, vz = pa[i2 * 3 + 2] - az;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    for (const vi of [i0, i1, i2]) {
      na[vi * 3] = nx; na[vi * 3 + 1] = ny; na[vi * 3 + 2] = nz;
    }
  }
  nor.setArray(na);
}
for (const child of newTop) {
  const name = child.getName() ?? '';
  const mesh = child.getMesh();
  if (!mesh) continue;
  const materials = mesh.listPrimitives().map(p => p.getMaterial()?.getName() ?? '');
  const isShell = /^Parede_/.test(name) || name === 'Teto' || name === 'Piso' ||
    materials.some(m => ['QT_Parede_Lilas', 'QT_Parede_Acento', 'QT_Teto', 'QT_Piso'].includes(m));
  if (!isShell) continue;
  for (const prim of mesh.listPrimitives()) flattenPrimitiveNormals(prim);
}

// --- Round-2 pillow shells on the legacy soft-body rigs ----------------------
// The soft rigs (wde_37/40 + wde_38/39/41/42) are preserved for physics/grab,
// but the legacy 972-tri pillow boxes are replaced by the new puffy pillow
// geometry and draped material. The source Travesseiro_* nodes themselves are
// still dropped below so they never ship as duplicate static pillows.
function findDescendant(rootNode, nameToFind) {
  if (rootNode.getName() === nameToFind) return rootNode;
  for (const child of rootNode.listChildren()) {
    const found = findDescendant(child, nameToFind);
    if (found) return found;
  }
  return null;
}
for (const { source, core } of [
  { source: 'Travesseiro_Branco', core: 'wde_37' },
  { source: 'Travesseiro_Verde', core: 'wde_40' }
]) {
  const src = node(source), target = node(core);
  const srcMesh = src?.getMesh();
  if (!srcMesh || !target) { console.warn('pillow source missing', source); continue; }
  const modelo = findDescendant(target, 'Modelo');
  if (!modelo) { console.warn('pillow mesh host missing', core); continue; }
  const pillowMesh = doc.createMesh(`${core}_pillow_mesh`);
  for (const prim of srcMesh.listPrimitives()) {
    const clone = clonePrimitive(prim);
    // The legacy pillows are skinned to [core, +x edge, -x edge] (skin 0/1).
    // Keep that armature deformable by painting smooth core<->edge weights on
    // the Round-2 shell: the centre follows wde_37/40, the side quarters follow
    // wde_38/39 (or wde_41/42). Joint index 0 is the core bone.
    const position = clone.getAttribute('POSITION');
    const arr = position.getArray(), count = position.getCount();
    const joints = new Uint16Array(count * 4);
    const weights = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      const x = arr[i * 3];
      const t = Math.min(1, Math.max(0, (Math.abs(x) - .03) / .17));
      const edge = t * t * (3 - 2 * t);
      joints[i * 4] = 0;
      joints[i * 4 + 1] = x >= 0 ? 1 : 2;
      weights[i * 4] = 1 - edge;
      weights[i * 4 + 1] = edge;
    }
    clone.setAttribute('JOINTS_0', doc.createAccessor()
      .setType('VEC4').setArray(joints).setBuffer(buffer));
    clone.setAttribute('WEIGHTS_0', doc.createAccessor()
      .setType('VEC4').setArray(weights).setBuffer(buffer));
    pillowMesh.addPrimitive(clone);
  }
  modelo.setMesh(pillowMesh);
  const costura = findDescendant(target, 'Costura');
  if (costura) costura.setMesh(null);
}

// remove replaced / hidden new nodes
for (const hidden of ['Celular', 'Notebook', 'Travesseiro_Branco', 'Travesseiro_Verde']) {
  const n = node(hidden);
  if (n) { removeNode(n); byName.delete(hidden); }
}

// --- drawers: split handles, create pulls, move old contents ----------------
const drawerMap = [
  // new node (renamed old id), old drawer id, pull id, handle rotation Y, primitive to split
  { newName: 'Criado_Mudo_Gaveta', id: 'wde_181', pull: 'wde_46', handleMat: 'QT_Latao' },
  { newName: 'Escrivaninha_Gaveta_3', id: 'wde_182', pull: 'wde_52', handleMat: 'QT_Latao' },
  { newName: 'Escrivaninha_Gaveta_2', id: 'wde_183', pull: 'wde_54', handleMat: 'QT_Latao' },
  { newName: 'Escrivaninha_Gaveta_1', id: 'wde_184', pull: 'wde_56', handleMat: 'QT_Latao' },
  { newName: 'Comoda_Gaveta_2', id: 'wde_185', pull: 'wde_139', handleMat: 'QT_Latao' },
  { newName: 'Comoda_Gaveta_1', id: 'wde_186', pull: 'wde_149', handleMat: 'QT_Latao' }
];
const handleSizes = {};
for (const entry of drawerMap) {
  const drawer = node(entry.id);
  if (!drawer) throw new Error('missing new drawer ' + entry.newName);
  // capture handle primitive bounds before split
  const prims = drawer.getMesh().listPrimitives();
  const hPrims = prims.filter(p => p.getMaterial()?.getName() === entry.handleMat);
  const hb = meshBounds(hPrims);
  handleSizes[entry.pull] = { size: hb.max.map((v, i) => v - hb.min[i]), center: hb.center };
  const opening = entry.id === 'wde_181' || entry.id === 'wde_186' ? -1 : 1;
  const pullRot = opening > 0 ? Math.PI : 0;
  // Pull node local orientation: local -Z is the outward/front face (matching
  // the old authored pull grip zones).
  splitPrimitives(drawer, m => m === entry.handleMat, entry.pull, { rotationY: pullRot, recenter: true });
}
// old handle size for 139/149 might be needed from new primitives already above
// map old drawer contents from layout.json
for (const entry of LAYOUT) {
  let newName = entry.newDrawer;
  const drawerId = entry.oldDrawer.match(/wde_\d+/)?.[0] ?? (newName === 'Guarda_Roupa_Gaveta' ? null : null);
  const targetName = newName === 'Guarda_Roupa_Gaveta' ? 'Guarda_Roupa_Gaveta' : drawerId;
  const drawer = node(targetName);
  if (!drawer) { console.warn('drawer missing', targetName); continue; }
  for (const placement of entry.placements) {
    const content = node(placement.id);
    if (!content) { console.warn('content missing', placement.id); continue; }
    const parent = content.getParentNode();
    // Soft-body ends (sock borders, outfit borders, bone helpers) are children
    // of their core node; keep their authored local offsets and move only the
    // core/root prop into the new drawer.
    if (parent && parent !== exportRoot) continue;
    if (parent) parent.removeChild(content);
    drawer.addChild(content);
    content.setTranslation(placement.pos);
    content.setRotation([0, 0, 0, 1]);
  }
}

// --- Porta door handle wde_36 -------------------------------------------------
{
  const door = node('wde_187');
  const hPrims = door.getMesh().listPrimitives().filter(p => p.getMaterial()?.getName() === 'QT_Latao');
  const hb = meshBounds(hPrims);
  handleSizes.wde_36 = { size: hb.max.map((v, i) => v - hb.min[i]), center: hb.center };
  splitPrimitives(door, m => m === 'QT_Latao', 'wde_36', { rotationY: 0, recenter: true });
}

// --- wardrobe door handles ---------------------------------------------------
for (const [doorName, handleName] of [['Guarda_Roupa_Porta_Esq', 'Guarda_Roupa_Porta_Esq_Handle'],
  ['Guarda_Roupa_Porta_Dir', 'Guarda_Roupa_Porta_Dir_Handle']]) {
  const door = node(doorName);
  if (!door) continue;
  const hPrims = door.getMesh().listPrimitives().filter(p => p.getMaterial()?.getName() === 'QT_Latao');
  if (!hPrims.length) continue;
  const handleNode = splitPrimitives(door, m => m === 'QT_Latao', handleName, { recenter: true });
  if (handleNode) byName.set(handleName, handleNode);
}

// --- Monitor screen wde_188 and Espelho glass wde_32 -------------------------
{
  const monitor = node('Monitor');
  const sb = meshBounds(monitor.getMesh().listPrimitives().filter(p => p.getMaterial()?.getName() === 'QT_Tela_Monitor'));
  handleSizes.wde_188 = { size: sb.max.map((v, i) => v - sb.min[i]), center: sb.center };
  splitPrimitives(monitor, m => m === 'QT_Tela_Monitor', 'wde_188', { recenter: true });
  const mirror = node('Espelho');
  const gb = meshBounds(mirror.getMesh().listPrimitives().filter(p => p.getMaterial()?.getName() === 'QT_Espelho'));
  handleSizes.wde_32 = { size: gb.max.map((v, i) => v - gb.min[i]), center: gb.center };
  splitPrimitives(mirror, m => m === 'QT_Espelho', 'wde_32', { recenter: false });
}

// --- Ventilador_Cordinha: static thin cord + pull knob wde_50 -----------------
{
  const cord = node('wde_50_split');
  if (cord) {
    // newest export pivots the node at the fan housing (y = 2.3); two
    // connected components: the long thin cord and the bottom knob.
    const knob = splitByComponents(cord, list => {
      return [...list].sort((a, b) => (a.bounds.max[1] - a.bounds.min[1]) - (b.bounds.max[1] - b.bounds.min[1]))[0];
    }, 'wde_50', { recenter: true });
    cord.setName('Ventilador_Cordao');
    byName.delete('wde_50_split');
    byName.set('Ventilador_Cordao', cord);
    byName.set('wde_50', knob);
  }
}

// --- Caneca: rotate geometry 180° around Y so the handle is on -X (old grip/profile)
// and split the handle component as "Alça curva" so physics builds the open loop.
{
  const mug = node('wde_78');
  if (mug) {
    const handleNode = splitByComponents(mug, list => {
      // handle is the thin z component (bbox depth ~14 mm vs body ~80 mm)
      return [...list].sort((a, b) =>
        (a.bounds.max[2] - a.bounds.min[2]) - (b.bounds.max[2] - b.bounds.min[2]))[0];
    }, 'Alça curva', { rotateY: Math.PI, recenter: false });
    // Centre the cup body on the node origin (the source origin was the AABB
    // centre including the handle); the handle then sits at local x ~ -0.08,
    // exactly like the old mug's grip/handle-loop contract.
    const shift = [-0.02, 0, 0];
    transformNodeGeometry(mug, { translate: shift });
    transformNodeGeometry(handleNode, { translate: shift });
    handleNode.setTranslation([0, 0, 0]);
    handleNode.setRotation([0, 0, 0, 1]);
    // Wrap the body mesh in a named child so snapshotCrockery finds the
    // intact ceramic mesh by its legacy name.
    const bodyMesh = mug.getMesh();
    if (bodyMesh) {
      mug.setMesh(null);
      const bodyNode = doc.createNode('Cerâmica inteira').setMesh(bodyMesh);
      mug.addChild(bodyNode);
      byName.set('Cerâmica inteira', bodyNode);
    }
  }
}
// Same intact-mesh child naming for the plate.
{
  const plate = node('wde_106');
  if (plate && plate.getMesh()) {
    const bodyMesh = plate.getMesh();
    plate.setMesh(null);
    const bodyNode = doc.createNode('Cerâmica inteira').setMesh(bodyMesh);
    plate.addChild(bodyNode);
    byName.set('Cerâmica inteira', bodyNode);
  }
}

// --- attach legacy fracture pieces & handle loop cleanups -------------------
for (const n of [...exportRoot.listChildren()]) {
  if (n.getName() === 'Alça curva' && n.getParentNode() === exportRoot) n.dispose();
}
for (const [parentName, range] of [['wde_78', [79, 105]], ['wde_106', [107, 127]]]) {
  const parent = node(parentName);
  if (!parent) continue;
  for (const child of [...exportRoot.listChildren()]) {
    const m = /^wde_(\d+)$/.exec(child.getName() ?? '');
    if (!m) continue;
    const id = Number(m[1]);
    if (id < range[0] || id > range[1]) continue;
    exportRoot.removeChild(child);
    parent.addChild(child);
    child.setTranslation([0, 0, 0]);
    child.setRotation([0, 0, 0, 1]);
  }
}

// --- Caneca visual: the previous bedroom's hollow mug -------------------------
// The new model's mug is a solid cylinder (no opening) and smaller than the
// legacy fracture pieces wde_79..wde_105, so a break swapped a small closed
// mug for large open shards. Use the legacy intact body + handle the shards
// were cut from (tools/bedroom-build/legacy-mug.glb.gz, see
// extract-legacy-mug.mjs); the legacy mug is centred on its origin and is
// 0.109 m tall, so the node rises by half the height difference to keep it
// standing on the desk.
{
  const mug = node('wde_78');
  const LEGACY_MUG = here('./legacy-mug.glb.gz');
  if (mug && existsSync(LEGACY_MUG)) {
    const mugDoc = await io.readBinary(new Uint8Array(gunzipSync(readFileSync(LEGACY_MUG))));
    mergeDocuments(doc, mugDoc);
    const legacy = gltfRoot.listNodes().find(n => n.getName() === 'legacy-mug');
    if (!legacy) throw new Error('legacy-mug node missing after merge');
    for (const child of [...mug.listChildren()]) {
      if (child.getName() === 'Cerâmica inteira' || child.getName() === 'Alça curva') child.dispose();
    }
    for (const child of [...legacy.listChildren()]) {
      legacy.removeChild(child);
      mug.addChild(child);
      child.setTranslation([0, 0, 0]).setRotation([0, 0, 0, 1]).setScale([1, 1, 1]);
      byName.set(child.getName(), child);
    }
    for (const extra of gltfRoot.listScenes()) {
      if (!extra.listChildren().includes(legacy)) continue;
      extra.removeChild(legacy);
      if (extra !== scene && !extra.listChildren().length) extra.dispose();
    }
    legacy.dispose();
    const [x, y, z] = mug.getTranslation();
    mug.setTranslation([x, y + (0.109 - 0.09) / 2, z]);
  }
}

// --- place old objects without a new-model counterpart ----------------------
const placements = {
  // Soft pillows sit on the mattress at the new model's authored pillow
  // positions; their geometry is the Round-2 pillow shell (see above).
  wde_37: [[0.91, 0.62, 2.19], 0],
  wde_40: [[1.39, 0.62, 2.19], 0],
  // folded hoodie on the bed, rubber caterpillar on the pink throw
  wde_43: [[1.35, 0.648, 1.55], 0.2],
  wde_128: [[0.95, 0.684, 0.80], 0.35],
  // keys + pencil on the desk front strip
  wde_133: [[-1.22, 0.795, -1.92], 0.25],
  wde_134: [[-1.05, 0.786, -1.93], 0.1],
  // prep items next to the interactive laptop on the dresser
  wde_135: [[0.25, 0.879, -2.15], 0],
  wde_136: [[0.25, 0.861, -2.30], 0.12],
  wde_137: [[0.85, 0.898, -2.18], 0],
  wde_138: [[0.85, 0.885, -2.34], 0],
  // new-model biscuits: on the desk clear of the old plate and its seeds
  Biscoito_1: [[-1.38, 0.776, -1.90], 0.2],
  Biscoito_2: [[-1.46, 0.776, -1.92], -0.3]
};
for (const [id, [position, yaw]] of Object.entries(placements)) {
  const n = node(id);
  if (!n) { console.warn('placement missing', id); continue; }
  setPose(n, position, yaw);
}
// Phone wde_51 is placed by upgradeBedroom (phone position on the nightstand).

// --- align the legacy exterior to the new north window ----------------------
const isExterior = n => {
  const name = n.getName() ?? '';
  if (name.startsWith('street_') || name.startsWith('sky_')) return true;
  const m = /^wde_(\d+)$/.exec(name);
  if (!m) return false;
  const id = Number(m[1]);
  return (id <= 31) || id === 33 || (id >= 189 && id <= 267);
};
for (const child of exportRoot.listChildren()) {
  if (!isExterior(child)) continue;
  const local = new THREE.Matrix4().compose(
    new THREE.Vector3(...child.getTranslation()),
    new THREE.Quaternion(...child.getRotation()),
    new THREE.Vector3(...child.getScale())
  );
  const m = alignMatrix.clone().multiply(local);
  child.setMatrix(m.toArray());
}

// --- prop GLBs from public/assets/bedroom/props/ (wardrobe contents) --------
const wardrobePlacements = {
  'wardrobe-storage-box-1': [0.0, 0.0, 0.0, [-1.140, 0.310, 2.320]],
  'wardrobe-storage-box-2': [0.0, 0.0, 0.0, [-1.140, 0.510, 2.320]],
  'wardrobe-hanging-shirt-1': [0.0, 0.0, 0.0, [-1.140, 1.430, 2.200]],
  'wardrobe-hanging-shirt-2': [0.0, 0.0, 0.0, [-0.700, 1.700, 2.200]],
  'wardrobe-hanging-shirt-3': [0.0, 0.0, 0.0, [-0.420, 1.700, 2.200]],
  'wardrobe-shoe-box': [0.0, 0.0, 0.0, [-0.560, 0.280, 2.310]],
  // Round-2 shelf layout from docs/pietra-bedroom/ASSETS.md (glTF bbox centres)
  'wardrobe-shirt-1': [0.0, 0.0, 0.0, [-1.298, 1.5945, 2.102]],
  'wardrobe-shirt-2': [0.0, 0.0, 0.0, [-0.996, 1.5945, 2.102]],
  'wardrobe-shirt-3': [0.0, 0.0, 0.0, [-1.298, 1.5945, 2.376]],
  'wardrobe-hat': [0.0, 0.0, 0.0, [-1.004, 1.6145, 2.3325]],
  'wardrobe-scarf': [0.0, 0.0, 0.0, [-1.273, 1.590, 1.9685]]
};
// Round-4 style props: anchor = world glTF position of the prop's Blender-local
// origin (base centre on its support surface), yaw rotates the authored front
// (+Y Blender = -Z glTF) toward the room.
const stylePropPlacements = {
  'desk-pen-cup': { anchor: [-1.44, 0.7705, -1.90], yaw: Math.PI },
  'desk-sticky-notes': { anchor: [-2.13, 1.22, -1.42], yaw: -Math.PI / 2 },
  'desk-spiral-notebook': { anchor: [-2.13, 1.22, -1.64], yaw: -Math.PI / 2 },
  'shelf-book-stack': { anchor: [-2.13, 1.22, -1.90], yaw: -Math.PI / 2 },
  'desk-storage-basket': { anchor: [-2.135, 2.035, -1.14], yaw: -Math.PI / 2 },
  'floor-wastepaper-bin': { anchor: [-0.10, 0.0, -2.02], yaw: 0 },
  'shelf-lucky-cat': { anchor: [-2.135, 2.035, -0.80], yaw: -Math.PI / 2 },
  'shelf-pothos': { anchor: [-2.13, 2.035, -1.94], yaw: -Math.PI / 2 },
  // Round-2 props: desk lamp (base on desk, lit towards the room) +
  // trailing pothos on the wardrobe top and on the over-bed shelf.
  'desk-lamp': { anchor: [-0.35, 0.7705, -2.18], yaw: Math.PI },
  'wardrobe-pothos': { anchor: [-0.32, 2.0910, 2.02], yaw: 0 },
  'shelf-trailing-plant': { anchor: [0.78, 2.1010, 2.35], yaw: 0 }
};
const STYLE_PROP_NAMES = {
  'desk-pen-cup': 'Copo de canetas', 'desk-sticky-notes': 'Bloco de notas adesivas',
  'desk-spiral-notebook': 'Caderno espiral', 'shelf-book-stack': 'Pilha de livros',
  'desk-storage-basket': 'Cesto organizador', 'floor-wastepaper-bin': 'Lixeira de papel',
  'shelf-lucky-cat': 'Gatinho da sorte', 'shelf-pothos': 'Jiboia',
  'desk-lamp': 'Abajur de mesa', 'wardrobe-pothos': 'Jiboia do armário',
  'shelf-trailing-plant': 'Jiboia da prateleira'
};
const propMeta = existsSync(PROPS_DIR + '/props.json')
  ? JSON.parse(readFileSync(PROPS_DIR + '/props.json', 'utf8')) : null;
if (propMeta?.props) {
  for (const [id, spec] of Object.entries(propMeta.props)) {
    const file = PROPS_DIR + '/' + spec.file;
    if (!existsSync(file)) continue;
    const bytesProp = readFileSync(file);
    const propDoc = await io.readBinary(new Uint8Array(bytesProp));
    const propRoot = propDoc.getRoot();
    const propScene = propRoot.listScenes()[0];
    const srcNode = propScene.listChildren()[0];
    const resolver = createDefaultPropertyResolver(doc, propDoc);
    const map = copyToDocument(doc, propDoc, [srcNode], resolver);
    const target = map.get(srcNode);
    if (!target) throw new Error('could not copy prop ' + id);
    target.setName(id);
    exportRoot.addChild(target);
    let position, rotation = [0, 0, 0, 1];
    const stylePlacement = stylePropPlacements[id];
    if (stylePlacement) {
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), stylePlacement.yaw);
      const anchorLocal = spec.anchor_local_gltf ?? spec.bbox_center_local;
      const rotated = new THREE.Vector3(...anchorLocal).applyQuaternion(q);
      position = stylePlacement.anchor.map((v, i) => round(v - rotated.getComponent(i)));
      rotation = [q.x, q.y, q.z, q.w];
    } else {
      const base = wardrobePlacements[id];
      const centre = base?.[3] ?? [0, 0, 0];
      if (spec.legacy_anchor) {
        position = centre.map((v, i) => v - spec.legacy_anchor.local_offset[i]);
      } else {
        position = centre.map((v, i) => v - spec.bbox_center_local[i]);
      }
    }
    target.setTranslation(position);
    target.setRotation(rotation);
    target.setScale([1, 1, 1]);
    target.setExtras({
      profileId: id,
      massKg: spec.mass_kg,
      colliderShapes: spec.collider.shapes.map(shape => ({
        size: shape.size, position: shape.position, rotation: shape.rotation,
        friction: spec.friction ?? .6, bounce: spec.restitution ?? .02, sphere: false
      }))
    });
    byName.set(id, target);
  }
  console.log('[props] merged', Object.keys(propMeta.props).length, 'prop GLBs');
}

// --- build scene.json -------------------------------------------------------
const old = legacyJson;
const df = structuredClone(old);
// keep old content / preserved props definitions, update mapped ones
const propById = new Map(df.props.map(p => [p.id, p]));
const updateShape = (id, shapes) => {
  const p = propById.get(id);
  if (!p) throw new Error('missing prop ' + id);
  p.shapes = shapes;
};
const setSingleShape = (id, size, center = [0, 0, 0]) => updateShape(id, [shapeBox(size, center)]);
// pulls / drawer fronts
for (const [pull, hs] of Object.entries(handleSizes)) {
  if (!['wde_46', 'wde_52', 'wde_54', 'wde_56', 'wde_139', 'wde_149'].includes(pull)) continue;
  setSingleShape(pull, hs.size, [0, 0, 0]);
}
// mapped new props
const nb = name => newBounds.get(name);
const shapeOf = (newName, extra = {}) => {
  const b = nb(newName);
  // New GLB node origins are the object AABB centres, so the local shape
  // centre is the origin (the stored b.center is world-space).
  return [shapeBox(b.size, [0, 0, 0], extra)];
};
setSingleShape('wde_36', handleSizes.wde_36.size);
{
  // update wde_36 name and mark dual-sided handle geometry
  const p = propById.get('wde_36');
  p.dualSided = true;
  p.shapes[0].position = [0, 0, 0];
}
setSingleShape('wde_50', [0.036, 0.057, 0.036]);
setSingleShape('wde_51', [0.105, 0.206, 0.022]);
setSingleShape('wde_77', nb('Mouse').size);
// The legacy mug visual (see above) keeps the legacy cylinder collider.
updateShape('wde_78', structuredClone(old.props.find(p => p.id === 'wde_78').shapes));
setSingleShape('wde_106', [0.216, 0.015, 0.216]);
setSingleShape('wde_131', nb('Caderno_1').size);
setSingleShape('wde_132', nb('Teclado').size);
// new props
const addProp = (id, name, shapes, extra = {}) => {
  const p = { id, name, PreparationItem: 0, mass: .2, isKinematic: false, shapes, breakSpeed: 0, fractures: null, ...extra };
  df.props.push(p); propById.set(id, p);
};
addProp('bedside-clock', 'Despertador', [shapeBox([0.138, 0.174, 0.052], [0, 0, 0])], { mass: .31 });
addProp('Caderno_2', 'Caderno de capa dura 2', shapeOf('Caderno_2'), { mass: .34 });
addProp('Caderno_3', 'Caderno de capa dura 3', shapeOf('Caderno_3'), { mass: .36 });
addProp('Biscoito_1', 'Biscoito 1', shapeOf('Biscoito_1'), { mass: .015 });
addProp('Biscoito_2', 'Biscoito 2', shapeOf('Biscoito_2'), { mass: .015 });
addProp('Pasta_Verde', 'Pasta verde', shapeOf('Pasta_Verde'), { mass: .12 });
addProp('Vasinho_Cacto', 'Vasinho de cacto', shapeOf('Vasinho_Cacto'), { mass: .28, breakSpeed: 3 });
addProp('Gabinete_PC', 'Gabinete do PC', shapeOf('Gabinete_PC'), { mass: 5.2 });
addProp('Luminária de lava', 'Luminária de lava', shapeOf('Luminaria_Lava'), { mass: .55, breakSpeed: 2.8 });
addProp('laundry-basket', 'Cesto de roupa', hollowShapes([0.52, 0.323, 0.38], .03, 0), { mass: .68 });
addProp('wardrobe-box-rose', 'Caixa de armazenamento', hollowShapes([0.36, 0.15, 0.30], .012, 0), { mass: .35 });
addProp('wardrobe-box-plum', 'Caixa de armazenamento', hollowShapes([0.40, 0.18, 0.30], .012, 0), { mass: .35 });
for (let i = 1; i <= 5; i++) {
  addProp(`shelf-book-${i}`, 'Livro da prateleira', shapeOf(`Livro_${i}`), { mass: .14 });
}
addProp('shelf-plant', 'Vaso de planta', shapeOf('Planta_Vaso'), { mass: .37, breakSpeed: 3 });

// --- Round-4 style props: scene prop defs + authored grip zones --------------
// Same zone construction as src/bedroom-grips.mjs (blockSides / topEdge / caps)
// so every new prop works through controller, tracked-physical and adaptive
// grab paths. Zones are authored in prop-local glTF coordinates around the
// collider shapes from props.json.
const STYLE_APPROACH = 105;
const sNorm = ([x, y, z]) => { const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };
const sZone = (zone_id, local_position_m, local_normal, local_tangent, finger_pose, extra = {}) => ({
  zone_id, left_hand_allowed: true, right_hand_allowed: true,
  local_position_m, local_normal, local_tangent,
  approach_half_angle_deg: extra.approach_half_angle_deg ?? STYLE_APPROACH,
  approach_weight: extra.approach_weight ?? .008,
  finger_pose, ...extra
});
const sHalf = def => def.shapes[0].size.map(v => v / 2);
const sCenter = def => def.shapes[0].position;
const sSurface = (center_m, extra = {}) => ({ center_m, axis: [0, 1, 0], thumb_search: true,
  thumb_radius_m: .009, finger_radius_m: .009, fit: true, seed_curl: .30, ...extra });
function sBoxSides(def, { count = 8, finger_pose = 'power', tangent = 'up', reach_m = .095,
  clearance_m = .035, approach = STYLE_APPROACH, offset_y = 0 } = {}) {
  const half = sHalf(def), center = sCenter(def);
  return Array.from({ length: count }, (_, i) => {
    const a = 2 * Math.PI * i / count, x = Math.cos(a), z = Math.sin(a);
    const onX = Math.abs(x) / half[0] >= Math.abs(z) / half[2] - 1e-9;
    const scale = 1 / Math.max(Math.abs(x) / half[0], Math.abs(z) / half[2]);
    const anchor = [x * scale, z * scale];
    const normal = onX ? [Math.sign(x), 0, 0] : [0, 0, Math.sign(z)];
    const edge = tangent === 'edge' ? [-normal[2], 0, normal[0]] : [0, 1, 0];
    return sZone(`side-${i}`, [center[0] + anchor[0], center[1] + offset_y, center[2] + anchor[1]],
      normal, edge, finger_pose, { reach_m, clearance_m, approach_half_angle_deg: approach });
  });
}
function sCap(def, { position, normal, tangent = [1, 0, 0], finger_pose = 'power',
  reach_m = .095, clearance_m = .035, approach = STYLE_APPROACH, secondary = false, id = 'top' } = {}) {
  return sZone(id, position, normal, tangent, finger_pose,
    { reach_m, clearance_m, approach_half_angle_deg: approach, ...(secondary ? { two_hand_role: 'either' } : {}) });
}
function sTopEdgeZones(def, { finger_pose = 'pinch', reach_m = .075, clearance_m = .05,
  approach = 145, prefix = 'edge', pinch_like = false } = {}) {
  const half = sHalf(def), center = sCenter(def);
  const edges = [[1, 0, 0, [0, 0, 1]], [-1, 0, 0, [0, 0, 1]], [0, 0, 1, [1, 0, 0]], [0, 0, -1, [1, 0, 0]]];
  return edges.map(([x, , z, tangent], i) => {
    const normal = sNorm([x, 0, z]);
    const belowTop = half[1] < .045 ? Math.min(.02, half[1] * .8) : .014;
    const thumb = sNorm([x * half[0], Math.max(0, half[1] - belowTop), z * half[2]]);
    return sZone(`${prefix}-${i}`, [center[0] + x * half[0], center[1] + half[1], center[2] + z * half[2]],
      normal, tangent, finger_pose, { approach_half_angle_deg: approach, reach_m, clearance_m,
        approach_weight: 0, local_palm_normal: [0, 1, 0], local_wrist_direction: normal,
        contact_grip: sSurface(center, { axis: tangent, thumb_direction: thumb,
          ...(pinch_like ? { pinch_like: true } : {}) }) });
  });
}
function sBlockZones(def, { reach_m = .06, clearance_m = .036, offset_y = 0, approach = STYLE_APPROACH } = {}) {
  const half = sHalf(def), center = sCenter(def);
  const grip = sSurface(center);
  // Round-4 style props all use top-edge wrap zones (palm above the rim,
  // fingers over the edge) — works for thin pads and wide containers alike.
  const flat = true;
  const sides = flat
    ? sTopEdgeZones(def, { finger_pose: 'power', reach_m: .075, clearance_m: .05, prefix: 'side', pinch_like: true, approach })
    : sBoxSides(def, { finger_pose: 'power', reach_m, clearance_m, offset_y }).map(entry => {
        const normal = entry.local_normal;
        const tg = [-normal[2], 0, normal[0]];
        return { ...entry, local_tangent: tg, local_wrist_direction: tg, thumb_up: true, contact_grip: { ...grip } };
      });
  return [
    ...sides,
    sCap(def, { position: [center[0], center[1] + half[1] + offset_y, center[2]], normal: [0, 1, 0], tangent: [1, 0, 0], finger_pose: 'power', reach_m, clearance_m, approach }),
    sCap(def, { position: [center[0], center[1] - half[1] + offset_y, center[2]], normal: [0, -1, 0], tangent: [1, 0, 0], finger_pose: 'power', reach_m, clearance_m, approach, id: 'bottom' })
  ].map(entry => entry.contact_grip ? entry : { ...entry, contact_grip: { ...grip } });
}
if (propMeta?.props) {
  for (const [id, spec] of Object.entries(propMeta.props)) {
    if (!stylePropPlacements[id]) continue;
    const shapes = spec.collider.shapes.map(shape => shapeBox(shape.size, shape.position, {
      rotation: shape.rotation ?? [0, 0, 0, 1], friction: spec.friction ?? .56, bounce: spec.restitution ?? .04
    }));
    const def = { id, name: STYLE_PROP_NAMES[id] ?? id, PreparationItem: 0, mass: spec.mass_kg,
      isKinematic: false, shapes, breakSpeed: 0, fractures: null, profileId: id };
    def.gripZones = sBlockZones(def);
    df.props.push(def); propById.set(id, def);
  }
}

// fixes to preserved old props: phone kinematic false (as upgrade did), etc.
{
  const phone = propById.get('wde_51');
  phone.isKinematic = false;
}

// soft / garments unchanged (all bones/cores kept in GLB)
// drawers shapes
function trayShapes(interior, front, friction = .56, bounce = .06) {
  const { min, max } = interior;
  const t = .016;
  const w = max[0] - min[0], h = max[1] - min[1], d = max[2] - min[2];
  const cx = (min[0] + max[0]) / 2, cz = (min[2] + max[2]) / 2;
  const box = (size, position) => ({ position: position.map(round), rotation: [0, 0, 0, 1],
    size: size.map(round), sphere: false, friction, bounce });
  const shapes = [
    box(front.size, front.position),
    box([w, t, d], [cx, min[1] - t / 2, cz]),
    box([t, h, d], [min[0] - t / 2, (min[1] + max[1]) / 2, cz]),
    box([t, h, d], [max[0] + t / 2, (min[1] + max[1]) / 2, cz]),
    box([w, h, t], [cx, (min[1] + max[1]) / 2, min[2] - t / 2])
  ];
  // if open along -Z the back wall is at max z, not min z
  return shapes;
}
const drawerInteriors = {
  wde_181: { min: [-.174, -.054, .020], max: [.174, .050, .324], open: -1,
    front: { size: [.40, .16, .02], position: [0, 0, .01] } },
  wde_182: { min: [-.184, -.069, -.554], max: [.184, .065, -.020], open: 1,
    front: { size: [.42, .19, .02], position: [0, 0, -.01] } },
  wde_183: { min: [-.184, -.069, -.554], max: [.184, .065, -.020], open: 1,
    front: { size: [.42, .19, .02], position: [0, 0, -.01] } },
  wde_184: { min: [-.184, -.069, -.554], max: [.184, .065, -.020], open: 1,
    front: { size: [.42, .19, .02], position: [0, 0, -.01] } },
  wde_185: { min: [-.344, -.114, -.414], max: [.344, .110, -.040], open: 1,
    front: { size: [.74, .28, .02], position: [0, 0, -.03] } },
  wde_186: { min: [-.344, -.114, -.414], max: [.344, .110, -.040], open: 1,
    front: { size: [.74, .28, .02], position: [0, 0, -.03] } }
};
df.drawers = df.drawers.map(d => {
  const spec = drawerInteriors[d.id];
  const shapes = trayShapes({ min: spec.min, max: spec.max }, spec.front);
  if (spec.open < 0) {
    // tray body extends +Z, back wall at maxZ: replace the -Z back shape
    shapes[4] = shapeBox([spec.max[0] - spec.min[0], spec.max[1] - spec.min[1], .016],
      [(spec.min[0] + spec.max[0]) / 2, (spec.min[1] + spec.max[1]) / 2, spec.max[2] + .008]);
  }
  return { ...d, shapes, frog: d.id === 'wde_186' ? 'wde_150' : null };
});
// pulls
const pullDefs = {
  wde_36: { direction: [0, -1, 0], Travel: .057, drawer: null, cord: null },
  wde_46: { direction: [0, 0, -1], Travel: .34, drawer: 'wde_181', cord: null },
  wde_50: { direction: [0, -1, 0], Travel: .15, drawer: null, cord: [0.36, 2.30, 0.1] },
  wde_52: { direction: [0, 0, 1], Travel: .57, drawer: 'wde_182', cord: null },
  wde_54: { direction: [0, 0, 1], Travel: .57, drawer: 'wde_183', cord: null },
  wde_56: { direction: [0, 0, 1], Travel: .57, drawer: 'wde_184', cord: null },
  wde_139: { direction: [0, 0, 1], Travel: .41, drawer: 'wde_185', cord: null },
  wde_149: { direction: [0, 0, 1], Travel: .41, drawer: 'wde_186', cord: null }
};
df.pulls = df.pulls.map(p => ({ ...p, ...pullDefs[p.id] }));
// door
df.door = {
  id: 'wde_187', handle: 'wde_36',
  shapes: [shapeBox([.89, 2.09, .07], [.445, 0, 0])]
};
// station moves to the dresser / interactive laptop spot
df.station = { position: [0.55, 0.92, -2.21], rotation: [0, 0, 0, 1],
  shape: shapeBox([.34, .14, .23], [0, 0, 0]) };
// phone / mirror / monitor / curtains
df.phone = { id: 'wde_51', screen: [0, 0, -0.014], size: [0.09954, 0.1896] };
df.mirror = 'wde_32';
df.monitor = 'wde_188';
df.curtains = ['wde_34', 'wde_35'];
// start / forward from MAPPING §8: window/desk-facing variant at the same
// floor point, matching the old room's window-facing spawn (and keeping the
// east-wall mirror reflection out of the first frame).
df.start = [-0.15, 1.53, 0.80];
{
  const raw = [-0.25, -0.08, -0.97];
  const length = Math.hypot(...raw);
  df.forward = raw.map(v => Math.round(v / length * 1e6) / 1e6);
}

// lights: new room sun/window + bed lamp + corridor; legacy night street lamps aligned
const newLights = [
  // Warm late-afternoon sun raking in through the north window (golden hour);
  // direction matches the baked sun-shaft field in src/bedroom-scenery.js.
  { name: 'Sol pela janela', position: [-1.75, 2.75, -4.35], direction: [0.40, -0.38, 0.83],
    type: 'Spot', color: [1, 0.76, 0.50], intensity: 3.8, range: 9.3, angle: 52, night: false, shadow: true },
  // Soft golden bounce fill (scenery keeps its runtime intensity, colour is authored here).
  { name: 'Preenchimento do quarto', position: [0, 2.65, 0], direction: [-0.55, -0.65, -0.52],
    type: 'Directional', color: [1, 0.85, 0.66], intensity: .55, range: 1, angle: 30, night: false, shadow: false },
  // Warm room bounce replacing the old cold blue point.
  { name: 'Luz ambiente fria', position: [0.0, 2.35, 0.2], direction: [0, 0, 1],
    type: 'Point', color: [1.0, 0.82, 0.63], intensity: .34, range: 4.6, angle: 30, night: false, shadow: false },
  { name: 'Abajur', position: [.17, 1.0, 2.37], direction: [0, 0, -1],
    type: 'Point', color: [1, .70, .44], intensity: .72, range: 1.9, angle: 30, night: false, shadow: false },
  { name: 'Luz do corredor', position: [1.6, 1.9, -2.9], direction: [0, 0, -1],
    type: 'Point', color: [1, .7, .47], intensity: .35, range: 1.05, angle: 30, night: false, shadow: false }
];
const legacyNightLights = old.lights.filter(l => l.night).map(l => ({
  ...l,
  position: alignPoint(l.position),
  direction: alignDir(l.direction)
}));
df.lights = [...newLights, ...legacyNightLights];

// externals metadata: transform legacy street routes so ?legacyStreet still works
df.cars = old.cars.map(car => ({ ...car, route: car.route.map(alignPoint) }));
df.walkers = old.walkers.map(w => ({ ...w, route: w.route.map(alignPoint) }));
// specials/window keep old ids (nodes retained and transformed in GLB)
df.specials = { ...old.specials };
df.window = structuredClone(old.window);

// --- static colliders derived from the new room geometry --------------------
const colliders = [];
const addCollider = (profileId, position, size, rotation = [0, 0, 0, 1], friction = .56, bounce = .06) => {
  colliders.push({ profileId, position: position.map(round), rotation,
    shape: { position: [0, 0, 0], rotation: [0, 0, 0, 1], size: size.map(round),
      sphere: false, friction, bounce } });
};
const boxFromBounds = (profileId, min, max) => addCollider(profileId,
  [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2],
  [max[0] - min[0], max[1] - min[1], max[2] - min[2]]);
// shell: floor, walls, ceiling, sill, glass
boxFromBounds('room-floor', [-2.25, -0.10, -2.50], [2.25, 0, 2.50]);
for (const name of ['Parede_Leste', 'Parede_Oeste', 'Parede_Sul', 'Parede_Norte_A',
  'Parede_Norte_B', 'Parede_Norte_C', 'Parede_Norte_SobJanela', 'Parede_Norte_SobreJanela',
  'Parede_Norte_SobrePorta']) {
  const n = node(name); if (!n) continue;
  const b = worldBoundsOfNode(n);
  boxFromBounds('room-structure', b.min, b.max);
}
{
  const teto = worldBoundsOfNode(node('Teto'));
  if (teto) boxFromBounds('room-structure', teto.min, teto.max);
  const peitoril = worldBoundsOfNode(node('Peitoril'));
  if (peitoril) boxFromBounds('room-furnishing', peitoril.min, peitoril.max);
  const glass = worldBoundsOfNode(node('Janela_Vidro'));
  if (glass) boxFromBounds('room-glass', glass.min, glass.max);
  const mirror = worldBoundsOfNode(node('Espelho')) || worldBoundsOfNode(node('wde_32'));
  if (mirror) {
    // Espelho now split: use combined bbox of frame and glass node
    const b = newBounds.get('Espelho');
    if (b) boxFromBounds('room-glass', b.min, b.max);
  }
}
// bed: frame/base + headboard + mattress + bedding (support surfaces at real heights)
{
  const cama = newBounds.get('Cama');
  if (cama) {
    // headboard (high south part), rails/base
    addCollider('room-furnishing', [1.15, .57, 2.43], [1.19, 1.14, .10]);
    addCollider('room-furnishing', [1.15, .30, 1.42], [1.19, .60, 2.00]);
    addCollider('room-furnishing', [1.15, .22, .43], [1.19, .44, .06]);
  }
  const colchao = newBounds.get('Colchao');
  if (colchao) boxFromBounds('room-cloth', colchao.min, colchao.max);
  const edredom = newBounds.get('Edredom');
  if (edredom) boxFromBounds('room-cloth', edredom.min, edredom.max);
  const manta = newBounds.get('Manta_Rosa');
  if (manta) boxFromBounds('room-cloth', manta.min, manta.max);
}
// niche furniture around drawer cavities
{
  // Criado_Mudo: overlay front panel occupies z [2.08,2.10]; carcass starts
  // at z 2.102 so the tray slides without clipping.
  const cz = 2.301, cd = .398;
  addCollider('room-furnishing', [0.30, .617, cz], [.50, .086, cd]); // top
  addCollider('room-furnishing', [0.30, .223, cz], [.50, .446, cd]); // lower body (below cavity)
  addCollider('room-furnishing', [0.079, .51, cz], [.058, .128, cd]); // left side (inner .108)
  addCollider('room-furnishing', [0.521, .51, cz], [.058, .128, cd]); // right side (inner .492)
  addCollider('room-furnishing', [0.30, .51, 2.461], [.38, .128, .078]); // back (starts 2.422)
}
{
  // Comoda: drawer overlays occupy z [-2.05,-2.03]; carcass front face is
  // trimmed to -2.052 so both trays travel freely.
  const mz = -2.266, md = .428;
  addCollider('room-furnishing', [0.55, .794, mz], [.83, .12, md]);
  addCollider('room-furnishing', [0.55, .083, mz], [.83, .166, md]);
  addCollider('room-furnishing', [0.55, .450, mz], [.83, .072, md]);
  addCollider('room-furnishing', [0.1625, .45, mz], [.055, .568, md]);
  addCollider('room-furnishing', [0.9375, .45, mz], [.055, .568, md]);
  addCollider('room-furnishing', [0.55, .45, -2.46], [.72, .568, .04]);
}
{
  // Escrivaninha: top slab; pedestal left with 3 cavities; right legs.
  // Drawer overlays occupy z [-1.85,-1.83]; pedestal carcass stops at -1.852.
  addCollider('room-furnishing', [-1.0, .735, -2.155], [1.50, .07, .65]);
  const pz = -2.166, pd = .628;
  addCollider('room-furnishing', [-1.51, .0305, pz], [.42, .061, pd]); // below lower cavity (.061)
  addCollider('room-furnishing', [-1.51, .255, pz], [.42, .072, pd]); // between lower & middle (.219-.291)
  addCollider('room-furnishing', [-1.51, .480, pz], [.42, .062, pd]); // between middle & upper (.449-.511)
  addCollider('room-furnishing', [-1.51, .6845, pz], [.42, .031, pd]); // above top cavity (.669-.700)
  addCollider('room-furnishing', [-1.73, .35, pz], [.04, .70, pd]); // left side inner -1.710
  addCollider('room-furnishing', [-1.294, .35, pz], [.030, .70, pd]); // right side inner -1.309
  addCollider('room-furnishing', [-1.51, .35, -2.441], [.42, .70, .078]); // back (ends -2.402)
  // right leg pair + crossbar from mesh components
  addCollider('room-furnishing', [-.30, .345, -2.155], [.05, .69, .60]);
  addCollider('room-furnishing', [-1.0, .385, -2.44], [.74, .05, .04]);
}
{
  // Prateleira_Parede shelf board + Round-4 west-wall floating shelves
  {
    const b = newBounds.get('Prateleira_Parede');
    if (b) boxFromBounds('room-furnishing', b.min, b.max);
  }
  // Round-4 west-wall floating shelves: collider = the board only (the upper
  // shelf node also carries a static book row above the board, so its full
  // AABB would swallow the props resting on it).
  boxFromBounds('room-furnishing', [-2.249, 1.999, -2.05], [-2.019, 2.035, -0.55]);
  boxFromBounds('room-furnishing', [-2.249, 1.184, -2.05], [-2.019, 1.220, -1.28]);
  // Round-2 over-bed shelf: board-only collider (static books/shelf decor sit above)
  boxFromBounds('room-furnishing', [0.58, 2.064, 2.276], [1.80, 2.100, 2.498]);
}
{
  // Guarda_Roupa: wardrobe shell leaving interior cavity open (x[-1.42,-.28], y[.21,2.03], z[1.90,2.48])
  // plinth drawer cavity x[-1.41,-.29], y[.031,.129], z[1.91,2.394], opens -Z.
  // The overlay drawer front occupies z [1.89,1.91]; carcass trim starts 1.912.
  const wz = 2.206, wd = .588;
  addCollider('wardrobe', [-.85, .0155, wz], [1.26, .031, wd]); // below plinth drawer
  addCollider('wardrobe', [-.85, .1695, wz], [1.26, .081, wd]); // between drawer & cavity floor
  // Sides/top start behind the closed door plane (z 1.912) so the two door
  // leaves can rest shut without the carcass collider pushing them open.
  addCollider('wardrobe', [-1.451, 1.12, 2.201], [.058, 1.80, .578]); // left side inner face -1.422
  addCollider('wardrobe', [-.249, 1.12, 2.201], [.058, 1.80, .578]); // right side inner face -.278
  addCollider('wardrobe', [-.85, 2.06, 2.206], [1.26, .06, .588]); // top
  addCollider('wardrobe', [-.85, 1.12, 2.49], [1.26, 1.80, .02]); // back
  // interior divider, shelf, rails
  addCollider('wardrobe', [-.85, 1.115, 2.20], [.02, 1.82, .55]);
  addCollider('wardrobe', [-1.14, 1.55, 2.20], [.558, .02, .55]);
  addCollider('wardrobe', [-1.14, 1.48, 2.20], [.558, .024, .024]);
  addCollider('wardrobe', [-.56, 1.75, 2.20], [.55, .024, .024]);
}
// Tapete/Capacho thin cloth supports
{
  for (const name of ['Tapete']) {
    const b = newBounds.get(name);
    if (b) boxFromBounds('room-cloth', b.min, b.max);
  }
  const mural = newBounds.get('Mural_Cortica');
  if (mural) boxFromBounds('room-furnishing', mural.min, mural.max);
}
// Abajur static fixture collider (profile used by bedside lamp switch/lamp code)
{
  const b = newBounds.get('Abajur');
  if (b) {
    // approximate base + stem + shade
    addCollider('bedside-lamp-static', [0.17, 0.675, 2.37], [.12, .03, .12]);
    addCollider('bedside-lamp-static', [0.17, 0.75, 2.37], [.035, .15, .035]);
    addCollider('bedside-lamp-static', [0.17, 0.922, 2.37], [.225, .10, .23]);
  }
}
df.colliders = colliders;

// keep legacy metadata fields not otherwise touched
df.props.sort((a, b) => (a.id.startsWith('wde_') && b.id.startsWith('wde_') ?
  Number(a.id.slice(4)) - Number(b.id.slice(4)) : 0));

writeFileSync(OUT_JSON, JSON.stringify(df));
console.log('wrote scene.json:', df.props.length, 'props,', df.soft.length, 'soft,',
  df.colliders.length, 'colliders');

// --- prune + optimise + write meshopt GLB -----------------------------------
await doc.transform(
  dedup({ keepUniqueNames: true }),
  prune({ keepLeaves: true, keepAttributes: true, keepSolidTextures: true }),
  weld(),
  reorder({ encoder: MeshoptEncoder, target: 'size' }),
  prune({ keepLeaves: true, keepAttributes: true, keepSolidTextures: true }),
  unpartition()
);
const glb = await io.writeBinary(doc);
writeFileSync(OUT_GLB, gzipSync(Buffer.from(glb), { level: 9 }));
console.log('wrote scene.glb.gz:', glb.byteLength, 'bytes glb ->', readFileSync(OUT_GLB).length, 'bytes gz');

// Run the shipped lossless pipeline (meshopt + light tessellation + manifest
// hash) on the output so a single command leaves every test green.
const ensured = spawnSync(process.execPath,
  [rootDir + 'scripts/optimize-assets.mjs', 'ensure', OUT_GLB], { cwd: rootDir, stdio: 'inherit' });
if (ensured.status !== 0) throw new Error('lossless optimizer failed on scene.glb.gz');
console.log('scene.glb.gz final:', readFileSync(OUT_GLB).length, 'bytes gz');
