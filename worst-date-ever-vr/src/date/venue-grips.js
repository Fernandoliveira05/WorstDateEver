// Authored grip zones for the venue table props, mirroring the bedroom's
// per-object grip set (src/bedroom-grips.mjs). Every grabbable venue prop gets
// at least one authored zone so `authoredGrip` (src/grip-pose.mjs) snaps the
// hand onto the real rim/edge/neck instead of the size heuristic fallback.
//
// A prop is either curated here by id (the sushi/park pieces with tuned reach)
// or by a semantic family chosen from its id/kind/grip. The family generator
// produces the same zone shape `authoredGrip` already consumes, so the venue
// and the bedroom share one pose pipeline.

const APPROACH = 105;

const tabletopGrips = {
  'cantina-spaghetti': { pose: 'flat_edge', side: .97, height: -.137, reach: .112, clearance: .045, sides: 8, bottom: 'palm_support' },
  'sushi-platter': { pose: 'flat_edge', side: .96, height: 0, reach: .095, clearance: .035, sides: 4 },
  'sake-flask': { pose: 'power', side: .88, height: -.21, reach: .095, clearance: .042, sides: 4, round: false },
  'sake-cup': { pose: 'power', side: .90, height: -.05, reach: .077, clearance: .026, sides: 6 },
  'chopsticks': { pose: 'precision', side: .8, height: 0, reach: .073, clearance: .024, sides: 4 },
  'sushi-nigiri': { pose: 'precision', side: .90, height: .04, reach: .146, clearance: .036 },
  'sushi-onigiri': { pose: 'precision', side: .84, height: .05, reach: .149, clearance: .038 },
  'sushi-ramen': { pose: 'power', side: .88, height: -.16, reach: .091, clearance: .036 },
  'picnic-produce': { pose: 'power', side: .97, height: .10, reach: .087, clearance: .031, sides: 4, approachWeight: .027 },
  'bar-bottle': { pose: 'power', side: .94, height: -.12, reach: .088, clearance: .033, sides: 6 },
  // The caipirinha tumbler is short and wide: the hand has to sit low on the
  // wall and close with a short reach, or the fingers cross the open rim.
  'water-glass': { pose: 'power', side: .97, height: -.45, reach: .086, clearance: .020, sides: 6, wrapReach: .076, wrapClearance: .010, wrapBar: true },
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
  'park-crate': { pose: 'power', side: .97, height: .04, reach: .097, clearance: .038, sides: 4 },

  // Semantic families used when an id has no curated entry. A cup/glass is a
  // power wrap around the body plus a rim grab from above; a plate is a
  // lateral rim pinch plus palm support; a menu is an edge pinch; a bottle is
  // a body wrap plus a neck; cutlery and small food are precision pinches.
  cup: { pose: 'power', side: .94, height: -.08, reach: .079, clearance: .029, sides: 6, cap: 'power' },
  bottle: { pose: 'power', side: .94, height: -.12, reach: .088, clearance: .033, sides: 6, cap: 'power' },
  plate: { pose: 'flat_edge', side: .97, height: -.18, reach: .112, clearance: .045, sides: 8, bottom: 'palm_support' },
  menu: { pose: 'flat_edge', side: .96, height: 0, reach: .110, clearance: .040, sides: 4, rimReach: .102, rimClearance: .034, topThumb: true },
  cutlery: { pose: 'precision', side: .85, height: 0, reach: .100, clearance: .028, sides: 4 },
  pinch: { pose: 'precision', side: .92, height: .04, reach: .140, clearance: .034 },
  block: { pose: 'power', side: .97, height: -.04, reach: .10, clearance: .044, sides: 4, round: false }
};

// Choose a family for a prop with no curated entry. `hint` carries the
// authored `kind` and `grip` fields where the layout has them; otherwise the
// id name and the box proportions decide.
function classifyTabletop(id, { kind, grip } = {}, size) {
  const name = String(id ?? '').toLowerCase();
  const kindKey = String(kind ?? '').toLowerCase();
  const gripKey = String(grip ?? '').toLowerCase();
  const [width, height, depth] = size;
  const tall = height > Math.max(width, depth) * 1.35;
  const thin = Math.min(width, height, depth) < .035 && Math.max(width, depth) > .09;

  // Cutlery and chopsticks: a precision pinch along the shaft.
  if (/chopstick|hashi|fork|garfo|knife|faca|spoon|colher|cutlery/.test(name)) return 'cutlery';
  // Menus and books are edge-pinched slabs.
  if (/menu|cardapio|book|livro|manual|poems/.test(name)) return 'menu';
  // Bottles, flasks, jugs and cruets get a body wrap plus a neck.
  if (/bottle|flask|jug|bule|garrafa|vinegar|vinagre|olive|azeite|\boil\b/.test(name)) return 'bottle';
  // The authored `grip` pose is the most specific signal.
  if (gripKey === 'pinch') return 'pinch';
  if (gripKey === 'lateral') return 'plate';
  // The authored `kind` is next (authoritative for cups/plates/wraps/pinches).
  if (kindKey === 'plate' || kindKey === 'dish' || kindKey === 'board') return 'plate';
  if (kindKey === 'cup' || kindKey === 'mug' || kindKey === 'glass') return 'cup';
  if (kindKey === 'pinch') return 'pinch';
  if (kindKey === 'wrap') return tall ? 'bottle' : 'block';
  // Name-based shape priors for props that carry only a `grip` pose.
  if (/crate|caixa|box|bucket|balde|basket|cesta|vase|vaso|lantern|jar|pote|bowl|tigela|ramen|soup/.test(name)) return 'block';
  if (/plate|platter|tray|dish|board|prato|bandeja|tavola/.test(name)) return 'plate';
  if (/glass|copo|xicara|tulipa|mug|caipirinha|wine|vinho|lemonade|limonada|\bcup\b/.test(name)) return 'cup';
  if (/nigiri|maki|coxinha|petisco|napkin|guardanapo|salt|pepper|sal\b|pimenta|produce|fruit|strawberry|grape|banana|orange|mango|papaya|kombucha|snack/.test(name)) return 'pinch';
  // A generic power/handle grip falls back on the proportions.
  if (gripKey === 'power' || gripKey === 'handle') return tall ? 'bottle' : 'block';
  // Shape-only fallback for authored ids with no metadata.
  if (thin) return 'menu';
  if (tall) return 'bottle';
  if (height < Math.max(width, depth) * .35) return 'plate';
  return 'block';
}

