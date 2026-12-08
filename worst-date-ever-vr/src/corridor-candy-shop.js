import { candies } from './candies.mjs';

// Grimy late-night vending machine. Kept deliberately blocky (old enamelled
// steel, chipped edges) so it reads in the dark and stays cheap on Quest.
export function buildCandyShop(THREE, corridor, data, at, { box, shape, interior, materials } = {}) {
  const machine = new THREE.Group();
  machine.name = 'Doces da madrugada';
  machine.position.fromArray(at);
  machine.rotation.y = Math.PI / 2;
  corridor.add(machine);

  // The cabinet is lit by its own lamp, so it uses real standard materials
  // instead of the corridor's baked-light shader.
  const metal = (color, roughness, metalness = .4) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness });
  const steel = metal(0x2d3731, .58, .58);
  const iron = metal(0x39342d, .7, .52);
  const rust = metal(0x5c4336, .9, .12);
  const green = metal(0x3c4638, .8, .25);
  const glass = new THREE.MeshStandardMaterial({
    color: 0x9fb2ac, roughness: .08, metalness: .12, transparent: true,
    opacity: .16, depthWrite: false
  });

  function mesh(geometry, material, position) {
    const item = new THREE.Mesh(geometry, material);
    item.position.fromArray(position);
    item.layers.enable(27);
    machine.add(item);
    return item;
  }
  const block = (size, position, material) =>
    mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), material, position);

  // Cabinet and feet. The body stops 6 mm in front of the corridor end wall.
  const width = .92, height = 1.86, depth = .50;
  for (const x of [-.39, .39]) for (const z of [-.19, .19])
    block([.07, .04, .07], [x, .02, z], iron);
  block([width, height, depth], [0, .04 + height / 2, 0], steel);
  block([width - .03, .05, depth - .02], [0, .085, 0], rust);
  block([width + .012, .035, .035], [0, 1.895, .268], iron);
  for (const x of [-.43, .43])
    block([.018, height - .06, .03], [x, .04 + height / 2, .266], iron);

  // Dark glass recess, backlight and menu rows. Every layer sits in front of
  // the one behind it, so nothing shares a plane with the cabinet face.
  const panelBack = block([.68, .84, .02], [-.05, 1.42, .261], rust);
  panelBack.name = 'Moldura do vidro';
  const backlightMaterial = new THREE.MeshBasicMaterial({ color: 0x402a1c, toneMapped: true });
  const backlight = mesh(new THREE.PlaneGeometry(.64, .78), backlightMaterial, [-.05, 1.42, .276]);
  backlight.name = 'Luz da vitrine';

  const atlas = menuAtlas(THREE);
  const buttons = [];
  const rows = Object.keys(candies).length;
  const rowHeight = .15;
  const firstY = 1.71;
  for (const [index, [id, candy]] of Object.entries(candies).entries()) {
    let material;
    if (atlas) {
      const texture = atlas.clone();
      texture.needsUpdate = true;
      texture.repeat.set(1, 1 / rows);
      texture.offset.set(0, 1 - (index + 1) / rows);
      material = new THREE.MeshBasicMaterial({ map: texture, toneMapped: true });
    } else material = new THREE.MeshBasicMaterial({ color: candy.color });
    const target = mesh(new THREE.PlaneGeometry(.60, rowHeight - .012), material,
      [-.05, firstY - index * rowHeight, .280]);
    target.name = 'Doce ' + candy.name;
    target.userData.shopAction = id;
    buttons.push(target);
  }

  const pane = mesh(new THREE.PlaneGeometry(.66, .82), glass, [-.05, 1.42, .291]);
  pane.name = 'Vidro da máquina';
  pane.renderOrder = 3;

  // Coin mechanism, keypad and tray.
  block([.68, .03, .02], [-.05, 1.84, .283], iron);
  block([.68, .03, .02], [-.05, 1.00, .283], iron);
  block([.14, .34, .018], [.375, 1.34, .259], iron);
  block([.026, .075, .012], [.375, 1.38, .271], new THREE.MeshBasicMaterial({ color: 0x050607 }));
  block([.07, .028, .012], [.375, 1.24, .270], rust);
  const priceText = sign(THREE, 'R$ 2,00', .12, .045, '#d8a35c');
  if (priceText) mesh(new THREE.PlaneGeometry(.12, .045), priceText, [.375, 1.205, .271]);
  block([.13, .19, .012], [.375, 1.02, .259], rust);
  for (let row = 0; row < 2; row++) for (let column = 0; column < 3; column++)
    block([.032, .032, .008], [.33 + column * .045, 1.07 - row * .055, .267], iron);

  block([.60, .055, .035], [0, .735, .268], iron);
  block([.55, .16, .022], [0, .66, .262], new THREE.MeshBasicMaterial({ color: 0x050607 }));
  block([.62, .035, .19], [0, .585, .345], iron);
  block([.58, .022, .13], [0, .606, .330], rust);
  const trayLabel = sign(THREE, 'RETIRE O DOCE', .40, .07, '#c99858');
  if (trayLabel) mesh(new THREE.PlaneGeometry(.38, .062), trayLabel, [-.02, .525, .262]);
  block([.70, .03, .04], [0, 1.84, .268], green);
  block([width - .04, .16, .02], [0, .22, .262], rust);

  // Top enamel sign.
  const top = sign(THREE, 'DOCES DA MADRUGADA', .70, .15, '#e0b06a');
  if (top) {
    block([.76, .19, .04], [0, 2.015, .268], rust);
    mesh(new THREE.PlaneGeometry(.70, .15), top, [0, 2.015, .293]);
  }

  machine.updateWorldMatrix(true, true);

  const light = new THREE.PointLight(0xffa25a, .8, 3.4, 2);
  light.position.set(0, 1.15, .95);
  light.castShadow = false;
  light.layers.enable(27);
  machine.add(light);
  const objects = [];
  for (const [id, candy] of Object.entries(candies)) {
    const prop = new THREE.Group();
    prop.name = 'candy-' + id;
    // Rests 3 mm above the tray insert (top at y .617) so it does not pop on dispense.
    prop.position.set(0, .642, .330);
    machine.add(prop);
    const wrapper = interior(candy.color, .08);
    if (id === 'morango') {
      shape(prop, new THREE.SphereGeometry(.032, 18, 12).scale(1, .92, .53), wrapper, [-.028, .007, 0]);
      box(prop, [.069, .007, .007], [.023, .003, 0], wrapper);
      box(prop, [.011, .014, .024], [0, .004, 0], iron);
    } else {
      shape(prop, new THREE.BoxGeometry(.069, .041, .046), wrapper, [0, 0, 0]);
      for (const side of [-1, 1]) {
        const end = shape(prop, new THREE.ConeGeometry(.021, .029, 5), wrapper, [side * .043, 0, 0]);
        end.rotation.z = side * Math.PI / 2;
      }
      box(prop, [.024, .043, .049], [0, 0, 0], iron);
    }
    corridor.parent.attach(prop);
    objects.push([prop.name, prop]);
    data.props.push({ id: prop.name, name: candy.name, candy: id, startsHidden: true,
      shapes: [{ size: [.108, .044, .048], position: [0, 0, 0], rotation: [0, 0, 0, 1], friction: .67, bounce: .1 }] });
  }

  // Cabinet body, tray lip and plinth. Sizes are world-axis aligned because the
  // machine is a quarter turn; local +z is world +x.
  const collider = (local, size) => {
    const point = machine.localToWorld(new THREE.Vector3(...local));
    data.colliders.push({ profileId: 'corridor-machine', position: point.toArray(), rotation: [0, 0, 0, 1],
      shape: { size, position: [0, 0, 0], rotation: [0, 0, 0, 1], friction: .64, bounce: .02 } });
  };
  collider([0, .97, -.01], [.54, 1.86, .94]);
  collider([0, .585, .345], [.36, .04, .62]);
  collider([0, .10, 0], [.56, .20, .96]);

  let lastTouch = -Infinity;
  let reduced = false;
  let hint = false;
  return {
    objects, buttons, group: machine,
    touch(from, to, time) {
      if (time - lastTouch < .29) return null;
      for (const button of buttons) {
        const before = button.worldToLocal(from.clone()), after = button.worldToLocal(to.clone());
        if (before.z <= .018 || after.z > .018 || after.z < -.075) continue;
        const at = before.lerp(after, (before.z - .018) / (before.z - after.z));
        const geometry = button.geometry.parameters;
        if (Math.abs(at.x) > geometry.width / 2 || Math.abs(at.y) > geometry.height / 2) continue;
        lastTouch = time;
        return button.userData.shopAction;
      }
      return null;
    },
    tick(elapsed) {
      const rate = reduced ? .45 : 1;
      const flicker = .82 + Math.sin(elapsed * 6.7) * .06 * rate + Math.sin(elapsed * 17.3 + 1.2) * .04 * rate;
      const dip = !reduced && Math.sin(elapsed * 0.73 + 2.1) > .975 ? .45 : 1;
      const level = flicker * dip;
      // While the hub is asking for a candy, warm the backlit panel so the
      // machine reads from the bedroom doorway. Same per-frame math as before.
      const glow = hint ? .5 + .5 * Math.sin(elapsed * 2.2) : 0;
      const warm = hint ? .30 + .38 * glow : 0;
      const red = .10 * level, green = .075 * level, blue = .052 * level;
      backlightMaterial.color.setRGB(
        red + (.36 - red) * warm,
        green + (.23 - green) * warm,
        blue + (.10 - blue) * warm);
      light.intensity = (reduced ? .36 : .8) * (.55 + .45 * level) + (hint ? .25 + .35 * glow : 0);
    },
    setHint(value) {
      hint = Boolean(value);
      // shop.tick recolours every frame; this just hides the cue immediately.
      if (!hint) light.intensity = reduced ? .36 : .8;
    },
    setReduced(value) {
      reduced = value;
      if (value) backlightMaterial.color.setRGB(.08, .06, .042);
    }
  };
}

function sign(THREE, text, width, height, color) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = Math.max(64, Math.round(512 * height / width));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#241c15';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 ${Math.round(canvas.height * .52)}px system-ui`;
  ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 2, canvas.width - 20);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return new THREE.MeshBasicMaterial({ map: texture, toneMapped: true });
}

function menuAtlas(THREE) {
  if (typeof document === 'undefined') return null;
  const entries = Object.entries(candies);
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = entries.length * 64;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#1a1410';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  entries.forEach(([, candy], index) => {
    const top = index * 64;
    ctx.fillStyle = index % 2 ? '#211a13' : '#191410';
    ctx.fillRect(0, top, 512, 64);
    ctx.strokeStyle = 'rgba(150, 110, 65, .32)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(8, top + 63);
    ctx.lineTo(504, top + 63);
    ctx.stroke();
    ctx.fillStyle = '#e2ba82';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.font = '800 30px system-ui';
    ctx.fillText(candy.name, 18, top + 33, 292);
    ctx.fillStyle = '#a78962';
    ctx.textAlign = 'right';
    ctx.font = '600 16px system-ui';
    ctx.fillText(candy.hint, 496, top + 34, 176);
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
