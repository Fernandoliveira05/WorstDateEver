import WebSocket from 'ws';import fs from 'node:fs';const cdp='http://127.0.0.1:9222';
async function open(url){const r=await fetch(`${cdp}/json/new?${encodeURIComponent(url)}`,{method:'PUT'});const t=await r.json();const ws=new WebSocket(t.webSocketDebuggerUrl);let n=0;const p=new Map();ws.on('message',raw=>{const m=JSON.parse(raw.toString());if(m.id&&p.has(m.id)){const q=p.get(m.id);p.delete(m.id);m.error?q.reject(new Error(JSON.stringify(m.error))):q.resolve(m.result)}});await new Promise((res,rej)=>{ws.once('open',res);ws.once('error',rej)});const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++n;p.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}))});await send('Runtime.enable');await send('Page.enable');return{ws,send}}
const ev=async(send,e)=>{const r=await send('Runtime.evaluate',{expression:e,awaitPromise:true,returnByValue:true,userGesture:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.text);return r.result?.value};const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function session(){const page=await open('http://127.0.0.1:5173/?venue=bistro');for(let i=0;i<120;i++){if(await ev(page.send,'!!window.__wde'))break;await wait(250)}await ev(page.send,`(()=>{window.__wde.menu?.close?.();const g=window.__wde.scene.object3D.getObjectByName('Menu 3D');if(g)g.visible=false;return true})()`);await page.send('Input.dispatchMouseEvent',{type:'mousePressed',x:640,y:420,button:'left',clickCount:1});await page.send('Input.dispatchMouseEvent',{type:'mouseReleased',x:640,y:420,button:'left',clickCount:1});for(let i=0;i<120;i++){if(await ev(page.send,'!!window.__wde.date.active()'))break;await wait(250)}await ev(page.send,`(()=>{const d=window.__wde.date;for(let i=0;i<420;i++)d.tick(1/30);window.__wde.scene.pause();return true})()`);return page}
const R=`[...window.__wde.date.active().npcPhysics.rigs.values()][0]`;
const out={};
for(const sign of [1,-1]){
  const page=await session();
  out['direction_'+(sign>0?'plus':'minus')]=await ev(page.send,`(()=>{const d=window.__wde.date;const r=${R};for(const e of r.entries){e.body.velocity.setZero();e.body.angularVelocity.setZero()}const c=r.byKey.get('chest');const before=c.body.position.clone();r.applyImpulse('chest',{x:${4*sign},y:0,z:0},{x:before.x,y:before.y,z:before.z});const v0=[c.body.velocity.x,c.body.velocity.y,c.body.velocity.z];d.tick(1/30);return {immediateVelocity:v0.map(v=>+v.toFixed(3)),chestDx:+(c.body.position.x-before.x).toFixed(4),state:r.state}})()`);
  await page.send('Page.close').catch(()=>{});page.ws.close();
}
{
  const page=await session();
  out.offCenter=await ev(page.send,`(()=>{const d=window.__wde.date;const r=${R};for(const e of r.entries){e.body.velocity.setZero();e.body.angularVelocity.setZero()}const h=r.byKey.get('head');r.applyImpulse('head',{x:1.4,y:.2,z:0},{x:h.body.position.x,y:h.body.position.y+.07,z:h.body.position.z+.05});const w0=[h.body.angularVelocity.x,h.body.angularVelocity.y,h.body.angularVelocity.z];d.tick(1/30);return {immediateAngular:w0.map(v=>+v.toFixed(3)),state:r.state}})()`);
  await page.send('Page.close').catch(()=>{});page.ws.close();
}
{
  const page=await session();
  out.limb=await ev(page.send,`(()=>{const d=window.__wde.date;const r=${R};for(const e of r.entries){e.body.velocity.setZero();e.body.angularVelocity.setZero()}const a=r.byKey.get('upperArmL');const h=r.byKey.get('handL');const c=r.byKey.get('chest');const rel0=h.body.position.clone().vsub(c.body.position);r.applyImpulse('upperArmL',{x:1.2,y:.15,z:0},{x:a.body.position.x+.02,y:a.body.position.y+.08,z:a.body.position.z});for(let i=0;i<3;i++)d.tick(1/30);const rel1=h.body.position.clone().vsub(c.body.position);return {relativeHandDisplacement:+rel1.vsub(rel0).length().toFixed(3),sign:Math.sign(rel1.x-rel0.x),state:r.state}})()`);
  await page.send('Page.close').catch(()=>{});page.ws.close();
}
{
  const page=await session();
  out.propagation=await ev(page.send,`(()=>{const d=window.__wde.date;const r=${R};for(const e of r.entries){e.body.velocity.setZero();e.body.angularVelocity.setZero()}const c=r.byKey.get('chest'),h=r.byKey.get('head'),a=r.byKey.get('upperArmL');const b={c:c.body.position.clone(),h:h.body.position.clone(),a:a.body.position.clone()};r.applyImpulse('chest',{x:3.0,y:.1,z:0},{x:b.c.x,y:b.c.y+.18,z:b.c.z});for(let i=0;i<3;i++)d.tick(1/30);return {chestDx:+(c.body.position.x-b.c.x).toFixed(3),headDx:+(h.body.position.x-b.h.x).toFixed(3),armDx:+(a.body.position.x-b.a.x).toFixed(3),headAngular:+h.body.angularVelocity.length().toFixed(2),armAngular:+a.body.angularVelocity.length().toFixed(2),state:r.state}})()`);
  await page.send('Page.close').catch(()=>{});page.ws.close();
}
fs.writeFileSync('docs/evidence/ragdoll/impulse-results.json',JSON.stringify(out,null,2));
console.log(JSON.stringify(out,null,2));
