// What hands and controllers may do while the opening captures input in XR.
//
// Controllers keep their deliberate shortcut: hold B/Y to skip the film to the
// phone menu. Tracked hands never skip it, whatever they do: a resting or
// accidental pinch, hands appearing already pinched, the palm-up menu gesture,
// or select/squeeze events. Hands only start the film at the gate and press
// COMEÇAR on the phone.
import { OPENING_STATES, S } from './opening-states.mjs';

const index = state => OPENING_STATES.indexOf(state);

/** True in the timed pre-menu states that a controller skip may cut short. */
export function openingSkippable(state) {
  return index(state) > index(S.INITIALIZING) && index(state) < index(S.MAIN_MENU_IDLE);
}

/**
 * Whether this frame counts toward the hold-to-skip. Only a controller's
 * skip button does; `handSelect` is accepted and deliberately ignored so that
 * callers can pass everything they know without being able to skip by hand.
 */
export function openingSkipHeld({ state, controllerSkipButton = false } = {}) {
  return openingSkippable(state) && Boolean(controllerSkipButton);
}

/** The palm-up pinch menu / objectives gesture is ignored for the whole opening. */
export function palmGestureAllowed({ openingCapturesInput = false } = {}) {
  return !openingCapturesInput;
}

/**
 * Select edge for the opening gate/menu. A hand that first appears already
 * pinched, or whose pinch is still held from before the tracking returned,
 * must not count as a press: the edge needs an observed open->pinched change.
 */
export function createOpeningSelectEdge() {
  let armed = false;
  let held = false;
  return {
    update({ active, select }) {
      if (!active) { armed = false; held = false; return { pressed: false, released: false }; }
      const pressed = Boolean(select) && !held && armed;
      const released = !select && held;
      if (!select) armed = true;
      held = Boolean(select);
      return { pressed, released };
    },
    reset() { armed = false; held = false; }
  };
}
