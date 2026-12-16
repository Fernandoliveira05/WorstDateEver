import { addBedroomProps } from './bedroom-props.js';
import { buildCandyShop } from './corridor-candy-shop.js';
import { buildCorridorShell } from './corridor-shell.js';
import { CORRIDOR, corridorContains, atCandyMachine } from './corridor-layout.js';
import { buildCorridorCreature, loadCorridorMonster } from './corridor-creature-model.js';
import { buildNightstandAccessories } from './bedroom-nightstand.js';
import { creatureMotion } from './corridor-creature.mjs';
import { crossesButtonFace } from './scene-objects.js';
import { bedroomTextures } from './bedroom-style.js';
import { buildSlidingWindow } from './bedroom-window-sliding.js';

// The old corridor lives behind the old south door. Rotate it 180° about Y
// and move its doorway to the new north entrance door (Porta) opening.
const CORRIDOR_T = { x: 0.0535, z: 0.84 };
const corridorMatrix = () => {
  const m = new THREE.Matrix4().makeRotationY(Math.PI);
  m.setPosition(CORRIDOR_T.x, 0, CORRIDOR_T.z);
  return m;
};
// A local corridor-layout point in new room world coordinates.
const corridorWorld = ([x, y, z]) => [CORRIDOR_T.x - x, y, CORRIDOR_T.z - z];
const worldToCorridor = point => ({ x: CORRIDOR_T.x - point.x, z: CORRIDOR_T.z - point.z });

