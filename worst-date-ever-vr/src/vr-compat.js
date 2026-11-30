const textureProperties = ['map', 'alphaMap', 'aoMap', 'lightMap', 'emissiveMap'];

// Keep the room's colors, authored texture tint and lighting with a cheaper
// diffuse shader. Restore the originals before gameplay updates the scene.
export function createVrCompatibilityMaterials(THREE) {
  const variants = new WeakMap();
  const originals = [];

  function materialFor(source) {
    if (!source.isMeshStandardMaterial) return source;
    let material = variants.get(source);
    if (!material) {
      material = new THREE.MeshLambertMaterial();
      variants.set(source, material);
      THREE.Material.prototype.copy.call(material, source);
      material.onBeforeCompile = source.onBeforeCompile;
      material.customProgramCacheKey = source.customProgramCacheKey;
      material.color = source.color;
      material.emissive = source.emissive;
    }
    for (const property of textureProperties) {
      if (material[property] === source[property]) continue;
      material[property] = source[property];
      material.needsUpdate = true;
    }
    material.opacity = source.opacity;
    material.emissiveIntensity = source.emissiveIntensity;
    material.aoMapIntensity = source.aoMapIntensity;
    material.lightMapIntensity = source.lightMapIntensity;
    return material;
  }

  function restore() {
    for (const [mesh, original] of originals) mesh.material = original;
    originals.length = 0;
  }

  return {
    apply(graph, camera) {
      restore();
      graph.traverseVisible(mesh => {
        if (!mesh.isMesh || !mesh.layers.test(camera.layers)) return;
        const original = mesh.material;
        if (Array.isArray(original) ? !original.some(material => material.isMeshStandardMaterial) :
          !original.isMeshStandardMaterial) return;
        const compatible = Array.isArray(original) ? original.map(materialFor) : materialFor(original);
        originals.push([mesh, original]);
        mesh.material = compatible;
      });
    },
    restore
  };
}
