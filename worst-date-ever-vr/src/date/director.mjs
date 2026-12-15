import { candyById, candyChoiceId, candyMoment, candyReply } from '../candies.mjs';
import { advanceDatePhase, applyApprovedDelta, authoredConversationDelta, createDateSession,
  normalizePlayerSpeech } from './session-core.mjs';
import { DEFAULT_EVENT_CONFIG, evaluateEventOpportunity, nextEventCheck, resolveEvent, seededRandom } from './event-core.mjs';
import { eventFeedback } from './event-feedback.mjs';
import { actionById, retiredPhysicalActions, amplifyPhysicalDelta, physicalLine, physicalSocialResult, physicalSummary } from './physical-interactions.mjs';
import { isPersonaGesture } from './date-actions.mjs';
import { compactImpact, describeImpact } from './impact-event.mjs';
import { guardFarewell, isSpokenBoundary } from './conversation-replies.mjs';
import menuCatalog from '../../content/shared/menu-items.json' with { type: 'json' };
import { DATE_DURATION_SECONDS, REQUIRED_OBJECTIVES, applyObjectiveState, completeObjectives, createObjectiveState, dateStage,
  objectiveProgress, personalDiscovery, planObjectivesFromSpeech, restoreObjectives } from './objectives.mjs';

const retiredEvents = new Set(['water_spill', 'dropped_menu', 'bathroom_mishap', 'awkward_friend', 'dog_poop']);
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

