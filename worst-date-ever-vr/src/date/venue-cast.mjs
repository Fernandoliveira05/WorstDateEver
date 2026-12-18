/**
 * Per-venue character casting.
 *
 * Every venue has its own staff models. A model that serves as staff in one
 * venue may never be cast as staff in another venue (or twice in one scene):
 *
 *   sushi  — Kenji/Yuki (Japanese restaurant staff)
 *   bistro — Tiago/BiaWaitress (Cantina da Nonna staff)
 *   bar    — BarGuest/BarBlond (the bar's own people; the team has no
 *            bar-specific waiter/waitress model yet, so BarBlond is the server
 *            and BarGuest keeps the counter)
 *   picnic — no table server and no staff model at all (the park kiosk vendor
 *            uses a non-staff model)
 *
 * Slots 1..3 are the ambient extras, slot 4 is the counter attendant, slot 5
 * is the table server and `visitor` is the hidden event visitor. The date is
 * slot 0 and comes from DATE_CHARACTER_MODELS.
 */
export const CHARACTER_MODELS = Object.freeze([
  'bia', 'cowgirl', 'roxo', 'topete',
  'tiago', 'biawaitress', 'kenji', 'yuki',
  'barguest', 'barblond', 'parkredhead', 'parkcap'
]);

export const DATE_MODEL_BY_VENUE = Object.freeze({
  sushi: 'topete',
  bistro: 'bia',
  bar: 'cowgirl',
  picnic: 'roxo'
});

export const VENUE_CAST = Object.freeze({
  sushi: Object.freeze({
    1: 'parkredhead', 2: 'parkcap', 3: 'bia',
    4: 'kenji', 5: 'yuki', visitor: 'roxo'
  }),
  bistro: Object.freeze({
    1: 'parkredhead', 2: 'parkcap', 3: 'cowgirl',
    4: 'tiago', 5: 'biawaitress', visitor: 'topete'
  }),
  bar: Object.freeze({
    1: 'parkredhead', 2: 'parkcap', 3: 'bia',
    4: 'barguest', 5: 'barblond', visitor: 'topete'
  }),
  // No slot 5: the picnic has no table server. Slot 4 is the park kiosk
  // vendor, using the bar date's model (not a staff model from a restaurant).
  picnic: Object.freeze({
    1: 'parkredhead', 2: 'bia', 3: 'parkcap',
    4: 'cowgirl', visitor: 'topete'
  })
});

export const VENUE_JOGGERS = Object.freeze({
  picnic: Object.freeze(['kenji', 'yuki'])
});

/** Staff roles per venue; `null` means the venue has no such staff role. */
export const VENUE_STAFF = Object.freeze({
  sushi: Object.freeze({ counter: 'kenji', server: 'yuki' }),
  bistro: Object.freeze({ counter: 'tiago', server: 'biawaitress' }),
  bar: Object.freeze({ counter: 'barguest', server: 'barblond' }),
  picnic: Object.freeze({ counter: null, server: null })
});

export const STAFF_MODELS_BY_VENUE = Object.freeze(
  Object.fromEntries(Object.entries(VENUE_STAFF).map(([venue, roles]) =>
    [venue, Object.freeze(Object.values(roles).filter(Boolean))]))
);

export function venueCastFor(venueKey) {
  return VENUE_CAST[venueKey] ?? {};
}

export function staffRoleModel(venueKey, role) {
  return VENUE_STAFF[venueKey]?.[role] ?? null;
}

/**
 * Ordered character names for slots 0..4/5 (index = actor slot). The visitor,
 * dog and park joggers are loaded separately by the venue.
 */
export function actorKeysForVenue(venueKey) {
  const cast = venueCastFor(venueKey);
  const keys = [DATE_MODEL_BY_VENUE[venueKey]];
  for (let slot = 1; slot <= 5; slot++) {
    if (!cast[slot]) break;
    keys.push(cast[slot]);
  }
  return keys;
}

/** Every human model shown in one venue scene (date, extras, visitor, joggers). */
export function venueModels(venueKey) {
  const cast = venueCastFor(venueKey);
  return [
    DATE_MODEL_BY_VENUE[venueKey],
    ...Object.keys(cast).filter(key => key !== 'visitor').sort((a, b) => Number(a) - Number(b))
      .map(key => cast[key]),
    ...(cast.visitor ? [cast.visitor] : []),
    ...(VENUE_JOGGERS[venueKey] ?? [])
  ];
}

/** List of casting-rule violations (empty when the cast table is valid). */
export function castProblems(cast = VENUE_CAST, joggers = VENUE_JOGGERS) {
  const problems = [];
  const staffOwner = new Map();
  for (const [venue, roles] of Object.entries(VENUE_STAFF)) {
    for (const [role, model] of Object.entries(roles)) {
      if (!model) continue;
      if (!CHARACTER_MODELS.includes(model)) problems.push(`${venue} ${role}: unknown model ${model}`);
      const previous = staffOwner.get(model);
      if (previous) problems.push(`${model} is staff in both ${previous} and ${venue}`);
      else staffOwner.set(model, venue);
      // The staff slot in the cast must agree with the staff table.
      const slot = role === 'counter' ? 4 : role === 'server' ? 5 : null;
      if (slot != null && cast[venue]?.[slot] !== model)
        problems.push(`${venue} slot ${slot} is ${cast[venue]?.[slot]} but ${role} is ${model}`);
    }
  }
  for (const [venue, entry] of Object.entries(cast)) {
    const date = DATE_MODEL_BY_VENUE[venue];
    if (!date) problems.push(`${venue}: no date model`);
    const seen = new Map();
    for (const [slot, model] of Object.entries({ 0: date, ...entry })) {
      if (!CHARACTER_MODELS.includes(model)) {
        problems.push(`${venue} ${slot}: unknown model ${model}`);
        continue;
      }
      if (seen.has(model)) problems.push(`${venue}: ${model} cast twice (${seen.get(model)} and ${slot})`);
      seen.set(model, slot);
    }
    // Staff models belong to their own venue only.
    for (const [model, owner] of staffOwner) {
      if (owner !== venue && Object.values(entry).includes(model))
        problems.push(`${venue}: staff model ${model} from ${owner} used as a cast member`);
    }
    if (venue === 'picnic') {
      if (entry[5]) problems.push('picnic: must not have a table server (slot 5)');
      for (const model of staffOwner.keys())
        if (Object.values(entry).includes(model))
          problems.push(`picnic: must not use restaurant staff model ${model}`);
      const locals = new Set([date, ...Object.values(entry)]);
      for (const model of joggers.picnic ?? []) {
        if (locals.has(model)) problems.push(`picnic: jogger ${model} duplicates a cast member`);
        if (!CHARACTER_MODELS.includes(model)) problems.push(`picnic: unknown jogger ${model}`);
      }
    } else {
      if (entry[5] !== VENUE_STAFF[venue]?.server)
        problems.push(`${venue}: slot 5 must be the venue server`);
      if (entry[4] !== VENUE_STAFF[venue]?.counter)
        problems.push(`${venue}: slot 4 must be the venue counter attendant`);
    }
  }
  return problems;
}
