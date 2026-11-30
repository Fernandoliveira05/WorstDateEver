import WebSocket from 'ws';
import fs from 'node:fs';
const cdp='http://127.0.0.1:9222';
async function open(url){
  const r=await fetch(`${cdp}/json/new?${encodeURIComponent(url)}`,{method:'PUT'});
  const t=await r.json();const ws=new WebSocket(t.webSocketDebuggerUrl);let n=0;const p=new Map();const logs=[];
  ws.on('message',raw=>{const m=JSON.parse(raw.toString());if(m.id&&p.has(m.id)){const q=p.get(m.id);p.delete(m.id);m.error?q.reject(new Error(JSON.stringify(m.error))):q.resolve(m.result);return}
    if(m.method==='Runtime.exceptionThrown')logs.push(JSON.stringify(m.params.exceptionDetails).slice(0,1200))});
  await new Promise((res,rej)=>{ws.once('open',res);ws.once('error',rej)});
  const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++n;p.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}))});
  await send('Runtime.enable');await send('Page.enable');
  return{ws,send,logs};
}
const ev=async(send,e)=>{const r=await send('Runtime.evaluate',{expression:e,awaitPromise:true,returnByValue:true,userGesture:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.text+' '+JSON.stringify(r.exceptionDetails).slice(0,800));return r.result?.value};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function session(url='?venue=bistro'){
  const page=await open('http://127.0.0.1:5173/'+url);
  for(let i=0;i<120;i++){if(await ev(page.send,'!!window.__wde'))break;await wait(250)}
  await ev(page.send,`(()=>{window.__wde.menu?.close?.();const g=window.__wde.scene.object3D.getObjectByName('Menu 3D');if(g)g.visible=false;return true})()`);
  await page.send('Input.dispatchMouseEvent',{type:'mousePressed',x:640,y:420,button:'left',clickCount:1});
  await page.send('Input.dispatchMouseEvent',{type:'mouseReleased',x:640,y:420,button:'left',clickCount:1});
  for(let i=0;i<120;i++){if(await ev(page.send,'!!window.__wde.date.active()'))break;await wait(250)}
  await ev(page.send,`(()=>{const d=window.__wde.date;for(let i=0;i<420;i++)d.tick(1/30);window.__wde.scene.pause();return true})()`);
  return page;
}
const close=async page=>{await page.send('Page.close').catch(()=>{});page.ws.close()};
const T=`window.__wde.date.active()`;
const R=`[...${T}.npcPhysics.rigs.values()][0]`;
const tick=(page,n)=>ev(page.send,`(()=>{const d=window.__wde.date;for(let i=0;i<${n};i++)d.tick(1/30);return true})()`);
const snap=page=>ev(page.send,`(()=>{const r=${R};return r?.snapshot()})()`);
const results={runtime:{}};
const record=(name,value)=>{results[name]=value;console.log(name,JSON.stringify(value).slice(0,280))};

// A — gravity / no muscle controllers
{
  const page=await session();
  results.runtime.phase=await ev(page.send,`window.__wde.date.getView().session.phase`);
  const before=await snap(page);
  await ev(page.send,`(()=>{const np=${T}.npcPhysics;np.setMusclesEnabled(false,0);return true})()`);
  await tick(page,90);
  const after=await snap(page);
  record('A_gravity',{stateBefore:before.state,stateAfter:after.state,headBefore:before.head.position,headAfter:after.head.position,
    pelvisBefore:before.pelvis.position,pelvisAfter:after.pelvis.position,drop:+(before.head.position[1]-after.head.position[1]).toFixed(3)});
  await close(page);
}

// B — animation-independent impulse (no hit clips are applied anywhere)
{
  const page=await session();
  const before=await snap(page);
  await ev(page.send,`(()=>{const r=${R};for(const e of r.entries){e.body.velocity.setZero();e.body.angularVelocity.setZero()}const c=r.byKey.get('chest').body.position;r.applyImpulse('chest',{x:4,y:.4,z:0},{x:c.x,y:c.y,z:c.z});window.__qaB=[c.x,c.y,c.z,r.byKey.get('chest').body.velocity.x];return true})()`);
  await tick(page,5);
  const after=await snap(page);
  const immediate=await ev(page.send,`window.__qaB`);
  record('B_animation_independent',{state:after.state,immediateChestVelocityX:+immediate[3].toFixed(3),
    chestDelta:+(after.chest.position[0]-before.chest.position[0]).toFixed(3),
    headDelta:+(after.head.position[0]-before.head.position[0]).toFixed(3)});
  await close(page);
}

// C — directional impulses must produce opposite motion
for(const sign of [1,-1]){
  const page=await session();
  const before=await snap(page);
  const immediate=await ev(page.send,`(()=>{const r=${R};for(const e of r.entries){e.body.velocity.setZero();e.body.angularVelocity.setZero()}const c=r.byKey.get('chest').body.position;r.applyImpulse('chest',{x:${4*sign},y:0,z:0},{x:c.x,y:c.y,z:c.z});return r.byKey.get('chest').body.velocity.x})()`);
  await tick(page,1);
  const after=await snap(page);
  record('C_direction_'+(sign>0?'plus':'minus'),{state:after.state,immediateChestVelocityX:+immediate.toFixed(3),
    chestDx:+(after.chest.position[0]-before.chest.position[0]).toFixed(3),
    headDx:+(after.head.position[0]-before.head.position[0]).toFixed(3)});
  await close(page);
}

// D — off-centre impulse produces angular motion
{
  const page=await session();
  await ev(page.send,`(()=>{const r=${R};const h=r.byKey.get('head').body;r.applyImpulse('head',{x:1.4,y:.2,z:0},{x:h.position.x,y:h.position.y+.07,z:h.position.z+.05});window.__qaD={w:[h.angularVelocity.x,h.angularVelocity.y,h.angularVelocity.z]};return true})()`);
  const d=await ev(page.send,`window.__qaD`);
  await tick(page,2);
  const after=await snap(page);
  record('D_off_center',{angularVelocity:d.w.map(v=>+v.toFixed(3)),headState:after.state});
  await close(page);
}

// E — arm isolation, F — propagation into connected bodies
{
  const page=await session();
  const before=await snap(page);
  await ev(page.send,`(()=>{const r=${R};const a=r.byKey.get('upperArmL').body;r.applyImpulse('upperArmL',{x:1.6,y:.2,z:0},{x:a.position.x+.02,y:a.position.y+.08,z:a.position.z});return true})()`);
  await tick(page,3);
  const after=await snap(page);
  record('E_limb_isolation',{state:after.state,
    armDelta:+(after.chest.position[0]-before.chest.position[0]).toFixed(3),
    handDelta:+(after.handL.position[0]-before.handL.position[0]).toFixed(3)});
  const before2=await snap(page);
  await ev(page.send,`(()=>{const r=${R};const c=r.byKey.get('chest').body.position;r.applyImpulse('chest',{x:4,y:1,z:0},{x:c.x,y:c.y,z:c.z});return true})()`);
  await tick(page,4);
  const after2=await snap(page);
  record('F_propagation',{state:after2.state,
    chestDx:+(after2.chest.position[0]-before2.chest.position[0]).toFixed(3),
    headDx:+(after2.head.position[0]-before2.head.position[0]).toFixed(3),
    handDx:+(after2.handL.position[0]-before2.handL.position[0]).toFixed(3)});
  await close(page);
}

// G — sustained hand push
{
  const page=await session();
  const before=await snap(page);
  const c=await ev(page.send,`(()=>{const c=${R}.byKey.get('chest').body.position;return {x:c.x,y:c.y,z:c.z}})()`);
  for(let i=0;i<30;i++){
    await ev(page.send,`(()=>{const np=${T}.npcPhysics;np.handContact('qa',new AFRAME.THREE.Vector3(${c.x},${c.y-.02*i/30},${c.z+.36-.8*i/30}),1/30);return true})()`);
    await tick(page,1);
  }
  await ev(page.send,`(()=>{${T}.npcPhysics.handContact('qa',null);return true})()`);
  const after=await snap(page);
  record('G_sustained_push',{state:after.state,
    chestDz:+(after.chest.position[2]-before.chest.position[2]).toFixed(3),
    headDz:+(after.head.position[2]-before.head.position[2]).toFixed(3),
    pelvisDz:+(after.pelvis.position[2]-before.pelvis.position[2]).toFixed(3)});
  await close(page);
}

// H/J/K/L — repeated shoves, fall, collision and recovery
{
  const page=await session();
  const initial=await snap(page);
  const hits=[];
  for(let i=0;i<5;i++){
    await ev(page.send,`(()=>{const r=${R};const p=r.byKey.get('pelvis').body.position;r.applyImpulse('pelvis',{x:55,y:6,z:0},{x:p.x,y:p.y,z:p.z});return true})()`);
    await tick(page,12);
    const s=await snap(page);
    hits.push({i,state:s.state,pelvis:s.pelvis.position.map(v=>+v.toFixed(2)),head:s.head.position.map(v=>+v.toFixed(2))});
  }
  let prev=await snap(page);let maxJump=0;let minY=99;const states=[];
  for(let i=0;i<160;i++){
    await tick(page,1);
    const s=await snap(page);
    maxJump=Math.max(maxJump,Math.hypot(s.pelvis.position[0]-prev.pelvis.position[0],
      s.pelvis.position[1]-prev.pelvis.position[1],s.pelvis.position[2]-prev.pelvis.position[2]));
    minY=Math.min(minY,s.pelvis.position[1],s.head.position[1],s.chest.position[1]);
    if(i%20===0||s.state!==prev.state)states.push({i,state:s.state,pelvis:s.pelvis.position.map(v=>+v.toFixed(2))});
    prev=s;
  }
  const final=await snap(page);
  record('H_seated_fall',{initial:{state:initial.state,pelvis:initial.pelvis.position},hits});
  record('J_accumulating',{hits});
  record('K_environment',{minBodyY:+minY.toFixed(3),bodiesBelowFloor:minY < -.05});
  record('L_recovery',{maxPelvisJump:+maxJump.toFixed(3),states,finalState:final.state,
    finalPelvis:final.pelvis.position.map(v=>+v.toFixed(2)),finalHead:final.head.position.map(v=>+v.toFixed(2))});
  await close(page);
}

// I — thrown-object mass comparison
for(const propId of ['wine-glass','bar-bottle']){
  const page=await session();
  const mass=await ev(page.send,`(()=>{const np=${T}.npcPhysics;const r=${R};for(const e of r.entries){e.body.velocity.setZero();e.body.angularVelocity.setZero()}const b=np.world.bodies.find(b=>b.userData?.prop?.id==='${propId}');if(!b)return null;b.userData.prop.owner=null;b.userData.prop.releasedAt=0;const h=r.byKey.get('head').body.position;b.position.set(h.x+.60,h.y,h.z);b.velocity.set(-8,0,0);b.angularVelocity.set(0,0,0);b.wakeUp();return {mass:b.mass,id:b.userData.prop.id}})()`);
  const before=await snap(page);
  await tick(page,7);
  const after=await snap(page);
  const impact=await ev(page.send,`(()=>{const np=${T}.npcPhysics;const r=${R};const ev=np.events.filter(e=>e.source==='object');return {events:ev.map(e=>({part:e.part,impulse:+e.impulse.toFixed(3)})),headAngular:+r.byKey.get('head').body.angularVelocity.length().toFixed(2)}})()`);
  record('I_object_'+(mass?.id??propId),{mass:mass?.mass,state:after.state,
    headDx:+(after.head.position[0]-before.head.position[0]).toFixed(3),
    chestDx:+(after.chest.position[0]-before.chest.position[0]).toFixed(3),
    impact});
  await close(page);
}

// N — candy monster face follows the physical head
{
  const page=await session('?venue=bistro&candy=pacoca');
  const candy=await ev(page.send,`(()=>{const a=${T};const ce=a.candyEffects;const face=a.group.getObjectByName('Candy monster face');const head=a.group.getObjectByName('Venue actor 0').getObjectByName('Head');return {state:ce.state,face:!!face,faceVisible:face?.visible,local:face?.position.toArray(),headWorld:head?.getWorldPosition(new AFRAME.THREE.Vector3()).toArray()}})()`);
  const before=await snap(page);
  await ev(page.send,`(()=>{const r=${R};const h=r.byKey.get('head').body;r.applyImpulse('head',{x:2.5,y:.5,z:0},{x:h.position.x,y:h.position.y+.05,z:h.position.z});return true})()`);
  await tick(page,6);
  const after=await ev(page.send,`(()=>{const a=${T};const face=a.group.getObjectByName('Candy monster face');const head=a.group.getObjectByName('Venue actor 0').getObjectByName('Head');return {local:face?.position.toArray(),headWorld:head?.getWorldPosition(new AFRAME.THREE.Vector3()).toArray(),faceWorld:face?.getWorldPosition(new AFRAME.THREE.Vector3()).toArray(),faceVisible:face?.visible}})()`);
  const afterSnap=await snap(page);
  record('N_candy_face',{candy,localBefore:candy.local,localAfter:after.local,faceVisible:after.faceVisible,
    headMoved:+(after.headWorld[0]-candy.headWorld[0]).toFixed(3),state:afterSnap.state});
  await close(page);
}

// O — rendered bone ownership matches physical bodies
{
  const page=await session();
  let worst=0;
  for(let i=0;i<12;i++){
    const error=await ev(page.send,`(()=>{const r=${R};let worst=0;for(const key of ['pelvis','chest','head','upperArmL','footR']){const e=r.byKey.get(key);const b=e.body;const t=b.quaternion.mult(e.bodyToBoneQuat);const q=e.bone.getWorldQuaternion(new AFRAME.THREE.Quaternion());const d=Math.abs(t.x*q.x+t.y*q.y+t.z*q.z+t.w*q.w);worst=Math.max(worst,2*Math.acos(Math.min(1,d)))}return worst})()`);
    worst=Math.max(worst,error);
    await tick(page,1);
  }
  record('O_animation_ownership',{worstAngleErrorRad:+worst.toFixed(5),pass:worst<.03});
  await close(page);
}

fs.mkdirSync('docs/evidence/ragdoll',{recursive:true});
fs.writeFileSync('docs/evidence/ragdoll/acceptance.json',JSON.stringify(results,null,2));
console.log('written acceptance.json');
