/**
 * Scene-level glue for the reusable one-DOF mechanisms in `mechanisms.mjs`.
 *
 * The bedroom owns its own cannon world and hand runtime. Date venues and the
 * corridor build visual pivots from authored layouts, so this module attaches a
 * dynamic cannon-es leaf to such a pivot and keeps the visual in sync. It is
 * deliberately small: any `THREE.Object3D` with a parent works, which is what
 * makes the same code usable by `src/date/venue.js`,
 * `src/corridor-shell.js` and the headless tests.
 *
 * Design notes (references in docs/interaction-framework/TECHNICAL_REFERENCES.md):
 *  - The leaf is a real dynamic body, never a teleported animation. A push from
 *    an open hand writes an angular impulse and the hinge projection carries
 *    the momentum (Godot XR Tools interactable_hinge + the Alyx analog
 *    interactable note).
 *  - The handle/knob is a second one-DOF mechanism whose latch gates the hinge.
 *    Turning the handle past `unlatchDeg` releases the bolt; pushing the leaf
 *    before that only compresses the latch spring (adaptive-hands XRKnob).
 *  - A motor target is offered for scripted events (the bathroom QTE). It drives
 *    the same mechanism, so when the event ends the leaf stays physical and can
 *    still be grabbed/pushed.
 */
import * as CANNON from 'cannon-es';
import * as THREE from 'three';
import {
  clamp, createLatch, createMechanismState, integrateMechanism,
  jointEvent, jointOptions, RAD
} from './mechanisms.mjs';
import { captureHingeGrip } from './hinge-grip.mjs';
import { touchesBody } from './scene-contact.mjs';
import { createHingeMechanism } from './mechanism-runtime.mjs';

const DRIVE_STIFFNESS = 320;
const DRIVE_DAMPING = 34;

const V = (x = 0, y = 0, z = 0) => new CANNON.Vec3(x, y, z);
const Q = (x = 0, y = 0, z = 0, w = 1) => new CANNON.Quaternion(x, y, z, w);

function arrayOf(value, fallback = [0, 0, 0]) {
  return Array.isArray(value) && value.length >= 3 ? value.slice(0, 3).map(Number) : fallback;
}

/**
 * Attach a physical hinge to a visual pivot. `object` is the pivot group: its
 * origin is the hinge and `centre` is the leaf centre in the pivot's local
 * frame. That matches the bedroom door convention and the authored venue doors.
 */
