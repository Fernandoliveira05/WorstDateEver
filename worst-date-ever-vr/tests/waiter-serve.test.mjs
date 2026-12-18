import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  SERVING_PROP_MAP, WRONG_ORDER_PROPS, SERVE_TIMING, servingCandidates, wrongOrderCandidates,
  tableSurfaceFromCollider, tableFocus, restHeightOnSurface, dinerPreference,
  reachablePreference, findTableSpot, placementInside, yawToward, facingDot,
  forwardFromYaw, servingYawAt, servingYawForDiners, isFacingTable, stepYaw
} from '../src/date/waiter-serve.mjs';
import {
  VENUE_CAST, VENUE_STAFF, VENUE_JOGGERS, DATE_MODEL_BY_VENUE, STAFF_MODELS_BY_VENUE,
  CHARACTER_MODELS, actorKeysForVenue, venueModels, venueCastFor, staffRoleModel, castProblems
} from '../src/date/venue-cast.mjs';
import { EVENT_CAUSE_STAGES } from '../src/date/event-causes.mjs';

const content = name => JSON.parse(readFileSync(new URL('../content/shared/' + name + '.json', import.meta.url)));
const menuCatalog = content('menu-items');

// --- placement math ---------------------------------------------------------

test('table surface and rest height come from the real collider top', () => {
  const surface = tableSurfaceFromCollider({ position: [1, .7, -2], size: [1.2, .06, .8] });
  assert.equal(surface.y, .73);
  assert.equal(surface.minX, .4);
  assert.equal(surface.maxX, 1.6);
  assert.equal(surface.minZ, -2.4);
  assert.equal(surface.maxZ, -1.6);
  assert.deepEqual(tableFocus(surface), { x: 1, z: -2 });
  const rest = restHeightOnSurface(surface, [.2, .1, .2]);
  assert.ok(Math.abs(rest - (.73 + .05)) < 1e-12);
});

test('a prop is placed inside the table edges, clear of blockers, resting within 5 mm', () => {
  const surface = tableSurfaceFromCollider({ position: [0, .75, 0], size: [1.2, .05, .8] });
  const size = [.18, .08, .18];
  const blocker = { minX: -.2, maxX: .2, minZ: -.25, maxZ: .05 };
  const spot = findTableSpot({
    wanted: [0, 0], size, surface, blockers: [blocker], margin: .006, clearance: .006
  });
  assert.ok(spot);
  assert.ok(Math.abs(spot.bottom - surface.y) < .005);
  assert.ok(Math.abs(spot.y - size[1] / 2 - surface.y) < 1e-12);
  assert.ok(placementInside(surface, spot.x, spot.z, size));
  // No interpenetration with the blocker (with clearance).
  const halfW = size[0] / 2, halfD = size[2] / 2;
  const overlaps = spot.x + halfW > blocker.minX - .006 && spot.x - halfW < blocker.maxX + .006 &&
    spot.z + halfD > blocker.minZ - .006 && spot.z - halfD < blocker.maxZ + .006;
  assert.equal(overlaps, false);
  // Picks the nearest free point to the wanted spot (cannot be inside blocker).
  assert.ok(spot.z >= .05 + halfD + .006 - 1e-9 || spot.x >= .2 + halfW + .006 - 1e-9 ||
    spot.x <= -.2 - halfW - .006 + 1e-9 || spot.z <= -.25 - halfD - .006 + 1e-9);
});

test('placement returns null when the prop cannot fit, and respects reach when possible', () => {
  const surface = tableSurfaceFromCollider({ position: [0, .75, 0], size: [.2, .05, .2] });
  assert.equal(findTableSpot({ wanted: [0, 0], size: [.3, .05, .3], surface, blockers: [] }), null);
  const small = tableSurfaceFromCollider({ position: [0, .75, 0], size: [1, .05, 1] });
  const blocker = { minX: -.5, maxX: .5, minZ: -.5, maxZ: 0 };
  const spot = findTableSpot({
    wanted: [0, .4], size: [.1, .05, .1], surface: small, blockers: [blocker],
    around: [0, -.6], maxDistance: .8
  });
  assert.ok(spot);
  assert.ok(Math.hypot(spot.x - 0, spot.z + .6) <= .8 + 1e-9);
});

