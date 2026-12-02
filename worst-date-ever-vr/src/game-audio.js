let context;
const players = new Map();
const unlocked = new WeakSet();
const silence = 'data:audio/wav;base64,UklGRsQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YaAAAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICA';

export function outputContext() {
  const AudioContext = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  if (AudioContext && (!context || context.state === 'closed')) context = new AudioContext();
  return context;
}

export function mediaPlayer(channel) {
  if (!players.has(channel)) players.set(channel, new Audio());
  return players.get(channel);
}

export function unlockGameAudio() {
  const output = outputContext();
  if (output && output.state !== 'running') void output.resume().catch(() => {});
  for (const channel of ['speech', 'laugh']) {
    const player = mediaPlayer(channel);
    if (unlocked.has(player) || !player.paused) continue;
    const previous = player.getAttribute('src');
    player.src = silence;
    void player.play().then(() => { unlocked.add(player); }).catch(() => {}).finally(() => {
      if (player.getAttribute('src') !== silence) return;
      player.pause();
      if (previous) player.src = previous;
      else player.removeAttribute('src');
    });
  }
}
