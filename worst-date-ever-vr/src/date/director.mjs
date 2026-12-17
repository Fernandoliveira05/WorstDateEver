import { candyById, candyChoiceId, candyMoment, candyReply } from '../candies.mjs';
import { advanceDatePhase, applyApprovedDelta, authoredConversationDelta, createDateSession,
  normalizePlayerSpeech } from './session-core.mjs';
import { DEFAULT_EVENT_CONFIG, evaluateEventOpportunity, nextEventCheck, resolveEvent, seededRandom } from './event-core.mjs';
import { eventFeedback } from './event-feedback.mjs';
import { qteConfig, qteWorldDelta, qteWorldSpeed } from './qte.mjs';
import { FRIEND_VISIT } from './event-visitor.mjs';
import { actionById, amplifyPhysicalDelta, physicalLine, physicalSocialResult, physicalSummary } from './physical-interactions.mjs';
import { isPersonaGesture } from './date-actions.mjs';
import { compactImpact, describeImpact } from './impact-event.mjs';
import { departurePlan } from './departure-timeline.mjs';
import { guardFarewell, isSpokenBoundary } from './conversation-replies.mjs';
import menuCatalog from '../../content/shared/menu-items.json' with { type: 'json' };
import { DATE_DURATION_SECONDS, REQUIRED_OBJECTIVES, applyObjectiveState, completeObjectives, createObjectiveState, dateStage,
  objectiveProgress, personalDiscovery, planObjectivesFromSpeech, restoreObjectives } from './objectives.mjs';

const dimensions = ['interest', 'awkwardness', 'patience', 'safety'];
const RESPONSE_HOLD = 5.5;
const EVENT_RESOLUTION_HOLD = 2.5;
const REQUIRED_INTEREST = 70;
const SUCCESS_FAREWELLS = {
  caio: 'Quer saber? Amei você. Quando eu te vejo de novo?',
  rafa: 'Tá, vou falar logo. Amei você! Bora repetir?',
  bia: 'Ai, amei você! Já quero nosso próximo encontro.',
  luiza: 'Amei você, viu? No próximo encontro cê conhece o Jorge.'
};
const arrival = [
  [1, 'DATE_ENTERS'], [5, 'DATE_REACHES_TABLE'], [6.5, 'DATE_STARTS_SITTING'], [7.4, 'DATE_SEATED']
];

export function dateOutcome({ interest, awkwardness, patience, safety }, objectivesCompleted = 0) {
  if (objectivesCompleted >= REQUIRED_OBJECTIVES && interest >= REQUIRED_INTEREST) return 'good';
  if (interest <= 38 || awkwardness >= 48 || patience < 40 || safety < 60) return 'disaster';
  return 'awkward';
}

const GOOD_ENDINGS = [
  'Vocês ficaram juntos pelo resto da vida. Ainda discutem sobre quem pediu a sobremesa.',
  'Vocês namoraram por dez anos, até ela descobrir que você conversava com o jardineiro. O jardineiro era você.',
  'Dois anos juntos. O término veio quando ela descobriu seu vício em vídeos de unha do pé.',
  'Vocês se casaram numa terça-feira porque era o único dia livre no salão.',
  'Duraram para sempre. “Para sempre” foram 47 anos e uma reforma de cozinha.',
  'Ela disse sim. Você também. O padre perguntou de novo porque vocês estavam distraídos olhando o cardápio.',
  'Vocês abriram uma pousada romântica. Os hóspedes reclamavam mais do café que do romance.',
  'O amor venceu. O grupo da família dela levou mais seis meses para aprovar você.',
  'Ficaram juntos até os 90. A última briga foi sobre a senha do streaming.',
  'Vocês adotaram um cachorro que gostava mais do entregador. Mesmo assim, deu certo.',
  'Ela te amou por toda a vida. E implicou com sua playlist por quase toda ela.',
  'Um encontro perfeito, um pedido de casamento e uma sogra que ainda chama você pelo nome do ex.'
];
const BAD_ENDINGS = [
  'Vocês terminaram antes da sobremesa. O garçom perguntou se queria embalar o romance.',
  'Ela foi embora e virou crítica gastronômica. Deu uma estrela para o encontro e duas para o pão.',
  'Duraram onze dias. No décimo segundo, ela viu seu histórico de buscas por “como parecer normal”.',
  'O namoro acabou quando você chamou a mãe dela de “senhora do Uber”. Ela era a mãe dela.',
  'Ela terminou por mensagem. Você respondeu “quem é?”. Era o contato salvo como Date.',
  'Vocês ficaram juntos seis meses, até ela conhecer seu podcast sobre pombos de estacionamento.',
  'Foi um desastre tão grande que o restaurante ofereceu terapia ao garçom.',
  'Ela casou com outra pessoa. Você ainda tem o guardanapo com o número do pedido.',
  'O romance acabou quando você disse “eu também” para “eu te amo”. Ela tinha dito “eu te odeio”.',
  'Vocês tentaram de novo. O segundo encontro foi pior e entrou para o livro dos recordes local.',
  'Ela bloqueou você em tudo, inclusive no aplicativo de fidelidade do restaurante.',
  'O encontro terminou cedo. A sobremesa ficou e foi a relação mais duradoura da noite.'
];

function dateEndingLine(seed, outcome) {
  const pool = outcome === 'good' ? GOOD_ENDINGS : BAD_ENDINGS;
  let value = (seed ^ 0x45d9f3b) >>> 0;
  value = Math.imul(value ^ (value >>> 16), 0x45d9f3b) >>> 0;
  return pool[value % pool.length];
}

