import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(process.argv[2]);
for (const mesh of doc.getRoot().listMeshes()) for (const p of mesh.listPrimitives()) {
  const m = p.getMaterial(); const t = m?.getBaseColorTexture();
  const uv = p.getAttribute('TEXCOORD_0'); let range = '';
  if (uv) { let mn=[1e9,1e9], mx=[-1e9,-1e9]; const a=[0,0]; for (let i=0;i<uv.getCount();i++){uv.getElement(i,a); for(const k of [0,1]){mn[k]=Math.min(mn[k],a[k]);mx[k]=Math.max(mx[k],a[k]);}} range=JSON.stringify([mn.map(v=>+v.toFixed(2)),mx.map(v=>+v.toFixed(2))]); }
  const info = m?.getBaseColorTextureInfo();
  console.log(mesh.getName(), m?.getName(), 'tex', t?.getName()||t?.getURI()||!!t, 'uv', !!uv, range, 'wrap', info?.getWrapS(), 'tri', p.getIndices()?.getCount()/3, 'alpha', m?.getAlphaMode(), 'col', !!p.getAttribute('COLOR_0'));
}
