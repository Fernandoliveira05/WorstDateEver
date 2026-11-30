/**
 * Systemic NPC contact layer for WebXR.
 *
 * Colliders are cheap spheres attached to animated bones. Hands and thrown
 * Cannon bodies are swept against those spheres; impacts feed a per-bone
 * spring-damper layer that is applied after the animation mixer. No NPC needs
 * an individual collision script.
 */

const PARTS = {
  head: { bones: ['Head', 'Neck'], radius: .135, group: 'head' },
  chest: { bones: ['Chest', 'Torso'], radius: .215, group: 'torso' },
  abdomen: { bones: ['Abdomen', 'Spine'], radius: .19, group: 'torso' },
  hips: { bones: ['Hips', 'Pelvis'], radius: .195, group: 'pelvis' },
  shoulderL: { bones: ['UpperArmL'], radius: .105, group: 'arm', side: 'left' },
  shoulderR: { bones: ['UpperArmR'], radius: .105, group: 'arm', side: 'right' },
  elbowL: { bones: ['LowerArmL'], radius: .085, group: 'arm', side: 'left' },
  elbowR: { bones: ['LowerArmR'], radius: .085, group: 'arm', side: 'right' },
  handL: { bones: ['WristL'], radius: .072, group: 'hand', side: 'left' },
  handR: { bones: ['WristR'], radius: .072, group: 'hand', side: 'right' },
  legL: { bones: ['UpperLegL'], radius: .115, group: 'leg', side: 'left' },
  legR: { bones: ['UpperLegR'], radius: .115, group: 'leg', side: 'right' },
  kneeL: { bones: ['LowerLegL'], radius: .095, group: 'leg', side: 'left' },
  kneeR: { bones: ['LowerLegR'], radius: .095, group: 'leg', side: 'right' }
};

const REACTION_BONES = ['Head', 'Neck', 'Chest', 'Torso', 'Abdomen', 'Spine',
  'UpperArmL', 'UpperArmR', 'LowerArmL', 'LowerArmR', 'Hips'];

const PROFILES = {
  caio: { sensitivity: .92, patience: 2, tolerance: .30, name: 'Caio' },
  rafa: { sensitivity: 1.08, patience: 2, tolerance: .26, name: 'Rafa' },
  bia: { sensitivity: .86, patience: 3, tolerance: .35, name: 'Bia' },
  luiza: { sensitivity: 1.14, patience: 1, tolerance: .22, name: 'Luiza' },
  guest: { sensitivity: .78, patience: 3, tolerance: .34, name: 'Convidado' },
  staff: { sensitivity: .72, patience: 4, tolerance: .40, name: 'Equipe' }
};

export function handImpactKind(speed) {
  if (!Number.isFinite(speed) || speed < 1.15) return null;
  if (speed < 2.2) return 'tap';
  if (speed < 4.2) return 'push';
  if (speed < 6.8) return 'slap';
  return 'punch';
}

export function objectImpactKind(speed, mass) {
  const impulse = Math.max(0, speed) * Math.max(.01, mass);
  if (impulse < .35) return null;
  if (impulse < 1.1) return 'tap';
  if (impulse < 2.8) return 'push';
  if (impulse < 5.4) return 'slap';
  return 'punch';
}

function segmentSphere(a, b, centre, radius, out) {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const acx = centre.x - a.x, acy = centre.y - a.y, acz = centre.z - a.z;
  const denom = abx * abx + aby * aby + abz * abz;
  const t = denom > 1e-8 ? Math.max(0, Math.min(1,
    (acx * abx + acy * aby + acz * abz) / denom)) : 0;
  const x = a.x + abx * t, y = a.y + aby * t, z = a.z + abz * t;
  const dx = x - centre.x, dy = y - centre.y, dz = z - centre.z;
  if (dx * dx + dy * dy + dz * dz > radius * radius) return null;
  out.set(x, y, z);
  return t;
}

