import { balloonMaterial, softenBalloonGeometry } from './wedding-balloon.mjs';
import { DATE_CHARACTER_MODELS } from './character-models.mjs';

export async function loadWeddingHead(THREE, load, matchId) {
  const modelName = DATE_CHARACTER_MODELS[matchId];
  if (!modelName) throw new Error('Wedding requires a known date partner');
  const { scene: character } = await load('Characters/' + modelName + '.glb');
  const originalHead = character.getObjectByName('Head');
  if (!originalHead) throw new Error('Missing head in ' + modelName);
  character.updateMatrixWorld(true);
  const origin = originalHead.getWorldPosition(new THREE.Vector3());
  const headBones = new Set();
  originalHead.traverse(bone => headBones.add(bone));
  const head = new THREE.Group();
  head.name = modelName + ' original head';
  const originals = new Set();

  character.traverse(object => {
    if (!object.isSkinnedMesh) return;
    originals.add(object.geometry);
    originals.add(object.material);
    // Cowgirl's braid is part of one hair mesh and follows the torso at its tip.
    const fullHair = object.material.name === 'P3_cabelo';
    const part = extractHeadMesh(THREE, object, headBones, origin, fullHair);
    if (part) head.add(part);
  });
  for (const resource of originals) resource.dispose();
  if (!head.children.length) throw new Error('Missing head geometry in ' + modelName);
  head.userData.modelName = modelName;
  return head;
}

function extractHeadMesh(THREE, source, headBones, origin, fullHair) {
  const { attributes, index } = source.geometry;
  const { position, color, uv, skinIndex, skinWeight } = attributes;
  const boneMask = source.skeleton.bones.map(bone => headBones.has(bone));
  const inside = new Uint8Array(position.count);
  for (let vertex = 0; vertex < position.count; vertex++) {
    if (fullHair) {
      inside[vertex] = 1;
      continue;
    }
    let weight = 0;
    for (let channel = 0; channel < 4; channel++) {
      if (boneMask[skinIndex.getComponent(vertex, channel)])
        weight += skinWeight.getComponent(vertex, channel);
    }
    inside[vertex] = weight >= .5;
  }

  const positions = [], colors = [], uvs = [], triangles = [];
  const remap = new Map();
  const point = new THREE.Vector3();
  const count = index?.count ?? position.count;
  for (let offset = 0; offset < count; offset += 3) {
    const vertices = index ? [index.getX(offset), index.getX(offset + 1), index.getX(offset + 2)] :
      [offset, offset + 1, offset + 2];
    if (vertices.some(vertex => !inside[vertex])) continue;
    for (const vertex of vertices) {
      if (!remap.has(vertex)) {
        remap.set(vertex, positions.length / 3);
        source.getVertexPosition(vertex, point).applyMatrix4(source.matrixWorld).sub(origin);
        positions.push(point.x, point.y, point.z);
        if (color) {
          for (let channel = 0; channel < color.itemSize; channel++)
            colors.push(color.getComponent(vertex, channel));
        }
        if (uv) uvs.push(uv.getX(vertex), uv.getY(vertex));
      }
      triangles.push(remap.get(vertex));
    }
  }
  if (!triangles.length) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(triangles);
  if (color) geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, color.itemSize));
  if (uv) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  const material = balloonMaterial(THREE, {
    name: source.material.name, color: source.material.color,
    vertexColors: Boolean(color), side: source.material.side, map: source.material.map
  });
  const mesh = new THREE.Mesh(softenBalloonGeometry(THREE, geometry), material);
  mesh.name = source.material.name;
  return mesh;
}
