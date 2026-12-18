import assert from 'node:assert/strict';
import test from 'node:test';
import { register } from 'node:module';
import * as THREE from 'three';
import { dressParkScenery } from '../src/date/park-scene.js';
import { createParkWind } from '../src/date/park-wind.mjs';
import { createDateDirector } from '../src/date/director.mjs';
import { loadRejectionAssets } from '../src/date/rejection.js';

// The GLTF `loadParkScenery()` caches for the page: ParkStatic is a mesh,
// ParkFoliage a group around one merged mesh, under a scaled GLTF root.
function cachedScenery() {
  const scene = new THREE.Group();
  scene.scale.setScalar(2);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), new THREE.MeshStandardMaterial());
  ground.name = 'ParkStatic';
  const foliage = new THREE.Group();
  foliage.name = 'ParkFoliage';
  const leaves = new THREE.Mesh(new THREE.BoxGeometry(1, 4, 1), new THREE.MeshStandardMaterial());
  foliage.add(leaves);
  scene.add(ground, foliage);
  return { scene };
}

// What venue.dispose() does to everything under its group.
function disposeVenue(architecture) {
  architecture.removeFromParent();
  architecture.traverse(item => {
    if (!item.isMesh) return;
    item.geometry.dispose();
    item.material.dispose();
  });
}

test('a second park date mounts the same ground and foliage after the first is disposed', () => {
  const scenery = cachedScenery();
  const mounted = [];
  for (let date = 0; date < 3; date++) {
    const architecture = new THREE.Group();
    const statics = dressParkScenery(THREE, scenery, { architecture, wind: createParkWind(THREE) });
    assert.equal(statics.length, 2, `date ${date + 1} mounts ground and foliage`);
    assert.ok(architecture.getObjectByName('ParkStatic'), `date ${date + 1} has ground`);
    const foliage = architecture.getObjectByName('ParkFoliage');
    assert.ok(foliage?.isMesh, `date ${date + 1} has foliage`);
    assert.ok(foliage.geometry.attributes.swayWeight, 'foliage carries its sway weights');
    mounted.push(statics);
    disposeVenue(architecture);
  }
  // The cache is untouched: both nodes still live in the GLTF, not in a venue.
  assert.equal(scenery.scene.getObjectByName('ParkStatic').parent, scenery.scene);
  assert.equal(scenery.scene.getObjectByName('ParkFoliage').children.length, 1);
  // Each date mounts its own objects, sharing the cached geometry (no copy).
  assert.notEqual(mounted[0][0], mounted[1][0]);
  assert.equal(mounted[0][0].geometry, mounted[1][0].geometry);
});

test('the foliage sway is baked with the GLTF world scale, as before the clone', () => {
  const scenery = cachedScenery();
  const source = scenery.scene.getObjectByName('ParkFoliage').children[0];
  const architecture = new THREE.Group();
  dressParkScenery(THREE, scenery, { architecture, wind: createParkWind(THREE) });
  const foliage = architecture.getObjectByName('ParkFoliage');
  assert.equal(foliage.parent, architecture);
  assert.equal(source.parent.name, 'ParkFoliage');
  // amplitude .022 at the top of a 4 m box under a ×2 root: the weight is in
  // local units (÷ world scale 2), so it stays under amplitude / 2.
  const weights = foliage.geometry.attributes.swayWeight.array;
  assert.ok(Math.max(...weights) <= .022 / 2 + 1e-9);
  assert.ok(Math.max(...weights) > 0);
});

// ── The coordinator's start/leave state machine, with the real coordinator ──
// Venue, voice, ticket, director and conversation are stubs (see
// fixtures/coordinator-loader.mjs); the fade, the cut, the warm-up hold and the
// pending/stage/cut guards are the real code.
register('./fixtures/coordinator-loader.mjs', import.meta.url);
const { createDateCoordinator } = await import('../src/date/coordinator.js');

const PARK_HANDOFF = Object.freeze({ schemaVersion: 1, phase: 'exit', avatarGender: 'male',
  preference: 'all', matchId: 'caio', substance: 'none', profileIndex: 0 });

