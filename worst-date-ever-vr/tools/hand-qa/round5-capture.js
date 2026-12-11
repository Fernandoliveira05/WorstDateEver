// Round 5 phone evidence: the laser leaving the index fingertip while the other
// hand holds the phone, and the controller thumb at rest vs pressing a button.
// Run in the hand-QA page (?assetQA=bedroom-phone) after the bedroom is ready:
//   (await import('/tools/hand-qa/round5-capture.js')).captureRound5()
import { controllerFingerTargets } from '../../src/controller-fingers.mjs';
import { phoneGrip, phoneHold } from '../../src/grip-pose.mjs';
import { loadBrandArt } from '../../src/brand-art.js';
import { createPhoneScreenMenu } from '../../src/cinematic/phone-screen-menu.js';

function snapshotHand(T, source) {
  source.updateMatrixWorld(true);
  const index = source.geometry.index;
  const positions = new Float32Array(index.count * 3);
  const point = new T.Vector3();
  for (let i = 0; i < index.count; i++)
    source.getVertexPosition(index.getX(i), point).applyMatrix4(source.matrixWorld).toArray(positions, i * 3);
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return new T.Mesh(geometry, source.material);
}

function copyModel(source) {
  const saved = new Map();
  source.traverse(item => { saved.set(item, item.userData); item.userData = {}; });
  try { return source.clone(true); } finally { for (const [item, data] of saved) item.userData = data; }
}

