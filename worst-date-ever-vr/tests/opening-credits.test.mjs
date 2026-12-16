import test from 'node:test';
import assert from 'node:assert/strict';
import {
  planOpeningCredits, creditOpacity, creditArcAt, placementArc, pathFrame, planeBounds, firstHit
} from '../src/cinematic/opening-credits-plan.mjs';
import { OPENING_SHOTS } from '../src/cinematic/opening-shots.config.mjs';

// A straight route along −Z: 100 m, tangent (0, 0, −1). `right` is +X.
function straightPath(length = 100) {
  return {
    length,
    positionAt: s => [0, 0, -s],
    tangentAt: () => [0, 0, -1]
  };
}

const NAMES = ['Pietra Batista', 'Leonardo Ogata', 'Ian Simão', 'Fernando Oliveira'];
const SIZES = [{ width: 3.1, height: .9 }, { width: 3.2, height: .88 }, { width: 2.7, height: .95 }, { width: 3.4, height: .84 }];

function creditsConfig(overrides = {}) {
  return {
    title: {
      text: 'Worst Date Ever', fraction: .10, width: 5, height: 3.42, lift: 0,
      fade: { inNear: 9, inFar: 22, outNear: .5, outFar: 2.6, behindNear: .2, behindFar: -1.5 }
    },
    names: {
      order: NAMES, sides: [1, -1, 1, -1], fractions: [.25, .37, .49, .61],
      lateral: [2.5, 2.5, 2.5, 2.5], lift: .15, height: 1, maxWidth: 3.4,
      subtitle: 'Um jogo de',
      fade: { inNear: 9, inFar: 24, outNear: .7, outFar: 1.6, behindNear: .5, behindFar: -3.2 }
    },
    subtitle: 'Um jogo de',
    ...overrides
  };
}

const place = (config = creditsConfig(), extra = {}) => planOpeningCredits({
  config, boundaries: {}, path: straightPath(), arcAt: () => 0,
  sizes: SIZES, titleSize: { width: 5, height: 3.42 }, ...extra
});

test('arc helpers clamp and map a bird-clock time to the route', () => {
  assert.equal(creditArcAt(3, () => 12.5, 100), 12.5);
  assert.equal(creditArcAt(-4, () => -2, 100), 0);
  assert.equal(creditArcAt(40, () => 130, 100), 100);
  const path = straightPath();
  assert.equal(placementArc({ fraction: .25 }, path), 25);
  assert.equal(placementArc({ pass: { boundary: 6, at: 1.5 } }, path, t => t * 6), 45);
});

test('title sits centred on the path, names alternate right and left by arc fraction', () => {
  const plan = place();
  assert.equal(plan.warnings.length, 0);

  // Title: on the path (x = 0) at 10% of the route, facing back toward the bird (+Z).
  assert.equal(plan.title.arc, 10);
  assert.ok(Math.abs(plan.title.position[0]) < 1e-9, 'title centred on the path');
  assert.ok(Math.abs(plan.title.position[2] + 10) < 1e-9, 'title 10% along the route');
  assert.deepEqual(plan.title.normal, [0, 0, 1]);
  assert.equal(plan.title.subtitle, null);

  // Names: same fractions, alternating sides, horizontal offsets of 2.5 m.
  assert.deepEqual(plan.names.map(item => item.text), NAMES);
  assert.deepEqual(plan.names.map(item => Math.sign(item.position[0])), [1, -1, 1, -1]);
  for (const [index, item] of plan.names.entries()) {
    assert.equal(item.arc, [25, 37, 49, 61][index]);
    assert.ok(Math.abs(Math.abs(item.position[0]) - 2.5) < 1e-9, item.text + ' lateral');
    assert.ok(Math.abs(item.position[1] - .15) < 1e-9, item.text + ' at bird height');
    assert.ok(Math.abs(item.position[2] + item.arc) < 1e-9, item.text + ' on the route arc');
    assert.deepEqual(item.normal, [0, 0, 1], item.text + ' faces the oncoming camera');
  }
  // "Um jogo de" is only above the first name.
  assert.equal(plan.names[0].subtitle, 'Um jogo de');
  assert.equal(plan.names[1].subtitle, null);
});

test('multiple names can carry subtitles independently', () => {
  const config = creditsConfig();
  config.names.subtitles = ['Um jogo de', null, 'Professores', null];
  const plan = place(config);
  assert.deepEqual(plan.names.map(item => item.subtitle), ['Um jogo de', null, 'Professores', null]);

  // Object and function forms work too; old single-subtitle shape stays on index 0.
  config.names.subtitles = { 1: 'Equipe', 3: 'Apoio' };
  assert.deepEqual(place(config).names.map(item => item.subtitle), [null, 'Equipe', null, 'Apoio']);
  config.names.subtitles = index => index === 2 ? 'Elenco' : null;
  assert.deepEqual(place(config).names.map(item => item.subtitle), [null, null, 'Elenco', null]);

  const legacy = creditsConfig();
  delete legacy.names.subtitles;
  delete legacy.subtitle;
  const legacyPlan = place(legacy);
  assert.equal(legacyPlan.names[0].subtitle, 'Um jogo de');
  assert.ok(legacyPlan.names.slice(1).every(item => item.subtitle === null));
});