function capZone(id, pose, [width, height, depth], top = true) {
  return {
    zone_id: id + (top ? '-top' : '-bottom'),
    left_hand_allowed: true,
    right_hand_allowed: true,
    local_position_m: [0, top ? height / 2 : -height / 2, 0],
    local_normal: [0, top ? 1 : -1, 0],
    local_tangent: [1, 0, 0],
    approach_half_angle_deg: APPROACH,
    finger_pose: pose,
    reach_m: .10,
    clearance_m: .03,
    fixed_wrist_tangent: false
  };
}

const handles = {
  'cantina-lemonade-jug': { center: [-.009, .01, .087], normal: [0, 0, 1], axis: [0, 1, 0] },
  'sake-flask': { center: [.017, .097, 0], normal: [0, 1, 0], axis: [0, 0, 1] },
  picnic_basket: { center: [-.039, .209, -.006], normal: [0, 1, 0], axis: [.40, 0, -.9165] }
};

// Wrist offsets measured in the grip basis after fitting the visible mesh.
const wristOffsets = {
  'sake-cup': { power: [-.023, -.023, -.023] },
  'sake-flask': { handle_hook: [0, 0, -.023] },
  'sushi-nigiri': { precision: [-.023, 0, -.023] },
  'cantina-lemonade-jug': { handle_hook: [0, 0, -.023] },
  'cantina-spaghetti': { flat_edge: [.023, .036, -.023] },
  'cantina-bread-basket': { power: [-.023, 0, .023] }
};

function handleZone(id) {
  const { center, normal, axis } = handles[id];
  return {
    zone_id: id + '-handle',
    left_hand_allowed: true, right_hand_allowed: true, two_hand_role: 'either',
    local_position_m: center, local_normal: normal, local_tangent: axis,
    approach_half_angle_deg: APPROACH, finger_pose: 'handle_hook',
    reach_m: .148, clearance_m: .025,
    contact_grip: {
      center_m: center, axis, finger_direction: normal.map(value => -value),
      thumb_direction: normal, finger_radius_m: .007, thumb_radius_m: .007,
      thumb_search: true
    }
  };
}

