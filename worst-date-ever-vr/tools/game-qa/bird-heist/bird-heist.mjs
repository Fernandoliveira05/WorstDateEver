// Scene test for the "Pássaros Safados" (bird heist) event at the boteco.
// This file is the acceptance contract: implement the game side, do not weaken it.
//
// Contract (see docs/bird-heist/SPEC.md):
//   const qa = window.__wde.date.active().birdHeistQA();
//   qa.start()          -> opens the director beat `bird_heist` now and starts the event
//                          (the three birds are already resting by the table: phase 'ambient')
//   qa.state()          -> { phase, birds, thief: { position, ragdoll, holding },
//                            bottle: { id, position, attached, broken, present },
//                            windowOpen, outcome }
//   qa.hit(intent)      -> 'recover' | 'punish': the player hits the thief through
//                          the same code path a real throw or slap uses
// Time only moves through `window.__wde.date.tick(dt)`; the test steps it.

const DT = 1 / 30;
const BOTTLE_ID = 'bar-bottle';

async function openDialogue(context) {
  const page = await context.open();
  await context.openDate(page);
  // Same lead-in as the game's own venue QA: let the date sit down and reach dialogue.
  await page.evaluate(`(async () => {
    const { date } = window.__wde;
    for (let i = 0; i < 540; i++) date.tick(${DT});
    for (let i = 0; date.getView().session.phase !== 'dialogue' && i < 900; i++) date.tick(${DT});
    if (date.getView().session.phase !== 'dialogue') throw new Error('the date never reached dialogue');
    return true;
  })()`);
  return page;
}

const hasHook = `(() => {
  const active = window.__wde.date.active();
  return typeof active?.birdHeistQA === 'function';
})()`;

// Step the game until `predicate(state, view)` holds or `seconds` of game time pass.
const until = (predicate, seconds) => `(() => {
  const { date } = window.__wde;
  const qa = date.active().birdHeistQA();
  const test = ${predicate};
  let elapsed = 0;
  for (; elapsed <= ${seconds}; elapsed += ${DT}) {
    const state = qa.state();
    if (test(state, date.getView())) return { ok: true, elapsed, state };
    date.tick(${DT});
  }
  return { ok: false, elapsed, state: qa.state() };
})()`;

const inspectUi = `(() => {
  const scene = window.__wde.scene.object3D;
  const active = window.__wde.date.active();
  const shown = node => {
    for (let p = node; p; p = p.parent) if (!p.visible) return false;
    return !(node.material?.opacity <= .01);
  };
  const visibleTexts = [];
  scene.traverse(node => {
    if (!node.isMesh || !node.userData?.lastText || !shown(node)) return;
    visibleTexts.push({ name: node.name || '', text: node.userData.lastText,
      eyebrow: node.userData.lastEyebrow ?? null });
  });
  const panel = active.group.getObjectByName('venue-event-choices');
  const menuCards = [];
  panel?.children.forEach(card => {
    if (!card.name.startsWith('venue-interaction-')) return;
    const opacity = card.userData.background?.material?.opacity ?? 0;
    if (!card.visible || opacity <= .02) return;
    menuCards.push({ key: card.userData.key,
      text: card.userData.label?.userData?.lastText || card.userData.text || '' });
  });
  const cue = scene.getObjectByName('Venue event marker') || active.group.getObjectByName('Venue event marker');
  const notice = scene.getObjectByName('Venue event notice');
  const timer = scene.getObjectByName('Venue qte timer');
  return {
    visibleTexts, menuCards,
    cueVisible: Boolean(cue?.visible), noticeVisible: Boolean(notice?.visible),
    timerVisible: Boolean(timer?.visible),
    viewChoices: window.__wde.date.getView().choices.map(choice => choice.id)
  };
})()`;

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const round = v => Array.isArray(v) ? v.map(x => +(+x).toFixed(3)) : v;

