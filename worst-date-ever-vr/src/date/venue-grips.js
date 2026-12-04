const tabletopGrips = {
  'sushi-platter': { pose: 'flat_edge', side: .96, height: 0, reach: .095, clearance: .035, sides: 4 },
  'sake-flask': { pose: 'power', side: .88, height: -.21, reach: .088, clearance: .03, sides: 4 },
  'sake-cup': { pose: 'power', side: .90, height: -.05, reach: .077, clearance: .026, sides: 6 },
  'chopsticks': { pose: 'precision', side: .8, height: 0, reach: .073, clearance: .024, sides: 4 },
  'sushi-nigiri': { pose: 'precision', side: .90, height: .04, reach: .146, clearance: .036 },
  'sushi-onigiri': { pose: 'precision', side: .84, height: .05, reach: .149, clearance: .038 },
  'sushi-ramen': { pose: 'power', side: .88, height: -.16, reach: .091, clearance: .036 },
  'picnic-produce': { pose: 'power', side: .97, height: .10, reach: .087, clearance: .031, sides: 4, approachWeight: .027 },
  'bar-bottle': { pose: 'power', side: .94, height: -.12, reach: .088, clearance: .033, sides: 6 },
  'paper-lantern': { pose: 'power', side: .90, height: .02, reach: .095, clearance: .035, sides: 4 },
  'mushrooms': { pose: 'power', side: .92, height: .04, reach: .079, clearance: .028, sides: 4 },
  'bistro-towel': { pose: 'power', side: .92, height: .00, reach: .101, clearance: .041 },
  'bistro-sauce': { pose: 'power', side: .92, height: -.07, reach: .092, clearance: .034 },
  'bistro-mustard': { pose: 'power', side: .92, height: -.07, reach: .092, clearance: .034 },
  // Authored park objects (Isadora's parque.blend). Small fruit gets a
  // precision pinch; plates, boards and books are carried by a lateral rim;
  // bottles/cups/bowls are power wraps.
  'park-strawberry': { pose: 'pinch', side: .95, height: .10, reach: .058, clearance: .022, sides: 4, approachWeight: .020 },
  'park-grapes': { pose: 'pinch', side: .95, height: .06, reach: .064, clearance: .024, sides: 4, approachWeight: .020 },
  'park-bread': { pose: 'pinch', side: .95, height: .04, reach: .070, clearance: .025, sides: 4, approachWeight: .020 },
  'park-sandwich': { pose: 'pinch', side: .93, height: .02, reach: .078, clearance: .028, sides: 4, approachWeight: .021 },
  'park-napkins': { pose: 'pinch', side: .95, height: 0, reach: .075, clearance: .024, sides: 4, approachWeight: .020 },
  'park-banana': { pose: 'power', side: .96, height: .02, reach: .092, clearance: .032, sides: 4 },
  'park-orange': { pose: 'power', side: .96, height: .04, reach: .086, clearance: .030, sides: 4 },
  'park-mango': { pose: 'power', side: .96, height: .04, reach: .094, clearance: .032, sides: 4 },
  'park-papaya': { pose: 'power', side: .96, height: .02, reach: .088, clearance: .030, sides: 4 },
  'park-kombucha': { pose: 'power', side: .94, height: -.10, reach: .088, clearance: .033, sides: 6 },
  'park-cup': { pose: 'power', side: .94, height: -.08, reach: .079, clearance: .029, sides: 6 },
  'park-bowl': { pose: 'power', side: .93, height: -.04, reach: .098, clearance: .038, sides: 6 },
  'park-plate': { pose: 'flat_edge', side: .97, height: -.18, reach: .112, clearance: .045, sides: 8 },
  'park-board': { pose: 'flat_edge', side: .97, height: -.10, reach: .112, clearance: .045, sides: 8 },
  'park-book': { pose: 'flat_edge', side: .96, height: -.06, reach: .110, clearance: .044, sides: 4 },
  'park-crate': { pose: 'power', side: .97, height: .04, reach: .097, clearance: .038, sides: 4 }
};

export function tabletopGripZones(id, [width, height, depth]) {
  const profile = tabletopGrips[id];
  if (!profile) return null;
  const count = profile.sides ?? 8;
  return Array.from({ length: count }, (_, i) => {
    const angle = 2 * Math.PI * i / count;
    const x = Math.cos(angle), z = Math.sin(angle);
    const precision = profile.pose === 'precision' || profile.pose === 'pinch';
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
