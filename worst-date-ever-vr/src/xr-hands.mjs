import { HAND_JOINTS, INDEX_TIP_INDEX, WRIST_INDEX } from './hand-pose.mjs';

// The player's own hands are stylised violet, matching the minigame accent
// (0xb995ff). Shared by the XR articulated hands and the mirror avatar's
// standalone hands so both stay the same colour.
export const PLAYER_HAND_COLOR = 0xb995ff;
const SKIN = PLAYER_HAND_COLOR;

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

// The hand has only 25 bones, so the compatibility shader can read them
// directly as uniforms instead of sampling a floating-point bone texture.
function useHandBoneUniforms(mesh, materials) {
  const skeleton = mesh.skeleton;
  const count = skeleton.bones.length;
  const matrices = { value: new Float32Array(count * 16) };
  for (const material of materials) {
    material.customProgramCacheKey = () => 'xr-hand-bone-uniforms:' + count;
    material.onBeforeCompile = shader => {
      shader.uniforms.xrHandBones = matrices;
      shader.vertexShader = shader.vertexShader.replace('#include <skinning_pars_vertex>', `
        #ifdef USE_SKINNING
          uniform mat4 bindMatrix;
          uniform mat4 bindMatrixInverse;
          uniform mat4 xrHandBones[ ${count} ];
          mat4 getBoneMatrix(const in float index) {
            return xrHandBones[int(index)];
          }
        #endif
      `);
    };
  }
  mesh.onBeforeRender = () => {
    matrices.value.set(skeleton.boneMatrices.subarray(0, matrices.value.length));
  };
}

/**
 * Loads the standard WebXR articulated hand models. They live under the XR rig
 * because the pipeline's jointMatrices are in the renderer reference space.
 */
export function createXrHands(THREE, loader, parent, baseUrl, { enabled = false, uniformSkinning = false, trace = null } = {}) {
  const root = new THREE.Group();
  root.name = 'XR articulated hands';
  if (enabled) parent.add(root);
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
        if (uniformSkinning && object.isSkinnedMesh && object.skeleton.bones.length === HAND_JOINTS.length)
          useHandBoneUniforms(object, materials);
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

  const ready = Promise.all(enabled ? [load('left'), load('right')] : []);

  const unit = new THREE.Vector3(1, 1, 1);
  const inverseRig = new THREE.Matrix4();
  const adjustment = new THREE.Matrix4();
  const tracked = new THREE.Matrix4();
  const corrected = new THREE.Matrix4();
  function update(side, hand, visible = true, correction = null) {
    const item = hands[side];
    if (!item) return false;
    const show = Boolean(visible && hand?.active && hand.jointMatrices?.length);
    item.model.visible = show;
    if (!show) return false;
    if (correction) {
      // Move the tracked pose into the collision wrist's frame, then clip
      // articulated joint positions where they extend beyond the proxy.
      root.updateWorldMatrix(true, false);
      inverseRig.copy(root.matrixWorld).invert();
      tracked.compose(correction.fromPosition, correction.fromRotation, unit).invert();
      adjustment.compose(correction.position, correction.rotation, unit)
        .multiply(tracked).multiply(root.matrixWorld).premultiply(inverseRig);
      const joints = [], points = [];
      for (const [index, bone] of item.bones) {
        const joint = hand.jointMatrices[index];
        if (!joint) continue;
        corrected.multiplyMatrices(adjustment, joint);
        corrected.decompose(bone.position, bone.quaternion, bone.scale);
        if (correction.clipProbes && index !== WRIST_INDEX) {
          joints.push(bone);
          points.push(bone.position.clone().applyMatrix4(root.matrixWorld));
        }
      }
      if (points.length) {
        const safe = correction.clipProbes(points);
        joints.forEach((bone, i) => bone.position.copy(safe[i]).applyMatrix4(inverseRig));
      }
    } else applyJointTransforms(item.bones, hand.jointMatrices);
    if (trace?.active) trace.handSample(side, item.bones.get(WRIST_INDEX)?.position, item.bones.get(INDEX_TIP_INDEX)?.position);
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

  return { root, hands, ready, update, hide, dispose,
    get visible() { return Boolean(hands.left?.model.visible || hands.right?.model.visible); } };
}
