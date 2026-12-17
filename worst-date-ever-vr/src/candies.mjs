export const candies = Object.freeze({
  pacoca: { name: 'Paçoca', hint: 'Mais coragem para elogiar', color: 0xd6a45a,
    choice: 'Gostei de você. Tinha que dizer.', direction: 'Abre espaço para elogios diretos. Reaja à frase real, ao ritmo do jogador, à personalidade e ao conforto. Se houve um elogio ousado, pode brincar sobre a confiança mais tarde. Se a fala foi cautelosa, acompanhe esse tom.' },
  tamarindo: { name: 'Bala de tamarindo', hint: 'Humor e ideias estranhas', color: 0xba7b51,
    choice: 'E se o cardápio tivesse uma fofoca?', direction: 'Abre espaço para ideias engraçadas e tangentes. Se os dois realmente compartilharam uma piada, retome o detalhe concreto mais tarde. Não invente uma piada compartilhada.' },
  morango: { name: 'Pirulito de morango', hint: 'Carinho e flerte', color: 0xdb7792,
    choice: 'Adorei ficar aqui com você.', direction: 'Abre espaço para carinho e flerte. Faça o mesmo carinho soar bem-vindo ou cedo demais conforme o conforto e os limites já mostrados. Não trate carinho ou reciprocidade como garantidos.' },
  hortela: { name: 'Bala de hortelã', hint: 'Calma para esclarecer', color: 0x8cc9aa,
    choice: 'Vamos por partes. O que você quis dizer?', direction: 'Abre espaço para esclarecer, pedir desculpas e retomar o assunto. Responda à tentativa real do jogador e ao mal-entendido anterior, se houver. Não invente um atrito para usar o efeito.' }
});

// Easter egg: never sold in the corridor machine and never listed by the
// phone. Pitizinha is hidden at the back of the nightstand drawer
// (src/bedroom-secret-stash.js). Eating it leaves the date sober at first and
// then starts the mushroom trip (src/date/pitizinha-trip.js).
export const secretCandies = Object.freeze({
  pitizinha: { name: 'Pitizinha', hint: 'Dizem que relaxa', color: 0x8b5cc8, secret: true,
    choice: 'Você também tá vendo isso?',
    direction: 'O jogador usou uma droga (Pitizinha) escondido antes do encontro e está ficando doido de verdade. ' +
      'Siga trip.phase e tripHint a cada fala. Em "sober" ele ainda parece normal. A partir de "onset" você percebe ' +
      'que ele está chapado: olhar perdido, pausas estranhas, frases sem sentido, falando de cogumelos, paredes derretendo, ' +
      'bichos voando. Reaja como uma pessoa real num date com alguém viajando: confusa, assustada, com humor nervoso e ' +
      'cada vez mais preocupada ou irritada. Pergunte o que ele tomou, se está passando mal, ofereça água, ameace chamar o ' +
      'garçom ou ir embora. Nunca confirme as alucinações e nunca diga que você virou um cogumelo. O encontro piora. ' +
      'Em "back" ele voltou ao normal: cobre explicações sobre o que foi aquilo.' }
});

export function candyById(id) {
  if (typeof id !== 'string') return null;
  if (Object.hasOwn(candies, id)) return candies[id];
  return Object.hasOwn(secretCandies, id) ? secretCandies[id] : null;
}

export const candyChoiceId = 'candy-reply';

export function candyReply(id, persona, relationship) {
  const comfortable = relationship.patience >= 56 && relationship.awkwardness <= 36;
  switch (id) {
    case 'pacoca':
      if (!comfortable) return { line: 'Gostei da sinceridade, mas vamos um pouco mais devagar.', delta: { patience: -2 }, gesture: 'nod' };
      return { line: ['rafa', 'luiza'].includes(persona) ? 'Chegou com coragem, hein? Gostei.' : 'Direto assim? Me pegou de surpresa.',
        delta: { interest: 4 }, gesture: 'laugh' };
    case 'tamarindo':
      return comfortable ? { line: 'Com certeza. A sobremesa ia espalhar a fofoca sobre o prato principal.',
        delta: { interest: 3, awkwardness: -2 }, gesture: 'laugh' } :
        { line: 'Que ideia aleatória. Tá, mas qual prato começaria a fofoca?', delta: { awkwardness: -1 }, gesture: 'shrug' };
    case 'morango':
      return comfortable ? { line: 'Eu também. Gosto de como a conversa fica quando a gente relaxa.',
        delta: { interest: 4 }, gesture: 'nod' } :
        { line: 'É gentil, só preciso de um pouco mais de tempo.', delta: { patience: -1 }, gesture: 'nod' };
    case 'hortela':
      return { line: comfortable ? 'Boa. Eu queria saber como você se sentiu com isso.' : 'Valeu por perguntar. Acho que eu entendi de outro jeito.',
        delta: { patience: 4, awkwardness: -4 }, gesture: 'nod' };
    case 'pitizinha':
      return comfortable
        ? { line: 'Vendo o quê? Você tá meio estranho... tá tudo bem mesmo?', delta: { awkwardness: 4, patience: -1 }, gesture: 'shrug' }
        : { line: 'Isso o quê? Você tá me assustando um pouco.', delta: { awkwardness: 6, patience: -3 }, gesture: 'shrug' };
    default: return null;
  }
}

