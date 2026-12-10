// Anonymous sleeper: a duvet draped over the real bed with the relief of a
// body underneath (head covered, lying on one side, knees bent). No avatar,
// no skin, hair, face or clothing — only fabric. The torso rises and falls
// slowly. While it is shown, loose props resting on the mattress are hidden
// (they would poke through the duvet) and restored afterwards.

const GRID_X = 46, GRID_Z = 58;

/** Height of the body under the duvet at (u across, v along) in bed units. */
function bodyHeight(across, along, breath) {
  // `along`: 0 = head end, 1 = foot end. `across`: -1..1 (0 = bed centre).
  // The sleeper lies on the side nearer the wall (across ≈ -.3), slightly curled.
  const curl = Math.sin(along * Math.PI) * .12;
  const spine = -.30 + curl * (along > .5 ? -.6 : .4);
  const blob = (a0, v0, ra, rv, h) => {
    const da = (across - a0) / ra, dv = (along - v0) / rv;
    return h * Math.exp(-(da * da + dv * dv));
  };
  const head = blob(spine - .02, .11, .16, .07, .14);
  const shoulder = blob(spine + .03, .25, .27, .09, .19 * (1 + breath * .55));
  const chest = blob(spine + .05, .36, .25, .1, .2 * (1 + breath));
  const hip = blob(spine - .06, .55, .28, .1, .215);
  const thigh = blob(spine + .12, .67, .22, .09, .16);
  const knee = blob(spine + .22, .76, .17, .06, .15);
  const shin = blob(spine + .08, .87, .15, .07, .1);
  const feet = blob(spine - .04, .95, .14, .05, .075);
  // Smooth max so the cloth bridges between the parts instead of dimpling.
  const parts = [head, shoulder, chest, hip, thigh, knee, shin, feet];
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
export function createSleepingBedRelief(THREE, { parent, bed, headAtMin = true, material, props = [], onVisibilityChange }) {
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
      const alongRaw = gv * 1.04 - .02; // -0.02..1.02
      const along = Math.min(1, Math.max(0, alongRaw));
      const overSide = Math.max(0, Math.abs(across) - 1) / .12;
      const overFoot = Math.max(0, alongRaw - 1) / .02;
      let y = top + .028 + bodyHeight(across, along, breath);
      // Loft of the duvet itself, flatter near the edges, plus soft folds.
      y += .03 * (1 - Math.min(1, Math.abs(across) ** 6)) + Math.sin(across * 13 + along * 7) * .004;
      // Fold down over the mattress edge.
      y -= Math.min(1, overSide) * drop + Math.min(1, overFoot) * drop * .9;
      // Covered pillow area: the duvet is pulled up over the head.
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

  return {
    mesh,
    get visible() { return mesh.visible; },
    show() {
      if (mesh.visible) return;
      mesh.visible = true;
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
      if (!mesh.visible) return;
      mesh.visible = false;
      for (const object of hidden) object.visible = true;
      const changed = hidden.length > 0;
      hidden.length = 0;
      if (changed) onVisibilityChange?.();
    },
    hiddenCount: () => hidden.length,
    tick(delta) {
      if (!mesh.visible) return;
      clock += delta;
      // ~14 breaths/min with a slightly longer exhale.
      const phase = (clock / 4.3) % 1;
      const next = phase < .42 ? Math.sin(phase / .42 * Math.PI / 2) : Math.cos((phase - .42) / .58 * Math.PI / 2);
      breath = next * .07;
      // Reshaping ~2.6k vertices is cheap but not free: 30 Hz is enough.
      if (dirty || ((clock * 30) | 0) !== (((clock - delta) * 30) | 0)) shape();
    },
    dispose() { this.hide(); mesh.removeFromParent(); geometry.dispose(); fabric.dispose(); }
  };
}

export { bodyHeight };
