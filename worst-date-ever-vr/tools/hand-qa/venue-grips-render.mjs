#!/usr/bin/env node
// Render the real first-person hand holding the venue props, from two angles
// per prop, and measure the finger fit of every shot.
//
//   node tools/hand-qa/venue-grips-render.mjs [--venue sushi,bar,bistro,picnic,chair]
//
// The venue is booted in headless Chromium with SwiftShader (the same CDP
// harness the perf/game QA runs use) and opened with `?venue=<id>`, so the real
// procedural/authored prop meshes are on screen. `venue-grips-page.mjs` then
// poses the real hand rig through `authoredGrip` / `createStandaloneHand` and
// photographs it in an isolated studio. It writes one contact sheet per venue
// plus every individual shot into docs/evidence/venue-grips/, along with
// venue-grips-render.md / .json.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import sharp from 'sharp';
import { freePort } from '../game-qa/lib/harness.mjs';
import { launchChromium, openPage, sleep } from '../perf/cdp-session.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const output = join(root, 'docs/evidence/venue-grips');
const readJson = async name => JSON.parse(await readFile(join(root, 'content/shared', name), 'utf8'));

const sushi = await readJson('sushi-layout.json');
const boteco = await readJson('boteco-layout.json');
const cantina = await readJson('cantina-layout.json');
const park = await readJson('park-layout.json');
const generic = await readJson('venue-layout.json');
const sizes = new Map([
  ...sushi.props.map(prop => [prop.id, prop.size]),
  ...boteco.props.map(prop => [prop.id, prop.size]),
  ...cantina.props.map(prop => [prop.id, prop.size]),
  ...park.props.map(prop => [prop.id, prop.size]),
  ...generic.props.map(prop => [prop.id, prop.size])
]);

const CHAIR_SIZE = [.49, .95, .51];

const VENUES = [
  {
    venue: 'sushi', label: 'Sushi · Koi Torto',
    slugs: { 'sake-cup': 'sake-cup', 'sake-flask': 'sake-flask', chopsticks: 'chopsticks',
      'sushi-nigiri': 'nigiri' },
    props: [
      { id: 'sake-cup', label: 'sake cup', approach: 'side' },
      { id: 'sake-flask', label: 'sake flask', approach: 'side' },
      { id: 'chopsticks', label: 'chopsticks', approach: 'top' },
      { id: 'sushi-nigiri', label: 'nigiri', approach: 'top' }
    ]
  },
  {
    venue: 'bar', label: 'Bar · Boteco da Esquina',
    slugs: { 'bar-bottle': 'beer-bottle', 'beer-bucket': 'beer-bucket',
      'boteco-coxinha-1': 'coxinha', 'water-glass': 'water-glass' },
    props: [
      { id: 'bar-bottle', label: 'beer bottle', approach: 'side' },
      { id: 'beer-bucket', label: 'beer bucket (two hands)', approach: 'side', twoHanded: true },
      { id: 'boteco-coxinha-1', label: 'coxinha', approach: 'top' },
      { id: 'water-glass', label: 'water glass', approach: 'front' }
    ]
  },
  {
    venue: 'bistro', label: 'Bistro · Cantina',
    slugs: { 'cantina-lemonade-jug': 'lemonade-jug', 'cantina-wine-glass': 'wine-glass',
      'cantina-spaghetti': 'plate-rim-pinch', 'cantina-bread-basket': 'bread-basket', menu: 'menu' },
    props: [
      { id: 'cantina-lemonade-jug', label: 'lemonade jug', approach: 'side' },
      { id: 'cantina-wine-glass', label: 'wine glass', approach: 'side' },
      { id: 'cantina-spaghetti', label: 'plate (rim pinch)', approach: 'side' },
      { id: 'cantina-bread-basket', label: 'bread basket', approach: 'side' },
      { id: 'menu', label: 'menu', approach: 'side' }
    ]
  },
  {
    venue: 'picnic', label: 'Picnic · Parque',
    slugs: { picnic_basket: 'picnic-basket' },
    props: [
      { id: 'picnic_basket', label: 'picnic basket', approach: 'top' }
    ]
  },
  {
    venue: 'chair', bootVenue: 'bar', label: 'Venue chair · two hands',
    slugs: { spare_1: 'venue-chair' },
    props: [
      { id: 'spare_1', label: 'venue chair (two hands)', approach: 'side',
        twoHanded: true, chair: true, size: CHAIR_SIZE }
    ]
  }
];

