const CYAN = 0x56b8ff;
const INVALID = 0xff5a5a;

/**
 * Quadratic arc used by the hand-teleport ray. Keeping the math here makes
 * the visual independent of the renderer and easy to verify in tests.
 */
export function teleportArcPoint(out, from, to, t) {
  // The control point sits at hand height a little past the hand, so the
  // curve leaves the hand nearly level and only falls toward the target, like
  // the aim ray it follows. It never draws a hump above the hand.
  const lift = Math.max(.04, Math.min(.16, from.distanceTo(to) * .05));
  const cx = from.x + (to.x - from.x) * .45;
  const cy = Math.max(from.y, to.y) + lift * (from.y >= to.y ? 0 : 1);
  const cz = from.z + (to.z - from.z) * .45;
  const a = (1 - t) * (1 - t);
  const b = 2 * (1 - t) * t;
  const c = t * t;
  return out.set(
    a * from.x + b * cx + c * to.x,
    a * from.y + b * cy + c * to.y,
    a * from.z + b * cz + c * to.z
  );
}

/**
 * World-space landing preview for bare-hand teleport: the arc from the
 * pinching hand to the floor, a bright target ring and a soft floor glow.
 */
export function createTeleportPreview(THREE, parent) {
  const root = new THREE.Group();
  root.name = 'Hand teleport preview';
  root.visible = false;
  parent.add(root);

  const target = new THREE.Group();
  target.name = 'Hand teleport target';
  root.add(target);

  const ringMaterial = new THREE.MeshBasicMaterial({
    color: CYAN,
    transparent: true,
    opacity: .9,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending
  });
  const ring = new THREE.Mesh(new THREE.RingGeometry(.30, .355, 56), ringMaterial);
  ring.name = 'Hand teleport ring';
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = .014;
  target.add(ring);

  const innerMaterial = new THREE.MeshBasicMaterial({
    color: CYAN,
    transparent: true,
    opacity: .32,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending
  });
  const inner = new THREE.Mesh(new THREE.RingGeometry(.21, .225, 48), innerMaterial);
  inner.name = 'Hand teleport inner ring';
  inner.rotation.x = -Math.PI / 2;
  inner.position.y = .013;
  target.add(inner);

  const discMaterial = new THREE.MeshBasicMaterial({
    color: CYAN,
    transparent: true,
    opacity: .11,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending
  });
  const disc = new THREE.Mesh(new THREE.CircleGeometry(.30, 56), discMaterial);
  disc.name = 'Hand teleport floor glow';
  disc.rotation.x = -Math.PI / 2;
  disc.position.y = .012;
  target.add(disc);

  const arcCount = 30;
  const arcPositions = new Float32Array(arcCount * 3);
  const arcGeometry = new THREE.BufferGeometry();
  arcGeometry.setAttribute('position', new THREE.BufferAttribute(arcPositions, 3));
  const arcMaterial = new THREE.LineBasicMaterial({
    color: CYAN,
    transparent: true,
    opacity: .96,
    depthWrite: false
  });
  const arc = new THREE.Line(arcGeometry, arcMaterial);
  arc.name = 'Hand teleport arc';
  arc.frustumCulled = false;
  root.add(arc);

  const from = new THREE.Vector3();
  const to = new THREE.Vector3();
  const point = new THREE.Vector3();
  let time = 0;
  let valid = true;

  function tint(color) {
    ringMaterial.color.setHex(color);
    innerMaterial.color.setHex(color);
    discMaterial.color.setHex(color);
    arcMaterial.color.setHex(color);
  }

  function updateArc(nextFrom, nextTo) {
    from.copy(nextFrom);
    to.copy(nextTo).setY(Math.max(.05, nextTo.y + .045));
    for (let i = 0; i < arcCount; i++) {
      teleportArcPoint(point, from, to, i / (arcCount - 1));
      arcPositions[i * 3] = point.x;
      arcPositions[i * 3 + 1] = point.y;
      arcPositions[i * 3 + 2] = point.z;
    }
    arcGeometry.attributes.position.needsUpdate = true;
    arcGeometry.computeBoundingSphere();
  }

  function show(spot, hand, isValid = true) {
    valid = Boolean(isValid);
    tint(valid ? CYAN : INVALID);
    target.position.copy(spot);
    target.position.y = 0;
    updateArc(hand, target.position);
    root.visible = true;
    tick(0);
  }

  function hide() {
    root.visible = false;
    time = 0;
  }

  function tick(delta) {
    if (!root.visible) return;
    time += delta;
    const pulse = 1 + Math.sin(time * 5.2) * .028;
    ring.scale.setScalar(pulse);
    inner.scale.setScalar(1 + Math.sin(time * 5.2 + Math.PI) * .018);
    disc.scale.setScalar(pulse);
    ringMaterial.opacity = .78 + Math.sin(time * 5.2) * .12;
    innerMaterial.opacity = .24 + Math.sin(time * 5.2 + Math.PI) * .08;
  }

  function dispose() {
    hide();
    root.traverse(object => {
      object.geometry?.dispose?.();
      if (Array.isArray(object.material)) object.material.forEach(material => material.dispose?.());
      else object.material?.dispose?.();
    });
    root.removeFromParent();
  }

  return { root, target, ring, inner, disc, arc, show, hide, tick, dispose,
    get visible() { return root.visible; },
    get valid() { return valid; },
    get arcPositions() { return arcPositions; } };
}
