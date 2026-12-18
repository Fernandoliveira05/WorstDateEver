import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { END_SCREEN, fontDegrees } from '../src/ui-layout.mjs';
import {
  DATE_HUD, END_SCREEN_PALETTE, clampPanelTopToElevation,
  contrastRatio, hudAngles, hudViewBounds, objectiveHeaderLayout, peripheralPlacement,
  timerPlacement, projectHudRect
} from '../src/date/hud-layout.mjs';

const venueSource = readFileSync(new URL('../src/date/venue.js', import.meta.url), 'utf8');
const failureSource = venueSource.slice(venueSource.indexOf('function createFailureScreen'),
  venueSource.indexOf('function createFeelingBars'));

// Conservative upper bound for DM Sans / Arial fallback widths so a passing
// layout leaves extra slack in the real canvas.
function conservativeWidth(text, px) {
  let width = 0;
  for (const char of text) {
    if (char === ' ') width += .34 * px;
    else if (/[0-9]/.test(char)) width += .66 * px;
    else if (/[A-ZÇÃÉ]/.test(char)) width += .74 * px;
    else if (/[.,·/:]/.test(char)) width += .36 * px;
    else width += .62 * px;
  }
  return width;
}

test('objectives header boxes never overlap for counts 0-7 and every stage label', () => {
  const stages = ['COMEÇO', 'MEIO', 'FIM'];
  let widestMeta = 0;
  for (let progress = 0; progress <= 7; progress++) {
    const meta = `${progress}/7 · meta 3`;
    widestMeta = Math.max(widestMeta, conservativeWidth(meta, 30));
    for (const stage of stages) {
      const layout = objectiveHeaderLayout({
        titleWidth: conservativeWidth('Objetivos da noite', 34),
        metaWidth: conservativeWidth(meta, 30),
        stageWidth: conservativeWidth(stage, 30)
      });
      assert.ok(layout.fits, `${progress} ${stage} should fit`);
      assert.ok(layout.title.right + DATE_HUD.headerGap <= layout.meta.left + 1e-9,
        `${progress} ${stage}: title overlaps meta`);
      assert.ok(layout.meta.right + DATE_HUD.headerGap <= layout.stage.left + 1e-9,
        `${progress} ${stage}: meta overlaps stage`);
      assert.ok(layout.stage.right <= DATE_HUD.headerRight + 1e-9);
      assert.ok(layout.stage.left >= layout.meta.right);
    }
  }
  assert.ok(widestMeta > 0);
});

