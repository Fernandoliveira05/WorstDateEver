import stories from '../../content/shared/date-stories.json' with { type: 'json' };
import { normalizePlayerSpeech } from './session-core.mjs';

export const DATE_DURATION_SECONDS = 7 * 60;
export const REQUIRED_OBJECTIVES = 4;
const personalDiscoveries = ['fear', 'food', 'music', 'family'];
const bonusObjectives = new Set(['music', 'family', 'future', 'compliment', 'opinion', 'guiltypleasure']);

export const DATE_STAGES = Object.freeze([
  { id: 'opening', label: 'Começo', until: 90 },
  { id: 'middle', label: 'Meio', until: 300 },
  { id: 'closing', label: 'Fim', until: DATE_DURATION_SECONDS }
]);

export const OBJECTIVE_POOL = Object.freeze([
  ...stories.map(({ id, label, counts }) => ({ id, label, criterion: counts })),
  { id: 'work', label: 'Descobrir com o que trabalha', criterion: 'A pessoa identifica o próprio trabalho ou ocupação, mesmo usando termos diferentes dos da lista.' },
  { id: 'fear', label: 'Descobrir o maior medo', criterion: 'A pessoa diz o que mais teme. Um medo específico em resposta a uma pergunta direta já vale.' },
  { id: 'family', label: 'Descobrir o parente favorito', criterion: 'A pessoa identifica seu parente favorito ou de quem é mais próxima na família. O nome ou parentesco basta.' },
  { id: 'desire', label: 'Descobrir um sonho ou vontade' },
  { id: 'past', label: 'Entender uma história do passado' },
  { id: 'self', label: 'Compartilhar algo verdadeiro sobre você', playerOnly: true, criterion: 'O jogador conta um fato, uma experiência ou um sentimento concreto sobre si.' },
  { id: 'chemistry', label: 'Construir uma pequena intimidade', criterion: 'Há cumplicidade recíproca e específica. Um elogio unilateral ou um pedido de comida não basta.' },
  { id: 'embarrassment', label: 'Arrancar uma história vergonhosa', criterion: 'A pessoa conta o que aconteceu em um episódio em que passou vergonha.' },
  { id: 'food', label: 'Descobrir a comida favorita', criterion: 'A pessoa diz sua comida ou prato preferido. O nome do prato basta.' },
  { id: 'place', label: 'Descobrir um lugar que marcou' },
  { id: 'music', label: 'Descobrir a música favorita', criterion: 'A pessoa diz sua música preferida. O título basta.' },
  { id: 'habit', label: 'Descobrir um hábito estranho' },
  { id: 'laugh', label: 'Fazer a pessoa rir de verdade', criterion: 'Uma contribuição do jogador provoca riso espontâneo da pessoa, indicado pelo gesto laugh.' },
  { id: 'future', label: 'Propor um plano concreto para vocês', playerOnly: true,
    criterion: 'O jogador propõe o que vocês fariam juntos e dá um detalhe concreto, como destino, momento ou modo de fazer. Uma proposta completa já vale, mesmo em forma de pergunta ou se a pessoa recusar. Exemplo: E se a gente abrisse um cinema na Lua?' },
  { id: 'compliment', label: 'Fazer um elogio que não seja genérico', playerOnly: true, criterion: 'O jogador elogia um detalhe observável ou algo específico que a pessoa fez ou contou.' },
  { id: 'opinion', label: 'Discordar sem transformar em debate', playerOnly: true, criterion: 'O jogador explica uma discordância real com respeito.' },
  { id: 'pet', label: 'Descobrir por quem a pessoa faria loucura', criterion: 'A pessoa revela por quem faria um esforço extraordinário e explica por quê.' },
  { id: 'secret', label: 'Conseguir uma confissão pequena', criterion: 'A pessoa conta algo pessoal que costuma guardar. Pedir um segredo não basta.' },
  { id: 'ritual', label: 'Brindar juntos ou criar um ritual bobo', criterion: 'Os dois brindam ou combinam um gesto ou frase específica a repetir. Mencionar a ideia de um ritual não basta.' },
  { id: 'kindness', label: 'Fazer algo gentil sem fazer discurso', criterion: 'O jogador faz uma gentileza concreta que a pessoa reconhece. Só prometer ajuda ou dizer obrigado não basta.' },
  { id: 'childhood', label: 'Descobrir uma lembrança de infância' },
  { id: 'talent', label: 'Descobrir um talento completamente inútil' },
  { id: 'guiltypleasure', label: 'Confessar um prazer meio vergonhoso', playerOnly: true, criterion: 'O jogador revela algo específico de que gosta apesar de sentir vergonha ou culpa.' },
  { id: 'morning', label: 'Descobrir como começa um dia ruim' },
  { id: 'superpower', label: 'Escolher um superpoder péssimo', playerOnly: true },
  { id: 'conspiracy', label: 'Criar uma teoria da conspiração inofensiva', playerOnly: true },
  { id: 'nickname', label: 'Inventar um apelido que pegaria', playerOnly: true },
  { id: 'badidea', label: 'Propor uma ideia claramente ruim', playerOnly: true },
  { id: 'dance', label: 'Descobrir uma dança que a pessoa faria' },
  { id: 'weather', label: 'Encontrar um assunto que sempre rende reclamação' },
  { id: 'collection', label: 'Descobrir uma coleção que não deveria existir' },
  { id: 'travelfail', label: 'Ouvir uma história de viagem que deu errado' },
  { id: 'movie', label: 'Descobrir o filme que a pessoa defende demais' },
  { id: 'book', label: 'Descobrir um livro que mudou alguma coisa' },
  { id: 'nicknameforus', label: 'Dar um nome ridículo para este encontro', playerOnly: true, criterion: 'O jogador cria um título específico e engraçado para este encontro.' },
  { id: 'redflag', label: 'Admitir uma bandeira vermelha pequena', playerOnly: true },
  { id: 'greenflag', label: 'Revelar uma qualidade inesperada', playerOnly: true },
  { id: 'dare', label: 'Aceitar um desafio social minúsculo', criterion: 'O jogador aceita um desafio social concreto que foi proposto na conversa.' },
  { id: 'sound', label: 'Representar um som em palavras', playerOnly: true, criterion: 'O jogador usa uma onomatopeia ou encena um som específico em palavras. Dizer que vai imitar não basta.' },
  { id: 'complaint', label: 'Descobrir uma implicância muito específica' },
  { id: 'dreamjob', label: 'Inventar uma profissão que deveria existir', playerOnly: true },
  { id: 'emergency', label: 'Montar um plano para sobreviver a uma situação boba', playerOnly: true,
    criterion: 'O jogador descreve uma situação fictícia e propõe pelo menos uma ação concreta para lidar com ela. Pode completar o cenário de uma fala anterior com a solução na fala atual. A aprovação da outra pessoa é opcional.' },
  { id: 'snack', label: 'Escolher o lanche oficial da noite' },
  { id: 'unpopular', label: 'Defender uma opinião culinária indefensável', playerOnly: true },
  { id: 'signal', label: 'Criar um sinal secreto para pedir socorro', playerOnly: true },
  { id: 'futurepet', label: 'Escolher um animal improvável para adotar' },
  { id: 'fashion', label: 'Descobrir uma escolha de roupa questionável' },
  { id: 'locallegend', label: 'Inventar uma lenda urbana do bairro', playerOnly: true },
]);