function harness({ warm = () => Promise.resolve(), liveDirector = false } = {}) {
  const calls = { tickets: [], venues: [], voices: [], changes: [], resets: 0, shown: [], weddings: [], rejections: [], assets: [] };
  const control = { warm, venue: null, time: 0, turns: 0, result: undefined };
  globalThis.__coordinatorStubs = {
    isParkDate: handoff => handoff.matchId === 'caio',
    loadDraftCheckpoint: () => null,
    parkTicketFailureIsFatal: () => true,
    openParkDateTicket: async () => {
      const ticket = { sessionId: 'ticket-' + (calls.tickets.length + 1) };
      calls.tickets.push(ticket);
      return ticket;
    },
    createConversationMachine: () => ({}),
    createDateDirector: (handoff, options) => {
      if (liveDirector) {
        const initial = createDateDirector(handoff, options);
        initial.tick(12);
        const checkpoint = initial.snapshot();
        checkpoint.session.relationship.interest = 69;
        for (const objective of checkpoint.session.objectives.slice(0, 4)) objective.progress = 2;
        control.director = createDateDirector(handoff, { ...options, checkpoint });
        return control.director;
      }
      const view = { time: 0, revision: 0, beat: null, wantsInitiative: false,
        session: { phase: 'dialogue', turnSequence: 0, activeEventId: null, completedEventIds: [], venueId: 'cafe', matchId: handoff.matchId } };
      return { view: () => ({ ...view, time: control.time, result: control.result,
        finalFeedback: 'A frase sorteada', session: { ...view.session, turnSequence: control.turns,
          phase: control.phase ?? (control.result ? 'completed' : 'dialogue') } }),
        tick(dt) { control.time += dt; },
        snapshot: () => ({}), react() {}, deferInitiative() {} };
    },
    createDateVoice: ({ ticket }) => {
      const voice = { ticket, released: 0, release() { voice.released++; }, initiate() {},
        state: () => ({ ready: true, busy: false, awaitingPlayerReply: false }) };
      calls.voices.push(voice);
      return voice;
    },
    loadWeddingHead: async () => new THREE.Group(),
    loadRejectionAssets,
    createRejection: (THREE, { environment, matchId, detail, onFinish }) => {
      const rejection = { kind: 'rejection', group: environment, player: new THREE.Vector3(), seatHeight: 1.23,
        matchId, detail, onFinish, activate() { this.activated = true; }, tick() {}, dispose() { this.disposed = true; } };
      calls.rejections.push(rejection);
      return rejection;
    },
    createWedding: (THREE, { environment, matchId, avatarGender, phrase, onFinish }) => {
      const wedding = { kind: 'wedding', group: environment, player: new THREE.Vector3(), seatHeight: 1.64,
        matchId, avatarGender, phrase, onFinish,
        activate() { this.activated = true; }, tick() {}, dispose() { this.disposed = true; } };
      calls.weddings.push(wedding);
      return wedding;
    },
    createVenue: async () => {
      const venue = { group: new THREE.Group(), player: new THREE.Vector3(), seatHeight: .96,
        disposed: 0, ticks: 0, dispose() { venue.disposed++; },
        tick(dt, view) { venue.ticks++; venue.caption = view.caption; venue.summary = view.showResultSummary; },
        speechSettled: view => view.caption === venue.caption && control.settledCaption === venue.caption,
        isInteracting: () => false, observe: () => ({}) };
      calls.venues.push(venue);
      if (control.venue) await control.venue;
      return venue;
    }
  };
  let coordinator;
  coordinator = createDateCoordinator(THREE, {
    camera: new THREE.Object3D(),
    load: async path => {
      calls.assets.push(path);
      if (control.failLoad) throw new Error('missing model');
      return { scene: new THREE.Group() };
    },
    show: text => calls.shown.push(text),
    change: stage => calls.changes.push(stage),
    seat() {},
    // main.js: phone.reset → RESET → updateStory → date.cancelStart().
    reset() { calls.resets++; coordinator.cancelStart(); },
    warm: () => control.warm()
  });
  return { coordinator, calls, control };
}

const flush = () => new Promise(resolve => setImmediate(resolve));
async function frames(coordinator, seconds, dt = 1 / 30) {
  for (let t = 0; t < seconds; t += dt) { coordinator.tick(dt); await flush(); }
}
async function settle(coordinator) {
  for (let i = 0; i < 600 && coordinator.starting(); i++) { coordinator.tick(1 / 30); await flush(); }
  assert.equal(coordinator.starting(), false, 'the fade cut finished');
}
const idle = { stage: false, pending: false, cut: null };
const pick = state => ({ stage: state.stage, pending: state.pending, cut: state.cut });

