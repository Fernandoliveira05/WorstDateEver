import assert from 'node:assert/strict';
import test from 'node:test';
import { INITIAL_RELATIONSHIP } from '../src/date/session-core.mjs';
import { simulate } from '../tools/relationship-sim.mjs';

test('scripted dates respond to the player’s behavior and the NPC’s preferences over voice transport', async () => {
  const results = await simulate();
  for (const npc of ['caio', 'luiza']) {
    const [respectful, romantic, neutral, awkward, rude, hostile] = [
      'respectful', 'romantic', 'neutral', 'awkward', 'rude', 'hostile'
    ].map(style => results.find(row => row.npc === npc && row.style === style));
    for (const row of [respectful, romantic, neutral, awkward, rude, hostile]) {
      assert.ok(row.turns.length >= 3);
      for (const turn of row.turns) assert.equal(turn.error, undefined);
    }

    assert.ok(respectful.final.interest > neutral.final.interest);
    assert.ok(romantic.final.interest > neutral.final.interest);
    assert.deepEqual(neutral.final, INITIAL_RELATIONSHIP);
    assert.ok(awkward.final.interest < neutral.final.interest);
    assert.ok(awkward.final.awkwardness > neutral.final.awkwardness);
    assert.ok(rude.final.interest < awkward.final.interest);
    assert.ok(hostile.final.safety < rude.final.safety);
    assert.equal(rude.outcome, 'disaster');
    assert.equal(hostile.outcome, 'disaster');
    assert.equal(hostile.endedEarly, true);
    for (const turn of rude.turns) {
      assert.equal(turn.emotion, 'warm');
      assert.ok(turn.delta.interest < 0);
    }

    assert.ok(romantic.turns[0].delta.interest > 0);
    assert.equal(romantic.turns[1].line, romantic.turns[0].line);
    for (const turn of romantic.turns.slice(1, 3))
      assert.ok(Object.values(turn.delta).every(delta => delta === 0));
    assert.ok(romantic.turns[3].delta.interest > 0);
  }
  const caio = results.find(row => row.npc === 'caio' && row.style === 'respectful');
  const luiza = results.find(row => row.npc === 'luiza' && row.style === 'respectful');
  assert.ok(caio.turns[1].delta.interest > luiza.turns[1].delta.interest, 'book conversation fits Caio');
  assert.ok(luiza.turns[3].delta.interest > caio.turns[3].delta.interest, 'horseback story fits Luiza');
});
