import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { ACTION_CONTEXTS, ACTION_LAYERS, DATE_ACTIONS, FALLBACK_KINDS, LEGACY_GESTURES, LLM_GESTURES,
  PROCEDURAL_GESTURES, gesturePromptLines, isPersonaGesture, personaGestures } from '../src/date/date-actions.mjs';
import { RAGDOLL_YIELD_STATES, canInterrupt, conversationState, createActionController, maskClip,
  upperBodyBones } from '../src/date/action-controller.mjs';
import { gestureInstruction, gestures as providerGestures, replySchemaFor } from '../server/src/providers.mjs';
import { createDateDirector } from '../src/date/director.mjs';
import { EMOTION_LAYERS } from '../src/face/jali.mjs';
import { loadGlb } from '../tools/character-audit.mjs';

const json = path => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const personas = json('../content/shared/personas.json').personas;
const replyContract = json('../specs/002-vr-first-date/contracts/npc-reply.schema.json');
const SECTION_8 = ['Seated_Idle_Shift', 'Seated_CrossArms', 'Seated_LookAway', 'Seated_Laugh', 'Seated_Shrug',
  'Seated_Point', 'Seated_CheckPhone', 'Seated_Wave', 'Seated_Disgust', 'Seated_Pain_Head', 'Seated_Dizzy',
  'Seated_LeanBack', 'Stand_Up_From_Floor', 'Sit_Down_To_Floor', 'GetUp_From_Back', 'GetUp_From_Front',
  'Stand_Dizzy', 'Stand_StepBack', 'Stand_Disgust_Leave'];
const EXISTING_CLIPS = ['Idle', 'Idle_Neutral', 'Walk', 'Sit', 'Talk', 'Wave', 'Eat', 'Drink', 'React'];

test('catalog entries are complete and every action can be drawn without a clip', () => {
  const ids = new Set();
  for (const action of DATE_ACTIONS) {
    assert.match(action.id, /^[a-z_]+$/);
    assert.ok(!ids.has(action.id), 'duplicate ' + action.id);
    ids.add(action.id);
    assert.ok(action.description.length > 10, action.id);
    assert.ok(action.emotions.length, action.id);
    assert.ok(action.contexts.length && action.contexts.every(context => ACTION_CONTEXTS.includes(context)), action.id);
    assert.ok(ACTION_LAYERS.includes(action.layer), action.id);
    assert.ok(FALLBACK_KINDS.includes(action.proceduralFallback), action.id + ' fallback');
    assert.ok(Number.isInteger(action.priority) && action.priority >= 0 && action.priority <= 9, action.id);
    for (const key of ['cooldownS', 'durationS']) assert.ok(action[key] >= 0, action.id + ' ' + key);
    assert.equal(typeof action.interruptible, 'boolean');
    assert.equal(typeof action.loop, 'boolean');
    assert.ok(action.faceLayer === null || action.faceLayer in EMOTION_LAYERS, action.id + ' face ' + action.faceLayer);
    for (const pose of ['seated', 'standing'])
      for (const clip of action.clips[pose]) assert.ok([...SECTION_8, ...EXISTING_CLIPS].includes(clip), clip);
  }
  for (const id of ['look_at_player', 'cross_arms', 'look_away', 'laugh', 'sit_down', 'stand_up', 'wave', 'step_back',
    'point_at_object', 'check_phone', 'shrug', 'idle_shift', 'nod', 'sip', 'eat', 'lean_in', 'disgust', 'pain',
    'dizzy', 'leave', 'look_around']) assert.ok(ids.has(id), id);
  // Every section-8 clip id the Blender worker authors has a consumer.
  const used = new Set(DATE_ACTIONS.flatMap(action => [...action.clips.seated, ...action.clips.standing]));
  for (const clip of SECTION_8) assert.ok(used.has(clip), clip);
});

