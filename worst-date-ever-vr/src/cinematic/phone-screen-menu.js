// The Worst Date Ever main menu, painted on the real iClona screen through the
// phone's overlay hook (bedroom-phone.js setOverlay). Hit testing is done in
// screen-canvas pixels: callers convert a world hit on `phone.screen` with
// `phone.position(point)` and pass `{ x, y, inside }` here.
//
// Screens: off → activation (first ring) → dark → menu ⇄ settings → pressed →
// incoming (second ring). `release()` hands the screen back to the phone app.

import { AUDIO_CATEGORIES, categoryVolume, setCategoryVolume } from '../audio-design.mjs';

const dark = '#271836';
const plum = '#4b233e';
const pearl = '#f7efdf';
const rose = '#c77c93';
const roseHot = '#e399ad';
const mauve = '#8d5672';
const teal = '#476f73';
const amber = '#e0b26d';

// How to press the menu, shown under its buttons until the first press.
export const PHONE_MENU_HINT = 'Você pode aproximar o dedo ou utilizar o gatilho para clicar';
export const PHONE_MENU_HINT_LINES = ['Você pode aproximar o dedo', 'ou utilizar o gatilho para clicar'];
export const PHONE_MENU_HINT_BOX = Object.freeze({ x: 40, y: 688, w: 340, h: 58 });

const CATEGORY_LABELS = { music: 'Música', environment: 'Ambiente', narration: 'Narração', interaction: 'Efeitos sonoros' };
const VOLUME_STEPS = [1, .6, .3, 0];

