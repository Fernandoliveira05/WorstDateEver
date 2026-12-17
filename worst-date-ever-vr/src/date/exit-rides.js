import { rearWeddingHorse } from './wedding-horse.mjs';
import { rideParts, batchParts } from './ride-parts.js';

export function createBicycle(T) {
  const { paint, box, oval, rod, curve, hoop } = rideParts(T);
  const root = new T.Group(), frame = new T.Group(), seat = new T.Group();
  root.name = 'Bicicleta do Caio';
  root.add(frame);
  frame.add(seat);
  seat.position.set(0,.905,-.146);
  const teal = paint(0x109e9f), dark = paint(0x2a2030), tan = paint(0xb86a37);
  const cream = paint(0xffdfac), brass = paint(0xf2b844), metal = paint(0xbec8d0,.33);
  const radius = .337;
  const wheels = [];
  for (const z of [-.53,.53]) {
    const wheel = new T.Group();
    wheel.position.set(0,radius,z);
    frame.add(wheel);
    wheels.push(wheel);
    hoop(wheel,dark,0,0,0,.303,.034);
    hoop(wheel,cream,0,0,0,.286,.022);
    hoop(wheel,metal,0,0,0,.264,.009);
    rod(wheel,metal,[-.073,0,0],[.073,0,0],.036);
    for (let i = 0; i < 10; i++) {
      const a = i * Math.PI / 10;
      const y = .267 * Math.cos(a), p = .267 * Math.sin(a);
      rod(wheel,metal,[0,-y,-p],[0,y,p],.004,5);
    }
    box(wheel,brass,0,.19,0,.032,.052,.085,.01);
    batchParts(wheel);
  }
  const crank = [0,.377,.008], tube = [0,.781,-.114];
  rod(frame,teal,crank,[0,.838,-.146],.033);
  rod(frame,teal,crank,[0,.66,.419],.034);
  rod(frame,teal,tube,[0,.793,.372],.027);
  for (const side of [-1,1]) {
    const hub = [.059*side,radius,-.53];
    rod(frame,teal,hub,crank,.018);
    rod(frame,teal,hub,tube,.017);
    curve(frame,teal,[[.059*side,radius,.53],[.054*side,.474,.48],[0,.811,.366]],.023);
    rod(frame,metal,hub,[side*.073,.72,-.63],.011);
  }
  box(frame,teal,0,.714,-.523,.207,.032,.462,.015);
  rod(frame,metal,[0,.746,.387],[0,.952,.32],.021);
  curve(frame,metal,[[-.267,1.024,.30],[-.19,1.012,.375],[0,.948,.325],[.19,1.012,.375],[.267,1.024,.30]],.019);
  for (const s of [-1,1]) rod(frame,tan,[s*.204,1.019,.366],[s*.303,1.035,.299],.026);
  oval(frame,brass,.164,1.051,.378,.04,.034,.041);
  rod(frame,metal,[0,.79,-.126],[0,.86,-.154],.024);
  oval(frame,tan,0,.842,-.146,.107,.044,.138);
  rod(frame,dark,[0,.80,.37],[0,.80,.48],.066);
  oval(frame,cream,0,.80,.484,.052,.052,.021);
  // The basket carries the flowers he was going to give the player.
  box(frame,tan,0,.801,.609,.43,.202,.249,.039);
  for (const h of [.732,.794,.856,.907]) box(frame,brass,0,h,.609,.448,.018,.266,.009);
  for (const [x,y,c] of [[-.143,1.066,0xff5278],[.002,1.142,0xffcf36],[.126,1.021,0xf97787]]) {
    rod(frame,teal,[x*.36,.874,.618],[x,y,.616],.013);
    const petal = paint(c);
    for (let i = 0; i < 5; i++) {
      const a = i * Math.PI * .4;
      oval(frame,petal,x+.047*Math.cos(a),y+.047*Math.sin(a),.616,.037,.038,.038);
    }
    oval(frame,cream,x,y,.635,.035,.035,.034);
  }
  hoop(frame,dark,.063,.377,.008,.091,.012);
  for (const s of [-1,1]) rod(frame,dark,[.063,.377+s*.089,.008],[.063,.337+s*.026,-.53],.007);
  const footrests = {};
  const pedals = [-1,1].map(s => {
    const arm = new T.Group();
    arm.position.fromArray(crank);
    rod(arm,metal,[s*.078,0,0],[s*.078,s*.134,0],.017);
    const pedal = box(arm,dark,s*.128,s*.134,0,.121,.036,.081,.012);
    pedal.name = s === 1 ? 'Left pedal' : 'Right pedal';
    footrests[s === 1 ? 'L' : 'R'] = pedal;
    frame.add(arm);
    return { arm, pedal };
  });
  batchParts(frame);
  return { root, seat, footrests, update(distance, pedalAngle, wheelie, lean) {
    for (const wheel of wheels) wheel.rotation.x = distance / radius;
    for (const { arm, pedal } of pedals) {
      arm.rotation.x = pedalAngle;
      pedal.rotation.x = -pedalAngle;
    }
    frame.rotation.set(-wheelie, 0, -lean);
    frame.position.y = .53*Math.sin(wheelie) + radius*(1-Math.cos(wheelie));
  } };
}

export function createHorse(T, horse) {
  const { paint, oval, curve, hoop } = rideParts(T);
  const root = new T.Group(), seat = new T.Group();
  const rig = rearWeddingHorse(T, horse);
  root.name = 'Jorge';
  horse.position.set(0,0,0);
  horse.rotation.y = Math.PI;
  root.add(horse);
  const tack = new T.Group();
  rig.saddle.add(tack);
  tack.rotation.y = Math.PI;
  tack.position.z = -.066;
  const leather = paint(0x672f24), gold = paint(0xffce6d);
  oval(tack,leather,0,0,0,.337,.07,.265);
  oval(tack,leather,0,.052,-.193,.213,.09,.091);
  for (const s of [-1,1]) {
    curve(tack,leather,[[s*.28,0,0],[s*.354,-.11,0],[s*.342,-.38,.083]],.024);
    curve(tack,leather,[[s*.18,.335,.37],[s*.22,.19,.613],[s*.156,.295,.833]],.012);
  }
  seat.position.y = .095;
  tack.add(seat);
  batchParts(tack);
  const footrests = {};
  for (const s of [-1,1]) {
    const ring = hoop(tack,gold,s*.343,-.412,.089,.08,.014);
    ring.name = s === 1 ? 'Left stirrup' : 'Right stirrup';
    footrests[s === 1 ? 'L' : 'R'] = ring;
  }
  return { root, seat, footrests, update(distance, stride, rear, time, gentle) {
    rig.pose(distance * 4.8, stride, rear, time, gentle);
  } };
}
