import assert from 'node:assert/strict';
import { freePort } from './lib/harness.mjs';
import { launchChromium, openPage, serveDist } from '../perf/cdp-session.mjs';

function instrumentAudio() {
  const nodes = new Map();
  const edges = new Map();
  const prototypes = [BaseAudioContext.prototype, AudioContext.prototype];
  for (const name of ['createBufferSource', 'createOscillator', 'createPanner', 'createMediaElementSource']) {
    const prototype = prototypes.find(owner => Object.hasOwn(owner, name));
    const create = prototype[name];
    prototype[name] = function (...args) {
      const node = create.apply(this, args);
      const record = { name, playing: false, element: args[0] };
      nodes.set(node, record);
      if (node instanceof AudioScheduledSourceNode) {
        const start = node.start;
        node.start = function (...params) {
          start.apply(this, params);
          record.playing = true;
        };
        node.addEventListener('ended', () => { record.playing = false; });
      }
      return node;
    };
  }
  const { connect, disconnect } = AudioNode.prototype;
  AudioNode.prototype.connect = function (target, ...args) {
    const result = connect.call(this, target, ...args);
    if (!edges.has(this)) edges.set(this, new Set());
    edges.get(this).add(target);
    return result;
  };
  AudioNode.prototype.disconnect = function (...args) {
    disconnect.apply(this, args);
    if (args[0] instanceof AudioNode) edges.get(this)?.delete(args[0]);
    else edges.delete(this);
  };

  const audible = (node, seen = new Set()) => {
    if (seen.has(node)) return false;
    seen.add(node);
    return node === node.context?.destination ||
      [...(edges.get(node) ?? [])].some(target => audible(target, seen));
  };
  const playing = (node, record) => record.playing ||
    (node instanceof MediaElementAudioSourceNode && !record.element.paused && !record.element.ended);
  const current = context => [...nodes].filter(([node, record]) =>
    node.context === context && audible(node) && (node instanceof PannerNode || playing(node, record)));
  const position = node => [node.positionX.value, node.positionY.value, node.positionZ.value];
  const speech = () => [...nodes].find(([node]) =>
    node instanceof MediaElementAudioSourceNode && audible(node))?.[0];
  const speechPanner = () => [...(edges.get(speech()) ?? [])]
    .flatMap(node => [...(edges.get(node) ?? [])]).find(node => node instanceof PannerNode);
  window.audioQA = {
    audible, current, position, speechPanner,
    count(context) {
      const active = current(context);
      return {
        sources: active.filter(([node]) => !(node instanceof PannerNode)).length,
        panners: active.filter(([node]) => node instanceof PannerNode).length
      };
    },
    speechPlaying: () => Boolean(speech() && playing(speech(), nodes.get(speech())))
  };

  // Exercise the actual NPC playback graph with a deterministic local response.
  // The clip uses PCM WAV so this test needs no speech service or credentials.
  const fixture = new Uint8Array(44 + 16000 * 2 * 6);
  const view = new DataView(fixture.buffer);
  for (const [at, label] of [[0, 'RIFF'], [8, 'WAVEfmt '], [36, 'data']])
    fixture.set(new TextEncoder().encode(label), at);
  for (const [at, value] of [[4, fixture.length - 8], [16, 16], [24, 16000],
    [28, 32000], [40, fixture.length - 44]]) view.setUint32(at, value, true);
  for (const [at, value] of [[20, 1], [22, 1], [32, 2], [34, 16]]) view.setUint16(at, value, true);
  for (let i = 0; i < 16000 * 6; i++)
    view.setInt16(44 + 2 * i, 2000 * Math.sin(i * .09) * Math.sin(i * .001) ** 2, true);
  const fetch = window.fetch.bind(window);
  window.fetch = (input, options) => new URL(input.url ?? input, location.href).pathname === '/v1/date/speech/say' ?
    Promise.resolve(new Response(fixture, { headers: { 'Content-Type': 'audio/wav' } })) :
    fetch(input, options);
}

