import { UI_LAYER } from '../ui-layout.mjs';
import { addWeddingCouple } from './wedding-couple.js';
import { decorateWedding } from './wedding-decor.js';
import { balloonMaterial, weddingReflections } from './wedding-balloon.mjs';
import { rearWeddingHorse } from './wedding-horse.mjs';
import { WEDDING_VARIANTS } from './wedding-variants.mjs';

export const WEDDING_DURATION = 40;
export const WEDDING_HOLD = 1.4;
export const WEDDING_PHRASE_TIME = 5;

export const WEDDING_ENVIRONMENT = '../date/wedding/altar.glb?v=2';

const breathe = () => new Promise(resolve => setTimeout(resolve, 0));

export async function createWedding(THREE, { camera, environment, matchId, avatarGender, head, horse, phrase,
  isVr, reducedEffects, onFinish }) {
  const group = new THREE.Group();
  group.name = 'Wedding tableau';
  group.add(environment);
  const altar = new THREE.Group();
  altar.position.set(0, .435, -2.67);
  group.add(altar);
  const mounted = matchId === 'luiza' && Boolean(horse);
  const player = mounted ? new THREE.Vector3(2.05, 0, -1.31) :
    new THREE.Vector3(.56, 0, altar.position.z - .11);
  const seatHeight = mounted ? 1.70 : altar.position.y + 1.62;
  const variant = WEDDING_VARIANTS[matchId];
  const facing = (mounted ? new THREE.Vector3(-2.27, .14, 1.38) :
    new THREE.Vector3(-.85, variant.pitch ?? -.17, variant.aisleView ?? .52)).normalize();
  const atmosphere = new THREE.Color(variant.sky);
  const fog = new THREE.FogExp2(atmosphere, .073);
  const sphere = new THREE.SphereGeometry(1, 24, 16);
  const balloonSphere = new THREE.SphereGeometry(1, 32, 24);
  const reflections = weddingReflections(THREE);
  const box = new THREE.BoxGeometry(1, 1, 1);
  const materials = new Map();
  const balloonMaterials = new Map();
  const ball = (parent, color, x, y, z, width, height, depth) =>
    shape(sphere, parent, color, x, y, z, width, height, depth);
  const block = (parent, color, x, y, z, width, height, depth) =>
    shape(box, parent, color, x, y, z, width, height, depth);

  function shape(geometry, parent, color, x, y, z, width, height, depth, inflatable = false) {
    const palette = inflatable ? balloonMaterials : materials;
    if (!palette.has(color)) {
      palette.set(color, inflatable ? balloonMaterial(THREE, { color, envMap: reflections }) :
        new THREE.MeshStandardMaterial({ color, roughness: .37 }));
    }
    const mesh = new THREE.Mesh(geometry, palette.get(color));
    mesh.position.set(x, y, z);
    mesh.scale.set(width, height, depth);
    parent.add(mesh);
    return mesh;
  }

  function limb(parent, color, from, to, width, inflatable = false) {
    const direction = new THREE.Vector3(...to).sub(new THREE.Vector3(...from));
    const midpoint = from.map((value, index) => (value + to[index]) / 2);
    const mesh = shape(inflatable ? balloonSphere : sphere, parent, color, ...midpoint,
      width, direction.length() / 2 + width * .61, width, inflatable);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
    return mesh;
  }

  const sky = new THREE.HemisphereLight(variant.fill, variant.ground, 1.95);
  const key = new THREE.DirectionalLight(variant.key, 2.25);
  key.position.set(-2.5, 4, 1.6);
  const rim = new THREE.DirectionalLight(0xffffff, 1.3);
  rim.position.set(2, 4, -3.6);
  group.add(sky, key, rim);

  await breathe();
  decorateWedding(THREE, group, matchId, shape, ball, block, limb);
  await breathe();
  const polished = (geometry, parent, color, x, y, z, w, h, d) =>
    shape(geometry, parent, color, x, y, z, w, h, d, true);
  const horseEntrance = mounted ? rearWeddingHorse(THREE, horse) : null;
  await addWeddingCouple(THREE, mounted ? horseEntrance.saddle : altar, { matchId, avatarGender, head, mounted, shape: polished,
    ball: (parent, color, ...dimensions) => polished(balloonSphere, parent, color, ...dimensions),
    block: (parent, color, ...dimensions) => polished(box, parent, color, ...dimensions),
    limb: (parent, color, from, to, width) => limb(parent, color, from, to, width, true)
  });
  await breathe();
  head.traverse(mesh => {
    if (mesh.isMesh) mesh.material.envMap = reflections;
  });
  const horseShade = mounted ? makeGroundShade(THREE) : null;
  if (mounted) {
    group.add(horse, horseShade);
    horse.traverse(mesh => {
      if (mesh.isMesh) {
        mesh.material.envMap = reflections;
        mesh.material.envMapIntensity = .42;
      }
    });
  }
  const ivory = 0xfff4e7;
  const ink = 0x33212a;

  await breathe();
  const stars = makeFlashTexture(THREE);
  const photographers = [
    { x: mounted ? -2.29 : -1.62, z: -1.13, coat: 0x53404f, first: 1.0, cadence: 4.65 },
    { x: mounted ? -1.54 : .84, z: mounted ? -1.69 : -.43, coat: 0x5b5667, first: 2.55, cadence: 5.25 },
    { x: mounted ? 1.54 : -.76, z: mounted ? 2.0 : .58, coat: 0x704a5d, first: 4.20, cadence: 6.1 }
  ].map(({ x, y = 0, z, coat, first, cadence }) => {
    const model = new THREE.Group();
    model.name = 'Wedding photographer';
    model.position.set(x, y, z);
    model.rotation.y = Math.atan2(-x, (mounted ? .25 : altar.position.z) - z);
    group.add(model);
    ball(model, coat, 0, .99, 0, .254, .399, .179);
    ball(model, 0xbf8976, 0, 1.50, .025, .146, .177, .151);
    ball(model, 0x41313d, 0, 1.583, -.01, .150, .111, .15);
    for (const side of [-1, 1]) {
      ball(model, 0x4b3b46, side * .108, .41, 0, .11, .36, .12);
      ball(model, ink, side * .108, .10, .045, .11, .087, .154);
      limb(model, coat, [side * .21, 1.22, .015], [side * .22, 1.22, .21], .088);
      limb(model, coat, [side * .22, 1.22, .21], [side * .11, 1.44, .23], .078);
      ball(model, 0xbf8976, side * .118, 1.45, .227, .056, .064, .062);
    }
    block(model, ink, 0, 1.447, .229, .236, .143, .108);
    ball(model, 0x55444f, 0, 1.444, .307, .080, .073, .061);
    ball(model, 0xa397c0, 0, 1.444, .355, .047, .046, .021);
    block(model, ivory, .043, 1.55, .276, .084, .04, .032);
    const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: stars, transparent: true,
      opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false }));
    flash.position.set(.043, 1.55, .362);
    flash.scale.setScalar(.92);
    model.add(flash);
    return { flash, first, cadence };
  });

  await breathe();
  const confetti = makeConfetti(THREE, variant.confetti);
  group.add(confetti.mesh);
  const veil = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), new THREE.MeshBasicMaterial({
    color: 0xffedea, transparent: true, opacity: .075, depthTest: false,
    depthWrite: false, toneMapped: false, fog: false
  }));
  veil.position.z = -.72;
  veil.renderOrder = UI_LAYER.screenFlash;
  veil.frustumCulled = false;
  const hud = makeWeddingHud(THREE);
  if (mounted) hud.mesh.position.x = -.36;
  const track = new Audio(new URL('assets/audio/music/Bells%20and%20Bling.mp3', document.baseURI).href);
  track.loop = true;
  track.volume = .53;

  let elapsed = 0;
  let held = 0;
  let phraseElapsed = 0;
  let showingPhrase = false;
  let finished = false;
  const inputs = new Set();
  let oldAtmosphere;
  let hudKey = '';
  let audioStarted = false;

  function updateHorse(time, reduced) {
    if (!horseEntrance) return;
    horseEntrance.update(time, reduced);
    horseShade.position.set(horse.position.x + .08, .026, horse.position.z + .30);
  }

  function activate() {
    const scene = group.parent;
    updateHorse(0, reducedEffects());
    oldAtmosphere = { scene, background: scene.background, fog: scene.fog };
    scene.background = atmosphere;
    scene.fog = fog;
    camera.add(veil, hud.mesh);
  }

  function hold(source, value) {
    if (showingPhrase) return;
    if (value) inputs.add(source);
    else {
      inputs.delete(source);
      if (!inputs.size) held = 0;
    }
  }

  function tick(dt) {
    if (finished) return;
    if (!audioStarted) {
      audioStarted = true;
      track.play().catch(() => {});
    }
    if (showingPhrase) {
      phraseElapsed += dt;
      veil.material.opacity = Math.min(.94, .2 + phraseElapsed * 2.1);
      hud.mesh.position.set(0, -.015, hud.mesh.position.z);
      hud.mesh.scale.setScalar(1.5);
      if (phraseElapsed >= WEDDING_PHRASE_TIME) {
        finished = true;
        onFinish();
      }
      return;
    }

    elapsed += dt;
    held = inputs.size ? held + dt : 0;
    if (held >= WEDDING_HOLD || elapsed >= WEDDING_DURATION) {
      showingPhrase = true;
      hud.drawPhrase(phrase);
      return;
    }
    const reduced = reducedEffects();
    updateHorse(elapsed, reduced);
    let bright = 0;
    for (const { flash, first, cadence } of photographers) {
      const phase = elapsed >= first ? (elapsed - first) % cadence : cadence;
      flash.material.opacity = Math.max(0, 1 - phase / (reduced ? .26 : .16));
      bright = Math.max(bright, flash.material.opacity);
    }
    veil.material.opacity = .075 + (reduced ? 0 : bright * .26);
    confetti.update(elapsed * (reduced ? .52 : 1), reduced ? 50 : 118);
    const progress = Math.round(48 * Math.min(1, held / WEDDING_HOLD));
    const vr = isVr();
    const nextKey = progress + '|' + vr;
    if (nextKey !== hudKey) {
      hudKey = nextKey;
      hud.drawHint(vr ? 'Segure o gatilho ou a pinça' : 'Segure Espaço', progress / 48);
    }
  }

  function dispose() {
    track.pause();
    track.removeAttribute('src');
    track.load();
    if (oldAtmosphere) {
      const { scene, background, fog: priorFog } = oldAtmosphere;
      scene.background = background;
      scene.fog = priorFog;
    }
    for (const object of [group, hud.mesh, veil]) object.removeFromParent();
    const resources = new Set([sphere, balloonSphere, box, stars, reflections, hud.texture, hud.mesh.material, hud.mesh.geometry,
      veil.material, veil.geometry, ...materials.values(), ...balloonMaterials.values()]);
    group.traverse(item => {
      if (item.geometry) resources.add(item.geometry);
      if (item.material) {
        resources.add(item.material);
        if (item.material.map) resources.add(item.material.map);
      }
      if (item.isInstancedMesh) item.dispose();
    });
    for (const resource of resources) resource.dispose();
  }

  return { kind: 'wedding', group, player, seatHeight, facing, activate, tick, hold, dispose,
    animationQA: () => ({ group, horse: horseEntrance, horseModel: horse, matchId, mounted }) };
}