const mm = value => value == null ? '—' : (value * 1000).toFixed(1);
const escapeXml = text => String(text).replace(/[<>&'"]/g, char =>
  ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[char]));

async function labelCell(png, text) {
  const { width, height } = await sharp(png).metadata();
  const band = 36;
  const label = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${band}">` +
    `<rect width="${width}" height="${band}" fill="#1c1920"/>` +
    `<text x="12" y="24" fill="#f2e6da" font-family="system-ui, sans-serif" font-size="18">` +
    `${escapeXml(text)}</text></svg>`);
  return sharp({ create: { width, height: height + band, channels: 3, background: '#1c1920' } })
    .composite([{ input: label, left: 0, top: 0 }, { input: png, left: 0, top: band }])
    .png().toBuffer();
}

async function contactSheet(cells) {
  const first = await sharp(cells[0].buffer).metadata();
  const gutter = 8;
  const columns = 2;
  const rows = Math.ceil(cells.length / columns);
  const width = first.width * columns + gutter * (columns - 1);
  const height = first.height * rows + gutter * (rows - 1);
  const composites = cells.map((cell, index) => ({
    input: cell.buffer,
    left: (index % columns) * (first.width + gutter),
    top: Math.floor(index / columns) * (first.height + gutter)
  }));
  return sharp({ create: { width, height, channels: 3, background: '#231f25' } })
    .composite(composites).png().toBuffer();
}

