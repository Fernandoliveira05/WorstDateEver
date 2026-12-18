import { placeCharacter } from '../character-fit.mjs';
import { mergeCharacterSkins } from './character-merge.mjs';
import { createNpcAnimation, findClip } from './npc-animation.js';
import { shareSkeletons } from './skeleton-share.mjs';

export const CRASH_TIME = 2.1;
export const DOOR_OPEN = 3.63;
export const DOOR_SHUT = 5.76;
export const DEPART_TIME = 6.6;
export const REJECTION_DURATION = DEPART_TIME + 2.55;

export function ease(t, from, to) {
  const p = Math.max(0, Math.min(1, (t - from) / (to - from)));
  return p * p * (3 - 2 * p);
}

export function isCar(ride) {
  return ride === 'porsche' || ride === 'hb20';
}

// Angle of the pedal the rider steps on. The crank turns under his weight.
function crank(time, exit) {
  return 1.76 + .75 * ease(time, 3.77, 4.28) + exit * 2.14;
}

function pulse(t, from, to) {
  return Math.sin(Math.PI * ease(t, from, to));
}

// The approach bends through the opening and straightens as the car brakes.
// Compute wheel travel from the same clock so a slow frame never loses a cue.
export function drive(ride, vehicle, time, gentle) {
  const car = isCar(ride);
  const bike = ride === 'bike';
  const park = car ? 3.57 : 2.97;
  const arrival = Math.max(0, (park - time) / (park - CRASH_TIME));
  const approach = (car ? 5.44 : 1.78) * arrival ** 2;
  const elapsed = Math.max(0, time - DEPART_TIME);
  const exit = (car ? 3.49 : bike ? 2.04 : 2.53) * elapsed ** 2;
  const distance = exit - approach;
  const { root } = vehicle;
  root.visible = time >= (car ? CRASH_TIME - .19 : 1.25) && (ride === 'horse' || exit < 16);
  if (car) {
    const d = Math.min(8, approach);
    root.position.set(.17 + .81*d - .045*d*d - exit, 0,
      -.91 - .58*d - .039*d*d + .49 * (1 - Math.exp(-exit)));
    root.rotation.y = -Math.atan2(.81-.09*d, .58+.078*d) + .105 - .74*ease(exit,0,1.8);
    const brake = Math.sin(13 * (time - park) + 1.4) * Math.exp(-5 * Math.abs(time - park));
    // The hand starts drawing the door in while the hips are still near
    // the sill. Leave clearance for the outside leg until the final pull.
    const open = ease(time, DOOR_OPEN, 4.18) * (1 - .64 * ease(time,4.58,5.17)
      - .36 * ease(time,5.31,DOOR_SHUT));
    const sit = pulse(time, 4.86, 5.31);
    vehicle.update(distance, gentle ? 0 : brake + .48 * sit - pulse(elapsed, 0, .53), open);
  } else if (bike) {
    root.position.set(.041 - distance * .956, 0, -.26 - .292*approach + .312*Math.min(1,exit));
    root.rotation.y = -1.18 - .45 * ease(exit,0,2.5);
    const lift = gentle ? 0 : .215 * pulse(time - DEPART_TIME + .18, 0, 1.19);
    const lean = gentle ? 0 : .103 * ease(time,3,3.6) * (1 - ease(time,3.88,4.76));
    vehicle.update(distance, crank(time, exit), lift, lean);
  } else {
    // Turn down the street between the bar and the outdoor tables.
    const bend = 1.28 * (1 - Math.exp(-exit/1.28));
    const enter = 1 - Math.exp(-approach/.52);
    const fence = Math.max(0, 1 - ((exit - 10.9) / 3.25) ** 2);
    root.position.set(.041 + .55*enter - bend, 1.27*fence, -.26 - approach + .25*enter - (exit - bend)*1.08);
    root.rotation.y = -1.18 * (1 - enter) - .39 * ease(time,2.6,3.12) - 1.54 * ease(exit,0,2.7);
    const rear = pulse(time,5.22,6.74) * (gentle ? .15 : .47);
    const stride = Math.min(1, 3 * arrival + elapsed * 3) * (1 - fence);
    vehicle.update(distance, stride, rear + fence*.28, time, gentle);
  }
  return { aboard: car ? ease(time,4.78,5.32) : ease(time,3.85,4.45), exit };
}