function makeGroundShade(THREE) {
  const canvas = Object.assign(document.createElement('canvas'), { width: 64, height: 64 });
  const paint = canvas.getContext('2d');
  const gradient = paint.createRadialGradient(32, 32, 2, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(85,30,57,.46)');
  gradient.addColorStop(.46, 'rgba(85,30,57,.28)');
  gradient.addColorStop(1, 'rgba(85,30,57,0)');
  paint.fillStyle = gradient;
  paint.fillRect(0, 0, 64, 64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.18, 1.38),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false }));
  mesh.rotation.x = -Math.PI / 2;
  return mesh;
}

function makeFlashTexture(THREE) {
  const canvas = Object.assign(document.createElement('canvas'), { width: 128, height: 128 });
  const paint = canvas.getContext('2d');
  const glow = paint.createRadialGradient(64, 64, 2, 64, 64, 63);
  glow.addColorStop(0, '#ffffff');
  glow.addColorStop(.16, '#fff7ec');
  glow.addColorStop(.40, '#ffd2e781');
  glow.addColorStop(1, '#fff4e000');
  paint.fillStyle = glow;
  paint.fillRect(0, 0, 128, 128);
  paint.fillStyle = '#ffffff';
  paint.beginPath();
  for (const [x, y] of [[64, 8], [70, 58], [121, 64], [70, 70], [64, 121], [58, 70], [8, 64], [58, 58]])
    paint.lineTo(x, y);
  paint.closePath();
  paint.fill();
  return new THREE.CanvasTexture(canvas);
}