test('three park dates in a row each mount a fresh venue, ticket and voice', async () => {
  const { coordinator, calls } = harness();
  for (let n = 1; n <= 3; n++) {
    await coordinator.start(PARK_HANDOFF);
    await settle(coordinator);
    const venue = calls.venues[n - 1];
    assert.equal(coordinator.active(), venue, `date ${n} is mounted`);
    assert.equal(calls.tickets.length, n, `date ${n} opened its own park ticket`);
    assert.equal(calls.voices[n - 1].ticket, calls.tickets[n - 1]);
    await frames(coordinator, .5);
    assert.ok(venue.ticks > 1, `date ${n} runs`);
    assert.equal(coordinator.debugState().fade.visible, false);

    coordinator.restart();
    await settle(coordinator);
    assert.equal(coordinator.active(), null);
    assert.equal(venue.disposed, 1);
    assert.equal(calls.voices[n - 1].released, 1);
    assert.deepEqual(pick(coordinator.debugState()), idle, `nothing stays set after date ${n}`);
    assert.equal(coordinator.debugState().fade.visible, false);
  }
  assert.equal(calls.resets, 3);
  assert.deepEqual(calls.changes.map(stage => stage && calls.venues.indexOf(stage)), [0, null, 1, null, 2, null]);
  assert.deepEqual(calls.shown, []);
});

test('a start pressed during the leave fade or its warm-up hold is ignored and leaves nothing set', async () => {
  let releaseHold;
  const { coordinator, calls, control } = harness();
  await coordinator.start(PARK_HANDOFF);
  await settle(coordinator);
  control.warm = () => new Promise(resolve => { releaseHold = resolve; });

  coordinator.restart();
  await frames(coordinator, .1);
  assert.equal(coordinator.debugState().cut.kind, 'leave');
  await coordinator.start(PARK_HANDOFF);           // before the swap
  await frames(coordinator, .4);
  assert.equal(coordinator.debugState().cut.hold, true, 'the bedroom warm-up holds the fade');
  await coordinator.start(PARK_HANDOFF);           // during the hold
  assert.equal(calls.tickets.length, 1, 'no ticket is opened for an ignored start');
  releaseHold();
  await settle(coordinator);
  assert.deepEqual(pick(coordinator.debugState()), idle);

  control.warm = () => Promise.resolve();
  await coordinator.start(PARK_HANDOFF);
  await settle(coordinator);
  assert.equal(coordinator.active(), calls.venues[1], 'the next start mounts a fresh date');
});

test('cancelling a start while the venue loads or before the swap lets the next start mount', async () => {
  const { coordinator, calls, control } = harness();
  let loaded;
  control.venue = new Promise(resolve => { loaded = resolve; });
  const loading = coordinator.start(PARK_HANDOFF);
  await flush();
  coordinator.cancelStart();
  loaded();
  await loading;
  assert.equal(calls.venues[0].disposed, 1, 'the venue that finished after the cancel is dropped');
  assert.deepEqual(pick(coordinator.debugState()), idle);

  control.venue = null;
  await coordinator.start(PARK_HANDOFF);
  assert.equal(coordinator.debugState().cut.kind, 'enter');
  coordinator.cancelStart();                       // fade running, venue not swapped in yet
  assert.equal(calls.venues[1].disposed, 1);
  assert.deepEqual(pick(coordinator.debugState()), idle);
  assert.equal(coordinator.debugState().fade.visible, false);

  await coordinator.start(PARK_HANDOFF);
  await settle(coordinator);
  assert.equal(coordinator.active(), calls.venues[2]);
  assert.equal(calls.tickets.length, 3);
});

test('a warm-up that fails never leaves the fade held black', async () => {
  const { coordinator, calls } = harness({ warm: () => Promise.reject(new Error('compile lost')) });
  await coordinator.start(PARK_HANDOFF);
  await settle(coordinator);
  assert.equal(coordinator.active(), calls.venues[0]);
  coordinator.restart();
  await settle(coordinator);
  assert.deepEqual(pick(coordinator.debugState()), idle);
  await coordinator.start(PARK_HANDOFF);
  await settle(coordinator);
  assert.equal(coordinator.active(), calls.venues[1]);
});