export function createNpcPhysicalSystem(THREE, {
  actors, date, props = [], profile = 'caio', onHaptic = () => {},
  onSocial = () => {}, viewerPosition = () => new THREE.Vector3(), audio = () => {}
}) {
  const colliders = [];
  const states = new Map();
  const handHistory = new Map();
  const eventQueue = [];
  const tempA = new THREE.Vector3();
  const tempB = new THREE.Vector3();
  const tempC = new THREE.Vector3();
  const tempQ = new THREE.Quaternion();
  const tempE = new THREE.Euler(0, 0, 0, 'YXZ');
  const zero = new THREE.Vector3();

  for (const [index, character] of actors.entries()) {
    if (!character?.actor || !character.bones) continue;
    const id = index === 0 ? (profile in PROFILES ? profile : 'caio') : 'guest';
    const actorProfile = PROFILES[id] ?? PROFILES.guest;
    const state = {
      character, actor: character.actor, bones: character.bones, profile: actorProfile,
      reactions: new Map(), emotion: 'neutral', emotionAge: 99, patience: actorProfile.patience,
      hits: 0, lastAt: -99, noticeUntil: -99, staggerX: 0, staggerZ: 0,
      staggerVX: 0, staggerVZ: 0, fall: null, fallCooldown: 0
    };
    states.set(character, state);
    for (const [key, definition] of Object.entries(PARTS)) {
      const bone = definition.bones.map(name => character.bones[name]).find(Boolean);
      if (!bone) continue;
      colliders.push({ actor: character, bone, key, radius: definition.radius,
        group: definition.group, side: definition.side ?? 'centre',
        centre: new THREE.Vector3(), last: new THREE.Vector3(), ready: false,
        lastHitAt: -99 });
    }
    for (const name of REACTION_BONES) {
      const bone = character.bones[name];
      if (!bone) continue;
      state.reactions.set(bone, { bone, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, base: new THREE.Quaternion() });
    }
  }

  function sync(dt) {
    for (const collider of colliders) {
      if (!collider.actor.actor.visible) continue;
      collider.bone.getWorldPosition(collider.centre);
      if (!collider.ready) { collider.last.copy(collider.centre); collider.ready = true; }
      collider.last.copy(collider.centre);
    }
  }

  function nearestCollider(point, radius = 0) {
    let best = null, bestDistance = Infinity;
    for (const collider of colliders) {
      if (!collider.actor.actor.visible) continue;
      const distance = collider.centre.distanceToSquared(point);
      const limit = (collider.radius + radius) ** 2;
      if (distance <= limit && distance < bestDistance) {
        best = collider; bestDistance = distance;
      }
    }
    return best;
  }

  function impact(actor, collider, point, direction, kind, intensity, source = 'object', hand = null) {
    const state = states.get(actor);
    if (!state) return null;
    const now = performance.now() / 1000;
    if (now - collider.lastHitAt < .13) return null;
    collider.lastHitAt = now;
    const power = Math.max(.05, Math.min(2.2, intensity));
    const local = tempA.copy(direction).applyQuaternion(
      actor.actor.getWorldQuaternion(tempQ).invert()).normalize();
    const sign = Math.sign(local.x) || 1;
    state.hits++;
    state.lastAt = now;
    state.patience = Math.max(0, state.patience - power * .12);
    state.emotion = power > 1.15 ? 'angry' : power > .55 ? 'annoyed' : 'surprised';
    state.emotionAge = 0;
    state.noticeUntil = now + 1.8;

    const group = collider.group;
    if (group === 'head') {
      add(state, 'Head', local.z * power * .52, local.y * power * .72, -local.x * power * .42);
      add(state, 'Chest', local.z * power * .18, local.y * power * .20, -local.x * power * .14);
    } else if (group === 'torso' || group === 'pelvis') {
      add(state, 'Chest', local.z * power * .38, 0, -local.x * power * .30);
      add(state, 'Abdomen', local.z * power * .24, 0, -local.x * power * .18);
      if (group === 'pelvis') {
        state.staggerVX += local.x * power * .34;
        state.staggerVZ += local.z * power * .34;
      }
    } else if (group === 'arm' || group === 'hand') {
      const bone = collider.side === 'left' ? 'UpperArmL' : 'UpperArmR';
      add(state, bone, local.z * power * .65, local.y * power * .32, -local.x * power * .65);
      add(state, collider.side === 'left' ? 'LowerArmL' : 'LowerArmR',
        local.z * power * .30, 0, -local.x * power * .30);
    } else if (group === 'leg') {
      state.staggerVX += local.x * power * .26;
      state.staggerVZ += local.z * power * .26;
    }

    for (const other of actors) {
      if (other === actor || !other.actor.visible) continue;
      if (other.actor.position.distanceToSquared(actor.actor.position) > 3.2) continue;
      const otherState = states.get(other);
      if (!otherState) continue;
      add(otherState, 'Head', 0, (other.actor.position.x < actor.actor.position.x ? -1 : 1) * .24 * power, 0);
      otherState.emotion = 'surprised';
      otherState.emotionAge = 0;
    }

    if (hand) onHaptic(hand.replace(/^controller-|^hand-/, ''), Math.min(1, power));
    audio('impact', point, { intensity: power, kind });
    eventQueue.push({ actor, part: collider.key, group, point: point.clone(),
      direction: direction.clone(), kind, intensity: power, source });
    if ((kind === 'punch' && power >= 1.2) || (kind === 'slap' && power >= 1.9)) {
      if (!state.fall && now >= state.fallCooldown) {
        state.fall = { age: 0, dirX: local.x, dirZ: local.z, power };
        state.fallCooldown = now + 3.8;
        add(state, 'UpperArmL', 0, 0, -power * .55);
        add(state, 'UpperArmR', 0, 0, power * .55);
        add(state, 'UpperLegL', 0, 0, -power * .30);
        add(state, 'UpperLegR', 0, 0, power * .30);
      }
    }
    if (actor === date) onSocial(kind === 'punch' || kind === 'slap' ? 'impact_hard' : 'impact_light',
      Math.min(9, 1 + power * 3), sign);
    return { actor, part: collider.key, group, kind, intensity: power };
  }

  function add(state, name, x, y, z) {
    const bone = state.bones[name];
    if (!bone) return;
    const reaction = state.reactions.get(bone);
    if (!reaction) return;
    reaction.vx += x; reaction.vy += y; reaction.vz += z;
  }

  function handContact(id, point, dt) {
    if (!point) { handHistory.delete(id); return null; }
    const now = performance.now() / 1000;
    const previous = handHistory.get(id);
    handHistory.set(id, { point: point.clone(), at: now });
    if (!previous || now - previous.at > .28) return null;
    const travel = point.clone().sub(previous.point);
    const speed = travel.length() / Math.max(.008, Math.min(.1, dt || now - previous.at));
    if (speed > 10 || speed < .35) return null;
    const kind = handImpactKind(speed);
    if (!kind) return null;
    const radius = .055;
    let hit = null;
    for (const collider of colliders) {
      if (!collider.actor.actor.visible) continue;
      const at = segmentSphere(previous.point, point, collider.centre, collider.radius + radius, tempB);
      if (at == null) continue;
      const distance = previous.point.distanceTo(collider.centre);
      if (!hit || at < hit.at) hit = { collider, at, point: tempC.copy(tempB) };
    }
    if (!hit) return null;
    const direction = travel.lengthSq() > 1e-8 ? travel.normalize() : tempA.copy(point).sub(hit.collider.centre).normalize();
    return impact(hit.collider.actor, hit.collider, hit.point, direction, kind,
      Math.min(2, speed * .17 + .1), 'hand', id);
  }

  function objectImpact(prop, speed, point) {
    if (!prop || prop.owner || prop.broken || prop.cloth) return null;
    const kind = objectImpactKind(speed, prop.body?.mass ?? .2);
    if (!kind) return null;
    const at = point ?? tempA.copy(prop.body.position);
    const collider = nearestCollider(at, Math.max(...(prop.size ?? [.08])) * .5);
    if (!collider) return null;
    const direction = tempA.copy(prop.body.velocity);
    if (direction.lengthSq() < 1e-6) direction.set(0, -1, 0);
    return impact(collider.actor, collider, at, direction.normalize(), kind,
      Math.min(2.2, (prop.body.mass ?? .2) * speed * .45 + .08), 'object');
  }

  function scanObjects(dt) {
    for (const prop of props) {
      if (!prop?.body || prop.owner || prop.broken || prop.cloth) continue;
      const velocity = prop.body.velocity;
      const speed = velocity.length();
      if (speed < .9) continue;
      const radius = Math.max(...(prop.size ?? [.08])) * .5;
      tempA.copy(prop.body.position).addScaledVector(velocity, -Math.max(dt, .008));
      tempB.copy(prop.body.position);
      let hit = null;
      for (const collider of colliders) {
        if (!collider.actor.actor.visible) continue;
        const at = segmentSphere(tempA, tempB, collider.centre, collider.radius + radius, tempC);
        if (at == null) continue;
        if (!hit || at < hit.at) hit = { collider, at, point: tempC.clone() };
      }
      if (hit) objectImpact(prop, speed, hit.point);
    }
  }

  function updateReactions(dt) {
    const now = performance.now() / 1000;
    for (const state of states.values()) {
      if (state.fall) {
        state.fall.age += dt;
        const fallTime = .42, holdTime = .95, recoverTime = .9;
        const age = state.fall.age;
        let amount = 1;
        if (age < fallTime) amount = age / fallTime;
        else if (age < fallTime + holdTime) amount = 1;
        else if (age < fallTime + holdTime + recoverTime)
          amount = 1 - (age - fallTime - holdTime) / recoverTime;
        else {
          amount = 0;
          state.fall = null;
          state.actor.rotation.x = 0;
          state.actor.rotation.z = 0;
          state.actor.position.y = 0;
        }
        if (state.fall) {
          const eased = amount * amount * (3 - 2 * amount);
          state.actor.rotation.x = state.fall.dirZ * 1.15 * eased;
          state.actor.rotation.z = -state.fall.dirX * 1.15 * eased;
          state.actor.position.y = -.46 * eased;
        }
      }
      state.emotionAge += dt;
      if (state.emotionAge < 1.2 && state.emotion !== 'neutral') {
        state.character.animation.gesture('startle', state.emotionAge,
          state.emotion === 'angry' ? .9 : .55, state.emotion === 'angry' ? 1 : 0);
      }
      for (const reaction of state.reactions.values()) {
        reaction.vx += (-38 * reaction.x - 8.2 * reaction.vx) * dt;
        reaction.vy += (-38 * reaction.y - 8.2 * reaction.vy) * dt;
        reaction.vz += (-38 * reaction.z - 8.2 * reaction.vz) * dt;
        reaction.x = Math.max(-.7, Math.min(.7, reaction.x + reaction.vx * dt));
        reaction.y = Math.max(-.8, Math.min(.8, reaction.y + reaction.vy * dt));
        reaction.z = Math.max(-.7, Math.min(.7, reaction.z + reaction.vz * dt));
        if (Math.abs(reaction.x) + Math.abs(reaction.y) + Math.abs(reaction.z) < .0004) {
          reaction.x = reaction.y = reaction.z = 0;
          reaction.vx = reaction.vy = reaction.vz = 0;
          continue;
        }
        reaction.base.copy(reaction.bone.quaternion);
        tempE.set(reaction.x, reaction.y, reaction.z, 'YXZ');
        reaction.bone.quaternion.copy(reaction.base).multiply(tempQ.setFromEuler(tempE));
      }
      const spring = 28;
      state.staggerVX += (-spring * state.staggerX - 9 * state.staggerVX) * dt;
      state.staggerVZ += (-spring * state.staggerZ - 9 * state.staggerVZ) * dt;
      state.staggerX = Math.max(-.16, Math.min(.16, state.staggerX + state.staggerVX * dt));
      state.staggerZ = Math.max(-.16, Math.min(.16, state.staggerZ + state.staggerVZ * dt));
      if (Math.abs(state.staggerX) + Math.abs(state.staggerZ) > .001)
        state.actor.position.add(tempA.set(state.staggerX, 0, state.staggerZ));
      if (state.emotionAge > 2.4) state.emotion = 'neutral';
    }
  }

  function tick(dt) {
    sync(dt);
    scanObjects(dt);
    updateReactions(dt);
  }

  return {
    tick, handContact, objectImpact,
    get events() { return eventQueue; },
    get colliders() { return colliders; },
    dispose() {
      eventQueue.length = 0;
      handHistory.clear();
    }
  };
}
