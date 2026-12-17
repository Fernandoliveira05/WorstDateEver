// World events have no on-screen label, notice, countdown, cue or flash:
// every event happens in the scene and the date reacts through her normal
// spoken line/subtitle. Only non-visual placement metadata remains.
export const EVENT_PRESENTATION = Object.freeze({
  water_spill: { anchor: [-.34, 1.17, -.20], gesture: 'startle' },
  wrong_order: { anchor: [.23, 1.18, -.20], gesture: 'shrug' },
  loud_guest: { anchor: [-2.9, 1.95, -1.3], gesture: 'look_away' },
  bathroom_mishap: { anchor: [-5.08, 2.48, -6.12], gesture: 'look_away' },
  dropped_menu: { anchor: [0, 1.13, .12], gesture: 'startle',
    arcDrop: .98, arcForward: .38 },
  awkward_friend: { anchor: [1.18, 1.83, -2.7], gesture: 'look_away' },
  dog_poop: { anchor: [0, 1.05, -3.35], gesture: 'look_away' },
  bird_heist: { anchor: [0.12, 0.9, -0.2], gesture: 'look_away' }
});

export const EVENT_VISUAL_STYLE = Object.freeze({});

/** Events never draw a title/notice/countdown cue, for any event. */
export function eventCueState() {
  return null;
}

export function eventArcPlacement(beat) {
  if (!beat?.definition || beat.phase === 'qte') return { drop: 0, forward: 0 };
  if (!['qte', 'animate', 'choice_window'].includes(beat.phase)) return { drop: 0, forward: 0 };
  const style = EVENT_PRESENTATION[beat.definition.visual ?? beat.definition.id];
  return { drop: style?.arcDrop ?? 0, forward: style?.arcForward ?? 0 };
}
