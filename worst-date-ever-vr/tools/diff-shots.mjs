#!/usr/bin/env node
// Compare two screenshot directories pixel-by-pixel with sharp.
//   node tools/diff-shots.mjs <before-dir> <after-dir>
import { resolve } from 'node:path';
import { readdirSync } from 'node:fs';
import sharp from 'sharp';

const before = resolve(process.argv[2]);
const after = resolve(process.argv[3]);
const files = readdirSync(before).filter(f => f.endsWith('.png')).sort();

for (const file of files) {
  const b = sharp(resolve(before, file));
  const a = sharp(resolve(after, file));
  const [bm, am] = await Promise.all([b.raw().toBuffer({ resolveWithObject: true }), a.raw().toBuffer({ resolveWithObject: true })]);
  const { data: bd, info } = bm;
  const ad = am.data;
  if (info.width !== am.info.width || info.height !== am.info.height) {
    console.log(`${file}: SIZE MISMATCH ${info.width}x${info.height} vs ${am.info.width}x${am.info.height}`);
    continue;
  }
  const channels = info.channels;
  let sum = 0, over8 = 0, max = 0;
  const total = info.width * info.height;
  for (let i = 0; i < total; i++) {
    let d = 0;
    for (let c = 0; c < channels; c++) d += Math.abs(bd[i * channels + c] - ad[i * channels + c]);
    d /= channels;
    sum += d;
    if (d > max) max = d;
    if (d > 8) over8++;
  }
  console.log(`${file.padEnd(20)} mean ${(sum / total).toFixed(4)}/255  >8 ${(100 * over8 / total).toFixed(3)}%  max ${max.toFixed(1)}`);
}
