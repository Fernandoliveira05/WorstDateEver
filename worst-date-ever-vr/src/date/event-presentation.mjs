export const EVENT_PRESENTATION = Object.freeze({
  wrong_order: { title: 'PEDIDO ERRADO', anchor: [.23, 1.18, -.20], gesture: 'shrug' },
  loud_guest: { title: 'GARGALHADA NA MESA AO LADO', anchor: [-2.9, 1.95, -1.3], gesture: 'look_away' }
});

export const EVENT_VISUAL_STYLE = Object.freeze({
  enterSeconds: .3, exitSeconds: .32, lift: .11,
  focusPulseSeconds: .55, pulseScale: 1.035,
  flashSeconds: .38, flashOpacity: .095,
  cueWidth: .72, cueHeight: .23
});

export function eventCueState(beat, time) {
  const style = EVENT_PRESENTATION[beat?.definition?.visual ?? beat?.definition?.id];
  if (!style || !['announce', 'animate', 'choice_window', 'resolve'].includes(beat.phase)) return null;
  const elapsed = Math.max(0, time - beat.at);
  const exit = beat.phase === 'resolve' ? Math.max(0, 1 - (time - beat.resolvedAt) / EVENT_VISUAL_STYLE.exitSeconds) : 1;
  return { ...style, opacity: Math.min(1, elapsed / EVENT_VISUAL_STYLE.enterSeconds) * exit,
    lift: EVENT_VISUAL_STYLE.lift * (1 - Math.min(1, elapsed / EVENT_VISUAL_STYLE.enterSeconds)) };
}
