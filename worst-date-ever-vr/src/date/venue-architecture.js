import { fitSourced } from './sourced.js';

export const ROOM_MODELS = ['venue-wall', 'venue-window', 'wood-panel-door',
  'street-shop-wide', 'street-shop-corner', 'street-house-pair', 'bedroom-shelf-plant', 'booth', 'candle'];
export const SUSHI_MODELS = ['sushi-shoji', 'sushi-wood-wall', 'sushi-shelf-wall', 'sushi-door', 'sushi-floor',
  'sushi-counter', 'paper-lantern', 'sushi-stool', 'sushi-nigiri', 'sushi-onigiri', 'sushi-ramen'];
export const BISTRO_MODELS = ['bistro-cabinet', 'bistro-towel', 'bistro-sauce', 'bistro-mustard'];

export function placeRoomModel(THREE, models, id, parent, size, position, yaw = 0, castShadow = false) {
  const model = fitSourced(THREE, models[id], size, position, [0, yaw, 0]);
  if (!model) return null;
  if (!castShadow) model.traverse(node => { if (node.isMesh) node.castShadow = false; });
  parent.add(model);
  return model;
}

export function dressVenueShell(THREE, { models, variant, architecture, box, physicsBox, wall, floor, wood, skyline, mat }) {
  const sushi = variant === 'sushi';
  const bistro = variant === 'bistro';
  const wallId = sushi && models['sushi-wood-wall'] ? 'sushi-wood-wall' : 'venue-wall';
  const wallYaw = wallId === 'venue-wall' ? Math.PI / 2 : 0;
  const lattice = wallId === 'sushi-wood-wall';
  function panel(size, at, yaw = wallYaw, id = wallId) {
    return (!bistro || id !== wallId ? placeRoomModel(THREE, models, id, architecture, size, at, yaw) : null) ??
      box(size, at, wall);
  }
  const floorId = sushi ? 'sushi-floor' : null;
  if (bistro) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#624f49';
    ctx.fillRect(0, 0, 256, 256);
    ['#9e7463', '#a7826a', '#a27b68', '#937365'].forEach((color, i) => {
      ctx.fillStyle = color;
      ctx.fillRect(i % 2 * 128 + 2, Math.floor(i / 2) * 128 + 2, 124, 124);
      ctx.strokeStyle = '#ffffff12'; ctx.lineWidth = 2;
      ctx.strokeRect(i % 2 * 128 + 4, Math.floor(i / 2) * 128 + 4, 120, 120);
    });
    floor.map?.dispose();
    floor.map = new THREE.CanvasTexture(canvas);
    floor.map.colorSpace = THREE.SRGBColorSpace;
    floor.map.wrapS = floor.map.wrapT = THREE.RepeatWrapping;
    floor.map.repeat.set(11, 10);
    floor.map.anisotropy = 4;
    floor.color.setHex(0xffffff);
  }
  if (floorId && models[floorId]) {
    physicsBox([11.5, .1, 10], [0, -.05, -3.15]);
    for (let col = 0; col < 5; col++) for (let row = 0; row < 4; row++)
      panel([2.3, .065, 2.5], [-4.6 + col * 2.3, -.0325, -6.9 + row * 2.5], 0, floorId);
  } else {
    physicsBox([11.5, .1, 10], [0, -.05, -3.15]);
    box([11.5, .1, 10], [0, -.05, -3.15], floor);
  }

  for (let i = 0; i < 5; i++) {
    const x = -4.48 + i * 2.24;
    panel([2.24, 3.3, .18], [x, 1.65, 1.84], wallYaw + Math.PI);
    physicsBox([2.24, 3.3, .18], [x, 1.65, 1.84]);
  }
  if (lattice) box([11.2, 3.3, .06], [0, 1.65, 1.96], wall);
  for (const side of [-1, 1]) {
    const x = side * 5.55;
    // The WC hinge is at z=-6.03 and the door extends toward -Z.
    for (const [start, end] of side < 0 ? [[-8.15, -6.97], [-6.03, 1.85]] : [[-8.15, 1.85]]) {
      const count = Math.ceil((end - start) / 2.05);
      const length = (end - start) / count;
      for (let i = 0; i < count; i++) {
        const center = [x, 1.65, start + length * (i + .5)];
        panel([.18, 3.3, length], center, wallYaw - side * Math.PI / 2);
        if (lattice) box([.06, 3.3, length], [x + side * .124, 1.65, center[2]], wall);
        physicsBox([.18, 3.3, length], center);
      }
    }
  }
  panel([.18, 1.15, .94], [-5.55, 2.725, -6.5], wallYaw + Math.PI / 2);
  panel([.13, 2.7, 1.5], [-6.22, 1.35, -6.5], wallYaw + Math.PI / 2);
  box([.78, .08, 1.50], [-5.89, -.04, -6.5], floor);

  if (sushi && models['sushi-shoji']) {
    const width = (5.55 + 3.72) / 5;
    for (let i = 0; i < 5; i++) {
      const id = i === 0 || i === 4 ? 'sushi-shelf-wall' : 'sushi-shoji';
      panel([width, 3.3, id === 'sushi-shoji' ? .20 : .38],
        [-5.55 + width * (i + .5), 1.65, -7.92], 0, id);
    }
  } else {
    const accent = mat(bistro ? 0x5e3947 : 0x453340);
    const bays = bistro ? [
      [-4.77, -4.12, false], [-4.12, -1.94, true], [-1.94, 1.43, false],
      [1.43, 3.46, true], [3.46, 3.72, false]
    ] : [[-5.55, -3.10, false], [-3.10, -1.06, true], [-1.06, .78, false],
      [.78, 2.97, true], [2.97, 3.72, false]];
    if (bistro) box([.78, 3.3, .20], [-5.16, 1.65, -7.92], accent);
    for (const [start, end, window] of bays) {
      const x = (start + end) / 2, width = end - start;
      if (!window) {
        box([width, 3.3, .20], [x, 1.65, -7.92], accent);
        continue;
      }
      box([width, 1.03, .20], [x, .515, -7.92], accent);
      box([width, .76, .20], [x, 2.92, -7.92], accent);
      const frame = panel([width, 1.51, .14], [x, 1.785, -7.91], Math.PI / 2, 'venue-window');
      frame.traverse(node => {
        if (!node.isMesh) return;
        node.material = Array.isArray(node.material) ? node.material.map(tint) : tint(node.material);
      });
      function tint(original) {
        const material = original.clone();
        if (/glass/i.test(material.name)) {
          material.color.setHex(0xf8e6cf);
          material.transparent = true;
          material.opacity = .26;
          material.depthWrite = false;
        } else material.color.multiplyScalar(.67);
        return material;
      }
      box([width + .05, .062, .32], [x, 1.035, -7.82], wood);
    }
    const skylineCanvas = document.createElement('canvas');
    skylineCanvas.width = 960; skylineCanvas.height = 320;
    const ctx = skylineCanvas.getContext('2d');
    const dusk = ctx.createLinearGradient(0, 0, 0, 320);
    dusk.addColorStop(0, '#' + skyline.toString(16).padStart(6, '0'));
    dusk.addColorStop(.81, bistro ? '#b67f81' : '#55537c');
    dusk.addColorStop(1, bistro ? '#cb9b7d' : '#826284');
    ctx.fillStyle = dusk; ctx.fillRect(0, 0, 960, 320);
    for (let i = 0; i < 27; i++) {
      const x = i * 38, y = 207 + Math.round(Math.sin(i * 2.37) * 30);
      ctx.fillStyle = i % 2 ? '#464154' : '#535067';
      ctx.fillRect(x, y, 32, 320 - y);
      ctx.fillStyle = bistro ? '#f6c487' : '#cfaf9d';
      for (let j = 0; j < 5; j++)
        if ((i + j) % 3) ctx.fillRect(x + 7 + j % 2 * 13, y + 10 + Math.floor(j / 2) * 15, 4, 6);
    }
    const view = new THREE.CanvasTexture(skylineCanvas);
    view.colorSpace = THREE.SRGBColorSpace;
    box([23, 7, .08], [0, 2.25, -13.4],
      new THREE.MeshBasicMaterial({ map: view, toneMapped: false }));
    for (const [i, id] of ['street-shop-wide', 'street-house-pair', 'street-shop-corner', 'street-shop-wide'].entries()) {
      const height = 2.3 + i % 3 * .63;
      placeRoomModel(THREE, models, id, architecture, [3.0, height, 1.35],
        [-7.1 + i * 3.8, height / 2 - 1.2, -11.0 - i % 2 * .6], Math.PI);
    }
  }
  panel([.89, 3.3, .18], [5.105, 1.65, -7.92]);
  panel([.94, 1.15, .18], [4.19, 2.725, -7.92]);
  panel([1.26, 2.7, .14], [4.19, 1.35, -8.45]);
  box([1.26, .08, .56], [4.19, -.04, -8.22], wood);
  if (!sushi) {
    const trim = mat(bistro ? 0x31564a : 0x4d293e);
    const rail = mat(bistro ? 0x96694a : 0x714436);
    for (const [x, z, size] of [[5.415, -3.13, [.08, .94, 9.87]], [-5.415, -2.09, [.08, .94, 7.86]],
      [-5.415, -7.55, [.08, .94, 1.12]], [0, 1.70, [10.8, .94, .08]]]) {
      box(size, [x, .47, z], trim);
      box([size[0] + .038, .069, size[2] + .038], [x, .95, z], rail);
    }
  }
  // The structural colliders close the room for loose props. Door animation
  // and NPC routes use the opening in the visible shell.
  physicsBox([11.2, 3.3, .14], [0, 1.65, -8.44]);
  physicsBox([.13, 2.7, 1.50], [-6.22, 1.35, -6.5]);
}
