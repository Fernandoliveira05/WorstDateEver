/**
 * Eating held food: a food held at the mouth for a short moment is eaten.
 * It plays a crunch-and-chew sound and throws crumbs tinted with the median
 * colour of the food.
 */

// Table foods a player can eat in a date venue. The authored park fruit is
// registered per instance so the lunchbox/crate contents are all edible.
export const EDIBLE_PROPS = new Set([
  'picnic_sandwich', 'sushi-nigiri', 'sushi-onigiri', 'cake-slice',
  'cantina-spaghetti', 'cantina-lasagna', 'cantina-caprese', 'cantina-gnocchi',
  'cantina-tiramisu', 'cantina-pizza-slice', 'cantina-bread-slice',
  'cantina-bruschetta', 'cantina-parmegiana',
  'park-cheese-bread', 'park-grapes', 'park-orange', 'park-mango', 'park-papaya',
  'park-banana-0', 'park-banana-1', 'park-banana-2', 'park-banana-3',
  ...Array.from({ length: 23 }, (_, i) => 'park-strawberry-' + String(i).padStart(2, '0'))
]);

export const EAT = Object.freeze({
  // Distance (m) from the mouth to the food's surface that counts as a bite.
  reach: .045,
  // How long (s) the food must stay at the mouth.
  dwell: .3,
  // The mouth sits below and in front of the eyes.
  mouthDown: .094,
  mouthForward: .083
});

/** Mouth position from the eye position and the gaze direction. */
export function mouthPoint(THREE, eye, forward) {
  const flat = new THREE.Vector3(forward.x, 0, forward.z);
  if (flat.lengthSq() < 1e-6) flat.set(0, 0, -1);
  return eye.clone().addScaledVector(flat.normalize(), EAT.mouthForward).add(new THREE.Vector3(0, -EAT.mouthDown, 0));
}

/** Dwell timer: true once the food has stayed close enough for long enough. */
export function createMouthTimer(dwell = EAT.dwell) {
  let time = 0;
  return {
    update(close, delta) {
      time = close ? time + delta : 0;
      if (time < dwell) return false;
      time = 0;
      return true;
    },
    reset() { time = 0; },
    get time() { return time; }
  };
}

function median(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

let sampler;
function texels(image, size = 16) {
  if (!image || typeof document === 'undefined') return null;
  const width = image.videoWidth ?? image.naturalWidth ?? image.width;
  const height = image.videoHeight ?? image.naturalHeight ?? image.height;
  if (!width || !height) return null;
  try {
    sampler ??= document.createElement('canvas');
    sampler.width = sampler.height = size;
    const context = sampler.getContext('2d', { willReadFrequently: true });
    context.clearRect(0, 0, size, size);
    context.drawImage(image, 0, 0, size, size);
    return context.getImageData(0, 0, size, size).data;
  } catch {
    return null;
  }
}

/**
 * Per-channel median of the visible colours of an object: texture texels
 * (multiplied by the material colour), vertex colours, or plain material
 * colours, each surface weighted by how many samples it gives. Returns an
 * sRGB THREE.Color.
 */
export function medianColor(THREE, object, fallback = 0xc89a63) {
  const r = [], g = [], b = [];
  const tint = new THREE.Color();
  const push = (red, green, blue) => { r.push(red); g.push(green); b.push(blue); };
  object?.updateWorldMatrix?.(true, true);
  object?.traverse?.(node => {
    if (!node.isMesh || node.visible === false) return;
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
      if (!material || material.visible === false) continue;
      tint.set(material.color ?? 0xffffff).convertLinearToSRGB();
      const data = texels(material.map?.image);
      if (data) {
        for (let i = 0; i < data.length; i += 4)
          if (data[i + 3] > 40) push(data[i] / 255 * tint.r, data[i + 1] / 255 * tint.g, data[i + 2] / 255 * tint.b);
        continue;
      }
      const colors = material.vertexColors && node.geometry?.attributes?.color;
      if (colors) {
        const step = Math.max(1, Math.floor(colors.count / 64));
        for (let i = 0; i < colors.count; i += step) {
          const vertex = new THREE.Color(colors.getX(i), colors.getY(i), colors.getZ(i)).convertLinearToSRGB();
          push(vertex.r * tint.r, vertex.g * tint.g, vertex.b * tint.b);
        }
        continue;
      }
      // A plain material counts as many samples as a small texture, so a big
      // untextured part is not outvoted by one textured detail.
      for (let i = 0; i < 16; i++) push(tint.r, tint.g, tint.b);
    }
  });
  const color = new THREE.Color();
  if (!r.length) return color.set(fallback);
  return color.setRGB(median(r), median(g), median(b), THREE.SRGBColorSpace);
}

