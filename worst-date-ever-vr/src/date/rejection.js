import { DATE_CHARACTER_MODELS } from './character-models.mjs';
import { createEndingOverlay } from './ending-overlay.js';
import { createExitSound } from './exit-audio.mjs';
import { createDivider, createDust } from './exit-effects.js';
import { createExitCar } from './exit-cars.js';
import { createBicycle, createHorse } from './exit-rides.js';
import { buildParkSky } from './park-sky.js';
import { PARK_SKY } from './park-scene.js';
import { collectTextures } from './venue-warmup.mjs';
import { REJECTION_VARIANTS, rejectionPhrase } from './rejection-variants.mjs';
import { createRejectionActor, drive, ease, isCar, DEPART_TIME, REJECTION_DURATION } from './rejection-motion.mjs';
import { WEDDING_HORSE } from './wedding-horse.mjs';

export async function loadRejectionAssets(load, matchId) {
  const { room, ride } = REJECTION_VARIANTS[matchId];
  const [character, { scene: environment }, horse] = await Promise.all([
    load('Characters/' + DATE_CHARACTER_MODELS[matchId] + '.glb'),
    load(room), ride === 'horse' ? load(WEDDING_HORSE) : undefined
  ]);
  return { character, environment, horse: horse?.scene };
}

export function createRejection(THREE, { camera, matchId, character, environment, horse, isVr, reducedEffects,
  audioContext, onFinish, seed, detail }) {
  const variant = REJECTION_VARIANTS[matchId];
  const { ride } = variant;
  const car = isCar(ride);
  const group = new THREE.Group();
  group.name = 'Rejection · ' + matchId;
  const sound = createExitSound(ride, audioContext);
  const partner = createRejectionActor(THREE, character, variant);
  const vehicle = car ? createExitCar(THREE, ride === 'porsche') :
    ride === 'horse' ? createHorse(THREE, horse) : createBicycle(THREE);
  vehicle.seat.name = 'Rider seat';
  const divider = car ? createDivider(THREE,group,ride === 'porsche') : null;
  const dust = createDust(THREE,group,car);
  const shade = contactShadow(THREE), vehicleShade = contactShadow(THREE);
  vehicleShade.scale.set(car ? 2.75 : 1.3, car ? 7.9 : 3.85, 1);
  vehicle.root.add(vehicleShade);
  const [x,y,z] = variant.offset;
  // Widen the aisle only in this duplicate of the venue.
  const width = car ? 1.35 : ride === 'horse' ? 2.3 : 1;
  environment.scale.x *= width;
  environment.position.set(x * width,y,z + 1.2);
  if (car) clearAisle(THREE, environment, ride === 'porsche');
  group.add(environment, partner.actor, shade, vehicle.root);
  if (ride === 'bike') buildParkSky(THREE, group, PARK_SKY, { skyline: false });
  const key = new THREE.DirectionalLight(variant.key, 2.15);
  key.position.set(-2.5, 3.6, 2.8);
  const rim = new THREE.DirectionalLight(0xffdfed, 1.55);
  rim.position.set(1.6, 2, -3);
  group.add(key, rim, new THREE.HemisphereLight(0xfff8f2, 0xb39aac, 1.85));
  const lens = camera.children.find(child => child.isPerspectiveCamera);
  const wideShot = () => isVr() || reducedEffects();
  const player = new THREE.Vector3(), facing = new THREE.Vector3();
  const overlay = createEndingOverlay(THREE, { camera, duration: REJECTION_DURATION,
    rejection: true, phrase: rejectionPhrase(matchId, seed), detail, isVr, onFinish });
  overlay.veil.material.opacity = 0;
  let previous;

  function activate() {
    const scene = group.parent;
    previous = { scene, background: scene.background, fog: scene.fog };
    scene.background = new THREE.Color(variant.sky);
    scene.fog = new THREE.FogExp2(variant.sky, car ? .058 : .051);
    overlay.activate();
    animate(0);
  }

  function frame(time, gentle) {
    const wide = gentle ? 1 : ease(time,.8,1.98);
    const close = gentle ? 0 : ease(time,3,4.19) * (1 - ease(time,DEPART_TIME-.14,DEPART_TIME+1.12));
    const follow = gentle ? 0 : ease(time,DEPART_TIME+.09,DEPART_TIME+1.83);
    const base = car ? 2.86 : ride === 'horse' ? 2.35 : 1.95;
    const back = Math.min(4.32, Math.max(base + (gentle ? .21 : 0), (car ? 2.97 : 1.89) / (lens?.aspect || 1)));
    const approach = car && !gentle ? ease(time,1.33,2.09) * (1 - ease(time,2.35,3.48)) : 0;
    // Track across to the driver's side while the door is open.
    const board = car && !gentle ? ease(time,2.34,3.85) * (1 - ease(time,5.01,6.29)) : 0;
    player.set(-follow*.78 + approach*.37 + board*2.05, 1.235+.108*wide+.32*board,
      1.22 + (back-1.22)*wide - close*(car ? .24 : .32) - board*.38);
    const pitch = gentle ? -.024 : .047 - (car ? .182 : .133) * wide
      + (ride === 'horse' ? .155 : car ? .043 : .089) * close - board*.204;
    const yaw = follow*.13 - approach*.057 + (car ? wide*.055 : 0) + board*.383;
    facing.set(-Math.sin(yaw)*Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw)*Math.cos(pitch));
    if (!isVr()) {
      camera.position.copy(player);
      camera.rotation.set(pitch,yaw,0,'YXZ');
    }
  }

  function animate(time) {
    const gentle = wideShot();
    frame(time, gentle);
    const movement = drive(ride, vehicle, time, gentle);
    divider?.(time, gentle);
    dust(time, gentle);
    partner.update(time, vehicle, movement, gentle);
    shade.position.set(partner.actor.position.x,.014,partner.actor.position.z);
    shade.material.opacity = 1 - ease(movement.aboard,0,.55);
    shade.visible = shade.material.opacity > 0;
  }

  function tick(dt) {
    const elapsed = overlay.tick(dt);
    if (elapsed == null) return sound?.stop();
    sound?.update(elapsed, wideShot());
    animate(elapsed);
  }

  function dispose() {
    if (previous) {
      previous.scene.background = previous.background;
      previous.scene.fog = previous.fog;
    }
    sound?.stop();
    overlay.dispose();
    partner.dispose();
    group.removeFromParent();
    const resources = new Set(collectTextures(group));
    group.traverse(node => {
      if (node.isInstancedMesh) resources.add(node);
      if (node.geometry) resources.add(node.geometry);
      if (node.skeleton) resources.add(node.skeleton);
      if (node.material) for (const material of [].concat(node.material)) resources.add(material);
    });
    for (const resource of resources) resource.dispose();
  }

  player.set(0,1.235,1.22);
  facing.set(0,.047,-1).normalize();
  return { kind: 'rejection', group, activate, tick, hold: overlay.hold, dispose,
    get player() { return player.clone().setY(0); },
    get seatHeight() { return player.y; },
    facing };
}