test('pause freezes the date clock and venue, and a restart returns to the bedroom', async () => {
  const { coordinator, calls } = harness();
  await coordinator.start(PARK_HANDOFF);
  await settle(coordinator);
  await frames(coordinator, 1);
  const stage = coordinator.active();
  const { ticks } = stage;
  const { time } = coordinator.getView();
  coordinator.setPaused(true);
  await frames(coordinator, 3);
  assert.equal(coordinator.getView().time, time);
  assert.equal(stage.ticks, ticks);
  coordinator.setPaused(false);
  await frames(coordinator, 1);
  assert.ok(coordinator.getView().time > time);
  assert.ok(stage.ticks > ticks);
  coordinator.restart({ newGame: true });
  await settle(coordinator);
  assert.equal(coordinator.active(), null);
  assert.equal(calls.resets, 1);
  assert.equal(stage.disposed, 1);
});

test('only a successful date swaps the venue for a wedding and returns to the bedroom after it', async () => {
  const { coordinator, calls, control } = harness();
  await coordinator.start(PARK_HANDOFF);
  await settle(coordinator);
  control.result = 'good';
  coordinator.tick(.05);
  await flush();
  await frames(coordinator, .8);
  assert.equal(coordinator.active(), calls.venues[0]);
  assert.equal(coordinator.debugState().fade.visible, true);
  await settle(coordinator);

  const [wedding] = calls.weddings;
  assert.equal(calls.venues[0].disposed, 1);
  assert.deepEqual(calls.assets, ['wedding.glb']);
  assert.equal(calls.voices[0].released, 1);
  assert.equal(coordinator.active(), wedding);
  assert.equal(wedding.activated, true);
  assert.equal(wedding.matchId, PARK_HANDOFF.matchId);
  assert.equal(wedding.avatarGender, PARK_HANDOFF.avatarGender);
  assert.equal(wedding.phrase, 'A frase sorteada');

  wedding.onFinish();
  await settle(coordinator);
  assert.equal(wedding.disposed, true);
  assert.equal(coordinator.active(), null);
  assert.equal(calls.resets, 1);
  assert.equal(calls.rejections.length, 0);
});

const rejectionAssets = {
  caio: ['Characters/Roxo.glb', '../park/park-scenery.glb?v=2'],
  rafa: ['Characters/Topete.glb', '../sushi/room.glb?v=2'],
  bia: ['Characters/Bia.glb', '../cantina/cantina-room.glb?v=2'],
  luiza: ['Characters/Cowgirl.glb', '../boteco/room.glb?v=2', '../date/wedding/jorge.glb?v=1']
};

for (const [matchId, assets] of Object.entries(rejectionAssets))
for (const result of ['awkward', 'disaster']) test(matchId + ' ' + result + ' preloads the rejection during the farewell and plays it once after departure', async () => {
  const { coordinator, calls, control } = harness();
  await coordinator.start({ ...PARK_HANDOFF, matchId });
  await settle(coordinator);
  control.phase = 'ending';
  control.result = result;
  await frames(coordinator, .6);
  assert.deepEqual(calls.assets, assets);
  const [venue] = calls.venues;
  assert.equal(coordinator.active(), venue);
  assert.equal(venue.summary, false);
  assert.equal(calls.rejections.length, 0);
  control.phase = 'completed';
  await frames(coordinator, .1);
  await settle(coordinator);
  const [ending] = calls.rejections;
  assert.equal(coordinator.active(), ending);
  assert.equal(ending.activated, true);
  assert.equal(ending.matchId, matchId);
  assert.equal(ending.detail, result === 'awkward' ? 'A frase sorteada' : undefined);
  assert.equal(calls.weddings.length, 0);
  assert.equal(calls.rejections.length, 1);
  assert.deepEqual(calls.assets, assets);
  assert.equal(venue.disposed, 1);
  ending.onFinish();
  await settle(coordinator);
  assert.equal(ending.disposed, true);
  assert.equal(coordinator.active(), null);
  assert.equal(calls.voices[0].released, 1);
  assert.equal(calls.resets, 1);
});

test('a rejection preview needs no date and preserves the bedroom state for all four partners', async () => {
  const { coordinator, calls } = harness();
  await coordinator.previewRejection('unknown');
  assert.equal(calls.assets.length, 0);
  for (const id of ['caio', 'rafa', 'bia', 'luiza']) {
    await Promise.all([coordinator.previewRejection(id), coordinator.previewWedding('caio')]);
    await settle(coordinator);
    const ending = coordinator.active();
    assert.equal(ending.kind, 'rejection');
    assert.equal(ending.matchId, id);
    assert.equal(ending.detail, undefined);
    ending.onFinish();
    await settle(coordinator);
    assert.equal(coordinator.active(), null);
    assert.equal(ending.disposed, true);
  }
  assert.equal(calls.rejections.length, 4);
  assert.equal(calls.weddings.length, 0);
  assert.equal(calls.tickets.length, 0);
  assert.equal(calls.voices.length, 0);
  assert.equal(calls.resets, 0);
});