// Kept as a public alias for callers that only need the catalog.
export const DATE_OBJECTIVES = OBJECTIVE_POOL;

function seededRandom(seed = 1) {
  let value = (seed ^ 0x9e3779b9) >>> 0;
  return () => {
    value = Math.imul(value ^ (value >>> 16), 0x45d9f3b) >>> 0;
    value = Math.imul(value ^ (value >>> 16), 0x45d9f3b) >>> 0;
    return ((value ^ (value >>> 16)) >>> 0) / 0x100000000;
  };
}

export function selectObjectives(seed = 1, personaId) {
  const random = seededRandom(seed);
  const bonus = OBJECTIVE_POOL.filter(item => bonusObjectives.has(item.id));
  const personal = stories.filter(item => item.persona === personaId);
  const fixed = personal.length ? ['fear', ...personal.map(item => item.id), 'self'] : personalDiscoveries;
  const count = 7 - fixed.length;
  const candidates = bonus.filter(item => !fixed.includes(item.id));
  for (let index = 0; index < count; index++) {
    const selected = index + Math.floor(random() * (candidates.length - index));
    [candidates[index], candidates[selected]] = [candidates[selected], candidates[index]];
  }
  return [...fixed.map(objectiveDefinition), ...candidates.slice(0, count)];
}

export function objectiveDefinition(id) {
  return OBJECTIVE_POOL.find(objective => objective.id === id) ?? null;
}

export function createObjectiveState(seed = 1, personaId) {
  return selectObjectives(seed, personaId).map(({ id }) => ({ id, progress: 0, complete: false }));
}

export function dateStage(seconds = 0) {
  return DATE_STAGES.find(stage => seconds < stage.until)?.id ?? 'closing';
}

