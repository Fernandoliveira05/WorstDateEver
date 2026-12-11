// Original fictional characters; consistent venue hooks for phase 2.
export const profiles = Object.freeze([
  {
    id: 'caio', name: 'Caio', gender: 'male', age: 27,
    archetype: 'Esquerdo-macho', location: 'Piquenique no parque', color: '#7ba891',
    bio: 'Filosofia, livros, kombucha e discursos apaixonados.'
  },
  {
    id: 'rafa', name: 'Rafa', gender: 'male', age: 24,
    archetype: 'Menzinho', location: 'Restaurante japones', color: '#74a6d7',
    bio: 'Tenis, carros, negocios, e talvez ainda a ex.'
  },
  {
    id: 'bia', name: 'Bia', gender: 'female', age: 24,
    archetype: 'Paty', location: 'Bistro', color: '#eda6cf',
    bio: 'Trends, fofocas, estetica e um feed impecavel.'
  },
  {
    id: 'luiza', name: 'Luiza', gender: 'female', age: 26,
    archetype: 'Boiadeira', location: 'Barzinho', color: '#dab27e',
    bio: 'Musica sertaneja, rodeio, cavalos e risadas.'
  }
]);

// Only the park picnic date is authored and playable in this slice. Keep the
// restriction in one constant so reverting to the full dating deck is a
// one-line change. Handoff/save compatibility still validates the full catalog
// through the `playableOnly: false` escape hatch below.
export const PLAYABLE = Object.freeze(new Set(['caio']));

export function eligibleProfiles(preference, { playableOnly = true } = {}) {
  let matching;
  if (preference === 'all') matching = [...profiles];
  else if (preference === 'men') matching = profiles.filter(p => p.gender === 'male');
  else if (preference === 'women') matching = profiles.filter(p => p.gender === 'female');
  else return [];
  if (!playableOnly || !matching.length) return matching;
  const available = matching.filter(profile => PLAYABLE.has(profile.id));
  // A preference with no playable match (for example "women" in the park
  // slice) falls back to the authored park date instead of an empty deck.
  return available.length ? available : profiles.filter(profile => PLAYABLE.has(profile.id));
}
