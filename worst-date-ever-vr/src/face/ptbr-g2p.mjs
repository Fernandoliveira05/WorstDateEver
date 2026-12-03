/**
 * Rule-based Brazilian Portuguese grapheme-to-phoneme conversion.
 *
 * The output is deliberately small and ASCII/Unicode-IPA-ish rather than a
 * full linguistic transcription: it only needs to be good enough to drive a
 * viseme model, and every phoneme keeps a [start, end) span in the *original*
 * source string so character-level timestamps from ElevenLabs can be reused
 * without re-tokenising the caption.
 *
 * Phoneme inventory produced here
 *   vowels       a e i o u ɛ ɔ ə
 *   nasal vowels ã ẽ ĩ õ ũ
 *   glides       j w
 *   consonants   p b t d k g f v s z ʃ ʒ m n ɲ l ʎ ɾ ʁ tʃ dʒ
 *   pauses       |  (comma / short)   ‖  (period, ? ! … / long)
 *
 * Examples:
 *   "Oi, tudo bem?" -> o j | t u d u b ẽ j ‖
 *   "Chega."       -> ʃ e g a ‖
 *   "trabalho"     -> t ɾ a b a ʎ u
 */
const SHORT_PAUSE = '|';
const LONG_PAUSE = '‖';

const VOWEL_ACCENTS = {
  'á': 'a', 'à': 'a', 'â': 'a', 'ä': 'a',
  'é': 'ɛ', 'è': 'ɛ', 'ê': 'e', 'ë': 'e',
  'í': 'i', 'ì': 'i', 'î': 'i', 'ï': 'i',
  'ó': 'ɔ', 'ò': 'ɔ', 'ô': 'o', 'ö': 'o',
  'ú': 'u', 'ù': 'u', 'û': 'u', 'ü': 'u',
  'ã': 'ã', 'õ': 'õ'
};

const NASAL = { a: 'ã', e: 'ẽ', i: 'ĩ', o: 'õ', u: 'ũ', 'ɛ': 'ẽ', 'ɔ': 'õ' };

const LETTER = /[a-záàâãäéèêëíìîïóòôõöúùûüçñ]/;
const SPACE = /\s/;
const DIGIT = /[0-9]/;

export const PAUSE_DURATIONS = { [SHORT_PAUSE]: 0.16, [LONG_PAUSE]: 0.45 };
export { SHORT_PAUSE, LONG_PAUSE };

const isLetter = ch => Boolean(ch) && LETTER.test(ch);
const isSpace = ch => Boolean(ch) && SPACE.test(ch);
const isDigit = ch => Boolean(ch) && DIGIT.test(ch);

/** Base vowel for a letter, or null when the letter is not a vowel. */
export function vowelBase(ch) {
  if (!ch) return null;
  if ('aeiou'.includes(ch)) return ch;
  return VOWEL_ACCENTS[ch] ?? null;
}

/** True for oral or nasal vowels. */
export function isVowel(ch) {
  return vowelBase(ch) !== null;
}

const isPunct = ch => Boolean(ch) && /[.,!?;:…—–-]/.test(ch);

/** Voiced consonants in Portuguese that make a preceding `s` into [z]. */
const VOICED = new Set(['b', 'd', 'g', 'l', 'm', 'n', 'r', 'v', 'z', 'ʒ']);

function wordStartAt(text, index) {
  return index === 0 || !isLetter(text[index - 1]);
}

function wordEndAt(text, index) {
  return index + 1 >= text.length || !isLetter(text[index + 1]);
}

/** True for word-final `e`/`o`, optionally before a plural `s`. */
function finalVowelAt(text, index) {
  if (wordEndAt(text, index)) return true;
  return text[index + 1] === 's' && wordEndAt(text, index + 1);
}

/**
 * If the vowel at `index` is followed by a coda m/n, returns that coda index.
 * An `h` between the nasal letter and the next vowel is silent, so `senhor`
 * keeps its n as an onset (se-nhor), while `gente` closes the vowel (gẽ-tʃi).
 */