/**
 * Pool of crumbs drawn as one instanced mesh. `burst` throws a spray in
 * `direction`, each crumb a slight variation of `color`, falling under gravity
 * and shrinking away.
 */
export function createCrumbBurst(THREE, parent, { count = 72, reduced = () => false } = {}) {
  const geometry = new THREE.IcosahedronGeometry(.0055, 0);
  const material = new THREE.MeshStandardMaterial({ roughness: .85, metalness: 0 });
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.name = 'Food crumbs';
  mesh.frustumCulled = false;
  mesh.count = 0;
  parent.add(mesh);
  const crumbs = Array.from({ length: count }, () => ({
    life: 0, age: 0, size: 1, position: new THREE.Vector3(), velocity: new THREE.Vector3(),
    spin: new THREE.Vector3(), rotation: new THREE.Euler()
  }));
  const color = new THREE.Color();
  const hsl = { h: 0, s: 0, l: 0 };
  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const inverse = new THREE.Quaternion();
  const local = new THREE.Vector3();
  let next = 0;
  let alive = 0;

  function burst(point, baseColor, direction, random = Math.random) {
    const amount = reduced() ? 14 : 30;
    parent.updateWorldMatrix(true, false);
    parent.getWorldQuaternion(inverse).invert();
    const origin = parent.worldToLocal(point.clone());
    const forward = local.copy(direction).applyQuaternion(inverse).setY(0);
    if (forward.lengthSq() < 1e-6) forward.set(0, 0, -1);
    forward.normalize();
    const side = new THREE.Vector3(-forward.z, 0, forward.x);
    baseColor.getHSL(hsl);
    for (let n = 0; n < amount; n++) {
      const index = next;
      const crumb = crumbs[index];
      next = (next + 1) % count;
      crumb.life = .75 + random() * .55;
      crumb.age = 0;
      crumb.size = .6 + random() * 1.1;
      crumb.position.copy(origin).addScaledVector(forward, .02 + random() * .03)
        .addScaledVector(side, (random() - .5) * .04);
      crumb.position.y += (random() - .5) * .02;
      crumb.velocity.copy(forward).multiplyScalar(.35 + random() * .65)
        .addScaledVector(side, (random() - .5) * .9);
      crumb.velocity.y = .15 + random() * .75;
      crumb.spin.set(random() * 14 - 7, random() * 14 - 7, random() * 14 - 7);
      crumb.rotation.set(random() * 6.3, random() * 6.3, random() * 6.3);
      color.setHSL(hsl.h + (random() - .5) * .03,
        THREE.MathUtils.clamp(hsl.s + (random() - .5) * .16, 0, 1),
        THREE.MathUtils.clamp(hsl.l + (random() - .5) * .2, .04, .96));
      mesh.setColorAt(index, color);
    }
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    tick(0);
  }

  function tick(delta) {
    alive = 0;
    let last = -1;
    for (let i = 0; i < count; i++) {
      const crumb = crumbs[i];
      if (crumb.age >= crumb.life) {
        matrix.makeScale(0, 0, 0);
        mesh.setMatrixAt(i, matrix);
        continue;
      }
      crumb.age += delta;
      crumb.velocity.y -= 3.6 * delta;
      crumb.velocity.multiplyScalar(Math.exp(-1.4 * delta));
      crumb.position.addScaledVector(crumb.velocity, delta);
      crumb.rotation.x += crumb.spin.x * delta;
      crumb.rotation.y += crumb.spin.y * delta;
      crumb.rotation.z += crumb.spin.z * delta;
      const fade = Math.max(0, 1 - Math.max(0, crumb.age / crumb.life - .6) / .4);
      scale.setScalar(crumb.size * fade);
      matrix.compose(crumb.position, quaternion.setFromEuler(crumb.rotation), scale);
      mesh.setMatrixAt(i, matrix);
      alive++;
      last = i;
    }
    mesh.count = last + 1;
    mesh.instanceMatrix.needsUpdate = true;
  }

  function dispose() {
    mesh.removeFromParent();
    geometry.dispose();
    material.dispose();
  }

  return { mesh, burst, tick, dispose, get alive() { return alive; } };
}