test('LLM gesture enum, personas, contract and director share the catalog', () => {
  assert.deepEqual(providerGestures, LLM_GESTURES);
  for (const id of LEGACY_GESTURES) assert.ok(LLM_GESTURES.includes(id), id);
  assert.deepEqual(replyContract.properties.gesture.enum, LLM_GESTURES);
  for (const persona of personas) {
    assert.ok(persona.allowedGestures.every(id => LLM_GESTURES.includes(id)), persona.id);
    assert.deepEqual(personaGestures(persona), LLM_GESTURES.filter(id => persona.allowedGestures.includes(id)));
    assert.deepEqual(replySchemaFor(persona).properties.gesture.enum, personaGestures(persona));
    for (const id of LEGACY_GESTURES) assert.ok(isPersonaGesture(persona, id), persona.id + ' keeps ' + id);
  }
  // The park date gets the whole LLM subset; the others keep the original seven.
  assert.deepEqual(personaGestures(personas.find(p => p.id === 'caio')), LLM_GESTURES);
  assert.deepEqual(personaGestures(personas.find(p => p.id === 'bia')), LEGACY_GESTURES);
  // Non-LLM actions (physical reactions, locomotion) can never be chosen by the model.
  for (const id of ['pain', 'dizzy', 'leave', 'sit_down', 'get_up', 'idle_shift', 'startle'])
    assert.ok(!LLM_GESTURES.includes(id), id);
  const prompt = gestureInstruction(personas[0]);
  assert.match(prompt, /cross_arms: Cruza os braços/);
  for (const clip of [...SECTION_8, ...EXISTING_CLIPS]) assert.ok(!prompt.includes(clip), 'prompt leaks clip ' + clip);
  assert.ok(!gesturePromptLines(personas[1]).includes('cross_arms'));

  const makeDirector = persona => createDateDirector({ schemaVersion: 1, phase: 'exit', avatarGender: 'female',
    preference: 'all', matchId: persona.id, substance: 'none' }, {
    sessionId: 'test', seed: 3, catalog: json('../content/shared/events.json').events, persona,
    dialogue: json('../content/shared/dialogue.json'), reactions: json('../content/shared/date-reactions.json'),
    eventConfig: {} });
  const director = makeDirector(personas.find(p => p.id === 'caio'));
  director.tick(30);
  assert.equal(director.remote(director.view().session.turnSequence, { text: 'Hm.', gesture: 'disgust',
    emotion: 'annoyed', intent: 'smalltalk' }, 'oi'), true);
  assert.equal(director.view().gesture, 'disgust');
  const other = makeDirector(personas.find(p => p.id === 'bia'));
  other.tick(30);
  assert.equal(other.remote(other.view().session.turnSequence, { text: 'Hm.', gesture: 'disgust',
    emotion: 'annoyed', intent: 'smalltalk' }, 'oi'), false, 'other personas keep their whitelist');
  assert.equal(other.remote(other.view().session.turnSequence, { text: 'Hm.', gesture: 'pain',
    emotion: 'annoyed', intent: 'smalltalk' }, 'oi'), false);
});

function recorder() {
  const calls = [];
  return { calls, gesture: (kind, age, amount, direction) => calls.push({ kind, age, amount, direction }), capture() {} };
}

test('priorities: scripted > reaction > director/event > llm > spontaneous', () => {
  const animation = recorder();
  const controller = createActionController({ animation });
  assert.equal(controller.play('nod', { source: 'llm', at: 0 }).accepted, true);
  controller.hold('look_away', { source: 'event', age: .3 });
  controller.hold('startle', { source: 'scripted', age: .2 });
  controller.update(.1, .1);
  assert.equal(controller.current().id, 'startle');
  assert.deepEqual(animation.calls.at(-1), { kind: 'startle', age: .2, amount: 1, direction: 0 });
  // Holds last one frame; the one-shot underneath resumes while still due.
  controller.update(.2, .1);
  assert.equal(controller.current().id, 'nod');
  assert.ok(Math.abs(animation.calls.at(-1).age - .2) < 1e-9);
  controller.update(2, .1);
  assert.equal(controller.current(), null, 'one-shots expire after their duration');
});

