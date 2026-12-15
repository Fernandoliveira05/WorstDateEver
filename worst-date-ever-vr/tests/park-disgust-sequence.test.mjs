// The dog-poop climax for caio: an authored, game-state-owned sequence
// (shock -> disgust + insult -> complaint -> "Eu vou embora." -> departure).
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import * as THREE from 'three';
import WebSocket from 'ws';
import { createDateDirector } from '../src/date/director.mjs';
import { buildImpactEvent } from '../src/date/impact-event.mjs';
import { authoredSpeech } from '../src/date/authored-speech.mjs';
import { createActionController } from '../src/date/action-controller.mjs';
import { createFirstDateServer } from '../server/src/first-date.mjs';
import { loadGlb } from '../tools/character-audit.mjs';

const content = name => JSON.parse(readFileSync(new URL('../content/shared/' + name + '.json', import.meta.url)));
const { personas } = content('personas');
const { events: catalog } = content('events');
const dialogue = content('dialogue');
const reactions = content('date-reactions');
const clips = content('speech-clips');
const poopReaction = reactions.find(item => item.id === 'impact_poop');
const sequence = poopReaction.sequences.caio;
const entryFor = matchId => ({ schemaVersion: 1, phase: 'exit', avatarGender: 'female', preference: 'all',
  matchId, substance: 'none', profileIndex: 0 });
const poopImpact = () => buildImpactEvent({
  t: 9, prop: { id: 'poop', kind: 'poop', material: 'cloth', body: { mass: .05 } },
  speed: 3, impulse: .15, worldDir: [0, 0, -1], actorQuaternion: { x: 0, y: 0, z: 0, w: 1 },
  part: 'head', source: 'thrown', actorState: 'partial'
});
const director = personaId => {
  const d = createDateDirector(entryFor(personaId), { sessionId: 'seq-' + personaId, seed: 1, catalog,
    persona: personas.find(person => person.id === personaId), dialogue, reactions });
  d.tick(8);
  return d;
};

test('the caio sequence is authored content: shock, insult, complaint, leave, in 8-13 s', () => {
  const steps = sequence.steps;
  assert.equal(steps.length, 4);
  assert.deepEqual(steps.map(step => step.gesture), ['startle', 'disgust', 'disgust', 'disgust']);
  assert.equal(steps[0].at, 0);
  for (let i = 1; i < steps.length; i++) assert.ok(steps[i].at > steps[i - 1].at, 'steps are in order');
  assert.match(steps[1].line, /cocô/i);
  assert.match(steps[1].line, /troglodita/i, 'a mild, in-character insult');
  assert.match(steps[2].line, /fedor/i, 'a complaint about the smell');
  assert.equal(steps.at(-1).line, 'Chega. Eu vou embora.');
  const total = steps.at(-1).at + sequence.departAfterS;
  assert.ok(total >= 8 && total <= 13, 'departure at ' + total + ' s');
  assert.ok(sequence.ending.length <= 180 && /cocô/.test(sequence.ending) && /embora/.test(sequence.ending));
});

test('every sequence line has a mono caio clip and is in the authored TTS set', () => {
  const caio = personas.find(person => person.id === 'caio');
  const authored = authoredSpeech(caio, dialogue, reactions);
  for (const { line } of sequence.steps) {
    assert.ok(authored.has(line), 'authored speech: ' + line);
    const path = clips.caio[line];
    assert.ok(path, 'clip indexed: ' + line);
    const file = new URL('../public/assets/date/speech/' + path, import.meta.url);
    assert.ok(existsSync(file), path);
    // First MPEG frame header after any ID3v2 tag: channel mode 3 = mono.
    const bytes = readFileSync(file);
    let offset = bytes.subarray(0, 3).toString() === 'ID3' ?
      10 + ((bytes[6] & 127) << 21 | (bytes[7] & 127) << 14 | (bytes[8] & 127) << 7 | bytes[9] & 127) : 0;
    while (offset < bytes.length - 4 && !(bytes[offset] === 0xff && (bytes[offset + 1] & 0xe0) === 0xe0)) offset++;
    assert.equal(bytes[offset + 3] >> 6, 3, path + ' is mono');
  }
  // Other personas never get the caio-only lines.
  const rafa = authoredSpeech(personas.find(person => person.id === 'rafa'), dialogue, reactions);
  assert.ok(!rafa.has(sequence.steps[1].line));
});

