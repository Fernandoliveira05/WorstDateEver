import { addBedroomLaptop } from './bedroom-laptop.js';
import { hollowBoxShapes } from './interaction/containers.mjs';
import { fitSourced } from './date/sourced.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { applySurfaceTexture, bedroomPalette } from './bedroom-style.js';
import { crossesButtonFace } from './scene-objects.js';

export function addBedroomProps(THREE, room, data, finishes) {
  const p = bedroomPalette;
  const node = finishes.node ?? (name => room.getObjectByName?.(name));
  const group = new THREE.Group();
  group.name = 'Objetos do guia do quarto';
  room.add(group);
  const objects = [], switches = [];

  const material = (color, roughness = .74, metalness = 0) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness });
  const plum = material(p.plum), rose = material(p.rose);
  const brass = material(p.brass, .49, .38);
  const cream = material(p.cream);
  applySurfaceTexture(rose, finishes.fabricTexture, .41);

  function add(parent, geometry, finish, at) {
    const mesh = new THREE.Mesh(geometry, finish);
    mesh.position.fromArray(at);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.layers.enable(27);
    parent.add(mesh);
    return mesh;
  }

  function box(parent, size, at, finish, radius = .009) {
    return add(parent, new RoundedBoxGeometry(...size, 2, radius), finish, at);
  }

  function root(name, at) {
    const object = new THREE.Group();
    object.name = name;
    object.position.fromArray(at);
    group.add(object);
    return object;
  }

  const collider = (size, position) => ({ size, position, rotation: [0, 0, 0, 1], friction: .57, bounce: .07 });
  function loose(object, name, shapes) {
    objects.push([object.name, object]);
    data.props.push({ id: object.name, name, shapes });
  }

  function button(parent, size, pos, activate) {
    const mesh = box(parent, size, pos, brass, .005);
    mesh.userData.roomAction = activate;
    switches.push(mesh);
    return mesh;
  }

  // --- lava lamp: use the new model node when present -----------------------
  let lamp = node('Luminária de lava');
  let waxMaterial = null, liquidMaterials = [], glow = null, glowing = true, blobs = [];
  if (lamp) {
    objects.push([lamp.name, lamp]);
    const wax = [];
    lamp.traverse(mesh => {
      if (!mesh.isMesh) return;
      const name = mesh.material?.name ?? '';
      if (name.includes('Lava_Liquido') || name.includes('Lava')) {
        mesh.material = mesh.material.clone();
        liquidMaterials.push(mesh.material);
        waxMaterial = mesh.material;
      }
    });
    glow = new THREE.PointLight(0xf89964, .17, .66, 2);
    glow.position.set(0, 0.02, 0.05);
    glow.visible = glowing;
    lamp.add(glow);
    for (const m of liquidMaterials) {
      if (m.emissive) {
        m.emissive.setHex(0xdf6028);
        m.emissiveIntensity = .85;
      }
    }
    // The lamp sits on the north sill, so its front faces +Z (the room).
    const switchMesh = button(lamp, [.033, .024, .018], [0, -0.11, 0.055], () => {
      glowing = !glowing;
      glow.visible = glowing;
      for (const m of liquidMaterials) {
        if (m.emissive) {
          m.emissive.setHex(glowing ? 0xdf6028 : 0);
          m.emissiveIntensity = glowing ? .85 : 0;
        }
      }
    });
    switchMesh.userData.switchSide = 1;
  } else {
    lamp = root('Luminária de lava', [-1.28, 1.145, -2.385]);
    add(lamp, new THREE.LatheGeometry([
      [.045, 0], [.051, .01], [.035, .063], [.047, .083]
    ].map(([r, y]) => new THREE.Vector2(r, y)), 24), plum, [0, -0.145, 0]);
    const glass = material(0xb4648e, .24);
    glass.name = 'Lava_Glass';
    glass.transparent = true;
    glass.opacity = .40;
    glass.depthWrite = false;
    add(lamp, new THREE.CylinderGeometry(.026, .047, .205, 24), glass, [0, .036, 0]).renderOrder = 2;
    add(lamp, new THREE.CylinderGeometry(.022, .027, .045, 24), plum, [0, .157, 0]);
    const wax = material(0xec8840, .40);
    wax.emissive.setHex(0xdf6028);
    wax.emissiveIntensity = .85;
    blobs = [0, 1, 2].map((_, i) => add(lamp, new THREE.SphereGeometry(.020 - i * .004, 12, 9)
      .scale(1, 1.45, 1), wax, [.007, -.052 + i * .058, .003 * i]));
    glow = new THREE.PointLight(0xf89964, .17, .66, 2);
    glow.position.set(0, .035, -.045);
    glow.visible = true;
    lamp.add(glow);
    const switchMesh = button(lamp, [.033, .024, .018], [0, -.119, -.043], () => {
      glowing = !glowing;
      glow.visible = glowing;
      wax.emissive.setHex(glowing ? 0xdf6028 : 0);
      wax.emissiveIntensity = glowing ? .85 : 0;
    });
    switchMesh.userData.switchSide = -1;
    loose(lamp, 'Luminária de lava', [collider([.102, .31, .102], [0, 0, 0])]);
  }

  objects.push(...addBedroomLaptop(THREE, group, data, {
    position: [0.55, 0.867, -2.21], yaw: Math.PI
  }));

  for (const [id, x, height, finish] of [['plum', -1.10, .18, plum], ['rose', -0.63, .15, rose]]) {
    const existing = node('wardrobe-box-' + id);
    if (existing) { objects.push([existing.name, existing]); continue; }
    const storage = root('wardrobe-box-' + id, [x, 2.21, 2.19]);
    box(storage, [.34, height, .270], [0, height / 2, 0], finish, .012);
    box(storage, [.36, .028, .279], [0, height, 0], finish, .008);
    box(storage, [.064, .027, .008], [0, .057, .138], brass, .004);
    loose(storage, 'Caixa de armazenamento', [
      ...hollowBoxShapes([.34, height, .270], .018),
      collider([.36, .028, .279], [0, height, 0])
    ]);
  }

  const existingBasket = node('laundry-basket');
  if (existingBasket) {
    objects.push([existingBasket.name, existingBasket]);
  } else {
    const basket = root('laundry-basket', [-1.85, .161, 1.45]);
    box(basket, [.44, .026, .34], [0, 0, 0], rose);
    for (const side of [-1, 1]) {
      box(basket, [.50, .035, .034], [0, .145, side * .173], rose);
      box(basket, [.034, .035, .353], [side * .233, .145, 0], rose);
    }
    loose(basket, 'Cesto de roupa', hollowBoxShapes([.52, .323, .38], .03));
  }

  // --- items with no new-model counterpart --------------------------------
  const headphones = root('desk-headphones', [0.8, 0.60, 1.65]);
  const fittedHeadphones = fitSourced(THREE, finishes.headphones, [.18, .132, .072], [0, .067, 0]);
  if (fittedHeadphones) headphones.add(fittedHeadphones);
  else {
    const band = new THREE.TorusGeometry(.074, .009, 10, 32, Math.PI);
    add(headphones, band, plum, [0, .057, 0]);
    for (const side of [-1, 1]) {
      box(headphones, [.045, .077, .066], [side * .070, .048, 0], plum, .018);
      box(headphones, [.025, .065, .059], [side * .049, .048, 0], rose, .012);
      box(headphones, [.014, .046, .033], [side * .087, .049, 0], brass, .005);
    }
  }
  loose(headphones, 'Fones de ouvido', [
    collider([.171, .027, .029], [0, .120, 0]),
    ...[-1, 1].map(x => collider([.049, .081, .068], [x * .068, .048, 0]))
  ]);

  const bottle = root('desk-water-bottle', [-0.32, 0.77, -2.02]);
  const shell = material(0x5b969a, .25);
  shell.name = 'Bottle_Glass';
  shell.transparent = true;
  shell.opacity = .34;
  shell.depthWrite = false;
  shell.side = THREE.DoubleSide;
  const profile = [[0, .001], [.040, .001], [.040, .008], [.036, .159], [.024, .189], [.023, .215],
    [.019, .215], [.019, .189], [.032, .159], [.035, .008], [0, .008]];
  add(bottle, new THREE.LatheGeometry(profile.map(point => new THREE.Vector2(...point)), 24), shell, [0, 0, 0]);
  add(bottle, new THREE.CylinderGeometry(.036, .037, .023, 24, 1, true), cream, [0, .079, 0]);
  add(bottle, new THREE.CylinderGeometry(.025, .025, .011, 24, 1, true), brass, [0, .203, 0]);
  loose(bottle, 'Garrafa térmica', [
    { ...collider([.080, .159, .080], [0, .0805, 0]), cylinder: [.036, .040] },
    { ...collider([.072, .030, .072], [0, .174, 0]), cylinder: [.024, .036] },
    { ...collider([.050, .026, .050], [0, .202, 0]), cylinder: [.024, .025] }
  ]);

  // --- desk lamp: warm practical glow + emissive linen shade --------------
  const deskLamp = node('desk-lamp');
  if (deskLamp) {
    const deskGlow = new THREE.PointLight(0xffc07a, .34, 1.35, 2);
    deskGlow.position.set(0, .126, -.047);
    deskGlow.visible = true;
    deskGlow.layers.enable(27);
    deskLamp.add(deskGlow);
    deskLamp.traverse(mesh => {
      if (!mesh.isMesh) return;
      const name = mesh.material?.name ?? '';
      if (name.includes('Linen')) {
        mesh.material = mesh.material.clone();
        mesh.material.emissive.setHex(0xffb469);
        mesh.material.emissiveIntensity = .26;
      } else if (name.includes('Bulb')) {
        mesh.material.emissiveIntensity = 2.2;
      }
    });
  }

  let previousTouch = -1;
  return {
    objects, switches,
    touch(from, to, time) {
      if (time - previousTouch < .29) return false;
      for (const mesh of switches) {
        if (!crossesButtonFace(mesh, from, to, mesh.userData.switchSide ?? -1)) continue;
        previousTouch = time;
        mesh.userData.roomAction();
        return true;
      }
      return false;
    },
    tick(delta, elapsed) {
      if (!glowing) return;
      if (glow) glow.intensity = .17 + .035 * (1 + Math.sin(elapsed * 2.2));
      if (waxMaterial?.emissive) waxMaterial.emissiveIntensity = .72 + .18 * Math.sin(elapsed * 1.7);
      blobs.forEach((blob, i) => {
        const phase = elapsed * (1 + i * .17) + i * 2.4;
        blob.position.y = -.017 + i * .052 + Math.sin(phase) * .033;
        blob.position.x = Math.cos(phase * .86) * .013;
        blob.scale.y = 1 + .27 * Math.cos(phase);
      });
    }
  };
}
