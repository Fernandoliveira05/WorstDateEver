// Browser-side chrome of the opening: black start gate (the first gesture
// unlocks audio) with the choice ENTRAR EM VR / ASSISTIR NO NAVEGADOR, fade
// from black, letterbox bars, skip button and a small hint while the phone
// menu waits. Lives in index.html (#opening-ui). In the headset the same
// fades and prompts are drawn by xr-cinematic-rig.js.
import { S, OPENING_STATES } from './opening-states.mjs';

const at = state => OPENING_STATES.indexOf(state);

export function createOpeningUi(doc = document, { onBegin, onBeginVr, onSkip, vrSupported } = {}) {
  const root = doc.getElementById('opening-ui');
  if (!root) return null;
  const black = doc.getElementById('opening-black');
  const gate = doc.getElementById('opening-gate');
  const begin = doc.getElementById('opening-begin');
  const beginVr = doc.getElementById('opening-begin-vr');
  const gateStatus = doc.getElementById('opening-gate-status');
  const skip = doc.getElementById('opening-skip');
  const hint = doc.getElementById('opening-hint');
  root.hidden = false;
  doc.body.classList.add('opening');
  begin?.addEventListener('click', event => { event.stopPropagation(); onBegin?.(); });
  let requesting = false;
  beginVr?.addEventListener('click', event => {
    event.stopPropagation();
    if (requesting) return;
    requesting = true;
    if (gateStatus) gateStatus.textContent = 'Abrindo VR…';
    // onBeginVr calls navigator.xr.requestSession synchronously in this click.
    Promise.resolve(onBeginVr?.()).then(ok => {
      requesting = false;
      if (gateStatus) gateStatus.textContent = ok ? '' : 'Não foi possível abrir o VR. Tente de novo ou assista no navegador.';
    }, () => { requesting = false; });
  });
  // Offer the headset only where immersive VR is available.
  Promise.resolve(vrSupported?.()).then(supported => {
    if (!supported || !beginVr) return;
    beginVr.hidden = false;
    gate?.classList.remove('browser-only');
    if (begin) begin.textContent = 'Assistir no navegador';
  }).catch(() => {});
  skip?.addEventListener('click', event => { event.stopPropagation(); onSkip?.(); });
  let current = null;

  function setBlack(value) { if (black) black.style.opacity = String(Math.max(0, Math.min(1, value))); }

  return {
    state(state) {
      current = state;
      const index = at(state);
      if (gate) gate.hidden = state !== S.INITIALIZING;
      if (skip) skip.hidden = !(index > at(S.INITIALIZING) && index < at(S.MAIN_MENU_IDLE));
      root.classList.toggle('letterbox', index > at(S.INITIALIZING) && index < at(S.FIRST_PHONE_RING));
      if (state === S.INITIALIZING) setBlack(1);
      else if (index > at(S.CITY_ESTABLISHING)) setBlack(0);
      if (hint) {
        hint.textContent = state === S.MAIN_MENU_IDLE ? 'Toque em COMEÇAR na tela do celular.' : '';
        hint.hidden = !hint.textContent;
      }
      if (state === S.FIRST_PERSON_GAMEPLAY) {
        root.hidden = true;
        doc.body.classList.remove('opening');
      }
    },
    tick(state, clock) {
      if (state === S.CITY_ESTABLISHING) setBlack(1 - Math.min(1, clock / 1.8));
      // The hint only appears if the player has not found the button by then.
      if (state === S.MAIN_MENU_IDLE && hint) hint.classList.toggle('show', clock > 10);
    },
    get current() { return current; },
    dispose() { root.hidden = true; doc.body.classList.remove('opening'); }
  };
}
