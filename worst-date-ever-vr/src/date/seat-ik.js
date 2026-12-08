export const cushionTop = .46 + .095 / 2;

export function kneePoint(THREE, hip, ankle, upper, lower, forward) {
  const line = ankle.clone().sub(hip);
  const distance = THREE.MathUtils.clamp(line.length(), Math.abs(upper - lower) + .002, upper + lower - .002);
  line.normalize();
  const pole = forward.clone().addScaledVector(line, -forward.dot(line)).normalize();
  const along = (upper * upper - lower * lower + distance * distance) / (2 * distance);
  const bend = Math.sqrt(Math.max(0, upper * upper - along * along));
  return hip.clone().addScaledVector(line, along).addScaledVector(pole, bend);
}

export function createSeatPose(THREE, actor, bones, { seatTop = cushionTop, floorSeat = false } = {}) {
  const legs = ['L','R'].map(side => ({
    thigh: bones['UpperLeg' + side], shin: bones['LowerLeg' + side], foot: bones['Foot' + side],
    side: side === 'L' ? -1 : 1
  })).filter(leg => leg.thigh && leg.shin && leg.foot);
  for (const leg of legs) {
    leg.end = leg.shin.children.find(child => child === leg.foot || /end$/i.test(child.name));
    if (leg.end) continue;
    const ankle = leg.foot.getWorldPosition(new THREE.Vector3());
    leg.end = new THREE.Object3D();
    leg.end.position.copy(leg.shin.worldToLocal(ankle));
    leg.shin.add(leg.end);
  }
  const saved = legs.flatMap(leg => [leg.thigh, leg.shin, leg.foot].map(bone =>
    [bone, bone.quaternion.clone(), bone.position.clone()]));
  let posed = false;
  function reset() {
    if (!posed) return;
    for (const [bone, rotation, position] of saved) {
      bone.quaternion.copy(rotation);
      bone.position.copy(position);
    }
    posed = false;
  }
  const position = bone => bone.getWorldPosition(new THREE.Vector3());
  const rotation = bone => bone.getWorldQuaternion(new THREE.Quaternion());
  function setRotation(bone, world) {
    bone.quaternion.copy(rotation(bone.parent).invert().multiply(world));
    // The parent is current; only this bone's subtree needs refreshing. The
    // old `true` re-walked the actor up to the venue root for every leg bone.
    bone.updateWorldMatrix(false, true);
  }
  function aim(bone, endpoint, goal) {
    const origin = position(bone);
    const tilt = new THREE.Quaternion().setFromUnitVectors(position(endpoint).sub(origin).normalize(), goal.clone().sub(origin).normalize());
    setRotation(bone, rotation(bone).premultiply(tilt));
  }

  // Returns how far the actor root was lowered onto the seat, so a caller
  // that skips some animation frames can keep the root on the cushion.
  function apply(amount) {
    if (!legs.length || !amount) return 0;
    posed = true;
    for (const [bone, before, position] of saved) {
      before.copy(bone.quaternion);
      position.copy(bone.position);
    }
    actor.updateWorldMatrix(true, true);
    const facing = rotation(actor);
    const forward = new THREE.Vector3(0,0,1).applyQuaternion(facing);
    const right = new THREE.Vector3(1,0,0).applyQuaternion(facing);
    const pelvis = position(actor);
    const hipY = legs.reduce((sum, leg) => sum + position(leg.thigh).y, 0) / legs.length;
    const ankleHeights = legs.map(leg => THREE.MathUtils.clamp(position(leg.foot).y, .05, .115));
    const lowerBy = (hipY - (seatTop + .075)) * amount;
    actor.position.y -= lowerBy;
    actor.updateWorldMatrix(false, true);
    for (const [index, { thigh, shin, foot, end, side }] of legs.entries()) {
      const hip = position(thigh), standingAnkle = position(foot), shinEnd = position(end);
      const upper = hip.distanceTo(position(shin)), lower = position(shin).distanceTo(shinEnd);
      if (upper < .04 || lower < .04) continue;
      const goal = hip.clone().addScaledVector(forward, floorSeat ? .51 : .29);
      goal.y = ankleHeights[index];
      if (!floorSeat) {
        // Short-legged sculpts (Paty: 0.52 m of leg under a 0.54 m seated hip)
        // would reach the planted foot only with a straight leg. Keep the knee
        // visibly bent by tucking the foot back towards the chair instead.
        const reach = (upper + lower) * .88, drop = hip.y - goal.y;
        if (Math.hypot(.29, drop) > reach) {
          const along = Math.sqrt(Math.max(0, reach * reach - drop * drop));
          goal.copy(hip).addScaledVector(forward, Math.max(.06, along));
          goal.y = along >= .06 ? ankleHeights[index] : hip.y - Math.sqrt(reach * reach - .06 * .06);
        }
      }
      const hipSide = Math.sign(hip.clone().sub(pelvis).dot(right)) || side;
      let pole = forward;
      if (floorSeat) {
        goal.addScaledVector(right, -.055 * hipSide);
        pole = forward.clone().lerp(right.clone().multiplyScalar(hipSide).setY(.12), amount);
      }
      const offset = end === foot ? new THREE.Vector3() : shinEnd.clone().sub(standingAnkle).clampLength(0, .05);
      const ankle = standingAnkle.clone().add(new THREE.Vector3(0, lowerBy, 0)).lerp(goal, amount).add(offset);
      const knee = kneePoint(THREE, hip, ankle, upper, lower, pole);
      const footRotation = rotation(foot);
      aim(thigh, shin, knee);
      aim(shin, end, ankle);
      if (end !== foot) foot.position.copy(foot.parent.worldToLocal(position(end).sub(offset)));
      setRotation(foot, footRotation);
    }
    return lowerBy;
  }
  return { apply, reset };
}