export const candyMemories = {
  pacoca: 'aquele elogio direto',
  tamarindo: 'aquela piada que a gente inventou',
  morango: 'aquele momento de carinho',
  hortela: 'quando a gente parou para se entender',
  pitizinha: 'aquela noite em que você começou a ver coisas'
};

const TRIP_TALK = /(cogumel|derret|respir(a|ando)|ta vendo|to vendo|vendo coisas|parede|gato voando|olho no ceu|montanha|ta tudo mexendo|brilhando|alucin)/;

export function candyMoment(id, playerSaid, npcSaid) {
  const fold = text => (text ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  const line = fold(playerSaid);
  if (id === 'pitizinha') return TRIP_TALK.test(line) ? candyMemories.pitizinha : null;
  if (/\b(nao|nem)\s+(gostei|adorei|amei|quero|acho)\b/.test(line)) return null;
  if (id === 'pacoca' && /(gostei de voce|voce e (lind|bonit|incrivel)|quero te (beijar|ver de novo)|me atrai)/.test(line))
    return candyMemories.pacoca;
  if (id === 'tamarindo' && /(e se |imagina |parece que )/.test(line) &&
      /(risos?|hahaha|engrac|piada|adorei|fofoca)/.test(fold(npcSaid)))
    return candyMemories.tamarindo;
  if (id === 'morango' && /(gosto de estar|adorei (te|ficar|estar)|me sinto bem|segurar sua mao|carinho)/.test(line))
    return candyMemories.morango;
  if (id === 'hortela' && /(desculpa|entendi errado|vamos com calma|quis dizer|podemos recomecar)/.test(line))
    return candyMemories.hortela;
  return null;
}

// Per-candy darkness applied to the venue.  Paçoca is the nightmare extreme;
// the other effects are dark too but keep a little more of their colour.
export const CANDY_DARKNESS = Object.freeze({
  pacoca: 1,
  tamarindo: .85,
  morango: .80,
  hortela: .82
});

export function candyAtmosphere(id, reduced = false) {
  const strength = reduced ? .32 : 1;
  return {
    amber: id === 'pacoca' ? strength : 0,
    rose: id === 'morango' ? strength : 0,
    clarity: id === 'hortela' ? strength : 0,
    echo: id === 'tamarindo' ? .24 * strength : 0,
    darkness: (CANDY_DARKNESS[id] ?? 0) * strength
  };
}

// Used when the browser can transcribe but no conversational service is reachable.
export const localReplies = {
  slow: 'Tudo bem. Vamos no seu ritmo.',
  remember: 'Também lembrei. O que ficou com você depois disso?',
  joke: 'Essa piada daria uma boa história. Como ela acaba?',
  clarify: 'Valeu por falar. O que você quis dizer?',
  menu: 'Também estava pensando no cardápio. O que você pediria?',
  question: 'Boa pergunta. Quero saber primeiro o que você acha.',
  continue: 'Entendi. Me conta um pouco mais sobre isso?'
};

export function localSpokenReply(id, persona, relationship, said, previous) {
  const line = (said ?? '').trim();
  if (!line) return null;
  const tone = line.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  if (/\b(devagar|com calma|ainda nao|prefiro esperar|nao quero)\b/.test(tone))
    return { text: 'Tudo bem. Vamos no seu ritmo.', gesture: 'nod' };
  if (previous && /\b(antes|daquela|daquele|lembra|retomar)\b/.test(tone))
    return { text: localReplies.remember, gesture: 'nod' };
  if (id === 'pitizinha' && TRIP_TALK.test(tone))
    return { text: 'Como assim? Você tá bem mesmo? Quer uma água?', gesture: 'shrug' };
  if (id === 'tamarindo' && /\b(e se|imagina)\b/.test(tone))
    return { text: 'Essa piada daria uma boa história. Como ela acaba?', gesture: 'laugh' };
  if (candyMoment(id, line, '')) {
    const reply = candyReply(id, persona, relationship);
    return { text: reply.line, gesture: reply.gesture };
  }
  if (/\b(desculpa|foi mal|entendi errado)\b/.test(tone))
    return { text: 'Valeu por falar. O que você quis dizer?', gesture: 'nod' };
  if (/\b(comida|prato|sobremesa|cardapio)\b/.test(tone))
    return { text: localReplies.menu, gesture: 'nod' };
  return { text: line.endsWith('?') ? localReplies.question :
    localReplies.continue, gesture: 'nod' };
}