test('interruption rules and cooldowns', () => {
  const pain = DATE_ACTIONS.find(a => a.id === 'pain'), laugh = DATE_ACTIONS.find(a => a.id === 'laugh');
  const nod = DATE_ACTIONS.find(a => a.id === 'nod');
  assert.equal(canInterrupt({ entry: pain, source: 'reaction' }, { entry: laugh, source: 'llm' }), false);
  assert.equal(canInterrupt({ entry: pain, source: 'reaction' }, { entry: laugh, source: 'reaction' }), false,
    'non-interruptible only yields to a higher source');
  assert.equal(canInterrupt({ entry: pain, source: 'reaction' }, { entry: nod, source: 'scripted' }), true);
  assert.equal(canInterrupt({ entry: laugh, source: 'llm' }, { entry: nod, source: 'llm' }), true,
    'a new line replaces the previous line gesture');
  assert.equal(canInterrupt({ entry: laugh, source: 'event' }, { entry: nod, source: 'llm' }), false);

  const controller = createActionController({ animation: recorder() });
  assert.equal(controller.play('pain', { source: 'reaction', at: 0 }).accepted, true);
  assert.deepEqual(controller.play('laugh', { source: 'llm', at: .5 }), { accepted: false, reason: 'busy' });
  assert.deepEqual(controller.play('none', { source: 'llm', at: .5 }), { accepted: false, reason: 'busy' });
  assert.equal(controller.play('laugh', { source: 'llm', at: 2 }).accepted, true, 'free once pain ended');
  assert.equal(controller.play('cross_arms', { source: 'llm', at: 2.5 }).accepted, true);
  assert.deepEqual(controller.play('cross_arms', { source: 'llm', at: 4 }), { accepted: false, reason: 'cooldown' });
  assert.equal(controller.play('cross_arms', { source: 'llm', at: 11 }).accepted, true);
  assert.equal(controller.play('none', { source: 'llm', at: 11.5 }).accepted, true);
  controller.update(11.6, .1);
  assert.equal(controller.current(), null);
  assert.equal(controller.play('pain', { source: 'reaction', at: 12 }).accepted, true, 'reactions ignore cooldowns');
  assert.equal(controller.play('pain', { source: 'reaction', at: 12.1 }).accepted, false, 'but not their own lock');
  assert.equal(controller.play('made_up_clip', { source: 'llm' }).reason, 'unknown');
});

test('the controller yields to the ragdoll and resumes after it', () => {
  let rig = null;
  const animation = recorder();
  const controller = createActionController({ animation, ragdollState: () => rig });
  controller.play('laugh', { source: 'llm', at: 0 });
  for (const state of RAGDOLL_YIELD_STATES) {
    rig = state;
    controller.hold('startle', { source: 'scripted', age: .1 });
    const before = animation.calls.length;
    const frame = controller.update(.2, .016);
    assert.equal(frame.yielded, true, state);
    assert.equal(animation.calls.length, before, state + ' draws nothing');
    assert.equal(controller.current(), null);
    assert.equal(controller.play('nod', { source: 'llm', at: .3 }).reason, 'ragdoll');
    assert.equal(controller.requestSpontaneous(.3), null);
  }
  for (const state of [null, 'active', 'seated']) {
    rig = state;
    assert.equal(controller.update(1, .016).yielded, false);
  }
  assert.equal(controller.play('nod', { source: 'llm', at: 1 }).accepted, true);
  controller.update(1.1, .016);
  assert.equal(animation.calls.at(-1).kind, 'nod');
});