test('opening config credits five creators (Isadora Gatto first), then three spaced teachers', () => {
  const config = OPENING_SHOTS.credits;
  assert.deepEqual(config.names.order, [
    'Isadora Gatto', 'Pietra Batista', 'Leonardo Ogata', 'Ian Simão', 'Fernando Oliveira',
    'Murilo Zanini', 'Fabiana Iegawa', 'Bruno Rodilha'
  ]);
  assert.deepEqual(config.names.sides, [1, -1, 1, -1, 1, -1, 1, -1]);
  assert.equal(config.names.fractions.length, 8);
  const teacherFractions = config.names.fractions.slice(5);
  for (const fraction of teacherFractions) {
    assert.ok(fraction > .61 && fraction <= .81, 'teacher fraction ' + fraction + ' around the left turn');
  }
  for (let i = 1; i < teacherFractions.length; i++) {
    assert.ok(teacherFractions[i] - teacherFractions[i - 1] >= .055, 'teachers are spaced apart');
  }
  assert.deepEqual(config.names.fades.slice(5).map(f => f?.inFar), [20, 20, 20]);

  const sizes = config.names.order.map(() => ({ width: 3, height: 1 }));
  const plan = planOpeningCredits({
    config, boundaries: {}, path: straightPath(), arcAt: () => 0,
    sizes, titleSize: { width: 5, height: 3.42 }
  });
  assert.equal(plan.warnings.length, 0);
  assert.deepEqual(plan.names.map(item => item.text), config.names.order);
  assert.deepEqual(plan.names.map(item => item.subtitle), [
    'Um jogo de', null, null, null, null, 'Professores', null, null
  ]);
  assert.deepEqual(plan.names.map(item => Math.sign(item.position[0])), [1, -1, 1, -1, 1, -1, 1, -1]);
  assert.equal(plan.names[5].fade.inFar, 20);
  assert.equal(plan.names[5].fade.outFar, 5.2);
  assert.equal(plan.names[0].fade.inFar, 28);
});

test('a placement that would cut into a building is nudged clear and reported', () => {
  const config = creditsConfig();
  // A block covering the first (right-hand) name at 25% of the straight route,
  // but not the spot 2.5 m further along the route.
  const building = { kind: 'building', tag: 'test-block', min: [-10, 0, -27], max: [10, 10, -23] };
  const warnings = [];
  const plan = place(config, { boxes: [building], warn: message => warnings.push(message) });
  const first = plan.names[0];
  assert.equal(first.nudged.along, 2.5);
  assert.equal(firstHit(planeBounds(first.position, first), [building]), null);
  assert.ok(warnings.some(message => /Pietra Batista.*nudged/.test(message)), warnings.join('\n'));
  // The other names are untouched.
  assert.equal(plan.names[1].nudged, null);
});

test('a fully blocked placement is reported instead of silently clipping', () => {
  const config = creditsConfig();
  const wall = { kind: 'building', tag: 'great-wall', min: [-50, -50, -80], max: [50, 50, 0] };
  const warnings = [];
  const plan = place(config, { boxes: [wall], warn: message => warnings.push(message) });
  assert.ok(plan.title.nudged.blocked);
  assert.ok(warnings.some(message => /no clear placement/.test(message)));
});

test('opacity fades in on approach, is full when readable, and is gone before/after passing', () => {
  const fade = creditsConfig().title.fade;
  assert.equal(creditOpacity(10, 40, fade), 0, 'too far');
  assert.ok(creditOpacity(10, 15, fade) > 0 && creditOpacity(10, 15, fade) < 1, 'fading in');
  assert.equal(creditOpacity(6, 6, fade), 1, 'fully readable');
  assert.equal(creditOpacity(1, .3, fade), 0, 'near plane: invisible before the camera arrives');
  assert.equal(creditOpacity(-4, 6, fade), 0, 'behind the camera');

  const names = creditsConfig().names.fade;
  assert.equal(creditOpacity(8, 3, names), 1);
  assert.ok(creditOpacity(.1, 3, names) > .9, 'full as the bird passes');
  assert.equal(creditOpacity(-5, 3, names), 0, 'faded out after passing');
});

test('plane bounds cover the whole quad and pathFrame is perpendicular to the tangent', () => {
  const { right, normal } = pathFrame([0, 0, -1]);
  assert.deepEqual(right, [1, 0, 0]);
  assert.deepEqual(normal, [0, 0, 1]);
  assert.equal(right[0] * normal[0] + right[2] * normal[2], 0);

  const bounds = planeBounds([0, 0, 0], { width: 4, height: 2, right, normal });
  assert.ok(bounds.min[0] <= -2 && bounds.max[0] >= 2);
  assert.ok(bounds.min[1] <= -1 && bounds.max[1] >= 1);
});
