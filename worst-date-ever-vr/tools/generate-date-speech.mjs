import { createHash } from 'node:crypto';
import { mkdir, rename, stat, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import personas from '../content/shared/personas.json' with { type: 'json' };
import dialogue from '../content/shared/dialogue.json' with { type: 'json' };
import reactions from '../content/shared/date-reactions.json' with { type: 'json' };
import { authoredSpeech } from '../src/date/authored-speech.mjs';
import { elevenLabsRequest, synthesizeElevenLabs } from '../server/src/elevenlabs.mjs';

const root = fileURLToPath(new URL('../public/assets/date/speech/', import.meta.url));
const indexFile = fileURLToPath(new URL('../content/shared/speech-clips.json', import.meta.url));
const index = {};
const queues = [];
for (const person of personas.personas) {
  const voice = process.env['ELEVENLABS_VOICE_ID_' + person.id.toUpperCase()];
  if (!voice || !process.env.ELEVENLABS_API_KEY) throw new Error('Missing voice credentials for ' + person.id);
  index[person.id] = {};
  await mkdir(root + person.id, { recursive: true });
  const queue = [];
  for (const text of authoredSpeech(person, dialogue, reactions)) {
    const body = elevenLabsRequest(text, text === person.openingLine ? 'warm' : 'neutral', { persona: person.id });
    const hash = createHash('sha256').update(JSON.stringify([voice, body])).digest('hex').slice(0, 24);
    const path = person.id + '/' + hash + '.mp3';
    if ((await stat(root + path).catch(() => null))?.size) index[person.id][text] = path;
    else queue.push({ person, voice, body, text, path });
  }
  queues.push(queue);
}
const jobs = Array.from({ length: Math.max(...queues.map(q => q.length)) }, (_, i) => queues.map(q => q[i]).filter(Boolean)).flat();
console.log(jobs.length, 'missing clips,', jobs.reduce((n, j) => n + j.body.text.length, 0), 'input characters');
async function generate(job) {
  const { voice, body, path, text, person } = job;
  for (let attempt = 0; ; attempt++) {
    const response = await synthesizeElevenLabs(voice, body, process.env.ELEVENLABS_API_KEY);
    if (!response.ok) {
      const detail = (await response.json().catch(() => ({}))).detail;
      const reason = detail?.status ?? '';
      if (attempt < 3 && (response.status >= 500 || response.status === 429 && !reason.includes('quota'))) {
        await delay(1000 * 2 ** attempt);
        continue;
      }
      throw new Error('ElevenLabs HTTP ' + response.status + ' ' + reason);
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!response.headers.get('content-type')?.startsWith('audio/') || !bytes.length) throw new Error('Empty or invalid audio');
    await writeFile(root + path + '.part', bytes);
    await rename(root + path + '.part', root + path);
    index[person.id][text] = path;
    return;
  }
}
async function saveIndex() {
  const pending = indexFile + '.' + process.pid + '.part';
  await writeFile(pending, JSON.stringify(index, null, 2) + '\n');
  await rename(pending, indexFile);
}

if (process.argv.includes('--index-only')) {
  await saveIndex();
} else if (!process.argv.includes('--count')) {
  try {
    for (let i = 0; i < jobs.length; i += 2) {
      const results = await Promise.allSettled(jobs.slice(i, i + 2).map(generate));
      for (const result of results) if (result.status === 'rejected') throw result.reason;
      if (i % 50 === 0) {
        await saveIndex();
        console.log('Generated', Math.min(i + 2, jobs.length), '/', jobs.length);
      }
    }
  } finally {
    await saveIndex();
  }
}
