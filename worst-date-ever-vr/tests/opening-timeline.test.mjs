import test from 'node:test';
import assert from 'node:assert/strict';
import { OPENING_TIMELINE, resolveTimeline, cuesBetween, scheduleOf, narrationSlots, durationOf } from '../src/cinematic/opening-timeline.mjs';
import { S, TIMED_STATES } from '../src/cinematic/opening-states.mjs';
import { burstEnvelope, vibrationOffset, VIBRATION_PROFILES } from '../src/cinematic/phone-vibration.js';

test('every timed state has a duration and the menu arrives near 1:13', () => {
  const timeline = resolveTimeline();
  for (const state of TIMED_STATES) assert.ok(Number.isFinite(timeline.durations[state]), state);
  const menu = scheduleOf(timeline).find(row => row.state === S.MAIN_MENU_IDLE);
  assert.ok(menu.start > 70 && menu.start < 76, 'menu at ' + menu.start);
  assert.equal(durationOf(timeline, S.MAIN_MENU_IDLE), Infinity);
  assert.equal(durationOf(timeline, S.SECOND_PHONE_RING), Infinity);
});

test('durations are configurable and validated', () => {
  const quick = resolveTimeline({ durations: { BIRD_FOLLOW: 1 } });
  assert.equal(quick.durations.BIRD_FOLLOW, 1);
  assert.equal(quick.durations.PHONE_FOCUS, OPENING_TIMELINE.durations.PHONE_FOCUS);
  assert.throws(() => resolveTimeline({ durations: { MAIN_MENU_IDLE: 4 } }), /not a timed state/);
  assert.throws(() => resolveTimeline({ durations: { BIRD_FOLLOW: -1 } }), /invalid duration/);
});

test('first ring: lights, rings, stops, goes dark, then shows the menu — all inside its state', () => {
  const timeline = resolveTimeline();
  const actions = cuesBetween(timeline, S.FIRST_PHONE_RING, -1, Infinity).filter(c => c.kind === 'phone');
  const at = action => actions.find(c => c.action === action)?.at;
  assert.ok(at('ring:first') < at('ring:stop'));
  assert.ok(at('ring:stop') < at('screen:dark'));
  assert.ok(at('screen:dark') < at('screen:menu'));
  assert.ok(at('screen:menu') < timeline.durations.FIRST_PHONE_RING);
  // The second ring belongs to SECOND_PHONE_RING only.
  assert.ok(timeline.cues.filter(c => c.action === 'ring:second').every(c => c.state === S.SECOND_PHONE_RING));
});

test('narration slots carry every scripted line, in order, without audio', () => {
  const slots = narrationSlots(resolveTimeline());
  assert.equal(slots[0].text, 'Mais um dia ensolarado na cidade.');
  assert.equal(slots.at(-1).text, 'Bom dia. Agora podemos começar.');
  assert.ok(slots.some(slot => slot.text === 'O celular tocou.' && slot.state === S.FIRST_PHONE_RING));
  const scenes = slots.map(slot => slot.scene);
  assert.deepEqual(scenes, [...scenes].sort((a, b) => a - b));
  assert.equal(new Set(slots.map(slot => slot.id)).size, slots.length);
});

test('cuesBetween is half-open so a cue fires exactly once', () => {
  const timeline = resolveTimeline();
  const first = cuesBetween(timeline, S.FIRST_PHONE_RING, -1, 0);
  const again = cuesBetween(timeline, S.FIRST_PHONE_RING, 0, .5);
  assert.ok(first.some(c => c.id === 'n10'));
  assert.ok(!again.some(c => c.id === 'n10'));
});

test('vibration stays bounded around the rest pose and pauses between bursts', () => {
  for (const [name, profile] of Object.entries(VIBRATION_PROFILES)) {
    let maxSlide = 0, maxYaw = 0;
    for (let t = 0; t < 30; t += 1 / 240) {
      const o = vibrationOffset(t, profile);
      maxSlide = Math.max(maxSlide, Math.hypot(o.x, o.z));
      maxYaw = Math.max(maxYaw, Math.abs(o.yaw));
      assert.ok(o.y >= 0 && o.y <= profile.lift + 1e-9, name + ' lift');
    }
    assert.ok(maxSlide <= profile.slide * 1.5 && maxSlide < .006, name + ' slide ' + maxSlide);
    assert.ok(maxYaw <= profile.yaw && maxYaw < .08, name + ' yaw');
    assert.equal(burstEnvelope(profile.on + profile.off / 2, profile), 0, name + ' pause');
  }
  assert.ok(VIBRATION_PROFILES.strong.slide > VIBRATION_PROFILES.soft.slide, 'second ring is stronger');
});
