import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const bedroomPalette = Object.freeze({
  lavender: 0xa08aaa, plum: 0x594255, cream: 0xe9d7b9, flax: 0xd4b18a,
  honey: 0xb57c45, oak: 0x9a6239, teal: 0x4c7370, deepTeal: 0x395954,
  rose: 0xbc7584, brass: 0xb59058, clay: 0xba7356, olive: 0x647b40
});

export function bedroomTextures(root) {
  const by = name => root.getObjectByName?.(name)?.material?.map;
  return {
    wood: by('room_Surface-Walnut-FADEBA-10-13-062-024-Projected'),
    weave: by('room_Surface-Weave-95ADC5-60-60-039-012-Projected'),
    powdercoat: by('room_Surface-Powdercoat-A3969E-14-14-025-010-Projected')
  };
}

export function applySurfaceTexture(material, texture, strength) {
  if (!texture) return;
  material.map = texture;
  material.wdeSurfaceStrength = strength;
  let strengthUniform = null;
  material.customProgramCacheKey = () => 'bedroomSurface';
  material.onBeforeCompile = shader => {
    strengthUniform = { value: strength };
    shader.uniforms.wdeSurfaceStrength = strengthUniform;
    shader.fragmentShader = 'uniform float wdeSurfaceStrength;\n' + shader.fragmentShader.replace('#include <map_fragment>', `
      vec4 sampleColor = texture2D(map, vMapUv);
      diffuseColor *= mix(vec4(1.), sampleColor, wdeSurfaceStrength);`);
  };
  const previous = material.onBeforeRender;
  material.onBeforeRender = function (renderer, ...rest) {
    if (strengthUniform) strengthUniform.value = strength;
    if (previous) return previous.call(this, renderer, ...rest);
  };
}

/**
 * Style the legacy soft rigs that were kept from the old bedroom (bedding,
 * folded clothes and sock). The new room model ships its own baked materials,
 * so its surfaces, drawers, door, curtains and furniture are left untouched.
 */
export function styleBedroom(THREE, root, data, node) {
  const p = bedroomPalette;
  const finishes = new Map();
  function tint(mesh, color, roughness = .82) {
    if (!mesh?.isMesh || Array.isArray(mesh.material)) return;
    const original = mesh.material;
    if (!finishes.has(original)) finishes.set(original, new Map());
    const variants = finishes.get(original);
    const key = color + ':' + roughness;
    if (!variants.has(key)) {
      const material = original.clone();
      material.color.setHex(color);
      material.roughness = roughness;
      variants.set(key, material);
    }
    mesh.material = variants.get(key);
  }

  // Keep separate upholstery, stitches and outfit parts for the soft bodies.
  // Pillows wde_37/wde_40 now carry the baked Round-2 pillow materials, so
  // they keep their authored white/green finishes untouched.
  for (const [id, color, thread] of [
    ['wde_43', p.teal, p.flax], ['wde_140', p.cream, p.flax],
    ['wde_143', p.plum, p.rose], ['wde_146', p.deepTeal, p.flax]
  ]) {
    node(id)?.traverse(mesh => {
      if (/^(Modelo|Manga|Capuz|Bolso_canguru)/.test(mesh.name)) tint(mesh, color, .9);
      else if (/Costura|Cordão|Canelada|Pesponto/.test(mesh.name)) tint(mesh, thread);
    });
  }
}

/**
 * The new source bedroom model already contains the bed frame, mattress,
 * bedding, wall shelf, books and plant. Nothing old is built on top of it.
 */
export function addBedAndShelf() {
  return [];
}