// Solve the two leg segments towards the moving pedal (or stirrup), bending
// the knee forward. The targets are expressed relative to the seated hips.
function bendLeg(T, { thigh, shin, foot, ankle: target, sole }, forward, amount) {
  const a = thigh.getWorldPosition(new T.Vector3());
  const b = shin.getWorldPosition(new T.Vector3());
  const c = foot.getWorldPosition(new T.Vector3());
  const high = a.distanceTo(b), low = b.distanceTo(c);
  const axis = target.clone().sub(a);
  const d = T.MathUtils.clamp(axis.length(), Math.abs(high - low) + .001, high + low - .001);
  axis.normalize();
  const along = (high * high - low * low + d * d) / (2 * d);
  const pole = forward.addScaledVector(axis, -axis.dot(forward)).normalize();
  const knee = a.clone().addScaledVector(axis, along).addScaledVector(pole, Math.sqrt(Math.max(0, high*high-along*along)));
  function aim(bone, end, goal) {
    const origin = bone.getWorldPosition(new T.Vector3());
    const start = end.getWorldPosition(new T.Vector3()).sub(origin).normalize();
    const turn = new T.Quaternion().setFromUnitVectors(start, goal.clone().sub(origin).normalize());
    turn.multiply(bone.getWorldQuaternion(new T.Quaternion()));
    turn.premultiply(bone.parent.getWorldQuaternion(new T.Quaternion()).invert());
    bone.quaternion.slerp(turn, amount);
    bone.updateWorldMatrix(true, true);
  }
  aim(thigh, shin, knee);
  aim(shin, foot, target);
  foot.quaternion.slerp(shin.getWorldQuaternion(new T.Quaternion()).invert().multiply(sole), amount);
}

// Each footfall is [start, plant, world X, world Z]. The last two steps
// line up beside the stopped ride, before its moving contacts take over.
const FOOTSTEPS = {
  car: {
    L: [[.94,1.24,.39,.14],[1.54,1.84,.68,.63],[2.14,2.4,.695,.695],
      [2.69,2.97,1.04,.25],[3.24,3.45,1.22,-.25]],
    R: [[1.24,1.54,.24,.58],[1.84,2.14,.80,.97],[2.4,2.69,1.21,.59],
      [2.97,3.24,1.46,.025],[3.45,3.69,1.421,-.325]]
  },
  bike: {
    L: [[1,1.32,.37,.08],[1.68,2,.59,.31],[2.47,2.79,.32,.19],[3.04,3.28,.22,.036]],
    R: [[1.32,1.68,.18,.43],[2.13,2.47,.60,.49],[2.79,3.04,.475,.015]]
  },
  horse: {
    L: [[1.31,1.65,-.18,.325],[2.07,2.39,-.22,.25],[2.71,3.01,.016,.30]],
    R: [[.97,1.31,-.405,.13],[1.65,1.97,-.575,.28],[2.39,2.71,.026,.52],[3.01,3.27,.319,.288]]
  }
};

export function footsteps(ride) {
  return FOOTSTEPS[isCar(ride) ? 'car' : ride];
}

// Turn the shoe in the air. Copying the walk clip's foot rotation while
// the ankle is planted would drag the toe sideways as the hips turn.
function stepFoot({ ankle, rest, steps, sole, flat }, angles, t) {
  ankle.copy(rest);
  let heading = 0, pitch = 0;
  for (const { start, plant, x, z, direction } of steps) {
    if (t < start) break;
    const mix = ease(t, start, plant);
    ankle.x += (x - ankle.x) * mix;
    ankle.z += (z - ankle.z) * mix;
    heading += (direction - heading) * mix;
    if (t < plant) {
      ankle.y += .093 * Math.sin(Math.PI * mix);
      pitch = .18 * Math.sin(2 * Math.PI * mix);
      break;
    }
  }
  sole.setFromEuler(angles.set(pitch, heading, 0, 'YXZ')).multiply(flat);
}

