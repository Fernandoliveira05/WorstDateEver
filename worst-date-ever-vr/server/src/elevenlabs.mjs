const delivery = {
  neutral: 'conversational', warm: 'warmly', curious: 'curious', awkward: 'hesitant',
  embarrassed: 'sheepishly', annoyed: 'restrained', surprised: 'softly surprised'
};

export function elevenLabsRequest(text, emotion) {
  const spoken = text.replace(/\[[^\]]*\]/g, '').replace(/!{2,}/g, '!').trim();
  return {
    text: `[${delivery[emotion] ?? delivery.neutral}] ${spoken}`,
    model_id: 'eleven_v4_turbo', language_code: 'pt',
    voice_settings: { stability: 0.5, similarity_boost: 0.75 }
  };
}

export function synthesizeElevenLabs(voice, body, apiKey) {
  const url = new URL('https://api.elevenlabs.io/v1/text-to-speech/' + encodeURIComponent(voice) + '/stream');
  url.searchParams.set('output_format', 'mp3_44100_128');
  return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'xi-api-key': apiKey },
    body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
}