test('a diner preference keeps the prop on the table and within reach', () => {
  const surface = tableSurfaceFromCollider({ position: [0, .75, -.27], size: [1.1, .05, .8] });
  const size = [.12, .05, .12];
  const pref = dinerPreference(surface, [0, 0, .38], size);
  assert.ok(placementInside(surface, pref[0], pref[1], size));
  assert.ok(pref[1] > 0, 'prefers the player side of the table');
  assert.ok(pref[1] <= surface.maxZ - size[2] / 2 - .006 + 1e-9);
  const pulled = reachablePreference(pref, { x: .9, z: -.44 }, .45);
  assert.ok(Math.abs(Math.hypot(pulled[0] - .9, pulled[1] + .44) - .45) < 1e-9);
});

test('every mapped menu item exists on its venue, is a real interactable prop, and has a reachable table spot', () => {
  const layouts = {
    sushi: content('sushi-layout'), bistro: content('cantina-layout'), bar: content('boteco-layout')
  };
  const services = { sushi: [.82, -.44], bistro: [-3.08, 1.28], bar: [-.62, -.26] };
  const arms = { sushi: .342, bistro: .351, bar: .287 };
  for (const venueKey of ['sushi', 'bistro', 'bar']) {
    const venueMenu = menuCatalog.venues[venueKey]?.map(item => item.id) ?? [];
    assert.deepEqual(Object.keys(SERVING_PROP_MAP[venueKey]).sort(), venueMenu.sort(), `${venueKey}: every item mapped`);
    const layout = layouts[venueKey];
    const collider = venueKey === 'bistro'
      ? layout.colliders.find(item => item.type === 'table-top' && item.id === 'Mesa_Jogador')
      : layout.colliders.find(item => item.profile === 'venue-table' &&
          Math.abs(item.position[0]) < .12 && Math.abs(item.position[2] + .27) < .2);
    const surface = tableSurfaceFromCollider(collider);
    const seat = layout.seats.find(item => item.id === 'player_seat').position;
    const props = layout.props.map(prop => ({
      id: prop.id,
      position: [prop.position[0], venueKey === 'bistro' ? prop.position[1] + prop.size[1] / 2 : prop.position[1], prop.position[2]],
      size: prop.size
    }));
    if (venueKey === 'sushi') {
      props.push({ id: 'sushi-ramen', position: [-.34, .826, -.49], size: [.19, .12, .19] });
      props.push({ id: 'sushi-onigiri', position: [-.32, .8145, -.30], size: [.08, .069, .038] });
    }
    props.push({ id: 'menu', position: venueKey === 'bistro' ? [-3.55, .782, 1.55] : layout.menu,
      size: [.21, .022, .3] });
    const ids = new Set(props.map(prop => prop.id));
    for (const [itemId, candidates] of Object.entries(SERVING_PROP_MAP[venueKey])) {
      assert.ok(candidates.length > 0 && candidates.every(id => ids.has(id)),
        `${venueKey}/${itemId}: candidate props exist (${candidates.join(', ')})`);
      const prop = props.find(entry => entry.id === candidates[0]);
      const nearTable = other => Math.abs(other.position[0] - surface.cx) < 1.1 &&
        Math.abs(other.position[2] - surface.cz) < .8;
      const blockers = props.filter(other => other.id !== prop.id && nearTable(other)).map(other => ({
        minX: other.position[0] - other.size[0] / 2, maxX: other.position[0] + other.size[0] / 2,
        minZ: other.position[2] - other.size[2] / 2, maxZ: other.position[2] + other.size[2] / 2
      }));
      const reach = arms[venueKey] + .17;
      const wanted = reachablePreference(dinerPreference(surface, seat, prop.size),
        { x: services[venueKey][0], z: services[venueKey][1] }, reach);
      const spot = findTableSpot({ wanted, size: prop.size, surface, blockers,
        around: { x: services[venueKey][0], z: services[venueKey][1] }, maxDistance: reach });
      assert.ok(spot, `${venueKey}/${itemId}: ${candidates[0]} has a reachable table spot`);
      assert.ok(placementInside(surface, spot.x, spot.z, prop.size), `${venueKey}/${itemId}: inside table edges`);
      assert.ok(Math.abs(spot.bottom - surface.y) < .005, `${venueKey}/${itemId}: rests on the tabletop`);
    }
    for (const id of WRONG_ORDER_PROPS[venueKey] ?? []) assert.ok(ids.has(id), `${venueKey}: wrong-order prop ${id}`);
  }
  assert.equal(SERVING_PROP_MAP.cafe, undefined);
  assert.equal(servingCandidates('cafe', 'cafe-pao-queijo'), null);
  assert.equal(servingCandidates('picnic', 'cafe-pao-queijo'), null);
  assert.deepEqual(wrongOrderCandidates('picnic'), null);
});