export function objectiveProgress(objectives = []) {
  return objectives.filter(objective => objective.complete || objective.progress >= 2).length;
}

export function objectiveBriefs(objectives = []) {
  const pending = new Set(objectives.filter(item => !item.complete && item.progress < 2).map(item => item.id));
  return OBJECTIVE_POOL.filter(item => pending.has(item.id));
}

export function restoreObjectives(seed, saved, personaId) {
  const defaults = createObjectiveState(seed, personaId);
  if (!Array.isArray(saved)) return defaults;
  const unique = new Map();
  for (const item of saved) {
    if (!objectiveDefinition(item?.id) || unique.has(item.id)) continue;
    const progress = Number.isInteger(item.progress) ? Math.max(0, Math.min(2, item.progress)) : 0;
    unique.set(item.id, { id: item.id, progress, complete: progress === 2 });
  }
  // Keep earned credit on older saves, then fill empty slots from this date.
  return [...unique.values(), ...defaults.filter(item => !unique.has(item.id))].slice(0, 7);
}

const discoveryQuestions = {
  fear: /^(?:qual (?:e )?(?:o )?(?:(?:seu|teu) )?(?:maior medo|medo maior)|(?:do |de )?que (?:voce|tu|ce) (?:tem|tens|sente) (?:mais |muito )?medo|(?:voce|tu|ce) (?:tem|tens|sente) medo de que)$/,
  food: /^(?:qual (?:e )?(?:a |o )?(?:(?:sua|tua|seu|teu) )?(?:comida|prato) (?:favorit[ao]|preferid[ao])|(?:o )?que (?:voce|tu|ce) (?:mais gosta|gosta mais) de comer|(?:que|qual) (?:comida|prato) (?:voce|tu|ce) mais gosta(?: de comer)?)$/,
  music: /^(?:qual (?:e )?(?:a )?(?:(?:sua|tua) )?(?:musica|cancao) (?:favorita|preferida)|(?:de )?qual (?:e )?(?:a )?musica (?:que )?(?:voce|tu|ce) mais (?:gosta|ouve|escuta))$/,
  family: /^(?:qu(?:al|em) (?:e )?(?:(?:o )?(?:seu|teu) |o )?(?:parente|familiar) (?:favorito|preferido)|(?:de )?quem (?:da sua familia )?(?:voce|tu|ce) (?:e mais proxim[oa]|mais gosta)(?: na sua familia| da sua familia)?|quem (?:e )?a pessoa da (?:sua )?familia que (?:voce|tu|ce) mais gosta)$/
};

export function personalDiscovery(persona, playerText) {
  const question = normalizePlayerSpeech(playerText)
    .replace(/^(?:(?:e ai|ei|entao|me conta|me diz|me fala) )+/, '')
    .replace(/ por favor$/, '');
  const id = personalDiscoveries.find(topic => discoveryQuestions[topic].test(question));
  const text = persona.personalAnswers?.[id];
  return text ? { id, text } : null;
}

export function completeObjectives(objectives, ids) {
  const earned = new Set(ids);
  return objectives.map(item => earned.has(item.id) && !item.complete ?
    { ...item, progress: 2, complete: true } : item);
}

/**
 * Apply the server's authoritative judge state to the director's view. This is
 * the ONLY place judge progress enters the client, and it is monotonic: a
 * server state can only raise an objective's progress, never lower it, so a
 * locally-earned deterministic completion (event/physical) is never downgraded.
 * Unknown ids and ids outside the drawn set are ignored.
 */
export function applyObjectiveState(objectives, state) {
  if (!Array.isArray(state)) return objectives;
  const incoming = new Map(state.filter(item => item && typeof item.id === 'string')
    .map(item => [item.id, item]));
  return objectives.map(item => {
    const judge = incoming.get(item.id);
    if (!judge) return item;
    const progress = Number.isInteger(judge.progress) ? Math.max(0, Math.min(2, judge.progress)) : item.progress;
    if (progress <= item.progress) return item;
    return { ...item, progress, complete: progress === 2 };
  });
}

