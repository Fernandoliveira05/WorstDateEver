/** Development-only ragdoll overlay: colliders, joints, COM, support, contacts. */
// Draw a body's first shape where the solver has it: body pose composed with
// the shape's local offset and orientation.
function placeShape(mesh, body) {
  const q = body.quaternion;
  const offset = body.shapeOffsets?.[0];
  const local = body.shapeOrientations?.[0];
  const world = offset ? q.vmult(offset) : { x: 0, y: 0, z: 0 };
  mesh.position.set(body.position.x + world.x, body.position.y + world.y, body.position.z + world.z);
  const r = local ? q.mult(local) : q;
  mesh.quaternion.set(r.x, r.y, r.z, r.w);
}

export function createRagdollDebugger(THREE, parent) {
  const root = new THREE.Group();
  root.name = 'NPC ragdoll debug';
  root.userData.candyExempt = true;
  root.visible = false;
  root.renderOrder = 9000;
  parent?.add(root);
  const rigs = [];
  const contactPool = [];
  const velocityPool = [];
  let contactIndex = 0;
  let velocityIndex = 0;
  let enabled = false;

  const lineMaterial = (color, opacity = .9) => new THREE.LineBasicMaterial({
    color, transparent: true, opacity, depthTest: false, depthWrite: false, toneMapped: false
  });
  const solidMaterial = (color, opacity = .58) => new THREE.MeshBasicMaterial({
    color, transparent: true, opacity, depthTest: false, depthWrite: false, toneMapped: false
  });

  for (let i = 0; i < 8; i++) {
    const arrow = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(), .1,
      0xff4d8d, .022, .012);
    arrow.visible = false;
    arrow.line.material.depthTest = false;
    arrow.cone.material.depthTest = false;
    root.add(arrow);
    contactPool.push(arrow);
  }
  for (let i = 0; i < 6; i++) {
    const arrow = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(), .1,
      0x60d7ff, .018, .01);
    arrow.visible = false;
    arrow.line.material.depthTest = false;
    arrow.cone.material.depthTest = false;
    root.add(arrow);
    velocityPool.push(arrow);
  }

  function addRig(rig) {
    const view = {
      rig,
      bodies: [],
      jointLines: null,
      referencePoints: null,
      displacement: null,
      com: null,
      support: null,
      label: null,
      labelCanvas: null,
      labelContext: null,
      labelFrame: 0,
      referenceGeometry: null
    };

    for (const entry of rig.entries) {
      const shape = entry.body.shapes[0];
      let geometry;
      let offset = new THREE.Vector3();
      if (shape instanceof shape.constructor && shape.halfExtents) {
        geometry = new THREE.BoxGeometry(shape.halfExtents.x * 2, shape.halfExtents.y * 2,
          shape.halfExtents.z * 2);
      } else if (shape?.radius != null && shape?.height != null) {
        geometry = new THREE.CylinderGeometry(shape.radius, shape.radius, shape.height, 10, 1, true);
      } else {
        const radius = shape?.radius ?? .08;
        geometry = new THREE.SphereGeometry(radius, 10, 7);
      }
      const mesh = new THREE.LineSegments(new THREE.EdgesGeometry(geometry),
        lineMaterial(0x6de3ff));
      mesh.material.depthTest = false;
      geometry.dispose();
      placeShape(mesh, entry.body);
      root.add(mesh);
      view.bodies.push({ entry, mesh, colour: new THREE.Color() });
    }

    const jointGeometry = new THREE.BufferGeometry();
    jointGeometry.setAttribute('position', new THREE.BufferAttribute(
      new Float32Array(Math.max(1, rig.constraints.length) * 6), 3));
    view.jointLines = new THREE.LineSegments(jointGeometry, lineMaterial(0xffd166, .85));
    view.jointLines.frustumCulled = false;
    root.add(view.jointLines);

    const referenceGeometry = new THREE.BufferGeometry();
    referenceGeometry.setAttribute('position', new THREE.BufferAttribute(
      new Float32Array(Math.max(1, rig.entries.length) * 3), 3));
    view.referenceGeometry = referenceGeometry;
    view.referencePoints = new THREE.Points(referenceGeometry, new THREE.PointsMaterial({
      color: 0x88aaff, size: .045, sizeAttenuation: true, depthTest: false, depthWrite: false,
      transparent: true, opacity: .95
    }));
    view.referencePoints.frustumCulled = false;
    root.add(view.referencePoints);

    view.displacement = new THREE.LineSegments(new THREE.BufferGeometry(), lineMaterial(0xffffff, .55));
    view.displacement.frustumCulled = false;
    root.add(view.displacement);

    view.com = new THREE.Mesh(new THREE.SphereGeometry(.035, 10, 8), solidMaterial(0xfff06a, .95));
    root.add(view.com);

    view.support = new THREE.Mesh(new THREE.RingGeometry(.9, 1, 40), solidMaterial(0x77ff9d, .55));
    view.support.rotation.x = -Math.PI / 2;
    view.support.position.y = .018;
    root.add(view.support);

    const canvas = document.createElement('canvas');
    canvas.width = 360;
    canvas.height = 112;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const label = new THREE.Sprite(new THREE.SpriteMaterial({
      map: texture, transparent: true, depthTest: false, depthWrite: false, toneMapped: false
    }));
    label.scale.set(.54, .168, 1);
    label.renderOrder = 10030;
    root.add(label);
    view.label = label;
    view.labelCanvas = canvas;
    view.labelContext = canvas.getContext('2d');
    rigs.push(view);
    drawLabel(view, rig);
    return view;
  }

  function drawLabel(view, rig) {
    const context = view.labelContext;
    const canvas = view.labelCanvas;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = 'rgba(14,10,20,.78)';
    context.strokeStyle = rig.state === 'ragdoll' ? '#ff6b8a' : '#73e0ff';
    context.lineWidth = 2;
    context.beginPath();
    context.roundRect(4, 4, canvas.width - 8, canvas.height - 8, 12);
    context.fill();
    context.stroke();
    context.fillStyle = '#f9e9d8';
    context.font = '700 20px "DM Sans", Arial, sans-serif';
    context.fillText(`${rig.name}  ${rig.state.toUpperCase()}`, 16, 32);
    context.font = '600 16px "DM Sans", Arial, sans-serif';
    context.fillStyle = '#a7e8ff';
    context.fillText(`muscle ${(rig.muscle * 100).toFixed(0)}%  instability ${(rig.instability).toFixed(2)}`,
      16, 57);
    const rootOffset = rig.byKey?.get('pelvis')
      ? Math.hypot(rig.byKey.get('pelvis').body.position.x - rig.byKey.get('pelvis').targetPos.x,
        rig.byKey.get('pelvis').body.position.y - rig.byKey.get('pelvis').targetPos.y,
        rig.byKey.get('pelvis').body.position.z - rig.byKey.get('pelvis').targetPos.z) : 0;
    context.fillStyle = '#ffd166';
    context.fillText(`root Δ ${rootOffset.toFixed(3)} m   speed ${(rig.fastest ?? 0).toFixed(2)}`,
      16, 80);
    context.fillStyle = '#c9b8ff';
    context.fillText('cyan colliders · gold joints · blue reference · yellow COM', 16, 101);
    view.label.material.map.needsUpdate = true;
  }

  function update(rig, dt) {
    if (!enabled) return;
    const view = rigs.find(item => item.rig === rig);
    if (!view) return;
    for (const item of view.bodies) {
      const { entry, mesh } = item;
      placeShape(mesh, entry.body);
      const speed = entry.body.velocity.length();
      const muscle = entry.muscleStrength ?? 0;
      item.colour.setHSL(speed > .9 ? .01 : speed > .2 ? .12 : .48,
        .85, .48 + muscle * .15);
      mesh.material.color.copy(item.colour);
    }
    const positions = view.jointLines.geometry.attributes.position.array;
    for (let i = 0; i < rig.constraints.length; i++) {
      const { parent, child } = rig.constraints[i];
      positions[i * 6] = parent.body.position.x;
      positions[i * 6 + 1] = parent.body.position.y;
      positions[i * 6 + 2] = parent.body.position.z;
      positions[i * 6 + 3] = child.body.position.x;
      positions[i * 6 + 4] = child.body.position.y;
      positions[i * 6 + 5] = child.body.position.z;
    }
    view.jointLines.geometry.attributes.position.needsUpdate = true;

    const refPositions = view.referenceGeometry.attributes.position.array;
    for (let i = 0; i < rig.entries.length; i++) {
      const entry = rig.entries[i];
      refPositions[i * 3] = entry.refBonePos.x;
      refPositions[i * 3 + 1] = entry.refBonePos.y;
      refPositions[i * 3 + 2] = entry.refBonePos.z;
    }
    view.referenceGeometry.attributes.position.needsUpdate = true;

    const displacement = [];
    let headPosition = null;
    for (const entry of rig.entries) {
      displacement.push(entry.targetPos.x, entry.targetPos.y, entry.targetPos.z,
        entry.body.position.x, entry.body.position.y, entry.body.position.z);
      if (entry.key === 'head') headPosition = entry.body.position;
    }
    view.displacement.geometry.dispose();
    view.displacement.geometry = new THREE.BufferGeometry();
    view.displacement.geometry.setAttribute('position',
      new THREE.Float32BufferAttribute(displacement, 3));
    view.com.position.copy(rig.com);
    view.support.position.set(rig.support.centre.x, .018, rig.support.centre.z);
    view.support.scale.setScalar(Math.max(.05, rig.support.radius));
    if (headPosition) {
      view.label.position.set(headPosition.x, headPosition.y + .34, headPosition.z);
      view.label.visible = true;
    } else view.label.visible = false;
    view.labelFrame++;
    if (view.labelFrame % 6 === 0 || rig.state !== view.lastState) {
      view.lastState = rig.state;
      drawLabel(view, rig);
    }
  }

  function impact(entry, magnitude, point, source) {
    if (!enabled || magnitude < .08) return;
    const arrow = contactPool[contactIndex++ % contactPool.length];
    const velocity = entry.body.velocity;
    const direction = velocity.length() > .05
      ? new THREE.Vector3(velocity.x, velocity.y, velocity.z).normalize()
      : new THREE.Vector3(0, 1, 0);
    arrow.position.set(point.x, point.y, point.z);
    arrow.setDirection(direction);
    arrow.setLength(Math.min(.42, .06 + magnitude * .045), .028, .014);
    arrow.setColor(new THREE.Color(source === 'hand' ? 0xff4d8d : source === 'object'
      ? 0xffa63d : 0xffffff));
    arrow.visible = true;
    arrow.userData.life = .8;
  }

  function stateChanged(rig) {
    const view = rigs.find(item => item.rig === rig);
    if (view) drawLabel(view, rig);
  }

  function tickArrows(dt) {
    for (const arrow of contactPool) {
      if (!arrow.visible) continue;
      arrow.userData.life -= dt;
      if (arrow.userData.life <= 0) arrow.visible = false;
    }
    if (!enabled) return;
    // Show a few velocity arrows for the most recently touched rig.
    const rig = rigs[rigs.length - 1]?.rig;
    if (!rig) return;
    for (const arrow of velocityPool) arrow.visible = false;
    let index = 0;
    for (const entry of rig.entries) {
      if (!['pelvis', 'chest', 'head', 'handL', 'handR'].includes(entry.key)) continue;
      const body = entry.body;
      const speed = body.velocity.length();
      if (speed < .08 || index >= velocityPool.length) continue;
      const arrow = velocityPool[index++];
      arrow.position.set(body.position.x, body.position.y, body.position.z);
      arrow.setDirection(new THREE.Vector3(body.velocity.x, body.velocity.y,
        body.velocity.z).normalize());
      arrow.setLength(Math.min(.5, .05 + speed * .12), .024, .012);
      arrow.visible = true;
    }
  }

  function removeRig(rig) {
    const index = rigs.findIndex(item => item.rig === rig);
    if (index < 0) return;
    const view = rigs[index];
    for (const item of view.bodies) {
      item.mesh.geometry.dispose();
      item.mesh.material.dispose();
      item.mesh.removeFromParent();
    }
    for (const object of [view.jointLines, view.referencePoints, view.displacement, view.com,
      view.support, view.label]) {
      object?.geometry?.dispose?.();
      object?.material?.map?.dispose?.();
      object?.material?.dispose?.();
      object?.removeFromParent?.();
    }
    rigs.splice(index, 1);
  }

  return {
    addRig, update, impact, stateChanged, tickArrows, removeRig,
    setEnabled(value) {
      enabled = Boolean(value);
      root.visible = enabled;
      return enabled;
    },
    get enabled() { return enabled; },
    get root() { return root; },
    dispose() {
      root.traverse(item => {
        item.geometry?.dispose?.();
        if (item.material) {
          for (const material of Array.isArray(item.material) ? item.material : [item.material]) {
            material.map?.dispose?.();
            material.dispose?.();
          }
        }
      });
      root.removeFromParent();
      rigs.length = 0;
    }
  };
}