test('the dog-poop sequence plays its lines in order on the director clock and ends the date', () => {
  const d = director('caio');
  assert.equal(d.react('impact_light', 3, 'front', poopImpact()), true);
  const start = d.view();
  assert.equal(start.result, 'disaster');
  assert.equal(start.session.phase, 'ending');
  assert.equal(start.caption, sequence.steps[0].line);
  assert.equal(start.gesture, 'startle');
  assert.ok(Math.abs(start.departureAt - (start.time + sequence.steps.at(-1).at + sequence.departAfterS)) < 1e-9);
  assert.equal(start.finalFeedback, sequence.ending);
  assert.match(start.summary, /poop/i);
  assert.match(start.summary, /troglodita/);
  const heard = [{ line: start.caption, at: 0, gesture: start.gesture }];
  let last = start.revision;
  while (d.view().session.phase !== 'completed' && d.view().time < start.time + 30) {
    d.tick(1 / 30);
    const view = d.view();
    if (view.revision !== last) {
      last = view.revision;
      heard.push({ line: view.caption, at: view.time - start.time, gesture: view.gesture });
    }
    // An LLM reply can never cut in: the date is already ending.
    assert.equal(d.remote(view.session.turnSequence, { text: 'Tudo bem!', gesture: 'nod', intent: 'smalltalk' }, 'oi'), false);
  }
  assert.deepEqual(heard.map(item => item.line), sequence.steps.map(step => step.line));
  heard.forEach((item, i) => assert.ok(Math.abs(item.at - sequence.steps[i].at) < .05, item.line + ' at ' + item.at));
  assert.ok(heard.at(-1).at < start.departureAt - start.time, 'he says he is leaving before he stands');
  const end = d.view();
  assert.equal(end.session.phase, 'completed');
  assert.equal(end.result, 'disaster');
  assert.equal(end.reactionSequence.done, true);
  assert.ok(end.actions.some(action => action.choiceId === 'impact_poop'), 'the session records the event');
  assert.ok(Math.abs(end.reactionSequence.disgustAt - end.reactionSequence.startedAt - sequence.steps[1].at) < 1e-9);
});

test('other personas and other impacts are unaffected by the sequence', () => {
  // A persona without an authored sequence keeps the single line.
  const d = director('rafa');
  assert.equal(d.react('impact_light', 3, 'front', poopImpact()), true);
  const view = d.view();
  assert.equal(view.caption, poopReaction.line);
  assert.equal(view.gesture, 'disgust');
  assert.equal(view.reactionSequence, null);
  assert.ok(Math.abs(view.departureAt - (view.time + 1.5)) < 1e-9);
  // A non-poop impact on caio never starts a sequence.
  const c = director('caio');
  assert.equal(c.react('impact_light', 3, 'front'), true);
  assert.equal(c.view().reactionSequence, null);
  assert.equal(c.view().session.phase, 'dialogue');
});