test('spontaneous idle never fires or survives while anyone is speaking', () => {
  let state = 'idle';
  const controller = createActionController({ animation: recorder(), conversation: () => state, random: () => .01 });
  for (const busy of ['playerSpeaking', 'npcThinking', 'npcSpeaking', 'reflecting']) {
    state = busy;
    controller.update(0, .016);
    assert.equal(controller.requestSpontaneous(0, { emotion: 'neutral' }), null, busy);
    assert.equal(controller.play('idle_shift', { source: 'spontaneous', at: 0 }).reason, 'conversation');
  }
  state = 'idle';
  controller.update(1, .016);
  const id = controller.requestSpontaneous(1, { emotion: 'annoyed' });
  assert.ok(['idle_shift', 'look_around', 'check_phone', 'cross_arms'].includes(id), id);
  controller.update(1.1, .016);
  assert.equal(controller.current().source, 'spontaneous');
  assert.equal(controller.requestSpontaneous(1.2), null, 'one at a time');
  state = 'playerSpeaking';
  controller.update(1.3, .016);
  assert.equal(controller.current(), null, 'cancelled when the player starts talking');
  // The LLM outranks spontaneous idles at any time.
  state = 'idle';
  controller.update(30, .016);
  controller.requestSpontaneous(30);
  assert.equal(controller.play('nod', { source: 'llm', at: 30.1 }).accepted, true);
});

test('spontaneous picks follow the current emotion', () => {
  const pick = emotion => {
    const counts = {};
    let seed = 1;
    for (let i = 0; i < 400; i++) {
      const controller = createActionController({ animation: recorder(), random: () => (seed = (seed * 16807) % 2147483647) / 2147483647 });
      const id = controller.requestSpontaneous(0, { emotion });
      counts[id] = (counts[id] ?? 0) + 1;
    }
    return counts;
  };
  const annoyed = pick('annoyed'), warm = pick('warm');
  assert.ok((annoyed.cross_arms ?? 0) > (warm.cross_arms ?? 0) * 2, JSON.stringify({ annoyed, warm }));
  assert.ok(annoyed.idle_shift > 0 && warm.idle_shift > 0);
});

test('conversation state adapter maps current voice/speech flags', () => {
  assert.equal(conversationState({}), 'idle');
  assert.equal(conversationState({ voice: { speaking: true }, npcSpeaking: true }), 'playerSpeaking');
  assert.equal(conversationState({ npcSpeaking: true, view: { reflecting: true } }), 'npcSpeaking');
  assert.equal(conversationState({ voice: { busy: true } }), 'npcThinking');
  assert.equal(conversationState({ voice: { awaitingPlayerReply: true } }), 'npcThinking');
  assert.equal(conversationState({ view: { reflecting: true } }), 'reflecting');
});

test('face layers come from the action and the director emotion', () => {
  const controller = createActionController({ animation: recorder() });
  controller.play('cross_arms', { source: 'llm', at: 0 });
  controller.update(.01, .01);
  const early = controller.face(1, 'awkward');
  assert.deepEqual(early.map(layer => layer.name), ['annoyed', 'awkward']);
  assert.equal(early[0].weight, 1);
  assert.ok(early[1].weight > 0 && early[1].weight < .35);
  assert.deepEqual(controller.face(10, 'warm'), [{ name: 'warm', weight: .35 }]);
  assert.deepEqual(controller.face(11, 'neutral'), []);
});

test('procedural fallback holds long actions at their peak', () => {
  const animation = recorder();
  const controller = createActionController({ animation });
  controller.play('cross_arms', { source: 'llm', at: 0 });
  for (const t of [.2, 1.5, 2.6, 3.2]) controller.update(t, .1);
  const ages = animation.calls.map(call => +call.age.toFixed(2));
  assert.deepEqual(ages, [.2, .75, .75, 1.2]);
  assert.ok(animation.calls.every(call => call.kind === 'startle' && call.amount === .45));
});

const roxo = await loadGlb('public/assets/bedroom/Characters/Roxo.glb');

