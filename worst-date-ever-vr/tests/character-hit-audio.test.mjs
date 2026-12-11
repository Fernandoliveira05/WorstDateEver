import test from 'node:test';
import assert from 'node:assert/strict';
import { closeSync, existsSync, openSync, readSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import {
  CHARACTER_FALL_BANK, CHARACTER_RECOVERY_BANK, CHARACTER_REGIONS, SEVERITY_TIERS,
  characterHitBank, characterHitGain, regionGroup, resolveCharacterHit, severityTier
} from '../src/date/character-hit-audio.mjs';
import { SAMPLE_CATALOG, sampleBankFiles, sampleFileSource } from '../src/interaction/sample-library.mjs';
import { addDynamicBox, createPhysicsWorld } from '../src/physics-world.mjs';
import { createVenueImpacts } from '../src/date/venue-impacts.js';
import { createAudioDesign } from '../src/audio-design.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const samples = SAMPLE_CATALOG;

function oggHeader(path) {
  const fd = openSync(path, 'r');
  try {
    const buffer = Buffer.alloc(8192);
    const read = readSync(fd, buffer, 0, buffer.length, 0);
    const magic = buffer.indexOf(Buffer.from([1, 0x76, 0x6f, 0x72, 0x62, 0x69, 0x73]));
    assert.ok(magic >= 0, `${path} has a Vorbis identification header`);
    assert.ok(magic + 16 <= read, `${path} header is complete`);
    return { channels: buffer[magic + 11], sampleRate: buffer.readUInt32LE(magic + 12) };
  } finally {
    closeSync(fd);
  }
}

function assertMono(file, label) {
  const path = root + 'public/' + sampleFileSource(file).slice('file:'.length);
  assert.ok(existsSync(path), `${label} file exists: ${file}`);
  const header = oggHeader(path);
  assert.equal(header.channels, 1, `${label} is mono: ${file}`);
  assert.equal(header.sampleRate, 48000, `${label} is 48 kHz: ${file}`);
}

// --- region -> bank mapping -------------------------------------------------

test('the six actor regions collapse onto the four recorded banks', () => {
  assert.deepEqual(CHARACTER_REGIONS, ['head', 'torso', 'arm', 'leg']);
  assert.equal(regionGroup('head'), 'head');
  assert.equal(regionGroup('torso'), 'torso');
  assert.equal(regionGroup('armL'), 'arm');
  assert.equal(regionGroup('armR'), 'arm');
  assert.equal(regionGroup('legL'), 'leg');
  assert.equal(regionGroup('legR'), 'leg');
  // Unknown/missing regions are torso, never a throw.
  assert.equal(regionGroup('pelvis'), 'torso');
  assert.equal(regionGroup(undefined), 'torso');
});

test('characterHitBank names a recorded character.<region>.<tier> bank', () => {
  for (const region of CHARACTER_REGIONS) {
    for (const tier of SEVERITY_TIERS) {
      assert.equal(characterHitBank(region, tier), `character.${region}.${tier}`);
    }
  }
  // armL/armR and legL/legR share a bank via regionGroup.
  assert.equal(characterHitBank('armL', 'hard'), 'character.arm.hard');
  assert.equal(characterHitBank('legR', 'light'), 'character.leg.light');
  assert.equal(characterHitBank('head', 'bogus'), 'character.head.medium');
});

// --- severity tier selection ------------------------------------------------

test('severityTier splits 0..1 into equal light/medium/hard thirds', () => {
  assert.deepEqual(SEVERITY_TIERS, ['light', 'medium', 'hard']);
  assert.equal(severityTier(0), 'light');
  assert.equal(severityTier(1 / 3 - .01), 'light');
  assert.equal(severityTier(1 / 3), 'medium');
  assert.equal(severityTier(.5), 'medium');
  assert.equal(severityTier(2 / 3 - .01), 'medium');
  assert.equal(severityTier(2 / 3), 'hard');
  assert.equal(severityTier(1), 'hard');
  // Clamps out-of-range and non-numeric severities.
  assert.equal(severityTier(-2), 'light');
  assert.equal(severityTier(9), 'hard');
  assert.equal(severityTier(undefined), 'light');
});

// --- gain curve -------------------------------------------------------------

test('characterHitGain is bounded and monotone in severity', () => {
  let previous = 0;
  for (let s = 0; s <= 1.0001; s += .05) {
    const gain = characterHitGain(s);
    assert.ok(gain >= 0 && gain <= 1, `gain ${gain} in [0,1]`);
    assert.ok(gain >= previous - 1e-9, `gain ${gain} >= previous ${previous}`);
    previous = gain;
  }
  // The tier midpoints are audibly ordered: light < medium < hard.
  const light = characterHitGain(1 / 6);
  const medium = characterHitGain(.5);
  const hard = characterHitGain(5 / 6);
  assert.ok(light < medium && medium < hard, 'hard > medium > light');
});

// --- no duplicated wood cue -------------------------------------------------

test('character hits resolve to flesh banks, never to the old wood knock', () => {
  const woodBanks = new Set(Object.keys(samples.banks).filter(bank => bank.startsWith('impact.wood')));
  for (const region of ['head', 'torso', 'armL', 'armR', 'legL', 'legR']) {
    for (const severity of [.1, .5, .9]) {
      const hit = resolveCharacterHit({ region, severity }, samples);
      assert.equal(hit.fallback, false, `${region}/${severity} resolves to a real bank`);
      assert.ok(hit.bank.startsWith('character.'), `${region} -> ${hit.bank}`);
      assert.ok(!woodBanks.has(hit.bank), `${region} hit must not resolve to a wood bank`);
    }
  }
  // The fall/recovery banks are named, too.
  assert.equal(CHARACTER_FALL_BANK, 'character.fall');
  assert.equal(CHARACTER_RECOVERY_BANK, 'character.recovery');
  assert.ok(sampleBankFiles(samples, CHARACTER_FALL_BANK).length > 0);
  assert.ok(sampleBankFiles(samples, CHARACTER_RECOVERY_BANK).length > 0);
});

test('a prop strike on a ragdoll body plays no prop knock (no duplicate wood)', () => {
  const world = createPhysicsWorld();
  const parent = new THREE.Group();
  const sounds = [];
  const impacts = createVenueImpacts(THREE, { world, parent, defaultSurface: 'grass', broken() {},
    sound: (type, point, data) => sounds.push({ type, ...data }) });
  const body = addDynamicBox(world, { size: [.08, .08, .08], position: [0, .5, 0], mass: .18 });
  const prop = { id: 'stick', mesh: new THREE.Group(), body, size: [.08, .08, .08],
    material: 'wood', owner: null, broken: false };
  impacts.watch(prop);

  // A ragdoll body contact is owned by the character hit audio, not the prop.
  body.dispatchEvent({ type: 'collide', body: { userData: { ragdollRig: { state: 'ragdoll' } } },
    contact: { getImpactVelocityAlongNormal: () => 5 } });
  impacts.update(1 / 72);
  assert.equal(sounds.length, 0, 'ragdoll body contact plays no prop knock');

  // Control: the same prop on a plain surface still knocks.
  const surface = { userData: { soundMaterial: 'tile' }, mass: 0, position: { x: 0, y: 0, z: 0 } };
  body.dispatchEvent({ type: 'collide', body: surface, contact: {
    getImpactVelocityAlongNormal: () => 5, bi: body, bj: surface,
    ri: { x: 0, y: 0, z: 0 }, rj: { x: 0, y: 0, z: 0 }, ni: { x: 0, y: 1, z: 0 } } });
  impacts.update(1 / 72);
  assert.ok(sounds.some(s => s.type === 'prop_impact'), 'a plain surface still knocks');
  impacts.dispose();
});

// --- missing bank fallback --------------------------------------------------

test('a missing region/tier bank falls back gracefully to the torso medium bank', () => {
  const sparse = { banks: { 'character.torso.medium': { files: ['character/torso-medium-01.ogg'] } } };
  const hit = resolveCharacterHit({ region: 'head', severity: .9 }, sparse);
  assert.equal(hit.bank, 'character.torso.medium');
  assert.equal(hit.fallback, true);
  // A catalog with no banks at all still yields a valid, non-throwing result.
  const none = resolveCharacterHit({ region: 'armR', severity: .2 }, { banks: {} });
  assert.equal(none.bank, 'character.torso.medium');
  assert.equal(none.fallback, true);
});

test('the runtime never throws on a missing bank and keeps the event fields', () => {
  // createAudioDesign with no context is a silent no-op, not an error, even
  // with a catalog whose character banks are all absent.
  const design = createAudioDesign({ catalog: { ...samples, samples: { banks: {} } }, context: null });
  assert.equal(design.playCharacterHit({ region: 'head', severity: .8 }), false);
  assert.equal(design.playCharacterCue('character.fall'), false);
  design.dispose();
});

// --- mono / sample-rate on every new file -----------------------------------

test('every character hit / fall / recovery sample is mono 48 kHz', () => {
  const bankNames = [...CHARACTER_REGIONS.flatMap(region =>
    SEVERITY_TIERS.map(tier => `character.${region}.${tier}`)),
    CHARACTER_FALL_BANK, CHARACTER_RECOVERY_BANK];
  let total = 0;
  for (const bank of bankNames) {
    const files = sampleBankFiles(samples, bank);
    assert.ok(files.length >= 2, `${bank} has 2-3 variations`);
    for (const file of files) { assertMono(file, bank); total++; }
  }
  assert.ok(total >= 40, 'the full character set is recorded');
});

test('no character hit sample stops dead: every tail fades out (QA run 2)', async () => {
  const { readFileSync } = await import('node:fs');
  const rows = JSON.parse(readFileSync(new URL('../docs/evidence/park-slice/audio/measurements.json',
    import.meta.url), 'utf8'));
  assert.equal(rows.length, 42, 'every hit/fall/recovery sample is measured');
  for (const row of rows) {
    // The torso thuds used to end ~20 dB under their peak: an audible click.
    assert.ok(Number.isFinite(row.tailDb) && row.tailDb <= -30, `${row.file} tail ${row.tailDb} dB`);
  }
});
