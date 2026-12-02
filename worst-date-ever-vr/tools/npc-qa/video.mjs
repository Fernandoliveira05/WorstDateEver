import WebSocket from 'ws';import fs from 'node:fs';const cdp=process.env.WDE_CDP_URL ?? 'http://127.0.0.1:9222';
const gameBase=process.env.WDE_QA_GAME_URL ?? 'http://127.0.0.1:5173';
const scenario=process.argv[2]||'fall';
async function open(url){const r=await fetch(`${cdp}/json/new?${encodeURIComponent(url)}`,{method:'PUT'});const t=await r.json();const ws=new WebSocket(t.webSocketDebuggerUrl);let n=0;const p=new Map();const logs=[];ws.on('message',raw=>{const m=JSON.parse(raw.toString());if(m.id&&p.has(m.id)){const q=p.get(m.id);p.delete(m.id);m.error?q.reject(new Error(JSON.stringify(m.error))):q.resolve(m.result);return}if(m.method==='Runtime.consoleAPICalled')logs.push(m.params.args.map(a=>a.value??a.description??'').join(' '));if(m.method==='Runtime.exceptionThrown')logs.push('EXCEPTION '+JSON.stringify(m.params.exceptionDetails).slice(0,1000))});await new Promise((res,rej)=>{ws.once('open',res);ws.once('error',rej)});const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++n;p.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}))});await send('Runtime.enable');await send('Page.enable');await send('Emulation.setDeviceMetricsOverride',{width:1280,height:720,deviceScaleFactor:1,mobile:false});return{ws,send,logs}}
const ev=async(send,e)=>{const r=await send('Runtime.evaluate',{expression:e,awaitPromise:true,returnByValue:true,userGesture:true});if(r.exceptionDetails)return{__error:r.exceptionDetails.text,detail:r.exceptionDetails};return r.result?.value};const wait=ms=>new Promise(r=>setTimeout(r,ms));
const dir='docs/evidence/ragdoll/'+scenario;
fs.mkdirSync(dir,{recursive:true});
const {ws,send,logs}=await open(`${gameBase}/?venue=bistro`);
for(let i=0;i<120;i++){if(await ev(send,'!!window.__wde'))break;await wait(250)}
await ev(send,`(()=>{window.__wde.menu?.close?.();const g=window.__wde.scene.object3D.getObjectByName('Menu 3D');if(g)g.visible=false;return true})()`);
await send('Input.dispatchMouseEvent',{type:'mousePressed',x:640,y:420,button:'left',clickCount:1});await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:640,y:420,button:'left',clickCount:1});
for(let i=0;i<120;i++){if(await ev(send,'!!window.__wde.date.active()'))break;await wait(250)}
const warmup = scenario === 'walking' ? 205 : 420;
const setup=await ev(send,`(()=>{const d=window.__wde.date;for(let i=0;i<${warmup};i++)d.tick(1/30);const s=window.__wde.scene;s.pause();
  const a=d.active();const g=a.group;for(let i=1;i<6;i++){const o=g.getObjectByName('Venue actor '+i);if(o)o.visible=false}const v=g.getObjectByName('Event visitor for bia');if(v)v.visible=false;
  for(const n of ['Conversation and feedback','Table props']){const o=g.getObjectByName(n);if(o)o.visible=false}
  const furn=g.getObjectByName('Venue furniture');if(furn)furn.children.forEach(o=>{if(Math.abs(o.position.x)<.4&&Math.abs(o.position.z+.27)<.4)o.visible=false});
  const arch=g.getObjectByName('Venue architecture');if(arch)arch.children.forEach(o=>{if(Math.abs(o.position.x)<.4&&Math.abs(o.position.z+.27)<.4)o.visible=false});
  window.__wde.camera.object3D.children.forEach(c=>{if(c.type!=='PerspectiveCamera')c.visible=false});
  s.camera.children.forEach(c=>c.visible=false);
  const c=new AFRAME.THREE.PerspectiveCamera(52,1280/720,.05,60);c.position.set(2.35,1.28,-1.27);c.lookAt(new AFRAME.THREE.Vector3(0,.58,-1.27));c.updateMatrixWorld(true);s.__qaCamera=c;s.renderer.render(s.object3D,c);
  return {phase:d.getView().session.phase,actor:a.group.getObjectByName('Venue actor 0').position.toArray()}})()`);