test('upper-body mask keeps Abdomen and above only (Roxo.glb Talk)', () => {
  const names = upperBodyBones(roxo.scene);
  for (const bone of ['Abdomen', 'Torso', 'Chest', 'Neck', 'Head', 'UpperArmL', 'WristR', 'Index2R'])
    assert.ok(names.has(bone), bone);
  for (const bone of ['Root', 'Hips', 'UpperLegL', 'LowerLegR', 'FootL', 'ToeR']) assert.ok(!names.has(bone), bone);
  const talk = roxo.animations.find(clip => clip.name === 'Talk');
  const upper = maskClip(THREE, talk, names);
  const nodes = upper.tracks.map(track => THREE.PropertyBinding.parseTrackName(track.name).nodeName);
  assert.ok(nodes.length > 10 && nodes.length < talk.tracks.length);
  assert.ok(nodes.includes('Abdomen') && nodes.includes('Head') && nodes.includes('UpperArmR'));
  for (const node of ['Root', 'Hips', 'UpperLegL', 'LowerLegL', 'FootR']) assert.ok(!nodes.includes(node), node);
  assert.equal(upper.duration, talk.duration);
});

test('clip layers blend over the base on a real mixer and fall back when clips are absent', () => {
  const scene = roxo.scene.clone(true);
  const mixer = new THREE.AnimationMixer(scene);
  const idle = mixer.clipAction(roxo.animations.find(clip => clip.name === 'Idle'));
  idle.play();
  let speaking = 'idle';
  const animation = recorder();
  const controller = createActionController({ THREE, mixer, animations: roxo.animations, animation,
    actor: scene, bones: {}, conversation: () => speaking, posture: () => 'standing' });
  assert.equal(controller.usesClips, true);
  assert.equal(controller.hasClip('wave', 'standing'), true);
  // The section-8 clips are authored now; the fallback path below still has a
  // genuine miss because standing has no cross-arms clip for this action.
  assert.equal(controller.hasClip('cross_arms', 'seated'), true);
  assert.equal(controller.hasClip('cross_arms', 'standing'), false);
  for (const clip of SECTION_8) assert.ok(roxo.animations.some(item => item.name === clip), clip);
  controller.play('wave', { source: 'llm', at: 0 });
  let frame;
  for (let t = 0; t <= 1; t += .05) { frame = controller.update(t, .05); mixer.update(.05); }
  assert.equal(frame.winner.clip, 'Wave');
  assert.equal(animation.calls.length, 0, 'a found clip replaces the procedural gesture');
  const wave = frame.layers.find(layer => layer.key === 'Wave|upper');
  assert.equal(wave.share, 1);
  // Missing clip -> procedural fallback, Wave fades out.
  controller.play('cross_arms', { source: 'llm', at: 1 });
  for (let t = 1.05; t <= 1.5; t += .05) { frame = controller.update(t, .05); mixer.update(.05); }
  assert.equal(frame.winner.clip, null);
  assert.equal(animation.calls.at(-1).kind, 'startle');
  assert.ok(!frame.layers.some(layer => layer.key === 'Wave|upper'));
  // Talk plays subtly on the upper body while the date speaks and nothing else owns it.
  controller.play('none', { source: 'llm', at: 1.5 });
  speaking = 'npcSpeaking';
  for (let t = 1.55; t <= 3; t += .05) { frame = controller.update(t, .05); mixer.update(.05); }
  const talk = frame.layers.find(layer => layer.key === 'Talk|upper');
  assert.ok(talk && Math.abs(talk.share - .4) < 1e-9, JSON.stringify(frame.layers));
});

test('venue routes the date gestures through the controller only', () => {
  const source = readFileSync(new URL('../src/date/venue.js', import.meta.url), 'utf8');
  assert.ok(!/date\.animation\.gesture\(/.test(source), 'no direct date gesture calls left');
  assert.match(source, /dateActions\.update\(t, dt/);
  assert.match(source, /npcPhysics\.rigFor\(date\)/);
  for (const kind of PROCEDURAL_GESTURES.filter(kind => !['clap', 'impact'].includes(kind)))
    assert.ok(DATE_ACTIONS.some(action => action.proceduralFallback === kind), kind);
});
