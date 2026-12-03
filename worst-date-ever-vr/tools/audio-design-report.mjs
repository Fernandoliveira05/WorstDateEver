#!/usr/bin/env node
/**
 * Lê content/shared/audio-design.json e imprime um resumo em markdown para
 * colar em docs/audio-design.md. Uso:
 *
 *   node tools/audio-design-report.mjs
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { cueSourceKind, eachCue, resolve } from '../src/audio-design.mjs';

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
  ['Objeto', 'Material', 'Quebra', 'Queda', 'Impacto', 'Usos'],
  Object.entries(catalog.objects).map(([id, object]) => {
    const uses = Object.entries(object.use ?? {})
      .map(([event, cue]) => `${event}: ${status(cue)}`)
      .join(', ') || '—';
    return [id, object.material,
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
  ['Ambiente', 'Cues', 'Prontos', 'Pendentes'],
  Object.entries(catalog.ambience).map(([id, cues]) => {
    const counts = countsFor(cues);
    return [id, total(counts), counts.synth + counts.file, counts.todo];
  })
));
console.log('');

console.log('## Música por ambiente');
console.log('');
console.log(table(
  ['Ambiente', 'Camada', 'Fonte na cena', 'Song'],
  Object.entries(catalog.music).map(([id, music]) =>
    [id, music.layer, music.source, music.song ?? '—'])
));
console.log('');

console.log('## Eventos de história');
console.log('');
console.log(table(
  ['Evento', 'Camada', 'Status', 'Notas'],
  Object.entries(catalog.events).map(([id, cue]) =>
    [id, cue.layer, status(cue), cue.notes])
));
