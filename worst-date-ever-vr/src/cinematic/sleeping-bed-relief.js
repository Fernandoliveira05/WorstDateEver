// Anonymous sleeper: someone completely under a blanket on the real bed.
// Nobody is visible (playtest: "all covered, only a person's body shape under
// the blankets"). The shape is a baked cloth simulation: an in-game character
// lying on the bed with a blanket dropped over it, frozen
// (tools/sleeper/build-sleeper.py -> assets/bedroom/sleeper-blanket.glb).
// Until it loads (or if it fails) a procedural duvet relief stands in. The
// chest rises and falls slowly. While it is shown, loose props resting on the
// mattress are hidden (they would poke through the duvet) and restored
// afterwards.

const GRID_X = 46, GRID_Z = 62;
/** Bed fraction (head end = 0) where the duvet's top edge lies: the headboard. */
const DUVET_TOP = -.01;
/** Pillow under the duvet: plateau height (m) and its extent along the bed. */
const PILLOW = { height: .13, along: .065, halfAlong: .075, halfAcross: .82 };
/** Sleeper spine across the bed at a given `along`. */
function spineAt(along) {
  const curl = Math.sin(along * Math.PI) * .12;
  return -.30 + curl * (along > .5 ? -.6 : .4);
}

function pillowHeight(across, along) {
  const v = (along - PILLOW.along) / PILLOW.halfAlong, a = across / PILLOW.halfAcross;
  return PILLOW.height * Math.exp(-(v ** 4)) * Math.exp(-(a ** 6));
}

/** Height of the body (and pillow) under the duvet at (u across, v along). */
function bodyHeight(across, along, breath) {
  // `along`: 0 = head end, 1 = foot end. `across`: -1..1 (0 = bed centre).
  // The sleeper lies on the side nearer the wall (across ≈ -.3), slightly curled.
  const spine = spineAt(along);
  const blob = (a0, v0, ra, rv, h) => {
    const da = (across - a0) / ra, dv = (along - v0) / rv;
    return h * Math.exp(-(da * da + dv * dv));
  };
  // The head rests on the pillow, a little toward the wall, the duvet over it.
  const head = blob(spineAt(.08) - .03, .08, .2, .055, PILLOW.height + .15);
  const shoulder = blob(spine + .03, .22, .28, .09, .2 * (1 + breath * .55));
  const chest = blob(spine + .05, .34, .25, .1, .2 * (1 + breath));
  const hip = blob(spine - .06, .55, .28, .1, .215);
  const thigh = blob(spine + .12, .67, .22, .09, .16);
  const knee = blob(spine + .22, .76, .17, .06, .15);
  const shin = blob(spine + .08, .87, .15, .07, .1);
  const feet = blob(spine - .04, .95, .14, .05, .075);
  // Smooth max so the cloth bridges between the parts instead of dimpling.
  const parts = [pillowHeight(across, along), head, shoulder, chest, hip, thigh, knee, shin, feet];
  const k = 26;
  let sum = 1;
  for (const value of parts) sum += Math.exp(k * value) - 1;
  return Math.max(0, Math.log(sum) / k);
}

/**
 * @param THREE
 * @param {{ parent: Object3D, bed: { min: number[], max: number[] }, headAtMin: boolean, material?: Material,
 *           props?: Array<{ object: Object3D }>, onVisibilityChange?: () => void }} options
 * `bed` is the mattress top area (world, axis-aligned, long axis = z).
 */