export async function captureRound5({ menuHint = false } = {}) {
  const T = AFRAME.THREE;
  const scene = document.querySelector('a-scene');
  const game = scene.components['wde-bedroom'].bedroom;
  await game.avatar.ready;
  game.menu.close();
  game.avatar.setImmersive(true);
  scene.pause();
  scene.renderer.setAnimationLoop(null);
  const prop = game.scenePhysics.props.get('wde_51');
  const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(584, 464);
  renderer.toneMapping = T.ACESFilmicToneMapping;
  const studio = new T.Scene();
  studio.background = new T.Color(0x35273a);
  studio.add(new T.HemisphereLight(0xffead5, 0x9a8ea3, 2.3));
  const lamp = new T.DirectionalLight(0xffe4c7, 2.2);
  lamp.position.set(1, 3, 1);
  studio.add(lamp);
  const camera = new T.PerspectiveCamera(34, 584 / 464, .01, 20);
  const eye = new T.PerspectiveCamera();
  eye.position.set(0, 1.6, 0);
  eye.lookAt(0, 1.3, -.4);
  eye.updateMatrixWorld(true);
  const saved = [];

  function placePhone(position, quaternion) {
    prop.body.position.copy(position);
    prop.body.quaternion.copy(quaternion);
    prop.object.position.copy(prop.object.parent.worldToLocal(position.clone()));
    prop.object.quaternion.copy(prop.object.parent.getWorldQuaternion(new T.Quaternion()).invert().multiply(quaternion));
    prop.object.updateWorldMatrix(true, true);
  }

  async function shoot(name, extras, from, at, metadata) {
    const meshes = [];
    game.avatar.handRig.traverse(node => {
      if (node.isSkinnedMesh && node.visible) { const hand = snapshotHand(T, node); studio.add(hand); meshes.push(hand); }
    });
    for (const item of extras) studio.add(item);
    camera.position.copy(from);
    camera.lookAt(at);
    renderer.render(studio, camera);
    studio.remove(...meshes, ...extras);
    const image = renderer.domElement.toDataURL('image/png').split(',')[1];
    const response = await fetch('/__asset_qa/capture?asset=bedroom-phone&name=' + name, {
      method: 'POST', body: JSON.stringify({ image, metadata: { engine: 'A-Frame / Three.js r' + T.REVISION,
        renderer: 'WebGL', scene: 'round 5 bench', input_mode: 'synthetic-controller', units: 'meters',
        camera_position: camera.position.toArray(), ...metadata } })
    });
    if (!response.ok) throw new Error(await response.text());
    saved.push(name + '.png');
  }

  const resting = controllerFingerTargets({ thumbTouch: true });
  let screenMenu = null;
  if (menuHint) {
    // The opening's phone main menu, painted on the real screen.
    const artwork = loadBrandArt('/assets/bedroom/BrandBoard.png');
    await artwork;
    screenMenu = createPhoneScreenMenu({ phone: game.phone, artwork });
    screenMenu.show('menu');
    screenMenu.tick(2);
    await new Promise(resolve => setTimeout(resolve, 100));
    game.phone.draw();
  }
  game.avatar.tick(eye, {}, .016);
  const scale = game.avatar.handRig.getWorldScale(new T.Vector3()).x;

  // --- Laser: one hand holds the phone facing the eye, the other points at it.
  for (const holding of ['left', 'right']) {
    const pointer = holding === 'left' ? 'right' : 'left';
    const mirror = holding === 'left' ? -1 : 1;
    const phoneAt = new T.Vector3(mirror * .07, 1.33, -.38);
    const back = phoneAt.clone().sub(eye.position).normalize();
    const right = new T.Vector3(0, 1, 0).cross(back).normalize();
    const up = back.clone().cross(right);
    const phoneRotation = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(right, up, back));
    placePhone(phoneAt, phoneRotation);
    const hold = phoneHold(T, holding, scale);
    const holdingPose = { position: hold.position.clone().applyQuaternion(phoneRotation).add(phoneAt),
      orientation: phoneRotation.clone().multiply(hold.quaternion), heldBody: prop.body, preset: 'phone' };
    const check = phoneGrip(T, holdingPose.position, holdingPose.orientation, holding, scale);
    const target = game.phone.screen.localToWorld(new T.Vector3(0, -.03, 0));
    // Aim the pointing hand so its finger ray hits the button.
    const pointerPose = { position: new T.Vector3(-mirror * .16, 1.16, -.08), anchored: true, pointing: true, squeeze: 0,
      orientation: new T.Quaternion().setFromEuler(new T.Euler(.2, -mirror * .9, mirror * 1.3)),
      fingerCurls: resting.curls, thumbRaise: resting.thumbRaise };
    for (let i = 0; i < 60; i++) {
      const ray = game.avatar.pointerRay(pointer, pointerPose);
      pointerPose.orientation.premultiply(new T.Quaternion().setFromUnitVectors(ray.direction,
        target.clone().sub(ray.origin).normalize()));
    }
    const ray = game.avatar.pointerRay(pointer, pointerPose);
    const tips = game.avatar.tick(eye, { [holding]: holdingPose, [pointer]: pointerPose }, .016);
    const normal = new T.Vector3(0, 0, 1).applyQuaternion(game.phone.screen.getWorldQuaternion(new T.Quaternion()));
    const plane = new T.Plane().setFromNormalAndCoplanarPoint(normal, game.phone.screen.getWorldPosition(new T.Vector3()));
    const hit = new T.Ray(ray.origin, ray.direction).intersectPlane(plane, new T.Vector3());
    const length = hit ? hit.distanceTo(ray.origin) : .4;
    const beam = new T.Mesh(new T.CylinderGeometry(.0012, .0012, length, 8),
      new T.MeshBasicMaterial({ color: 0xff4fd8, toneMapped: false }));
    beam.position.copy(ray.origin).addScaledVector(ray.direction, length / 2);
    beam.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), ray.direction);
    const dot = new T.Mesh(new T.SphereGeometry(.0035, 12, 8), new T.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }));
    dot.position.copy(hit ?? ray.origin);
    const phone = copyModel(prop.object);
    phone.matrixAutoUpdate = false;
    phone.matrix.copy(prop.object.matrixWorld);
    const center = ray.origin.clone().lerp(phoneAt, .45);
    const metadata = { holding, pointer, laser_origin: ray.origin.toArray(), laser_direction: ray.direction.toArray(),
      drawn_index_tip: tips[pointer]?.toArray(), origin_to_tip_m: tips[pointer] ? tips[pointer].distanceTo(ray.origin) : null,
      screen_hit: hit?.toArray() ?? null, phone_target_error_m: check.position.distanceTo(phoneAt) };
    if (menuHint) {
      await shoot(`menu_hint_${holding}_holds_phone`, [phone], phoneAt.clone().addScaledVector(back, -.46), phoneAt, metadata);
      const hintAt = game.phone.screen.localToWorld(new T.Vector3(0, -.075, 0));
      await shoot(`menu_hint_${holding}_holds_text`, [phone], hintAt.clone().addScaledVector(back, -.11), hintAt, metadata);
      await shoot(`menu_hint_laser_${pointer}_points_${holding}_holds`, [phone, beam, dot],
        eye.position.clone().add(new T.Vector3(-mirror * .08, .06, .30)), center, metadata);
      continue;
    }
    await shoot(`laser_${pointer}_points_${holding}_holds`, [phone, beam, dot], eye.position.clone().add(new T.Vector3(-mirror * .08, .06, .30)), center, metadata);
    await shoot(`laser_${pointer}_points_${holding}_holds_side`, [phone, beam, dot],
      center.clone().add(new T.Vector3(-mirror * .55, .22, .30)), center, metadata);
  }

  if (menuHint) { screenMenu.release(); return saved; }
  // --- Thumb at rest vs pressing a face button, free and pointing.
  placePhone(new T.Vector3(0, -5, 0), new T.Quaternion());
  const position = new T.Vector3(.1, 1.25, -.35);
  const orientation = new T.Quaternion().setFromEuler(new T.Euler(.1, -.4, 1.45));
  for (const [state, input] of [['touched', { thumbTouch: true }], ['pressed', { thumbTouch: true, thumbPress: 1 }]]) {
    for (const pointing of [false, true]) {
      const { curls, thumbRaise } = controllerFingerTargets({ ...input, grip: pointing ? 0 : .7 });
      game.avatar.tick(eye, { right: { position, orientation, anchored: true, pointing, squeeze: 0,
        fingerCurls: curls, thumbRaise, thumbPress: input.thumbPress ?? 0 } }, .016);
      // From the thumb side of the hand, slightly palmar.
      const from = new T.Vector3(.26, .09, -.07).applyQuaternion(orientation).add(position);
      await shoot(`thumb_right_${pointing ? 'pointing' : 'grip'}_${state}`, [], from,
        new T.Vector3(.03, .01, -.08).applyQuaternion(orientation).add(position),
        { thumb_curl: curls[0], state, pointing });
    }
  }
  return saved;
}
