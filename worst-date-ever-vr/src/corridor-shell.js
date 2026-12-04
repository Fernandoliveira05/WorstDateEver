// Basement corridor shell: brick walls, wet concrete floor, low ceiling,
// pipes, caged lamps and heavy locked doors.
//
// The shell uses one small analytic lighting shader instead of several real
// lights. Two low-cost PointLights (near lamp and middle lamp) still light the
// player's hands, props and the candy machine, while every static surface is
// shaded by the same three lamp "pools" and faded to black with distance.

import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as CANNON from 'cannon-es';
import { createInteractionEvents } from './interaction/events.mjs';
import { createSceneMechanismSystem, doorDescriptor } from './interaction/scene-mechanisms.mjs';
import { sceneProfile } from './interaction/scene-coverage.mjs';
import {
  CORRIDOR, STRUCTURE, DOORS, LAMPS, LAMP_PARTS, PIPES, CONDUIT, BASEBOARDS,
  SIGNS, DECALS, PUDDLES, DEBRIS, DRAIN, DOOR_GEOMETRY,
  doorFrameBoxes, doorLeafBoxes, doorKnobParts, doorLeafOrigin,
  wallFace, inward
} from './corridor-layout.js';

const SHOP_AT = CORRIDOR.shopAt;

function textureSet(THREE) {
  const base = import.meta.env?.BASE_URL ?? '/';
  const loader = typeof document === 'undefined' ? null : new THREE.TextureLoader();
  function load(file, srgb = false) {
    if (!loader) return null;
    const texture = loader.load(`${base}assets/bedroom/corridor/${file}`);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    if (srgb) texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    return texture;
  }
  const make = name => ({
    albedo: load(`${name}-albedo.webp`, true),
    normal: load(`${name}-normal.webp`),
    roughness: load(`${name}-roughness.webp`)
  });
  return {
    brick: make('brick'),
    concrete: make('concrete'),
    green: make('green-metal'),
    rust: make('rust-metal')
  };
}