// --- facing logic -----------------------------------------------------------

test('serving yaw faces the table centre in every restaurant, including the bar', () => {
  const configs = {
    sushi: { collider: { position: [0, .745, -.27], size: [1.1, .05, .8] }, from: [.82, 0, -.44] },
    bistro: { collider: { position: [-4.0198, .742, 1.2802], size: [1.367, .05, .917] }, from: [-3.08, 0, 1.28] },
    bar: { collider: { position: [0, .7225, -.27], size: [.69, .055, .7] }, from: [-.62, 0, -.26] }
  };
  for (const [venue, { collider, from }] of Object.entries(configs)) {
    const surface = tableSurfaceFromCollider(collider);
    const yaw = servingYawAt({ x: from[0], z: from[2] }, surface);
    const dot = facingDot(yaw, { x: from[0], z: from[2] }, tableFocus(surface));
    assert.ok(dot >= .7, `${venue}: waiter faces the table (dot ${dot.toFixed(3)})`);
    assert.ok(Math.abs(dot - 1) < 1e-6);
    assert.equal(isFacingTable(yaw, { x: from[0], z: from[2] }, surface), true);
    // The old fixed -PI/2 yaw left the bar waiter with their back turned.
    if (venue === 'bar') {
      assert.ok(facingDot(-Math.PI / 2, { x: from[0], z: from[2] }, tableFocus(surface)) < -.7);
      assert.ok(yaw > 1.4, `bar server faces east (+x), got ${yaw}`);
    }
    // Turning is bounded and converges.
    let turned = -Math.PI / 2;
    for (let i = 0; i < 60; i++) turned = stepYaw(turned, yaw, 1 / 60, 8);
    assert.ok(Math.abs(Math.atan2(Math.sin(turned - yaw), Math.cos(turned - yaw))) < .02);
  }
});

test('diner-facing serving yaw still faces the table (dot > 0.7) in every restaurant', () => {
  const configs = {
    sushi: { collider: { position: [0, .745, -.27], size: [1.1, .05, .8] }, from: [.82, 0, -.44], seat: [0, 0, .38] },
    bistro: { collider: { position: [-4.0198, .742, 1.2802], size: [1.367, .05, .917] }, from: [-3.08, 0, 1.28], seat: [-4.01, 0, 2.08] },
    bar: { collider: { position: [0, .7225, -.27], size: [.69, .055, .7] }, from: [-.62, 0, -.26], seat: [0, 0, .28] }
  };
  for (const [venue, { collider, from, seat }] of Object.entries(configs)) {
    const surface = tableSurfaceFromCollider(collider);
    const yaw = servingYawForDiners({ x: from[0], z: from[2] }, surface, seat);
    const tableDot = facingDot(yaw, { x: from[0], z: from[2] }, tableFocus(surface));
    const dinerDot = facingDot(yaw, { x: from[0], z: from[2] }, seat);
    assert.ok(tableDot > 0.7, `${venue}: diner-facing yaw still faces the table (dot ${tableDot.toFixed(3)})`);
    assert.ok(dinerDot >= tableDot, `${venue}: turns toward the player side (${dinerDot.toFixed(3)} vs ${tableDot.toFixed(3)})`);
  }
});

