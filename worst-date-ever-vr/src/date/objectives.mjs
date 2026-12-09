export const DATE_DURATION_SECONDS = 7 * 60;

export const DATE_STAGES = Object.freeze([
  { id: 'opening', label: 'Começo', until: 90 },
  { id: 'middle', label: 'Meio', until: 300 },
  { id: 'closing', label: 'Fim', until: DATE_DURATION_SECONDS }
]);

export const OBJECTIVE_POOL = Object.freeze([
  { id: 'work', label: 'Descobrir com o que trabalha', patterns: /\b(trabalho|trabalha|profiss[aã]o|emprego|carreira|faculdade|estuda|curso)\b/i },
  { id: 'fear', label: 'Descobrir um medo ou insegurança', patterns: /\b(medo|medos|receio|insegur[oa]|assusta|pavor|teme|vergonha)\b/i },
  { id: 'family', label: 'Conhecer alguém importante', patterns: /\b(fam[ií]lia|m[aã]e|pai|irm[aã]o|irm[aã]|av[oó]|amig[oa]|cachorro|cavalo)\b/i },
  { id: 'desire', label: 'Descobrir um sonho ou vontade', patterns: /\b(sonho|sonhos|vontade|gostaria|futuro|plano|planeja|queria|desejo)\b/i },
  { id: 'past', label: 'Entender uma história do passado', patterns: /\b(ex|relacionamento|namor[oa]|t[eé]rmino|terminou|passado|antes|hist[oó]ria)\b/i },
  { id: 'self', label: 'Compartilhar algo verdadeiro sobre você', patterns: /\b(eu|meu|minha|comigo|quando eu|na minha|eu gosto|eu tenho|eu sou)\b/i },
  { id: 'chemistry', label: 'Construir uma pequena intimidade', patterns: /\b(gostei|adorei|bonit[oa]|lind[oa]|engra[cç]ad[oa]|sorriso|juntos|um dia|vamos|combina)\b/i },
  { id: 'embarrassment', label: 'Arrancar uma história vergonhosa', patterns: /\b(mico|vergonha|paguei|pagar mico|constrangedor|rid[ií]culo|pior encontro)\b/i },
  { id: 'food', label: 'Descobrir o pedido impossível', patterns: /\b(comida|comer|prato|pedido|card[aá]pio|sobremesa|bebida|fome|cozinha)\b/i },
  { id: 'place', label: 'Descobrir um lugar que marcou', patterns: /\b(lugar|cidade|viaj|praia|pa[ií]s|morar|morava|bairro|restaurante)\b/i },
  { id: 'music', label: 'Encontrar uma música em comum', patterns: /\b(m[uú]sica|banda|cantor|show|playlist|dan[cç]ar|sertanejo|funk|rock)\b/i },
  { id: 'habit', label: 'Descobrir um hábito estranho', patterns: /\b(man[ií]a|h[aá]bito|sempre fa[cç]o|costumo|obsess[aã]o|rotina|esquisit)\b/i },
  { id: 'laugh', label: 'Fazer a pessoa rir de verdade', patterns: /\b(rir|risada|piada|engra[cç]ad|humor|gargalhada|bobagem)\b/i },
  { id: 'future', label: 'Inventar um plano absurdo para vocês', patterns: /\b(plano|imagina|imaginem|um dia|vamos fazer|futuro|aventura|viagem)\b/i },
  { id: 'compliment', label: 'Fazer um elogio que não seja genérico', patterns: /\b(reparei|gostei do seu|seu jeito|seu sorriso|bonit|lind|interessante|diferente)\b/i },
  { id: 'opinion', label: 'Discordar sem transformar em debate', patterns: /\b(discordo|discordar|opini[aã]o|acho que n[aã]o|concordo|pol[eê]mica|discutir)\b/i },
  { id: 'pet', label: 'Descobrir por quem a pessoa faria loucura', patterns: /\b(pet|cachorro|gato|animal|cavalo|bicho|resgat)\b/i },
  { id: 'secret', label: 'Conseguir uma confissão pequena', patterns: /\b(segredo|confesso|confiss[aã]o|ningu[eé]m sabe|sinceramente|admito)\b/i },
  { id: 'ritual', label: 'Criar um ritual bobo para o encontro', patterns: /\b(ritual|brinde|sa[uú]de|sempre que|promete|combinado|senha)\b/i },
  { id: 'kindness', label: 'Fazer algo gentil sem fazer discurso', patterns: /\b(cuidado|ajudo|ajudar|gentil|obrigad|prote|calma|respeito)\b/i },
  { id: 'childhood', label: 'Descobrir uma lembrança de infância', patterns: /\b(inf[aâ]ncia|crian[cç]a|escola|brincava|brinquedo|desenho|cresci)\b/i },
  { id: 'talent', label: 'Descobrir um talento completamente inútil', patterns: /\b(talento|sei fazer|habilidade|truque|imito|imita[cç][aã]o|malabarismo)\b/i },
  { id: 'guiltypleasure', label: 'Confessar um prazer meio vergonhoso', patterns: /\b(v[íi]cio|culpa|vergonhoso|vergonhosa|reality|novela|fofoca|cringe)\b/i },
  { id: 'morning', label: 'Descobrir como começa um dia ruim', patterns: /\b(man[hãa]|acordo|acordar|despertador|caf[eé]|sono|dormir|ressaca)\b/i },
  { id: 'superpower', label: 'Escolher um superpoder péssimo', patterns: /\b(superpoder|poder|invis[ií]vel|teletransporte|voar|her[oó]i|vil[aã]o)\b/i },
  { id: 'conspiracy', label: 'Criar uma teoria da conspiração inofensiva', patterns: /\b(teoria|conspira[cç][aã]o|acredito que|segredo do|aliens?|alien[ií]gena|ma[cç]onaria)\b/i },
  { id: 'nickname', label: 'Inventar um apelido que pegaria', patterns: /\b(apelido|chamavam|nome|alcunha|codinome|batizar)\b/i },
  { id: 'badidea', label: 'Propor uma ideia claramente ruim', patterns: /\b(m[aá] ideia|ideia ruim|absurdo|absurda|perigoso|perigosa|n[aã]o devia|proibido)\b/i },
  { id: 'dance', label: 'Descobrir uma dança que a pessoa faria', patterns: /\b(dan[cç]a|dan[cç]ar|coreografia|passinho|rebolar|balada|pista)\b/i },
  { id: 'weather', label: 'Encontrar um assunto que sempre rende reclamação', patterns: /\b(calor|frio|chuva|tempo|clima|tr[aâ]nsito|fila|barulho|reclamar)\b/i },
  { id: 'collection', label: 'Descobrir uma coleção que não deveria existir', patterns: /\b(cole[cç][aã]o|colecion|guardar|miniatura|caneca|ím[aã]|im[aã]|carta|chaveiro)\b/i },
  { id: 'travelfail', label: 'Ouvir uma história de viagem que deu errado', patterns: /\b(viagem|viajando|aeroporto|hotel|mala|perdi|perder|turista|passaporte)\b/i },
  { id: 'movie', label: 'Descobrir o filme que a pessoa defende demais', patterns: /\b(filme|s[eé]rie|cinema|ator|atriz|final|spoiler|assistir|maratona)\b/i },
  { id: 'book', label: 'Descobrir um livro que mudou alguma coisa', patterns: /\b(livro|ler|leitura|romance|autor|biblioteca|p[aá]gina|hist[oó]ria)\b/i },
  { id: 'nicknameforus', label: 'Dar um nome ridículo para este encontro', patterns: /\b(nomear|nome para|nome desse|encontro|date|encontro ruim|t[ií]tulo)\b/i },
  { id: 'redflag', label: 'Admitir uma bandeira vermelha pequena', patterns: /\b(bandeira vermelha|red flag|defeito|mania|ci[uú]me|atraso|mentira|problema)\b/i },
  { id: 'greenflag', label: 'Revelar uma qualidade inesperada', patterns: /\b(qualidade|ponto forte|gentileza|paciente|leal|organizado|organizada|cuidadoso|cuidadosa)\b/i },
  { id: 'dare', label: 'Aceitar um desafio social minúsculo', patterns: /\b(desafio|coragem|aposta|duvido|ousa|ousadia|desafiozinho|topa)\b/i },
  { id: 'sound', label: 'Imitar um som sem contexto', patterns: /\b(som|imitar|imita[cç][aã]o|barulho|voz|grunhido|onomatopeia)\b/i },
  { id: 'complaint', label: 'Descobrir uma implicância muito específica', patterns: /\b(odeio|detesto|implic[aâ]ncia|irrita|irritante|n[aã]o suporto|insuport[aá]vel)\b/i },
  { id: 'dreamjob', label: 'Inventar uma profissão que deveria existir', patterns: /\b(profiss[aã]o|emprego|trabalho|especialista|consultor|consultora|inventar|deveria existir)\b/i },
  { id: 'emergency', label: 'Montar um plano para sobreviver a uma situação boba', patterns: /\b(plano|sobreviver|emerg[eê]ncia|apocalipse|zumbi|perdido|perdida|sem sinal|situa[cç][aã]o)\b/i },
  { id: 'snack', label: 'Escolher o lanche oficial da noite', patterns: /\b(lanche|salgadinho|batata|pizza|brigadeiro|coxinha|pipoca|biscoito|doce)\b/i },
  { id: 'unpopular', label: 'Defender uma opinião culinária indefensável', patterns: /\b(opini[aã]o|pol[eê]mica|abacaxi|pizza|ketchup|maionese|coentro|comida|gosto)\b/i },
  { id: 'signal', label: 'Criar um sinal secreto para pedir socorro', patterns: /\b(sinal|socorro|senha|c[oó]digo|piscad|gesto|salvar|ajuda)\b/i },
  { id: 'futurepet', label: 'Escolher um animal improvável para adotar', patterns: /\b(adotar|ado[cç][aã]o|animal|pet|cabra|pato|porco|capivara|cobra)\b/i },
  { id: 'fashion', label: 'Descobrir uma escolha de roupa questionável', patterns: /\b(roupa|vestir|vestido|camisa|sapato|moda|look|fantasia|bermuda)\b/i },
  { id: 'locallegend', label: 'Inventar uma lenda urbana do bairro', patterns: /\b(lenda|urbana|bairro|pr[eé]dio|vizinho|fantasma|assombra[cç][aã]o|hist[oó]ria)\b/i }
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

export function selectObjectives(seed = 1) {
  const random = seededRandom(seed);
  return [...OBJECTIVE_POOL].sort(() => random() - .5).slice(0, 7);
}

export function objectiveDefinition(id) {
  return OBJECTIVE_POOL.find(objective => objective.id === id) ?? null;
}

export function createObjectiveState(seed = 1) {
  return selectObjectives(seed).map(({ id }) => ({ id, progress: 0, complete: false }));
}

export function dateStage(seconds = 0) {
  return DATE_STAGES.find(stage => seconds < stage.until)?.id ?? 'closing';
}

export function objectiveProgress(objectives = []) {
  return objectives.filter(objective => objective.complete || objective.progress >= 2).length;
}

function bump(objective, amount = 1) {
  const progress = Math.min(2, objective.progress + amount);
  return { ...objective, progress, complete: progress >= 2 };
}

/**
 * Objectives are intentionally forgiving: a topic is discovered after two
 * useful touches, not after one keyword. The LLM supplies the reply, while
 * this small deterministic layer keeps the outcome fair and replayable.
 */
export function updateObjectives(objectives, { playerText = '', replyText = '', exchange = 'routine', intent = 'smalltalk', memory = [], ordered = false } = {}) {
  const combined = `${playerText} ${replyText} ${memory.join(' ')}`;
  return objectives.map(current => {
    const definition = objectiveDefinition(current.id);
    if (!definition) return current;
    let amount = definition.patterns.test(combined) ? 1 : 0;
    if (definition.id === 'self' && exchange === 'personal' && playerText.trim()) amount = Math.max(amount, 1);
    if (definition.id === 'chemistry' && (exchange === 'compliment' || intent === 'ask_question')) amount = Math.max(amount, 1);
    if (definition.id === 'work' && /\b(trabalho|profiss[aã]o|emprego|carreira)\b/i.test(replyText)) amount = 2;
    if (definition.id === 'fear' && /\b(medo|insegur|receio|assusta|pavor)\b/i.test(replyText)) amount = 2;
    if (definition.id === 'desire' && /\b(sonho|vontade|futuro|gostaria|plano)\b/i.test(replyText)) amount = 2;
    if (definition.id === 'family' && /\b(fam[ií]lia|m[aã]e|pai|irm[aã]|amig|cachorro|cavalo)\b/i.test(replyText)) amount = 2;
    if (definition.id === 'past' && /\b(ex|relacionamento|namor|t[eé]rmino|passado)\b/i.test(replyText)) amount = 2;
    if (definition.id === 'chemistry' && ordered) amount = Math.max(amount, 1);
    return amount ? bump(current, amount) : current;
  });
}
