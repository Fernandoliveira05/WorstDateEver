// Injected before page scripts (Page.addScriptToEvaluateOnNewDocument).
//
// - Every connection into an AudioDestinationNode goes through one stereo
//   "mix" tap, so QA can record exactly what the player hears.
// - Every node is registered with its creation stack and outgoing edges, so
//   QA can also record one sound in isolation: the output of its own panner
//   (post-HRTF, post-distance) or the last node of a freshly created chain.
export function installAudioTap() {
  const { connect, disconnect } = AudioNode.prototype;
  const rec = window.__qaRec = { nodes: [], edges: new Map(), taps: new WeakMap() };
  const register = (node, kind, extra = {}) => {
    const stack = (new Error().stack || '').split('\n').slice(3, 5).map(s => s.trim().replace(/https?:\/\/[^ )]*\//g, '')).join(' < ');
    const entry = { node, kind, at: rec.nodes.length, stack, started: false, ended: false, ...extra };
    node.__qa = entry; rec.nodes.push(entry);
    return node;
  };
  const owners = [BaseAudioContext.prototype, AudioContext.prototype];
  for (const name of ['createBufferSource', 'createOscillator', 'createConstantSource', 'createMediaElementSource',
    'createPanner', 'createGain', 'createBiquadFilter', 'createStereoPanner', 'createConvolver', 'createDynamicsCompressor', 'createDelay', 'createWaveShaper']) {
    const owner = owners.find(o => Object.hasOwn(o, name)); if (!owner) continue;
    const make = owner[name];
    owner[name] = function (...args) {
      const node = make.apply(this, args);
      register(node, name.replace('create', ''), name === 'createMediaElementSource' ? { element: args[0] } : {});
      if (node instanceof AudioScheduledSourceNode) {
        const start = node.start;
        node.start = function (...p) { node.__qa.started = true; return start.apply(this, p); };
        node.addEventListener('ended', () => { node.__qa.ended = true; });
      }
      return node;
    };
  }
  // Constructor-style nodes (new GainNode(ctx)) are registered lazily on connect.
  AudioNode.prototype.connect = function (target, ...args) {
    if (!this.__qa) register(this, this.constructor.name.replace('Node', ''));
    if (target instanceof AudioDestinationNode) target = mixTap(target.context);
    if (!rec.edges.has(this)) rec.edges.set(this, new Set());
    if (target instanceof AudioNode) rec.edges.get(this).add(target);
    return connect.call(this, target, ...args);
  };
  AudioNode.prototype.disconnect = function (...args) {
    if (args[0] instanceof AudioNode) rec.edges.get(this)?.delete(args[0]);
    else if (!args.length) rec.edges.delete(this);
    return disconnect.apply(this, args);
  };

  function mixTap(ctx) {
    if (rec.taps.has(ctx)) return rec.taps.get(ctx);
    const tap = new GainNode(ctx, { channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'speakers' });
    tap.__qa = { kind: 'mix-tap' };
    connect.call(tap, ctx.destination);
    rec.taps.set(ctx, tap);
    return tap;
  }
  // A probe records one node's output (stereo, upmixed if mono) without
  // changing what the player hears: it is an extra, silent branch.
  function probe(node, keep = true) {
    const ctx = node.context;
    const proc = ctx.createScriptProcessor(4096, 2, 2);
    const sink = new GainNode(ctx, { gain: 0 });
    const take = { L: [], R: [], rate: ctx.sampleRate, on: false, keep, eL: 0, eR: 0, n: 0 };
    proc.onaudioprocess = e => {
      if (!take.on) return;
      const l = e.inputBuffer.getChannelData(0), r = e.inputBuffer.getChannelData(1);
      if (keep) { take.L.push(new Float32Array(l)); take.R.push(new Float32Array(r)); }
      for (let i = 0; i < l.length; i++) { take.eL += l[i] * l[i]; take.eR += r[i] * r[i]; }
      take.n += l.length;
    };
    connect.call(node, proc); connect.call(proc, sink); connect.call(sink, ctx.destination);
    take.dispose = () => { try { disconnect.call(node, proc); } catch {} try { disconnect.call(proc); disconnect.call(sink); } catch {} };
    return take;
  }
  rec.mixTap = mixTap;
  rec.probe = probe;
  rec.encode = take => {
    const n = take.L.reduce((s, b) => s + b.length, 0);
    const pcm = new Int16Array(n * 2); let o = 0;
    for (let b = 0; b < take.L.length; b++) for (let i = 0; i < take.L[b].length; i++) {
      pcm[o++] = Math.max(-1, Math.min(1, take.L[b][i])) * 32767;
      pcm[o++] = Math.max(-1, Math.min(1, take.R[b][i])) * 32767;
    }
    const bytes = new Uint8Array(pcm.buffer); let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return { rate: take.rate, frames: n, b64: btoa(s) };
  };
  // Nodes downstream of `node` (BFS over recorded edges).
  rec.downstream = (node, limit = 64) => {
    const seen = new Set([node]); const queue = [node];
    while (queue.length && seen.size < limit) for (const next of rec.edges.get(queue.shift()) ?? [])
      if (!seen.has(next)) { seen.add(next); queue.push(next); }
    return [...seen];
  };
  // Nodes upstream of `node`.
  rec.upstream = (node, limit = 64) => {
    const seen = new Set([node]); let grew = true;
    while (grew && seen.size < limit) {
      grew = false;
      for (const [from, targets] of rec.edges) if (!seen.has(from) && [...targets].some(t => seen.has(t))) { seen.add(from); grew = true; }
    }
    return [...seen];
  };
}

export function wav(rate, pcmB64) {
  const data = Buffer.from(pcmB64, 'base64');
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22); h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 4, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}