test('a missing rejection asset leaves the regular summary and restart available', async () => {
  const { coordinator, calls, control } = harness();
  control.failLoad = true;
  await coordinator.start(PARK_HANDOFF);
  await settle(coordinator);
  control.result = 'disaster';
  await frames(coordinator, .3);
  assert.equal(coordinator.active(), calls.venues[0]);
  assert.equal(calls.venues[0].summary, true);
  assert.equal(calls.rejections.length, 0);
  coordinator.restart();
  await settle(coordinator);
  assert.equal(calls.voices[0].released, 1);
  assert.equal(calls.resets, 1);
});

test('the wedding fade starts only after the venue finishes the reply and farewell', async () => {
  const { coordinator, calls, control } = harness({ liveDirector: true });
  await coordinator.start(PARK_HANDOFF);
  await settle(coordinator);
  const venue = coordinator.active();
  assert.match(coordinator.getView().requirementNotice.text, /69%/);
  const reply = { text: 'Quero ouvir mais sobre isso.', gesture: 'nod', relationshipDelta: { interest: 1 } };
  assert.ok(control.director.remote(0, reply, 'Podemos nos ver no fim de semana?'));

  await frames(coordinator, 8);
  assert.equal(venue.caption, reply.text);
  assert.equal(coordinator.starting(), false);
  control.settledCaption = reply.text;
  coordinator.tick(.05);
  assert.match(venue.caption, /Amei você/);

  await frames(coordinator, 8);
  assert.equal(coordinator.starting(), false);
  assert.equal(calls.voices[0].released, 0);
  control.settledCaption = venue.caption;
  coordinator.tick(.05);
  await flush();
  assert.equal(coordinator.starting(), true);
  await settle(coordinator);
  assert.equal(coordinator.active().matchId, PARK_HANDOFF.matchId);
});

test('the last conversation is the default wedding choice and the selector can override it', async () => {
  const { coordinator, calls, control } = harness();
  await coordinator.previewWedding();
  assert.equal(coordinator.lastWeddingPartner(), undefined);
  assert.equal(calls.assets.length, 0);

  await coordinator.start(PARK_HANDOFF);
  await settle(coordinator);
  control.turns = 1;
  coordinator.tick(.05);
  coordinator.restart();
  await settle(coordinator);
  assert.equal(coordinator.lastWeddingPartner(), 'caio');

  control.turns = 0;
  await coordinator.start({ ...PARK_HANDOFF, matchId: 'bia', avatarGender: 'female' });
  await settle(coordinator);
  coordinator.restart();
  await settle(coordinator);

  await Promise.all([coordinator.previewWedding(), coordinator.previewWedding()]);
  await settle(coordinator);
  const [wedding] = calls.weddings;
  assert.equal(coordinator.active(), wedding);
  assert.equal(wedding.matchId, 'caio');
  assert.equal(wedding.avatarGender, 'male');
  assert.match(wedding.phrase, /Caio/);
  assert.deepEqual(calls.assets, ['wedding.glb']);
  assert.equal(calls.tickets.length, 1);
  assert.equal(calls.voices.length, 2);
  wedding.onFinish();
  await settle(coordinator);
  assert.equal(coordinator.active(), null);
  assert.equal(wedding.disposed, true);
  assert.equal(calls.resets, 2);

  await coordinator.previewWedding('bia', 'female');
  await settle(coordinator);
  assert.equal(coordinator.active().matchId, 'bia');
  assert.ok(calls.assets.every(path => !path.includes('jorge.glb')));
  assert.match(coordinator.active().phrase, /Bia/);
  assert.equal(coordinator.lastWeddingPartner(), 'caio');
  coordinator.active().onFinish();
  await settle(coordinator);
  assert.equal(coordinator.active(), null);

  await coordinator.previewWedding('luiza', 'female');
  await settle(coordinator);
  assert.equal(coordinator.active().matchId, 'luiza');
  assert.ok(calls.assets.at(-1).includes('jorge.glb'));
});
