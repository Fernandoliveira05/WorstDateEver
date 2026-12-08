import * as THREE from "three";
import { loadGlb } from '../liquid-audit/_glb.mjs';
const [file, ...names] = process.argv.slice(2);
const gltf = await loadGlb(file);
gltf.scene.updateMatrixWorld(true);
for (const name of names) {
  const node = gltf.scene.getObjectByName(name);
  node.traverse(m => {
    if (!m.isMesh) return;
    const pos = m.geometry.attributes.position;
    const v = new THREE.Vector3();
    const rows = new Map();
    const inv = new THREE.Matrix4().copy(node.matrixWorld).invert();
    const mat = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld);
    const hasColor = !!m.geometry.attributes.color;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mat);
      const y = +v.y.toFixed(4);
      const r = Math.hypot(v.x, v.z);
      const row = rows.get(y) ?? { min: 1, max: 0, n: 0 };
      row.min = Math.min(row.min, r); row.max = Math.max(row.max, r); row.n++;
      rows.set(y, row);
    }
    console.log('--', m.name, m.material.name, 'verts', pos.count, 'tris', (m.geometry.index?.count ?? pos.count)/3, 'color', hasColor, 'transparent', m.material.transparent, 'opacity', m.material.opacity, 'side', m.material.side);
    for (const [y, r] of [...rows].sort((a, b) => a[0] - b[0])) console.log('  y', y, 'r', r.min.toFixed(4), r.max.toFixed(4), 'n', r.n);
  });
}
