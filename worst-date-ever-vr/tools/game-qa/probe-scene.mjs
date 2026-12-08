#!/usr/bin/env node
// Reconnaissance helper for the game QA suite: prints the live bedroom prop
// table (grip zones, liquid, container contents), the wardrobe mechanisms, the
// laptop parts, the door and the static colliders the scenarios rely on.

import { runScenario } from './lib/harness.mjs';

await runScenario('probe-scene', async ({ evaluate }) => evaluate(`(() => {
  const scene = document.querySelector('a-scene');
  const bedroom = scene.components['wde-bedroom'].bedroom;
  const physics = bedroom.scenePhysics;
  const THREE = window.AFRAME.THREE;
  const camera = scene.camera;
  const round = value => +Number(value).toFixed(3);
  const position = body => [body.position.x, body.position.y, body.position.z].map(round);
  const zones = prop => (prop.def.gripZones ?? []).map(zone => ({
    zone: zone.zone_id, pose: zone.finger_pose,
    pos: zone.local_position_m, normal: zone.local_normal,
    role: zone.two_hand_role, left: zone.left_hand_allowed, right: zone.right_hand_allowed
  }));
  const props = {};
  for (const [id, prop] of physics.props) {
    props[id] = {
      name: prop.def.name, mass: prop.body.mass, dynamic: prop.body.type === 1,
      position: position(prop.body), active: prop.active,
      profile: prop.profile?.id ?? null,
      grab: prop.profile?.modules?.GrabProfile ? {
        gripType: prop.profile.modules.GrabProfile.gripType,
        hands: prop.profile.modules.GrabProfile.hands,
        heavy: prop.profile.modules.GrabProfile.heavy,
        twoHandMode: prop.profile.modules.GrabProfile.twoHandMode,
        oneHandSeconds: prop.profile.modules.GrabProfile.oneHandSeconds
      } : null,
      zones: zones(prop),
      liquid: prop.liquid ? { fillL: prop.liquid.fillL } : undefined,
      contents: prop.profile?.modules?.Container?.contents,
      supportSurface: prop.profile?.modules?.Container?.supportSurface
    };
  }
  const statics = physics.world.bodies.filter(body => body.type === 0).map(body => ({
    position: position(body), mass: body.mass,
    shapes: body.shapes.map(shape => ({ type: shape.constructor.name,
      half: shape.halfExtents ? [shape.halfExtents.x, shape.halfExtents.y, shape.halfExtents.z].map(round) : null,
      radius: shape.radius ? round(shape.radius) : null,
      offset: [shape.offset?.x ?? 0, shape.offset?.y ?? 0, shape.offset?.z ?? 0].map(round)
    }))
  }));
  return {
    hasAframe: Boolean(window.AFRAME), hasWde: Boolean(window.__wde),
    eye: camera.getWorldPosition(new THREE.Vector3()).toArray().map(round),
    propCount: physics.props.size, fragmentCount: physics.fragments.length,
    wardrobe: {
      mechanisms: physics.wardrobeMechanisms.map(item => ({
        object: item.object.name, value: round(item.mech.value),
        position: position(item.body), handle: item.handle ? {
          id: item.handle.object.name, position: position(item.handle.body),
          zone: (item.handle.def.gripZones ?? []).map(zone => zone.zone_id)
        } : null
      })),
      contents: [...physics.props.values()].filter(prop => prop.def.id.startsWith('wardrobe-')).map(prop => ({
        id: prop.def.id, position: position(prop.body), active: prop.active,
        profile: prop.profile?.id ?? null, zones: zones(prop)
      }))
    },
    laptop: {
      base: physics.props.get('Notebook dobrável') ? {
        position: position(physics.props.get('Notebook dobrável').body),
        size: physics.props.get('Notebook dobrável').def.shapes
      } : null,
      lid: physics.props.get('laptop-lid') ? {
        position: position(physics.props.get('laptop-lid').body),
        quaternion: [physics.props.get('laptop-lid').body.quaternion.x,
          physics.props.get('laptop-lid').body.quaternion.y,
          physics.props.get('laptop-lid').body.quaternion.z,
          physics.props.get('laptop-lid').body.quaternion.w].map(round),
        zones: zones(physics.props.get('laptop-lid'))
      } : null
    },
    door: {
      knob: physics.props.get('wde_36') ? {
        position: position(physics.props.get('wde_36').body), zones: zones(physics.props.get('wde_36'))
      } : null,
      position: position(physics.doorObject), open: round(physics.doorOpenFraction()),
      latched: physics.doorMechanism.latched
    },
    props,
    statics
  };
})()`));
