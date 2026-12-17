import { rideParts, batchParts } from './ride-parts.js';

// Longitudinal profiles: Z, half-width, fender height, centre height.
// A 911 has pronounced wings and a low bonnet, the hatch has a higher belt.
const ROADSTER = [
  [-2.04,.59,.62,.74],[-1.91,.84,.76,.83],[-1.3,.94,.86,.85],
  [-.75,.91,.83,.82],[0,.86,.78,.76],[.82,.88,.79,.74],
  [1.28,.914,.85,.69],[1.72,.875,.8,.61],[1.96,.78,.63,.55],[2.13,.54,.46,.49]
];
const HATCH = [
  [-1.89,.67,.83,.92],[-1.77,.837,.94,.96],[-1.15,.87,.99,.98],
  [-.43,.862,.93,.926],[.66,.85,.865,.91],[1.25,.86,.86,.882],
  [1.69,.83,.78,.797],[1.91,.704,.705,.75],[1.989,.43,.60,.68]
];

const HINGE = .75, PILLAR = -.53;

function coachwork(T, profile, axles, radius) {
  const sections = new T.CatmullRomCurve3(profile.map(([z,w,y]) => new T.Vector3(w,y,z)));
  const spine = new T.CatmullRomCurve3(profile.map(([z,,,y]) => new T.Vector3(0,y,z)));
  const vertices = [], indices = [];
  const n = 100;
  const stride = 16;
  for (let i = 0; i <= n; i++) {
    const { x: w, y, z: sample } = sections.getPoint(i / n);
    const z = Math.abs(sample - HINGE) < .024 ? HINGE :
      Math.abs(sample - PILLAR) < .024 ? PILLAR : sample;
    const h = spine.getPoint(i / n).y;
    const dz = Math.min(...axles.map(axle => Math.abs(z - axle)));
    const arch = radius + .042;
    const low = dz < arch ? radius + Math.sqrt(arch * arch - dz * dz) : .16;
    const rise = y - low;
    const side = [[.82,.15],[.935,low],[.99,low + rise*.15],[1,low + rise*.66],
      [.974,y - .052],[.89,y],[.72,y*.7 + h*.3],[.47,h]];
    const row = [...side, ...side.slice().reverse().map(([x,b]) => [-x,b])];
    for (const [x,b] of row) vertices.push(w * x, b, z);
    for (let j = 0; j < stride; j++) {
      const a = i * stride + j, b = i * stride + (j + 1) % stride;
      // Leave the driver's sill and the floor, cut out the door and cabin.
      if (z >= PILLAR && z < HINGE && j >= 1 && j <= 8) continue;
      if (i < n) indices.push(a,b,a + stride, b,b + stride,a + stride);
      if (!i || i === n) {
        const c = (n + 1) * stride + Number(i === n);
        if (i) indices.push(c,a,b); else indices.push(c,b,a);
      }
    }
  }
  vertices.push(0,.4,profile[0][0],0,.4,profile.at(-1)[0]);
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function badge(T, chassis, text, width, x, y, z, yaw = 0, plate = false) {
  const canvas = Object.assign(document.createElement('canvas'), { width: 512, height: 128 });
  const ctx = canvas.getContext('2d');
  if (plate) {
    ctx.fillStyle = '#fffce9'; ctx.fillRect(0, 0, 512, 128);
    ctx.fillStyle = '#2452ac'; ctx.fillRect(0, 0, 512, 21);
  }
  ctx.font = 'italic 800 102px system-ui';
  ctx.textAlign = 'center';
  ctx.fillStyle = plate ? '#1b1b2c' : '#fff6d7';
  ctx.fillText(text, 256, plate ? 113 : 98, 478);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  const mesh = new T.Mesh(new T.PlaneGeometry(width, width / 4),
    new T.MeshBasicMaterial({ map, transparent: !plate, toneMapped: false }));
  mesh.position.set(x, y, z);
  mesh.rotation.y = yaw;
  chassis.add(mesh);
}

export function createExitCar(T, porsche) {
  const { paint, light, put, box, oval, rod, curve, hoop, panel } = rideParts(T);
  const root = new T.Group(), body = new T.Group(), seat = new T.Group();
  root.name = porsche ? 'Porsche 911' : 'HB20';
  root.add(body);
  body.add(seat);
  const finish = paint(porsche ? 0xf12632 : 0xf192b7, .18, .23);
  const deep = paint(0x211e2c), rubber = paint(0x271f29, 0, .77);
  const chrome = paint(0xc1cad8, .31, .22), silver = paint(0x828ba4, .22);
  const leather = paint(porsche ? 0xb65130 : 0x433648);
  const glass = new T.MeshStandardMaterial({ color: 0x90dbea, transparent: true, opacity: .17,
    depthWrite: false, side: T.DoubleSide, roughness: .17 });
  const white = light(0xfffaca), brake = light(0xff3349), amber = light(0xffc15b);
  const axles = porsche ? [-1.24,1.28] : [-1.2,1.19];
  const radius = porsche ? .34 : .31;
  const wheels = [];
  put(body, coachwork(T, porsche ? ROADSTER : HATCH, axles, radius), finish);
  box(body, deep, 0, .166, 0, 1.54, .095, 3.78, .04);
  const top = porsche ? 1.34 : 1.61;
  const belt = porsche ? .77 : .88;
  const front = porsche ? .48 : .36;
  seat.position.set(.395, porsche ? .53 : .565, -.16);
  // The hinge carries the paint, interior panel, trim, mirror and both grips.
  const door = new T.Group(), panelParts = new T.Group();
  door.name = 'Driver door';
  door.position.set(.815, 0, HINGE);
  panelParts.position.copy(door.position).negate();
  door.add(panelParts);
  body.add(door);
  const handle = new T.Group(), pull = new T.Group();
  handle.name = 'Outside handle';
  pull.name = 'Inside pull';
  handle.position.set(.891, belt-.135, -.36);
  pull.position.set(.704, belt-.105, .064);
  panelParts.add(handle, pull);
  const length = HINGE - PILLAR, centre = (HINGE + PILLAR) / 2;
  box(panelParts, finish, .816, (belt+.226)/2, centre, .14, belt-.192, length-.012, .034);
  box(panelParts, deep, .74, (belt+.26)/2, centre, .037, belt-.23, length-.047, .016);
  box(panelParts, leather, .715, belt-.11, .107, .052,.062,.41,.025);
  box(panelParts, chrome, ...handle.position.toArray(), .034,.045,.178,.015);
  box(panelParts, deep, .815, belt+.015, centre, .126, .033, length, .013);
  box(body, deep, 0, .234, centre, 1.70, .062, length+.08, .026);
  box(body, deep, 0, belt-.01, .705, 1.53, .121, .383, .04);
  box(body, deep, 0, belt-.045, -.575, 1.55, .13, .162, .032);
  box(body, deep, .822, .197, centre, .101, .094, length+.04, .021);
  panel(body, glass, [[-.76,belt,.96],[.76,belt,.96],[.65,top,front],[-.65,top,front]]);
  rod(body, deep, [-.68,top,front],[.68,top,front],.038);
  for (const s of [-1,1]) {
    const side = s > 0 ? panelParts : body;
    box(body, leather, s*.396, seat.position.y-.124, -.123, .519, .155, .51, .068);
    box(body, leather, s*.396, belt+.13, -.43, .53, .54, .185, .09).rotation.x = -.13;
    box(body, deep, s*.396, belt+.47, -.476, .31, .216, .149, .065);
    rod(body, deep, [s*.76,belt,.96],[s*.666,top,front],.047);
    rod(body, finish, [s*.781,belt,.981],[s*.688,top,front+.024],.03);
    rod(side, deep, [s*.765,belt+.092,.64],[s*.975,belt+.136,.62],.03);
    oval(side, finish, s*.998, belt+.158, .62, .119,.076,.092);
    oval(side, silver, s*.998,belt+.154,.557,.098,.052,.036);
    box(body, deep, s*.847,.208,0,.055,.084,1.84,.025);
    if (s < 0) box(body, chrome, s*.875,belt-.135,-.36,.034,.045,.178,.015);
    if (porsche) {
      box(side, deep, s*.89,.306,centre,.025,.082,length-.01,.012);
      if (s > 0) badge(T, side, 'PORSCHE',.482,.906,.308,0,Math.PI/2);
    } else {
      // Two distinct door frames and a short, upright hatch with a spoiler.
      rod(body, deep, [s*.79,.91,-.52],[s*.687,top,-.48],.043);
      rod(body, finish, [s*.79,.95,-1.65],[s*.636,top-.03,-1.27],.1);
      rod(body, finish, [s*.67,top,.36],[s*.648,top,-1.29],.044);
      panel(body, glass, [[s*.785,.94,-1.58],[s*.79,.92,-.53],[s*.668,top,-.48],[s*.62,top,-1.25]]);
      box(body, chrome, s*.865,.836,-1.165,.046,.042,.165,.016);
      rod(body, deep, [s*.865,.246,-.547],[s*.865,.91,-.55],.006);
      rod(body, finish, [s*.814,.98,-1.47],[s*.79,.94,-.53],.023);
      rod(side, finish, [s*.79,.94,-.53],[s*.774,.89,HINGE],.023);
    }

    for (const axle of axles) {
      const wheel = new T.Group();
      wheel.position.set(s*(porsche ? .821 : .773), radius, axle);
      wheels.push(wheel);
      root.add(wheel);
      const face = s * .111;
      rod(wheel, rubber, [-.112,0,0],[.112,0,0],radius-.023,36);
      hoop(wheel, rubber,0,0,0,radius-.071,.071).scale.z = 1.8;
      hoop(wheel, chrome,face,0,0,radius*.70,.017);
      rod(wheel, deep, [face,0,0],[face+s*.01,0,0],radius*.66,28);
      for (let i=0; i<5; i++) {
        const a=i*Math.PI*2/5;
        for (const d of [-1,1]) {
          rod(wheel, porsche ? chrome : silver, [face+s*.012,0,0],
            [face+s*.012, radius*.68*Math.cos(a+d*.16),radius*.68*Math.sin(a+d*.16)],.017,6);
        }
      }
      rod(wheel, chrome,[face,0,0],[face+s*.034,0,0],.064);
      rod(wheel, porsche ? finish : deep,[face+s*.033,0,0],[face+s*.042,0,0],.039);
      batchParts(wheel);
    }
  }
  const steering = new T.Group();
  steering.position.set(.395, belt+.09, .248);
  body.add(steering);
  const wheel = hoop(steering, deep, 0,0,0,.165,.018);
  wheel.rotation.set(-.42,0,0);
  rod(steering, deep,[-.145,0,0],[.145,0,0],.026);

  if (porsche) {
    box(body, deep, 0,.32,2.003,1.486,.205,.218,.085);
    box(body, finish, 0,.186,1.978,1.56,.067,.218,.03);
    box(body, deep, 0,.56,-2.025,1.52,.139,.086,.035);
    box(body, brake, 0,.583,-2.072,1.49,.055,.04,.015);
    box(body, finish, 0,.905,-1.65,1.61,.061,.278,.03);
    for (const s of [-1,1]) {
      rod(body, deep,[s*.51,.73,-1.64],[s*.51,.89,-1.64],.052);
      const lamp = new T.Group();
      lamp.position.set(s*.637,.675,1.846);
      lamp.rotation.set(-.69,s*.24,0,'YXZ');
      body.add(lamp);
      oval(lamp,finish,0,0,-.105,.242,.26,.177);
      oval(lamp,deep,0,0,.013,.194,.21,.068);
      oval(lamp,chrome,0,0,.038,.164,.179,.061);
      oval(lamp,white,0,0,.063,.13,.146,.053);
      for (const x of [-1,1]) for (const y of [-1,1])
        oval(lamp,white,x*.092,y*.104,.083,.027,.027,.022);
      box(body, white,s*.574,.387,2.105,.258,.022,.03,.01);
      box(body, finish,s*.373,.335,2.121,.049,.18,.04,.019);
      rod(body,chrome,[s*.51,.224,-1.92],[s*.51,.224,-2.125],.078);
    }
    oval(body,amber,0,.554,1.984,.041,.019,.056);
    badge(T,body,'911',.429,0,.32,2.142,0,true);
    badge(T,body,'911',.47,0,.37,-2.061,Math.PI,true);
  } else {
    box(body,finish,0,top,-.891,1.379,.103,1.05,.051);
    box(body,deep,0,top+.043,-1.348,1.403,.069,.297,.034);
    panel(body,deep,[[-.783,.928,-1.752],[.783,.928,-1.752],[.63,top,-1.291],[-.63,top,-1.291]]);
    panel(body, deep, [[-.69,.629,1.986],[-.528,.221,2.015],[.528,.221,2.015],[.69,.629,1.986],[0,.735,1.989]]);
    for (let i=0; i<5; i++) box(body, deep,0,.286+i*.07,2.012,1+i*.043,.024,.031);
    for (const s of [-1,1]) {
      const lamp = [[s*.275,.729,2.002],[s*.725,.815,1.787],[s*.845,.817,1.5],[s*.797,.691,1.72],[s*.49,.635,1.957]];
      panel(body, deep, lamp);
      curve(body, white,[lamp[0],[s*.604,.735,1.93],[s*.806,.78,1.71],lamp[2]],.031);
      rod(body,amber,[s*.671,.69,1.88],[s*.792,.75,1.744],.022);
      rod(body,chrome,[s*.522,.221,2.022],[s*.68,.615,2],.018);
      box(body, brake,s*.604,.77,-1.854,.429,.148,.123,.047);
      rod(body,white,[s*.681,.341,1.952],[s*.723,.479,1.906],.024);
    }
    const emblem=hoop(body,chrome,0,.596,2.023,.082,.011);
    emblem.rotation.y=0;
    emblem.scale.set(1.52,.75,1);
    for (const s of [-1,1]) rod(body,chrome,[s*.054-.032,.55,2.027],[s*.054+.032,.639,2.027],.011);
    rod(body,chrome,[-.069,.586,2.028],[.068,.606,2.028],.012);
    box(body,deep,0,.759,-1.895,1.28,.116,.032,.012);
    box(body,brake,0,.79,-1.917,1.25,.026,.024,.008);
    badge(T,body,'HB20',.487,0,.375,2.049,0,true);
    badge(T,body,'HB20',.50,0,.47,-1.906,Math.PI,true);
  }
  batchParts(steering);
  batchParts(panelParts);
  batchParts(body);
  return { root, seat, handle, pull, steering, update(distance, compression, open) {
    door.rotation.y = -1.09 * open;
    for (const wheel of wheels) wheel.rotation.x = distance / radius;
    body.rotation.x = .044 * compression;
    body.position.y = -.021 * Math.abs(compression);
  } };
}