test('wrong-order waiters also face the table at their stand point', () => {
  const geometry = {
    sushi: { collider: { position: [0, .745, -.27], size: [1.1, .05, .8] } },
    bistro: { collider: { position: [-4.0198, .742, 1.2802], size: [1.367, .05, .917] } }
  };
  for (const venue of Object.keys(geometry)) {
    const stage = EVENT_CAUSE_STAGES[venue].wrong_order;
    const [sx, , sz] = stage.route[stage.contactIndex];
    const surface = tableSurfaceFromCollider(geometry[venue].collider);
    const yaw = servingYawAt({ x: sx, z: sz }, surface);
    const dot = facingDot(yaw, { x: sx, z: sz }, tableFocus(surface));
    assert.ok(dot > .7, `${venue} wrong_order faces table at release`);
    assert.ok(isFacingTable(yaw, { x: sx, z: sz }, surface));
  }
  // Picnic water_spill must not be caused by the (absent) waiter.
  assert.notEqual(EVENT_CAUSE_STAGES.picnic.water_spill.actor, 'waiter');
  assert.equal(EVENT_CAUSE_STAGES.picnic.wrong_order, undefined);
});

// --- cast table rules -------------------------------------------------------

test('each venue has its own staff cast: sushi Yuki/Kenji, bistro BiaWaitress/Tiago, bar BarBlond/BarGuest', () => {
  assert.deepEqual(castProblems(), []);
  assert.equal(staffRoleModel('sushi', 'server'), 'yuki');
  assert.equal(staffRoleModel('sushi', 'counter'), 'kenji');
  assert.equal(staffRoleModel('bistro', 'server'), 'biawaitress');
  assert.equal(staffRoleModel('bistro', 'counter'), 'tiago');
  assert.equal(staffRoleModel('bar', 'server'), 'barblond');
  assert.equal(staffRoleModel('bar', 'counter'), 'barguest');
  assert.equal(staffRoleModel('picnic', 'server'), null);
  assert.equal(staffRoleModel('picnic', 'counter'), null);
  for (const venue of ['sushi', 'bistro', 'bar']) {
    const cast = VENUE_CAST[venue];
    assert.equal(cast[4], VENUE_STAFF[venue].counter);
    assert.equal(cast[5], VENUE_STAFF[venue].server);
  }
});

test('a staff model is never staff in another venue and never cast twice', () => {
  const owners = new Map();
  for (const [venue, models] of Object.entries(STAFF_MODELS_BY_VENUE)) {
    for (const model of models) {
      assert.ok(!owners.has(model), `${model} is staff in ${owners.get(model)} and ${venue}`);
      owners.set(model, venue);
      assert.ok(CHARACTER_MODELS.includes(model));
    }
  }
  assert.deepEqual(STAFF_MODELS_BY_VENUE.bar, ['barguest', 'barblond']);
  for (const [venue, models] of Object.entries(owners)) {
    for (const [other, cast] of Object.entries(VENUE_CAST)) {
      if (other === venue) continue;
      assert.ok(!Object.values(cast).includes(models), `${models} from ${venue} used in ${other}`);
    }
  }
  for (const venue of Object.keys(VENUE_CAST)) {
    const models = venueModels(venue);
    assert.equal(new Set(models).size, models.length, `${venue}: no duplicate models in one scene`);
    assert.ok(models.every(model => CHARACTER_MODELS.includes(model)), `${venue}: known models`);
    assert.equal(models[0], DATE_MODEL_BY_VENUE[venue]);
  }
});

test('the picnic has no server actor, no staff model and no menu/order mapping', () => {
  assert.equal(VENUE_CAST.picnic[5], undefined);
  assert.equal(actorKeysForVenue('picnic').length, 5);
  assert.equal(actorKeysForVenue('picnic')[5], undefined);
  assert.equal(venueCastFor('picnic')[5], undefined);
  const staffModels = new Set(Object.values(STAFF_MODELS_BY_VENUE).flat());
  for (const model of Object.values(VENUE_CAST.picnic))
    assert.ok(!staffModels.has(model), `picnic cast must not use a restaurant staff model (${model})`);
  for (const model of VENUE_JOGGERS.picnic)
    assert.ok(!Object.values(VENUE_CAST.picnic).includes(model) && model !== DATE_MODEL_BY_VENUE.picnic);
  assert.equal(SERVING_PROP_MAP.cafe, undefined);
  assert.equal(SERVE_TIMING.releaseAt > SERVE_TIMING.placeEnd, true);
});