test('objectives and timer canvases are drawn at 2x resolution and use the shared header layout', () => {
  assert.ok(DATE_HUD.objectivePixelRatio >= 2);
  assert.ok(DATE_HUD.timerPixelRatio >= 2);
  assert.match(venueSource, /objectiveHeaderLayout\(\{/);
  assert.match(venueSource, /canvasHud\(THREE, width, height, \[0, 0, 0\], DATE_HUD\.objectivePixelRatio\)/);
  assert.match(venueSource, /DATE_HUD\.timerPixelRatio/);
  assert.doesNotMatch(venueSource, /paint\.fillText\(`\$\{progress\}\/\$\{objectives\.length\} · meta \$\{REQUIRED_OBJECTIVES\}`, 885, 48\)/);
});

test('timer sits inside the 16:9 desktop frustum with a 24 px margin on every edge', () => {
  const size = {
    width: DATE_HUD.timerCanvasWidth / 1500 * DATE_HUD.timerScale,
    height: DATE_HUD.timerCanvasHeight / 1500 * DATE_HUD.timerScale
  };
  for (const fovDeg of [60, 80]) {
    const placement = { ...timerPlacement({ fov: fovDeg }, null, false, size.height), ...size };
    const ndc = projectHudRect(placement, { fovDeg, aspect: 16 / 9 });
    const insetX = DATE_HUD.edgeInsetX * 2;
    const insetY = DATE_HUD.edgeInsetY * 2;
    assert.ok(ndc.left >= -1 + insetX - 1e-9, `left ${ndc.left}`);
    assert.ok(ndc.right <= 1 - insetX + 1e-9, `right ${ndc.right}`);
    assert.ok(ndc.top <= 1 - insetY + 1e-9, `top ${ndc.top}`);
    assert.ok(ndc.bottom >= -1 + insetY - 1e-9, `bottom ${ndc.bottom}`);
    // Fully on screen with room to spare, and away from the centered date face.
    assert.ok(ndc.left > -1 && Math.abs(ndc.left + ndc.right) < 1e-9 && ndc.top < 1 && ndc.bottom > 0);
    assert.ok(DATE_HUD.edgeInsetX * 1280 >= 24 - 1e-6);
    assert.ok(DATE_HUD.edgeInsetY * 720 >= 24 - 1e-6);
  }
});

test('timer sits comfortably inside a 90-100 degree VR field of view', () => {
  const size = {
    width: DATE_HUD.timerCanvasWidth / 1500 * DATE_HUD.timerScale,
    height: DATE_HUD.timerCanvasHeight / 1500 * DATE_HUD.timerScale
  };
  const bounds = hudViewBounds({ isVr: true });
  const placement = { ...timerPlacement(null, null, true, size.height), ...size };
  assert.equal(placement.x, 0);
  const angles = hudAngles(placement);
  assert.ok(angles.topElevationDeg <= DATE_HUD.vrVerticalFov / 2 - 10, `top ${angles.topElevationDeg}`);
  assert.ok(angles.bottomElevationDeg >= -(DATE_HUD.vrVerticalFov / 2 - 10));
  assert.ok(angles.leftAzimuthDeg >= -(DATE_HUD.vrHorizontalFov / 2 - 10), `left ${angles.leftAzimuthDeg}`);
  assert.ok(angles.rightAzimuthDeg <= DATE_HUD.vrHorizontalFov / 2 - 10);
  // The whole HUD comfort window itself stays inside the headset frustum.
  const windowCornerElevation = Math.atan(bounds.halfHeight / bounds.depth) * 180 / Math.PI;
  const windowCornerAzimuth = Math.atan(bounds.halfWidth / bounds.depth) * 180 / Math.PI;
  assert.ok(windowCornerElevation < DATE_HUD.vrVerticalFov / 2);
  assert.ok(windowCornerAzimuth < DATE_HUD.vrHorizontalFov / 2);
});

test('relationship bars are clamped below the safe top elevation without leaving the head', () => {
  const eye = { x: 0, y: .96, z: .72 };
  const unclamped = { x: 0, y: 1.9, z: -.66 };
  const clamped = clampPanelTopToElevation({ anchor: unclamped, halfHeight: .10, eye });
  assert.ok(clamped.clamped);
  const topAngle = Math.atan((clamped.y + .10 - eye.y) / Math.hypot(eye.x - unclamped.x, eye.z - unclamped.z)) * 180 / Math.PI;
  assert.ok(topAngle <= DATE_HUD.barsMaxTopElevationDeg + 1e-6);
  assert.ok(clamped.y > eye.y + .2, 'bars still float above the head');
  const low = { x: 0, y: 1.25, z: -.66 };
  assert.deepEqual(clampPanelTopToElevation({ anchor: low, halfHeight: .10, eye }), { y: 1.25, clamped: false });
});

test('end-of-date result card has a solid backing mesh and every text color clears 4.5:1', () => {
  assert.match(failureSource, /const backing = new THREE\.Mesh\(/);
  assert.match(failureSource, /backing\.name = 'Date failure backing'/);
  assert.match(failureSource, /group\.add\(backing, ink\)/);
  assert.match(failureSource, /color: palette\.panel/);
  assert.match(failureSource, /color: palette\.backdrop/);
  assert.match(failureSource, /backing\.material\.opacity = inkOpacity/);
  for (const key of ['eyebrow', 'titleBad', 'titleGood', 'body', 'cue']) {
    const ratio = contrastRatio(END_SCREEN_PALETTE[key], END_SCREEN_PALETTE.panel);
    assert.ok(ratio >= 4.5, `${key} contrast ${ratio.toFixed(2)}`);
  }
  assert.ok(contrastRatio(END_SCREEN_PALETTE.body, END_SCREEN_PALETTE.backdrop) >= 4.5);
});

test('end-of-date text lines subtend at least 1.2 degrees and the card fits desktop and VR views', () => {
  const distance = Math.hypot(END_SCREEN.distance, END_SCREEN.drop);
  for (const [name, px] of [['eyebrow', END_SCREEN.eyebrowPx], ['title', END_SCREEN.titlePx],
    ['bodyMin', END_SCREEN.bodyMinPx], ['cue', END_SCREEN.cuePx]]) {
    const degrees = fontDegrees({ fontPx: px, canvasHeight: END_SCREEN.canvasHeight,
      planeHeight: END_SCREEN.height, distance });
    assert.ok(degrees >= 1.2, `${name} is ${degrees.toFixed(2)} deg`);
  }
  // Desktop: large readable overlay card inside the 16:9 80-degree view.
  const desktopHalfHeight = END_SCREEN.distance * Math.tan(40 * Math.PI / 180);
  const desktopHalfWidth = desktopHalfHeight * 16 / 9;
  assert.ok(END_SCREEN.width * END_SCREEN.desktopScale / 2 < desktopHalfWidth * .8);
  assert.ok(END_SCREEN.height * END_SCREEN.desktopScale / 2 < desktopHalfHeight * .65);
  // VR: card inside the 100x90 degree comfort window.
  const vrHalfWidth = END_SCREEN.distance * Math.tan(50 * Math.PI / 180);
  const vrHalfHeight = END_SCREEN.distance * Math.tan(45 * Math.PI / 180);
  assert.ok(END_SCREEN.width * END_SCREEN.vrScale / 2 < vrHalfWidth);
  assert.ok(END_SCREEN.height * END_SCREEN.vrScale / 2 < vrHalfHeight);
});

test('peripheral placement keeps exact azimuth/elevation and central cone is declared', () => {
  const placement = peripheralPlacement({ az: 34, el: -17, depth: 1.55 });
  const az = Math.atan2(placement.x, -placement.z) * 180 / Math.PI;
  const el = Math.atan2(placement.y, Math.hypot(placement.x, placement.z)) * 180 / Math.PI;
  assert.ok(Math.abs(az - 34) < 1e-6, `azimuth ${az}`);
  assert.ok(Math.abs(el + 17) < 1e-6, `elevation ${el}`);
  assert.equal(DATE_HUD.centralCone.halfAzimuthDeg, 22);
  assert.equal(DATE_HUD.centralCone.bottomElevationDeg, -15);
  assert.equal(DATE_HUD.centralCone.topElevationDeg, 18);
  assert.ok(DATE_HUD.peripheral.captionEl <= -20);
  assert.equal(DATE_HUD.peripheral.timer.az, 0);
  for (const [name, item] of Object.entries({
    timer: DATE_HUD.peripheral.timer,
    bars: DATE_HUD.peripheral.bars,
    hint: DATE_HUD.peripheral.hint,
    notebook: DATE_HUD.peripheral.notebook,
    relationshipToast: DATE_HUD.peripheral.relationshipToast
  })) {
    const p = peripheralPlacement({ ...item, depth: 1.55 });
    const az = Math.atan2(p.x, -p.z) * 180 / Math.PI;
    const el = Math.atan2(p.y, Math.hypot(p.x, p.z)) * 180 / Math.PI;
    assert.ok(Math.abs(az) >= 28 || el >= 24 || el <= -20, `${name} peripheral (${az}, ${el})`);
  }
});

test('relationship status stays above the head without mounting interaction cards', () => {
  assert.match(venueSource, /interfaces\.add\(feelingBars\)/);
  assert.match(venueSource, /head\.getWorldPosition\(feelingBars\.position\);\s*feelingBars\.position\.y \+= \.70 \+ feelingBars\.geometry\.parameters\.height \* DATE_HUD\.barsScale \/ 2;/);
  assert.doesNotMatch(venueSource, /venue-interaction-|periphery\.cards/);
});
