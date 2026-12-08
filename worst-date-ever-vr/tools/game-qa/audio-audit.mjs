// Runtime audio audit: records what each sound actually produces in the game,
// from controlled listener poses, and inventories everything that is playing.
//
//   node tools/game-qa/audio-audit.mjs <dist> <out> [venue ...]
//
// Per venue it writes <out>/<venue>/*.wav and appends to <out>/manifest.json:
// - recordings: every positioned emitter (and the venue music) recorded at its
//   own panner output with the emitter 90° LEFT, 90° RIGHT of the player's
//   seat, and from 1.2 m away; plus the walls a ray from the seat crosses and
//   the filter chain the sound passes through (occlusion evidence).
// - floor: every source playing at rest, with its level and origin.
// - events (bistro only, the catalogue is shared): each catalogue event fired
//   1.5 m to the player's right, recorded from the nodes it created.
// - speech: the NPC's voice, recorded at its panner with the NPC left/right.
// Analysis is tools/audio-audit/measure.py + classify.py.
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { freePort } from './lib/harness.mjs';
import { launchChromium, openPage, serveDist } from '../perf/cdp-session.mjs';
import { installAudioTap, wav } from './lib/audio-tap.mjs';

const [dist = 'dist-audit', out = 'audio-audit-out', ...venueArgs] = process.argv.slice(2);
const venues = venueArgs.length ? venueArgs : ['bistro', 'sushi', 'bar', 'picnic'];
const catalog = JSON.parse(readFileSync('content/shared/audio-design.json', 'utf8'));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
mkdirSync(out, { recursive: true });