async function scenario(context, name, intent) {
  const checks = [];
  const screenshots = [];
  const check = (label, pass, detail) => { checks.push({ name: `${name}: ${label}`, pass: Boolean(pass), detail }); return pass; };
  const page = await openDialogue(context);
  try {
    if (!check('date.active().birdHeistQA() exists', await page.evaluate(hasHook))) return { checks, screenshots };
    const before = await page.evaluate(`(() => {
      const view = window.__wde.date.getView();
      const qa = window.__wde.date.active().birdHeistQA();
      const state = qa.state();
      const started = qa.start();
      return { relationship: { ...view.session.relationship }, state, started,
        venueId: view.session.venueId, matchId: view.session.matchId };
    })()`);
    check('the date is Luiza at the bar', before.venueId === 'bar' && before.matchId === 'luiza',
      { venueId: before.venueId, matchId: before.matchId });
    check('start() returns true from the ambient state (birds already resting by the table)',
      before.started === true && before.state.phase === 'ambient' && before.state.birds === 3, before.state);
    const bottleStart = before.state.bottle?.position;
    check('the bar bottle exists before the heist and is not attached',
      before.state.bottle?.id === BOTTLE_ID && Array.isArray(bottleStart) &&
      !before.state.bottle.attached && !before.state.bottle.broken && before.state.bottle.present !== false,
      before.state.bottle);

    const beat = await page.evaluate(`(() => window.__wde.date.getView().beat?.definition?.id ?? null)()`);
    check('the director beat is bird_heist', beat === 'bird_heist', beat);

    const spawned = await page.evaluate(until('s => s.birds >= 2', 3));
    check('at least two birds are in the scene', spawned.ok, { birds: spawned.state.birds, phase: spawned.state.phase });

    const reached = await page.evaluate(until(`s => s.thief && s.phase === 'steal'`, 12));
    check('the thief reaches the bar table and starts stealing within 12 s', reached.ok, { phase: reached.state.phase });
    if (reached.ok && bottleStart)
      check('the thief is within 0.6 m of the bottle when stealing', dist(reached.state.thief.position, bottleStart) < .6,
        { thief: round(reached.state.thief.position), bottle: round(bottleStart) });

    const carried = await page.evaluate(until(`s => s.bottle.attached && s.thief.holding === s.bottle.id`, 4));
    check('the bottle is attached to the thief', carried.ok, carried.state.bottle);

    const fleeing = await page.evaluate(until(`s => s.phase === 'flee' && s.windowOpen`, 4));
    check('the thief flees with an open reaction window', fleeing.ok, { phase: fleeing.state.phase, windowOpen: fleeing.state.windowOpen });
    if (fleeing.ok) {
      const lift = await page.evaluate(until(`s => s.bottle.position[1] > ${(bottleStart?.[1] ?? 0) + .4}`, 6));
      check('the carried bottle leaves the table (rises > 0.4 m)', lift.ok, { bottle: round(lift.state.bottle.position) });

      const ui = await page.evaluate(inspectUi);
      check('no event title, notice or countdown is visible during the event',
        !ui.cueVisible && !ui.noticeVisible && !ui.timerVisible &&
        !ui.visibleTexts.some(item => /PÁSSARO\s+SAFADO|escolha uma reação|\b\d+\s*s para decidir/i
          .test([item.text, item.eyebrow].filter(Boolean).join(' '))),
        { cueVisible: ui.cueVisible, noticeVisible: ui.noticeVisible, timerVisible: ui.timerVisible,
          visibleTexts: ui.visibleTexts.filter(item =>
            /PÁSSARO|escolha uma reação|para decidir/i.test([item.text, item.eyebrow].filter(Boolean).join(' '))) });
      check('the date menu lists no bird_heist choices',
        !ui.menuCards.some(card => /choice:(recover|punish|escaped)$/.test(card.key) ||
          /Tentar salvar a cerveja|Ir pra cima do pássaro|Deixar o pássaro levar/i.test(card.text)) &&
        !ui.viewChoices.some(id => ['recover', 'punish', 'escaped'].includes(id)),
        { menuCards: ui.menuCards, viewChoices: ui.viewChoices });
    }
    const shot = await context.shoot(page, `${name}-carried`);
    if (shot) screenshots.push(shot);

    if (intent) {
      const hit = await page.evaluate(`(() => {
        const qa = window.__wde.date.active().birdHeistQA();
        return qa.hit(${JSON.stringify(intent)});
      })()`);
      check(`hit('${intent}') is accepted while the window is open`, hit !== false, hit);
      const ragdoll = await page.evaluate(until(`s => s.thief.ragdoll && !s.bottle.attached`, 1));
      check('the hit drops the bottle and switches the thief to ragdoll within 1 s', ragdoll.ok,
        { ragdoll: ragdoll.state.thief?.ragdoll, attached: ragdoll.state.bottle.attached, phase: ragdoll.state.phase });
      const broken = await page.evaluate(until(`s => s.bottle.broken`, 4));
      check('the bottle falls and shatters within 4 s', broken.ok, { bottle: broken.state.bottle });
      const fallShot = await context.shoot(page, `${name}-ragdoll`);
      if (fallShot) screenshots.push(fallShot);
      const recovered = await page.evaluate(until(`s => s.thief && !s.thief.ragdoll && ['recover', 'leave', 'done'].includes(s.phase)`, 15));
      check('the thief gets back up (ragdoll off) within 15 s', recovered.ok, { phase: recovered.state.phase, ragdoll: recovered.state.thief?.ragdoll });
    }

    const done = await page.evaluate(until(`s => s.phase === 'done' && s.birds === 0`, 30));
    check('every bird despawns and the event ends within 30 s', done.ok, { phase: done.state.phase, birds: done.state.birds });
    const expectedOutcome = intent ?? 'escaped';
    check(`outcome is '${expectedOutcome}'`, done.state.outcome === expectedOutcome, done.state.outcome);
    if (!intent) check('an untouched bottle does not break', !done.state.bottle.broken && done.state.bottle.present === false, done.state.bottle);

    const after = await page.evaluate(`(() => {
      const { date } = window.__wde;
      for (let i = 0; i < 90; i++) date.tick(${DT});
      const view = date.getView();
      return { relationship: { ...view.session.relationship }, actions: view.actions,
        bottle: date.active().birdHeistQA().state().bottle };
    })()`);
    if (intent)
      check('3 s after the event the shattered bottle stays broken and gone',
        after.bottle?.broken === true && after.bottle?.present === false, after.bottle);
    else
      check('3 s after the event the escaped bottle stays gone',
        after.bottle?.present === false && after.bottle?.broken === false, after.bottle);
    const action = after.actions.find(a => a.eventId === 'bird_heist');
    check(`the director resolved bird_heist with choice '${expectedOutcome}'`, action?.choiceId === expectedOutcome, after.actions);
    const delta = key => (after.relationship[key] ?? 0) - (before.relationship[key] ?? 0);
    if (intent === 'recover')
      check('trying to save the bottle does not cost interest', delta('interest') >= 0, { interest: delta('interest'), awkwardness: delta('awkwardness') });
    if (intent === 'punish')
      check('punishing the bird puts the date off (interest drops)', delta('interest') < 0, { interest: delta('interest'), awkwardness: delta('awkwardness') });
    if (!intent)
      check('letting the bird escape makes it awkward', delta('awkwardness') > 0, { interest: delta('interest'), awkwardness: delta('awkwardness') });

    check('no console errors, exceptions or failed assets during the event', page.problems.length === 0, page.problems.slice(0, 20));
  } catch (error) {
    check('scenario ran to completion', false, String(error?.stack || error).slice(0, 2000));
    const shot = await context.shoot(page, `${name}-error`);
    if (shot) screenshots.push(shot);
  } finally {
    await page.close();
  }
  return { checks, screenshots };
}

export default async function birdHeist(context) {
  const all = { checks: [], screenshots: [] };
  for (const [name, intent] of [['recover', 'recover'], ['punish', 'punish'], ['escape', null]]) {
    const out = await scenario(context, name, intent);
    all.checks.push(...out.checks);
    all.screenshots.push(...out.screenshots);
    // Without the hook nothing else can pass: stop early and save two page loads.
    if (out.checks.length === 1 && !out.checks[0].pass) break;
  }
  return all;
}
