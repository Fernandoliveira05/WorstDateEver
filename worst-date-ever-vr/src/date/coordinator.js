import reactions from '../../content/shared/date-reactions.json';
import venues from '../../content/shared/venues.json';
import personas from '../../content/shared/personas.json';
import events from '../../content/shared/events.json';
import dialogue from '../../content/shared/dialogue.json';
import { createDateDirector } from './director.mjs';
import { weddingPreviewPhrase } from './wedding-variants.mjs';
import { createConversationMachine } from './conversation-machine.mjs';
import { validateSceneHandoff } from './session-core.mjs';
import { createVenue } from './venue.js';
import { EVENT_QTE_LEAD_IN } from './event-causes.mjs';
import { createDateVoice } from './voice.js';
import { DATE_DRAFT_KEY, isParkDate, loadDraftCheckpoint, openParkDateTicket, parkTicketFailureIsFatal } from './park-entry.mjs';
import { UI_LAYER } from '../ui-layout.mjs';
import { createWedding, WEDDING_ENVIRONMENT } from './wedding.js';
import { createRejection, loadRejectionAssets } from './rejection.js';
import { loadWeddingHead } from './wedding-head.mjs';
import { WEDDING_HORSE } from './wedding-horse.mjs';
import { HOLD_LAYER } from './venue-warmup.mjs';

const DATE_RESULT_KEY = 'worst-date-ever-first-date-result-v1';
const LAST_CONVERSATION_KEY = 'worst-date-ever-last-date-conversation-v1';
const SCENE_FADE_SECONDS = .30;
const WEDDING_FADE_SECONDS = 1.4;

export function isDateEnding(stage) {
  return stage?.kind === 'wedding' || stage?.kind === 'rejection';
}

function loadLastConversation() {
  try {
    const saved = JSON.parse(localStorage.getItem(LAST_CONVERSATION_KEY));
    if (personas.personas.some(persona => persona.id === saved?.matchId)) return saved;
    const previous = JSON.parse(localStorage.getItem(DATE_RESULT_KEY))?.session;
    if (previous?.turnSequence > 0 && personas.personas.some(persona => persona.id === previous.matchId))
      return { matchId: previous.matchId };
  } catch { /* Storage is optional. */ }
  return null;
}