function makeConfetti(THREE, colors) {
  const geometry = new THREE.PlaneGeometry(1, 1);
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, fog: true });
  const mesh = new THREE.InstancedMesh(geometry, material, 118);
  mesh.name = 'Falling confetti';
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const piece = new THREE.Object3D();
  const pieces = Array.from({ length: mesh.count }, (_, index) => {
    mesh.setColorAt(index, new THREE.Color(colors[index % colors.length]));
    return { x: Math.random() * 7 - 3.5, z: Math.random() * 9 - 5.8, offset: Math.random() * 4.2,
      phase: Math.random() * 7, speed: .24 + Math.random() * .58, size: .022 + Math.random() * .036 };
  });
  function update(time, count) {
    mesh.count = count;
    for (let i = 0; i < count; i++) {
      const p = pieces[i];
      const wave = p.phase + time * 1.55;
      piece.position.set(p.x + Math.sin(wave) * .28,
        4.2 - (p.offset + time * p.speed) % 4.2, p.z + Math.cos(wave * .8) * .28);
      piece.rotation.set(wave, wave * .72, wave * .54);
      piece.scale.set(p.size, p.size * 1.62, 1);
      piece.updateMatrix();
      mesh.setMatrixAt(i, piece.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }
  update(0, mesh.count);
  return { mesh, update };
}

function makeWeddingHud(THREE) {
  const canvas = Object.assign(document.createElement('canvas'), { width: 1080, height: 390 });
  const paint = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.13, .408), new THREE.MeshBasicMaterial({
    map: texture, transparent: true, depthWrite: false, depthTest: false, toneMapped: false, fog: false
  }));
  mesh.position.set(0, -.47, -1.45);
  mesh.renderOrder = UI_LAYER.modalText;
  paint.textAlign = 'center';
  paint.textBaseline = 'middle';

  function drawHint(instruction, progress) {
    paint.clearRect(0, 0, 1080, 390);
    paint.fillStyle = '#392034eb';
    paint.beginPath(); paint.roundRect(218, 249, 644, 105, 39); paint.fill();
    paint.fillStyle = '#fff5ee';
    paint.font = '600 33px system-ui';
    paint.fillText(instruction + ' para sair', 540, 287, 590);
    paint.fillStyle = '#845571';
    paint.fillRect(340, 321, 400, 5);
    paint.fillStyle = '#f6a4c1';
    paint.fillRect(340, 321, 400 * progress, 5);
    texture.needsUpdate = true;
  }

  function drawPhrase(phrase) {
    paint.clearRect(0, 0, 1080, 390);
    paint.fillStyle = '#833052';
    paint.font = 'italic 700 57px Georgia, serif';
    paint.fillText('Vocês deram certo!', 540, 86);
    paint.fillStyle = '#bf7c97';
    paint.fillRect(430, 139, 220, 2);
    paint.fillStyle = '#452437';
    paint.font = '600 34px system-ui';
    const lines = [''];
    for (const word of phrase.split(/\s+/)) {
      const candidate = lines.at(-1) ? lines.at(-1) + ' ' + word : word;
      if (lines.at(-1) && paint.measureText(candidate).width > 840) lines.push(word);
      else lines[lines.length - 1] = candidate;
    }
    lines.forEach((line, index) => paint.fillText(line, 540, 185 + index * 47, 880));
    texture.needsUpdate = true;
  }

  return { mesh, texture, drawHint, drawPhrase };
}
