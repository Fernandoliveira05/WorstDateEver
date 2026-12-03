const tabletopGrips = {
  'sushi-nigiri': { pose: 'precision', side: .90, height: .04, reach: .146, clearance: .036 },
  'sushi-onigiri': { pose: 'precision', side: .84, height: .05, reach: .149, clearance: .038 },
  'sushi-ramen': { pose: 'power', side: .88, height: -.16, reach: .091, clearance: .036 },
  'picnic-produce': { pose: 'power', side: .97, height: .10, reach: .087, clearance: .031, sides: 4, approachWeight: .027 },
  'bar-bottle': { pose: 'power', side: .94, height: -.12, reach: .088, clearance: .033, sides: 6 },
  'paper-lantern': { pose: 'power', side: .90, height: .02, reach: .095, clearance: .035, sides: 4 },
  'mushrooms': { pose: 'power', side: .92, height: .04, reach: .079, clearance: .028, sides: 4 },
  'bistro-towel': { pose: 'power', side: .92, height: .00, reach: .101, clearance: .041 },
  'bistro-sauce': { pose: 'power', side: .92, height: -.07, reach: .092, clearance: .034 },
  'bistro-mustard': { pose: 'power', side: .92, height: -.07, reach: .092, clearance: .034 }
};

export function tabletopGripZones(id, [width, height, depth]) {
  const profile = tabletopGrips[id];
  if (!profile) return null;
  const count = profile.sides ?? 8;
  return Array.from({ length: count }, (_, i) => {
    const angle = 2 * Math.PI * i / count;
    const x = Math.cos(angle), z = Math.sin(angle);
    const precision = profile.pose === 'precision';
    return {
      zone_id: id + '-side-' + i,
      left_hand_allowed: true, right_hand_allowed: true,
      local_position_m: [x * width * .5 * profile.side, height * profile.height, z * depth * .5 * profile.side],
      local_normal: [x, 0, z],
      local_tangent: precision ? [-z, 0, x] : [0, 1, 0],
      approach_half_angle_deg: 105,
      approach_weight: profile.approachWeight,
      fixed_wrist_tangent: !precision,
      finger_pose: profile.pose,
      reach_m: profile.reach,
      clearance_m: profile.clearance
    };
  });
}