export function createPhoneScreenMenu({ phone, artwork, onStart, onSettingsChange, onFeedback, clock = '07:12' }) {
  let mode = null;
  let hits = [];
  let hovered = null;
  let pressed = null;
  let time = 0, modeTime = 0;
  let logo = null, heart = null;
  let lastDraw = -1;
  let hintGoneAt = null;
  artwork?.then?.(art => { logo = art.logo; heart = art.heart; if (mode) redraw(); }).catch?.(() => {});

  function roundRect(ctx, x, y, w, h, r, fill, stroke, width = 2) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.lineWidth = width; ctx.strokeStyle = stroke; ctx.stroke(); }
  }

  function label(ctx, value, x, y, size, color, weight = 700, align = 'center', max = 380) {
    ctx.fillStyle = color;
    ctx.font = `${weight} ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillText(value, x, y, max);
  }

  function heartIcon(ctx, cx, cy, size, alpha = 1) {
    ctx.save();
    ctx.globalAlpha = alpha;
    if (heart?.width) {
      const h = size * heart.height / heart.width;
      ctx.drawImage(heart, cx - size / 2, cy - h / 2, size, h);
    } else {
      ctx.fillStyle = rose;
      ctx.beginPath();
      ctx.moveTo(cx, cy + size * .32);
      ctx.bezierCurveTo(cx - size * .62, cy - size * .1, cx - size * .2, cy - size * .48, cx, cy - size * .18);
      ctx.bezierCurveTo(cx + size * .2, cy - size * .48, cx + size * .62, cy - size * .1, cx, cy + size * .32);
      ctx.fill();
    }
    ctx.restore();
  }

  function statusRow(ctx, kit, ink = pearl) {
    label(ctx, clock, 30, 35, 20, ink, 720, 'left');
    kit.box(176, 16, 68, 15, '#120b17', 9);
    // Battery + signal, simplified.
    [5, 8, 12, 16].forEach((h, i) => kit.box(318 + i * 5, 42 - h, 3, h, ink, 1));
    kit.box(352, 29, 25, 14, ink, 4);
    kit.box(354, 31, 21, 10, dark, 2);
    kit.box(356, 33, 13, 6, ink, 1);
    kit.box(378, 33, 2, 6, ink, 1);
  }

  function gradient(ctx, kit, top, bottom) {
    const g = ctx.createLinearGradient(0, 0, 0, kit.HEIGHT);
    g.addColorStop(0, top);
    g.addColorStop(1, bottom);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, kit.WIDTH, kit.HEIGHT);
  }

  function waves(ctx, kit, offset = 0) {
    const wave = (color, y, dip) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(77, y - 92 + offset, 116, y + dip, 205, y + dip * .7);
      ctx.bezierCurveTo(297, y + dip * .3 - offset, 350, y - 76, kit.WIDTH, y - 32);
      ctx.lineTo(kit.WIDTH, kit.HEIGHT);
      ctx.lineTo(0, kit.HEIGHT);
      ctx.closePath();
      ctx.fill();
    };
    wave('#5a2f4c', 560, 63);
    wave('#6f3b57', 628, 68);
  }

  function button(ctx, id, x, y, w, h, fn, paint) {
    hits.push({ id, x, y, w, h, fn });
    paint(hovered === id, pressed === id);
  }

  // --- screens --------------------------------------------------------------

  function paintOff(ctx, kit) {
    ctx.fillStyle = '#050307';
    ctx.fillRect(0, 0, kit.WIDTH, kit.HEIGHT);
    // A faint glass reflection so an off screen still reads as glass.
    const g = ctx.createLinearGradient(0, 0, kit.WIDTH, kit.HEIGHT);
    g.addColorStop(0, '#ffffff10');
    g.addColorStop(.45, '#ffffff00');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, kit.WIDTH, kit.HEIGHT);
  }

  function paintActivation(ctx, kit) {
    const fade = Math.min(1, modeTime / .35);
    gradient(ctx, kit, '#2a1838', '#5b2b4a');
    waves(ctx, kit, Math.sin(time * 1.4) * 6);
    statusRow(ctx, kit);
    label(ctx, clock, 210, 168, 96, pearl, 300);
    label(ctx, 'quarta-feira, 10 de dezembro', 210, 236, 21, '#f0d9df', 560);
    // Notification card, sliding in.
    const slide = (1 - Math.min(1, modeTime / .45)) ** 3 * 90;
    const pulse = .5 + .5 * Math.sin(time * 9);
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.translate(0, slide);
    roundRect(ctx, 22, 318, 376, 128, 26, '#f7efdfee');
    roundRect(ctx, 22, 318, 376, 128, 26, null, `rgba(227,153,173,${.35 + .4 * pulse})`, 4);
    roundRect(ctx, 40, 340, 56, 56, 16, dark);
    heartIcon(ctx, 68, 368, 42);
    label(ctx, 'DEU RUIM', 112, 352, 17, mauve, 800, 'left');
    label(ctx, 'agora', 380, 352, 16, '#8f7a86', 600, 'right');
    label(ctx, 'Alguém está tentando falar com você.', 112, 384, 19, dark, 650, 'left', 270);
    label(ctx, 'Ou pelo menos o algoritmo acha que sim.', 112, 414, 16, '#6c5866', 520, 'left', 270);
    ctx.restore();
    // Vibration glyph.
    const shake = Math.sin(time * 60) * 3 * pulse;
    ctx.save();
    ctx.translate(210 + shake, 560);
    roundRect(ctx, -22, -36, 44, 72, 10, null, pearl, 4);
    ctx.strokeStyle = pearl;
    ctx.lineWidth = 4;
    for (const side of [-1, 1]) for (const k of [0, 1]) {
      ctx.beginPath();
      ctx.moveTo(side * (36 + k * 14), -18);
      ctx.lineTo(side * (30 + k * 14), 0);
      ctx.lineTo(side * (36 + k * 14), 18);
      ctx.stroke();
    }
    ctx.restore();
    kit.box(132, 762, 156, 6, pearl, 3);
  }

  function paintMenu(ctx, kit) {
    const reveal = Math.min(1, modeTime / .7);
    const e = 1 - (1 - reveal) ** 3;
    gradient(ctx, kit, dark, plum);
    waves(ctx, kit, Math.sin(time * .8) * 5);
    ctx.save();
    ctx.globalAlpha = e;
    statusRow(ctx, kit);
    // Logo.
    if (logo?.width) {
      const w = 344, h = w * logo.height / logo.width;
      const bob = Math.sin(time * 1.6) * 3;
      ctx.drawImage(logo, 210 - w / 2, 96 + (1 - e) * 24 + bob, w, h);
    } else {
      label(ctx, 'WORST', 210, 140, 62, pearl, 950);
      label(ctx, 'DATE EVER', 210, 205, 50, rose, 950);
    }
    // App line under the logo.
    ctx.font = '900 36px system-ui, sans-serif';
    const appWidth = ctx.measureText('DEU RUIM').width;
    const appLeft = 210 - (appWidth + 48) / 2;
    heartIcon(ctx, appLeft + 18, 384, 40);
    label(ctx, 'DEU RUIM', appLeft + 48, 386, 36, pearl, 900, 'left');
    label(ctx, 'O que poderia dar errado?', 210, 428, 19, '#e9c3cf', 560);

    // COMEÇAR.
    button(ctx, 'start', 34, 478, 352, 104, () => onStart?.(), (hover, down) => {
      const breathe = .5 + .5 * Math.sin(time * 3.1);
      const lift = down ? 3 : hover ? -3 : 0;
      ctx.save();
      ctx.translate(0, lift);
      ctx.shadowColor = hover ? '#ffb7c8' : '#e399ad';
      ctx.shadowBlur = hover ? 34 : 14 + breathe * 12;
      roundRect(ctx, 34, 478, 352, 104, 52, down ? '#b0657c' : hover ? roseHot : rose);
      ctx.shadowBlur = 0;
      roundRect(ctx, 34, 478, 352, 104, 52, null, hover ? pearl : '#f7efdf90', hover ? 5 : 3);
      label(ctx, 'COMEÇAR', 210, 532, 44, dark, 900);
      ctx.restore();
    });
    // Settings (secondary).
    button(ctx, 'settings', 120, 612, 180, 56, () => show('settings'), hover => {
      roundRect(ctx, 120, 612, 180, 56, 28, hover ? '#ffffff26' : '#ffffff12', hover ? pearl : '#f7efdf55', 2);
      label(ctx, 'Ajustes', 210, 641, 21, pearl, 700);
    });
    ctx.restore();
    paintHint(ctx, e);
    kit.box(132, 762, 156, 6, pearl, 3);
  }

  // A quiet caption between the buttons and the home bar. It is not a button
  // and stays clear of every hit area; it fades out after the first press.
  function paintHint(ctx, reveal) {
    const fade = hintGoneAt == null ? 1 : Math.max(0, 1 - (time - hintGoneAt) / .5);
    if (fade <= 0) return;
    const { x, y, w, h } = PHONE_MENU_HINT_BOX;
    ctx.save();
    ctx.globalAlpha = reveal * fade;
    roundRect(ctx, x, y, w, h, 18, '#120b1766', '#f7efdf30', 1.5);
    PHONE_MENU_HINT_LINES.forEach((line, i) => label(ctx, line, 210, y + 18 + i * 22, 17, '#efd3dc', 600, 'center', w - 24));
    ctx.restore();
  }

  function hintDone() { hintGoneAt ??= time; }

  function paintSettings(ctx, kit) {
    gradient(ctx, kit, dark, plum);
    statusRow(ctx, kit);
    label(ctx, 'Ajustes', 210, 104, 36, pearl, 850);
    const state = phone.getState?.() ?? {};
    const rows = [
      ['effects', 'Intensidade', state.reducedIntensity ? 'Suave' : 'Padrão', () => { phone.toggleEffects?.(); onSettingsChange?.('effects'); }],
      ...['music', 'environment', 'narration', 'interaction'].filter(c => AUDIO_CATEGORIES.includes(c)).map(category => [
        category, CATEGORY_LABELS[category], Math.round(categoryVolume(category) * 100) + '%', () => {
          const current = categoryVolume(category);
          const index = VOLUME_STEPS.findIndex(step => Math.abs(step - current) < .05);
          setCategoryVolume(category, VOLUME_STEPS[(index + 1) % VOLUME_STEPS.length]);
          onSettingsChange?.(category);
        }])
    ];
    rows.forEach(([id, name, value, fn], i) => {
      const y = 150 + i * 92;
      button(ctx, id, 24, y, 372, 76, fn, hover => {
        roundRect(ctx, 24, y, 372, 76, 18, hover ? '#ffffff22' : '#ffffff10', hover ? pearl : null, 2);
        label(ctx, name, 46, y + 38, 22, pearl, 650, 'left');
        roundRect(ctx, 268, y + 18, 108, 40, 20, id === 'effects' ? teal : mauve);
        label(ctx, value, 322, y + 38, 19, pearl, 800);
      });
    });
    button(ctx, 'back', 110, 642, 200, 64, () => show('menu'), hover => {
      roundRect(ctx, 110, 642, 200, 64, 32, hover ? roseHot : rose);
      label(ctx, 'Voltar', 210, 674, 24, dark, 850);
    });
    kit.box(132, 762, 156, 6, pearl, 3);
  }

  function paintPressed(ctx, kit) {
    paintMenu(ctx, kit);
    // Ripple from the button, then the menu fades away.
    const t = Math.min(1, modeTime / .5);
    ctx.save();
    ctx.globalAlpha = (1 - t) * .7;
    ctx.fillStyle = pearl;
    ctx.beginPath();
    ctx.arc(210, 530, 40 + t * 520, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = `rgba(18, 10, 24, ${Math.min(1, t * 1.4)})`;
    ctx.fillRect(0, 0, kit.WIDTH, kit.HEIGHT);
  }

  function paintIncoming(ctx, kit) {
    gradient(ctx, kit, '#3a1730', '#7a2f4c');
    const beat = (time * 1.6) % 1;
    statusRow(ctx, kit);
    label(ctx, 'chamada do Deu Ruim', 210, 112, 20, '#f6d3dc', 600);
    label(ctx, 'HORA DE ACORDAR', 210, 156, 34, pearl, 900);
    // Pulsing rings.
    for (let k = 0; k < 3; k++) {
      const p = (beat + k / 3) % 1;
      ctx.beginPath();
      ctx.arc(210, 330, 70 + p * 120, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(247, 239, 223, ${(1 - p) * .55})`;
      ctx.lineWidth = 5;
      ctx.stroke();
    }
    roundRect(ctx, 140, 260, 140, 140, 70, dark, pearl, 4);
    const wobble = Math.sin(time * 38) * .06;
    ctx.save();
    ctx.translate(210, 330);
    ctx.rotate(wobble);
    heartIcon(ctx, 0, 0, 96);
    ctx.restore();
    label(ctx, clock, 210, 470, 64, pearl, 300);
    label(ctx, 'Alarme · Deu Ruim', 210, 522, 20, '#f6d3dc', 600);
    // Decorative call buttons (the real answer is picking the phone up).
    roundRect(ctx, 58, 600, 92, 92, 46, '#b8445b');
    label(ctx, 'Soneca', 104, 716, 17, '#f6d3dc', 650);
    roundRect(ctx, 270, 600, 92, 92, 46, '#4f9a6f');
    label(ctx, 'Pegar', 316, 716, 17, '#f6d3dc', 650);
    ctx.strokeStyle = pearl;
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(86, 646); ctx.lineTo(122, 646); ctx.stroke();
    const bounce = Math.sin(time * 14) * 4;
    ctx.beginPath(); ctx.moveTo(316, 626 + bounce); ctx.lineTo(316, 664 + bounce); ctx.moveTo(300, 650 + bounce);
    ctx.lineTo(316, 666 + bounce); ctx.lineTo(332, 650 + bounce); ctx.stroke();
    kit.box(132, 762, 156, 6, pearl, 3);
  }

  const painters = { off: paintOff, dark: paintOff, activation: paintActivation, menu: paintMenu, settings: paintSettings,
    pressed: paintPressed, incoming: paintIncoming };

  function paint(ctx, kit) {
    hits = [];
    (painters[mode] ?? paintOff)(ctx, kit);
  }

  function redraw() { phone.draw(); lastDraw = time; }

  function show(next) {
    if (!painters[next]) throw new Error('Unknown phone screen ' + next);
    if (mode === next) return;
    mode = next;
    modeTime = 0;
    hovered = pressed = null;
    phone.setOverlay(paint);
    lastDraw = time;
  }

  function hitAt(at) {
    if (!at?.inside) return null;
    return hits.find(hit => at.x >= hit.x && at.y >= hit.y && at.x <= hit.x + hit.w && at.y <= hit.y + hit.h) ?? null;
  }

  const animated = new Set(['activation', 'menu', 'pressed', 'incoming']);
  return {
    get mode() { return mode; },
    get hovered() { return hovered; },
    show,
    /** Hands the screen back to the normal phone UI (launcher). */
    release() { mode = null; hits = []; hovered = pressed = null; phone.setOverlay(null); phone.goHome?.(); },
    hover(at) {
      const id = hitAt(at)?.id ?? null;
      if (id === hovered) return id;
      hovered = id;
      if (mode) redraw();
      return id;
    },
    press(at) {
      const hit = hitAt(at);
      pressed = hit?.id ?? null;
      if (mode) redraw();
      return Boolean(hit);
    },
    /** Pointer up: activates the button only if it is the one pressed. */
    up(at) {
      const hit = hitAt(at);
      const was = pressed;
      pressed = null;
      if (hit && hit.id === was) {
        hintDone();
        onFeedback?.(hit.id);
        hit.fn();
        if (mode) redraw();
        return hit.id;
      }
      if (mode) redraw();
      return null;
    },
    /** Direct activation (keyboard / finger touch). */
    activate(id) {
      const hit = hits.find(item => item.id === id);
      if (!hit) return false;
      hintDone();
      onFeedback?.(id);
      hit.fn();
      return true;
    },
    buttons() { return hits.map(({ id, x, y, w, h }) => ({ id, x, y, w, h })); },
    /** The button under the pointer/finger (QA and haptics). */
    get hovered() { return hovered; },
    tick(delta) {
      time += delta;
      modeTime += delta;
      // ~30 fps is plenty for the screen animations; idle menus redraw slowly.
      const interval = mode === 'menu' && modeTime > 1 ? 1 / 15 : 1 / 30;
      if (mode && animated.has(mode) && time - lastDraw >= interval) redraw();
    }
  };
}