async function main() {
  await mkdir(output, { recursive: true });
  const only = process.argv.includes('--venue')
    ? new Set(process.argv[process.argv.indexOf('--venue') + 1].split(',').filter(Boolean))
    : null;
  const specs = VENUES.filter(spec => !only || only.has(spec.venue));
  for (const spec of specs) {
    for (const prop of spec.props) {
      if (!prop.size) prop.size = prop.chair ? CHAIR_SIZE : sizes.get(prop.id);
      if (!prop.size) throw new Error('No collider size for ' + prop.id);
      prop.hint = prop.id === 'menu' ? { kind: 'menu' } : null;
    }
  }

  const port = await freePort();
  const server = await createServer({
    root, logLevel: 'error', clearScreen: false,
    server: { port, strictPort: true, host: '127.0.0.1', hmr: false },
    optimizeDeps: { include: ['three', 'three/addons/loaders/GLTFLoader.js',
      'three/addons/libs/meshopt_decoder.module.js'] }
  });
  await server.listen();
  const address = server.httpServer.address();
  const url = `http://127.0.0.1:${address.port}/`;
  const cdp = await freePort();
  const browser = await launchChromium(cdp, { gpu: 'swiftshader', width: 900, height: 700 });
  const rows = [];
  const sheets = [];

  try {
    for (const spec of specs) {
      const page = await openPage(cdp, `${url}?venue=${spec.bootVenue ?? spec.venue}&perf`, {
        onLog: text => { if (/^EXCEPTION /.test(text)) console.error(text); }
      });
      try {
        await page.waitFor(`(() => {
          const date = window.__wde && window.__wde.date;
          const stage = date && date.active && date.active();
          return Boolean(stage && stage.group && stage.group.getObjectByName(${JSON.stringify(spec.props[0].id)}));
        })()`, 180000, `the ${spec.venue} venue`);
        // The game's own render loop is not needed while the studio renders.
        await page.evaluate(`(() => { document.querySelector('a-scene')?.pause?.(); return true; })()`);
        console.log(`rendering ${spec.venue}…`);
        const result = await page.evaluate(`(async () => {
          const module = await import('/tools/hand-qa/venue-grips-page.mjs');
          return await module.captureVenue(${JSON.stringify(spec)});
        })()`);
        const cells = [];
        for (const shot of result.shots) {
          const slug = spec.slugs[shot.prop] ?? shot.prop.replace(/[^a-z0-9]+/gi, '-');
          const file = `${slug}-${shot.angle}.png`;
          const png = Buffer.from(shot.png, 'base64');
          await writeFile(join(output, file), png);
          cells.push({ buffer: await labelCell(png, `${shot.propLabel} · angle ${shot.angle.toUpperCase()}`) });
          const { png: _encoded, ...rest } = shot;
          rows.push({ ...rest, file });
        }
        const sheet = await contactSheet(cells);
        const sheetFile = `${spec.venue}-contact-sheet.png`;
        await writeFile(join(output, sheetFile), sheet);
        sheets.push({ venue: spec.venue, label: spec.label, file: sheetFile, shots: cells.length });
        console.log(`  ${result.shots.length} shots + ${sheetFile}`);
        if (result.problems?.length) console.log('  problems:', result.problems);
      } finally {
        await page.close().catch(() => {});
      }
    }
  } finally {
    browser.close();
    server.close();
    await sleep(100);
  }

  const lines = [
    '# Venue authored grips — rendered hand contact',
    '',
    'Generated by `tools/hand-qa/venue-grips-render.mjs`. Each row is one camera',
    'angle of the real first-person hand posed on the real venue prop through the',
    'shared `authoredGrip` / `createStandaloneHand` path. `min tip–surface` is the',
    'signed distance from the closest fingertip bone centre to a visible triangle.',
    'Every fingertip must stay within 5 mm of the outside of the mesh when penetrating.',
    'Thumb and index must be within 15 mm for pinches. All five tips are checked for wraps.',
    'The prop check is a semantic gate: the water glass must keep every fingertip outside the',
    'visible inner wall (not dipping into the drink), and the menu must pinch its edge with the',
    'thumb on the top cover, at least two fingertips under the bottom cover and the palm outside',
    '',
    '| Venue | Prop | Angle | Hands | Zone | min tip–surface | max penetration | max required gap | contacting digits | Prop check | Result | File |',
    '| --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | --- | --- | --- |'
  ];
  for (const row of rows) {
    const handZones = row.zones.map((zone, index) => row.hands[index][0].toUpperCase() + ':' + zone).join(' ');
    const handContact = row.hands.map(side => `${side[0].toUpperCase()} ${row.metrics.byHand[side].contacting}/5`).join(', ');
    lines.push(`| ${row.venueLabel} | ${row.propLabel} | ${row.angle} | ${row.hands.join('+')} | ${handZones} | ` +
      `${mm(row.metrics.min)} mm | ${mm(row.metrics.penetration)} mm | ${mm(row.metrics.maxGap)} mm | ${row.metrics.contacting} (${handContact}) | ` +
      `${row.metrics.propCheck ? (row.metrics.propCheck.pass ? 'PASS' : 'FAIL') + ' — ' + row.metrics.propCheck.detail : '—'} | ` +
      `${row.metrics.pass ? "PASS" : "FAIL"} | \`${row.file}\` |`);
  }
  lines.push('', `Shots: ${rows.length}`, '');
  lines.push('## Contact sheets', '');
  for (const sheet of sheets) lines.push(`- [${sheet.venue}](${sheet.file}) — ${sheet.shots} shots`);
  lines.push('');
  await writeFile(join(output, 'venue-grips-render.md'), lines.join('\n'));
  await writeFile(join(output, 'venue-grips-render.json'),
    JSON.stringify({ shots: rows, sheets }, null, 2) + '\n');

  console.log(`\nrows: ${rows.length}`);
  console.log('worst penetration:', mm(Math.max(...rows.map(row => row.metrics.penetration ?? 0))) + ' mm');
  const failed = rows.filter(row => !row.metrics.pass);
  for (const row of rows.filter(row => row.metrics.propCheck))
    console.log(`${row.propLabel} ${row.angle}: ${row.metrics.propCheck.pass ? 'PASS' : 'FAIL'} — ${row.metrics.propCheck.detail}`);
  if (failed.length) {
    console.error(`${failed.length} shots exceeded mesh-contact limits.`);
    process.exitCode = 1;
  }
  console.log('lowest contacting:', Math.min(...rows.map(row => row.metrics.contacting)));
}

await main();
