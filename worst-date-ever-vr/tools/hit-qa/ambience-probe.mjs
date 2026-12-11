#!/usr/bin/env node
/**
 * Live probe of the park ambience (defect A): opens the park date, then reads
 * the AudioContext state, the venue ambience handle (cues started/pending,
 * emitters), and an AnalyserNode on the ambience bus. Writes JSON + a frame.
 *
 *   node tools/hit-qa/ambience-probe.mjs --url http://127.0.0.1:5199 --cdp http://127.0.0.1:9241 --out <dir>
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openParkDate, evaluate, closePage, wait } from './live-page.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf('--' + name);
  return index >= 0 ? args[index + 1] : fallback;
};
const baseUrl = option('url', 'http://127.0.0.1:5199').replace(/\/$/, '');
const cdp = option('cdp', 'http://127.0.0.1:9241').replace(/\/$/, '');
const out = option('out', 'docs/evidence/park-slice/ambience');
mkdirSync(out, { recursive: true });

const page = await openParkDate(baseUrl, cdp);
const logs = [];
page.socket.on('message', raw => {
  const m = JSON.parse(raw.toString());
  if (m.method === 'Runtime.consoleAPICalled') logs.push(m.params.type + ' ' + m.params.args.map(a => a.value ?? a.description ?? '').join(' ').slice(0, 300));
  if (m.method === 'Runtime.exceptionThrown') logs.push('exception ' + (m.params.exceptionDetails?.exception?.description ?? m.params.exceptionDetails?.text).slice(0, 300));
});
await page.send('Emulation.setDeviceMetricsOverride', { width: 960, height: 540, deviceScaleFactor: 1, mobile: false });
await wait(4000);
const report = await evaluate(page, `(async () => {
  const w = window.__wde;
  const amb = w.audio.ambience();
  const design = w.audio.design();
  const ctx = design?.context ?? null;
  const out = {
    venueId: w.date.getView()?.session?.venueId,
    ctxState: ctx?.state ?? null,
    ambience: amb ? { state: amb.state, emitters: amb.emitters } : null,
    stats: design?.stats ? { pending: design.stats.pending, errors: design.stats.errors } : null
  };
  if (ctx && amb) {
    const bus = design.categoryBus('ambience', 'diegetic');
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    bus.connect(analyser);
    const buf = new Float32Array(analyser.fftSize);
    let peak = 0, sum = 0, n = 0;
    for (let i = 0; i < 20; i++) {
      await new Promise(r => setTimeout(r, 100));
      analyser.getFloatTimeDomainData(buf);
      for (const v of buf) { peak = Math.max(peak, Math.abs(v)); sum += v * v; n++; }
    }
    out.level = { peak: +peak.toFixed(4), rmsDb: +(10 * Math.log10(sum / n + 1e-12)).toFixed(1) };
    bus.disconnect(analyser);
  }
  return out;
})()`);
report.console = logs;
writeFileSync(join(out, 'ambience-probe.json'), JSON.stringify(report, null, 2));
const shot = await page.send('Page.captureScreenshot', { format: 'png' });
writeFileSync(join(out, option('shot', 'park-scene') + '.png'), Buffer.from(shot.data, 'base64'));
console.log(JSON.stringify(report, null, 2));
await closePage(cdp, page);
process.exit(0);
