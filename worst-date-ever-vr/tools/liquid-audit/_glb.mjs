import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import fs from 'node:fs/promises';
import zlib from 'node:zlib';

if (!globalThis.self) globalThis.self = globalThis;

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

function stripTextures(json) {
  delete json.images;
  delete json.textures;
  delete json.samplers;
  for (const material of json.materials ?? []) {
    for (const key of Object.keys(material)) {
      if (/texture$/i.test(key)) delete material[key];
    }
    const pbr = material.pbrMetallicRoughness;
    if (pbr) {
      for (const key of Object.keys(pbr)) if (/texture$/i.test(key)) delete pbr[key];
    }
    delete material.extensions;
  }
  return json;
}

function rebuildGlb(buf) {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (view.getUint32(0, true) !== 0x46546c67) throw new Error('not a GLB');
  let offset = 12;
  let json;
  let bin = null;
  while (offset < buf.byteLength) {
    const length = view.getUint32(offset, true);
    const type = view.getUint32(offset + 4, true);
    const data = buf.subarray(offset + 8, offset + 8 + length);
    if (type === 0x4e4f534a) json = stripTextures(JSON.parse(new TextDecoder().decode(data)));
    else if (type === 0x004e4942) bin = data;
    offset += 8 + length;
  }
  let jsonBytes = Buffer.from(JSON.stringify(json));
  const jsonPad = (4 - (jsonBytes.length % 4)) % 4;
  if (jsonPad) jsonBytes = Buffer.concat([jsonBytes, Buffer.alloc(jsonPad, 0x20)]);
  const binPad = bin ? (4 - (bin.length % 4)) % 4 : 0;
  const binLength = bin ? bin.length + binPad : 0;
  const total = 12 + 8 + jsonBytes.length + (bin ? 8 + binLength : 0);
  const out = Buffer.alloc(total);
  out.writeUInt32LE(0x46546c67, 0);
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(total, 8);
  out.writeUInt32LE(jsonBytes.length, 12);
  out.writeUInt32LE(0x4e4f534a, 16);
  jsonBytes.copy(out, 20);
  if (bin) {
    const at = 20 + jsonBytes.length;
    out.writeUInt32LE(binLength, at);
    out.writeUInt32LE(0x004e4942, at + 4);
    bin.copy(out, at + 8);
  }
  return out;
}

export async function loadGlb(path) {
  let buf = await fs.readFile(path);
  if (path.endsWith('.gz')) buf = zlib.gunzipSync(buf);
  buf = rebuildGlb(buf);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  return await new Promise((resolve, reject) => loader.parse(ab, '', resolve, reject));
}

if (process.argv[1] && process.argv[1].endsWith('_glb.mjs') && process.argv[2]) {
  const gltf = await loadGlb(process.argv[2]);
  gltf.scene.updateMatrixWorld(true);
  for (const name of process.argv.slice(3)) {
    const node = gltf.scene.getObjectByName(name);
    if (!node) { console.log('MISSING', name); continue; }
    console.log('===', name, 'type', node.type, 'pos', node.position.toArray(), 'scale', node.scale.toArray());
    node.traverse(n => {
      const box = new THREE.Box3().setFromObject(n);
      console.log(' ', n.type, JSON.stringify(n.name), 'mat', n.material?.name,
        'pos', n.position.toArray().map(v => +v.toFixed(4)),
        'scale', n.scale.toArray().map(v => +v.toFixed(4)),
        'box', box.min.toArray().map(v => +v.toFixed(4)), box.max.toArray().map(v => +v.toFixed(4)));
    });
  }
}
