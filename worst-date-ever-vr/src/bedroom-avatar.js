import { createStandaloneHand } from './avatar-hands.js';
import { fitCharacter } from './bedroom-scenery.js';
import { mergeCharacterSkins } from './date/character-merge.mjs';
import { shareSkeletons } from './date/skeleton-share.mjs';
import { findClip } from './date/npc-animation.js';
import { PLAYER_HAND_COLOR } from './xr-hands.mjs';

export function createAvatar(THREE, root, load, loadHand) {
  const avatar = new THREE.Group();
  avatar.name = 'Avatar do jogador';
  root.add(avatar);
  const handRig = new THREE.Group();
  avatar.add(handRig);
  const hands = [];
  const ready = Promise.all(['left', 'right'].map(async (side, index) => {
    const { scene } = await loadHand(side);
    const hand = createStandaloneHand(THREE, scene, index ? 'R' : 'L');
    scene.traverse(mesh => {
      if (mesh.isSkinnedMesh) mesh.material.color.set(PLAYER_HAND_COLOR);
    });
    handRig.add(scene);
    hands[index] = hand;
  })).catch(console.error);
  // Teammate-authored bodies only. Each identity has three outfit options,
  // drawn from the non-date team models so the mirror reflection never clones
  // one of the four dates.
  const outfits = {
    male: ['ParkCap', 'BarGuest', 'Tiago'],
    female: ['ParkRedhead', 'BarBlond', 'Yuki']
  };
  const models = new Map();
  const headPosition = new THREE.Vector3();
  const eyeVector = new THREE.Vector3();
  const previous = new THREE.Vector3();
  const step = new THREE.Vector3();
  const floor = new THREE.Vector3();
  const heading = new THREE.Vector3();
  let activeKey;
  let current;
  let initialized = false;
  let walking = false;
  let immersive = false;

  function activate(identity, outfit = 0) {
    const key = (outfits[identity] ?? outfits.male)[outfit] ?? outfits.male[0];
    if (activeKey === key) return;
    activeKey = key;
    if (!models.has(key)) {
      const pending = load(`Characters/${key}.glb`).then(({ scene: model, animations }) => {
        const group = new THREE.Group();
        fitCharacter(THREE, group, model, 1.7);
        avatar.add(group);
        group.visible = false;
        const bones = {};
        model.traverse(object => {
          object.layers.set(26);
          if (object.isBone) bones[object.name.replace(/([LR])$/, '.$1').replace(/\.\./g, '.')] = object;
        });
        // The avatar body is a distant figure in the mirror, not a face-rigged
        // date character: share the skeleton and merge its 12 flat-colour
        // skinned pieces into one draw call (character-merge.mjs).
        shareSkeletons(model);
        const mergedAvatar = mergeCharacterSkins(THREE, model, { name: `${key} merged` }).mesh;
        mergedAvatar?.layers.set(26);
        const mixer = new THREE.AnimationMixer(model);
        // The GLB clip names carry no `Armature|` prefix; the old /\|Walk$/
        // never matched, so the mirror body had no Idle or Walk at all.
        const walk = findClip(animations, 'walk');
        const idle = findClip(animations, 'idle');
        const clips = { walk: walk && mixer.clipAction(walk), idle: idle && mixer.clipAction(idle) };
        const named = (name, side) => bones[`${name}.${side}`] || bones[`${name}_${side}`] ||
          Object.values(bones).find(o => o.name.toLowerCase().replace(/[^a-z]/g, '') === (name + side).toLowerCase());
        const arms = ['L', 'R'].map(side => ({
          upper: named('UpperArm', side), lower: named('LowerArm', side), wrist: named('Wrist', side),
          pole: new THREE.Vector3(side === 'L' ? -.34 : .34, -.64, .12)
        }));
        const skull = bones.Head;
        return { group, mixer, clips, skull, arms };
      });
      models.set(key, pending);
    }
    models.get(key).then(model => {
      if (activeKey !== key || current === model) return;
      if (current) {
        current.group.visible = false;
      }
      current = model;
      model.group.visible = true;
      model.clips.idle?.reset().play();
      walking = false;
    }).catch(console.error);
  }

  function bendArm(arm, point) {
    if (!arm.upper || !arm.lower || !arm.wrist || !point) return;
    const a = arm.upper.getWorldPosition(new THREE.Vector3());
    const b = arm.lower.getWorldPosition(new THREE.Vector3());
    const c = arm.wrist.getWorldPosition(new THREE.Vector3());
    const l1 = a.distanceTo(b);
    const l2 = b.distanceTo(c);
    const line = point.clone().sub(a);
    const distance = THREE.MathUtils.clamp(line.length(), Math.abs(l1 - l2) + .004, l1 + l2 - .005);
    line.normalize();
    const pole = arm.pole.clone().applyQuaternion(avatar.quaternion);
    pole.addScaledVector(line, -pole.dot(line)).normalize();
    const along = (l1 * l1 + distance * distance - l2 * l2) / (2 * distance);
    const lift = Math.sqrt(Math.max(0, l1 * l1 - along * along));
    const elbow = a.clone().addScaledVector(line, along).addScaledVector(pole, lift);
    function aim(bone, from, old, target) {
      const tilt = new THREE.Quaternion().setFromUnitVectors(old.clone().sub(from).normalize(),
        target.clone().sub(from).normalize());
      const parentQ = bone.parent.getWorldQuaternion(new THREE.Quaternion());
      const worldQ = bone.getWorldQuaternion(new THREE.Quaternion()).premultiply(tilt);
      bone.quaternion.copy(parentQ.invert().multiply(worldQ));
      bone.updateMatrixWorld(true);
    }
    aim(arm.upper, a, b, elbow);
    const actual = arm.lower.getWorldPosition(new THREE.Vector3());
    const grip = arm.wrist.getWorldPosition(new THREE.Vector3());
    aim(arm.lower, actual, grip, a.addScaledVector(line, distance));
  }

  function tick(camera, grips, delta, showHands = immersive) {
    const showHand = side => typeof showHands === 'object' ? Boolean(showHands[side]) : showHands;
    camera.getWorldPosition(headPosition);
    camera.getWorldDirection(eyeVector);
    floor.set(headPosition.x, 0, headPosition.z);
    if (!initialized) { previous.copy(floor); initialized = true; }
    step.copy(floor).sub(previous);
    previous.copy(floor);
    if (current) {
      const threshold = step.length() / Math.max(delta, .001);
      const moving = threshold > .17 && threshold < 5;
      if (walking !== moving) {
        (walking ? current.clips.walk : current.clips.idle)?.fadeOut(.12);
        (moving ? current.clips.walk : current.clips.idle)?.reset().fadeIn(.12).play();
        walking = moving;
      }
      current.mixer.update(delta * (walking ? THREE.MathUtils.clamp(threshold, .55, 1.65) : 1));
    }
    avatar.position.copy(floor);
    heading.copy(eyeVector).setY(0).normalize();
    const yaw = Math.atan2(heading.x, heading.z);
    avatar.rotation.y = yaw;
    avatar.scale.setScalar(THREE.MathUtils.clamp(headPosition.y / 1.59, .75, 1.28));
    avatar.updateWorldMatrix(true, true);
    if (current?.skull) current.skull.rotateX(THREE.MathUtils.clamp(eyeVector.y, -.65, .65) * .65);
    // The first-person hands load separately from the mirror body. Render them
    // even while the body is still loading (or unavailable), so tracked hands
    // are never tied to the body asset being ready.
    const fingertips = {};
    for (const [index, side] of ['left','right'].entries()) {
      const pose = grips[side];
      if (current) bendArm(current.arms[index], pose?.position);
      const visible = showHand(side) && pose && headPosition.distanceToSquared(pose.position) >= .13 ** 2;
      fingertips[side] = hands[index]?.update(pose, visible);
    }
    return fingertips;
  }

  function setImmersive(enabled) {
    immersive = enabled;
    if (!enabled) for (const hand of hands) hand?.update(null, false);
  }

  // The laser ray of the hand drawn for `pose` (avatar-hands.js pointerRay).
  function pointerRay(side, pose) {
    return hands[side === 'left' ? 0 : 1]?.pointerRay(pose) ?? null;
  }

  // Pose only the hands (the opening's phone menu), leaving the body alone.
  function poseHands(grips, visible = true) {
    const fingertips = {};
    for (const [index, side] of ['left', 'right'].entries())
      fingertips[side] = hands[index]?.update(grips?.[side] ?? null, Boolean(visible && grips?.[side]));
    return fingertips;
  }

  return { activate, tick, setImmersive, ready, handRig, pointerRay, poseHands, object: avatar };
}