console.log('setup',setup);
const frame=async name=>{await ev(send,`(()=>{const s=window.__wde.scene;s.renderer.render(s.object3D,s.__qaCamera);return true})()`);const r=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(dir+'/'+name+'.png',Buffer.from(r.data,'base64'))};
const tick=async n=>ev(send,`(()=>{const d=window.__wde.date;for(let i=0;i<${n};i++)d.tick(1/30);return true})()`);
const state=async()=>ev(send,`(()=>{const r=[...window.__wde.date.active().npcPhysics.rigs.values()][0];const s=r?.snapshot();return s?{state:s.state,pelvis:s.pelvis.position.map(v=>+v.toFixed(2)),chest:s.chest.position.map(v=>+v.toFixed(2)),head:s.head.position.map(v=>+v.toFixed(2))}:null})()`);
const rows=[];
if(scenario==='walking'){
  await frame('000-idle');rows.push({f:0,s:await state()});
  const chest=await ev(send,`(()=>{const a=window.__wde.date.active();const b=a.group.getObjectByName('Venue actor 0').getObjectByName('Chest');const p=b.getWorldPosition(new AFRAME.THREE.Vector3());return {x:p.x,y:p.y,z:p.z}})()`);
  const npPush=async z=>ev(send,`(()=>{window.__wde.date.active().npcPhysics.handContact('qa',new AFRAME.THREE.Vector3(${chest.x},${chest.y},${z}),1/30);return true})()`);
  await npPush(chest.z+.28);await tick(1);
  await npPush(chest.z-.02);await tick(1);
  for(let i=1;i<=22;i++){await tick(1);await frame(String(i).padStart(3,'0'));rows.push({f:i,s:await state()})}
  await ev(send,`(()=>{window.__wde.date.active().npcPhysics.handContact('qa',null);return true})()`);
}else if(scenario==='gravity'){
  await frame('000-idle');rows.push({f:'000-idle',s:await state()});
  await ev(send,`(()=>{const np=window.__wde.date.active().npcPhysics;np.setMusclesEnabled(false,0);return true})()`);
  for(let i=1;i<=20;i++){await tick(4);await frame(String(i).padStart(3,'0'));rows.push({f:i,s:await state()})}
}else if(scenario==='push'){
  await frame('000-idle');rows.push({f:0,s:await state()});
  await ev(send,`(()=>{const r=window.__wde.date.active().npcPhysics.diagnosticRig(0);const c=r.byKey.get('pelvis').body.position;window.__qaTarget={x:c.x,y:c.y,z:c.z+.34};return true})()`);
  for(let i=1;i<=30;i++){
    await ev(send,`(()=>{const np=window.__wde.date.active().npcPhysics;const t=window.__qaTarget;np.handContact('qa',new AFRAME.THREE.Vector3(t.x,t.y-.02*${i}/30,t.z-.7*${i}/30),1/30);return true})()`);
    await tick(1);if(i%2===0){await frame(String(i).padStart(3,'0'));rows.push({f:i,s:await state()})}
  }
  await ev(send,`(()=>{const np=window.__wde.date.active().npcPhysics;np.handContact('qa',null);return true})()`);
  for(let i=31;i<=50;i+=2){await tick(2);await frame(String(i).padStart(3,'0'));rows.push({f:i,s:await state()})}
}else{
  await frame('000-idle');rows.push({f:0,s:await state()});
  for(let hit=0;hit<3;hit++){
    await ev(send,`(()=>{const r=window.__wde.date.active().npcPhysics.diagnosticRig(0);const p=r.byKey.get('pelvis').body.position;r.applyImpulse('pelvis',{x:55,y:6,z:0},{x:p.x,y:p.y,z:p.z});return true})()`);
    for(let i=0;i<4;i++){await tick(4);await frame(String(hit*4+i+1).padStart(3,'0'));rows.push({f:hit*4+i+1,s:await state()})}
  }
  for(let i=13;i<=40;i++){await tick(5);await frame(String(i).padStart(3,'0'));rows.push({f:i,s:await state()})}
}
fs.writeFileSync(dir+'/frames.json',JSON.stringify(rows,null,2));
console.log('frames',rows.length,'logs',logs.slice(-3));
await send('Page.close').catch(()=>{});ws.close();
