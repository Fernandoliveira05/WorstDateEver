/**
 * Scene-wide FIFO speech scheduler.
 *
 * One queue serialises every speaker in a scene: only one line plays at a
 * time, lines play in request order, and a line is never started twice from a
 * duplicate request. The queue is deliberately audio-agnostic: `createNpcSpeech`
 * passes entries with `onStart(done)`, `onCancel(reason)` and `onDrop(reason)`
 * hooks, so the same logic drives the real <audio>/speechSynthesis player and
 * the unit tests.
 *
 * Rules:
 *  - FIFO: pending entries start in `seq` order. A new line is never mixed
 *    into the playing line.
 *  - Event priority: a `date` line with kind `event` locks the scene to the
 *    date until every pending/active date event line has finished. Other
 *    speakers (waiters, ambient NPCs) stay queued, in FIFO order, until then.
 *    A date event line also cancels an in-flight non-date line so the date is
 *    the only voice during her event.
 *  - Stale idle chatter: date lines tagged `idle`/`ambient` are dropped while
 *    an event is active (and pending/playing idle lines are dropped/cancelled
 *    when a date event arrives) instead of being queued behind the event.
 *  - `stop()`/clear removes pending lines and cancels the active one.
 */
export function createSpeechQueue() {
  const pending = [];
  let active = null;
  let explicitEvent = false;
  let sequence = 0;

  const roleOf = item => item.role ?? 'date';
  const kindOf = item => item.kind ?? 'normal';
  const isDate = item => roleOf(item) === 'date';
  const isEvent = item => kindOf(item) === 'event';
  const isIdle = item => kindOf(item) === 'idle' || kindOf(item) === 'ambient';

  const hasDateEvent = () =>
    Boolean(active && isDate(active) && isEvent(active)) ||
    pending.some(entry => isDate(entry) && isEvent(entry));

  const eventLocked = () => explicitEvent || hasDateEvent();

  function notify(entry, hook, reason) {
    try { entry[hook]?.(reason); } catch { /* a dead player must not wedge the queue */ }
  }

  function cancelActive(reason) {
    if (!active) return null;
    const entry = active;
    active = null;
    notify(entry, 'onCancel', reason);
    return entry;
  }

  function pump() {
    if (active) return;
    const locked = eventLocked();
    const index = pending.findIndex(entry => !locked || isDate(entry));
    if (index < 0) return;
    const [entry] = pending.splice(index, 1);
    active = entry;
    let finished = false;
    const done = () => {
      if (finished || active !== entry) return;
      finished = true;
      active = null;
      // The lock was held for the date's event line(s); release it once the
      // last queued event line has finished.
      if (isDate(entry) && isEvent(entry) && !hasDateEvent()) explicitEvent = false;
      pump();
    };
    try { entry.onStart(done); }
    catch { done(); }
  }

  function enqueue(entry) {
    const item = { ...entry, seq: ++sequence };
    if (isDate(item) && isEvent(item)) {
      for (let i = pending.length - 1; i >= 0; i--) {
        const queued = pending[i];
        if (isDate(queued) && isIdle(queued)) {
          pending.splice(i, 1);
          notify(queued, 'onDrop', 'stale-idle');
        }
      }
      if (active && isDate(active) && isIdle(active)) cancelActive('preempted-by-event');
      else if (active && !isDate(active)) cancelActive('event-priority');
    } else if (isDate(item) && isIdle(item) && eventLocked()) {
      // A date's idle chatter must not surface after an event reaction.
      notify(item, 'onDrop', 'event-idle');
      return { accepted: false, reason: 'event-idle', seq: item.seq };
    }
    pending.push(item);
    pump();
    return { accepted: true, seq: item.seq };
  }

  function clear(reason = 'clear') {
    while (pending.length) notify(pending.pop(), 'onDrop', reason);
    cancelActive(reason);
    pump();
  }

  function clearPlayer(playerId, reason = 'stop') {
    let changed = false;
    for (let i = pending.length - 1; i >= 0; i--) {
      if (pending[i].playerId !== playerId) continue;
      const [entry] = pending.splice(i, 1);
      notify(entry, 'onDrop', reason);
      changed = true;
    }
    if (active?.playerId === playerId) {
      cancelActive(reason);
      changed = true;
    }
    if (changed) pump();
  }

  return {
    enqueue,
    clear,
    clearPlayer,
    setEventActive(value) {
      explicitEvent = Boolean(value);
      if (!explicitEvent) pump();
    },
    hasPendingFor: playerId => pending.some(entry => entry.playerId === playerId),
    has: key => Boolean(
      (active && active.key === key) || pending.some(entry => entry.key === key)
    ),
    active: () => active,
    eventLocked,
    snapshot: () => ({
      active: active && { seq: active.seq, speaker: active.speaker, role: active.role, kind: active.kind,
        key: active.key, caption: active.caption },
      pending: pending.map(entry => ({ seq: entry.seq, speaker: entry.speaker, role: entry.role,
        kind: entry.kind, key: entry.key, caption: entry.caption })),
      eventLocked: eventLocked()
    })
  };
}
