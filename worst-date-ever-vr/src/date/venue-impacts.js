import { addDynamicBox } from '../physics-world.mjs';

const minimumSpeed = { wood: .73, metal: .63, ceramic: .60, glass: .56, cloth: .84, plastic: .67, paper: .77 };

export function createVenueImpacts(THREE, { world, parent, sound, broken, defaultSurface, events = null }) {
  const contacts = new Map();
  const fragments = [];
  const sample = new THREE.Vector3();
  const origin = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const orientation = new THREE.Quaternion();
  const bounds = new THREE.Box3();
  const glassTriangles = new THREE.BufferGeometry();
  glassTriangles.setAttribute('position', new THREE.Float32BufferAttribute([
    -.52,-.42,0, .52,-.33,.14, -.18,.58,-.17,
    .52,-.33,.14, -.52,-.42,0, .13,-.16,-.28,
    -.52,-.42,0, -.18,.58,-.17, .13,-.16,-.28,
    -.18,.58,-.17, .52,-.33,.14, .13,-.16,-.28
  ], 3));
  glassTriangles.computeVertexNormals();
  const shardMaterials = new Map();
  function shardMaterial(prop) {
    const key = prop.material + ':' + prop.id;
    if (shardMaterials.has(key)) return shardMaterials.get(key);
    let color;
    prop.mesh.traverse(node => {
      if (!color && node.isMesh) color = node.material?.color;
    });
    const material = new THREE.MeshStandardMaterial({
      color: color ?? (prop.material === 'glass' ? 0xafdbd4 : 0xf2dec5),
      metalness: prop.material === 'glass' ? .13 : 0,
      roughness: prop.material === 'glass' ? .19 : .53
    });
    shardMaterials.set(key, material);
    return material;
  }

  function watch(prop) {
    prop.body.userData.soundMaterial = prop.material;
    prop.body.addEventListener('collide', ({ body, contact }) => {
      // A body still in a hand is moved by the kinematic hand drive, which can
      // reach 5 m/s while the grip stays in contact with the counter. That is
      // a lift, not an impact: only free props can break.
      if (prop.owner || !prop.material || prop.broken || prop.body.mass <= 0) return;
      // A prop striking a character's ragdoll body is owned by the character
      // hit audio (flesh bank), not by the prop's own material knock. Skipping
      // it here removes the duplicate "wood" sound on character hits.
      if (body.userData?.ragdollRig) return;
      const speed = Math.abs(contact.getImpactVelocityAlongNormal());
      if (speed < (minimumSpeed[prop.material] ?? .72) || speed <= (contacts.get(prop)?.speed ?? 0)) return;
      const first = contact.bi === prop.body;
      const offset = first ? contact.ri : contact.rj;
      const hit = first ? contact.rj : contact.ri;
      contacts.set(prop, {
        speed, offset: new THREE.Vector3().copy(offset),
        bounce: new THREE.Vector3().copy(contact.ni).multiplyScalar(first ? -1 : 1),
        surface: body.userData?.soundMaterial ?? defaultSurface,
        floor: body.mass === 0 ? body.position.y + hit.y : null
      });
    });
  }

  function modelShards(prop) {
    const [w, h, d] = prop.size;
    return Array.from({ length: 8 }, (_, index) => {
      const angle = index * Math.PI * .75;
      const shard = new THREE.Mesh(glassTriangles, shardMaterial(prop));
      shard.position.set(Math.cos(angle) * w * .32, h * (index % 3 - 1) * .20, Math.sin(angle) * d * .32);
      shard.scale.set(w * (.39 + index % 3 * .08), h * (.40 + index % 2 * .16), d * .34);
      shard.rotation.y = angle;
      return shard;
    });
  }

  function shatter(prop, strike) {
    prop.broken = true;
    prop.mesh.visible = false;
    world.removeBody(prop.body);
    orientation.copy(prop.body.quaternion);
    origin.copy(prop.body.position);
    normal.copy(strike.bounce);
    const local = sample.copy(strike.offset).applyQuaternion(orientation.clone().invert());
    const band = Math.floor((Math.atan2(local.z, local.x) + Math.PI) / (Math.PI / 3));
    const parts = prop.shards ? prop.shards(band + Number(strike.speed > prop.breakSpeed * 1.65)) : modelShards(prop);
    events?.emit('damage', {
      objectId: prop.audioId ?? prop.id, component: 'body', material: prop.material,
      point: origin.clone(), stage: 2, previousStage: 0, amount: 1
    });
    events?.emit('break', {
      objectId: prop.audioId ?? prop.id, component: 'body', material: prop.material,
      point: origin.clone(), normalSpeed: strike.speed, pieceCount: parts.length
    });
    for (const part of parts) {
      const group = new THREE.Group();
      group.add(part);
      const center = bounds.setFromObject(group, true).getCenter(new THREE.Vector3());
      const size = bounds.getSize(new THREE.Vector3()).toArray().map(n => Math.max(n * .82, .008));
      part.position.sub(center);
      group.position.copy(center).applyQuaternion(orientation).add(origin);
      group.quaternion.copy(orientation);
      if (strike.floor !== null && normal.y > .62) {
        const bottom = bounds.setFromObject(group, true).min.y;
        group.position.y += Math.max(0, strike.floor - bottom + .007);
      }
      group.traverse(item => {
        if (item.isMesh) item.castShadow = item.receiveShadow = true;
      });
      parent.add(group);
      const body = addDynamicBox(world, { size, position: group.position.toArray(), quaternion: orientation.toArray(), mass: .022 });
      const exit = group.position.clone().sub(origin).sub(strike.offset).normalize()
        .multiplyScalar(Math.min(strike.speed * .42, 2.5)).addScaledVector(normal, .58);
      body.velocity.copy(exit);
      body.angularVelocity.set(exit.z * 5.8, Math.random() * 6 - 3, -exit.x * 5.8);
      body.collisionFilterGroup = 2;
      body.collisionFilterMask = 1;
      fragments.push({ group, body, life: 7 });
    }
    broken(prop);
  }

  function update(dt) {
    let sounds = 0;
    for (const [prop, strike] of contacts) {
      const shatters = prop.breakSpeed && strike.speed >= prop.breakSpeed;
      if (!events && (shatters || sounds < 6 && world.time - (prop.lastImpact ?? -1) > .13)) {
        prop.lastImpact = world.time;
        sound(shatters ? 'prop_break' : 'prop_impact', origin.copy(prop.body.position).add(strike.offset),
          { speed: strike.speed, material: prop.material, surface: strike.surface, objectId: prop.audioId ?? prop.id });
        sounds++;
      }
      if (shatters) shatter(prop, strike);
    }
    contacts.clear();
    for (let i = fragments.length - 1; i >= 0; i--) {
      const part = fragments[i];
      part.life -= dt;
      part.group.position.copy(part.body.position);
      part.group.quaternion.copy(part.body.quaternion);
      if (part.life > 0 && fragments.length <= 72) continue;
      world.removeBody(part.body);
      part.group.removeFromParent();
      fragments.splice(i, 1);
    }
  }

  return { watch, update, dispose() {
    for (const { group, body } of fragments) {
      group.removeFromParent();
      world.removeBody(body);
    }
    contacts.clear();
    fragments.length = 0;
    for (const material of shardMaterials.values()) material.dispose();
    glassTriangles.dispose();
  } };
}