export function createRejectionActor(T, { scene, animations }, { ride, tilt }) {
  const actor = new T.Group();
  actor.name = 'Rejection partner';
  placeCharacter(actor, scene);
  shareSkeletons(scene);
  const { mesh } = mergeCharacterSkins(T, scene);
  mesh.frustumCulled = false;
  const mixer = new T.AnimationMixer(scene);
  const idle = mixer.clipAction(findClip(animations, 'idle')).play();
  const walk = mixer.clipAction(findClip(animations, 'walk')).play();
  const bones = {};
  scene.traverse(node => { if (node.isBone) bones[node.name] = node; });
  const pose = createNpcAnimation(T, actor, bones);
  const car = isCar(ride), bike = ride === 'bike';
  const steps = footsteps(ride);
  function walkHeading(t) {
    const look = ease(t,.67,1.74);
    return car ? .78*look + 1.75*ease(t,1.93,2.68) + 1.54*ease(t,2.89,3.57) :
      bike ? .59*look - 2.65*ease(t,2.01,3.17) : .65*look + 3.06*ease(t,2.03,3.19);
  }

  const hipHeight = bones.Hips.getWorldPosition(new T.Vector3()).y;
  const legs = ['L', 'R'].map(side => {
    const chain = ['UpperLeg','LowerLeg','Foot'].map(name => bones[name + side]);
    const [thigh, shin, foot] = chain;
    const rest = foot.getWorldPosition(new T.Vector3());
    const joint = shin.getWorldPosition(new T.Vector3());
    const socket = thigh.getWorldPosition(new T.Vector3());
    const length = socket.distanceTo(joint) + joint.distanceTo(rest) - .004;
    socket.y -= hipHeight;
    const flat = foot.getWorldQuaternion(new T.Quaternion());
    const plants = steps[side].map(([start, plant, x, z], i, path) => {
      // Face the middle of the stance to share the pivot between both legs.
      const next = path[i+1]?.[0] ?? plant + .36;
      return { start, plant, x, z, direction: walkHeading((plant + next) / 2) };
    });
    return { side, thigh, shin, foot, rest, socket, length, ankle: rest.clone(),
      steps: plants, flat, sole: flat.clone(),
      bind: chain.map(bone => bone.quaternion.clone()) };
  });
  const [left, right] = legs;
  const hips = new T.Vector3(), point = new T.Vector3(), out = new T.Vector3();
  const turn = new T.Quaternion(), yaw = new T.Quaternion(), up = new T.Vector3(0,1,0);
  const angles = new T.Euler();

  function walkUp(t) {
    for (const leg of legs) stepFoot(leg, angles, t);
    const liftL = left.ankle.y - left.rest.y, liftR = right.ankle.y - right.rest.y;
    hips.lerpVectors(left.ankle, right.ankle, .5 + .72 * (liftL - liftR));
    hips.y = hipHeight - .035 * ease(t,.91,1.21) + .28 * (liftL + liftR);
    actor.rotation.set(0, walkHeading(t), 0);
  }

  // Open from outside, brace on the steering wheel, put the right foot
  // through the doorway, lower onto the cushion, then bring the left foot in.
  function enterCar(t, { root, seat }) {
    const open = ease(t, DOOR_OPEN, 4.18);
    const step = ease(t, 3.99, 4.34);
    const sit = ease(t, 4.38, 5.09);
    const tuck = ease(t, 5.01, 5.38);
    const aboard = ease(t, 5.08, 5.63);
    const lean = pulse(t,3.27,3.97);
    hips.y -= .058*lean;
    hips.lerp(root.localToWorld(point.set(1.326,hipHeight-.029,-.546)), open);
    hips.lerp(root.localToWorld(point.set(1.165,hipHeight-.056,-.22)), step);
    hips.lerp(root.localToWorld(point.set(.641,seat.position.y+.006,-.126)), sit);
    hips.lerp(seat.getWorldPosition(point), aboard);
    hips.y -= .043 * pulse(t,4.94,5.27);
    const swivel = -1.38 + 1.16*open - .49*step + 1.03*sit - .32*tuck;
    seat.getWorldQuaternion(turn).multiply(yaw.setFromAxisAngle(up,swivel));
    actor.quaternion.slerp(turn, ease(t,3.22,3.57));

    const outside = left.ankle;
    outside.lerp(root.localToWorld(point.set(1.107,left.rest.y,-.052)), step);
    outside.y += .105 * Math.sin(step*Math.PI);
    root.getWorldQuaternion(turn).multiply(yaw.setFromAxisAngle(up,-.35));
    left.sole.slerp(turn.multiply(left.flat), step);
    const inside = right.ankle;
    const lead = ease(t,4.32,4.85);
    inside.lerp(root.localToWorld(point.set(.51,.265+right.rest.y,.183)), lead);
    inside.y += .182 * Math.sin(Math.PI*lead);
    const trail = ease(t,4.99,5.41);
    outside.lerp(root.localToWorld(point.set(.638,.265+left.rest.y,.173)), trail);
    outside.y += .185 * Math.sin(Math.PI*trail);
    seat.getWorldQuaternion(turn);
    for (const { side, ankle, rest, sole, flat } of legs) {
      const x = side === 'L' ? .125 : -.125;
      sole.slerp(yaw.copy(turn).multiply(flat), side === 'L' ? trail : lead);
      ankle.lerp(seat.localToWorld(point.set(x,.268+rest.y-seat.position.y,.479)), tuck);
    }
    const pull = ease(t,4.55,4.91) * (1-ease(t,5.31,5.72));
    bones.Abdomen.rotateZ(-.38 * pull);
    bones.Head.rotateZ(.19 * pull);
    return .41*lean + .13*open + .56*pulse(t,4.18,5.39) - .065*aboard;
  }

  // The near boot loads the pedal/stirrup first. The free leg then sweeps
  // behind the hips and over the back of the saddle, before settling.
  function mount(t, { seat, footrests }) {
    const plant = ease(t,3.30,3.76);
    const press = ease(t,3.79,4.32);
    const swing = ease(t,4.12,4.98);
    const settle = ease(t,4.81,5.14);
    const load = pulse(t,3.26,4.055);
    const arc = Math.sin(Math.PI * swing);
    hips.y -= .066 * load;
    // Leave some bend in the supporting leg at the bottom of the pedal stroke.
    const clearance = bike ? .026 : .065;
    hips.lerp(seat.localToWorld(point.set(bike ? .128 : .251, clearance, .037)), press);
    hips.lerp(seat.localToWorld(point.set(.011, bike ? clearance : .055, .029)), swing);
    hips.lerp(seat.getWorldPosition(point), settle);
    hips.y -= .029 * pulse(t,5.02,5.29);
    const swivel = -(bike ? .82 : 1.05) * (1 - press) + .18 * arc;
    seat.getWorldQuaternion(turn).multiply(yaw.setFromAxisAngle(up,swivel));
    actor.quaternion.slerp(turn, ease(t,3.05,3.30));

    seat.getWorldQuaternion(turn);
    for (const { side, ankle, sole, flat } of legs) {
      // Follow the actual pedal or stirrup, including crank, lean and rear.
      footrests[side].localToWorld(point.set(0, bike ? .11 : .06, 0));
      if (side === 'L') {
        sole.slerp(yaw.copy(turn).multiply(flat), plant);
        ankle.lerp(point, plant);
        ankle.y += .115 * Math.sin(Math.PI*plant);
      } else {
        const lift = ease(t,3.86,4.30);
        sole.slerp(yaw.copy(actor.quaternion).multiply(flat), lift);
        const raised = out.set(bike ? .325 : .481, -.36, -.253);
        raised.lerp(seat.worldToLocal(point), swing);
        raised.z -= (bike ? .35 : .406) * arc;
        raised.y += (bike ? .531 : .566) * arc;
        ankle.lerp(seat.localToWorld(raised), lift);
      }
    }
    return .39 * ease(t,2.78,3.36) + .35*arc + .13*load - (bike ? .10 : .325)*settle;
  }

  function hands(t, vehicle, gentle) {
    const { seat } = vehicle;
    const wave = ease(t, car ? 5.77 : 5.20, car ? 5.99 : 5.52) * (1 - ease(t,6.16,6.51));
    for (const side of ['L','R']) {
      const s = side === 'L' ? 1 : -1;
      let reach;
      if (car) {
        if (s > 0 && t < 4.31) {
          reach = ease(t,3.22,3.60) * (1-ease(t,3.94,4.30));
          vehicle.handle.getWorldPosition(point);
        } else {
          reach = s > 0 ? ease(t,4.31,4.61) : ease(t,4.04,4.60);
          vehicle.steering.localToWorld(point.set(s*.137, 0, -.01));
          if (s > 0) point.lerp(vehicle.pull.getWorldPosition(out), 1-ease(t,5.65,5.95));
        }
      } else {
        reach = ease(t,2.83,3.39);
        if (bike) {
          seat.localToWorld(point.set(s*.254,.127,.47));
          if (s < 0) point.lerp(seat.localToWorld(out.set(.062,-.03,-.06)), 1-ease(t,3.46,4.23));
        } else {
          point.set(s*.18,.235,.364);
          point.lerp(out.set(.247,0,s > 0 ? .184 : -.162), 1-ease(t,4.29,5.08));
          seat.localToWorld(point);
        }
      }
      if (!reach) continue;
      const hello = s > 0 ? wave : 0;
      if (hello) point.lerp(seat.localToWorld(out.set(.485+(gentle ? 0 : .055*Math.sin(17*t)),.535,.146)),hello);
      pose.reach(side,point,reach);
      if (hello) pose.alignHand(side,point.set(.47*Math.sin(t*17),1,0),out.set(0,0,1),hello);
    }
  }

  // A locked sole can only support a hip within the length of that leg.
  // Lower the pelvis at full extension, releasing the constraint at toe-off.
  function keepFooting() {
    for (const { ankle, rest, socket, length } of legs) {
      const contact = 1 - ease(ankle.y - rest.y, .008, .083);
      if (!contact) continue;
      point.copy(socket).applyQuaternion(actor.quaternion).add(hips);
      const horizontal = (ankle.x - point.x)**2 + (ankle.z - point.z)**2;
      const height = Math.sqrt(Math.max(0, length*length - horizontal));
      hips.y -= contact * Math.max(0, point.y - ankle.y - height);
    }
  }

  function update(t, vehicle, { exit }, gentle) {
    actor.visible = ride === 'horse' || exit < 16;
    pose.reset();
    for (const {thigh,shin,foot,bind} of legs) {
      thigh.quaternion.copy(bind[0]);
      shin.quaternion.copy(bind[1]);
      foot.quaternion.copy(bind[2]);
    }
    const stride = ease(t,.91,1.22) * (1-ease(t,3.07,3.45));
    idle.setEffectiveWeight(1-stride);
    walk.setEffectiveWeight(stride);
    idle.time = t % idle.getClip().duration;
    walk.time = ((t + .12)*1.63) % walk.getClip().duration;
    mixer.update(0);
    pose.capture();
    walkUp(t);
    const lean = car ? enterCar(t,vehicle) : mount(t,vehicle);
    if (t >= .94 && t < 5.40) keepFooting();
    // Reference the animated hip joint, not the model origin at sole height.
    actor.position.set(0,0,0);
    bones.Hips.getWorldPosition(point);
    actor.position.subVectors(hips,point);
    const glance = ease(t,5.12,5.73) * (1 - ease(t,6.17,6.75));
    const peek = ease(t,.63,1.59) * (1-ease(t,2.18,2.93));
    bones.Head.rotateY(.56*peek + (ride === 'horse' ? 1.33 : .94)*glance);
    bones.Head.rotateZ(tilt * (1-peek) + .07*pulse(t,4.92,5.27));
    bones.Head.rotateX(.042*Math.sin(t*4) - .095*peek - lean*.42);
    bones.Chest.rotateY(.18*peek);
    pose.lean(lean);
    for (const leg of legs) {
      const s = leg.side === 'L' ? 1 : -1;
      out.set(.12*s, 0, 1);
      if (!car && s < 0) {
        // Sweep the knee around the saddle as the heel crosses behind it.
        // A fixed forward pole would flip when the shin points straight back.
        const over = pulse(t,4.09,5);
        out.x += 1.1*pulse(t,4.1,4.54) - 1.7*pulse(t,4.52,5);
        out.y = .88*over;
        out.z -= .8*over;
      }
      out.applyQuaternion(actor.quaternion);
      bendLeg(T,leg,out,ease(t,.75,1));
    }
    hands(t,vehicle,gentle);
  }
  return { actor, update, dispose() { mixer.stopAllAction(); mixer.uncacheRoot(scene); } };
}
