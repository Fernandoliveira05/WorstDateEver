import { CRASH_TIME, DEPART_TIME, ease } from './rejection-motion.mjs';
import { rideParts } from './ride-parts.js';

// The car breaks an extra divider in the cinematic. The playable restaurant
// and its collision geometry stay intact when the player starts another date.
export function createDivider(T, parent, sushi) {
  const { box, paint } = rideParts(T);
  const wall = new T.Group();
  wall.name = 'Breakaway wall';
  wall.position.set(2.34, 0, -3.65);
  parent.add(wall);
  const width = 4.03, height = 2.52;
  const trim = paint(sushi ? 0x532c28 : 0x366653);
  const canvas = Object.assign(document.createElement('canvas'), { width: 1024, height: 640 });
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = sushi ? '#ffe6bf' : '#fff1cc';
  ctx.fillRect(0,0,1024,640);
  const columns = sushi ? 6 : 8, rows = sushi ? 4 : 6;
  if (sushi) {
    ctx.fillStyle = '#d95047';
    ctx.beginPath(); ctx.arc(512,294,196,0,Math.PI*2); ctx.fill();
    ctx.fillStyle = '#642f28';
    for (let i=0; i<=columns*2; i++) ctx.fillRect(i*1024/(columns*2)-4,0,8,640);
    for (let i=0; i<=rows*2; i++) ctx.fillRect(0,i*640/(rows*2)-5,1024,10);
    ctx.fillRect(0,567,1024,73);
  } else {
    const reds = ['#b45140','#cc7150','#bf6049','#e6825b'];
    for (let j=0; j<rows*2; j++) for (let i=-1; i<=columns; i++) {
      ctx.fillStyle = reds[(i*7+j*13+27)%4];
      ctx.fillRect(i*128+(j%2)*64+2,j*640/(rows*2)+2,124,49);
    }
    ctx.fillStyle = '#356456';
    ctx.fillRect(0,552,1024,88);
    ctx.fillStyle = '#f7bf82';
    ctx.fillRect(0,566,1024,7);
  }
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  const surface = new T.MeshStandardMaterial({ map, roughness: .86 });
  for (const s of [-1,1]) box(wall,trim,s*(width/2+.07),1.5,0,.16,3,.2,.018);
  box(wall,trim,0,2.605,0,width+.27,.17,.23,.02);
  if (!sushi) {
    const red = paint(0xc8443e), linen = paint(0xffdfae);
    for (let i=0; i<13; i++) {
      const strip = box(wall,i%2 ? linen : red,(i-6)*.344,2.708,.112,.344,.169,.62,.014);
      strip.rotation.x = .29;
    }
  }
  const pieces = [];
  const w = width/columns, h = height/rows;
  const geometry = new T.BoxGeometry(w-.006,h-.006,.13);
  let seed = 199;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let j=0; j<rows; j++) for (let i=0; i<columns; i++) {
    const chunk = new T.Mesh(geometry.clone(),surface);
    const uv = chunk.geometry.getAttribute('uv');
    for (let k=0; k<uv.count; k++) uv.setXY(k,(uv.getX(k)+i)/columns,(uv.getY(k)+j)/rows);
    const x = (i+.5)*w-width/2, y = (j+.5)*h;
    const side = x > 0 ? 1 : -1;
    const velocity = new T.Vector3(side*(1.46+random()*2.3), 1.67+random()*2.25, .58+random()*2.23);
    const spin = (random()-.5)*4;
    // Pick the positive root of the ballistic arc at floor height.
    const land = (velocity.y + Math.sqrt(velocity.y**2 + 19.62*(y-.07)))/9.81;
    const delay = .023 * Math.hypot(x,y-.67);
    pieces.push({ chunk, x, y, velocity, spin, land, delay });
    wall.add(chunk);
  }
  geometry.dispose();

  return (time, gentle) => {
    for (const { chunk, x, y, velocity:v, spin, land, delay } of pieces) {
      const t = Math.max(0,time - CRASH_TIME - delay);
      const flight = Math.min(t,land);
      const spread = gentle ? .48 : 1;
      const settle = ease(t,land,land+.32);
      const bounce = .107*Math.sin(Math.PI*settle);
      chunk.position.set(x+v.x*spread*(flight+.14*settle),y+v.y*flight-4.905*flight**2+bounce,
        v.z * spread * (flight+.12*settle));
      chunk.rotation.set(1.57*flight/land+spin*bounce,spin*Math.sin(Math.PI*flight/land),spin*flight);
    }
  };
}

// Soft billows around the fractured masonry, then dust at the driven wheels.
export function createDust(T, parent, car) {
  const material = new T.MeshStandardMaterial({ color: 0xffe3c6, roughness: 1 });
  const puffs = new T.InstancedMesh(new T.IcosahedronGeometry(1,1),material,30);
  puffs.name = 'Dust';
  puffs.frustumCulled = false;
  parent.add(puffs);
  const dot = new T.Object3D();
  return (time, gentle) => {
    const crash = car && time < DEPART_TIME;
    const age = time - (crash ? CRASH_TIME : DEPART_TIME+.13);
    puffs.visible = !gentle && age > 0 && age < 2.05;
    if (!puffs.visible) return;
    for (let i=0; i<puffs.count; i++) {
      const f = i/puffs.count;
      const t = ease(age - f*(crash ? .17 : 1.19),0,crash ? 1.13 : .7);
      const a = 2.4*i;
      const size = Math.sin(Math.PI*t) * (.24+.12*Math.sin(a)) * (car ? 1 : .5);
      if (crash) dot.position.set(2.35+Math.sin(a)*(1.3+1.26*t),.52+t*1.05+.67*Math.cos(a),-3.29+1.31*t);
      else dot.position.set((car ? 1.42 : .58) - 3.6*f*f + t*.57, .09+t*.45, -.66+.45*Math.sin(a));
      dot.scale.set(size*1.4,size,size);
      dot.updateMatrix();
      puffs.setMatrixAt(i,dot.matrix);
    }
    puffs.instanceMatrix.needsUpdate = true;
  };
}
