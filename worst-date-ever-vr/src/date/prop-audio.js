const voices = {
  ceramic: { pitch: [1070, 1710, 2710], noise: 1850, tail: .19, level: .21 },
  glass: { pitch: [2180, 3350, 4750], noise: 3650, tail: .29, level: .19 },
  wood: { pitch: [168, 288, 526], noise: 685, tail: .095, level: .23 },
  metal: { pitch: [690, 1140, 2030], noise: 2290, tail: .25, level: .20 },
  plastic: { pitch: [288, 575, 970], noise: 1120, tail: .084, level: .16 },
  paper: { pitch: [210], noise: 1360, tail: .063, level: .09 },
  cloth: { pitch: [102], noise: 380, tail: .059, level: .075 },
  tile: { pitch: [1320], noise: 2400, tail: .13, level: .15 }
};
const noiseBuffers = new WeakMap();

export function playPropSound(context, offset, { speed, material, surface, echo, reduced,
  output = context.destination, volume = 1, damp, lowpass, spatial = false, own }, breaking) {
  const voice = voices[material] ?? voices.wood;
  const base = context.currentTime;
  const distance = spatial ? 0 : offset.length();
  const soft = surface === 'cloth' || surface === 'grass';
  const surfaceDamp = breaking ? 0 : (damp ?? (soft ? .49 : 0));
  const level = voice.level * Math.min(1, .18 + speed * .13) / (1 + distance * .6) *
    (reduced ? .66 : 1) * (1 - surfaceDamp) * volume;
  // Spatial mode: the caller's PannerNode already handles direction and
  // distance, so this graph must stay mono and must not pan again.
  const pan = spatial ? null : context.createStereoPanner();
  if (pan) {
    pan.pan.value = Math.max(-1, Math.min(1, offset.x / Math.max(distance, .15)));
    pan.connect(output);
  }
  const filter = context.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = lowpass ?? (soft ? 1700 : reduced ? 5200 : 10000);
  filter.connect(pan ?? output);
  let delay, wet;
  if (echo) {
    delay = context.createDelay(.23);
    wet = context.createGain();
    delay.delayTime.value = .125;
    wet.gain.value = echo;
    filter.connect(delay).connect(wet).connect(pan ?? output);
  }
  if (!noiseBuffers.has(context)) {
    const noise = context.createBuffer(1, Math.ceil(context.sampleRate * .4), context.sampleRate);
    const samples = noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = 2 * Math.random() - 1;
    noiseBuffers.set(context, noise);
  }
  const scatter = breaking ? [0, .018, .049, .083, .144, .208] : [0];
  scatter.forEach((delay, index) => {
    const at = base + delay;
    const noise = context.createBufferSource();
    noise.buffer = noiseBuffers.get(context);
    const band = context.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = voice.noise * (.87 + Math.random() * .26) * (breaking ? 1.25 : 1);
    band.Q.value = breaking ? .55 : 1.0;
    const gain = context.createGain();
    const length = (breaking ? .06 : .043) + Math.random() * .019;
    gain.gain.setValueAtTime(Math.max(.0001, level * (breaking ? 1.2 : .72) / (1 + index * .68)), at);
    gain.gain.exponentialRampToValueAtTime(.0001, at + length);
    noise.connect(band).connect(gain).connect(filter);
    noise.start(at, Math.random() * .23, length + .012);
    const disconnect = () => { noise.disconnect(); band.disconnect(); gain.disconnect(); };
    noise.onended = disconnect;
    own?.(() => { try { noise.stop(); } finally { disconnect(); } });
  });
  for (const [index, pitch] of voice.pitch.entries()) {
    const at = base + .003 + (breaking ? index * .025 : 0);
    const tone = context.createOscillator();
    const ring = context.createGain();
    const length = voice.tail * (1 - index * .14);
    tone.type = index === 0 && material === 'wood' ? 'triangle' : 'sine';
    tone.frequency.value = pitch * (.92 + Math.random() * .16) * (surface === 'tile' ? 1.08 : 1);
    ring.gain.setValueAtTime(Math.max(.0001, level * (breaking ? .67 : .45) / (1 + index * 1.4)), at);
    ring.gain.exponentialRampToValueAtTime(.0001, at + length);
    tone.connect(ring).connect(filter);
    tone.start(at);
    tone.stop(at + length + .009);
    const disconnect = () => { tone.disconnect(); ring.disconnect(); };
    tone.onended = disconnect;
    own?.(() => { try { tone.stop(); } finally { disconnect(); } });
  }
  const disconnect = () => { filter.disconnect(); delay?.disconnect(); wet?.disconnect(); pan?.disconnect(); };
  const timer = setTimeout(disconnect, 650);
  own?.(() => { clearTimeout(timer); disconnect(); });
  return true;
}