export function createSleepingBedRelief(THREE, { parent, bed, headAtMin = true, faceAcross = 1, material, blanket = null, props = [], onVisibilityChange }) {
  const width = bed.max[0] - bed.min[0];
  const length = bed.max[2] - bed.min[2];
  const top = bed.max[1];
  const geometry = new THREE.PlaneGeometry(1, 1, GRID_X, GRID_Z);
  const position = geometry.attributes.position;
  const uv = geometry.attributes.uv;
  const drop = .2; // drape over the sides
  const cloth = material ?? new THREE.MeshStandardMaterial({ color: 0x4f7a78, roughness: .92 });
  const fabric = cloth.clone();
  fabric.side = THREE.DoubleSide;
  fabric.name = 'Edredom do sono';
  const mesh = new THREE.Mesh(geometry, fabric);
  mesh.name = 'Abertura · relevo de alguém dormindo';
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.visible = false;
  mesh.frustumCulled = false;
  parent.add(mesh);

  const hidden = [];
  let breath = 0, clock = 0, dirty = true;

  function shape() {
    for (let i = 0; i < position.count; i++) {
      // Extend the grid past the mattress so the edges fold over the sides.
      const gu = uv.getX(i), gv = 1 - uv.getY(i);
      const across = gu * 2.24 - 1.12; // -1.12..1.12
      // The duvet runs from the headboard over the pillow to past the foot.
      const alongRaw = DUVET_TOP + gv * (1.02 - DUVET_TOP);
      const along = Math.min(1, Math.max(0, alongRaw));
      const overSide = Math.max(0, Math.abs(across) - 1) / .12;
      const overFoot = Math.max(0, alongRaw - 1) / .02;
      let y = top + .028 + bodyHeight(across, along, breath);
      // Loft of the duvet itself, flatter near the edges, plus soft folds.
      y += .03 * (1 - Math.min(1, Math.abs(across) ** 6)) + Math.sin(across * 13 + along * 7) * .004;
      // Fold down over the mattress edge.
      y -= Math.min(1, overSide) * drop + Math.min(1, overFoot) * drop * .9;
      const x = bed.min[0] + (Math.max(-1, Math.min(1, across)) * .5 + .5) * width + Math.sign(across) * Math.min(1, overSide) * .02;
      const zAlong = headAtMin ? along : 1 - along;
      const z = bed.min[2] + zAlong * length + (headAtMin ? 1 : -1) * Math.min(1, overFoot) * .03;
      position.setXYZ(i, x, y, z);
    }
    position.needsUpdate = true;
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    dirty = false;
  }
  shape();

  // Baked blanket: replaces the procedural relief once loaded. Breathing lifts
  // the cloth around the chest by a few millimetres.
  let baked = null;
  Promise.resolve(blanket).then(gltf => {
    let source = null;
    gltf?.scene?.traverse(object => { if (!source && object.isMesh) source = object; });
    if (!source) return;
    source.updateWorldMatrix(true, false);
    const geometryBaked = source.geometry.clone().applyMatrix4(source.matrixWorld);
    const rest = Float32Array.from(geometryBaked.attributes.position.array);
    const chest = source.userData.chest ?? source.parent?.userData?.chest ?? null;
    const weights = new Float32Array(rest.length / 3);
    if (chest) for (let i = 0; i < weights.length; i++) {
      const dx = rest[i * 3] - chest[0], dz = rest[i * 3 + 2] - chest[2];
      weights[i] = Math.exp(-(dx * dx + dz * dz) / (.22 * .22)) * (rest[i * 3 + 1] > chest[1] - .05 ? 1 : 0);
    }
    const bakedMesh = new THREE.Mesh(geometryBaked, fabric);
    bakedMesh.name = 'Abertura · cobertor sobre alguém dormindo';
    bakedMesh.receiveShadow = true;
    bakedMesh.castShadow = false;
    bakedMesh.frustumCulled = false;
    bakedMesh.visible = mesh.visible;
    parent.add(bakedMesh);
    mesh.removeFromParent();
    baked = { mesh: bakedMesh, rest, weights };
  }).catch(() => {});
  const visibleMesh = () => baked?.mesh ?? mesh;
  function breatheBaked() {
    const position = baked.mesh.geometry.attributes.position;
    const array = position.array, { rest, weights } = baked;
    const lift = breath * .16;   // breath peaks at .07 -> ~1.1 cm at the chest
    for (let i = 0; i < weights.length; i++) {
      if (!weights[i]) continue;
      array[i * 3 + 1] = rest[i * 3 + 1] + weights[i] * lift;
    }
    position.needsUpdate = true;
  }

  return {
    get mesh() { return visibleMesh(); },
    get visible() { return visibleMesh().visible; },
    show() {
      if (visibleMesh().visible) return;
      mesh.visible = true;
      if (baked) baked.mesh.visible = true;
      // Hide loose items lying on the mattress.
      const box = new THREE.Box3(new THREE.Vector3(bed.min[0] - .05, top - .12, bed.min[2] - .05),
        new THREE.Vector3(bed.max[0] + .05, top + .45, bed.max[2] + .05));
      const center = new THREE.Vector3();
      for (const { object } of props) {
        if (!object?.visible) continue;
        new THREE.Box3().setFromObject(object).getCenter(center);
        if (box.containsPoint(center)) { object.visible = false; hidden.push(object); }
      }
      if (hidden.length) onVisibilityChange?.();
    },
    hide() {
      if (!visibleMesh().visible) return;
      mesh.visible = false;
      if (baked) baked.mesh.visible = false;
      for (const object of hidden) object.visible = true;
      const changed = hidden.length > 0;
      hidden.length = 0;
      if (changed) onVisibilityChange?.();
    },
    hiddenCount: () => hidden.length,
    tick(delta) {
      if (!visibleMesh().visible) return;
      clock += delta;
      // ~14 breaths/min with a slightly longer exhale.
      const phase = (clock / 4.3) % 1;
      const next = phase < .42 ? Math.sin(phase / .42 * Math.PI / 2) : Math.cos((phase - .42) / .58 * Math.PI / 2);
      breath = next * .07;
      // Reshaping ~2.6k vertices is cheap but not free: 30 Hz is enough.
      if (dirty || ((clock * 30) | 0) !== (((clock - delta) * 30) | 0)) baked ? breatheBaked() : shape();
    },
    dispose() {
      this.hide(); mesh.removeFromParent(); geometry.dispose(); fabric.dispose();
      if (baked) { baked.mesh.removeFromParent(); baked.mesh.geometry.dispose(); }
    }
  };
}

export { bodyHeight, spineAt };