function nasalCodaAt(text, index) {
  const first = text[index + 1];
  if (first !== 'm' && first !== 'n') return -1;
  let next = index + 2;
  while (text[next] === 'h') next++;
  if (next >= text.length) return index + 1;
  const after = text[next];
  if (isSpace(after) || isPunct(after) || isDigit(after)) return index + 1;
  if (isVowel(after) || after === 'y') return -1;
  return index + 1;
}

export function g2p(text) {
  const source = String(text ?? '');
  const src = source.toLowerCase();
  const length = src.length;
  const phonemes = [];

  function push(ph, start, end = start + 1) {
    const from = Math.max(0, Math.min(length, start));
    const to = Math.max(from + 1, Math.min(length, end));
    phonemes.push({ ph, chars: [from, to] });
  }

  let i = 0;
  while (i < length) {
    const ch = src[i];

    if (isSpace(ch)) { i++; continue; }

    if (isDigit(ch)) {
      // Numbers are not expanded: a digit becomes a neutral schwa run so the
      // mouth keeps moving in time without inventing a reading of "R$ 1.299".
      push('ə', i);
      i++;
      continue;
    }

    if (isPunct(ch)) {
      // An ellipsis is one long pause, not three periods.
      if (ch === '.' && src[i + 1] === '.') {
        let end = i + 2;
        while (src[end] === '.') end++;
        push(LONG_PAUSE, i, end);
        i = end;
        continue;
      }
      const long = ch === '.' || ch === '?' || ch === '!' || ch === '…';
      push(long ? LONG_PAUSE : SHORT_PAUSE, i);
      i++;
      continue;
    }

    if (!isLetter(ch)) { i++; continue; }

    // Silent h (ch/lh/nh are consumed as digraphs below).
    if (ch === 'h') { i++; continue; }

    // Digraphs.
    const pair = src.slice(i, i + 2);
    if (pair === 'ch') { push('ʃ', i, i + 2); i += 2; continue; }
    if (pair === 'lh') { push('ʎ', i, i + 2); i += 2; continue; }
    if (pair === 'nh') { push('ɲ', i, i + 2); i += 2; continue; }
    if (pair === 'rr') { push('ʁ', i, i + 2); i += 2; continue; }
    if (pair === 'ss') { push('s', i, i + 2); i += 2; continue; }

    // qu/gu: the u is silent before e/i, a glide elsewhere.
    if ((ch === 'q' || ch === 'g') && src[i + 1] === 'u') {
      const after = src[i + 2];
      const beforeFrontVowel = after === 'e' || after === 'é' || after === 'ê'
        || after === 'i' || after === 'í';
      if (ch === 'q') {
        push('k', i, beforeFrontVowel ? i + 2 : i + 1);
        if (!beforeFrontVowel) push('w', i + 1, i + 2);
      } else {
        push('g', i, beforeFrontVowel ? i + 2 : i + 1);
        if (!beforeFrontVowel) push('w', i + 1, i + 2);
      }
      i += 2;
      continue;
    }

    if (ch === 'ç') { push('s', i); i++; continue; }

    // x: approximate the three common readings.
    if (ch === 'x') {
      const next = src[i + 1];
      if (wordStartAt(src, i)) {
        push('ʃ', i);
      } else if (next && isVowel(next)) {
        const exPrefix = src[i - 1] === 'e' && wordStartAt(src, i - 1);
        push(exPrefix ? 'z' : 'ʃ', i);
      } else {
        push('s', i);
      }
      i++;
      continue;
    }

    // c/g before front vowels.
    if (ch === 'c') {
      const next = src[i + 1];
      const front = next === 'e' || next === 'é' || next === 'ê' || next === 'i' || next === 'í';
      push(front ? 's' : 'k', i);
      i++;
      continue;
    }
    if (ch === 'g') {
      const next = src[i + 1];
      const front = next === 'e' || next === 'é' || next === 'ê' || next === 'i' || next === 'í';
      push(front ? 'ʒ' : 'g', i);
      i++;
      continue;
    }

    // s/z voicing (approximate): intervocalic s and s before a voiced
    // consonant become [z]; final z devoices to [s].
    if (ch === 's') {
      const prev = src[i - 1];
      const next = src[i + 1];
      const voiced = (prev && isVowel(prev) && next && isVowel(next))
        || (next && VOICED.has(next));
      push(voiced ? 'z' : 's', i);
      i++;
      continue;
    }
    if (ch === 'z') {
      push(wordEndAt(src, i) ? 's' : 'z', i);
      i++;
      continue;
    }

    // t/d palatalise before i and before a word-final e: tʃi, dʒi.
    if (ch === 't' || ch === 'd') {
      const next = src[i + 1];
      const beforeI = next === 'i' || next === 'í';
      const beforeFinalE = next === 'e' && finalVowelAt(src, i + 1);
      if (beforeI || beforeFinalE) {
        push(ch === 't' ? 'tʃ' : 'dʒ', i, i + 2);
        if (beforeFinalE) push('i', i + 1, i + 2);
        i += 2;
        continue;
      }
      push(ch, i);
      i++;
      continue;
    }

    if (ch === 'm' || ch === 'n') { push(ch, i); i++; continue; }

    if (ch === 'l') {
      push(wordEndAt(src, i) ? 'w' : 'l', i);
      i++;
      continue;
    }

    if (ch === 'r') {
      const prev = src[i - 1];
      const strong = wordStartAt(src, i) || prev === 'n' || prev === 'l' || prev === 's';
      push(strong ? 'ʁ' : 'ɾ', i);
      i++;
      continue;
    }

    if (ch === 'y') { push('j', i); i++; continue; }
    if (ch === 'w') { push('w', i); i++; continue; }
    if (ch === 'j') { push('ʒ', i); i++; continue; }

    // Vowels, including nasal accents and nasal codas.
    const base = vowelBase(ch);
    if (base) {
      const nasalAccent = ch === 'ã' || ch === 'õ';
      const next = src[i + 1];

      if (nasalAccent) {
        // ão -> ãw, ãe -> ãj.
        if (next === 'o') {
          push(ch, i);
          push('w', i + 1, i + 2);
          i += 2;
          continue;
        }
        if (next === 'e') {
          push(ch, i);
          push('j', i + 1, i + 2);
          i += 2;
          continue;
        }
        push(ch, i);
        i++;
        continue;
      }

      // a + o at the end of a word is the ão diphthong.
      if (ch === 'a' && next === 'o' && finalVowelAt(src, i + 1)) {
        push('ã', i);
        push('w', i + 1, i + 2);
        i += 2;
        continue;
      }

      const coda = nasalCodaAt(src, i);
      if (coda > i) {
        const nasal = NASAL[base];
        push(nasal, i, coda + 1);
        // Final em/im end in a [j] off-glide, am/om/um in [w].
        if (wordEndAt(src, coda)) {
          push(base === 'e' || base === 'i' || base === 'ɛ' ? 'j' : 'w', coda, coda + 1);
        }
        i = coda + 1;
        continue;
      }

      // i/u after another vowel are glides: oi -> oj, eu -> ew. Accented
      // í/ú stay vowels because they usually mark a stressed hiatus (país).
      const preceding = src[i - 1];
      const glide = (ch === 'i' || ch === 'u') && preceding && isVowel(preceding);
      if (glide) {
        push(ch === 'i' ? 'j' : 'w', i);
        i++;
        continue;
      }

      let vowel = base;
      if (ch === 'e' && finalVowelAt(src, i)) vowel = 'i';
      if (ch === 'o' && finalVowelAt(src, i)) vowel = 'u';
      push(vowel, i);
      i++;
      continue;
    }

    // Everything else (b, p, d, f, v, k, ...) is already a useful symbol.
    push(ch === 'q' ? 'k' : ch, i);
    i++;
  }

  return phonemes;
}

export default g2p;
