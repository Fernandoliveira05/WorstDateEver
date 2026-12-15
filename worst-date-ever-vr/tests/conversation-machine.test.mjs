import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONVERSATION_STATES, createConversationMachine } from '../src/date/conversation-machine.mjs';

// A deterministic, injectable clock the machine reads through `now`.
function clock(start = 0) {
  let t = start;
  return { now: () => t, advance: s => { t += s; return t; }, set: v => { t = v; return t; } };
}

function machine(options = {}) {
  const c = clock();
  return { m: createConversationMachine({ now: c.now, ...options }), c };
}

test('the state set is the six explicit conversation states', () => {
  assert.deepEqual(CONVERSATION_STATES,
    ['idle', 'playerSpeaking', 'npcThinking', 'npcSpeaking', 'reflecting', 'spontaneous']);
});

test('the machine itself never calls Math.random', () => {
  const source = readFileSync(new URL('../src/date/conversation-machine.mjs', import.meta.url), 'utf8');
  assert.ok(!/Math\.random\s*\(/.test(source), 'the machine carries no randomness; the caller injects the pick');
});

test('transition table: a full spoken turn walks idle → playerSpeaking → npcThinking → npcSpeaking → idle', () => {
  const { m } = machine();
  assert.equal(m.state, 'idle');
  m.vadStart();
  assert.equal(m.state, 'playerSpeaking');
  m.turnSubmit();
  assert.equal(m.state, 'npcThinking');
  m.reply();
  assert.equal(m.state, 'npcSpeaking');
  m.speechEnd();
  assert.equal(m.state, 'idle', 'no reflecting hold → back to idle');
});

test('a reply followed by a reflecting hold lands in reflecting until it clears', () => {
  const { m } = machine();
  m.turnSubmit();
  assert.equal(m.state, 'npcThinking');
  m.reflect(true); // the director starts holding after a turn is submitted
  m.reply();
  assert.equal(m.state, 'npcSpeaking');
  m.speechEnd();
  assert.equal(m.state, 'reflecting', 'hold keeps the floor after speech ends');
  m.reflect(false);
  assert.equal(m.state, 'idle');
});

test('initiative/browser turns submit straight from idle (no player speech)', () => {
  const { m } = machine();
  m.turnSubmit();
  assert.equal(m.state, 'npcThinking');
  m.reply();
  assert.equal(m.state, 'npcSpeaking');
  m.speechEnd();
  assert.equal(m.state, 'idle');
});

test('a turn that ends without a reply (order/error/cancel) leaves thinking', () => {
  const { m } = machine();
  m.vadStart();
  m.turnSubmit();
  assert.equal(m.state, 'npcThinking');
  m.turnEnd();
  assert.equal(m.state, 'idle');
});

test('vadStart cancels a spontaneous beat within the same call and moves to playerSpeaking', () => {
  const { m } = machine({ spontaneousGap: () => 5 });
  m.dialogue(true);
  assert.equal(m.requestSpontaneous(), true);
  assert.equal(m.state, 'spontaneous');
  m.vadStart();
  assert.equal(m.state, 'playerSpeaking', 'the player takes the floor at once');
  assert.equal(m.requestSpontaneous(), false, 'no spontaneous while the player speaks');
});

test('no spontaneous while the NPC is thinking, speaking, or reflecting', () => {
  const { m } = machine();
  m.dialogue(true);

  m.turnSubmit();
  assert.equal(m.state, 'npcThinking');
  assert.equal(m.requestSpontaneous(), false, 'thinking blocks spontaneous');
  m.reset();

  m.dialogue(true);
  m.turnSubmit();
  m.reply();
  assert.equal(m.state, 'npcSpeaking');
  assert.equal(m.requestSpontaneous(), false, 'speaking blocks spontaneous');
  m.reset();

  m.dialogue(true);
  m.reflect(true);
  assert.equal(m.requestSpontaneous(), false, 'reflecting blocks spontaneous');
});

test('spontaneous only fires from idle, one at a time, on the injected schedule', () => {
  const { m, c } = machine({ spontaneousGap: () => 5, spontaneousDuration: 2 });
  m.dialogue(true);
  c.set(0);
  assert.equal(m.requestSpontaneous(), true);
  assert.equal(m.state, 'spontaneous');
  assert.equal(m.requestSpontaneous(), false, 'already in a spontaneous beat');

  c.advance(2);
  m.tick();
  assert.equal(m.state, 'idle', 'the beat ends after its duration');
  assert.equal(m.requestSpontaneous(), false, 'the injected gap has not elapsed yet');

  c.advance(3); // t = 5
  assert.equal(m.requestSpontaneous(), true);
  assert.equal(m.state, 'spontaneous');
});

test('leaving dialogue disables spontaneous entirely and cancels an active beat', () => {
  const { m, c } = machine();
  m.dialogue(true);
  assert.equal(m.requestSpontaneous(), true);
  assert.equal(m.state, 'spontaneous');

  m.dialogue(false);
  assert.equal(m.state, 'idle', 'leaving dialogue cancels the spontaneous beat');
  c.advance(100);
  assert.equal(m.requestSpontaneous(), false, 'still disabled outside dialogue');

  m.dialogue(true);
  assert.equal(m.requestSpontaneous(), true, 're-entering dialogue re-arms it');
});

test('a minigame/menu (blocked) cancels and forbids spontaneous', () => {
  const { m } = machine({ spontaneousGap: () => 0 });
  m.dialogue(true);
  assert.equal(m.requestSpontaneous(), true);
  m.block(true);
  assert.equal(m.state, 'idle', 'blocking cancels the beat');
  assert.equal(m.requestSpontaneous(), false, 'blocked forbids a new beat');
  m.block(false);
  assert.equal(m.requestSpontaneous(), true, 'unblocking re-allows it');
});

test('timeout recovery: a stuck npcThinking recovers on the injected clock', () => {
  const { m, c } = machine({ thinkingTimeout: 70 });
  m.vadStart();
  m.turnSubmit();
  assert.equal(m.state, 'npcThinking');
  c.advance(69.9);
  m.tick();
  assert.equal(m.state, 'npcThinking', 'still within the timeout');
  c.advance(.2); // 70.1
  m.tick();
  assert.equal(m.state, 'idle', 'recovered after the timeout');
});

test('timeout recovery honours an active reflecting hold', () => {
  const { m, c } = machine({ thinkingTimeout: 70 });
  m.turnSubmit();
  m.reflect(true);
  c.advance(71);
  m.tick();
  assert.equal(m.state, 'reflecting', 'a hold keeps the floor even after a timeout');
  m.reflect(false);
  assert.equal(m.state, 'idle');
});

test('no double-speaking: speech and replies never start over the player or the NPC', () => {
  const { m } = machine();

  m.vadStart();
  m.speechStart();
  assert.equal(m.state, 'playerSpeaking', 'speech never barges in over the player');
  m.reply();
  assert.equal(m.state, 'playerSpeaking', 'a reply is refused while the player speaks');
  m.reset();

  m.turnSubmit();
  m.reply();
  assert.equal(m.state, 'npcSpeaking');
  m.reply();
  assert.equal(m.state, 'npcSpeaking', 'a second reply does not restart speech');
  m.speechStart();
  assert.equal(m.state, 'npcSpeaking');
});

test('reflecting and spontaneous cannot overlap', () => {
  const { m } = machine();
  m.dialogue(true);
  assert.equal(m.requestSpontaneous(), true);
  m.reflect(true);
  assert.equal(m.state, 'idle', 'a reflecting hold cancels spontaneous');
  m.reflect(false);

  m.reflect(true);
  assert.equal(m.requestSpontaneous(), false, 'no spontaneous while reflecting');
});

test('finishSpontaneous returns to idle early', () => {
  const { m } = machine();
  m.dialogue(true);
  m.requestSpontaneous();
  assert.equal(m.state, 'spontaneous');
  m.finishSpontaneous();
  assert.equal(m.state, 'idle');
  m.finishSpontaneous();
  assert.equal(m.state, 'idle', 'finishing twice is harmless');
});
