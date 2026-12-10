#!/usr/bin/env node
// Regenerate public/assets/city/bedroom-window.json from the bedroom export.
// Run after the bedroom (scene.json) changes; then rebuild the city
// (tools/city/build-city.py) and the anchors (tools/city/anchors.mjs).
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { findStreetWindow, exteriorSill } from '../../src/city/bedroom-window.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const scene = JSON.parse(readFileSync(root + 'public/assets/bedroom/scene.json', 'utf8'));
const window = findStreetWindow(scene);
const sill = exteriorSill(window);
const round = value => Array.isArray(value) ? value.map(round)
  : typeof value === 'number' ? Math.round(value * 10000) / 10000
  : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, round(v)])) : value;
const out = round({ source: 'public/assets/bedroom/scene.json colliders', ...window, sill,
  curtains: scene.curtains, phone: scene.phone.id });
writeFileSync(root + 'public/assets/city/bedroom-window.json', JSON.stringify(out, null, 2) + '\n');
console.log('window', out.opening, 'sill landing', out.sill.landing);
