import { normalizePlayerSpeech } from './session-core.mjs';

const questions = {
  caio: ['Qual assunto faz você perder a noção do tempo?', 'Que filme você gostaria de ver de novo pela primeira vez?',
    'O que você gosta de fazer quando tem uma tarde inteira sem planos?'],
  rafa: ['Qual foi o último rolê que valeu a pena repetir?', 'Que música teria que tocar numa viagem com você?',
    'Qual é a coisa que você faz só pelo prazer de competir?'],
  bia: ['Qual foi a última coisa que você descobriu e saiu indicando pra todo mundo?',
    'Que tipo de lugar tem tudo a ver com você?', 'Qual detalhe faz você gostar de alguém de cara?'],
  luiza: ['O que você faria num domingo inteiro só seu?', 'Qual é a história que sempre contam de novo na sua família?',
    'Que lugar você me mostraria se eu fosse visitar sua cidade?']
};

// The model can propose a farewell. The player's words and the game's
// relationship history determine whether it can actually end the scene.
export function wantsToLeave(playerSaid) {
  return /^(?:(?:olha|desculpa|foi mal|sabe|acho que) )*(?:(?:eu )?(?:quero|preciso|prefiro|vou) (?:encerrar (?:o|este|esse) encontro|ir embora|embora)|vamos encerrar (?:o|este|esse) encontro|(?:eu )?vou embora)(?: agora| daqui| por aqui| obrigado| obrigada| tchau)*$/.test(normalizePlayerSpeech(playerSaid));
}

export function isSpokenBoundary(playerSaid, delta) {
  return Boolean(normalizePlayerSpeech(playerSaid) && delta?.patience < 0 && delta?.safety < 0);
}

export function followUpQuestion(personaId, recentLines = []) {
  const options = questions[personaId] ?? questions.caio;
  return options.find(question => !recentLines.some(line => line?.includes(question))) ?? options[0];
}

const objections = {
  caio: 'Essa aí eu achei bem gratuita.',
  rafa: 'Pô, aí tu pesou a mão.',
  bia: 'Nossa. Essa foi bem desnecessária.',
  luiza: 'Ô, desse jeito eu não curto, não.'
};

export function guardFarewell({ intent, text, gesture, spokenBoundary }, { playerSaid, delta, boundaryStreak, personaId, recentLines }) {
  const farewell = intent === 'end_date' || /\b(?:vou embora|(?:este |esse |o )encontro (?:acabou|termina aqui))\b/i.test(text);
  if (!farewell) return null;
  const violation = spokenBoundary ?? isSpokenBoundary(playerSaid, delta);
  if (intent === 'end_date' && (wantsToLeave(playerSaid) || (boundaryStreak > 0 && violation))) return null;
  return violation ? { intent: 'boundary', text: objections[personaId] ?? 'Aí eu não curti.',
    emotion: 'annoyed', gesture: 'look_away' } : {
    intent: 'ask_question', text: followUpQuestion(personaId, recentLines),
    emotion: 'curious', gesture: gesture === 'look_away' ? 'nod' : gesture
  };
}