export function createDateCoordinator(THREE, io) {
  const fade = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), new THREE.MeshBasicMaterial({
    color: 0x160f1a, depthTest: false, depthWrite: false, transparent: true, opacity: 0, toneMapped: false, fog: false
  }));
  fade.position.z = -.55;
  fade.renderOrder = UI_LAYER.transition;
  fade.visible = false;
  fade.frustumCulled = false;
  fade.layers.enable(HOLD_LAYER);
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
  let paused = false;
  let endingLoad;
  let avatarGender;
  let lastConversation = loadLastConversation();
  let endingRequested = false;
  let endingUnavailable = false;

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
    // Fade to black immediately, before the venue assets load: the loading
    // frames then draw only the fade (cheap, head-tracked) instead of
    // hitching the bedroom behind a visible scene swap.
    const loadingCut = { time: 0, loading: true, preview: null, swap: null, fadeSeconds: SCENE_FADE_SECONDS };
    cut = loadingCut;
    try {
      // Let the fade-to-black start on the next frame before the synchronous
      // director/voice/venue setup runs, so the transition begins smoothly.
      await new Promise(resolve => setTimeout(resolve, 0));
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
          // The park can open without an eager ticket when the voice service
          // or the park-specific route is unavailable.
          if (parkTicketFailureIsFatal(error)) throw error;
          console.warn('Park entry ticket unavailable; falling back to the lazy voice session.', error.message);
        }
      }
      director = createDateDirector(payload, { sessionId: crypto.randomUUID?.() ?? String(Date.now()),
        seed: checkpoint?.session.eventSeed ?? Math.floor(Math.random() * 0x7fffffff),
        catalog: events.events, persona, dialogue, reactions, checkpoint,
        // The park slice has no quick-time events; they also froze VR.
        qteEnabled: !park,
        // The cause plays in the scene first; the slow-motion window opens on contact.
        qteLeadIn: EVENT_QTE_LEAD_IN,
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
      voice = createDateVoice({ handoff: payload, director, observe: () => stage?.observe(), ticket, conversation,
        ordering: !park });
      released = false;
      const ready = await createVenue(THREE, { ...io, venue, persona, voice, conversation, candy: payload.candy, restart, recenter, react: (...args) => director.react(...args) });
      if (pending !== operation) { ready.dispose(); return; }
      saved = false;
      endingLoad = undefined;
      avatarGender = payload.avatarGender;
      endingRequested = endingUnavailable = false;
      previousCheckpoint = null;
      loadingCut.preview = ready;
      loadingCut.swap = () => {
        if (cut !== loadingCut) return;
        loadingCut.loading = false;
        stage = ready;
        io.change(stage);
        recenter();
        // Place actors and presence-dependent props before the first visible frame.
        stage.tick(0, director.view());
        holdForWarmup(stage.group);
      };
      // The venue may have finished while the loading fade was already black.
      if (cut === loadingCut && loadingCut.time >= SCENE_FADE_SECONDS) {
        io.holdLoading?.(false);
        loadingCut.swap();
      }
    } catch (error) {
      if (pending === operation) {
        if (cut === loadingCut) { cut = null; fade.visible = false; io.holdLoading?.(false); }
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
    if (!stage && cut && (cut.loading || cut.preview)) {
      cut.preview?.dispose?.();
      cut = null;
      fade.visible = false;
      fade.material.opacity = 0;
      io.holdLoading?.(false);
    }
  }

  function recenter() {
    if (stage) io.seat(stage.player, stage.seatHeight, stage.facing);
  }

  function restart({ newGame = false } = {}) {
    if (cut && !cut.preview) return;
    if (newGame) {
      try { localStorage.removeItem(DATE_RESULT_KEY); } catch { /* Storage is optional. */ }
    }
    if (!stage) {
      cancelStart();
      clearDraft();
      io.reset(newGame);
      return;
    }
    endingLoad = undefined;
    if (!isDateEnding(stage)) rememberConversation(director.view().session);
    if (!released) voice.release();
    released = true;
    clearDraft();
    returnToBedroom(() => io.reset(newGame));
  }

  function returnToBedroom(afterReturn) {
    cut = { time: 0, swap: () => {
      stage.dispose();
      stage = null;
      io.change(null);
      afterReturn?.();
      holdForWarmup();
    } };
  }

  function clearDraft() {
    try { localStorage.removeItem(DATE_DRAFT_KEY); } catch { /* Storage is optional. */ }
  }

  function setPaused(value) {
    if (paused === value) return;
    paused = value;
    if (!released) voice?.setPaused?.(paused);
    stage?.setPaused?.(paused);
    if (cut) fade.visible = !paused && cut.time < (cut.fadeSeconds ?? SCENE_FADE_SECONDS) * 2 + .01;
  }

  // Keep the fade fully black (head tracking continues) until the newly
  // mounted scene's shaders and textures are ready; see venue-warmup.mjs.
  function holdForWarmup(group) {
    const warming = io.warm?.({ fade, stage: group });
    if (!warming) return;
    const entry = cut;
    entry.hold = true;
    entry.time = entry.fadeSeconds ?? SCENE_FADE_SECONDS;
    Promise.resolve(warming).catch(() => {}).finally(() => { entry.hold = false; });
  }

  function mountEnding(ending) {
    stage = ending;
    io.change(ending);
    ending.activate();
    recenter();
    holdForWarmup(ending.group);
  }

  function rememberConversation({ matchId, turnSequence }) {
    if (!turnSequence || !matchId ||
        (lastConversation?.matchId === matchId && lastConversation.avatarGender === avatarGender)) return;
    lastConversation = { matchId, avatarGender };
    try { localStorage.setItem(LAST_CONVERSATION_KEY, JSON.stringify(lastConversation)); }
    catch { /* The shortcut stays available during this visit. */ }
  }

  async function loadEnding(kind, matchId) {
    if (kind === 'rejection') return loadRejectionAssets(io.load, matchId);
    const [{ scene: environment }, head, horseAsset] = await Promise.all([
      io.load(WEDDING_ENVIRONMENT), loadWeddingHead(THREE, io.load, matchId),
      matchId === 'luiza' ? io.load(WEDDING_HORSE) : undefined
    ]);
    return { environment, head, horse: horseAsset?.scene };
  }

  function buildEnding(kind, assets, matchId, playerGender, view) {
    const options = { ...io, ...assets, matchId, onFinish: view ? restart : returnToBedroom };
    if (kind === 'rejection') return createRejection(THREE, {
      ...options, seed: view?.session.eventSeed,
      detail: view?.result === 'awkward' ? view.finalFeedback : undefined
    });
    return createWedding(THREE, { ...options, avatarGender: playerGender,
      phrase: view?.finalFeedback ?? weddingPreviewPhrase(matchId) });
  }

  async function previewEnding(kind, matchId = lastConversation?.matchId, playerGender = lastConversation?.avatarGender) {
    if (stage || cut || pending || !personas.personas.some(persona => persona.id === matchId)) return;
    const operation = Symbol();
    pending = operation;
    const loadingCut = { time: 0, loading: true, preview: null, swap: null, fadeSeconds: SCENE_FADE_SECONDS };
    cut = loadingCut;
    try {
      await new Promise(resolve => setTimeout(resolve, 0));
      if (pending !== operation) return;
      const assets = await loadEnding(kind, matchId);
      if (pending !== operation) return;
      // Split the tableau construction across tasks while the fade is black.
      await new Promise(resolve => setTimeout(resolve, 0));
      if (pending !== operation) return;
      const ending = await buildEnding(kind, assets, matchId, playerGender);
      if (pending !== operation || cut !== loadingCut) { ending.dispose?.(); return; }
      loadingCut.preview = ending;
      loadingCut.swap = () => {
        if (cut !== loadingCut) return;
        loadingCut.loading = false;
        director = voice = undefined;
        released = true;
        mountEnding(ending);
      };
      if (loadingCut.time >= SCENE_FADE_SECONDS) {
        io.holdLoading?.(false);
        loadingCut.swap();
      }
    } catch (error) {
      if (pending === operation) {
        if (cut === loadingCut) { cut = null; fade.visible = false; fade.material.opacity = 0; io.holdLoading?.(false); }
        console.warn('Ending preview failed to load:', error.message);
        io.show(kind === 'wedding' ? 'Não foi possível abrir a cena do casamento.' :
          'Não foi possível abrir a cena do fora.');
      }
    } finally {
      if (pending === operation) pending = null;
    }
  }

  function startEnding(kind, view) {
    const venue = stage;
    endingRequested = true;
    endingLoad.then(async assets => {
      if (stage !== venue || cut) return;
      if (!assets) {
        endingUnavailable = true;
        return;
      }
      const fadeSeconds = kind === 'wedding' ? WEDDING_FADE_SECONDS : .46;
      const loadingCut = { time: 0, loading: true, preview: null, swap: null, fadeSeconds };
      cut = loadingCut;
      try {
        await new Promise(resolve => setTimeout(resolve, 0));
        if (stage !== venue || cut !== loadingCut) return;
        // Build before disposing the venue, so a bad model can still fall
        // back to its regular result and exit controls.
        const ending = await buildEnding(kind, assets, view.session.matchId, avatarGender, view);
        if (stage !== venue || cut !== loadingCut) { ending.dispose?.(); return; }
        loadingCut.preview = ending;
        loadingCut.swap = () => {
          if (cut !== loadingCut) return;
          loadingCut.loading = false;
          venue.dispose();
          endingLoad = undefined;
          mountEnding(ending);
        };
        if (loadingCut.time >= fadeSeconds) {
          io.holdLoading?.(false);
          loadingCut.swap();
        }
      } catch (error) {
        if (cut === loadingCut) { cut = null; fade.visible = false; fade.material.opacity = 0; io.holdLoading?.(false); }
        console.warn('Date ending unavailable:', error?.message ?? error);
        if (stage === venue) endingUnavailable = true;
      }
    }).catch(error => {
      console.warn('Date ending unavailable:', error.message);
      if (stage === venue) endingUnavailable = true;
    });
  }

  function tick(dt) {
    if (paused) return;
    if (cut && cut.loading) {
      const fadeSeconds = cut.fadeSeconds ?? SCENE_FADE_SECONDS;
      cut.time = Math.min(fadeSeconds, cut.time + dt);
      fade.visible = true;
      const opacity = Math.max(0, 1 - Math.abs(cut.time - fadeSeconds) / fadeSeconds);
      fade.material.opacity = opacity * opacity * (3 - 2 * opacity);
      if (stage && director && !cut.preview) stage.tick(dt, director.view());
      if (cut.time >= fadeSeconds) {
        if (cut.preview) {
          io.holdLoading?.(false);
          cut.swap();
        } else {
          // Fully black while the venue assets build: render only the fade.
          io.holdLoading?.(true);
        }
      }
    } else if (cut) {
      const fadeSeconds = cut.fadeSeconds ?? SCENE_FADE_SECONDS;
      const old = cut.time;
      if (!cut.hold) cut.time += dt;
      if (old < fadeSeconds && cut.time >= fadeSeconds) cut.swap();
      fade.visible = cut.time < fadeSeconds * 2 + .01;
      const opacity = Math.max(0, 1 - Math.abs(cut.time - fadeSeconds) / fadeSeconds);
      fade.material.opacity = cut.fadeSeconds ? opacity * opacity * (3 - 2 * opacity) : opacity;
      if (cut.fadeSeconds && cut.time < fadeSeconds) stage.tick(dt, director.view());
      if (!fade.visible) cut = null;
    }
    if (isDateEnding(stage)) {
      if (!cut) stage.tick(dt);
      return;
    }
    if (stage && !cut) {
      const voiceState = voice.state();
      director.tick(dt, !voiceState.busy && !stage.isInteracting(), voiceState.awaitingPlayerReply,
        stage.speechSettled);
      const view = director.view({ consumeRelationshipDelta: true });
      rememberConversation(view.session);
      const kind = view.result === 'good' ? 'wedding' : 'rejection';
      if (view.result && !endingLoad)
        endingLoad = loadEnding(kind, view.session.matchId).catch(error => {
          console.warn('Date ending failed to load:', error.message);
          return null;
        });
      stage.tick(dt, { ...view, showResultSummary: endingUnavailable });
      if (view.qteReactionPending) director.markQteReacted();
      else if (view.wantsInitiative && !stage.isInteracting() && voice.initiate()) {
        director.deferInitiative(10);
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
          localStorage.setItem(DATE_RESULT_KEY, JSON.stringify({
            schemaVersion: 1, outcome: view.result, session: view.session
          }));
        } catch { /* Storage can be unavailable in a private session. */ }
      }
      if (view.session.phase === 'completed' && !released) {
        released = true;
        voice.release();
      }
      if (view.session.phase === 'completed' && view.result && !endingRequested)
        startEnding(kind, view);
    }
  }

  // Read-only snapshot of the start/leave state machine for tests and QA drives.
  function debugState() {
    return { stage: Boolean(stage), wedding: stage?.kind === 'wedding', pending: Boolean(pending), park, released,
      cut: cut ? { kind: cut.preview || cut.loading ? 'enter' : 'leave', time: +cut.time.toFixed(3),
        hold: Boolean(cut.hold), loading: Boolean(cut.loading) } : null,
      fade: { visible: fade.visible, opacity: +fade.material.opacity.toFixed(2) } };
  }

  return { start, cancelStart, tick, recenter, restart, setPaused, debugState,
    previewWedding: (id, gender) => previewEnding('wedding', id, gender),
    previewRejection: id => previewEnding('rejection', id),
    lastWeddingPartner: () => lastConversation?.matchId,
    react: (...args) => director?.react(...args), active: () => stage,
    starting: () => Boolean(pending || cut), voice: () => voice, getView: () => stage && director?.view() };
}