// Maps decoded AudioBuffers back to the file they came from, and serves a
// deterministic NPC voice so no speech server is needed.
function tagBuffers() {
  const urls = new WeakMap();
  const arrayBuffer = Response.prototype.arrayBuffer;
  Response.prototype.arrayBuffer = async function () {
    const data = await arrayBuffer.call(this); urls.set(data, this.url); return data;
  };
  const decode = BaseAudioContext.prototype.decodeAudioData;
  BaseAudioContext.prototype.decodeAudioData = function (data, ...rest) {
    const url = urls.get(data);
    const tag = buffer => { if (buffer && url) buffer.__url = url.replace(/^.*\/assets\//, 'assets/'); return buffer; };
    const result = decode.call(this, data, ...rest.map(fn => typeof fn === 'function' ? b => fn(tag(b)) : fn));
    return result?.then ? result.then(tag) : result;
  };
  const rate = 16000, seconds = 4, fixture = new Uint8Array(44 + rate * 2 * seconds), view = new DataView(fixture.buffer);
  for (const [at, label] of [[0, 'RIFF'], [8, 'WAVEfmt '], [36, 'data']]) fixture.set(new TextEncoder().encode(label), at);
  for (const [at, value] of [[4, fixture.length - 8], [16, 16], [24, rate], [28, rate * 2], [40, fixture.length - 44]]) view.setUint32(at, value, true);
  for (const [at, value] of [[20, 1], [22, 1], [32, 2], [34, 16]]) view.setUint16(at, value, true);
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let i = 0, prev = 0; i < rate * seconds; i++) {
    prev = .6 * prev + .4 * rnd();
    view.setInt16(44 + 2 * i, 9000 * prev * (.55 + .45 * Math.sin(i / rate * 2 * Math.PI * 4)), true);
  }
  const fetch = window.fetch.bind(window);
  window.fetch = (input, options) => {
    const url = String(input?.url ?? input);
    if (/\/speech\/say/.test(url)) return Promise.resolve(new Response(fixture.slice(), { headers: { 'Content-Type': 'audio/wav' } }));
    if (/\/v1\/date\//.test(url)) return Promise.reject(new Error('qa: no voice server'));
    return fetch(input, options);
  };
}

function pageHelpers() {
  const P = Object.getOwnPropertyDescriptor(AudioParam.prototype, 'value');
  const THREE = AFRAME.THREE;
  const design = __wde.audio.design();
  const ctx = design.context;
  const L = ctx.listener;
  const params = ['positionX', 'positionY', 'positionZ', 'forwardX', 'forwardY', 'forwardZ', 'upX', 'upY', 'upZ'];
  for (const name of params) Object.defineProperty(L[name], 'value', {
    configurable: true, get() { return P.get.call(this); }, set(v) { if (!window.__qaLocked) P.set.call(this, v); }
  });
  const seat = params.map(name => L[name].value);
  const pose = (position, forward) => {
    window.__qaLocked = true;
    [...position, ...forward, 0, 1, 0].forEach((v, i) => { L[params[i]].cancelScheduledValues?.(0); P.set.call(L[params[i]], v); });
  };
  const stage = () => __wde.date.active();
  const objectPos = name => {
    const o = stage()?.group.getObjectByName(name) ?? __wde.scene.object3D.getObjectByName(name);
    return o ? o.getWorldPosition(new THREE.Vector3()).toArray() : null;
  };
  const between = (from, to) => {
    const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to);
    const dir = b.clone().sub(a); const dist = dir.length(); dir.normalize();
    const ray = new THREE.Raycaster(a, dir, .05, Math.max(.06, dist - .3));
    return ray.intersectObjects([stage()?.group ?? __wde.scene.object3D], true)
      .filter(hit => hit.object.isMesh && hit.object.visible)
      .map(hit => {
        const chain = []; for (let o = hit.object; o; o = o.parent) if (o.name) chain.push(o.name);
        const size = new THREE.Box3().setFromObject(hit.object).getSize(new THREE.Vector3()).toArray().map(v => +v.toFixed(2));
        const material = [].concat(hit.object.material).map(m => `${m?.name || m?.type}${m?.transparent ? ' (transparent ' + (+m.opacity).toFixed(2) + ')' : ''}`).join('+');
        return { name: chain.slice(0, 3).join(' < '), at: +hit.distance.toFixed(2), size, material };
      });
  };
  const live = entry => ['BufferSource', 'Oscillator', 'ConstantSource'].includes(entry.kind) ? entry.started && !entry.ended :
    entry.kind === 'MediaElementSource' ? !entry.element.paused && !entry.element.ended : false;
  const describe = entry => ({
    kind: entry.kind, file: entry.node.buffer?.__url ?? (entry.element ? entry.element.currentSrc.slice(0, 60) : null),
    seconds: entry.node.buffer ? +entry.node.buffer.duration.toFixed(2) : null, loop: entry.node.loop ?? null,
    frequency: entry.node.frequency ? +entry.node.frequency.value.toFixed(1) : null, created: entry.stack
  });
  const label = n => {
    if (n instanceof BiquadFilterNode) return `${n.type}@${Math.round(n.frequency.value)}Hz`;
    if (n instanceof PannerNode) return `Panner(${n.panningModel})`;
    if (n instanceof GainNode) return `Gain(${(+n.gain.value).toFixed(2)})`;
    return n.__qa?.kind ?? n.constructor.name;
  };
  const chainOf = node => __qaRec.downstream(node).filter(n => n !== node).slice(0, 14).map(label);
  const panners = () => __qaRec.nodes.filter(e => e.node instanceof PannerNode && e.node.context === ctx);
  const pannerAt = position => panners().filter(e => {
    const p = e.node; const v = [p.positionX.value, p.positionY.value, p.positionZ.value];
    return v.every((x, i) => Math.abs(x - position[i]) < .02) &&
      __qaRec.upstream(p).some(n => n.__qa && live(n.__qa));
  }).map(e => e.node);
  const sourcesInto = node => __qaRec.upstream(node).filter(n => n.__qa && live(n.__qa)).map(n => describe(n.__qa));
  window.__qa = { design, ctx, seat, pose, objectPos, between, live, describe, chainOf, pannerAt, sourcesInto, panners, label };
  return { seat: seat.map(v => +v.toFixed(3)) };
}

async function probeNodes(page, expression, seconds, file) {
  // `expression` evaluates (in page) to an array of AudioNodes; they are summed
  // into one silent probe branch and recorded.
  await page.evaluate(`(() => {
    const nodes = ${expression};
    const sum = new GainNode(__qa.ctx, { channelCount: 2, channelCountMode: 'explicit' });
    for (const n of nodes) n.connect(sum);
    window.__take = { take: __qaRec.probe(sum, ${Boolean(file)}), nodes, sum, count: nodes.length };
    __take.take.on = true;
  })()`);
  await sleep(seconds * 1000);
  const take = await page.evaluate(`(() => {
    const t = __take.take; t.on = false;
    for (const n of __take.nodes) try { n.disconnect(__take.sum); } catch {}
    t.dispose();
    const db = e => +(10 * Math.log10(Math.max(e / Math.max(1, t.n), 1e-12))).toFixed(1);
    return { count: __take.count, leftDb: db(t.eL), rightDb: db(t.eR), ...(${Boolean(file)} ? __qaRec.encode(t) : {}) };
  })()`);
  if (file && take.b64) writeFileSync(file, wav(take.rate, take.b64));
  delete take.b64;
  return take;
}

const leftOf = (s, e) => {
  const d = [e[0] - s[0], e[2] - s[2]]; const n = Math.hypot(...d) || 1;
  return [-d[1] / n, 0, d[0] / n];
};
const neg = v => v.map(x => -x || 0);
const towards = (s, e, metres) => {
  const d = e.map((v, i) => s[i] - v); const n = Math.hypot(...d);
  return e.map((v, i) => +(v + d[i] / n * Math.min(metres, n)).toFixed(3));
};

const manifestPath = join(out, 'manifest.json');
let manifest;
try { manifest = JSON.parse(readFileSync(manifestPath, 'utf8')); } catch { manifest = null; }
if (!manifest) manifest = { recordings: [], placement: [], floor: [], events: [], speech: [], mix: [], exceptions: {} };
for (const key of ['recordings', 'placement', 'floor', 'events', 'speech', 'mix', 'occlusion'])
  manifest[key] = (manifest[key] ?? []).filter(row => !venues.includes(row.venue));
manifest.generatedAt = new Date().toISOString();

const server = await serveDist(dist, 0);
try {
  for (const venue of venues) {
    const dir = join(out, venue); mkdirSync(dir, { recursive: true });
    const browser = await launchChromium(await freePort(), { gpu: 'swiftshader', width: 480, height: 360 });
    const page = await openPage(browser.cdpPort, 'about:blank');
    try {
      await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `(${installAudioTap})(); (${tagBuffers})();` });
      await page.send('Page.navigate', { url: `${server.url}?perf&venue=${venue}` });
      await page.waitFor(`window.__wde?.audio.ambience()?.state.pending === 0 && __wde.audio.ambience().state.started > 0 &&
        Boolean(__wde.date.active()) && __wde.audio.music()?.state.file !== 'loading'`, 180000, `${venue} loaded`);
      await page.evaluate(`__wde.scene.renderer.render = () => {}`);
      const { seat } = await page.evaluate(`(${pageHelpers})()`);
      const S = seat.slice(0, 3);
      await sleep(1500);
      // Wall/glass occlusion of the venue emitters (venue-occlusion.js), as the game computed it.
      const occlusion = await page.waitFor('!__wde.audio.occlusion?.() || __wde.audio.occlusion().results().length > 0 || !__wde.audio.ambience().occludable?.().length',
        30000, 'venue occlusion').then(() => page.evaluate(`JSON.parse(JSON.stringify(__wde.audio.occlusion?.()?.results() ?? null))`), () => 'timeout');
      (manifest.occlusion ??= []).push({ venue, results: occlusion,
        index: await page.evaluate(`(() => { const i = __wde.audio.occlusion?.()?.index; return i ? { triangles: i.triangles, cells: i.cells } : null; })()`) });

      // 1. Full mix at the seat, facing forward (overall loudness/balance).
      await page.evaluate(`__qa.pose(${JSON.stringify(S)}, [0, 0, -1])`);
      const mixFile = join(dir, 'mix-seat.wav');
      const mix = await probeNodes(page, '[__qaRec.mixTap(__qa.ctx)]', 5, mixFile);
      manifest.mix.push({ venue, file: mixFile, seat: S, ...mix });

      // 2. Floor: every live source, each recorded on its own (energy only).
      const floorIds = await page.evaluate(`__qaRec.nodes.filter(e => e.node.context === __qa.ctx && __qa.live(e)).map(e => e.at)`);
      for (const at of floorIds) {
        const info = await page.evaluate(`(() => { const e = __qaRec.nodes[${at}];
          const panner = __qaRec.downstream(e.node).find(n => n instanceof PannerNode);
          return { ...__qa.describe(e), chain: __qa.chainOf(e.node),
            pannerAt: panner ? [panner.positionX.value, panner.positionY.value, panner.positionZ.value].map(v => +v.toFixed(2)) : null }; })()`);
        // Level where it leaves its own chain (last node before a shared bus).
        const level = await probeNodes(page, `(() => { const chain = __qaRec.downstream(__qaRec.nodes[${at}].node, 12);
          const panner = chain.find(n => n instanceof PannerNode); return [panner ?? chain.at(-1)]; })()`, 1.2);
        manifest.floor.push({ venue, at, ...info, leftDb: level.leftDb, rightDb: level.rightDb });
      }

      // 3. Placement: catalogue anchors vs live emitters.
      const emitters = await page.evaluate('__wde.audio.ambience().emitters');
      const entries = [...(catalog.ambience[venue] ?? []).flatMap(e => [e, ...(e.emitters ?? []).map(x => ({ ...x, source: e.source }))])];
      if (catalog.music[venue]) entries.push({ ...catalog.music[venue], music: true });
      for (const entry of entries.filter(e => e.anchor)) {
        const anchor = await page.evaluate(`__qa.objectPos(${JSON.stringify(entry.anchor)})`);
        const candidates = entry.music ? [] : emitters.filter(e => e.position);
        const nearest = anchor && candidates.length ? Math.min(...candidates.map(e => Math.hypot(...e.position.map((v, i) => v - anchor[i])))) : null;
        const pannersAtAnchor = anchor ? await page.evaluate(`__qa.pannerAt(${JSON.stringify(anchor)}).length`) : 0;
        manifest.placement.push({ venue, anchor: entry.anchor, source: entry.source, catalogPosition: entry.position ?? null,
          anchorPos: anchor && anchor.map(v => +v.toFixed(2)), nearestEmitterM: nearest === null ? null : +nearest.toFixed(3),
          livePannersAtAnchor: pannersAtAnchor });
      }

      // 4. Every positioned emitter + the music emitter, isolated at its panner.
      const targets = emitters.filter(e => e.position).map(e => ({ kind: 'ambience', ...e }));
      const musicAnchor = catalog.music[venue]?.anchor;
      const musicPos = musicAnchor ? await page.evaluate(`__qa.objectPos(${JSON.stringify(musicAnchor)})`) : null;
      if (musicPos) targets.unshift({ kind: 'music', source: catalog.music[venue].source, position: musicPos, category: 'music' });
      let index = 0;
      for (const t of targets) {
        const id = `${String(index++).padStart(2, '0')}-${t.kind}-${(t.sample ?? t.source).replace(/^.*\//, '').replace(/\.ogg$/, '').replace(/\W+/g, '_')}`;
        const found = await page.evaluate(`(() => { const p = __qa.pannerAt(${JSON.stringify(t.position)});
          return { count: p.length, sources: p.flatMap(__qa.sourcesInto), chain: p[0] ? __qa.chainOf(p[0]) : [],
            upstream: p[0] ? __qaRec.upstream(p[0]).filter(n => n !== p[0]).map(__qa.label) : [],
            config: p[0] ? { model: p[0].panningModel, distanceModel: p[0].distanceModel, ref: p[0].refDistance, rolloff: p[0].rolloffFactor, max: p[0].maxDistance } : null }; })()`);
        const walls = await page.evaluate(`__qa.between(${JSON.stringify(S)}, ${JSON.stringify(t.position)})`);
        const poses = { left: [S, leftOf(S, t.position)], right: [S, neg(leftOf(S, t.position))], near: [towards(S, t.position, 1.2), leftOf(S, t.position)] };
        const base = { venue, id, kind: t.kind, source: t.source, sample: t.sample ?? null, category: t.category, emitter: t.position,
          seat: S, distanceM: +Math.hypot(...t.position.map((v, i) => v - S[i])).toFixed(2), pannersFound: found.count,
          feeding: found.sources, upstream: found.upstream, downstream: found.chain, panner: found.config, wallsFromSeat: walls };
        if (!found.count) { manifest.recordings.push({ ...base, pose: null, error: 'no live panner at emitter position' }); continue; }
        for (const [pose, [position, forward]] of Object.entries(poses)) {
          await page.evaluate(`__qa.pose(${JSON.stringify(position)}, ${JSON.stringify(forward)})`);
          await sleep(150);
          const file = join(dir, `${id}-${pose}.wav`);
          const take = await probeNodes(page, `__qa.pannerAt(${JSON.stringify(t.position)})`, 3, file);
          manifest.recordings.push({ ...base, pose, file, listener: position, forward, ...take,
            poseDistanceM: +Math.hypot(...t.position.map((v, i) => v - position[i])).toFixed(2) });
        }
      }

      // 5. NPC speech at its panner (the first line plays ~7 s into the date).
      await page.evaluate(`(() => { const step = () => { const s = __wde.date; if (!s.active()) return;
        if (s.starting() || s.getView().time < 7.5) s.tick(.1); if (!window.__speechSeen) requestAnimationFrame(step); }; step();
        try { __wde.date.active().replaySpeech?.(); } catch {} })()`);
      const speaking = await page.waitFor(`__qaRec.nodes.some(e => e.kind === 'MediaElementSource' && e.node.context === __qa.ctx && __qa.live(e))`,
        60000, 'NPC speech').then(() => true, () => false);
      if (speaking) {
        await page.evaluate('window.__speechSeen = true');
        const head = await page.evaluate(`(() => { const e = __qaRec.nodes.filter(e => e.kind === 'MediaElementSource' && __qa.live(e)).at(-1);
          const p = __qaRec.downstream(e.node).find(n => n instanceof PannerNode); window.__speechPanner = p;
          return p ? [p.positionX.value, p.positionY.value, p.positionZ.value] : null; })()`);
        for (const [pose, forward] of head ? [['left', leftOf(S, head)], ['right', neg(leftOf(S, head))]] : []) {
          await page.evaluate(`__qa.pose(${JSON.stringify(S)}, ${JSON.stringify(forward)})`);
          await sleep(100);
          const file = join(dir, `speech-${pose}.wav`);
          const take = await probeNodes(page, '[__speechPanner]', 1.2, file);
          manifest.speech.push({ venue, pose, file, head: head.map(v => +v.toFixed(2)), seat: S, ...take });
        }
        if (!head) manifest.speech.push({ venue, error: 'speech not routed through a PannerNode' });
      } else manifest.speech.push({ venue, error: 'no NPC speech within 60 s' });

      // 6. Events (catalogue is shared, so once).
      if (venue === 'bistro') {
        await page.evaluate(`__qa.pose(${JSON.stringify(S)}, [0, 0, -1])`);
        const right = [S[0] + 1.5, S[1], S[2]];
        for (const name of Object.keys(catalog.events)) {
          const cue = catalog.events[name];
          const file = join(dir, `event-${name}.wav`);
          const mark = await page.evaluate('__qaRec.nodes.length');
          const started = await page.evaluate(`(() => { try { const r = __qa.design.playLegacy(${JSON.stringify(name)}, [1.5, 0, 0],
            { position: ${JSON.stringify(right)}, objectId: 'wine-glass', material: 'glass', speed: 2.4, surface: 'wood' });
            return r === undefined ? 'undefined' : Boolean(r); } catch (e) { return 'throw: ' + e.message; } })()`);
          await sleep(30);
          // Terminal nodes of what this event created: new nodes feeding an older node.
          const outputs = `(() => { const fresh = __qaRec.nodes.slice(${mark}).map(e => e.node).filter(n => n.context === __qa.ctx);
            const set = new Set(fresh); const outs = fresh.filter(n => [...(__qaRec.edges.get(n) ?? [])].some(t => !set.has(t)));
            // A pooled spatial voice re-uses an older PannerNode: record after it.
            return [...new Set(outs.map(n => __qaRec.downstream(n, 8).find(x => x instanceof PannerNode) ?? n))]; })()`;
          const created = await page.evaluate(`(() => { const fresh = __qaRec.nodes.slice(${mark}).filter(e => e.node.context === __qa.ctx);
            const reached = [...new Set(fresh.flatMap(e => __qaRec.downstream(e.node, 8)).filter(n => n instanceof PannerNode))];
            return { nodes: fresh.length, reachedPanners: reached.map(p => ({ model: p.panningModel, at: [p.positionX.value, p.positionY.value, p.positionZ.value].map(v => +v.toFixed(2)) })), kinds: [...new Set(fresh.map(e => e.kind))], files: [...new Set(fresh.map(e => e.node.buffer?.__url).filter(Boolean))],
              panners: fresh.filter(e => e.node instanceof PannerNode).map(e => [e.node.positionX.value, e.node.positionY.value, e.node.positionZ.value].map(v => +v.toFixed(2))) }; })()`);
          const take = await probeNodes(page, outputs, 2.2, file);
          manifest.events.push({ venue, event: name, file, started,
            layer: cue.layer, catalogSource: cue.source, sample: cue.sample ?? null, catalogVolume: cue.volume, notes: cue.notes,
            expectedSide: cue.layer === 'diegetic' ? 'right' : 'center', emitAt: right, seat: S, ...created, ...take });
        }
      }
      const errors = page.logs.filter(line => line.startsWith('EXCEPTION '));
      if (errors.length) manifest.exceptions[venue] = errors.slice(0, 20);
      console.log(`${venue}: ${targets.length} emitters, ${floorIds.length} live sources, speech=${speaking}`);
    } finally {
      try { await page.close(); } finally { browser.close(); }
    }
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 1));
  }
} finally { server.close(); }
console.log('wrote', manifestPath);
