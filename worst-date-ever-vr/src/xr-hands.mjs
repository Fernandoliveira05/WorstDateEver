import { HAND_JOINTS } from './hand-pose.mjs';

const SKIN = 0xd7a57e;

/**
 * Apply the rig-local WebXR joint matrices to a standard flat WebXR hand
 * skeleton. The generic hand model has one bone per joint, named by joint, so
 * this is a direct one-to-one copy: every finger moves from its real joints.
 */
export function applyJointTransforms(bones, matrices) {
  for (const [index, bone] of bones) {
    const matrix = matrices?.[index];
    if (matrix) matrix.decompose(bone.position, bone.quaternion, bone.scale);
  }
}

/**
 * Loads the standard WebXR articulated hand models. They live under the XR rig
 * because the pipeline's jointMatrices are in the renderer reference space.
 */
export function createXrHands(THREE, loader, parent, baseUrl) {
  const root = new THREE.Group();
  root.name = 'XR articulated hands';
  parent.add(root);
  const hands = { left: null, right: null };

  function load(side) {
    return loader.loadAsync(`${baseUrl}${side}.glb`).then(gltf => {
      const model = gltf.scene;
      model.name = `XR ${side} articulated hand`;
      model.visible = false;
      const bones = new Map();
      model.traverse(object => {
        const index = HAND_JOINTS.indexOf(object.name);
        if (index >= 0) bones.set(index, object);
        if (!object.isMesh) return;
        object.frustumCulled = false;
        object.castShadow = false;
        object.receiveShadow = false;
        object.renderOrder = 2;
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of materials) {
          material.color?.set(SKIN);
          if ('roughness' in material) material.roughness = .82;
          if ('metalness' in material) material.metalness = 0;
        }
      });
      root.add(model);
      hands[side] = { model, bones };
    });
  }

  const ready = Promise.all([load('left'), load('right')]);

  function update(side, hand, visible = true) {
    const item = hands[side];
    if (!item) return false;
    const show = Boolean(visible && hand?.active && hand.jointMatrices?.length);
    item.model.visible = show;
    if (!show) return false;
    applyJointTransforms(item.bones, hand.jointMatrices);
    return true;
  }

  /**
   * Fallback/primary source: Three's WebXR controller hand space. It is updated
   * by WebXRManager from XRFrame.getJointPose every rendered frame, so it does
   * not depend on the custom interaction pipeline being healthy.
   */
  function updateFromSpace(side, space, visible = true) {
    const item = hands[side];
    if (!item) return false;
    const joints = space?.joints;
    const show = Boolean(visible && space?.visible && joints?.wrist);
    item.model.visible = show;
    if (!show) return false;
    for (const [index, bone] of item.bones) {
      const joint = joints[HAND_JOINTS[index]];
      if (!joint) continue;
      bone.position.copy(joint.position);
      bone.quaternion.copy(joint.quaternion);
      bone.scale.copy(joint.scale);
    }
    return true;
  }

  function hide() {
    for (const item of Object.values(hands)) if (item) item.model.visible = false;
  }

  function dispose() {
    hide();
    for (const item of Object.values(hands)) {
      item?.model.traverse(object => {
        object.geometry?.dispose?.();
        if (Array.isArray(object.material)) object.material.forEach(material => material.dispose?.());
        else object.material?.dispose?.();
      });
    }
    root.removeFromParent();
  }

  function isVisible(side) { return Boolean(hands[side]?.model.visible); }

  return { root, hands, ready, update, updateFromSpace, isVisible, hide, dispose,
    get visible() { return Boolean(hands.left?.model.visible || hands.right?.model.visible); } };
}