export function tabletopGripZones(id, size, hint = null) {
  const [width, height, depth] = size;
  const profile = tabletopGrips[id] ?? tabletopGrips[classifyTabletop(id, hint, size)];
  if (!profile) return null;
  const count = profile.sides ?? 8;
  const round = profile.round !== false;
  const halfX = width / 2, halfZ = depth / 2;
  const zones = [];
  for (let i = 0; i < count; i++) {
    const angle = 2 * Math.PI * i / count;
    const x = Math.cos(angle), z = Math.sin(angle);
    let anchor, normal;
    if (round) {
      // Round props (cups, glasses, bottles) put every anchor on a circle.
      anchor = [x * halfX * profile.side, z * halfZ * profile.side];
      normal = [x, 0, z];
    } else {
      // Box props (baskets, buckets, crates, flasks) project the anchor onto
      // the collider face so a wrap never starts inside the box.
      const onX = Math.abs(x) / halfX >= Math.abs(z) / halfZ - 1e-9;
      const scale = 1 / Math.max(Math.abs(x) / halfX, Math.abs(z) / halfZ);
      anchor = [x * scale, z * scale];
      normal = onX ? [Math.sign(x), 0, 0] : [0, 0, Math.sign(z)];
    }
    const tangent = [-normal[2], 0, normal[0]];
    zones.push({
      zone_id: (id ?? 'prop') + '-side-' + i,
      left_hand_allowed: true, right_hand_allowed: true,
      local_position_m: [anchor[0], height * profile.height, anchor[1]],
      local_normal: normal,
      // The tangent runs along the rim/edge (perpendicular to the outward
      // normal in the horizontal plane), so a side wrap keeps the wrist
      // horizontal instead of reaching down through the prop.
      local_tangent: tangent,
      approach_half_angle_deg: APPROACH,
      approach_weight: profile.approachWeight,
      fixed_wrist_tangent: false,
      finger_pose: profile.pose,
      reach_m: profile.reach,
      clearance_m: profile.clearance,
      // Short props such as the caipirinha tumbler need a tighter wrap than
      // the default .120 m side seat, otherwise the fingers reach past the rim.
      ...(profile.wrapReach ? { wrap_reach_m: profile.wrapReach } : {}),
      ...(profile.wrapClearance ? { wrap_clearance_m: profile.wrapClearance } : {}),
      ...(profile.wrapBar ? { wrap_bar: true } : {}),
      // A rim/edge pinch carries the prop palm-down with the wrist out along
      // the normal (mirrors the bedroom's acrossEdge for plates and boards).
      ...(profile.pose === 'flat_edge'
        ? { local_palm_normal: [0, -1, 0], local_wrist_direction: normal } : {}),
      ...(profile.rimReach ? { rim_reach_m: profile.rimReach } : {}),
      ...(profile.rimClearance ? { rim_clearance_m: profile.rimClearance } : {}),
      ...(profile.topThumb ? { top_thumb: true } : {})
    });
  }
  if (profile.cap) zones.push(capZone(id ?? 'prop', profile.cap, size, true));
  if (profile.bottom) zones.push(capZone(id ?? 'prop', profile.bottom, size, false));
  if (profile.pose === 'precision') {
    zones.unshift({
      ...capZone(id, 'precision', size),
      local_palm_normal: [0, 1, 0],
      local_wrist_direction: [id === 'chopsticks' ? 0 : 1, 0, id === 'chopsticks' ? 1 : 0],
      reach_m: id === 'chopsticks' ? .096 : .104,
      clearance_m: .025
    });
  }
  if (handles[id]) zones.unshift(handleZone(id));
  return zones.map(zone => {
    const wristOffset = wristOffsets[id]?.[zone.finger_pose];
    return wristOffset ? { ...zone, wrist_offset_m: wristOffset } : zone;
  });
}

// Resolve the radial profiles against visual geometry in the physics body's
// frame. Cast from outside so the anchor lands on the outer wall of a cup.
export function seatVenueGripZones(THREE, zones, surface) {
  if (!surface) return zones;
  const center = surface.bounds.getCenter(new THREE.Vector3());
  const span = surface.bounds.getSize(new THREE.Vector3()).length();
  return zones.flatMap(zone => {
    const normal = new THREE.Vector3(...zone.local_normal);
    const target = new THREE.Vector3(...zone.local_position_m);
    const handle = zone.finger_pose === 'handle_hook';
    if (!handle && Math.abs(normal.y) > .5) {
      target.x = center.x;
      target.z = center.z;
    } else if (!handle) {
      target.x = center.x;
      target.z = center.z;
      target.y = THREE.MathUtils.clamp(target.y, surface.bounds.min.y + .001, surface.bounds.max.y - .001);
    }
    const origin = target.clone().addScaledVector(normal, span);
    const inward = normal.clone().negate();
    const hit = surface.hit(origin, inward) ??
      (zone.finger_pose === 'precision' && normal.y > .5
        ? surface.hit(origin.add(new THREE.Vector3(0, 0, .012)), inward)
        : null);
    if (!hit) return [];
    const rim = zone.finger_pose === 'flat_edge';
    const pinch = zone.finger_pose === 'precision';
    const wrap = zone.finger_pose === 'power' && Math.abs(normal.y) < .5;
    const topThumb = rim && zone.top_thumb;
    return [{
      ...zone,
      local_position_m: hit.toArray(),
      ...(rim ? { reach_m: zone.rim_reach_m ?? .126, clearance_m: zone.rim_clearance_m ?? .025 } : {}),
      ...(wrap ? { reach_m: zone.wrap_reach_m ?? .120, clearance_m: zone.wrap_clearance_m ?? .019, thumb_up: true,
        local_tangent: [0, 1, 0], local_wrist_direction: zone.local_tangent } : {}),
      contact_grip: zone.contact_grip ?? {
        center_m: topThumb
          ? [hit.x - normal.x * .018, surface.bounds.max.y, hit.z - normal.z * .018]
          : rim ? hit.clone().addScaledVector(normal, -.010).toArray() : pinch ? hit.toArray() : [center.x, hit.y, center.z],
        axis: rim || pinch ? zone.local_tangent : [0, 1, 0],
        thumb_direction: rim ? [0, 1, 0] : pinch ? [0, -.5, -1] : undefined,
        thumb_station_m: rim ? 0 : undefined,
        thumb_search: rim || pinch,
        ...(wrap && zone.wrap_bar ? {
          finger_direction: normal.clone().negate().toArray(),
          finger_radius_m: .008,
          thumb_radius_m: .008
        } : {})
      }
    }];
  });
}