test('the server session memory records the dog-poop climax', async t => {
  const seen = [];
  const server = createFirstDateServer({ speech: null, providers: {
    transcribe: async () => '',
    reply: async context => {
      seen.push(context);
      return { text: 'Ok.', gesture: 'nod', intent: 'smalltalk', emotion: 'neutral',
        memory: { facts: [], contradictions: [], topics: [] } };
    }
  } });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = 'http://127.0.0.1:' + server.address().port;
  const ticket = await (await fetch(base + '/v1/date/session', { method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(entryFor('caio')) })).json();
  const ws = new WebSocket(base.replace(/^http/, 'ws') + ticket.socketPath + '?token=' + ticket.token);
  const closed = once(ws, 'close');
  await once(ws, 'open');
  const send = data => ws.send(JSON.stringify({ sessionId: ticket.sessionId, turnId: 1, ...data }));
  send({ type: 'date.context', actions: [{ eventId: '', choiceId: 'impact_poop' }],
    world: { event: null, actors: [], held: [], impacts: [] } });
  send({ type: 'npc.initiate' });
  await closed;
  assert.equal(seen.length, 1);
  assert.match(JSON.stringify(seen[0]), /troglodita/, 'the reply context carries the recorded event');
});

const roxo = await loadGlb('public/assets/bedroom/Characters/Roxo.glb');

test('a held disgust keeps its face, averts the head and eases back after release', () => {
  const scene = roxo.scene.clone(true);
  scene.updateMatrixWorld(true);
  const bones = {};
  scene.traverse(node => { if (node.isBone) bones[node.name] = node; });
  const mixer = new THREE.AnimationMixer(scene);
  mixer.clipAction(roxo.animations.find(clip => clip.name === 'Idle')).play();
  const controller = createActionController({ THREE, mixer, animations: roxo.animations, bones, actor: scene,
    headLook: true, posture: () => 'seated' });
  const forward = () => new THREE.Vector3(0, 0, 1).applyQuaternion(bones.Head.getWorldQuaternion(new THREE.Quaternion()));
  mixer.update(0);
  const rest = forward();
  let frame;
  for (let t = 0; t <= 6; t += 1 / 30) {
    controller.hold('disgust', { source: 'scripted', age: t });
    frame = controller.update(t, 1 / 30);
    mixer.update(1 / 30);
  }
  assert.equal(frame.winner.clip, 'Seated_Disgust');
  // armLead: three part layers; all at full share once settled.
  const parts = frame.layers.filter(layer => layer.key.startsWith('Seated_Disgust|upper|'));
  assert.deepEqual(parts.map(layer => layer.key.split('|')[2]).sort(), ['forearm', 'rest', 'upperarm']);
  assert.ok(parts.every(layer => layer.share === 1));
  assert.ok(frame.avert > .99, 'head avert reached');
  const away = forward().angleTo(rest);
  assert.ok(away > .2, 'the head is turned away ' + away.toFixed(2) + ' rad');
  // The face holds at full weight for the whole 6 s hold (not the 3 s default).
  const held = controller.face(6);
  assert.equal(held.length, 1);
  assert.equal(held[0].name, 'disgust');
  assert.ok(held[0].weight > .99, 'full weight after 6 s: ' + held[0].weight);
  // Release: the face fades within .8 s and the head eases back, no snap.
  frame = controller.update(6.05, 1 / 30);
  assert.ok(frame.avert > .8 && frame.avert < 1, 'avert eases out, no snap');
  assert.ok(controller.face(6.5)[0].weight < 1 && controller.face(7)?.length === 0);
});

test('pain onset: forearms lead and upper arms lag, so the arm folds before it lifts', () => {
  const scene = roxo.scene.clone(true);
  const mixer = new THREE.AnimationMixer(scene);
  mixer.clipAction(roxo.animations.find(clip => clip.name === 'Idle')).play();
  const controller = createActionController({ THREE, mixer, animations: roxo.animations, posture: () => 'seated' });
  controller.play('pain', { source: 'reaction', at: 0 });
  let frame;
  for (let t = 0; t <= .1; t += 1 / 60) frame = controller.update(t, 1 / 60);
  const share = part => frame.layers.find(layer => layer.key === 'Seated_Pain_Head|upper|' + part).share;
  assert.ok(share('forearm') > share('rest') && share('rest') > share('upperarm'),
    JSON.stringify(frame.layers));
});
