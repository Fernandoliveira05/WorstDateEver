import test from 'node:test';
import assert from 'node:assert/strict';
import { NOTICE_DURATION, noticeFrame, objectiveMilestone, playObjectiveChime } from '../src/date/objective-feedback.mjs';

test('only crossing the goal gets the gold seal, including simultaneous discoveries', () => {
  assert.equal(objectiveMilestone(3, 1), false);
  assert.equal(objectiveMilestone(4, 1), true);
  assert.equal(objectiveMilestone(5, 2), true);
  assert.equal(objectiveMilestone(5, 1), false);
});

test('the notice fades at both ends and reduced effects keep a static checkmark', () => {
  for (const reduced of [true, false]) {
    assert.equal(noticeFrame(0, reduced).opacity, 0);
    assert.equal(noticeFrame(NOTICE_DURATION, reduced).opacity, 0);
    assert.deepEqual(noticeFrame(1, reduced), { opacity: 1, scale: 1, badge: 1 });
  }
  assert.equal(noticeFrame(.2, true).badge, 1);
  assert.equal(noticeFrame(.2, true).scale, 1);
  assert.ok(noticeFrame(.2, false).badge < 1);
});

test('the chime resolves on the goal, stays under a second and releases audio nodes', () => {
  playObjectiveChime(null);
  playObjectiveChime({ state: 'suspended' });
  function render(milestone, reduced) {
    const notes = [];
    const node = () => ({ connect(next) { return next; }, disconnect() { this.disconnected = true; } });
    const ctx = {
      state: 'running', currentTime: 0, destination: node(),
      createGain: () => ({ ...node(), gain: {
        setValueAtTime() {}, exponentialRampToValueAtTime() {},
        linearRampToValueAtTime(value) { if (value) notes.at(-1).peak = value; }
      } }),
      createOscillator() {
        const note = { ...node(), frequency: {}, start(at) { this.at = at; }, stop(end) { this.end = end; } };
        notes.push(note);
        return note;
      }
    };
    playObjectiveChime(ctx, milestone, reduced);
    for (const note of notes) {
      assert.ok(note.end < 1 && note.end > note.at);
      note.onended();
      assert.ok(note.disconnected);
    }
    return notes;
  }
  const regular = render(false, false);
  const goal = render(true, false);
  assert.equal(regular.length, 3);
  assert.equal(goal.length, 4);
  assert.ok(goal.at(-1).frequency.value > regular.at(-1).frequency.value);
  assert.ok(render(true, true)[0].peak < goal[0].peak);
});