export function createSceneMechanismSystem({ world, events = null } = {}) {
  if (!world) throw new TypeError('createSceneMechanismSystem needs a cannon world');
  const doors = new Map();

  function addHinge({
    object, objectId, joint, size = [1, 2, .08], centre = [0, 0, 0],
    mass = 14, axis = [0, 1, 0], locked = false, baseQuaternion = null,
    handle = null, maxDriveTorque = 14, maxDriveSpeed = 4.5, closedValue = 0,
    allowSleep = false
  }) {
    if (!object) throw new TypeError('addHinge needs a visual object');
    object.updateWorldMatrix(true, true);
    const pivot = new CANNON.Vec3();
    const pivotWorld = object.getWorldPosition(new THREE.Vector3());
    pivot.set(pivotWorld.x, pivotWorld.y, pivotWorld.z);
    const baseQuat = baseQuaternion ? Q(...baseQuaternion)
      : (() => {
        const q = object.getWorldQuaternion(new THREE.Quaternion());
        return Q(q.x, q.y, q.z, q.w);
      })();
    const centreVec = V(...arrayOf(centre));
    const axisVec = V(...arrayOf(axis, [0, 1, 0])).unit();
    const shape = new CANNON.Box(V(size[0] / 2, size[1] / 2, size[2] / 2));

    const body = new CANNON.Body({ mass, allowSleep, position: V() });
    body.addShape(shape);
    body.quaternion.copy(baseQuat);
    const rotatedCentre = new CANNON.Vec3();
    baseQuat.vmult(centreVec, rotatedCentre);
    body.position.copy(pivot).vadd(rotatedCentre, body.position);
    body.linearDamping = 0;
    body.angularDamping = 0;
    body.userData = {
      ...(body.userData ?? {}),
      interactionId: objectId,
      profileId: joint?.role === 'door' ? 'venue-door' : undefined,
      soundMaterial: 'wood'
    };
    world.addBody(body);

    let handleState = null;
    let grip = null;
    const hinge = createHingeMechanism(world, {
      body, objectId, joint, events,
      axis: [axisVec.x, axisVec.y, axisVec.z],
      pivot: [pivot.x, pivot.y, pivot.z],
      baseQuaternion: [baseQuat.x, baseQuat.y, baseQuat.z, baseQuat.w],
      closedValue,
      maxDriveTorque,
      maxDriveSpeed,
      canRelatch: () => !driveForce && (!handleState || handleState.latch.latched)
    });

    const parent = object.parent;
    const centreLocal = centreVec;
    const centreWorld = new CANNON.Vec3();
    const bodyWorldPos = new CANNON.Vec3();
    const localPosition = new THREE.Vector3();
    const worldQuaternion = new THREE.Quaternion();
    const parentQuaternion = new THREE.Quaternion();
    let target = null;
    let driveForce = false;

    function sync() {
      body.quaternion.vmult(centreLocal, centreWorld);
      body.position.vsub(centreWorld, bodyWorldPos);
      worldQuaternion.set(body.quaternion.x, body.quaternion.y, body.quaternion.z, body.quaternion.w);
      if (parent) {
        localPosition.set(bodyWorldPos.x, bodyWorldPos.y, bodyWorldPos.z);
        parent.worldToLocal(localPosition);
        object.position.copy(localPosition);
        parent.getWorldQuaternion(parentQuaternion).invert();
        object.quaternion.copy(parentQuaternion.multiply(worldQuaternion));
      } else {
        object.position.set(bodyWorldPos.x, bodyWorldPos.y, bodyWorldPos.z);
        object.quaternion.copy(worldQuaternion);
      }
      object.updateMatrixWorld(true);
    }

    // The handle is a small one-DOF knob. It is rigidly carried by the leaf, so
    // its only state is the twist around its own axis; the latch logic is the
    // same module the bedroom door uses.
    if (handle?.object) {
      const handleJoint = handle.joint ?? { type: 'knob', limitsDeg: [-28, 4], latch: 'knob' };
      const options = jointOptions(handleJoint);
      handleState = {
        object: handle.object,
        baseQuaternion: handle.object.quaternion.clone(),
        state: createMechanismState(0, 0),
        latch: createLatch({
          mode: 'knob',
          unlatchAngle: (options.unlatchDeg ?? -24) * RAD,
          relatchAngle: (options.relatchDeg ?? -3) * RAD
        }),
        options,
        axis: V(...arrayOf(handle.axis ?? handleJoint.axis ?? [0, 0, 1])).unit(),
        target: null,
        hold: 0
      };
    }

    function stepHandle(dt) {
      if (!handleState) return;
      const { object: handleObject, state, options } = handleState;
      const targetValue = handleState.target;
      const acceleration = targetValue == null ? 0
        : DRIVE_STIFFNESS * (targetValue - state.value) - DRIVE_DAMPING * state.velocity;
      integrateMechanism(state, dt, {
        min: options.min, max: options.max,
        damping: options.damping,
        friction: options.friction,
        springStiffness: targetValue == null ? Math.max(28, options.springStiffness) : 0,
        springTarget: 0,
        springDamping: targetValue == null ? Math.max(9, options.springDamping) : 0,
        maxSpeed: targetValue == null ? Infinity : 8,
        settleSpeed: targetValue == null ? .01 : 0,
        extraAcceleration: clamp(acceleration, -180, 180)
      });
      const delta = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(handleState.axis.x, handleState.axis.y, handleState.axis.z), state.value);
      handleObject.quaternion.copy(handleState.baseQuaternion).multiply(delta);
      const audio = { point: handleObject.getWorldPosition(new THREE.Vector3()), material: 'metal' };
      const change = handleState.latch.update(state.value);
      for (const moment of change.changed) {
        if (events) events.emit('joint', jointEvent(objectId, 'knob', state, {
          ...audio, latched: change.latched, moment
        }));
        if (!locked && moment === 'unlatch') hinge.unlatch();
      }
      if (events && Math.abs(state.value - state.lastValue) > 1e-6) {
        events.emit('joint', jointEvent(objectId, 'knob', state, { ...audio, latched: change.latched }));
      }
      if (handleState.hold > 0) {
        handleState.hold -= dt;
        if (handleState.hold <= 0) handleState.target = null;
      }
    }

    function step(dt) {
      if (target != null && driveForce && hinge.latched) hinge.unlatch();
      stepHandle(dt);
      hinge.step(dt, { target: target ?? grip?.target ?? null });
      sync();
    }

    const door = {
      objectId, object, body, mechanism: hinge,
      get locked() { return locked; },
      get value() { return hinge.value; },
      get latched() { return hinge.latched; },
      get open() { return hinge.open(); },
      get handleValue() { return handleState?.state.value ?? 0; },
      get handleLatched() { return handleState?.latch.latched ?? false; },
      handlePoint(point = null) {
        if (!handleState?.object) return null;
        return handleState.object.getWorldPosition(point ?? new THREE.Vector3());
      },
      beginHandleGrab(point, wrist) {
        if (locked || !handleState || grip) return false;
        grip = { pose: captureHingeGrip(point, wrist, pivot, body.quaternion, hinge.value, handleState.state.value) };
        handleState.hold = 0;
        return true;
      },
      moveHandleGrab(point, wrist) {
        if (!grip) return false;
        const knobAxis = handleState.axis;
        handleState.target = clamp(grip.pose.twist(wrist, body.quaternion, knobAxis),
          handleState.options.min, handleState.options.max);
        grip.target = grip.pose.swing(point, axisVec);
        return true;
      },
      endHandleGrab() {
        if (!grip) return;
        grip = null;
        if (!handleState.hold) handleState.target = null;
      },
      /** Turn the handle past the unlatch angle and hold it for a moment. */
      unlatch() {
        if (locked) return false;
        hinge.unlatch();
        if (handleState) {
          handleState.target = (handleState.options.unlatchDeg ?? -24) * RAD - .12;
          handleState.hold = .65;
        }
        return true;
      },
      relatch() {
        hinge.relatch();
        if (handleState) handleState.target = null;
      },
      /** Scripted motor (bathroom QTE, NPC use). `force` also releases a bolt. */
      drive(value, { force = false } = {}) {
        if (locked) return false;
        target = value;
        driveForce = force;
        if (force && hinge.latched) hinge.unlatch();
        if (handleState && force) {
          handleState.target = (handleState.options.unlatchDeg ?? -24) * RAD - .12;
          handleState.hold = Math.max(handleState.hold, .4);
        }
        return true;
      },
      releaseDrive() { target = null; driveForce = false; },
      /** Push from an open hand. `point`/`previous` are world positions. */
      push(point, previous, { radius = .08, strength = 1 } = {}) {
        if (locked || !point || !previous) return false;
        const here = V(point.x, point.y, point.z);
        const before = V(previous.x, previous.y, previous.z);
        if (here.distanceTo(before) > .35 || !touchesBody(body, previous, point, radius)) return false;
        const offset = here.vsub(pivot);
        const axial = offset.dot(axisVec);
        const along = new CANNON.Vec3(axisVec.x * axial, axisVec.y * axial, axisVec.z * axial);
        const planar = offset.vsub(along);
        const radiusSquared = Math.max(.0025, planar.lengthSquared());
        const tangent = new CANNON.Vec3();
        axisVec.cross(planar, tangent);
        const motion = here.vsub(before);
        const speed = motion.dot(tangent) / radiusSquared;
        if (!Number.isFinite(speed) || Math.abs(speed) < 1e-4) return false;
        if (hinge.latched) {
          // The bolt absorbs the push; rattle the handle instead of opening.
          if (handleState && !grip && !handleState.hold) {
            handleState.target = clamp(-Math.abs(speed) * .04, -.16, 0);
            handleState.hold = .12;
          }
          return true;
        }
        const applied = clamp(speed * 6 * Math.max(.2, strength), -9, 9);
        body.angularVelocity.addScaledVector(applied, axisVec, body.angularVelocity);
        body.wakeUp();
        return true;
      },
      /** World-space distance from a point to the handle, for grab scoring. */
      handleDistance(point) {
        if (!handleState?.object) return Infinity;
        return handleState.object.getWorldPosition(new THREE.Vector3()).distanceTo(point);
      },
      sync,
      step
    };
    doors.set(objectId, door);
    sync();
    return door;
  }

  return {
    doors,
    get(id) { return doors.get(id) ?? null; },
    addHinge,
    step(dt) { for (const door of doors.values()) door.step(dt); },
    sync() { for (const door of doors.values()) door.sync(); },
    /** Nearest unlockable door handle within `radius`, for hand grab scoring. */
    nearestHandle(point, radius = .11) {
      let best = null, bestDistance = radius;
      for (const door of doors.values()) {
        if (door.locked) continue;
        const distance = door.handleDistance(point);
        if (distance < bestDistance) { bestDistance = distance; best = door; }
      }
      return best;
    },
    openFraction(id) {
      const door = doors.get(id);
      return door ? door.open : 0;
    }
  };
}

/** Canonical door descriptor: the visual origin is the hinge. */
export function doorDescriptor({
  object, objectId, joint, size, centre = [size[0] / 2, size[1] / 2, 0],
  mass = 14, locked = false, handle = null
}) {
  return {
    object, objectId, joint, size, centre, mass, locked, handle,
    axis: joint?.axis ?? [0, 1, 0]
  };
}
