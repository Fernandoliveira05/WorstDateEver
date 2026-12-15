import { actionById, physicalSocialResult } from './physical-interactions.mjs';
import { makeKinematic, releaseDynamic } from '../physics-world.mjs';
import menuCatalog from '../../content/shared/menu-items.json' with { type: 'json' };
import { createMenuFood } from './menu-food.js';

const smooth = (THREE, x, a, b) => THREE.MathUtils.smoothstep(x, a, b);

export function createPhysicalScene(THREE, { parent, camera, date, props, venueId, audio, complete,
  surfaceHeight = .787 }) {
  const root = new THREE.Group();
  root.name = 'Physical interaction props';
  parent.add(root);
  const ceramic = new THREE.MeshStandardMaterial({ color: 0xf9dce9, roughness: .3, metalness: .08 });
  const glass = new THREE.MeshStandardMaterial({ color: 0xf4c3d8, transparent: true, opacity: .56,
    roughness: .2, metalness: .06, side: THREE.DoubleSide, depthWrite: false });
  const gold = new THREE.MeshStandardMaterial({ color: 0xd6a45c, roughness: .53 });
  const cupGeometry = new THREE.CylinderGeometry(.046, .033, .115, 12, 1, true);
  const rimGeometry = new THREE.TorusGeometry(.046, .003, 6, 12);
  const bottomGeometry = new THREE.CylinderGeometry(.033, .033, .004, 12);
  function makeCup() {
    const cup = new THREE.Group();
    const shell = new THREE.Mesh(cupGeometry, glass);
    const rim = new THREE.Mesh(rimGeometry, ceramic);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = .057;
    const base = new THREE.Mesh(bottomGeometry, ceramic);
    base.position.y = -.056;
    cup.add(shell, rim, base);
    root.add(cup);
    return cup;
  }
  const dateCup = makeCup();
  const cupRest = surfaceHeight + .073;
  const homeDateCup = new THREE.Vector3(.17, cupRest, -.63);
  dateCup.position.copy(homeDateCup);
  dateCup.visible = false;
  const palettes = { cafe: [0x78a264,0xd88559], sushi: [0xe99478,0x304d3f],
    bistro: [0xc78754,0x718f55], bar: [0xe3a15d,0x914d62] };
  const foodPalette = palettes[venueId] ?? palettes.bistro;
  let foodPieces = [];
  let incoming, plated, servedDrink;
  const deliveryTarget = new THREE.Vector3();
  const drinkPlacement = new THREE.Vector3(.46, surfaceHeight, .105);
  const servingDish = new THREE.CylinderGeometry(.115, .082, .018, 24);
  const plateHeight = .026;
  let foodRemaining = false;
  let dateEating = null;
  const fork = new THREE.Group();
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(.004,.006,.20,7), gold);
  handle.rotation.z = Math.PI / 2;
  const tines = [-.012,0,.012].map(offset => {
    const tine = new THREE.Mesh(new THREE.CylinderGeometry(.0015,.0015,.048,5), gold);
    tine.position.set(.105,0,offset);
    tine.rotation.z = Math.PI / 2;
    return tine;
  });
  const bite = new THREE.Mesh(new THREE.IcosahedronGeometry(.023, 1),
    new THREE.MeshStandardMaterial({ color: foodPalette[1], roughness: .8 }));
  bite.position.x = .125;
  fork.add(handle, ...tines, bite);
  root.add(fork);
  fork.visible = false;
  const skin = new THREE.MeshStandardMaterial({ color: 0xe8b6a2, roughness: .74 });
  const sleeve = new THREE.MeshStandardMaterial({ color: 0x813b62, roughness: .84 });
  const playerHand = new THREE.Group();
  const playerPalm = new THREE.Mesh(new THREE.IcosahedronGeometry(.056, 1), skin);
  playerPalm.scale.set(.85,1.10,.72);
  const playerSleeve = new THREE.Mesh(new THREE.CylinderGeometry(.035,.055,.19,7), sleeve);
  playerSleeve.position.y = -.12;
  playerHand.add(playerPalm, playerSleeve);
  root.add(playerHand);
  playerHand.visible = false;
  const focus = new THREE.PointLight(0xf472b6, 0, 1.1, 2);
  root.add(focus);
  const target = new THREE.Vector3();
  const cameraPoint = new THREE.Vector3();
  const sharedPoint = new THREE.Vector3(-.04, surfaceHeight + .293, -.52);
  let active = null, lastUsed = {};

  function bodyAt(prop, point) {
    if (prop.broken) return;
    prop.body.position.set(point.x, point.y, point.z);
    prop.body.previousPosition.copy(prop.body.position);
    prop.body.velocity.setZero();
    prop.body.angularVelocity.setZero();
    prop.body.aabbNeedsUpdate = true;
    prop.mesh.position.copy(point);
    prop.mesh.quaternion.identity();
  }
  function prepareOrder(itemId, trayMount) {
    const item = menuCatalog.venues[venueId]?.find(entry => entry.id === itemId);
    if (!item) return false;
    incoming?.dispose();
    incoming = { ...createMenuFood(THREE, item), isDrink: item.category === 'drinks' };
    if (!incoming.isDrink) {
      const dish = new THREE.Mesh(servingDish, ceramic);
      dish.position.y = .009;
      dish.castShadow = dish.receiveShadow = true;
      for (const portion of incoming.portions) portion.position.y += .018;
      incoming.model.add(dish);
    }
    trayMount.add(incoming.model);
    return true;
  }

  function orderTarget(point) {
    if (!incoming) return null;
    if (incoming.isDrink) return root.localToWorld(point.copy(drinkPlacement));
    if (props.plate.broken) return null;
    return props.plate.mesh.localToWorld(point.set(0, plateHeight, 0));
  }

  function serveOrder(progress, wristPosition) {
    if (!orderTarget(deliveryTarget)) return false;
    const { model, isDrink } = incoming;
    if (!incoming.inHand) {
      root.attach(model);
      incoming.inHand = true;
    }
    model.quaternion.identity();
    if (wristPosition && progress < 1) {
      model.position.copy(root.worldToLocal(deliveryTarget.copy(wristPosition)));
    } else {
      model.position.copy(root.worldToLocal(deliveryTarget));
    }
    if (progress < 1) return false;
    if (isDrink) {
      servedDrink?.dispose();
      servedDrink = incoming;
      model.quaternion.identity();
    } else {
      plated?.dispose();
      plated = incoming;
      props.plate.mesh.add(model);
      model.position.set(0, plateHeight, 0);
      model.quaternion.identity();
      foodPieces = plated.portions;
      foodRemaining = true;
      dateEating = { elapsed: 0, nextBite: 2.1, eaten: 0 };
    }
    incoming = null;
    return true;
  }
  function begin(id, view) {
    const action = actionById(id);
    if (!action || active || view.session.phase !== 'dialogue' || view.beat || !view.canSpeak) return false;
    const prop = id === 'toast' ? props.cup : props.plate;
    if (prop.broken || prop.owner || id !== 'toast' && !foodRemaining) return false;
    if (id !== 'toast') makeKinematic(prop.body);
    const repeats = view.actions.filter(item => item.eventId === 'physical' && item.choiceId.startsWith(id + ':')).length;
    const preview = physicalSocialResult(view.session.matchId, id, 'complete', view.session.relationship, repeats);
    active = { action, prop, preview, elapsed: 0, result: null, outcomeAge: 0, sound: new Set() };
    playerHand.visible = true;
    audio('interaction_start', prop.mesh.position);
    return true;
  }

  function cancel() {
    if (!active) return false;
    const { prop, action } = active;
    if (action.id !== 'toast' && !prop.broken && !prop.owner) {
      bodyAt(prop, new THREE.Vector3(...prop.position));
      releaseDynamic(prop.body);
    }
    dateCup.visible = false;
    dateCup.position.copy(homeDateCup);
    playerHand.visible = false;
    fork.visible = false;
    focus.intensity = 0;
    active = null;
    return true;
  }

  function lookAt(point, intensity = 1) {
    const head = date.bones.Head;
    if (!head || !date.actor.visible) return;
    const from = head.getWorldPosition(new THREE.Vector3());
    const direction = point.clone().sub(from);
    head.rotateY(THREE.MathUtils.clamp(direction.x * .17, -.15, .15) * intensity);
    head.rotateX(THREE.MathUtils.clamp(-direction.y * .10, -.11, .11) * intensity);
  }
  function updateToast(age, social) {
    const accept = social !== 'refuse';
    const up = smooth(THREE, age, .12, 1.25);
    const back = smooth(THREE, active.outcomeAge, .12, 1.3);
    const amount = up * (1 - back);
    playerHand.position.copy(props.cup.mesh.position).add(new THREE.Vector3(-.015,-.055,.045));
    playerHand.rotation.z = -.17;
    playerHand.scale.setScalar(props.cup.owner ? 1 : 0);
    dateCup.visible = true;
    dateCup.position.copy(homeDateCup).lerp(sharedPoint.clone().add(new THREE.Vector3(.085,0,-.015)),
      accept ? smooth(THREE, age, .45, 1.20) * (1 - back) : 0);
    dateCup.rotation.z = accept ? -.13 * amount : .03;
    const cupPoint = props.cup.mesh.position;
    if (accept && props.cup.owner && cupPoint.distanceTo(dateCup.position) < .19) finishToast();
    date.animation.gesture(accept ? (active.sound.has('clink') ? 'clap' : 'reach') : 'look_away', Math.min(1.1, Math.max(0, age - .42)),
      social === 'enthusiastic' ? 1.15 : .8);
    lookAt(accept ? cupPoint : props.cup.mesh.position);
    if (!accept && age > 2.2) active.result = 'complete';
  }
  function finishToast() {
    if (active?.action.id !== 'toast' || active.result || active.preview.response === 'refuse') return false;
    active.result = 'complete';
    active.sound.add('clink');
    audio('interaction_clink', dateCup.position);
    return true;
  }

  function updateOffer(age, social) {
    const prop = props.plate;
    const accept = social !== 'refuse';
    const toward = smooth(THREE, age, .25, 1.15) * (1 - smooth(THREE, age, 2.5, 3.65));
    target.fromArray(prop.position).lerp(new THREE.Vector3(.07,surfaceHeight + .043,-.53), toward);
    bodyAt(prop, target);
    playerHand.position.copy(target).add(new THREE.Vector3(.11,-.045,.06));
    playerHand.scale.setScalar(Math.min(1, smooth(THREE, age, 0, .35)) *
      (1 - smooth(THREE, age, 3.20, 3.75)));
    if (accept) {
      const eating = smooth(THREE, age, 1.55, 2.65);
      const mouth = date.bones.Head?.getWorldPosition(new THREE.Vector3()) ??
        new THREE.Vector3(0,1.35,-.86);
      mouth.add(new THREE.Vector3(0,-.12,.12).applyQuaternion(date.actor.quaternion));
      fork.visible = age >= 1.35 && age < 3.2;
      fork.position.copy(target).add(new THREE.Vector3(0,.07,0)).lerp(mouth, eating);
      fork.position.y += Math.sin(Math.PI * eating) * .08;
      fork.rotation.z = -.23 * eating;
      bite.scale.setScalar(1 - smooth(THREE, age, 2.55, 2.95));
      if (age >= 2.25 && foodPieces[0]) foodPieces[0].visible = false;
      foodRemaining = foodPieces.some(piece => piece.visible);
      if (eating > .82 && !active.sound.has('bite')) {
        active.sound.add('bite'); audio('interaction_bite', prop.mesh.position);
      }
    }
    date.animation.gesture(accept ? (age >= 1.7 ? 'eat' : 'reach') : 'look_away',
      Math.min(1.1, Math.max(0, age - .55)), .9);
    lookAt(prop.mesh.position);
  }
  function updateEat(age) {
    const source = props.plate.mesh.position.clone().add(new THREE.Vector3(.07,.10,.02));
    camera.getWorldPosition(cameraPoint);
    camera.getWorldDirection(target);
    const mouthWorld = cameraPoint.clone().addScaledVector(target, .34).add(new THREE.Vector3(0,-.12,0));
    const mouth = root.worldToLocal(mouthWorld);
    const bitePhase = (age % .78) / .78;
    const travel = smooth(THREE, bitePhase, .12, .72);
    playerHand.visible = true;
    playerHand.position.copy(source).lerp(mouth, travel);
    playerHand.rotation.set(-.18 + .14 * Math.sin(bitePhase * Math.PI), 0, -.12);
    playerHand.scale.setScalar(.94);
    fork.visible = bitePhase > .10 && bitePhase < .82;
    fork.position.copy(source).lerp(mouth, travel);
    fork.rotation.z = -.25 + .20 * Math.sin(bitePhase * Math.PI);
    const eaten = Math.min(foodPieces.length, Math.floor(age / .58));
    foodPieces.forEach((piece, index) => { if (index < eaten) piece.visible = false; });
    foodRemaining = foodPieces.some(piece => piece.visible);
    for (let index = 0; index < foodPieces.length; index++) {
      const key = 'player_bite' + index;
      if (age >= index * .58 + .38 && !active.sound.has(key)) {
        active.sound.add(key); audio('interaction_bite', mouth);
      }
    }
  }
  function tick(dt, view) {
    if (dateEating) {
      dateEating.elapsed += dt;
      while (dateEating.eaten < foodPieces.length && dateEating.elapsed >= dateEating.nextBite) {
        foodPieces[dateEating.eaten++].visible = false;
        audio('interaction_bite', props.plate.mesh.position);
        dateEating.nextBite += 1.55;
      }
      foodRemaining = foodPieces.some(piece => piece.visible);
      if (dateEating.eaten >= foodPieces.length) dateEating = null;
    }
    if (!active) return;
    const { action } = active;
    const previousResult = active.reported;
    if (!active.result) active.elapsed += dt;
    const age = action.duration ? Math.min(active.elapsed, action.duration) : active.elapsed;
    focus.intensity = active.result ? .45 : .8;
    focus.position.copy(active.prop.mesh.position);
    if (action.id === 'toast') updateToast(age, active.preview.response);
    else {
      if (action.id === 'offer_food') updateOffer(age, active.preview.response);
      else updateEat(age);
      if (age >= action.duration) active.result = 'complete';
    }
    if (active.result && !previousResult) {
      active.reported = true;
      const feedback = complete(action.id, active.result);
      lastUsed[action.id] = view.time;
      if (action.id === 'offer_food' && feedback?.response !== 'refuse')
        foodRemaining = foodPieces.some(piece => piece.visible);
      audio(feedback?.outcome === 'failure' ? 'interaction_fail' : 'interaction_success', focus.position);
    }
    if (active.result) {
      active.outcomeAge += dt;
      if (active.outcomeAge >= 1.35) cancel();
    }
  }
  function state() {
    return active ? { action: active.action, result: active.result, response: active.preview.response } : null;
  }
  function removeTableware(id) {
    if (id === 'plate') {
      plated?.dispose();
      plated = null;
      foodPieces = [];
      foodRemaining = false;
      dateEating = null;
    }
    if (active && active.prop === props[id]) cancel();
  }
  function diningState() { return dateEating ? { eating: true, elapsed: dateEating.elapsed } : { eating: false, elapsed: 0 }; }
  return { begin, tick, finishToast, cancel, state,
    prepareOrder, orderTarget, serveOrder, removeTableware, diningState, dispose() {
      incoming?.dispose();
      plated?.dispose();
      servedDrink?.dispose();
      servingDish.dispose();
    }, lastUsed: () => lastUsed,
    objects: () => [...(props.cup.broken || props.cup.owner ? [] : ['cup']), ...(foodRemaining && !props.plate.broken && !props.plate.owner ? ['food'] : [])] };
}