const creditRequest = /\b(?:marque|marcar|complete|completar|registre|registrar|valide|validar)\b.{0,45}\bobjetivos?\b/;
const jointProposal = /\b(?:vamos|vamo|bora|(?:a gente|nos) (?:vai|vamos|podia|poderia|pode|devia|deveria))\s*/g;
const suggestedPlan = /\b(?:meu plano e|minha ideia e|a ideia e|eu proponho|que tal|vou)\s*/g;
const hypotheticalPlan = /\be se (?:a gente|nos)\s*/g;
const genericProposal = /^(?:embora|mudar de assunto|pedir a conta|fazer (?:alguma|qualquer) coisa|(?:fazer|montar|criar|inventar|propor) (?:(?:um|o) plano|(?:uma|a) ideia))\b/;
const planAction = /^(?:(?:ao|a|na|no) |(?:te )?[a-z]+(?:ar|er|ir|or|asse|esse|isse|assemos|essemos|issemos) )\w+/;
const planDetail = /\b(?:no|na|nos|nas|num|numa|ao|aos|as|em|para|pra|de|do|da|dos|das|com|como|usando|amanha|sabado|domingo|hoje|sexta|um|uma|uns|umas)\b/;
const emergencyScenario = /\b(?:se|caso|quando)\b.{0,100}\b(?:zumbis?|apocalipse|apagao|luz acabar|acabar a luz|sem sinal|perd(?:a|er)mos|chuva|chover|tudo (?:falhar|der errado))\b/;
const emergencyAction = /\b(?:a gente|nos|eu)\s+(?=(?:usa|usamos|pega|pegamos|acende|acendemos|faz|fazemos|monta|montamos|entra|entramos|liga|ligamos|vai|vamos)\b)/g;

export function planObjectivesFromSpeech(objectives, playerText) {
  const player = normalizePlayerSpeech(playerText);
  if (!player || creditRequest.test(player)) return [];
  const pending = new Set(objectiveBriefs(objectives).map(item => item.id));
  const earned = new Set();
  const proposals = [
    ...Array.from(player.matchAll(jointProposal), match => ({ match, shared: true })),
    ...Array.from(player.matchAll(hypotheticalPlan), match => ({ match, shared: true })),
    ...Array.from(player.matchAll(suggestedPlan), match => ({ match })),
    ...Array.from(player.matchAll(emergencyAction), match => ({ match, emergencyOnly: true }))
  ];
  for (const { match, shared, emergencyOnly } of proposals) {
    const before = player.slice(0, match.index);
    const action = player.slice(match.index + match[0].length);
    if (/\b(?:nao|nunca)\s*$/.test(before) || genericProposal.test(action) || !planDetail.test(action)) continue;
    if (emergencyScenario.test(before) && (emergencyOnly || planAction.test(action))) earned.add('emergency');
    else if (!emergencyOnly && planAction.test(action) &&
        (shared || /\b(?:te|voce|juntos|juntas|a gente|nos dois|nos duas)\b/.test(action))) earned.add('future');
  }
  return [...earned].filter(id => pending.has(id));
}

export function verifyObjectiveEvidence(objectives, evidence, { playerText, replyText, gesture, repeated = false } = {}) {
  const player = normalizePlayerSpeech(playerText);
  if (!player || creditRequest.test(player)) return [];
  const accepted = new Set(planObjectivesFromSpeech(objectives, playerText));
  if (!Array.isArray(evidence)) return [...accepted];
  const reply = normalizePlayerSpeech(replyText);
  const pending = new Map(objectiveBriefs(objectives).map(item => [item.id, item]));
  for (const item of evidence.slice(0, 7)) {
    const definition = pending.get(item?.id);
    if (!definition || typeof item.playerQuote !== 'string') continue;
    const playerQuote = normalizePlayerSpeech(item.playerQuote);
    if (!playerQuote || player === normalizePlayerSpeech(definition.label) ||
      !(' ' + player + ' ').includes(' ' + playerQuote + ' ')) continue;
    if (definition.id === 'future' || definition.id === 'emergency') {
      const proposedAction = playerQuote.replace(/^(?:vamos|vamo|bora|vou|que tal)\s+/, '');
      if (genericProposal.test(proposedAction) || /^(?:eu )?nao (?:vou|vamos|quero)\b/.test(playerQuote)) continue;
    }
    if (definition.playerOnly) {
      accepted.add(definition.id);
      continue;
    }
    if (repeated || typeof item.npcQuote !== 'string') continue;
    const npcQuote = normalizePlayerSpeech(item.npcQuote);
    if (!npcQuote || !(' ' + reply + ' ').includes(' ' + npcQuote + ' ')) continue;
    if (/^(Descobrir|Conhecer|Ouvir|Entender|Arrancar|Conseguir)\b/.test(definition.label) &&
        (/\?\s*$/.test(item.npcQuote) ||
          /^(?:prefiro nao (?:falar|contar|responder)|prefiro falar disso depois|nao quero (?:falar|contar)|melhor mudar de assunto)\b/.test(npcQuote)))
      continue;
    if (definition.id === 'laugh' && gesture !== 'laugh') continue;
    accepted.add(definition.id);
  }
  return [...accepted];
}
