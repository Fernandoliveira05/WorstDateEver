#!/usr/bin/env node
// Validate assets/source/scenarios/bedroom.glb against MAPPING.md + ASSETS.md.
// Usage: node tools/bedroom-export/verify_glb.mjs [path-to-glb]
import { readFileSync, statSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const file = process.argv[2] ? resolve(process.argv[2]) : resolve(root, 'assets/source/scenarios/bedroom.glb');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(file);
const rootNode = doc.getRoot();
const nodes = rootNode.listNodes();
const materials = rootNode.listMaterials();
const textures = rootNode.listTextures();
const errors = [];

const names = nodes.map(n => n.getName());
for (const bad of ['Exterior_Ceu']) if (names.includes(bad)) errors.push(`unexpected node ${bad}`);
if (rootNode.listCameras().length) errors.push('cameras present');
for (const n of nodes) if (!n.getMesh()) errors.push(`non-mesh node ${n.getName()}`);
const ext = rootNode.listExtensionsUsed().map(e => e.extensionName);
if (ext.includes('KHR_lights_punctual')) errors.push('lights extension present');
for (const bad of ['KHR_mesh_quantization', 'KHR_draco_mesh_compression',
  'KHR_texture_basisu', 'EXT_texture_webp', 'EXT_texture_avif']) {
  if (ext.includes(bad)) errors.push(`disallowed lossy extension ${bad}`);
}
if (rootNode.listAnimations().length) errors.push('animations present');
if (names.length !== 97) errors.push(`expected 97 nodes (85 original + 8 Round-4 + 4 Round-2 style nodes), got ${names.length}`);

// material classes -----------------------------------------------------------
const PROCEDURAL = new Set([
  'QT_Piso', 'QT_Parede_Lilas', 'QT_Parede_Acento', 'QT_Teto', 'QT_Rodape', 'QT_Madeira',
  'QT_Madeira_Clara', 'QT_Madeira_Escura', 'QT_Moldura_Clara', 'QT_Moldura_Escura',
  'QT_Porta_Painel', 'QT_Verde_Pintado', 'QT_Verde_Escuro', 'QT_Creme',
  'QT_Caixa_Rosa', 'QT_Caixa_Roxa', 'QT_Papel', 'QT_Ceramica_Branca',
  'QT_Terracota', 'QT_Tela_Bege', 'QT_Janela_Madeira',
  'QT_Mural_Fotos', 'QT_Polaroides', 'QT_Relogio_Face',
  // 11 procedural fabric materials (baked swatch + CC0 normal/rough maps)
  'QT_Cadeira_Tecido', 'QT_Estofado_Creme', 'QT_Capacho', 'QT_Colchao', 'QT_Cortina',
  'QT_Edredom_Verde', 'QT_Manta_Rosa', 'QT_Tapete_Creme', 'QT_Tapete_Verde',
  'QT_Travesseiro_Branco', 'QT_Travesseiro_Verde',
]);
const FABRIC_PBR = new Set([
  'QT_Edredom_Verde', 'QT_Cortina', 'QT_Travesseiro_Branco', 'QT_Colchao', 'QT_Abajur_Cupula',
  'QT_Travesseiro_Verde', 'QT_Cadeira_Tecido', 'QT_Manta_Rosa', 'QT_Tapete_Creme',
  'QT_Tapete_Verde', 'QT_Capacho', 'QT_Estofado_Creme',
]);
const ART = new Set(['QT_Arte_Gato', 'QT_Arte_Lua', 'QT_Arte_Paisagem',
  'QT_Arte_Paisagem_Grande', 'QT_Arte_Por_do_Sol']);
const GLASS = new Set(['QT_Quadro_Vidro']);
const SHEEN_MATS = new Set(FABRIC_PBR);

for (const m of materials) {
  const name = m.getName();
  if (!name.startsWith('QT_')) errors.push(`bad material name ${name}`);
  const hasBase = Boolean(m.getBaseColorTexture());
  const hasNormal = Boolean(m.getNormalTexture());
  const hasMR = Boolean(m.getMetallicRoughnessTexture());
  const mExt = m.listExtensions().map(e => e.extensionName);
  if (ART.has(name)) {
    if (!hasBase) errors.push(`missing artwork texture on ${name}`);
    if (hasNormal || hasMR) errors.push(`unexpected PBR map on artwork material ${name}`);
  } else if (FABRIC_PBR.has(name)) {
    if (PROCEDURAL.has(name) && !hasBase) errors.push(`missing baked swatch on ${name}`);
    if (!hasNormal) errors.push(`missing fabric normal map on ${name}`);
    if (!hasMR) errors.push(`missing fabric roughness map on ${name}`);
    if (!mExt.includes('KHR_materials_sheen')) errors.push(`missing sheen on ${name}`);
  } else if (PROCEDURAL.has(name)) {
    if (!hasBase) errors.push(`missing baked texture on ${name}`);
    if (hasNormal || hasMR) errors.push(`unexpected PBR map on ${name}`);
  } else {
    if (hasBase || hasNormal || hasMR) errors.push(`unexpected texture on flat material ${name}`);
  }
  if (mExt.includes('KHR_materials_sheen') && !SHEEN_MATS.has(name)) {
    errors.push(`unexpected sheen on ${name}`);
  }
  if (GLASS.has(name)) {
    if (m.getAlphaMode() !== 'BLEND') errors.push('QT_Quadro_Vidro must be alphaMode BLEND');
  }
}
for (const req of [...PROCEDURAL, ...ART, ...GLASS, 'QT_Abajur_Cupula']) {
  if (!materials.some(m => m.getName() === req)) errors.push(`missing material ${req}`);
}

let tris = 0, verts = 0, prims = 0, missingUv = 0;
for (const m of rootNode.listMeshes()) {
  for (const p of m.listPrimitives()) {
    prims++;
    const idx = p.getIndices();
    const pos = p.getAttribute('POSITION');
    tris += Math.floor((idx ? idx.getCount() : pos.getCount()) / 3);
    verts += pos.getCount();
    if (!p.getAttribute('TEXCOORD_0')) missingUv++;
  }
}
if (missingUv) errors.push(`${missingUv} primitives missing TEXCOORD_0`);

// texture stats (uncompressed RGBA GPU footprint, deduplicated by image) -----
let rgbaBytes = 0, imageBytes = 0;
const seenImages = new Map();
const textureSizes = [];
for (const t of textures) {
  const size = t.getSize() || [0, 0];
  const mime = t.getMimeType();
  if (mime !== 'image/jpeg' && mime !== 'image/png') errors.push(`unexpected texture mime ${mime} on ${t.getName()}`);
  const [w, h] = size;
  if (!w || !h) errors.push(`unknown texture size for ${t.getName()}`);
  if (w > 1024 || h > 1024) errors.push(`texture too large ${t.getName()} ${w}x${h}`);
  imageBytes += t.getImage()?.byteLength ?? 0;
  const img = t.getImage();
  if (!seenImages.has(img)) {
    seenImages.set(img, { width: w, height: h, mime, bytes: img?.byteLength ?? 0 });
  }
  textureSizes.push({ name: t.getName(), mime, width: w, height: h, bytes: t.getImage()?.byteLength ?? 0 });
}
for (const im of seenImages.values()) rgbaBytes += im.width * im.height * 4;
if (!textures.length) errors.push('no textures present');

// required node names (all 85 MAPPING nodes) + fan pivots --------------------
const required = ['Abajur', 'Biscoito_1', 'Biscoito_2', 'Cadeira_Escritorio', 'Caderno_1',
  'Caderno_2', 'Caderno_3', 'Caixa_Rosa', 'Caixa_Roxa', 'Cama', 'Caneca', 'Capacho',
  'Celular', 'Cesto_Roupa', 'Colchao', 'Comoda', 'Comoda_Gaveta_1', 'Comoda_Gaveta_2',
  'Cortina_Dir', 'Cortina_Esq', 'Criado_Mudo', 'Criado_Mudo_Gaveta', 'Despertador',
  'Edredom', 'Escrivaninha', 'Escrivaninha_Gaveta_1', 'Escrivaninha_Gaveta_2',
  'Escrivaninha_Gaveta_3', 'Espelho', 'Gabinete_PC', 'Guarda_Roupa', 'Guarda_Roupa_Gaveta',
  'Guarda_Roupa_Porta_Dir', 'Guarda_Roupa_Porta_Esq', 'Janela_Moldura', 'Janela_Vidro',
  'Livro_1', 'Livro_2', 'Livro_3', 'Livro_4', 'Livro_5', 'Luminaria_Lava', 'Manta_Rosa',
  'Monitor', 'Mouse', 'Mural_Cortica', 'Notebook', 'Parede_Leste', 'Parede_Norte_A',
  'Parede_Norte_B', 'Parede_Norte_C', 'Parede_Norte_SobJanela', 'Parede_Norte_SobreJanela',
  'Parede_Norte_SobrePorta', 'Parede_Oeste', 'Parede_Sul', 'Pasta_Verde', 'Peitoril', 'Piso',
  'Planta_Vaso', 'Porta', 'Porta_Batente', 'Prateleira_Parede', 'Prato', 'Quadro_Gato',
  'Quadro_Lua', 'Quadro_Paisagem', 'Quadro_Paisagem_Grande', 'Quadro_Por_do_Sol',
  'Rodape_Leste', 'Rodape_Norte_A', 'Rodape_Norte_B', 'Rodape_Oeste', 'Rodape_Sul', 'Tapete',
  'Teclado', 'Teto', 'Travesseiro_Branco', 'Travesseiro_Verde', 'Varao_Cortina',
  'Vasinho_Cacto', 'Ventilador_Cordinha', 'Ventilador_Corpo', 'Ventilador_Lampada',
  'Ventilador_Pas',
  'Moldura_Teto', 'Relogio_Parede', 'Prateleira_Oeste_Alta', 'Prateleira_Oeste_Baixa',
  'Polaroides', 'Cabideiro', 'Bolsa_Cabideiro', 'Bone_Cabideiro',
  'Quadro_Leste_Lua', 'Quadro_Leste_Praia', 'Prateleira_Sobre_Cama', 'Luzinhas_Festa'];
for (const r of required) if (!names.includes(r)) errors.push(`missing node ${r}`);
const nodeByName = new Map(nodes.map(n => [n.getName(), n]));
// fan pivots
const pasT = nodeByName.get('Ventilador_Pas')?.getTranslation();
const corpoT = nodeByName.get('Ventilador_Corpo')?.getTranslation();
const cordT = nodeByName.get('Ventilador_Cordinha')?.getTranslation();
if (pasT && corpoT && (Math.abs(pasT[0] - corpoT[0]) > 1e-4 || Math.abs(pasT[2] - corpoT[2]) > 1e-4)) {
  errors.push('Ventilador_Pas origin is not on the fan rotation axis');
}
if (cordT && (Math.abs(cordT[0] - 0.36) > 1e-3 || Math.abs(cordT[1] - 2.30) > 1e-3 || Math.abs(cordT[2] - 0.10) > 1e-3)) {
  errors.push('Ventilador_Cordinha origin is not at the top attachment point');
}
if (tris > 150000) errors.push(`triangle budget exceeded: ${tris}`);

const uniqueBySize = {};
for (const im of seenImages.values()) {
  const k = `${im.width}x${im.height}`;
  uniqueBySize[k] = (uniqueBySize[k] || 0) + 1;
}
console.log(JSON.stringify({
  file, glbBytes: statSync(file).size,
  nodes: nodes.length, meshes: rootNode.listMeshes().length, primitives: prims,
  materials: materials.length, textures: textures.length, uniqueImages: seenImages.size,
  uniqueImagesBySize: uniqueBySize,
  extensionsUsed: ext, triangles: tris, vertices: verts,
  textureMemoryBytesRGBA: rgbaBytes, textureMemoryMiB: +(rgbaBytes / 1048576).toFixed(2),
  embeddedImageBytes: imageBytes,
  fanPivots: { Ventilador_Pas: pasT, Ventilador_Corpo: corpoT, Ventilador_Cordinha: cordT },
  errors,
}, null, 2));
if (errors.length) process.exitCode = 1;