const SHELL_VERTEX = `
  varying vec3 vWorldPosition;
  varying vec3 vWorldNormal;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorldPosition = world.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const SHELL_FRAGMENT = `
  uniform sampler2D uMap;
  uniform sampler2D uNormalMap;
  uniform sampler2D uRoughMap;
  uniform vec3 uTint;
  uniform vec3 uAmbient;
  uniform vec3 uLampPos[3];
  uniform vec3 uLampColor[3];
  uniform float uLampLevel[3];
  uniform float uTile;
  uniform float uWet;
  uniform float uNormalScale;
  uniform float uRoughScale;
  uniform float uFogDensity;
  varying vec3 vWorldPosition;
  varying vec3 vWorldNormal;

  vec2 projectUv(vec3 n) {
    vec3 a = abs(n);
    if (a.y > a.x && a.y > a.z) return vWorldPosition.xz;
    if (a.x > a.z) return vWorldPosition.zy;
    return vWorldPosition.xy;
  }

  void main() {
    vec3 geoNormal = normalize(vWorldNormal);
    vec2 uv = projectUv(geoNormal) * uTile;
    vec3 albedo = texture2D(uMap, uv).rgb * uTint;

    vec3 nm = texture2D(uNormalMap, uv).xyz * 2.0 - 1.0;
    nm.xy *= uNormalScale;
    vec2 duv1 = dFdx(uv);
    vec2 duv2 = dFdy(uv);
    vec3 dp1 = dFdx(vWorldPosition);
    vec3 dp2 = dFdy(vWorldPosition);
    vec3 dp2perp = cross(dp2, geoNormal);
    vec3 dp1perp = cross(geoNormal, dp1);
    vec3 tangent = dp2perp * duv1.x + dp1perp * duv2.x;
    vec3 bitangent = dp2perp * duv1.y + dp1perp * duv2.y;
    float invmax = inversesqrt(max(dot(tangent, tangent), dot(bitangent, bitangent)));
    mat3 tbn = mat3(tangent * invmax, bitangent * invmax, geoNormal);
    vec3 normal = normalize(tbn * nm);

    float roughness = clamp(texture2D(uRoughMap, uv).g * uRoughScale, 0.0, 1.0);
    vec3 viewDir = normalize(cameraPosition - vWorldPosition);
    vec3 light = uAmbient;

    for (int i = 0; i < 3; i++) {
      vec3 delta = uLampPos[i] - vWorldPosition;
      float distance2 = max(dot(delta, delta), 0.0001);
      float attenuation = uLampLevel[i] / (1.0 + distance2 * 0.50);
      vec3 direction = delta * inversesqrt(distance2);
      float ndl = max(dot(normal, direction), 0.0);
      light += uLampColor[i] * attenuation * (0.16 + 0.84 * ndl) * 2.6;
      vec3 halfway = normalize(direction + viewDir);
      float specular = pow(max(dot(normal, halfway), 0.0), mix(120.0, 12.0, roughness));
      light += uLampColor[i] * specular * attenuation * uWet * 2.6;
    }

    vec3 color = albedo * light;
    float distance = length(vWorldPosition - cameraPosition);
    float fog = exp(-pow(max(0.0, distance - 1.3) * uFogDensity, 2.0));
    color *= fog;
    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function boxGeometry(THREE, size, position) {
  const geometry = new THREE.BoxGeometry(size[0], size[1], size[2]);
  geometry.translate(position[0], position[1], position[2]);
  return geometry;
}

function cylinderGeometry(THREE, radius, height, position, axis = 'y') {
  const geometry = new THREE.CylinderGeometry(radius, radius, height, 12, 1);
  if (axis === 'x') geometry.rotateZ(Math.PI / 2);
  if (axis === 'z') geometry.rotateX(Math.PI / 2);
  geometry.translate(position[0], position[1], position[2]);
  return geometry;
}

function mergedMesh(THREE, parent, geometries, material, name) {
  if (!geometries.length) return null;
  const geometry = mergeGeometries(geometries, false);
  for (const source of geometries) source.dispose();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.layers.enable(27);
  parent.add(mesh);
  return mesh;
}

function canvasTexture(THREE, width, height, draw) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'), width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function grimeTexture(THREE) {
  return canvasTexture(THREE, 256, 256, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    for (let i = 0; i < 34; i++) {
      const x = Math.random() * w;
      const y = Math.random() * h;
      const radius = 8 + Math.random() * 42;
      const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
      const alpha = .05 + Math.random() * .13;
      gradient.addColorStop(0, `rgba(6, 5, 4, ${alpha})`);
      gradient.addColorStop(1, 'rgba(6, 5, 4, 0)');
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

function puddleTexture(THREE) {
  return canvasTexture(THREE, 128, 128, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    const gradient = ctx.createRadialGradient(w / 2, h / 2, 4, w / 2, h / 2, w / 2);
    gradient.addColorStop(0, 'rgba(215, 232, 240, .82)');
    gradient.addColorStop(.55, 'rgba(80, 110, 125, .32)');
    gradient.addColorStop(1, 'rgba(10, 16, 20, 0)');
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
    ctx.fill();
  });
}

function signTexture(THREE, text, sub) {
  return canvasTexture(THREE, 512, 320, (ctx, w, h) => {
    ctx.fillStyle = '#2b2620';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#8b6a43';
    ctx.lineWidth = 10;
    ctx.strokeRect(10, 10, w - 20, h - 20);
    ctx.fillStyle = 'rgba(32, 27, 22, .9)';
    for (let i = 0; i < 16; i++) {
      ctx.beginPath();
      ctx.arc(Math.random() * w, Math.random() * h, 3 + Math.random() * 22, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.textAlign = 'center';
    ctx.fillStyle = '#c9a875';
    ctx.font = '900 76px system-ui';
    ctx.fillText(text, w / 2, 148, w - 50);
    ctx.fillStyle = '#9d825c';
    ctx.font = '600 36px system-ui';
    ctx.fillText(sub, w / 2, 216, w - 60);
    ctx.fillStyle = '#7e613f';
    ctx.font = '500 22px system-ui';
    ctx.fillText('MANUTENÇÃO', w / 2, 278, w - 80);
  });
}

export function buildCorridorShell(THREE, corridor, data, { box, shape } = {}) {
  const textures = textureSet(THREE);
  const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat);
  const flat = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1, THREE.RGBAFormat);
  white.needsUpdate = flat.needsUpdate = true;
  white.colorSpace = flat.colorSpace = THREE.NoColorSpace;

  const lampPositions = LAMPS.map(lamp => new THREE.Vector3(lamp.x, 2.225, lamp.z));
  const lampColors = LAMPS.map(() => new THREE.Color(0xc6d8e8).convertSRGBToLinear());
  const lampLevel = [1, 1, 1];
  const shared = {
    lampPos: { value: lampPositions },
    lampColor: { value: lampColors },
    lampLevel: { value: lampLevel },
    ambient: { value: new THREE.Color(0x1a222b).convertSRGBToLinear() }
  };

  const materialSpecs = {
    brick: { texture: textures.brick, tint: 0xd2b0a2, tile: .56, wet: .02, normal: .9, rough: 1 },
    floor: { texture: textures.concrete, tint: 0x9aa4ac, tile: .62, wet: 1.15, normal: .8, rough: .45 },
    ceiling: { texture: textures.concrete, tint: 0x8a908e, tile: .52, wet: 0, normal: .7, rough: 1 },
    trim: { texture: textures.concrete, tint: 0x6a625b, tile: 1.1, wet: .1, normal: .7, rough: .9 },
    concreteTrim: { texture: textures.concrete, tint: 0x8a827a, tile: .9, wet: .04, normal: .8, rough: 1 },
    green: { texture: textures.green, tint: 0xa8b8a0, tile: .92, wet: .08, normal: .9, rough: .85 },
    greenLeaf: { texture: textures.green, tint: 0x98a890, tile: .82, wet: .08, normal: .9, rough: .85 },
    greenPanel: { texture: textures.green, tint: 0xb8c4ae, tile: .75, wet: .12, normal: .9, rough: .8 },
    rustPanel: { texture: textures.rust, tint: 0xb08c72, tile: .8, wet: .1, normal: .9, rough: .85 },
    brass: { texture: textures.rust, tint: 0xf2d09a, tile: 1.5, wet: .35, normal: .8, rough: .5 },
    rust: { texture: textures.rust, tint: 0x9a7460, tile: .88, wet: .08, normal: .9, rough: .9 },
    iron: { texture: textures.rust, tint: 0xa89e90, tile: 1.35, wet: .22, normal: .8, rough: .72 },
    machineBody: { texture: textures.green, tint: 0x9aa89a, tile: .85, wet: .16, normal: .9, rough: .7 }
  };

  const materials = {};
  for (const [key, spec] of Object.entries(materialSpecs)) {
    const texture = spec.texture;
    materials[key] = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: texture?.albedo ?? white },
        uNormalMap: { value: texture?.normal ?? flat },
        uRoughMap: { value: texture?.roughness ?? white },
        uTint: { value: new THREE.Color(spec.tint).convertSRGBToLinear() },
        uAmbient: shared.ambient,
        uLampPos: shared.lampPos,
        uLampColor: shared.lampColor,
        uLampLevel: shared.lampLevel,
        uTile: { value: spec.tile },
        uWet: { value: spec.wet },
        uNormalScale: { value: spec.normal },
        uRoughScale: { value: spec.rough },
        uFogDensity: { value: .178 }
      },
      vertexShader: SHELL_VERTEX,
      fragmentShader: SHELL_FRAGMENT,
      side: THREE.FrontSide
    });
    materials[key].name = `corridor-${key}`;
  }
  materials.cellBacking = new THREE.MeshBasicMaterial({ color: 0x020304 });

  function pushCollider(part) {
    data.colliders.push({
      profileId: 'corridor-structure',
      position: [...part.position],
      rotation: [0, 0, 0, 1],
      shape: { size: [...part.size], position: [0, 0, 0], rotation: [0, 0, 0, 1],
        friction: .57, bounce: .035 }
    });
  }

  // Structural shell. Wall/floor/ceiling boxes only share edges; each box stops
  // exactly at the neighbouring inner face.
  const structureByKey = new Map();
  for (const part of STRUCTURE) {
    if (!structureByKey.has(part.key)) structureByKey.set(part.key, []);
    structureByKey.get(part.key).push(boxGeometry(THREE, part.size, part.position));
    pushCollider(part);
  }
  for (const [key, geometries] of structureByKey)
    mergedMesh(THREE, corridor, geometries, materials[key], `Corredor ${key}`);

  // Baseboards, conduit and junction boxes.
  const trimGeometries = BASEBOARDS.map(part => boxGeometry(THREE, part.size, part.position));
  mergedMesh(THREE, corridor, trimGeometries, materials.trim, 'Rodapés do corredor');
  const conduitGeometries = CONDUIT.map(part => boxGeometry(THREE, part.size, part.position));
  mergedMesh(THREE, corridor, conduitGeometries, materials.iron, 'Eletrodutos do corredor');

  // Ceiling pipes with simple hangers that touch the ceiling and stop just
  // above the pipe surface.
  const pipeGeometries = [];
  for (const pipe of PIPES) {
    pipeGeometries.push(cylinderGeometry(THREE, pipe.radius, pipe.length, pipe.position, 'x'));
    const step = 1.55;
    for (let x = CORRIDOR.endX + .75; x < CORRIDOR.entryX - .35; x += step) {
      const top = pipe.position[1] + pipe.radius + .001;
      const height = CORRIDOR.ceilingY - top;
      pipeGeometries.push(boxGeometry(THREE, [.024, height, .008],
        [x, top + height / 2, pipe.position[2] - pipe.radius - .006]));
    }
  }
  mergedMesh(THREE, corridor, pipeGeometries, materials.iron, 'Tubulações do teto');

  // Caged lamps. Metal parts merge into a single draw call; each bulb needs its
  // own material so the two flaky lamps can flicker independently.
  const cageGeometries = [];
  for (const part of LAMP_PARTS) {
    if (part.key !== 'iron') continue;
    const [w, h, d] = part.size;
    if (part.shape === 'cylinder') {
      cageGeometries.push(cylinderGeometry(THREE, w / 2, h, part.position));
    } else if (part.shape === 'torus') {
      const radius = (w - h) / 2;
      const geometry = new THREE.TorusGeometry(radius, h / 2, 4, 18);
      geometry.rotateX(Math.PI / 2);
      geometry.translate(...part.position);
      cageGeometries.push(geometry);
    } else if (part.shape === 'bars') {
      const radius = .095;
      for (let i = 0; i < 6; i++) {
        const angle = i / 6 * Math.PI * 2;
        cageGeometries.push(cylinderGeometry(THREE, .0045, h,
          [part.position[0] + Math.cos(angle) * radius, part.position[1],
            part.position[2] + Math.sin(angle) * radius]));
      }
    }
  }
  mergedMesh(THREE, corridor, cageGeometries, materials.iron, 'Lanternas do corredor');

  const bulbs = LAMPS.map((lamp, index) => {
    const material = new THREE.MeshBasicMaterial({ color: 0x9fb4c6, toneMapped: false });
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(.045, 12, 8), material);
    bulb.position.set(lamp.x, 2.225, lamp.z);
    bulb.name = `Lâmpada do corredor ${index + 1}`;
    bulb.layers.enable(27);
    corridor.add(bulb);
    const glowMaterial = new THREE.MeshBasicMaterial({
      color: 0xaec9de, transparent: true, opacity: .05, depthWrite: false,
      blending: THREE.AdditiveBlending, toneMapped: false
    });
    const glow = new THREE.Mesh(new THREE.SphereGeometry(.095, 10, 7), glowMaterial);
    glow.position.copy(bulb.position);
    glow.layers.enable(27);
    corridor.add(glow);
    return { bulb, glow, material, glowMaterial };
  });

  const lampLights = LAMPS.map((lamp, index) => {
    if (!lamp.realIntensity) return null;
    const light = new THREE.PointLight(0xc6d8e8, lamp.realIntensity, 7.2, 2);
    light.position.set(lamp.x, 2.23, lamp.z);
    light.castShadow = false;
    light.layers.enable(27);
    corridor.add(light);
    return { light, base: lamp.realIntensity, index };
  }).filter(Boolean);

  // Heavy locked doors ------------------------------------------------------
  // Each leaf is a real dynamic hinge body in a local cannon world. The story
  // keeps the doors locked, so `locked` makes them solid and push-resistant;
  // the mechanism still publishes handle/latch events and can be unlocked by a
  // future script without rebuilding the doors.
  const doorWorld = new CANNON.World({ gravity: new CANNON.Vec3(0, 0, 0) });
  const doorEvents = createInteractionEvents();
  const doorMechanisms = createSceneMechanismSystem({ world: doorWorld, events: doorEvents });
  const corridorDoorJoint = sceneProfile('corridor-door')?.modules.MechanicalJoint ?? {
    type: 'hinge', role: 'door', axis: [0, 1, 0], limitsDeg: [-100, 0],
    damping: .24, friction: .1, spring: .08, latch: 'knob'
  };
  const corridorHandleJoint = sceneProfile('corridor-door-handle')?.modules.MechanicalJoint;
  const frameGeometries = new Map();
  const doorStates = [];
  const lockedHandles = [];

  for (const door of DOORS) {
    for (const part of doorFrameBoxes(door)) {
      if (!frameGeometries.has(part.key)) frameGeometries.set(part.key, []);
      frameGeometries.get(part.key).push(boxGeometry(THREE, part.size, part.position));
    }

    const origin = doorLeafOrigin(door);
    const leaf = new THREE.Group();
    leaf.name = door.kind === 'cell' ? 'Porta de cela' : 'Porta do corredor';
    leaf.position.fromArray(origin.position);
    leaf.rotation.y = origin.rotationY;
    corridor.add(leaf);

    const leafByKey = new Map();
    for (const part of doorLeafBoxes(door)) {
      if (!leafByKey.has(part.key)) leafByKey.set(part.key, []);
      leafByKey.get(part.key).push(boxGeometry(THREE, part.size, part.position));
    }
    for (const [key, geometries] of leafByKey)
      mergedMesh(THREE, leaf, geometries, materials[key], `Folha ${key}`);

    const knob = doorKnobParts(door);
    const plate = new THREE.Mesh(
      cylinderGeometry(THREE, knob.plate.size[0] / 2, knob.plate.size[2], [0, 0, 0], 'z'),
      materials.brass);
    plate.position.fromArray(knob.plate.position);
    plate.layers.enable(27);
    leaf.add(plate);

    const handleGroup = new THREE.Group();
    handleGroup.position.fromArray(knob.pivot);
    leaf.add(handleGroup);
    const handleGeometries = [
      cylinderGeometry(THREE, knob.knob.radius, knob.knob.depth, [0, 0, knob.knob.z], 'z'),
      boxGeometry(THREE, knob.lever.size, knob.lever.position)
    ];
    const handle = mergedMesh(THREE, handleGroup, handleGeometries, materials.brass, 'Maçaneta trancada');
    handle.userData.lockedDoorSide = 1;
    handle.userData.corridorDoor = null;
    lockedHandles.push(handle);

    const state = {
      leaf, handle: handleGroup, door,
      dir: inward(door.side),
      restZ: leaf.position.z,
      baseYaw: origin.rotationY,
      start: -Infinity,
      seed: Math.random() * 10,
      rattle() { this.start = now; }
    };
    handle.userData.corridorDoor = state;
    const mechanism = doorMechanisms.addHinge(doorDescriptor({
      object: leaf,
      objectId: 'corridor-door-' + door.x,
      joint: { ...corridorDoorJoint, limitsDeg: [-100, 0], latch: 'knob' },
      size: [DOOR_GEOMETRY.leafWidth, DOOR_GEOMETRY.leafHeight, DOOR_GEOMETRY.leafDepth],
      centre: [DOOR_GEOMETRY.leafWidth / 2, DOOR_GEOMETRY.leafHeight / 2,
        DOOR_GEOMETRY.leafDepth / 2],
      mass: 18, locked: true,
      handle: corridorHandleJoint ? { object: handleGroup, joint: corridorHandleJoint } : null
    }));
    state.mechanism = mechanism;
    state.push = (point, previous, options) => mechanism.push(point, previous, options);
    state.handlePoint = () => mechanism.handlePoint();
    doorStates.push(state);
  }

  for (const [key, geometries] of frameGeometries)
    mergedMesh(THREE, corridor, geometries, materials[key], `Batentes ${key}`);

  // Wall grime, warning signs, puddles, drain and rubble ---------------------
  const decalTexture = grimeTexture(THREE);
  if (decalTexture) {
    const decalGeometries = DECALS.map(decal => {
      const face = wallFace(decal.side);
      const dir = inward(decal.side);
      const geometry = new THREE.PlaneGeometry(decal.width, decal.height);
      if (decal.side > 0) geometry.rotateY(Math.PI);
      geometry.translate(decal.x, decal.y, face + dir * .006);
      return geometry;
    });
    const decalMaterial = new THREE.MeshBasicMaterial({
      map: decalTexture, transparent: true, opacity: .72, depthWrite: false,
      color: 0x161311, toneMapped: true
    });
    const decals = mergedMesh(THREE, corridor, decalGeometries, decalMaterial, 'Manchas do corredor');
    if (decals) decals.renderOrder = 1;
  }

  for (const sign of SIGNS) {
    const face = wallFace(sign.side);
    const dir = inward(sign.side);
    const group = new THREE.Group();
    group.position.set(sign.x, sign.y, face + dir * .004);
    if (sign.side > 0) group.rotation.y = Math.PI;
    corridor.add(group);
    const back = new THREE.Mesh(new THREE.BoxGeometry(sign.width, sign.height, .014), materials.rust);
    back.position.z = .007;
    back.layers.enable(27);
    group.add(back);
    const texture = signTexture(THREE, sign.text, sign.sub);
    if (texture) {
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(sign.width - .028, sign.height - .028),
        new THREE.MeshBasicMaterial({ map: texture, toneMapped: true, color: 0x6a655c }));
      plane.position.z = .019; // 5 mm proud of the back plate: no z-fighting
      plane.layers.enable(27);
      group.add(plane);
    }
  }

  const puddleMap = puddleTexture(THREE);
  const puddleMaterial = new THREE.MeshStandardMaterial({
    map: puddleMap, color: 0x8aa3ad, transparent: true, opacity: .52,
    roughness: .08, metalness: .35, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1
  });
  for (const puddle of PUDDLES) {
    const geometry = new THREE.CircleGeometry(1, 24);
    geometry.scale(puddle.radius, puddle.radius * puddle.squash, 1);
    geometry.rotateX(-Math.PI / 2);
    geometry.translate(puddle.x, CORRIDOR.floorY + .006, puddle.z);
    const mesh = new THREE.Mesh(geometry, puddleMaterial);
    mesh.name = 'Poça do corredor';
    mesh.renderOrder = 2;
    mesh.layers.enable(27);
    corridor.add(mesh);
  }

  const debrisGeometries = DEBRIS.map(chunk => {
    const geometry = new THREE.BoxGeometry(...chunk.size);
    geometry.rotateY(chunk.yaw);
    geometry.translate(chunk.x, CORRIDOR.floorY + chunk.size[1] / 2, chunk.z);
    return geometry;
  });
  mergedMesh(THREE, corridor, debrisGeometries, materials.brick, 'Entulho do corredor');

  const drainGeometries = [
    boxGeometry(THREE, [DRAIN.width, .008, DRAIN.depth], [DRAIN.x, CORRIDOR.floorY + .004, DRAIN.z]),
    boxGeometry(THREE, [DRAIN.width - .05, .006, .05], [DRAIN.x, CORRIDOR.floorY + .009, DRAIN.z - .12]),
    boxGeometry(THREE, [DRAIN.width - .05, .006, .05], [DRAIN.x, CORRIDOR.floorY + .009, DRAIN.z]),
    boxGeometry(THREE, [DRAIN.width - .05, .006, .05], [DRAIN.x, CORRIDOR.floorY + .009, DRAIN.z + .12])
  ];
  mergedMesh(THREE, corridor, drainGeometries, materials.iron, 'Ralo do corredor');

  // Flicker ----------------------------------------------------------------
  const flickers = LAMPS.map(lamp => ({
    level: 1, next: 0, offUntil: -1,
    strength: lamp.flicker,
    seed: Math.random() * 8
  }));
  let reduced = false;
  let now = 0;
  let averageLevel = 1;

  function updateFlicker(elapsed) {
    let total = 0;
    for (let i = 0; i < LAMPS.length; i++) {
      const state = flickers[i];
      const strength = reduced ? state.strength * .35 : state.strength;
      if (elapsed >= state.next) {
        const burst = Math.random() < .18 * strength;
        if (burst) {
          state.offUntil = elapsed + .10 + Math.random() * .5;
          state.next = state.offUntil + .05 + Math.random() * .55;
          state.level = .12 + Math.random() * .2;
        } else {
          state.next = elapsed + .06 + Math.random() * .55;
          state.level = 1 - Math.random() * .22 * strength;
        }
      }
      let level = state.level;
      if (elapsed < state.offUntil) {
        level = (Math.sin(elapsed * 132 + state.seed) > .45) ? .42 : .03;
      }
      if (reduced) level = .62 + level * .38;
      lampLevel[i] = level;
      total += level;
    }
    averageLevel = total / LAMPS.length;
    for (const entry of lampLights)
      entry.light.intensity = entry.base * (.22 + .78 * lampLevel[entry.index]);
    for (let i = 0; i < bulbs.length; i++) {
      const level = lampLevel[i];
      bulbs[i].material.color.setRGB(.30 * (.18 + .82 * level), .38 * (.18 + .82 * level),
        .48 * (.18 + .82 * level));
      bulbs[i].glowMaterial.opacity = .012 + level * .055;
    }
  }

  function tick(delta, elapsed) {
    now = elapsed;
    updateFlicker(elapsed);
    doorMechanisms.step(delta);
    for (const state of doorStates) {
      const age = elapsed - state.start;
      const active = age >= 0 && age < .62;
      const envelope = active ? Math.exp(-age * 5.4) * Math.min(1, age / .035) : 0;
      const wobble = active ? Math.sin(age * 46 + state.seed) : 0;
      state.leaf.position.z = state.restZ + state.dir * .012 * envelope * wobble;
      state.leaf.rotation.y = state.baseYaw + .019 * envelope * wobble;
      state.handle.rotation.z = .34 * envelope * (0.55 + .45 * wobble);
    }
  }

  updateFlicker(0);

  return {
    lockedHandles,
    materials,
    tick,
    events: doorEvents,
    mechanisms: doorMechanisms,
    setReduced(value) { reduced = value; },
    get lampLevel() { return averageLevel; },
    bulbs,
    lampLights,
    doorStates,
    shopAt: SHOP_AT
  };
}
