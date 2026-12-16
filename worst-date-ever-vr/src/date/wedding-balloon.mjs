import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

function roundedPoint(position, vertex, neighbors, boundary) {
  const weights = boundary.length === 2 ? boundary : neighbors;
  if (boundary.length && boundary.length !== 2 || weights.length < 2)
    return [position.getX(vertex), position.getY(vertex), position.getZ(vertex)];
  const weight = boundary.length ? .125 : weights.length === 3 ? .1875 : .375 / weights.length;
  const strength = .78;
  return [0, 1, 2].map(axis => {
    const average = weights.reduce((sum, id) => sum + position.getComponent(id, axis), 0);
    const original = position.getComponent(vertex, axis);
    return original + strength * weight * (average - weights.length * original);
  });
}

export function softenBalloonGeometry(THREE, geometry) {
  // The date meshes split normals at their facets. Weld the shared positions
  // while retaining colour/UV seams before adding a layer of rounded triangles.
  geometry.deleteAttribute('normal');
  const welded = mergeVertices(geometry, 1e-5);
  const { index, attributes } = welded;
  const { position } = attributes;
  const edges = new Map();
  const neighbors = Array.from({ length: position.count }, () => []);
  const boundaries = Array.from({ length: position.count }, () => []);
  const triangles = [];
  const keyFor = (a, b) => Math.min(a, b) * position.count + Math.max(a, b);

  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i), b = index.getX(i + 1), c = index.getX(i + 2);
    if (a === b || b === c || c === a) continue;
    triangles.push([a, b, c]);
    for (const [from, to, opposite] of [[a, b, c], [b, c, a], [c, a, b]]) {
      const key = keyFor(from, to);
      if (!edges.has(key)) {
        edges.set(key, { from, to, across: [] });
        neighbors[from].push(to);
        neighbors[to].push(from);
      }
      edges.get(key).across.push(opposite);
    }
  }
  for (const { from, to, across } of edges.values()) {
    if (across.length === 2) continue;
    boundaries[from].push(to);
    boundaries[to].push(from);
  }

  const values = {};
  for (const [name, attribute] of Object.entries(attributes)) {
    values[name] = new Float32Array((position.count + edges.size) * attribute.itemSize);
    for (let i = 0; i < position.count; i++) {
      if (name === 'position') values[name].set(roundedPoint(position, i, neighbors[i], boundaries[i]), i * 3);
      else for (let channel = 0; channel < attribute.itemSize; channel++)
        values[name][i * attribute.itemSize + channel] = attribute.getComponent(i, channel);
    }
  }
  let next = position.count;
  for (const edge of edges.values()) {
    const { from, to, across } = edge;
    edge.vertex = next++;
    for (const [name, attribute] of Object.entries(attributes)) {
      for (let channel = 0; channel < attribute.itemSize; channel++) {
        const middle = (attribute.getComponent(from, channel) + attribute.getComponent(to, channel)) * .5;
        const rounded = name === 'position' && across.length === 2
          ? middle + .095 * (position.getComponent(across[0], channel) + position.getComponent(across[1], channel) - 2 * middle)
          : middle;
        values[name][edge.vertex * attribute.itemSize + channel] = rounded;
      }
    }
  }
  const surface = new THREE.BufferGeometry();
  const indices = [];
  for (const [a, b, c] of triangles) {
    const ab = edges.get(keyFor(a, b)).vertex, bc = edges.get(keyFor(b, c)).vertex, ca = edges.get(keyFor(c, a)).vertex;
    indices.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
  }
  for (const [name, attribute] of Object.entries(attributes))
    surface.setAttribute(name, new THREE.BufferAttribute(values[name], attribute.itemSize));
  surface.setIndex(indices);
  surface.computeVertexNormals();
  welded.dispose();
  geometry.dispose();
  return surface;
}

export function balloonMaterial(THREE, options = {}) {
  return new THREE.MeshPhysicalMaterial({
    roughness: .33, clearcoat: .80, clearcoatRoughness: .22, sheen: .16,
    sheenColor: new THREE.Color(0xffddcf), sheenRoughness: .70, envMapIntensity: .51,
    ...options
  });
}

export function weddingReflections(THREE) {
  const canvas = Object.assign(document.createElement('canvas'), { width: 256, height: 128 });
  const paint = canvas.getContext('2d');
  const base = paint.createLinearGradient(0, 0, 0, canvas.height);
  base.addColorStop(0, '#a7b1c5');
  base.addColorStop(.47, '#686176');
  base.addColorStop(1, '#383347');
  paint.fillStyle = base;
  paint.fillRect(0, 0, canvas.width, canvas.height);
  for (const [x, y, w, h, opacity] of [[38, 43, 25, 23, .96], [155, 32, 29, 19, .87], [220, 67, 23, 13, .66]]) {
    const glow = paint.createRadialGradient(x, y, 0, x, y, Math.max(w, h) * 1.4);
    glow.addColorStop(0, `rgba(255,245,239,${opacity})`);
    glow.addColorStop(.38, `rgba(255,245,239,${opacity * .7})`);
    glow.addColorStop(1, 'rgba(255,245,239,0)');
    paint.fillStyle = glow;
    paint.fillRect(x - w * 1.4, y - h * 1.4, w * 2.8, h * 2.8);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.mapping = THREE.EquirectangularReflectionMapping;
  return texture;
}
