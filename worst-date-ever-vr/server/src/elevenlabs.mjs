export const EXPRESSIVE_SPEECH_MODEL = 'eleven_v4_turbo';
export const AUDIO_TAGS = [
  'conversational', 'curious', 'warmly', 'hesitant', 'sheepishly', 'restrained',
  'surprised', 'mischievously', 'dryly', 'matter-of-fact', 'excited', 'softly',
  'laughs', 'chuckles', 'clears throat', 'sighs', 'whispers'
];
const taggedModels = new Set([EXPRESSIVE_SPEECH_MODEL, 'eleven_v4', 'eleven_v3']);
const sentences = new Intl.Segmenter('pt-BR', { granularity: 'sentence' });
const delivery = {
  neutral: 'conversational', warm: 'warmly', curious: 'curious', awkward: 'hesitant',
  embarrassed: 'sheepishly', annoyed: 'restrained', surprised: 'surprised'
};

const personaDelivery = {
  caio: { neutral: 'dryly', embarrassed: 'clears throat' },
  rafa: { warm: 'mischievously', awkward: 'sheepishly' },
  bia: { neutral: 'matter-of-fact', curious: 'mischievously', embarrassed: 'softly' },
  luiza: { neutral: 'warmly', surprised: 'excited', annoyed: 'matter-of-fact' }
};

export function spokenText(text) {
  return text.replace(/\[[^\]]*\]/g, '').replace(/ {2,}/g, ' ').trim();
}

export function elevenLabsRequest(text, emotion, {
  persona, gesture, audioTags, model = EXPRESSIVE_SPEECH_MODEL, voiceSettings
} = {}) {
  let spoken = spokenText(text);
  if (taggedModels.has(model)) {
    const tags = Array.isArray(audioTags) ? [...new Set(audioTags.filter(tag => AUDIO_TAGS.includes(tag)))].slice(0, 2) : [];
    const opening = tags[0] ?? (gesture === 'laugh' ? 'chuckles' :
      personaDelivery[persona]?.[emotion] ?? delivery[emotion] ?? delivery.neutral);
    if (tags[1]) {
      const first = sentences.segment(spoken).containing(0)?.segment;
      if (first && first.length < spoken.length)
        spoken = first.trimEnd() + ' [' + tags[1] + '] ' + spoken.slice(first.length);
    }
    return { text: '[' + opening + '] ' + spoken, model_id: model, language_code: 'pt',
      voice_settings: { stability: 0.5, similarity_boost: 0.75 } };
  }
  return { text: spoken, model_id: model, language_code: 'pt', voice_settings: voiceSettings };
}

export function synthesizeElevenLabs(voice, body, apiKey) {
  const url = new URL('https://api.elevenlabs.io/v1/text-to-speech/' + encodeURIComponent(voice) + '/stream');
  url.searchParams.set('output_format', 'mp3_44100_128');
  return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'xi-api-key': apiKey },
    body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
}
