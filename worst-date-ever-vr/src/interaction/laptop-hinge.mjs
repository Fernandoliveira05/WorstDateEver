import { Body, HingeConstraint, Vec3 } from 'cannon-es';

export const LAPTOP_BASE_SIZE = [.308, .026, .194];
export const LAPTOP_LID_SIZE = [.308, .017, .188];
export const LAPTOP_BASE_POSITION = [1.41, .941, 2.75];
export const LAPTOP_BASE_PIVOT = [0, .032, .091];
export const LAPTOP_LID_PIVOT = [0, 0, .091];
export const LAPTOP_LID_EDGE = [0, 0, -.094];

export function createLaptopHinge(world, base, lid, profile, onLoad = () => {}) {
  const axis = new Vec3(...profile.axis);
  const basePivot = new Vec3(...LAPTOP_BASE_PIVOT);
  const lidPivot = new Vec3(...LAPTOP_LID_PIVOT);
  const { friction, softStopMargin, breakTorqueNm, breakForceN } = profile;
  const [min, max] = profile.limitsDeg.map(degrees => degrees * Math.PI / 180);
  const constraint = new HingeConstraint(base, lid, {
    pivotA: basePivot, pivotB: lidPivot, axisA: axis, axisB: axis, collideConnected: false
  });
  constraint.enableMotor();
  world.addConstraint(constraint);

  const forward = new Vec3(0, 0, -1);
  const tangent = axis.cross(forward);
  let detached = false, loose = false, limitHit = false, atStop = false;
  let velocity = 0, value = 0, driven = false;
  function sample() {
    const local = base.vectorToLocalFrame(lid.vectorToWorldFrame(forward));
    value = Math.atan2(local.dot(tangent), local.dot(forward));
    velocity = lid.angularVelocity.vsub(base.angularVelocity).dot(base.vectorToWorldFrame(axis));
  }

  return {
    get detached() { return detached; },
    get value() { return value; },
    get velocity() { return velocity; },
    get limitHit() { return limitHit; },
    loosen() { loose = true; },
    detach() {
      if (detached) return;
      detached = true;
      world.removeConstraint(constraint);
      lid.wakeUp();
      base.wakeUp();
    },
    drive(localAnchor, target, maxForce) {
      driven = true;
      const arm = lid.vectorToWorldFrame(localAnchor);
      const error = target.vsub(lid.position.vadd(arm));
      const speed = lid.velocity.vadd(lid.angularVelocity.cross(arm));
      const force = error.scale(92).vsub(speed.scale(7.5));
      const length = force.length();
      if (length > maxForce) force.scale(maxForce / length, force);
      lid.wakeUp();
      if (!detached) base.wakeUp();
      lid.applyForce(force, arm);
    },
    beforeStep(dt) {
      if (detached) return;
      // Relative motor speed has the opposite sign to lid angle in cannon-es.
      sample();
      const stop = value <= min + softStopMargin ? min : value >= max - softStopMargin ? max : null;
      const movingThroughStop = stop === min ? velocity < 0 : velocity > 0;
      const predictive = value + velocity * dt;
      atStop = stop !== null && (predictive < min || predictive > max);
      let brake = friction * (driven ? .54 : loose ? .73 : 1);
      driven = false;
      if (atStop) brake = 3.3;
      const target = atStop ? (stop - value) * (movingThroughStop ? 32 : 17) : 0;
      // The solver clamps impulses even though the API calls this maxForce.
      constraint.setMotorMaxForce(brake * dt);
      constraint.setMotorSpeed(-target);
    },
    afterStep(dt) {
      if (detached || (base.sleepState === Body.SLEEPING && lid.sleepState === Body.SLEEPING)) return;
      sample();
      const torque = atStop ? Math.abs(constraint.motorEquation.multiplier) : 0;
      limitHit = atStop && (Math.abs(velocity) > .045 || torque > friction * 1.1);
      const force = Math.hypot(...constraint.equations.slice(0, 3).map(equation => equation.multiplier));
      const limit = Math.max(torque / breakTorqueNm, force / breakForceN);
      if (limit > .64) onLoad(limit >= 1.35 ? 1 : (limit - .64) * dt * 7, base.pointToWorldFrame(basePivot));
    }
  };
}
