export const WEDDING_VARIANTS = Object.freeze({
  caio: {
    pitch: -.085, sky: 0xf9ead6, fill: 0xfff6db, key: 0xffcf93, ground: 0xc2d7ad,
    confetti: [0x8e4268, 0xbfa13f, 0xeacb74, 0x88ac86, 0xffedd9],
    phrases: [
      'Caio ensaiou uma tese sobre o amor. Na hora do brinde, só disse “fica comigo”.',
      'Vocês brindaram de kombucha. Caio jurou que tinha sido espontâneo. O discurso impresso dizia outra coisa.'
    ]
  },
  rafa: {
    pitch: -.085, sky: 0x8384b4, fill: 0xe2ebff, key: 0xf1d3ff, ground: 0x9a71a1,
    confetti: [0x476bda, 0x9f75dc, 0xffc667, 0x88dcf1, 0xffe9d8],
    phrases: [
      'Rafa tentou posar como se nem estivesse nervoso. Na foto, é ele quem aperta mais forte a sua mão.',
      'Rafa disse que ia fazer um casamento discreto. A pista de dança tinha até iluminação própria.'
    ]
  },
  bia: {
    sky: 0xffe7ee, fill: 0xffecf5, key: 0xffeff6, ground: 0xe5b9d1,
    confetti: [0xe6478e, 0xf481b1, 0xffc1d6, 0xcf98ea, 0xffecc6],
    phrases: [
      'Bia achou a luz perfeita. A foto favorita dela foi a que vocês tiraram rindo, antes da pose.',
      'Bia reparou que você ainda segurava a mão dela fora do enquadramento. Essa parte ficou só entre vocês.'
    ]
  },
  luiza: {
    pitch: -.12, aisleView: .65, sky: 0xf5dfbd, fill: 0xffedcd, key: 0xffc47a, ground: 0xdfb67e,
    confetti: [0xb14854, 0xdd903f, 0xf6c85b, 0x80a67d, 0xffecd4],
    phrases: [
      'Luiza entrou montada no Jorge. Quando ele empinou, a plateia aplaudiu antes mesmo do primeiro flash.',
      'Luiza prometeu uma história curtinha sobre a família. Quando terminou, todo mundo já estava na pista.'
    ]
  }
});

export function weddingPreviewPhrase(matchId, random = Math.random) {
  const phrases = WEDDING_VARIANTS[matchId]?.phrases;
  return phrases?.[Math.floor(random() * phrases.length)];
}