const crunchNoise = new WeakMap();
function noiseBuffer(context) {
  if (!crunchNoise.has(context)) {
    const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * .5), context.sampleRate);
    const samples = buffer.getChannelData(0);
    // Crackly noise: sparse sharp spikes over a soft bed, like breaking crumbs.
    for (let i = 0; i < samples.length; i++)
      samples[i] = (Math.random() * 2 - 1) * (Math.random() < .08 ? 1 : .35);
    crunchNoise.set(context, buffer);
  }
  return crunchNoise.get(context);
}

/**
 * Bite and chew sound: a loud crunch, then a few softer chews with a low,
 * mouth-closed thump under each.
 */
export function playEatSound(context, offset, { reduced = false, output = context.destination, volume = 1, spatial = false, own } = {}) {
  if (!context || context.state !== 'running') return;
  const base = context.currentTime + .005;
  const distance = spatial ? 0 : offset.length();
  const pan = spatial ? null : context.createStereoPanner();
  if (pan) pan.pan.value = Math.max(-.6, Math.min(.6, offset.x / Math.max(distance, .15)));
  const bus = context.createGain();
  bus.gain.value = (reduced ? .5 : 1) / (1 + distance * .5) * volume;
  if (pan) bus.connect(pan).connect(output);
  else bus.connect(output);
  const nodes = [bus];
  if (pan) nodes.push(pan);
  const chews = [[0, .30, 2300, 1], [.19, .16, 1500, .8], [.38, .14, 1250, .8], [.58, .11, 1050, .75], [.79, .08, 900, .7]];
  for (const [delay, level, center, length] of chews) {
    const at = base + delay + (delay ? (Math.random() - .5) * .04 : 0);
    const noise = context.createBufferSource();
    noise.buffer = noiseBuffer(context);
    const band = context.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = center * (.85 + Math.random() * .3);
    band.Q.value = .7;
    const crunch = context.createGain();
    const duration = .075 * length + Math.random() * .03;
    crunch.gain.setValueAtTime(.0001, at);
    crunch.gain.exponentialRampToValueAtTime(level, at + .006);
    crunch.gain.exponentialRampToValueAtTime(.0001, at + duration);
    noise.connect(band).connect(crunch).connect(bus);
    noise.start(at, Math.random() * .35, duration + .02);
    const thump = context.createOscillator();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(150, at);
    thump.frequency.exponentialRampToValueAtTime(70, at + .09);
    const body = context.createGain();
    body.gain.setValueAtTime(.0001, at);
    body.gain.exponentialRampToValueAtTime(level * .55, at + .012);
    body.gain.exponentialRampToValueAtTime(.0001, at + .11);
    thump.connect(body).connect(bus);
    thump.start(at);
    thump.stop(at + .12);
    nodes.push(noise, band, crunch, thump, body);
    own?.(() => { noise.stop(); thump.stop(); });
  }
  const disconnect = () => nodes.forEach(node => node.disconnect());
  const timer = setTimeout(disconnect, 1300);
  own?.(() => { clearTimeout(timer); disconnect(); });
  return true;
}
