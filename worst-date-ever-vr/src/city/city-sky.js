// Opening sky globe: the park's sky shader on a tiny camera-following sphere.
//
// One draw call, 16x8 sphere (~224 triangles), no textures and no per-frame
// allocations (the follow transform lives in onBeforeRender). It is hidden
// until the opening outdoor flight asks for it, so the bedroom's day/night sky
// box keeps its existing look during normal gameplay.
import { createSkyGlobe, PARK_SKY } from '../sky-globe.js';

export function createCitySky(THREE) {
  const mesh = createSkyGlobe(THREE, PARK_SKY, {
    radius: 1, widthSegments: 16, heightSegments: 8, follow: true, followScale: .9
  });
  mesh.name = 'City sky globe';
  mesh.renderOrder = -100;
  mesh.visible = false;
  const triangles = mesh.geometry.index
    ? mesh.geometry.index.count / 3
    : mesh.geometry.attributes.position.count / 3;
  return {
    mesh, triangles,
    dispose() {
      mesh.geometry.dispose();
      mesh.material.dispose();
      mesh.removeFromParent();
    }
  };
}
