import { createSkyGlobe, PARK_SKY } from '../sky-globe.js';

export { PARK_SKY };

export function buildParkSky(THREE, parent, day, { meadow = true, skyline = true } = {}) {
  const sky = createSkyGlobe(THREE, day, { radius: 76, widthSegments: 32, heightSegments: 16 });
  sky.name = 'Park sky';
  parent.add(sky);

  if (meadow) {
    const ground = new THREE.Mesh(new THREE.CircleGeometry(51, 64),
      new THREE.MeshBasicMaterial({ color: day.ground }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -.022;
    parent.add(ground);
  }

  if (!skyline) return;
  // An instanced perimeter gives every direction a layered skyline at low draw cost.
  const dummy = new THREE.Object3D();
  for (const [layer, count, color] of [[0, 48, 0x91bfaa], [1, 38, 0x739c77], [2, 31, 0x5c895b]]) {
    const crowns = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1),
      new THREE.MeshBasicMaterial({ color }), count);
    for (let i = 0; i < count; i++) {
      const angle = (i + layer * .47) * 2 * Math.PI / count;
      const radius = 42 - layer * 7 + 1.5 * Math.sin(i * 3.12);
      const height = 1.7 + .95 * (1 + Math.sin(i * 2.441 + layer)) + (2 - layer) * .24;
      dummy.position.set(Math.cos(angle) * radius, height * .41, Math.sin(angle) * radius);
      dummy.rotation.set(0, -angle, .12 * Math.sin(i));
      dummy.scale.set(2.18 + .56 * Math.sin(i * 2.8), height, 2.8 + .62 * Math.cos(i * 4));
      dummy.updateMatrix();
      crowns.setMatrixAt(i, dummy.matrix);
      crowns.setColorAt(i, new THREE.Color(1, 1, 1).multiplyScalar(.87 + .13 * Math.sin(i * 1.12) ** 2));
    }
    parent.add(crowns);
  }
}
