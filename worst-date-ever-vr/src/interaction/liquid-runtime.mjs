import { createLiquidVolume, createSlosh, liquidFlow, rimOutlet } from './liquid.mjs';
import { createLiquidSurface } from './liquid-shader.mjs';

export function createLiquidRuntime(THREE, root, props, events) {
  const vessels = [];
  for (const prop of props.values()) {
    const profile = prop.profile?.modules.LiquidContainer;
    if (!profile?.interior?.length) continue;
    // `openingCover` is one node name or a hide list (lids, baked liquid).
    for (const name of [profile.openingCover ?? []].flat()) {
      const cover = prop.object.getObjectByName(name);
      if (cover) cover.visible = false;
    }
    // `shellMaterials` limits the see-through shell to the named glass
    // materials, so labels, caps, straws and fruit stay opaque.  Without it the
    // whole vessel is shell.
    const shellNames = profile.shellMaterials ?? null;
    if (profile.shellOpacity !== undefined) prop.object.traverse(mesh => {
      if (!mesh.isMesh) return;
      let shell = false;
      const clear = material => {
        if (shellNames && !shellNames.includes(material.name)) return material;
        shell = true;
        const copy = material.clone();
        copy.transparent = true;
        copy.opacity = profile.shellOpacity;
        // Imported vessels bake the glass and the drink into the same vertex
        // colours.  Keeping them would tint the whole bottle with the liquid
        // colour, with no clear glass above the fill.  The shell is only the
        // glass: drop the bake and let it use the authored pale tint (or white).
        copy.vertexColors = false;
        copy.color?.set?.(profile.shellColor ?? 0xffffff);
        if (Number.isFinite(copy.roughness)) copy.roughness = Math.min(copy.roughness, .12);
        if (Number.isFinite(copy.metalness)) copy.metalness = Math.min(copy.metalness, .05);
        // The opaque liquid (renderOrder 1) writes depth first; the shell
        // blends afterwards without occluding the fill behind it.
        copy.depthWrite = false;
        copy.renderOrder = 2;
        return copy;
      };
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(clear) : clear(mesh.material);
      // three sorts objects by Object3D.renderOrder, not by material.renderOrder.
      if (shell) mesh.renderOrder = 2;
    });
    const surface = createLiquidSurface(THREE, profile);
    prop.object.add(surface.group);
    const model = createLiquidVolume(profile);
    const state = { fillL: profile.fillL };
    prop.liquid = state;
    vessels.push({ prop, profile, surface, model, state, slosh: createSlosh(),
      normal: new THREE.Vector3(), lastNormal: new THREE.Vector3(),
      center: new THREE.Vector3(),
      velocity: new THREE.Vector3().copy(prop.body.velocity), angle: new THREE.Vector3(0, 1, 0),
      opening: new THREE.Vector3(), time: 0, carry: 0, flowTime: 0 });
  }

  const geometry = new THREE.IcosahedronGeometry(.0027, 0);
  const drops = [];
  const materials = new Map();
  let visibleDrops = 0;
  const offset = new THREE.Vector3(), outlet = new THREE.Vector3(), worldNormal = new THREE.Vector3();
  const normalMatrix = new THREE.Matrix3();
  const previous = new THREE.Vector3(), relative = new THREE.Vector3();
  const to = new THREE.Vector3();

  function emit(vessel, kind, rate, point, extra = {}) {
    events.emit('liquid', { objectId: vessel.prop.def.id, kind, rate,
      fill: vessel.state.fillL / vessel.profile.capacityL, point,
      material: vessel.prop.body.material.name, ...extra });
  }

  function makeDrop(vessel, point, amount, nonDrinkable) {
    let mesh;
    if (visibleDrops < 48) {
      const color = vessel.profile.color ?? 0x91ccdf;
      if (!materials.has(color)) materials.set(color, new THREE.MeshBasicMaterial({ color }));
      mesh = new THREE.Mesh(geometry, materials.get(color));
      mesh.scale.set(.7, 2, .7);
      mesh.position.copy(root.worldToLocal(point.clone()));
      root.add(mesh);
      visibleDrops++;
    }
    drops.push({ vessel, mesh, amount, nonDrinkable, position: point.clone(), age: 0,
      velocity: new THREE.Vector3().copy(vessel.prop.body.velocity).multiplyScalar(.65).add(new THREE.Vector3(0, -.32, 0)) });
  }

  function spill(vessel, amount, point) {
    if (amount > 0) emit(vessel, 'spill', 0, point.clone(), { amount });
  }

  function flush(vessel) {
    makeDrop(vessel, vessel.outlet, vessel.carry, vessel.carryNonDrinkable);
    vessel.carry = 0;
    vessel.carryNonDrinkable = 0;
    vessel.flowTime = 0;
  }

  function capture(drop) {
    for (const other of vessels) {
      if (drop.vessel === other || !other.prop.active || other.profile.outlet || other.angle.y < .45) continue;
      const start = relative.copy(previous).sub(other.opening).dot(other.angle);
      const end = relative.copy(drop.position).sub(other.opening).dot(other.angle);
      if (start <= 0 || end > 0) continue;
      const crossing = to.copy(previous).lerp(drop.position, start / (start - end));
      const local = other.surface.group.worldToLocal(offset.copy(crossing));
      if (local.x ** 2 + local.z ** 2 > other.model.rim[1] ** 2) continue;
      const held = other.state.fillL;
      const accepted = Math.max(0, Math.min(drop.amount, other.profile.capacityL - held));
      if (accepted > 0) {
        const nonDrinkable = other.state.nonDrinkableL ??
          ((other.state.drinkable ?? other.profile.drinkable) ? 0 : held);
        other.state.nonDrinkableL = nonDrinkable + drop.nonDrinkable * accepted / drop.amount;
        other.state.drinkable = other.state.nonDrinkableL === 0;
        other.state.fillL = held + accepted;
      }
      spill(drop.vessel, drop.amount - accepted, crossing);
      return true;
    }
    return false;
  }

  events.on('impact', ({ bodyA, bodyB, normalSpeed, point }) => {
    for (const vessel of vessels) {
      if (!vessel.prop.active || vessel.state.fillL > 0 || normalSpeed < .75 ||
          (vessel.prop.body !== bodyA && vessel.prop.body !== bodyB) || vessel.time < .18) continue;
      emit(vessel, 'empty', 0, point);
      vessel.time = 0;
    }
  });

  return {
    tick(delta, mouth) {
      const dt = Math.min(.05, delta);
      if (!(dt > 0)) return;
      for (const vessel of vessels) {
        const { prop, model, profile, state, center, normal, surface } = vessel;
        vessel.time += dt;
        if (!prop.active) {
          spill(vessel, state.fillL + vessel.carry, prop.object.getWorldPosition(center));
          state.fillL = 0;
          state.nonDrinkableL = 0;
          vessel.carry = 0;
          vessel.carryNonDrinkable = 0;
          surface.group.visible = false;
          continue;
        }
        const frame = surface.group;
        frame.updateWorldMatrix(true, false);
        center.setFromMatrixPosition(frame.matrixWorld);
        normalMatrix.getNormalMatrix(frame.matrixWorld);
        vessel.angle.set(0, 1, 0).applyMatrix3(normalMatrix).normalize();
        vessel.opening.set(0, model.rim[0], 0).applyMatrix4(frame.matrixWorld);
        surface.group.visible = state.fillL > 0;
        if (state.fillL <= 0) {
          vessel.velocity.copy(prop.body.velocity);
          continue;
        }

        offset.copy(prop.body.velocity).sub(vessel.velocity).divideScalar(dt);
        vessel.velocity.copy(prop.body.velocity);
        const agitation = profile.slosh ? vessel.slosh.step(offset.toArray(), dt) : 0;
        const [sx, sz] = vessel.slosh.slope;
        worldNormal.set(-sx, 1, -sz).normalize();
        // A plane normal is a covector. Pull the world normal back through the
        // vessel's full linear transform so scaling keeps the shader and cap
        // on the same plane as the local volume calculation.
        const matrix = frame.matrixWorld.elements;
        normal.set(
          worldNormal.x * matrix[0] + worldNormal.y * matrix[1] + worldNormal.z * matrix[2],
          worldNormal.x * matrix[4] + worldNormal.y * matrix[5] + worldNormal.z * matrix[6],
          worldNormal.x * matrix[8] + worldNormal.y * matrix[9] + worldNormal.z * matrix[10]
        );
        const planeScale = normal.length();
        if (!(planeScale > 0)) continue;
        normal.divideScalar(planeScale);
        const coefficients = normal.toArray();
        const moved = vessel.lastNormal.distanceToSquared(normal) > 1e-8;
        const section = model.section(coefficients);
        if (moved || vessel.lastVolume !== state.fillL) vessel.height = section.offsetFor(state.fillL);
        vessel.lastNormal.copy(normal);
        vessel.lastVolume = state.fillL;
        const rim = profile.outlet ?? rimOutlet(model.rim, coefficients);
        outlet.fromArray(rim).applyMatrix4(frame.matrixWorld);
        const drinkable = state.drinkable ?? profile.drinkable;
        const flow = liquidFlow({ ...profile, drinkable }, state.fillL, vessel.height, coefficients, rim, {
          delta: dt, up: vessel.angle.y, mouthDistance: mouth?.distanceTo(outlet)
        });
        if (flow) {
          const nonDrinkable = state.nonDrinkableL ?? (drinkable ? 0 : state.fillL);
          const outgoing = nonDrinkable * Math.min(1, flow.amount / state.fillL);
          state.nonDrinkableL = nonDrinkable - outgoing;
          state.fillL = Math.max(0, state.fillL - flow.amount);
          vessel.height = section.offsetFor(state.fillL);
          vessel.lastVolume = state.fillL;
          if (flow.kind === 'pour') {
            vessel.flowTime += dt;
            vessel.carry += flow.amount;
            vessel.carryNonDrinkable = (vessel.carryNonDrinkable ?? 0) + outgoing;
            (vessel.outlet ??= new THREE.Vector3()).copy(outlet);
            if (vessel.flowTime >= .026 || state.fillL === 0) flush(vessel);
          }
        }
        if (flow?.kind !== 'pour' && vessel.carry > 0) flush(vessel);

        const kind = !state.fillL ? 'empty' : flow?.kind ?? 'slosh';
        if (vessel.lastKind !== kind || (vessel.time >= .095 && (flow || agitation > .025 || vessel.lastAgitation > .025))) {
          emit(vessel, kind, flow?.rate ?? agitation, (flow ? outlet : center).clone(), { agitation });
          vessel.time = 0;
          vessel.lastKind = kind;
          vessel.lastAgitation = agitation;
        }
        if (flow?.kind === 'drink') {
          vessel.sip = (vessel.sip ?? 0) + flow.amount;
          if (vessel.sip >= .018 || !state.fillL) {
            events.emit('swallow', { objectId: prop.def.id, amount: vessel.sip, point: outlet.clone() });
            vessel.sip = 0;
          }
        }
        surface.group.visible = state.fillL > 0;
        if (state.fillL) {
          // Pending outflow can leave a transient volume above the lowest lip.
          // Show that volume in the stream while the visible surface stays
          // inside the opening. A lidded vessel retains liquid above its spout.
          const visibleHeight = profile.pourable && !profile.outlet
            ? Math.min(vessel.height, normal.dot(offset.fromArray(rim)) - .0001)
            : vessel.height;
          surface.update(center, worldNormal, normal, visibleHeight, agitation, planeScale);
        }
      }

      for (let i = drops.length - 1; i >= 0; i--) {
        const drop = drops[i];
        previous.copy(drop.position);
        drop.velocity.y -= 9.81 * dt;
        drop.position.addScaledVector(drop.velocity, dt);
        drop.mesh?.position.copy(root.worldToLocal(to.copy(drop.position)));
        drop.age += dt;
        if (!capture(drop)) {
          if (drop.age <= .55 && drop.position.y > 0) continue;
          spill(drop.vessel, drop.amount, drop.position);
        }
        if (drop.mesh) {
          drop.mesh.removeFromParent();
          visibleDrops--;
        }
        drops.splice(i, 1);
      }
    }
  };
}
