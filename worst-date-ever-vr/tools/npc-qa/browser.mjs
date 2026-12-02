import WebSocket from 'ws';
const cdp=process.env.WDE_CDP_URL ?? 'http://127.0.0.1:9222';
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
  const page=await open((process.env.WDE_QA_GAME_URL ?? 'http://127.0.0.1:5173')+'/'+url);
  for(let i=0;i<120;i++){if(await ev(page.send,'!!window.__wde'))break;await wait(250)}
  await ev(page.send,`(()=>{window.__wde.menu?.close?.();const g=window.__wde.scene.object3D.getObjectByName('Menu 3D');if(g)g.visible=false;return true})()`);
  await page.send('Input.dispatchMouseEvent',{type:'mousePressed',x:640,y:420,button:'left',clickCount:1});
  await page.send('Input.dispatchMouseEvent',{type:'mouseReleased',x:640,y:420,button:'left',clickCount:1});
  for(let i=0;i<120;i++){if(await ev(page.send,'!!window.__wde?.date?.active()'))break;await wait(250)}
  await ev(page.send,`(()=>{const d=window.__wde.date;for(let i=0;i<420;i++)d.tick(1/30);window.__wde.scene.pause();return true})()`);
  return page;
}
const close=async page=>{await page.send('Page.close').catch(()=>{});page.ws.close()};

export { ev, session, close };