function contactShadow(THREE) {
  const canvas = Object.assign(document.createElement('canvas'), { width: 64, height: 64 });
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, '#27182ebd');
  gradient.addColorStop(1, '#27182e00');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(.90, .60),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(canvas), transparent: true, depthWrite: false }));
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = .012;
  return mesh;
}

// The restaurant GLBs batch tables and architecture together. Filter only
// the furniture in the exit lane, keeping the floor, walls and lamps.
function clearAisle(T, environment, sushi) {
  environment.updateMatrixWorld(true);
  const point = new T.Vector3();
  environment.traverse(node => {
    if (!node.isMesh || !node.geometry.index) return;
    const geometry = node.geometry;
    const index = geometry.index;
    const positions = geometry.attributes.position;
    const inside = new Uint8Array(positions.count);
    const inverse = node.matrixWorld.clone().invert();
    let extended = false;
    for (let i=0; i<inside.length; i++) {
      point.fromBufferAttribute(positions, i).applyMatrix4(node.matrixWorld);
      // The sushi room ends at z=2.92. Make space behind the camera for
      // head tracking and the longer shot needed on a portrait display.
      if (sushi && point.z > 2.45) {
        point.z += 2.3;
        point.applyMatrix4(inverse);
        positions.setXYZ(i, point.x, point.y, point.z);
        extended = true;
        continue;
      }
      if (point.z < -5.1 || point.z > 2.39 || point.x > 4.5 || point.x < -6.2) continue;
      if (point.y > .02 && point.y < 1.52) inside[i] = 1;
    }
    if (extended) {
      positions.needsUpdate = true;
      geometry.computeBoundingBox();
      geometry.computeBoundingSphere();
    }
    const kept = [];
    for (let i=0; i<index.count; i+=3) {
      const a=index.getX(i), b=index.getX(i+1), c=index.getX(i+2);
      if (!inside[a] && !inside[b] && !inside[c]) kept.push(a,b,c);
    }
    if (kept.length !== index.count) geometry.setIndex(kept);
  });
}
