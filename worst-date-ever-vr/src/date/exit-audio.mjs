import { categoryBus } from '../audio-design.mjs';
import { CRASH_TIME, DOOR_OPEN, DOOR_SHUT, DEPART_TIME, REJECTION_DURATION, footsteps, isCar } from './rejection-motion.mjs';

export const EXIT_RATE = 24000;

// Render a single mono buffer during setup. Even the collapsing wall takes
// just one Web Audio voice, which can be stopped immediately on skip.
export function renderExitSound(ride, samples) {
  let seed = 87;
  const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  function sound(at, duration, hz, endHz, level, decay, noise = 0, harmonics = 0) {
    const start = Math.round(at * EXIT_RATE), count = Math.round(duration * EXIT_RATE);
    let phase = 0, rumble = 0;
    for (let i = 0; i < count && start+i < samples.length; i++) {
      const f = i / count;
      phase += 2*Math.PI * (hz + (endHz - hz)*f) / EXIT_RATE;
      const env = Math.min(1, i / 96, (count - i) / 350) * Math.exp(-decay*f);
      rumble += (.05 + .68*noise) * (2*rand() - 1 - rumble);
      const tone = Math.sin(phase) + harmonics * (.55*Math.sin(2*phase) + .28*Math.sin(5*phase));
      samples[start+i] += level * env * ((1-noise)*tone + noise*rumble);
    }
  }

  for (const steps of Object.values(footsteps(ride))) {
    for (const [, plant] of steps) sound(plant, .108, 143, 63, .071, 4, .49);
  }
  if (isCar(ride)) {
    const sports = ride === 'porsche';
    const rev = sports ? 78 : 110;
    sound(1.23, .88, rev*.67, rev*1.84, .027, -1.5, .27, 1);
    sound(CRASH_TIME, 1.45, rev*1.84, rev*.64, .117, .62, .23, 1);
    sound(CRASH_TIME, .67, 128, 33, .54, 5.9, .68);
    for (let i = 0; i < 35; i++) {
      const at = CRASH_TIME + rand()**2 * 1.27;
      const hz = (sports ? 280 : 180) + rand()*730;
      sound(at, .08+rand()*.18, hz, hz*.54, .144/(1+at-CRASH_TIME), 5, .54);
    }
    sound(2.99, .53, 978, 320, .074, 2, .62);
    sound(3.56, DEPART_TIME-3.56, rev*.64, rev*.68, .043, 0, .26, 1);
    // Latch clicks, the seat compresses, then the door shuts.
    sound(DOOR_OPEN, .082, 821, 380, .165, 5, .43);
    sound(DOOR_OPEN+.052, .124, 264, 112, .169, 4, .49);
    sound(5.04, .21, 113, 66, .083, 4, .62);
    sound(DOOR_SHUT-.042, .26, 113, 49, .275, 5, .37);
    sound(DOOR_SHUT, .122, 546, 195, .16, 5, .52);
    for (const at of sports ? [5.94] : [5.90,6.13]) {
      const hz = sports ? 344 : 474;
      for (const pitch of [hz, hz*1.245]) sound(at, sports ? .24 : .14, pitch, pitch*.982, .071, .4, 0, .54);
    }
    sound(DEPART_TIME, .47, 490, 1240, .112, 2.4, .55);
    sound(DEPART_TIME, .94, rev*.7, rev*2.69, .165, .4, .27, 1.2);
    sound(DEPART_TIME+.93, 1.49, rev*1.85, rev*2.54, .137, 3.8, .34, 1.2);
  } else if (ride === 'bike') {
    sound(3.76, .122, 724, 246, .143, 5, .54);
    sound(4.95, .103, 566, 237, .098, 4, .58);
    for (const at of [1.42, 1.59, 5.74, 5.96]) {
      for (const hz of [1568, 1590, 3300]) sound(at, .96, hz, hz, hz > 2000 ? .026 : .072, 5);
    }
    for (let i = 0; i < 44; i++) {
      const t = Math.sqrt(i) / 3;
      sound(DEPART_TIME+t, .062, 1780, 490, .12 * (1 - .33*t), 5, .77);
    }
  } else {
    const hoof = (at, level) => {
      sound(at, .175, 147, 72, level, 5, .19);
      sound(at, .105, 620, 308, level, 6, .49);
    };
    for (const t of [1.32, 1.41, 1.63, 1.74, 2.01, 2.15, 2.52, 2.73, DEPART_TIME-.11, DEPART_TIME]) hoof(t, Math.min(.17, .1*t-.05));
    for (let i = 0; i < 5; i++) {
      const t = DEPART_TIME + i*.4;
      for (const beat of [0, .083, .19]) hoof(t+beat, .18-.029*i);
    }
    hoof(DEPART_TIME+2.37, .048);
    sound(3.76, .23, 1134, 1090, .052, 5, .15, .55);
    sound(5.04, .23, 142, 65, .119, 3, .54);
  }
}

export function createExitSound(ride, audioContext) {
  const ctx = audioContext?.();
  if (!ctx?.createBufferSource) return;
  const buffer = ctx.createBuffer(1, Math.ceil(REJECTION_DURATION * EXIT_RATE), EXIT_RATE);
  renderExitSound(ride, buffer.getChannelData(0));
  let source;
  return {
    update(time, reduced) {
      if (source || ctx.state !== 'running') return;
      if (reduced) {
        const samples = buffer.getChannelData(0);
        for (let i = 0; i < samples.length; i++) samples[i] *= .46;
      }
      source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(categoryBus(ctx));
      source.start(0, time);
    },
    stop() {
      source?.stop();
      source?.disconnect();
      source = null;
    }
  };
}