export function upgradeBedroom(THREE, root, original, node, imported = {}) {
  const group = new THREE.Group();
  group.name = 'Ventilador, quadros e corredor';
  root.add(group);

  const standard = (color, roughness = .7, metalness = 0) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness });
  const basic = color => new THREE.MeshBasicMaterial({ color, toneMapped: false });
  function shape(parent, geometry, material, position) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.fromArray(position);
    mesh.castShadow = !material.isMeshBasicMaterial;
    mesh.receiveShadow = true;
    mesh.layers.enable(27);
    parent.add(mesh);
    return mesh;
  }
  const box = (parent, size, position, material) => shape(parent, new THREE.BoxGeometry(...size), material, position);
  const brass = standard(0xa97f43, .39, .55);
  const walnut = standard(0x805333);
  const { wood: woodTexture, weave: fabricTexture } = bedroomTextures(root);
  const black = standard(0x40313c);

  const data = { ...original,
    colliders: original.colliders.filter(({ position: [x, y, z] }) =>
      !(Math.abs(x - .44) < .004 && z > -1.66 && z < -1.50 && y > .93 && y < 1.01) &&
      !(Math.abs(x + 1.55) < .01 && z > 4.3 && z < 4.4 && y > 1) &&
      !(Math.abs(x + 1.55) < .01 && Math.abs(z - 3.87) < .01 && y < 0)),
    props: original.props.map(prop => prop.id === original.phone.id ? { ...prop, isKinematic: false } : prop),
    lights: original.lights.filter(light => !['Abajur', 'Luz do corredor'].includes(light.name))
  };

  // The original bedroom phone stays the interactable phone, placed on the
  // new nightstand where the new model's Celular was.
  const phone = node(data.phone.id);
  const phonePosition = [.30, .676, 2.21];
  phone.position.copy(phone.parent.worldToLocal(new THREE.Vector3(...phonePosition)));
  // Screen up, its top toward the south wall: the menu reads upright from the
  // room, and the opening's phone shots (which approach from the screen's
  // bottom edge, bedroom-anchors.mjs) come in from the room, not the wall.
  phone.quaternion.setFromEuler(new THREE.Euler(Math.PI / 2, Math.PI, Math.PI, 'YXZ'));
  phone.updateMatrixWorld(true);
  // The bird lands outside the west half of the window and hops in through it
  // (the opening camera follows): the window slides, with its west half open.
  const slidingWindow = buildSlidingWindow(THREE, node);
  const glow = new THREE.PointLight(0xefbaf6, .09, .40, 2);
  glow.position.set(0, 0, -.036);
  phone.add(glow);

  // Bedside accessories: bind the new Abajur + Despertador nodes.
  const bedside = buildNightstandAccessories(THREE, group,
    { shape, box, cylinder: (p, r, h, pos, mat) => shape(p, new THREE.CylinderGeometry(r, r, h, 20), mat, pos),
      standard, brass, woodTexture, fabricTexture },
    { lamp: node('Abajur'), clock: node('bedside-clock') });
  // Round 2: the bedside lamp starts lit (warm practical pool); the switch
  // still toggles it as before.
  if (bedside?.toggleLamp && bedside.lampLightOff !== false) {
    const lampNode = node('Abajur');
    let alreadyLit = false;
    lampNode?.traverse(child => { if (child.isPointLight && child.visible) alreadyLit = true; });
    if (!alreadyLit) bedside.toggleLamp();
  }
  if (!data.props.some(prop => prop.id === bedside.clock.name)) {
    data.props.push({ id: bedside.clock.name, name: 'Despertador', shapes: bedside.clockShapes });
  }
  for (const lampShape of bedside.lampShapes) {
    data.colliders.push({
      profileId: 'bedside-lamp-static',
      position: bedside.lampPosition,
      rotation: [0, 0, 0, 1],
      shape: lampShape
    });
  }

  const additions = addBedroomProps(THREE, group, data, {
    fabricTexture, woodTexture, headphones: imported['bedroom-headphones'], node
  });

  // Ceiling fan: the new model ships its blades already centred on the hub.
  const rotor = node('Ventilador_Pas');
  if (rotor) {
    rotor.parent?.remove(rotor);
    group.add(rotor);
  }
  let running = true, speed = 0;

  const corridor = new THREE.Group();
  corridor.name = 'Corredor';
  // Place the corridor with the group transform instead of baking it into
  // every child: mechanisms (locked corridor doors) and the physics/grip
  // poses created during the build read world transforms from the parent
  // chain, and their sync step writes local coordinates back.
  corridor.position.set(CORRIDOR_T.x, 0, CORRIDOR_T.z);
  corridor.rotation.y = Math.PI;
  group.add(corridor);

  const shopLightStrength = { value: 1 };
  const [hallPos, coldPos, entrancePos] = [[-10.85, 1.14, 5.04], [-2.93, 1.93, 5.04], [-1.55, 1.72, 4.78]]
    .map(corridorWorld);
  function interior(color, roughness = 1) {
    const material = basic(color);
    material.customProgramCacheKey = () => 'wde-corridor:' + roughness;
    material.onBeforeCompile = shader => {
      shader.uniforms.wdeShopLight = shopLightStrength;
      shader.vertexShader = 'varying vec3 wdeLocation;\n' + shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\nwdeLocation = (modelMatrix * vec4(transformed, 1.)).xyz;');
      shader.fragmentShader = 'uniform float wdeShopLight; varying vec3 wdeLocation;\n' + shader.fragmentShader.replace('#include <color_fragment>', `
        #include <color_fragment>
        vec3 p = wdeLocation;
        float falloff = exp(-length((p - vec3(${hallPos.map(v => v.toFixed(4)).join(',')})) * vec3(.32, .82, 1.42)) * 1.15);
        float cold = exp(-length((p - vec3(${coldPos.map(v => v.toFixed(4)).join(',')})) * vec3(1.1, 1.05, 1.4)) * 1.42);
        float entrance = exp(-length((p - vec3(${entrancePos.map(v => v.toFixed(4)).join(',')})) * vec3(1.0, .60, .60)) * .9);
        float grain = fract(sin(dot(floor(p * 128.), vec3(17.53, 95.17, 71.29))) * 43758.54);
        float stain = sin(p.x * 13. + sin(p.z * 28.)) * sin(p.y * 2.7 + p.z * 9.);
        vec3 shade = vec3(.037,.039,.051) + wdeShopLight * falloff * vec3(.98,.49,.19)
          + cold * vec3(.10,.17,.19) + entrance * vec3(.62,.48,.38);
        float wear = ${roughness.toFixed(2)};
        diffuseColor.rgb *= mix(vec3(1.), shade * (1. + wear * (grain * .19 + stain * .27)), wear);
      `);
    };
    return material;
  }

  const shell = buildCorridorShell(THREE, corridor, data, { box, shape });
  // Slightly lift the corridor's ambient so the relocated entrance/back wall
  // reads through the new doorway at night (the lamps still carry the pools).
  const corridorAmbient = new THREE.Color(0x36414e).convertSRGBToLinear();
  for (const material of Object.values(shell.materials)) {
    if (material?.uniforms?.uAmbient?.value?.copy) material.uniforms.uAmbient.value.copy(corridorAmbient);
  }
  const shop = buildCandyShop(THREE, corridor, data, CORRIDOR.shopAt,
    { box, shape, interior, materials: shell.materials });
  const lockedHandles = shell.lockedHandles;
  // old jamb cover (transformed with the corridor below)
  box(corridor, [.20, 2.73, 1.11], [-2.075, 1.365, 3.885], shell.materials.brick);

  const creature = new THREE.Group();
  creature.name = 'Figura na curva';
  creature.position.set(CORRIDOR.x, .002, 4.67);
  creature.rotation.y = Math.PI + .045;
  creature.visible = false;
  corridor.add(creature);
  const reveal = { value: 0 }, lean = { value: 0 }, turn = { value: 0 }, breathing = { value: 0 };
  function creatureSkin(color, roughness) {
    const material = interior(color, roughness);
    material.transparent = true;
    material.depthWrite = false;
    const lightCreature = material.onBeforeCompile;
    material.customProgramCacheKey = () => 'wde-corridor-creature:' + roughness;
    material.onBeforeCompile = shader => {
      lightCreature(shader);
      Object.assign(shader.uniforms, { creatureReveal: reveal, creatureLean: lean, creatureTurn: turn,
        creatureBreath: breathing });
      shader.vertexShader = 'uniform float creatureLean, creatureTurn, creatureBreath;\n' +
        shader.vertexShader.replace('#include <begin_vertex>', `
          #include <begin_vertex>
          float torso = smoothstep(.58, 1.62, position.y);
          float neck = smoothstep(1.54, 2.04, position.y);
          float yaw = creatureTurn * (.09 * torso + .08 * neck);
          float c = cos(yaw), s = sin(yaw);
          transformed.xz = mat2(c, -s, s, c) * transformed.xz;
          transformed.x -= torso * creatureLean * .21;
          transformed.z += torso * creatureLean * .042 + neck * creatureTurn * .029;
          transformed.y += torso * creatureBreath * .009 - neck * creatureLean * .038;
        `);
      shader.fragmentShader = 'uniform float creatureReveal;\n' +
        shader.fragmentShader.replace('#include <alphatest_fragment>', `
          diffuseColor.a *= creatureReveal * .89;
          #include <alphatest_fragment>
        `);
    };
    return material;
  }
  const fallback = new THREE.Group();
  fallback.name = 'Fallback da figura';
  creature.add(fallback);
  buildCorridorCreature(THREE, fallback, creatureSkin);
  let monster = null;
  let flicker = 0;
  loadCorridorMonster(THREE).then(asset => {
    if (!asset) return;
    monster = asset;
    fallback.visible = false;
    creature.add(asset.model);
    asset.model.visible = false;
    asset.face.visible = false;
  });

  // The corridor carries its placement as a parent transform; its shell
  // shader works in world space, so lamp uniforms are transformed once here.
  // The shell's colliders are stored in old local coordinates; the candy
  // machine computed its collider through localToWorld already (world).
  {
    corridor.updateMatrixWorld(true);
    const M = corridorMatrix();
    const seen = new Set();
    for (const material of Object.values(shell.materials)) {
      const positions = material?.uniforms?.uLampPos?.value;
      if (!Array.isArray(positions)) continue;
      for (const p of positions) {
        if (seen.has(p)) continue;
        seen.add(p);
        p.applyMatrix4(M);
      }
    }
    for (const collider of data.colliders) {
      if (collider.profileId !== 'corridor-structure') continue;
      const [x, y, z] = collider.position;
      collider.position = corridorWorld([x, y, z]);
    }
  }
  const creatureWorld = new THREE.Vector3(...corridorWorld([CORRIDOR.x, .002, 4.67]));
  const creatureSight = new THREE.Vector3(creatureWorld.x, 2.05, creatureWorld.z);
  let scareAt = null;
  let queuedUntil = null;
  let cuePlayed = false;

  function scare(elapsed, always = false) {
    if (!always && Math.random() >= .25) return false;
    queuedUntil = elapsed + 4;
    return true;
  }

  // --- new model wall art as swingable/breakable pictures -------------------
  const pictures = [];
  ['picture-1', 'picture-2', 'picture-3', 'picture-4', 'picture-5'].forEach((id, index) => {
    const frameNode = node(id);
    if (!frameNode) return;
    frameNode.updateWorldMatrix(true, true);
    const worldBox = new THREE.Box3().setFromObject(frameNode);
    const center = worldBox.getCenter(new THREE.Vector3());
    const size = worldBox.getSize(new THREE.Vector3());
    const normal = center.z > 2.1 ? new THREE.Vector3(0, 0, -1)
      : center.z < -2.1 ? new THREE.Vector3(0, 0, 1)
      : center.x > 2.1 ? new THREE.Vector3(-1, 0, 0)
      : center.x < -2.1 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, -1);
    const horizontal = Math.abs(normal.z) > .5 ? size.x : size.z;
    const item = {
      id, frame: frameNode, profileId: id, normal,
      w: horizontal, h: size.y, depth: Math.max(.02, Math.min(size.x, size.z, size.y)),
      baseQuaternion: frameNode.quaternion.clone(),
      axis: new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), normal).normalize(),
      swingAngle: 0, swingVelocity: 0, detached: false
    };
    frameNode.traverse(mesh => {
      if (!mesh.isMesh) return;
      mesh.userData.frame = item;
    });
    pictures.push(item);
  });

  function strike(from, to, seconds, drop, radius = 0) {
    for (const item of pictures) {
      if (item.detached) continue;
      const frame = item.frame;
      frame.updateWorldMatrix(true, false);
      const center = new THREE.Vector3().setFromMatrixPosition(frame.matrixWorld);
      const n = item.normal;
      const before = from.clone().sub(center).dot(n);
      const after = to.clone().sub(center).dot(n);
      if (before <= .001 || after >= 0) continue;
      const contact = from.clone().lerp(to, before / (before - after)).sub(center);
      const right = new THREE.Vector3().crossVectors(n, new THREE.Vector3(0, 1, 0)).normalize();
      const rx = contact.dot(right);
      if (Math.abs(rx) > item.w / 2 + radius * .42 ||
          Math.abs(contact.y) > item.h / 2 + radius * .42) continue;
      const velocity = to.clone().sub(from).multiplyScalar(1 / Math.max(.012, seconds));
      const force = (before - after) / Math.max(.012, seconds);
      if (force > 2.55) {
        item.detached = true;
        drop(item, velocity.clampLength(0, 3));
      } else if (force > .14) item.swingVelocity += Math.sign(rx || .01) * Math.min(3.6, force * 1.6);
      return true;
    }
    return false;
  }

  return {
    setCorridorAvailable(enabled) {
      corridor.visible = enabled;
      if (!enabled) {
        queuedUntil = scareAt = null;
        creature.visible = false;
      }
    },
    setReducedEffects(reduced) {
      shop.setReduced(reduced);
      shell.setReduced(reduced);
      shopLightStrength.value = reduced ? .50 : 1;
    },
    setFlicker(level) {
      flicker = THREE.MathUtils.clamp(Number(level) || 0, 0, 1);
    },
    data, strike, scare, bedside, additions, shop, lockedHandles,
    corridorEvents: shell.events,
    corridorMechanisms: shell.mechanisms,
    touchLockedDoor(from, to) {
      if (!corridor.visible) return null;
      return lockedHandles.find(handle => crossesButtonFace(handle, from, to, handle.userData.lockedDoorSide));
    },
    nearestLockedKnob(point, radius = .115) {
      if (!corridor.visible) return null;
      let best = null, bestDistance = radius * radius;
      for (const handle of lockedHandles) {
        const distance = handle.getWorldPosition(new THREE.Vector3()).distanceToSquared(point);
        if (distance < bestDistance) { bestDistance = distance; best = handle; }
      }
      return best;
    },
    objects: [[bedside.clock.name, bedside.clock], ...additions.objects, ...shop.objects],
    frames: pictures.flatMap(item => {
      const list = [];
      item.frame.traverse(mesh => { if (mesh.isMesh) list.push(mesh); });
      return list;
    }),
    toggleFan() { running = !running; return running; },
    corridorContains(point) { return corridorContains(worldToCorridor(point)); },
    atCandyMachine(point) { return atCandyMachine(worldToCorridor(point)); },
    get lampLevel() { return shell.lampLevel; },
    tick(delta, elapsed, phoneIdle, player, doorBlocks) {
      bedside.tick(elapsed);
      additions.tick(delta, elapsed);
      shell.tick(delta, elapsed);
      flicker = THREE.MathUtils.clamp(shell.lampLevel ?? 1, 0, 1);
      shop.tick(elapsed);
      let cue = false;
      if (queuedUntil !== null) {
        if (player) creatureSight.y = player.y;
        if (elapsed > queuedUntil) queuedUntil = null;
        else if (!doorBlocks || (player && !doorBlocks(player, creatureSight))) {
          scareAt = elapsed;
          cuePlayed = false;
          queuedUntil = null;
        }
      }
      if (scareAt !== null) {
        const age = elapsed - scareAt;
        const motion = creatureMotion(age);
        creature.visible = motion.presence > .007;
        if (player && !motion.finished) {
          const toward = player.clone().sub(creatureWorld);
          if (!monster) creature.scale.setScalar(THREE.MathUtils.clamp(toward.y / 1.92, .28, 1.28));
          else creature.scale.setScalar(1);
          if (Math.hypot(toward.x, toward.z) > .07)
            creature.rotation.y = Math.atan2(toward.x, toward.z) - Math.PI;
        }
        reveal.value = motion.presence;
        lean.value = motion.lean;
        turn.value = motion.turn;
        breathing.value = motion.breathing;
        if (monster) {
          const dark = 1 - THREE.MathUtils.clamp(flicker, 0, 1);
          const body = motion.presence * (.08 + .92 * dark);
          for (const material of monster.materials) material.opacity = body;
          monster.face.material.opacity = motion.presence * (.55 + .45 * dark);
          monster.model.visible = true;
          monster.face.visible = true;
          monster.update(delta);
          monster.model.rotation.x = -motion.lean * .22;
          monster.model.rotation.y = motion.turn * .10;
          monster.model.position.y = monster.baseY + motion.breathing * .012;
          fallback.visible = false;
        } else {
          fallback.visible = true;
        }
        if (motion.striking && !cuePlayed) {
          cuePlayed = true;
          cue = true;
        }
        if (motion.finished) scareAt = null;
      }
      speed = THREE.MathUtils.damp(speed, running ? 11 : 0, 1.5, delta);
      if (rotor) rotor.rotation.y += speed * delta;
      glow.intensity = phoneIdle ? .055 + .034 * (1 + Math.sin(elapsed * 2.65)) : 0;
      const axis = new THREE.Vector3();
      const q = new THREE.Quaternion();
      for (const item of pictures) {
        if (item.detached) continue;
        item.swingVelocity += (-item.swingAngle * 15 - item.swingVelocity * 1.8) * delta;
        item.swingAngle += item.swingVelocity * delta;
        item.swingAngle = THREE.MathUtils.clamp(item.swingAngle, -.6, .6);
        if (Math.abs(item.swingAngle) < 1e-4 && Math.abs(item.swingVelocity) < 1e-4) {
          item.swingAngle = item.swingVelocity = 0;
          item.frame.quaternion.copy(item.baseQuaternion);
          continue;
        }
        axis.copy(item.axis);
        q.setFromAxisAngle(axis, item.swingAngle);
        item.frame.quaternion.copy(item.baseQuaternion).premultiply(q);
      }
      return cue;
    }
  };
}
