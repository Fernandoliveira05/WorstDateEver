#!/usr/bin/env node
/**
 * Lê content/shared/audio-design.json e imprime um resumo em markdown para
 * colar em docs/audio-design.md. Uso:
 *
 *   node tools/audio-design-report.mjs
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DIALOGUE_DUCK_DB, mixReport, cueSpatial, cueSourceKind, eachCue, resolve } from '../src/audio-design.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const catalog = JSON.parse(readFileSync(root + 'content/shared/audio-design.json', 'utf8'));

const EMPTY = { synth: 0, file: 0, todo: 0, null: 0, other: 0 };
const kindOf = cue => {
  if (cue == null) return 'null';
  const kind = cueSourceKind(cue.source);
  return kind === 'invalid' || kind === 'missing' ? 'other' : kind;
};
const add = (counts, cue) => { counts[kindOf(cue)] += 1; return counts; };
const total = counts => Object.values(counts).reduce((sum, value) => sum + value, 0);
const status = cue => cue == null ? 'não quebra' : kindOf(cue);

function countsFor(value) {
  const counts = { ...EMPTY };
  const walk = node => {
    if (node == null) return;
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (typeof node !== 'object') return;
    if ('source' in node) { add(counts, node); return; }
    for (const [key, child] of Object.entries(node)) {
      if (child === null && key === 'break') add(counts, null);
      else walk(child);
    }
  };
  walk(value);
  return counts;
}

function table(headers, rows) {
  const out = [`| ${headers.join(' | ')} |`, `| ${headers.map(() => '---').join(' | ')} |`];
  for (const row of rows) out.push(`| ${row.join(' | ')} |`);
  return out.join('\n');
}

const all = { ...EMPTY };
eachCue(catalog, (_path, cue) => add(all, cue));

const spatialOf = (cue, section, extra = {}) => cueSpatial(cue, {
  section, layer: cue?.layer,
  hasPosition: Boolean(cue?.position || cue?.anchor || (cue?.emitters?.length)),
  ...extra
});
const spatialCounts = { object: 0, emitter: 0, room: 0, head: 0 };
eachCue(catalog, (_path, cue, options) => {
  if (cue) spatialCounts[spatialOf(cue, options.section)] += 1;
});
for (const [id, music] of Object.entries(catalog.music))
  spatialCounts[spatialOf(music, 'music', { hasAnchor: Boolean(music.anchor || music.position), hasPosition: Boolean(music.position) })] += 1;

console.log('## Resumo automático do catálogo');
console.log('');
console.log(`Gerado por \`node tools/audio-design-report.mjs\`.`);
console.log('');
console.log(table(
  ['Métrica', 'Valor'],
  [
    ['Cues no catálogo', total(all)],
    ['Prontos com síntese procedural (`synth:`)', all.synth],
    ['Prontos com arquivo (`file:`)', all.file],
    ['Pendentes (`todo`)', all.todo],
    ['Desativados de propósito (`null`, ex.: objeto que não quebra)', all.null]
  ]
));
console.log('');

console.log('## Modo espacial por cue');
console.log('');
console.log(table(
  ['Modo', 'Cues', 'Significado'],
  [
    ['objeto', spatialCounts.object, 'Panner na posição do objeto que soou, seguindo-o se for sustentado.'],
    ['emissor', spatialCounts.emitter, 'Panner fixo em um ponto/âncora da sala (rádio, cozinha, árvore).'],
    ['sala', spatialCounts.room, 'Leito não direcional, com ganho por ambiente.'],
    ['cabeça', spatialCounts.head, 'Sempre igual, sem posição (UI, trilha, batimento).']
  ]
));
console.log('');

console.log('## Ganho dos buses');
console.log('');
console.log(table(['Bus', 'Ganho nominal (dB)', 'Com diálogo (dB)'],
  mixReport().filter(row => row.layer === 'diegetic').map(row => {
    const nominal = 20 * Math.log10(row.base);
    const duck = ['ambience', 'music'].includes(row.category) ? DIALOGUE_DUCK_DB : 0;
    return [row.category, nominal.toFixed(2), (nominal + duck).toFixed(2)];
  })));
console.log('');

const sections = [
  ['Materiais', catalog.materials],
  ['Objetos', catalog.objects],
  ['Ambiências', catalog.ambience],
  ['Eventos', catalog.events]
];
console.log('## Cues por seção');
console.log('');
console.log(table(
  ['Seção', 'Synth', 'Arquivo', 'Todo', 'Null', 'Total'],
  sections.map(([name, value]) => {
    const counts = countsFor(value);
    return [name, counts.synth, counts.file, counts.todo, counts.null, total(counts)];
  })
));
console.log('');

console.log('## Objetos: quebra / queda / impacto / uso');
console.log('');
console.log(table(
  ['Objeto', 'Material', 'Espacial', 'Quebra', 'Queda', 'Impacto', 'Usos'],
  Object.entries(catalog.objects).map(([id, object]) => {
    const uses = Object.entries(object.use ?? {})
      .map(([event, cue]) => `${event}: ${status(cue)}`)
      .join(', ') || '—';
    return [id, object.material, spatialOf(resolve(id, 'hit').cue, 'objects'),
      status(resolve(id, 'break').cue),
      status(resolve(id, 'drop').cue),
      status(resolve(id, 'hit').cue),
      uses];
  })
));
console.log('');

console.log('## Ambiência por ambiente');
console.log('');
console.log(table(
  ['Ambiente', 'Cues', 'Prontos', 'Pendentes', 'Modos espaciais'],
  Object.entries(catalog.ambience).map(([id, cues]) => {
    const counts = countsFor(cues);
    const modes = new Set();
    for (const cue of cues) {
      if (!cue) continue;
      modes.add(spatialOf(cue, 'ambience'));
      for (const emitter of cue.emitters ?? [])
        modes.add(spatialOf(emitter.cue ?? cue, 'ambience', { hasPosition: true }));
    }
    return [id, total(counts), counts.synth + counts.file, counts.todo, [...modes].join(', ') || '—'];
  })
));
console.log('');

console.log('## Música por ambiente');
console.log('');
console.log(table(
  ['Ambiente', 'Camada', 'Espacial', 'Fonte na cena', 'Song'],
  Object.entries(catalog.music).map(([id, music]) =>
    [id, music.layer,
      spatialOf(music, 'music', { hasAnchor: Boolean(music.anchor || music.position), hasPosition: Boolean(music.position) }),
      music.source, music.song ?? '—'])
));
console.log('');

console.log('## Eventos de história');
console.log('');
console.log(table(
  ['Evento', 'Camada', 'Espacial (padrão)', 'Status', 'Notas'],
  Object.entries(catalog.events).map(([id, cue]) =>
    [id, cue.layer, spatialOf(cue, 'events'), status(cue), cue.notes])
));
