/**
 * Back-face culling for double-sided materials proven not to need it.
 *
 * Blender exports every material double-sided unless the artist ticked
 * "Backface Culling", so most venue surfaces were rasterised twice over. The
 * list in content/shared/backface-culling.json comes from
 * tools/perf/backface-audit.mjs, which renders each scene from a grid of
 * player-reachable eye positions (six cube faces each) and records, per
 * material, whether a back face ever reached a pixel. Only materials that were
 * seen and never from behind are switched to FrontSide, so the picture is
 * unchanged. Transparent, alpha-tested and depth-less materials are never
 * touched (their back faces can show through).
 */
import manifest from '../content/shared/backface-culling.json';

export function applyBackfaceCulling(THREE, root, scene, safeNames = manifest[scene]) {
  const safe = new Set(safeNames ?? []);
  let culled = 0;
  if (!safe.size) return culled;
  const seen = new Set();
  root.traverse(node => {
    if (!node.isMesh) return;
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
      if (!material || seen.has(material)) continue;
      seen.add(material);
      if (material.side !== THREE.DoubleSide || !safe.has(material.name)) continue;
      if (material.transparent || material.alphaTest > 0 || material.alphaHash || material.depthWrite === false) continue;
      material.side = THREE.FrontSide;
      material.needsUpdate = true;
      culled++;
    }
  });
  return culled;
}