const bistroHandoff = {
  schemaVersion: 1, phase: 'exit', avatarGender: 'male',
  preference: 'all', matchId: 'bia', substance: 'none'
};
const loaded = "window.__wde?.audio.ambience()?.state.started === 11 && window.__wde.audio.music()?.state.file === 'playing'";
const server = await serveDist(process.argv[2] ?? 'dist-audio', 0);
let browser, page;
try {
  browser = await launchChromium(await freePort(), { gpu: 'swiftshader', width: 800, height: 600 });
  page = await openPage(browser.cdpPort, 'about:blank');
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `(${instrumentAudio})()` });
  await page.send('Page.navigate', { url: server.url + '?perf&venue=bistro' });
  async function hearOpening() {
    await page.waitFor(loaded, 150000, 'Bistro ambience and playlist');
    // GPU throughput under SwiftShader must not determine how quickly the
    // simulation reaches the introductory line.
    await page.evaluate(`(() => {
      __wde.scene.renderer.render = () => {};
      const fastForward = () => {
        if (audioQA.speechPlaying() || !__wde.date.active()) return;
        if (__wde.date.starting() || __wde.date.getView().time < 7) __wde.date.tick(.10);
        requestAnimationFrame(fastForward);
      };
      fastForward();
    })()`);
    await page.waitFor('audioQA.speechPlaying()', 90000, 'opening dialogue fixture');
    await page.waitFor("__wde.audio.design().mixReport().find(row => row.active && row.category === 'music' && row.layer === 'diegetic').gain < .4",
      5000, 'dialogue duck attack');
  }
  // Sustained room emitters: one live panner per positioned ambience emitter.
  // One-shot cues (impacts, sporadic street sounds) come and go, so the total
  // panner count is not stable between two runs and is not compared.
  const roomPanners = `(() => {
    const context = __wde.audio.design().context;
    const emitters = __wde.audio.ambience().emitters.filter(emitter => emitter.position);
    const panners = audioQA.current(context).filter(([node]) => node instanceof PannerNode).map(([node]) => audioQA.position(node));
    return { emitters: emitters.length, matched: emitters.filter(emitter => panners.some(pos =>
      pos.every((value, i) => Math.abs(value - emitter.position[i]) < .001))).length };
  })()`;
  await hearOpening();
  const roomBefore = await page.evaluate(roomPanners);
  const before = await page.evaluate(`(() => {
    const { audio, date } = __wde;
    const context = audio.design().context;
    const panner = audioQA.speechPanner();
    const stage = date.active();
    const fan = stage.group.getObjectByName('Ventilador_1_Pas');
    const fanPosition = fan.getWorldPosition(fan.position.clone()).toArray();
    const emitterPositions = audio.ambience().emitters.filter(emitter => emitter.position);
    const voiceGain = Object.fromEntries(audio.design().mixReport().filter(row => row.active && row.layer === 'diegetic')
      .map(row => [row.category, row.gain]));
    window.firstAudioGraph = audioQA.current(context).map(([node]) => node);
    window.firstSpeechPanner = panner;
    window.firstEmitterPositions = emitterPositions.map(emitter => emitter.position);
    stage.group.position.x += .65;
    return { ...audioQA.count(context), spatial: panner.panningModel, voiceGain,
      fanDistance: Math.min(...emitterPositions.map(emitter =>
        Math.hypot(...emitter.position.map((value, axis) => value - fanPosition[axis])))),
      head: audioQA.position(panner) };
  })()`);
  assert.equal(before.spatial, 'HRTF');
  assert.ok(before.fanDistance < .001);
  await page.waitFor(`Math.abs(audioQA.position(firstSpeechPanner)[0] - ${before.head[0] + .65}) < .05`,
    10000, 'speech panner to follow the moving actor');
  const during = await page.evaluate('audioQA.position(firstSpeechPanner)');
  assert.ok(before.voiceGain.music < .708 && before.voiceGain.ambience < .501);
  await page.waitFor("!audioQA.speechPlaying() && __wde.audio.design().mixReport().find(row => row.active && row.category === 'music' && row.layer === 'diegetic').gain > .69",
    30000, 'dialogue duck release');
  await page.evaluate('__wde.date.restart()');
  await page.waitFor('!__wde.date.active() && !__wde.date.starting()', 45000, 'venue teardown');
  const afterTeardown = await page.evaluate(`(() => {
    const context = __wde.audio.design().context;
    return { ...audioQA.count(context), oldSpeechConnected: audioQA.audible(firstSpeechPanner),
      oldRoomPanners: audioQA.current(context).filter(([node]) => node instanceof PannerNode &&
        firstEmitterPositions.some(pos => pos.every((value, i) => Math.abs(value - audioQA.position(node)[i]) < .001))).length };
  })()`);
  assert.equal(afterTeardown.oldSpeechConnected, false);
  assert.equal(afterTeardown.oldRoomPanners, 0);

  await page.evaluate(`(() => {
    localStorage.removeItem('worst-date-ever-first-date-progress-v1');
    return __wde.date.start(${JSON.stringify(bistroHandoff)});
  })()`);
  await hearOpening();
  const afterRemount = await page.evaluate(`(() => {
    const audio = __wde.audio;
    const context = audio.design().context;
    return { ...audioQA.count(context), ambience: audio.ambience().state.started,
      connectedOldVenuePanners: firstAudioGraph.filter(node => node === firstSpeechPanner && audioQA.audible(node)).length,
      hasNewSpeechPanner: Boolean(audioQA.speechPanner() && audioQA.speechPanner() !== firstSpeechPanner) };
  })()`);
  assert.ok(afterRemount.hasNewSpeechPanner);
  const roomAfter = await page.evaluate(roomPanners);
  assert.equal(roomBefore.matched, roomBefore.emitters, 'every room emitter is spatialized');
  assert.deepEqual(roomAfter, roomBefore, 'a remount restores exactly the same room emitters');
  assert.equal(afterRemount.connectedOldVenuePanners, 0);
  assert.deepEqual(page.logs.filter(line => line.startsWith('EXCEPTION ')), []);
  console.log(JSON.stringify({ roomBefore, roomAfter, before, movedHead: during, afterTeardown, afterRemount }, null, 2));
} finally {
  try { await page?.close(); }
  finally { browser?.close(); server.close(); }
}
