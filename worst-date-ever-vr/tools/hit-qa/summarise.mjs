#!/usr/bin/env node
// Merge throw-matrix shards: node tools/hit-qa/summarise.mjs a.json b.json ...
import { readFileSync } from 'node:fs';
import { summarise } from './throw-sim.mjs';
const rows = process.argv.slice(2).flatMap(file => JSON.parse(readFileSync(file, 'utf8')));
console.log(JSON.stringify(summarise(rows), null, 1));
