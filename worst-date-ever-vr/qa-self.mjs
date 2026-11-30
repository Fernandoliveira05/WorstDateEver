import WebSocket from 'ws';const cdp='http://127.0.0.1:9222';
async function open(url){const r=await fetch(`${cdp}/json/new?${encodeURIComponent(url)}`,{method:'PUT'});const t=await r.json();const ws=new WebSocket(t.webSocketDebuggerUrl);let n=0;const p=new Map();ws.on('message',raw=>{const m=JSON.parse(raw.toString());if(m.id&&p.has(m.id)){const q=p.get(m.id);p.delete(m.id);m.error?q.reject(new Error(JSON.stringify(m.error))):q.resolve(m.result)}});await new Promise((res,rej)=>{ws.once('open',res);ws.once('error',rej)});const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++n;p.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}))});await send('Runtime.enable');await send('Page.enable');return{ws,send}}
const ev=async(send,e)=>{const r=await send('Runtime.evaluate',{expression:e,awaitPromise:true,returnByValue:true,userGesture:true});if(r.exceptionDetails)return{__error:r.exceptionDetails.text,detail:r.exceptionDetails};return r.result?.value};const wait=ms=>new Promise(r=>setTimeout(r,ms));
const {ws,send}=await open('http://127.0.0.1:5173/?venue=bistro');
for(let i=0;i<120;i++){if(await ev(send,'!!window.__wde'))break;await wait(250)}
await ev(send,`(()=>{window.__wde.menu?.close?.();const g=window.__wde.scene.object3D.getObjectByName('Menu 3D');if(g)g.visible=false;return true})()`);
await send('Input.dispatchMouseEvent',{type:'mousePressed',x:640,y:420,button:'left',clickCount:1});await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:640,y:420,button:'left',clickCount:1});
for(let i=0;i<120;i++){if(await ev(send,'!!window.__wde.date.active()'))break;await wait(250)}
console.log(JSON.stringify(await ev(send,`(()=>{const d=window.__wde.date;for(let i=0;i<420;i++)d.tick(1/30);const r=[...d.active().npcPhysics.rigs.values()][0];const s=r.snapshot();return {state:s.state,pelvis:s.pelvis.position,head:s.head.position,self:s.selfContacts}})()`),null,2));
await send('Page.close').catch(()=>{});ws.close();