export function createDateDirector(handoff, { sessionId, seed, catalog: eventCatalog, persona, dialogue, reactions = [], checkpoint,
  eventConfig: eventOverrides = {} }) {
  let session = createDateSession(handoff, sessionId, seed);
  const catalog = eventCatalog.filter(event => !retiredEvents.has(event.id));
  const eventRandomSource = seededRandom(seed ^ 0x6d2b79f5);
  let eventRolls = 0;
  const eventRand = () => { eventRolls++; return eventRandomSource(); };
  const eventConfig = { ...DEFAULT_EVENT_CONFIG, ...eventOverrides };
  const conversation = dialogue.conversations?.find(item => item.id === persona.id);
  const farewellCaption = SUCCESS_FAREWELLS[persona.id] ?? 'Amei você! Quero te ver de novo.';
  const presentationFor = id => dialogue.beats.find(item => item.id === id && item.personaId === persona.id) ??
    dialogue.beats.find(item => item.id === id && !item.personaId);
  let time = 0;
  let nextBeat = nextEventCheck(eventRand, eventConfig, true);
  let lastEventAt = -Infinity;
  let suggestedEventId;
  let conversationReadyAt = 0;
  let nextInitiativeAt = 16;
  let arrivalCursor = 0;
  let beat;
  let result;
  let caption = 'Seu encontro já vem.';
  let gesture = 'none';
  let summary = '';
  let endingAt = 0;
  let successStep = null;
  let departureAt = null;
  let finalFeedback = '';
  let talkTurns = 0;
  const authoredTurns = new Set();
  let memorable = null;
  let candyConversation = false;
  let boundaryStreak = 0;
  let lastIntent = 'smalltalk';
  let lastEmotion = 'neutral';
  let reaction;
  let speechRef;
  let revision = 0;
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
      Array.isArray(saved.completedEventIds) && saved.completedEventIds.length <= catalog.length + retiredEvents.size &&
      saved.completedEventIds.every(id => retiredEvents.has(id) || catalog.some(definition => definition.id === id)) &&
      Number.isInteger(saved.turnSequence) && saved.turnSequence >= 0 &&
      dimensions.every(key => Number.isInteger(saved.relationship?.[key]) && saved.relationship[key] >= 0 && saved.relationship[key] <= 100) &&
      Array.isArray(checkpoint.actions) && checkpoint.actions.length <= 64 &&
      Number.isInteger(checkpoint.talkTurns) && checkpoint.talkTurns >= 0) {
      const retiredBeat = retiredEvents.has(checkpoint.beatId) || retiredEvents.has(saved.activeEventId);
      session = { ...saved, activeEventId: retiredBeat ? null : saved.activeEventId,
        completedEventIds: saved.completedEventIds.filter(id => !retiredEvents.has(id)) };
      objectives = restoreObjectives(seed, saved.objectives);
      time = checkpoint.time;
      arrivalCursor = arrival.filter(([at]) => at <= time).length;
      nextBeat = Number.isFinite(checkpoint.nextBeat) ? checkpoint.nextBeat : time;
      lastEventAt = Number.isFinite(checkpoint.lastEventAt) ? checkpoint.lastEventAt : -Infinity;
      suggestedEventId = catalog.some(definition => definition.id === checkpoint.suggestedEventId) ?
        checkpoint.suggestedEventId : undefined;
      while (eventRolls < (Number.isInteger(checkpoint.eventRolls) ? checkpoint.eventRolls : 1)) eventRand();
      conversationReadyAt = Number.isFinite(checkpoint.conversationReadyAt) ? checkpoint.conversationReadyAt : time;
      nextInitiativeAt = Number.isFinite(checkpoint.nextInitiativeAt) ? checkpoint.nextInitiativeAt : time + 20;
      endingAt = Number.isFinite(checkpoint.endingAt) ? checkpoint.endingAt : time;
      result = checkpoint.result;
      if (saved.phase === 'ending' && result === 'good' && ['reply', 'farewell'].includes(checkpoint.successStep))
        successStep = checkpoint.successStep;
      departureAt = Number.isFinite(checkpoint.departureAt) ? checkpoint.departureAt :
        result === 'disaster' && saved.phase === 'ending' ? time + .7 : null;
      finalFeedback = typeof checkpoint.finalFeedback === 'string' ? checkpoint.finalFeedback.slice(0, 180) : '';
      caption = retiredBeat ? '' : typeof checkpoint.caption === 'string' ? checkpoint.caption.slice(0,500) : caption;
      gesture = !retiredBeat && isPersonaGesture(persona, checkpoint.gesture) ? checkpoint.gesture : gesture;
      talkTurns = checkpoint.talkTurns;
      for (const key of (Array.isArray(checkpoint.authoredTurns) ? checkpoint.authoredTurns : [])) authoredTurns.add(key);
      boundaryStreak = Number.isInteger(checkpoint.boundaryStreak) ? Math.max(0, Math.min(3, checkpoint.boundaryStreak)) : 0;
      lastIntent = typeof checkpoint.lastIntent === 'string' ? checkpoint.lastIntent : lastIntent;
      lastEmotion = typeof checkpoint.lastEmotion === 'string' ? checkpoint.lastEmotion : lastEmotion;
      summary = retiredBeat ? '' : typeof checkpoint.summary === 'string' ? checkpoint.summary.slice(0,500) : '';
      actions.push(...checkpoint.actions.filter(action => !retiredEvents.has(action?.eventId) &&
        !(action?.eventId === '' && action.choiceId === 'impact_poop') &&
        !(action?.eventId === 'physical' && retiredPhysicalActions.has(action.choiceId?.split(':')[0]))));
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
      if (event && !retiredBeat) beat = { definition: event, presentation: presentationFor(event.id),
        phase: checkpoint.beatPhase, at: checkpoint.beatAt, resolvedAt: checkpoint.resolvedAt,
        choiceId: checkpoint.beatChoiceId,
        cooldownUntil: checkpoint.cooldownUntil ?? checkpoint.resolvedAt + EVENT_RESOLUTION_HOLD + 2 };
      if (result === 'good' && dateOutcome(session.relationship, objectiveProgress(objectives)) !== 'good') {
        session = { ...session, phase: 'dialogue', arrivalState: 'seated' };
        result = undefined;
        successStep = departureAt = null;
        caption = finalFeedback = '';
        gesture = 'none';
      }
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
    if (eventId === 'loud_guest' && eventFeedback(eventId, choiceId, persona.id)?.gesture === 'laugh')
      objectives = completeObjectives(objectives, ['laugh']);
  }

  function leaveDate(line, delay = 1.4, preserveSpeech = false) {
    result = 'disaster';
    caption = line;
    finalFeedback = line.trim().slice(0, 180) || 'O encontro terminou antes da hora.';
    if (!preserveSpeech) speechRef = null;
    gesture = 'look_away';
    beat = undefined;
    session = advanceDatePhase({ ...session, activeEventId: null }, 'DATE_FINISHES');
    departureAt = time + delay;
    endingAt = departureAt + 5.2;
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
    departureAt = time + 1.25;
    endingAt = departureAt + 5.2;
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

  function tick(seconds, allowBeat = true, awaitingPlayerReply = false, speechSettled = () => true) {
    time += seconds;
    while (arrivalCursor < arrival.length && time >= arrival[arrivalCursor][0]) {
      session = advanceDatePhase(session, arrival[arrivalCursor++][1]);
      if (session.phase === 'greeting') {
        speechRef = null;
        caption = persona.openingLine;
        gesture = 'wave';
      }
    }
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
    if (beginSuccess()) return;
    if (time >= DATE_DURATION_SECONDS) {
      if (!awaitingPlayerReply) finishDate();
      return;
    }
    if (beat?.phase === 'announce' && time >= beat.at + 1.2) beat.phase = 'animate';
    if (beat?.phase === 'animate' && time >= beat.at + 3.2) beat.phase = 'choice_window';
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
    beat = { definition, presentation, phase: 'announce', at: time };
    session = { ...session, activeEventId: definition.id };
    speechRef = null;
    gesture = 'look_away';
  }

  function choose(id) {
    if (session.phase !== 'dialogue' || time >= DATE_DURATION_SECONDS) return false;
    if (id === 'middle_finger') return react(id);
    if (beat && ['animate', 'choice_window'].includes(beat.phase) &&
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
      lastEventAt = time;
      nextBeat = Math.max(nextBeat, time + beat.definition.cooldownSeconds);
      suggestedEventId = undefined;
      speechRef = null;
      beginSuccess();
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
    if (!extra && id === 'honest' && delta.interest > 0) {
      objectives = completeObjectives(objectives, ['self']);
    }
    speechRef = null;
    caption = extra?.line ?? option.reply;
    gesture = extra?.gesture ?? choice.gesture;
    conversationReadyAt = time + RESPONSE_HOLD;
    nextInitiativeAt = conversationReadyAt + 18 + eventRand() * 14;
    beginSuccess();
    return true;
  }

  function react(id, speed = 0, direction = 0, impact = null) {
    if (session.phase !== 'dialogue' || time >= DATE_DURATION_SECONDS ||
        reaction && time - reaction.at < .65) return false;
    const item = reactions.find(entry => entry.id === id);
    if (!item) return false;
    const delta = Object.fromEntries(dimensions.map((key, index) => [key, item.delta[index]]));
    applyDelta(delta);
    if (actions.length < 64) actions.push({ eventId: '', choiceId: id });
    // The impact carries the actor-local side, region and the striking object
    // so the caption and the server log can name what actually happened.
    reaction = { id, speed, direction, at: time,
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
    if (session.relationship.safety <= 40) {
      leaveDate('Chega. Eu vou embora.', 1.15);
    } else beginSuccess();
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
    const replacement = guardFarewell(reply, { playerSaid, delta: reply.relationshipDelta,
      boundaryStreak, personaId: persona.id, recentLines: [caption] });
    if (replacement) reply = { ...reply, ...replacement, ttsRef: null, objectiveIds: [] };
    const discovery = !isRemote && !reply.eventActionId && !reply.orderItemId && (!beat || beat.phase === 'cooldown') ?
      personalDiscovery(persona, playerSaid) : null;
    const line = discovery?.text ?? reply.text.trim().slice(0, 500);
    if (!line) return false;
    let resolved, updated;
    try {
      if (reply.eventActionId && beat && beat.phase === 'choice_window' &&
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
    if (spoken) boundaryStreak = lastIntent === 'boundary' && isSpokenBoundary(playerSaid, reply.relationshipDelta) ?
      boundaryStreak + 1 : 0;
    if (beginSuccess()) return true;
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
    nextInitiativeAt = conversationReadyAt + (lastIntent === 'ask_question' ? 16 : 10) + eventRand() * 4;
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
      if (beat && ['animate', 'choice_window'].includes(beat.phase))
        choices = beat.definition.choices;
      else if ((!beat || beat.phase === 'cooldown') && time >= conversationReadyAt) {
        const turn = conversation?.turns[Math.min(talkTurns, conversation.turns.length - 1)];
        choices = [{ id: 'finish', label: 'Pedir a conta' }];
        fallbackChoices = turn?.options.map(option => ({ ...option,
          gesture: dialogue.choices.find(choice => choice.id === option.id)?.gesture })) ?? dialogue.choices;
        const candy = candyById(session.candy);
        if (candy && !candyConversation) fallbackChoices = [...fallbackChoices, { id: candyChoiceId, label: candy.choice }];
      }
    }
    const relationshipDelta = pendingRelationshipDelta;
    if (consumeRelationshipDelta) pendingRelationshipDelta = null;
    return { session: { ...session, objectives }, time, dateStage: dateStage(time), timeLimit: DATE_DURATION_SECONDS,
      timeRemaining: Math.max(0, Math.ceil(DATE_DURATION_SECONDS - time)),
      beat, caption, gesture, result, departureAt, finalFeedback,
      orders: orders.slice(),
      intent: lastIntent, emotion: lastEmotion, round: lastIntent === 'ask_question' ? 'answer' :
        (session.phase === 'dialogue' && time >= nextInitiativeAt ? 'question' : 'conversation'),
      objectiveProgress: progress, requirementNotice, successStep, farewellCaption,
      objectives: objectives.map(item => ({ ...item })), relationshipDelta,
      summary, memorable, choices, actions: actions.slice(),
      impacts: impacts.slice(),
      fallbackChoices,
      canSpeak: inTime && time >= conversationReadyAt,
      reflecting: session.phase === 'dialogue' && time < conversationReadyAt,
      wantsInitiative: inTime && !beat && time >= conversationReadyAt && time >= nextInitiativeAt,
      reaction, revision, speechRef };
  }

  function deferInitiative(seconds = 8) { nextInitiativeAt = Math.max(nextInitiativeAt, time + seconds); }

  function snapshot() {
    return { session: { ...session, objectives }, time, nextBeat, lastEventAt, suggestedEventId, eventRolls, conversationReadyAt, nextInitiativeAt,
      endingAt, departureAt, finalFeedback, result, caption, gesture, talkTurns, successStep,
      authoredTurns: [...authoredTurns], boundaryStreak, lastIntent, lastEmotion,
      summary, memorable, candyConversation, actions: actions.slice(), orders: orders.slice(),
      appliedRemoteTurns: [...appliedRemoteTurns],
      beatId: beat?.definition.id, beatPhase: beat?.phase, beatAt: beat?.at, beatChoiceId: beat?.choiceId,
      resolvedAt: beat?.resolvedAt,
      cooldownUntil: beat?.cooldownUntil };
  }

  return { tick, choose, react, physical, remote, acceptOrder, view, snapshot, deferInitiative };
}