export function createDateDirector(handoff, { sessionId, seed, catalog, persona, dialogue, reactions = [], checkpoint,
  eventConfig: eventOverrides = {}, qteEnabled = true, floorSeat = false, qteLeadIn = {} }) {
  let session = createDateSession(handoff, sessionId, seed);
  const eventRandomSource = seededRandom(seed ^ 0x6d2b79f5);
  let eventRolls = 0;
  const eventRand = () => { eventRolls++; return eventRandomSource(); };
  const eventConfig = { ...DEFAULT_EVENT_CONFIG, ...eventOverrides };
  const farewellCaption = SUCCESS_FAREWELLS[persona.id];
  const conversation = dialogue.conversations?.find(item => item.id === persona.id);
  const presentationFor = id => dialogue.beats.find(item => item.id === id && item.personaId === persona.id) ??
    dialogue.beats.find(item => item.id === id && !item.personaId);
  let time = 0;
  let nextBeat = nextEventCheck(eventRand, eventConfig, true);
  let lastEventAt = -Infinity;
  let suggestedEventId;
  let conversationReadyAt = 0;
  let nextInitiativeAt = 22;
  let arrivalCursor = 0;
  let beat;
  let result;
  let caption = 'Seu encontro já vem.';
  let gesture = 'none';
  let summary = '';
  let endingAt = 0;
  let successStep = null;
  let departureAt = null;
  // How the date leaves (departure-timeline.mjs): the park's cushion date
  // (`floorSeat`) stands up on the authored clips, longer than the 0.7 s seat
  // blend, so the `completed` deadline waits for him to walk off.
  let departure = departurePlan({ floorSeat });
  let finalFeedback = '';
  let talkTurns = 0;
  const authoredTurns = new Set();
  let memorable = null;
  let candyConversation = false;
  let boundaryStreak = 0;
  let lastIntent = 'smalltalk';
  let lastEmotion = 'neutral';
  let reaction;
  // An authored reaction sequence (the park dog-poop event for caio): game
  // state owns every line and its timing; the LLM never drives it.
  let sequence = null;
  let speechRef;
  let revision = 0;
  let qteRemaining = 0;
  let qteRecovery = 0;
  let lastQteReacted = null;
  let worldDelta = 0;
  let pendingRelationshipDelta = null;
  let objectives = createObjectiveState(seed);
  const actions = [];
  const orders = [];
  const impacts = [];
  const appliedRemoteTurns = new Map();
  if (checkpoint) {
    const saved = checkpoint.session;
    const event = catalog.find(definition => definition.id === checkpoint.beatId);
    const validPhase = ['waiting','arriving','greeting','seating','dialogue','ending','completed'].includes(saved?.phase);
    if (validPhase && saved.matchId === session.matchId && saved.venueId === session.venueId &&
      saved.schemaVersion === 1 && saved.eventSeed === seed &&
      (saved.candy ?? null) === (session.candy ?? null) &&
      Number.isFinite(checkpoint.time) && checkpoint.time >= 0 && checkpoint.time < 86400 &&
      Array.isArray(saved.completedEventIds) && saved.completedEventIds.length <= catalog.length &&
      saved.completedEventIds.every(id => catalog.some(definition => definition.id === id)) &&
      Number.isInteger(saved.turnSequence) && saved.turnSequence >= 0 &&
      dimensions.every(key => Number.isInteger(saved.relationship?.[key]) && saved.relationship[key] >= 0 && saved.relationship[key] <= 100) &&
      Array.isArray(checkpoint.actions) && checkpoint.actions.length <= 64 &&
      Number.isInteger(checkpoint.talkTurns) && checkpoint.talkTurns >= 0) {
      session = saved;
      objectives = restoreObjectives(seed, saved.objectives);
      time = checkpoint.time;
      arrivalCursor = arrival.filter(([at]) => at <= time).length;
      nextBeat = Number.isFinite(checkpoint.nextBeat) ? checkpoint.nextBeat : time;
      lastEventAt = Number.isFinite(checkpoint.lastEventAt) ? checkpoint.lastEventAt : -Infinity;
      suggestedEventId = typeof checkpoint.suggestedEventId === 'string' ? checkpoint.suggestedEventId : undefined;
      while (eventRolls < (Number.isInteger(checkpoint.eventRolls) ? checkpoint.eventRolls : 1)) eventRand();
      conversationReadyAt = Number.isFinite(checkpoint.conversationReadyAt) ? checkpoint.conversationReadyAt : time;
      nextInitiativeAt = Number.isFinite(checkpoint.nextInitiativeAt) ? checkpoint.nextInitiativeAt : time + 20;
      endingAt = Number.isFinite(checkpoint.endingAt) ? checkpoint.endingAt : time;
      result = checkpoint.result;
      if (result === 'good' && dateOutcome(session.relationship, objectiveProgress(objectives)) !== 'good') {
        session = { ...session, phase: 'dialogue', arrivalState: 'seated' };
        result = undefined;
      }
      if (saved.phase === 'ending' && result === 'good' && ['reply', 'farewell'].includes(checkpoint.successStep))
        successStep = checkpoint.successStep;

      departureAt = Number.isFinite(checkpoint.departureAt) ? checkpoint.departureAt :
        result === 'disaster' && saved.phase === 'ending' ? time + .7 : null;
      finalFeedback = typeof checkpoint.finalFeedback === 'string' ? checkpoint.finalFeedback.slice(0, 180) : '';
      caption = checkpoint.result === 'good' && !result ? '' : typeof checkpoint.caption === 'string' ? checkpoint.caption.slice(0,500) : caption;
      gesture = isPersonaGesture(persona, checkpoint.gesture) ? checkpoint.gesture : gesture;
      talkTurns = checkpoint.talkTurns;
      for (const key of (Array.isArray(checkpoint.authoredTurns) ? checkpoint.authoredTurns : [])) authoredTurns.add(key);
      boundaryStreak = Number.isInteger(checkpoint.boundaryStreak) ? Math.max(0, Math.min(3, checkpoint.boundaryStreak)) : 0;
      lastIntent = typeof checkpoint.lastIntent === 'string' ? checkpoint.lastIntent : lastIntent;
      lastEmotion = typeof checkpoint.lastEmotion === 'string' ? checkpoint.lastEmotion : lastEmotion;
      summary = typeof checkpoint.summary === 'string' ? checkpoint.summary.slice(0,500) : '';
      actions.push(...checkpoint.actions);
      if (Array.isArray(checkpoint.appliedRemoteTurns)) {
        for (const entry of checkpoint.appliedRemoteTurns) {
          if (typeof entry?.[0] === 'string' && Number.isSafeInteger(entry[1]) && entry[1] > 0)
            appliedRemoteTurns.set(entry[0], entry[1]);
        }
      }
      memorable = typeof checkpoint.memorable === 'string' ? checkpoint.memorable.slice(0, 160) : null;
      candyConversation = Boolean(checkpoint.candyConversation);
      if (Array.isArray(checkpoint.orders)) orders.push(...checkpoint.orders.filter(order =>
        menuCatalog.venues[session.venueId]?.some(item => item.id === order.id)).slice(-8));
      if (event) beat = { definition: event, presentation: presentationFor(event.id),
        phase: checkpoint.beatPhase, at: checkpoint.beatAt, resolvedAt: checkpoint.resolvedAt,
        choiceId: checkpoint.beatChoiceId,
        closesAt: checkpoint.closesAt ?? checkpoint.beatAt + 25,
        cooldownUntil: checkpoint.cooldownUntil ?? checkpoint.resolvedAt + EVENT_RESOLUTION_HOLD + 2 };
      qteRemaining = qteEnabled && beat?.phase === 'qte' ? Math.max(0, Math.min(qteConfig(event?.id)?.duration ?? 0,
        Number.isFinite(checkpoint.qteRemaining) ? checkpoint.qteRemaining : 0)) : 0;
      qteRecovery = Number.isFinite(checkpoint.qteRecovery) ?
        Math.max(0, Math.min(qteConfig(event?.id)?.recovery ?? 0, checkpoint.qteRecovery)) : 0;
      lastQteReacted = typeof checkpoint.lastQteReacted === 'string' ? checkpoint.lastQteReacted : null;
    }
  }

  function applyDelta(delta) {
    const before = session.relationship;
    session = applyApprovedDelta(session, delta);
    recordRelationshipChange(before, session.relationship);
    return session;
  }

  function recordRelationshipChange(before, after) {
    pendingRelationshipDelta = Object.fromEntries(dimensions.map(key => [
      key, (pendingRelationshipDelta?.[key] ?? 0) + after[key] - before[key]
    ]));
  }

  function eventObjectives(eventId, choiceId) {
    if ((eventId === 'water_spill' && ['help', 'protect'].includes(choiceId)) ||
        (eventId === 'bathroom_mishap' && choiceId === 'help'))
      objectives = completeObjectives(objectives, ['kindness']);
    if (eventId === 'loud_guest' && eventFeedback(eventId, choiceId, persona.id)?.gesture === 'laugh')
      objectives = completeObjectives(objectives, ['laugh']);
  }

  function leaveDate(line, delay = 1.4, preserveSpeech = false, { disgust = false } = {}) {
    result = 'disaster';
    caption = line;
    finalFeedback = line.trim().slice(0, 180) || 'O encontro terminou antes da hora.';
    if (!preserveSpeech) speechRef = null;
    gesture = 'look_away';
    beat = undefined;
    session = advanceDatePhase({ ...session, activeEventId: null }, 'DATE_FINISHES');
    departure = departurePlan({ floorSeat, disgust });
    departureAt = time + delay;
    endingAt = departureAt + departure.endingDelay;
  }

  /** Step an authored reaction sequence on the director clock. */
  function advanceSequence() {
    if (!sequence) return;
    while (sequence.index + 1 < sequence.steps.length &&
      time >= sequence.start + sequence.steps[sequence.index + 1].at) {
      const step = sequence.steps[++sequence.index];
      caption = step.line;
      gesture = step.gesture;
      speechRef = null;
      revision++;
    }
  }

  function sequenceView() {
    if (!sequence) return null;
    const step = sequence.steps[sequence.index];
    const firstDisgust = sequence.steps.find(item => item.gesture === 'disgust');
    return { id: sequence.id, index: sequence.index, count: sequence.steps.length, startedAt: sequence.start,
      stepAt: sequence.start + step.at, gesture: step.gesture, line: step.line,
      disgustAt: firstDisgust ? sequence.start + firstDisgust.at : null,
      done: sequence.index === sequence.steps.length - 1 };
  }

  function finishDate() {
    const completed = objectiveProgress(objectives);
    const outcome = dateOutcome(session.relationship, completed);
    if (outcome === 'good') {
      beginSuccess();
      return;
    }
    result = outcome;
    finalFeedback = outcome === 'awkward' ? dialogue.outcomes.find(ending => ending.id === outcome).line : dateEndingLine(seed, outcome);
    caption = 'O encontro acabou.';
    if (memorable) {
      caption += ' Ainda vou lembrar ' + memorable + '.';
      finalFeedback = (finalFeedback + ' Ainda vou lembrar ' + memorable + '.').slice(0, 180);
    }
    if (outcome === 'awkward')
      finalFeedback = completed < REQUIRED_OBJECTIVES ?
        `Vocês concluíram ${completed} de ${REQUIRED_OBJECTIVES} objetivos necessários para um bom encontro.` :
        `O interesse chegou a ${session.relationship.interest}%. Era preciso atingir ${REQUIRED_INTEREST}%.`;
    speechRef = null;
    gesture = 'look_away';
    beat = undefined;
    session = advanceDatePhase({ ...session, activeEventId: null }, 'DATE_FINISHES');
    departure = departurePlan({ floorSeat });
    departureAt = time + 1.25;
    endingAt = departureAt + departure.endingDelay;
  }

  function beginSuccess() {
    if (dateOutcome(session.relationship, objectiveProgress(objectives)) !== 'good') return false;
    result = 'good';
    finalFeedback = dateEndingLine(seed, result);
    if (memorable) finalFeedback = (finalFeedback + ' Ainda vou lembrar ' + memorable + '.').slice(0, 180);
    beat = undefined;
    session = advanceDatePhase({ ...session, activeEventId: null }, 'DATE_FINISHES');
    successStep = 'reply';
    endingAt = time + Math.min(RESPONSE_HOLD, Math.max(.35, caption.length / 19));
    return true;
  }

  // A quick-time event may carry a world-time lead-in: the cause (a waiter
  // walking up to the table, a passer-by) plays out at normal speed in the
  // scene, and the slow-motion reaction window opens when it makes contact.
  // Nothing about the event is signalled before that moment.
  function newBeat(definition, presentation, qte) {
    const lead = qte ? Math.max(0, Number(qteLeadIn[definition.id]) || 0) : 0;
    return { definition, presentation, phase: qte && !lead ? 'qte' : 'announce', at: time,
      ...(lead ? { qteAt: time + lead } : {}) };
  }

  function tick(seconds, allowBeat = true, awaitingPlayerReply = false, speechSettled = () => true) {
    if (beat?.phase === 'qte') {
      const activeSeconds = Math.min(seconds, qteRemaining);
      worldDelta = qteWorldDelta(beat, 0, activeSeconds);
      time += worldDelta;
      qteRemaining = Math.max(0, qteRemaining - activeSeconds);
      if (qteRemaining === 0) choose('ignore');
      const remainingSeconds = seconds - activeSeconds;
      if (remainingSeconds > 0) {
        const recoveryDelta = qteWorldDelta(beat, qteRecovery, remainingSeconds);
        worldDelta += recoveryDelta;
        time += recoveryDelta;
        qteRecovery = Math.max(0, qteRecovery - remainingSeconds);
      }
    } else {
      worldDelta = qteWorldDelta(beat, qteRecovery, seconds);
      time += worldDelta;
      qteRecovery = Math.max(0, qteRecovery - seconds);
    }
    while (arrivalCursor < arrival.length && time >= arrival[arrivalCursor][0]) {
      session = advanceDatePhase(session, arrival[arrivalCursor++][1]);
      if (session.phase === 'greeting') {
        speechRef = null;
        caption = persona.openingLine;
        gesture = 'wave';
      }
    }
    advanceSequence();
    if (session.phase === 'ending' && time >= endingAt && (!successStep || speechSettled(view()))) {
      if (successStep === 'reply') {
        caption = farewellCaption;
        speechRef = null;
        gesture = 'nod';
        lastEmotion = 'warm';
        successStep = 'farewell';
        endingAt = time + 2.8;
        revision++;
      } else session = advanceDatePhase(session, 'END_COMPLETE');
    }
    if (session.phase !== 'dialogue') return;
    if (!beat && beginSuccess()) return;
    if (time >= DATE_DURATION_SECONDS) {
      if (!awaitingPlayerReply) finishDate();
      return;
    }

    if (beat?.phase === 'announce' && beat.qteAt != null) {
      if (time >= beat.qteAt) {
        beat.phase = 'qte';
        qteRemaining = qteConfig(beat.definition.id)?.duration ?? 0;
        qteRecovery = 0;
        delete beat.qteAt;
      }
    } else if (beat?.phase === 'announce' && time >= beat.at + 1.2) beat.phase = 'animate';
    if (beat?.phase === 'animate' && beat.definition.passive && time >= beat.at + 3.2) {
      // Passive events (dog poop) offer the player nothing to say: once the
      // event has played the date reacts on their own and it resolves.
      choose(beat.definition.choices[0].id, { passive: true });
    }
    if (beat?.phase === 'animate' && time >= beat.at +
      (beat.definition.id === 'awkward_friend' ? FRIEND_VISIT.decisionSeconds : 3.2)) {
      beat.phase = 'choice_window';
      // Brief reaction window: the date continues, but the player must choose
      // how to react (including the authored ignore/no-action consequence).
      beat.closesAt = time + (beat.definition.choiceWindowSeconds ?? (beat.definition.category === 'major' ? 18 : 15));
    }
    if (beat?.phase === 'choice_window') {
      if (!allowBeat) beat.closesAt += seconds;
      else if (time >= beat.closesAt) {
        const noAction = beat.definition.physicalOnly
          ? beat.definition.choices.find(choice => choice.id === 'escaped') ?? beat.definition.choices.at(-1)
          : beat.definition.choices.find(choice => choice.id === 'ignore') ??
            beat.definition.choices.find(choice => choice.id === 'continue') ?? beat.definition.choices.at(-1);
        choose(noAction.id);
      }
    }
    if (beat?.phase === 'resolve' && time >= beat.resolvedAt + EVENT_RESOLUTION_HOLD) beat.phase = 'cooldown';
    if (beat?.phase === 'cooldown' && time >= beat.cooldownUntil) beat = undefined;
    if (beat || time < nextBeat || talkTurns < 1 || time < conversationReadyAt || !allowBeat) return;
    nextBeat = time + nextEventCheck(eventRand, eventConfig);
    const definition = evaluateEventOpportunity({ catalog, venueId: session.venueId, personaId: session.matchId,
      completed: session.completedEventIds, phase: session.phase, time, talkTurns,
      relationship: session.relationship, recentActions: actions, lastEventAt, suggestedEventId,
      rand: eventRand, config: eventConfig });
    if (!definition) return;
    const presentation = presentationFor(definition.id);
    // Quick-time events are off for the park slice: they froze the game in VR
    // and the slice does not want them. The event still announces and resolves.
    const qte = qteEnabled ? qteConfig(definition.id) : null;
    beat = newBeat(definition, presentation, qte);
    qteRemaining = qte?.duration ?? 0;
    qteRecovery = 0;
    session = { ...session, activeEventId: definition.id };
    speechRef = null;
    gesture = 'look_away';
    if (definition.id === 'awkward_friend' && presentation?.line) caption = presentation.line;
  }

  /**
   * Open one authored event beat immediately, by id, without waiting for the
   * scheduler. Used by deterministic QA hooks; scheduled events keep their
   * own gates and cadence.
   */
  function openBeat(eventId) {
    if (session.phase !== 'dialogue' || time >= DATE_DURATION_SECONDS) return false;
    if (beat && beat.phase !== 'cooldown') return false;
    const definition = catalog.find(item => item.id === eventId);
    if (!definition || session.completedEventIds.includes(definition.id)) return false;
    if (!definition.venueIds.includes(session.venueId)) return false;
    if (definition.personaIds?.length && !definition.personaIds.includes(session.matchId)) return false;
    const presentation = presentationFor(definition.id);
    const qte = qteEnabled ? qteConfig(definition.id) : null;
    beat = newBeat(definition, presentation, qte);
    qteRemaining = qte?.duration ?? 0;
    qteRecovery = 0;
    session = { ...session, activeEventId: definition.id };
    speechRef = null;
    gesture = 'look_away';
    if (definition.id === 'awkward_friend' && presentation?.line) caption = presentation.line;
    revision++;
    return true;
  }

  function choose(id, { passive = false } = {}) {
    if (session.phase !== 'dialogue' || time >= DATE_DURATION_SECONDS) return false;
    if (id === 'middle_finger') return react(id);
    if (beat && ['qte', 'animate', 'choice_window'].includes(beat.phase) &&
      (passive || !beat.definition.passive) &&
      (beat.definition.id !== 'awkward_friend' || beat.phase === 'choice_window') &&
      beat.definition.choices.some(choice => choice.id === id)) {
      const resolved = resolveEvent(session, beat.definition, id);
      session = resolved.session;
      eventObjectives(beat.definition.id, id);
      summary = resolved.contextSummary;
      const response = eventFeedback(beat.definition.id, id, persona.id);
      if (response) {
        caption = response.line;
        gesture = response.gesture;
      }
      if (actions.length < 64) actions.push({ eventId: beat.definition.id, choiceId: id });
      beat.phase = 'resolve';
      beat.choiceId = id;
      beat.resolvedAt = time;
      beat.cooldownUntil = time + EVENT_RESOLUTION_HOLD + 2;
      if (qteEnabled && qteConfig(beat.definition.id)) {
        qteRemaining = 0;
        qteRecovery = qteConfig(beat.definition.id).recovery;
      }
      lastEventAt = time;
      nextBeat = Math.max(nextBeat, time + beat.definition.cooldownSeconds);
      suggestedEventId = undefined;
      speechRef = null;
      return true;
    }
    if (beat && beat.phase !== 'cooldown') return false;
    if (id === 'finish' && time >= conversationReadyAt) {
      finishDate();
      return true;
    }
    if (time < conversationReadyAt) return false;
    const extra = id === candyChoiceId && !candyConversation ? candyReply(session.candy, persona.id, session.relationship) : null;
    const choice = dialogue.choices.find(choice => choice.id === id);
    const turn = conversation?.turns[Math.min(talkTurns, conversation.turns.length - 1)];
    const option = turn?.options.find(item => item.id === id);
    if (!extra && (!choice || !option)) return false;
    const captionKey = extra?.line ?? option.reply;
    const delta = extra?.delta ?? authoredConversationDelta(dialogue.choices, choice, actions, conversation.turns.length);
    applyDelta(delta);
    session = { ...session, turnSequence: session.turnSequence + 1 };
    if (extra) {
      candyConversation = true;
      const name = candyById(session.candy).name;
      if (session.candy !== 'tamarindo' || extra.gesture === 'laugh')
        memorable = candyMoment(session.candy, candyById(session.candy).choice, extra.line) ?? ('um assunto que ' + name + ' trouxe à mesa');
    }
    if (!authoredTurns.has(captionKey)) {
      authoredTurns.add(captionKey);
    }
    if (!extra && id === 'honest' && delta.interest > 0)
      objectives = completeObjectives(objectives, ['self']);
    talkTurns++;
    if (session.relationship.interest <= 0 || session.relationship.awkwardness >= 100 ||
      session.relationship.patience <= 0 || session.relationship.safety <= 0) {
      leaveDate('Acho melhor encerrar por aqui. Este encontro chegou ao limite.', 1.25);
      return true;
    }
    boundaryStreak = 0;
    lastIntent = 'smalltalk';
    lastEmotion = 'neutral';
    if (actions.length < 64) actions.push({ eventId: '', choiceId: id });
    speechRef = null;
    caption = extra?.line ?? option.reply;
    gesture = extra?.gesture ?? choice.gesture;
    conversationReadyAt = time + RESPONSE_HOLD;
    nextInitiativeAt = conversationReadyAt + 18 + eventRand() * 14;
    return true;
  }

  function react(id, speed = 0, direction = 0, impact = null) {
    if (session.phase !== 'dialogue' || time >= DATE_DURATION_SECONDS ||
        reaction && time - reaction.at < .65) return false;
    // A thrown or carried dog poop is a gross-out, not a fight: whatever the
    // impact class the physics layer passed in, it uses the disgust reaction
    // and always ends the date.
    const poop = impact?.objectKind === 'poop';
    const reactionId = poop ? 'impact_poop' : id;
    const item = reactions.find(entry => entry.id === reactionId);
    if (!item) return false;
    const delta = Object.fromEntries(dimensions.map((key, index) => [key, item.delta[index]]));
    applyDelta(delta);
    if (actions.length < 64) actions.push({ eventId: '', choiceId: reactionId });
    // The impact carries the actor-local side, region and the striking object
    // so the caption and the server log can name what actually happened.
    reaction = { id: reactionId, speed, direction, at: time,
      ...(impact ? { region: impact.region, object: impact.objectKind, source: impact.source,
        severity: impact.severity } : {}) };
    revision++;
    speechRef = null;
    caption = item.line;
    gesture = item.gesture;
    summary = impact ? describeImpact(impact) : item.context;
    if (impact) {
      impacts.push(compactImpact(impact));
      if (impacts.length > 24) impacts.shift();
    }
    conversationReadyAt = time + RESPONSE_HOLD;
    nextInitiativeAt = conversationReadyAt + 18 + eventRand() * 14;
    const authored = poop ? item.sequences?.[persona.id] : null;
    if (authored?.steps?.length) {
      // Shock -> disgust + insult -> complaint -> "Eu vou embora." -> leaves.
      // The date is already over (phase `ending`, so no player turn or LLM
      // reply can cut in); departure waits for the last line.
      const steps = authored.steps;
      sequence = { id: reactionId, steps, start: time, index: 0 };
      leaveDate(steps[0].line, steps.at(-1).at + (authored.departAfterS ?? 1.5), false,
        { disgust: steps.some(step => step.gesture === 'disgust') });
      finalFeedback = String(authored.ending ?? item.line).slice(0, 180);
      gesture = steps[0].gesture;
      if (authored.summary) summary = (summary ? summary + ' ' : '') + authored.summary;
    } else if (poop) {
      // Disgust: the clip recoil + the face, the line, then the departure.
      leaveDate(item.line, 1.5, false, { disgust: item.gesture === 'disgust' });
      gesture = item.gesture; // leaveDate() set look_away; keep the disgust clip
    } else if (session.relationship.safety <= 40) {
      leaveDate('Chega. Eu vou embora.', 1.15);
    }
    return true;
  }

  function physical(actionId, mechanical) {
    if (session.phase !== 'dialogue' || time >= DATE_DURATION_SECONDS || beat && !['cooldown'].includes(beat.phase) ||
      !actionById(actionId) || !['complete', 'success', 'partial', 'failure'].includes(mechanical) ||
      actions.length >= 64) return null;
    const repeats = actions.filter(item => item.eventId === 'physical' && item.choiceId.startsWith(actionId + ':')).length;
    const social = physicalSocialResult(persona.id, actionId, mechanical, session.relationship, repeats);
    social.delta = amplifyPhysicalDelta(social);
    applyDelta(social.delta);
    if (social.outcome === 'success' && ['accept', 'enthusiastic'].includes(social.response)) {
      if (actionId === 'toast') objectives = completeObjectives(objectives, ['ritual']);
      if (actionId === 'offer_food') objectives = completeObjectives(objectives, ['kindness']);
      if (actionId === 'dance') objectives = completeObjectives(objectives, ['dance']);
      if (social.response === 'enthusiastic')
        objectives = completeObjectives(objectives, ['laugh']);
    }
    actions.push({ eventId: 'physical', choiceId: actionId + ':' + mechanical + ':' + social.response });
    caption = physicalLine(persona.id, actionId, social.outcome, repeats);
    speechRef = null;
    summary = physicalSummary(actionId, mechanical, social.response, repeats, persona.id);
    gesture = social.response === 'enthusiastic' ? 'laugh' : social.response === 'refuse' ? 'look_away' :
      social.response === 'awkward' ? 'shrug' : 'nod';
    lastEmotion = social.response === 'enthusiastic' ? 'warm' : social.response === 'refuse' ? 'annoyed' :
      social.response === 'awkward' ? 'awkward' : 'neutral';
    revision++;
    nextInitiativeAt = time + 25;
    beginSuccess();
    return { actionId, mechanical, ...social, repeats, summary };
  }

  function acceptOrder(turn, itemId, reference) {
    if (session.phase !== 'dialogue' || turn !== session.turnSequence ||
        orders.some(order => (order.reference ?? order.turn) === (reference ?? turn)))
      return false;
    if (!menuCatalog.venues[session.venueId]?.some(item => item.id === itemId)) return false;
    orders.push({ id: itemId, turn, reference, at: time });
    revision++;
    return true;
  }

  function remote(turn, reply, playerSaid) {
    if (session.phase !== 'dialogue' ||
      turn !== session.turnSequence || typeof reply?.text !== 'string' ||
      time < conversationReadyAt || !isPersonaGesture(persona, reply.gesture)) return false;
    const isRemote = reply.sessionId !== undefined || reply.turnId !== undefined;
    if (isRemote && (typeof reply.sessionId !== 'string' || !reply.sessionId ||
      !Number.isSafeInteger(reply.turnId) || reply.turnId <= (appliedRemoteTurns.get(reply.sessionId) ?? 0)))
      return false;
    if (reply.personaId !== undefined && reply.personaId !== persona.id) return false;
    const replacement = playerSaid === undefined ? null : guardFarewell(reply, { playerSaid, delta: reply.relationshipDelta,
      boundaryStreak, personaId: persona.id, recentLines: [caption] });
    if (replacement) reply = { ...reply, ...replacement, ttsRef: null, objectiveIds: [] };
    const discovery = !isRemote && !reply.eventActionId && !reply.orderItemId && (!beat || beat.phase === 'cooldown') ?
      personalDiscovery(persona, playerSaid) : null;
    const line = discovery?.text ?? reply.text.trim().slice(0, 500);
    if (!line) return false;
    let resolved, updated;
    try {
      if (reply.eventActionId && beat && ['qte', 'choice_window'].includes(beat.phase) &&
        beat.definition.choices.some(choice => choice.id === reply.eventActionId))
        resolved = resolveEvent(session, beat.definition, reply.eventActionId);
      updated = applyApprovedDelta(resolved?.session ?? session, reply.relationshipDelta);
    } catch { return false; }

    if (reply.intent === 'order_food') acceptOrder(turn, reply.orderItemId,
      reply.sessionId && `${reply.sessionId}:${reply.turnId}`);
    if (isRemote) appliedRemoteTurns.set(reply.sessionId, reply.turnId);
    if (resolved) {
      eventObjectives(beat.definition.id, reply.eventActionId);
      summary = resolved.contextSummary;
      if (actions.length < 64) actions.push({ eventId: beat.definition.id, choiceId: reply.eventActionId });
      beat.phase = 'resolve';
      beat.choiceId = reply.eventActionId;
      beat.resolvedAt = time;
      beat.cooldownUntil = time + EVENT_RESOLUTION_HOLD + 2;
      if (qteEnabled && qteConfig(beat.definition.id)) {
        qteRemaining = 0;
        qteRecovery = qteConfig(beat.definition.id).recovery;
      }
      lastEventAt = time;
      nextBeat = Math.max(nextBeat, time + beat.definition.cooldownSeconds);
    }
    const spoken = Boolean(normalizePlayerSpeech(playerSaid));
    const authoritative = isRemote && Array.isArray(reply.objectiveState);
    if (authoritative) objectives = applyObjectiveState(objectives, reply.objectiveState);
    if (spoken && !reply.eventActionId && !reply.orderItemId &&
        !['order_food', 'boundary', 'end_date'].includes(reply.intent) && !authoritative) {
      const earned = isRemote && Array.isArray(reply.objectiveIds) ?
        reply.objectiveIds : discovery ? [discovery.id] : planObjectivesFromSpeech(objectives, playerSaid);
      objectives = completeObjectives(objectives, earned);
    }
    memorable = candyMoment(session.candy, playerSaid, line) ?? memorable;
    caption = line;
    speechRef = reply.ttsRef ?? null;
    gesture = reply.gesture;
    recordRelationshipChange(session.relationship, updated.relationship);
    session = { ...updated, objectives, turnSequence: turn + 1 };
    talkTurns++;
    lastIntent = reply.intent ?? 'smalltalk';
    lastEmotion = reply.emotion ?? 'neutral';
    if (spoken || playerSaid === undefined) boundaryStreak = lastIntent === 'boundary' &&
      (playerSaid === undefined || isSpokenBoundary(playerSaid, reply.relationshipDelta)) ? boundaryStreak + 1 : 0;
    if (lastIntent === 'end_date' || boundaryStreak >= 3 ||
      session.relationship.safety <= 40 || session.relationship.patience <= 25) {
      const farewell = lastIntent === 'end_date' ? line : 'Eu já pedi respeito. Vou embora.';
      leaveDate(farewell, Math.min(4.5, Math.max(1.5, farewell.length / 18)),
        lastIntent === 'end_date');
      return true;
    }
    if (session.relationship.interest <= 0 || session.relationship.awkwardness >= 100) {
      leaveDate('Eu perdi a vontade de continuar este encontro. Vou embora.', 1.35);
      return true;
    }
    conversationReadyAt = time + RESPONSE_HOLD;
    nextInitiativeAt = conversationReadyAt + 18 + eventRand() * 14;
    if (!beat) beginSuccess();
    if (typeof reply.suggestedEventId === 'string') suggestedEventId = reply.suggestedEventId;
    return true;
  }

  function view({ consumeRelationshipDelta = false } = {}) {
    let choices = [];
    let fallbackChoices = [];
    const inTime = session.phase === 'dialogue' && time < DATE_DURATION_SECONDS;
    const progress = objectiveProgress(objectives);
    const interest = session.relationship.interest;
    const needsInterest = interest < REQUIRED_INTEREST;
    const needsObjectives = progress < REQUIRED_OBJECTIVES;
    const requirementNotice = session.phase === 'dialogue' && needsInterest !== needsObjectives ?
      (needsInterest ? {
        title: `${REQUIRED_OBJECTIVES} objetivos concluídos`,
        text: `Aumente o interesse de ${interest}% para pelo menos ${REQUIRED_INTEREST}%.`
      } : {
        title: `Meta de interesse atingida · ${interest}%`,
        text: `Complete pelo menos ${REQUIRED_OBJECTIVES} objetivos. Você tem ${progress}/${REQUIRED_OBJECTIVES}.`
      }) : null;
    if (inTime) {
      if (beat && ['qte', 'animate', 'choice_window'].includes(beat.phase) &&
        (beat.definition.id !== 'awkward_friend' || beat.phase === 'choice_window')) {
        if (!beat.definition.passive && !beat.definition.physicalOnly) choices = beat.definition.choices;
      }
      else if ((!beat || beat.phase === 'cooldown') && time >= conversationReadyAt) {
        const turn = conversation?.turns[Math.min(talkTurns, conversation.turns.length - 1)];
        choices = [{ id: 'finish', label: 'Pedir a conta' }];
        fallbackChoices = turn?.options.map(option => ({ ...option,
          gesture: dialogue.choices.find(choice => choice.id === option.id)?.gesture })) ?? dialogue.choices;
        const candy = candyById(session.candy);
        if (candy && !candyConversation) fallbackChoices = [...fallbackChoices, { id: candyChoiceId, label: candy.choice }];
      }
    }
    const qteReactionKey = qteEnabled && beat?.phase === 'resolve' && qteConfig(beat.definition.id) ?
      [beat.definition.id, beat.at, beat.resolvedAt].join(':') : null;
    const relationshipDelta = pendingRelationshipDelta;
    if (consumeRelationshipDelta) pendingRelationshipDelta = null;
    return { session: { ...session, objectives }, time, dateStage: dateStage(time), timeLimit: DATE_DURATION_SECONDS,
      timeRemaining: Math.max(0, Math.ceil(DATE_DURATION_SECONDS - time)),
      worldDelta, timeScale: qteWorldSpeed(beat, qteRecovery),
      qte: beat?.phase === 'qte' ? { remaining: qteRemaining, duration: qteConfig(beat.definition.id).duration } : null,
      beat, caption, gesture, result, departureAt, finalFeedback,
      departure: departureAt == null ? null : departure,
      orders: orders.slice(),
      intent: lastIntent, emotion: lastEmotion, round: lastIntent === 'ask_question' ? 'answer' :
        (session.phase === 'dialogue' && time >= nextInitiativeAt ? 'question' : 'conversation'),
      objectiveProgress: progress, requirementNotice, successStep, farewellCaption,
      objectives: objectives.map(item => ({ ...item })), relationshipDelta,
      summary, memorable, choices, actions: actions.slice(),
      impacts: impacts.slice(),
      fallbackChoices,
      canSpeak: inTime &&
        beat?.phase !== 'qte' && time >= conversationReadyAt,
      reflecting: session.phase === 'dialogue' && time < conversationReadyAt,
      wantsInitiative: inTime &&
        !beat && time >= conversationReadyAt && time >= nextInitiativeAt,
      reaction, reactionSequence: sequenceView(), revision, speechRef, qteReactionPending: Boolean(qteReactionKey && qteReactionKey !== lastQteReacted) };
  }

  function markQteReacted() {
    if (beat?.phase !== 'resolve' || !qteConfig(beat.definition.id)) return false;
    lastQteReacted = [beat.definition.id, beat.at, beat.resolvedAt].join(':');
    revision++;
    return true;
  }

  function deferInitiative(seconds = 8) { nextInitiativeAt = Math.max(nextInitiativeAt, time + seconds); }

  function snapshot() {
    return { session: { ...session, objectives }, time, nextBeat, lastEventAt, suggestedEventId, eventRolls, conversationReadyAt, nextInitiativeAt,
      endingAt, departureAt, finalFeedback, result, caption, gesture, talkTurns, successStep,
      summary, memorable, candyConversation, actions: actions.slice(), orders: orders.slice(),
      appliedRemoteTurns: [...appliedRemoteTurns],
      beatId: beat?.definition.id, beatPhase: beat?.phase, beatAt: beat?.at, beatChoiceId: beat?.choiceId,
      qteRemaining, qteRecovery, lastQteReacted, resolvedAt: beat?.resolvedAt,
      closesAt: beat?.closesAt, cooldownUntil: beat?.cooldownUntil };
  }

  return { tick, choose, openBeat, react, physical, remote, acceptOrder, view, snapshot, deferInitiative, markQteReacted };
}
