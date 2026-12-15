import reactions from '../../content/shared/date-reactions.json';
import venues from '../../content/shared/venues.json';
import personas from '../../content/shared/personas.json';
import events from '../../content/shared/events.json';
import dialogue from '../../content/shared/dialogue.json';
import { createDateDirector } from './director.mjs';
import { createConversationMachine } from './conversation-machine.mjs';
import { validateSceneHandoff } from './session-core.mjs';
import { createVenue } from './venue.js';
import { createDateVoice } from './voice.js';
import { DATE_DRAFT_KEY, isParkDate, loadDraftCheckpoint, openParkDateTicket, parkTicketFailureIsFatal } from './park-entry.mjs';
import { UI_LAYER } from '../ui-layout.mjs';

export function createDateCoordinator(THREE, io) {
  const fade = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), new THREE.MeshBasicMaterial({
    color: 0x160f1a, depthTest: false, depthWrite: false, transparent: true, opacity: 0, toneMapped: false, fog: false
  }));
  fade.position.z = -.55;
  fade.renderOrder = UI_LAYER.transition;
  fade.visible = false;
  fade.frustumCulled = false;
  io.camera.add(fade);
  let stage;
  let director;
  let voice;
  let conversation;
  let pending;
  let cut;
  let saved = false;
  let attempt;
  let previousCheckpoint;
  let released = false;
  let park = false;

  function handoff(state) {
    const { schemaVersion, phase, avatarGender, preference, matchId, substance, profileIndex } = state;
    return { schemaVersion, phase, avatarGender, preference, matchId, substance, profileIndex,
      ...(state.candy ? { candy: state.candy } : {}) };
  }

  async function start(state) {
    if (stage || pending || cut) return;
    const payload = handoff(state);
    if (!validateSceneHandoff(payload)) {
      io.show('Não foi possível abrir o encontro. Você pode recomeçar pelo celular.');
      return;
    }
    const operation = Symbol();
    pending = operation;
    try {
      const persona = personas.personas.find(person => person.id === payload.matchId);
      const venue = venues.venues.find(item => item.matchId === payload.matchId);
      if (!persona || !venue) throw new Error('Não há personagem ou salão cadastrado para ' + payload.matchId + '.');
      const key = [payload.matchId, payload.avatarGender, payload.preference, payload.substance];
      attempt = (payload.candy ? [...key, payload.candy] : key).join(':');
      park = isParkDate(payload, venue);
      // A park date is strictly date-scoped: never resume a prior director
      // checkpoint from localStorage, even if the URL/candy matches.
      const checkpoint = loadDraftCheckpoint({ park, attempt });
      let ticket;
      if (park) {
        try { ticket = await openParkDateTicket({ avatarGender: payload.avatarGender }); }
        catch (error) {
          // Keep the offline/debug venue usable when the voice backend is not
          // running; a real HTTP error still fails the date loudly.
          if (parkTicketFailureIsFatal(error)) throw error;
          console.warn('Park entry ticket unavailable; falling back to the lazy voice session.', error.message);
        }
      }
      director = createDateDirector(payload, { sessionId: crypto.randomUUID?.() ?? String(Date.now()),
        seed: checkpoint?.session.eventSeed ?? Math.floor(Math.random() * 0x7fffffff),
        catalog: events.events, persona, dialogue, reactions, checkpoint,
        // The park slice has no quick-time events; they also froze VR.
        qteEnabled: !park,
        // The picnic date sits on a floor cushion and stands up on authored
        // clips (departure-timeline.mjs): a longer departure before `completed`.
        floorSeat: venue.sceneVariant === 'picnic' });
      // One conversation floor, shared by voice (events) and venue (state +
      // spontaneous scheduling). The clock follows the director's date time so
      // spontaneous beats and the thinking timeout track the date, not the wall.
      conversation = createConversationMachine({
        now: () => director.view().time,
        spontaneousGap: () => 7 + Math.random() * 9
      });
      voice = createDateVoice({ handoff: payload, director, observe: () => stage?.observe(), ticket, conversation });
      released = false;
      const ready = await createVenue(THREE, { ...io, venue, persona, voice, conversation, candy: payload.candy, restart, recenter, react: (...args) => director.react(...args) });
      if (pending !== operation) { ready.dispose(); return; }
      saved = false;
      previousCheckpoint = null;
      cut = { time: 0, preview: ready, swap: () => {
        stage = ready;
        io.change(stage);
        recenter();
        // Place actors and presence-dependent props before the first visible frame.
        stage.tick(0, director.view());
        holdForWarmup(stage.group);
      } };
    } catch (error) {
      if (pending === operation) {
        console.error('Primeiro encontro: falha ao preparar o salão.', error);
        const detail = String(error?.message ?? error ?? 'erro desconhecido').slice(0, 140);
        io.show('O salão não abriu (' + detail + '). Confira o console e tente novamente pelo celular.');
      }
    } finally { if (pending === operation) pending = null; }
  }

  function cancelStart() {
    pending = null;
    if (!stage && !park) {
      try { localStorage.removeItem(DATE_DRAFT_KEY); } catch { /* The offer still works without storage. */ }
    }
    if (!stage && cut?.preview) {
      cut.preview.dispose();
      cut = null;
      fade.visible = false;
    }
  }

  function recenter() {
    if (stage) io.seat(stage.player, stage.seatHeight);
  }

  function restart() {
    if (!stage || cut) return;
    if (!released) voice.release();
    released = true;
    if (!park) {
      try { localStorage.removeItem(DATE_DRAFT_KEY); } catch { /* Storage is optional. */ }
    }
    cut = { time: 0, swap: () => {
      stage.dispose();
      stage = null;
      io.change(null);
      io.reset();
      holdForWarmup();
    } };
  }

  // Keep the fade fully black (head tracking continues) until the newly
  // mounted scene's shaders and textures are ready; see venue-warmup.mjs.
  function holdForWarmup(group) {
    const warming = io.warm?.({ fade, stage: group });
    if (!warming) return;
    const entry = cut;
    entry.hold = true;
    entry.time = .30;
    Promise.resolve(warming).catch(() => {}).finally(() => { entry.hold = false; });
  }

  function tick(dt) {
    if (cut) {
      const old = cut.time;
      if (!cut.hold) cut.time += dt;
      if (old < .30 && cut.time >= .30) cut.swap();
      fade.visible = cut.time < .61;
      fade.material.opacity = Math.max(0, Math.min(1, 1 - Math.abs(cut.time - .30) / .30));
      if (!fade.visible) cut = null;
    }
    if (stage && !cut) {
      const voiceState = voice.state();
      director.tick(dt, !voiceState.busy && !stage.isInteracting(), voiceState.awaitingPlayerReply);
      const view = director.view({ consumeRelationshipDelta: true });
      stage.tick(dt, view);
      if (view.qteReactionPending) director.markQteReacted();
      else if (view.wantsInitiative && voice.state().ready && !voice.state().busy && !stage.isInteracting()) {
        director.deferInitiative(10);
        voice.initiate();
      }
      const updated = director.view();
      const key = [updated.session.phase, updated.session.turnSequence, updated.beat?.phase,
        updated.session.activeEventId, updated.session.completedEventIds.length, updated.revision].join(':');
      if (key !== previousCheckpoint) {
        previousCheckpoint = key;
        if (!park) {
          try { localStorage.setItem(DATE_DRAFT_KEY, JSON.stringify({ attempt, snapshot: director.snapshot() })); }
          catch { /* Play continues if local storage is unavailable. */ }
        }
      }
      if (view.session.phase === 'completed' && !saved) {
        saved = true;
        try {
          localStorage.setItem('worst-date-ever-first-date-result-v1', JSON.stringify({
            schemaVersion: 1, outcome: view.result, session: view.session
          }));
        } catch { /* Storage can be unavailable in a private session. */ }
      }
      if (view.session.phase === 'completed' && !released) {
        released = true;
        voice.release();
      }
    }
  }

  // Read-only snapshot of the start/leave state machine for tests and QA drives.
  function debugState() {
    return { stage: Boolean(stage), pending: Boolean(pending), park, released,
      cut: cut ? { kind: cut.preview ? 'enter' : 'leave', time: +cut.time.toFixed(3), hold: Boolean(cut.hold) } : null,
      fade: { visible: fade.visible, opacity: +fade.material.opacity.toFixed(2) } };
  }

  return { start, cancelStart, tick, recenter, restart, debugState, react: (...args) => director?.react(...args), active: () => stage, starting: () => Boolean(pending || cut), voice: () => voice, getView: () => stage && director.view() };
}
