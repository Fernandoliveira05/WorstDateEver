import { REQUIRED_OBJECTIVES } from './objectives.mjs';
import { categoryBus } from '../audio-design.mjs';

export const NOTICE_DURATION = 3.6;

export function objectiveMilestone(progress, count) {
  return progress >= REQUIRED_OBJECTIVES && progress - count < REQUIRED_OBJECTIVES;
}

// A short ascending major chord. The last note resolves only once per date.
export function playObjectiveChime(context, milestone, reduced = false) {
  if (context?.state !== 'running') return;
  const output = categoryBus(context, 'sfx', 'nondiegetic');
  const start = context.currentTime + .01;
  const notes = milestone ? [523.25, 659.25, 783.99, 1046.5] : [523.25, 659.25, 783.99];
  notes.forEach((hz, i) => {
    const at = start + i * .105;
    const duration = i === notes.length - 1 ? .64 : .38;
    const peak = (reduced ? .018 : .033) * (1 - .08 * i);
    const tone = context.createOscillator();
    const envelope = context.createGain();
    tone.type = 'sine';
    tone.frequency.value = hz;
    envelope.gain.setValueAtTime(0, at);
    envelope.gain.linearRampToValueAtTime(peak, at + .012);
    envelope.gain.exponentialRampToValueAtTime(.0001, at + duration);
    envelope.gain.linearRampToValueAtTime(0, at + duration + .01);
    tone.connect(envelope).connect(output);
    tone.onended = () => { tone.disconnect(); envelope.disconnect(); };
    tone.start(at);
    tone.stop(at + duration + .02);
  });
}

function ease(t) {
  const u = Math.max(0, Math.min(1, t));
  return u * u * (3 - 2 * u);
}

export function noticeFrame(age, reduced) {
  const enter = ease(age / .18);
  const exit = ease((NOTICE_DURATION - age) / .38);
  return {
    opacity: enter * exit,
    scale: reduced ? 1 : .94 + .06 * enter + .022 * Math.sin(Math.PI * Math.min(1, age / .36)),
    badge: reduced ? 1 : Math.min(1, Math.floor(age * 30) / 27)
  };
}
