'use strict';
// Two independent Chromium processes with Android profiles and generated
// media. Exercise real signaling, ICE, audio and video on the local server.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
 const options={...(process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{}),headless:true,
  args:['--no-sandbox','--allow-loopback-in-peer-connection','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']};
 const clients=await Promise.all([0,1].map(()=>chromium.launch(options)));
 const pages=await Promise.all(clients.map(b=>b.newPage({permissions:['microphone','camera'],isMobile:true,hasTouch:true,
  viewport:{width:384,height:827},userAgent:'Mozilla/5.0 (Linux; Android 17; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36'})));
 const [a,b]=pages,origin='http://127.0.0.1:8000/',errors=[];
 const each=fn=>Promise.all(pages.map(fn));
 const click=(p,id)=>p.locator('#'+id).click();
 async function received(p){
  for(let i=0;i<80;i++){
   const advancing=await p.evaluate(async()=>{
  if(!window.pc||pc.connectionState!=='connected')return false;
  const r=[...(await pc.getStats()).values()].filter(x=>x.type==='inbound-rtp');
  const audio=r.find(x=>x.kind==='audio'),video=r.find(x=>x.kind==='video');
  const last=window.lastRx;
  window.lastRx={sound:audio?.totalAudioEnergy,frames:video?.framesDecoded};
  return audio?.packetsReceived>5&&audio.totalAudioEnergy>last?.sound&&video?.framesDecoded>last?.frames&&
   !$('remoteAudio').paused&&!$('remoteAudio').muted&&!$('remoteVideo').paused&&$('remoteVideo').videoWidth>0;
   });
   if(advancing===true)return;
   await p.waitForTimeout(300);
  }
  throw Error('No advancing remote sound and video');
 }
 async function start(run,caller){
  await each(p=>p.evaluate(x=>{
   window.run=x;window.offers=window.answers=window.opens=window.captures=window.joins=0;window.lastRx=null;
  },run));
  await click(caller,'callVideo');
  await (caller===a?b:a).getByRole('button',{name:'Aceitar videochamada'}).click();
 }
 async function finish(){
  await click(b,'callEnd');
  await each(p=>p.waitForFunction(()=>!window.biscaCallActive&&!$('localVideo').srcObject&&
   !$('remoteVideo').srcObject&&!$('remoteAudio').srcObject&&$('retryConnection').hidden));
 }
 try{
  for(const p of pages){
   p.setDefaultTimeout(20000);
   p.on('pageerror',e=>errors.push(e.message));
   await p.addInitScript(()=>{
    const capture=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia=async c=>{
     window.captures++;
     if(window.run==='denied'&&state.seat===0)throw new DOMException('Denied','NotAllowedError');
     if(window.run==='slow'&&state.seat===0)await new Promise(r=>setTimeout(r,3400));
     return capture(c);
    };
    window.RTCPeerConnection=class extends RTCPeerConnection{
     constructor(config){
      super({...config,iceServers:[],iceTransportPolicy:window.run==='blocked'?'relay':'all'});
      window.pc=this;window.opens++;
     }
    };
    const f=fetch;
    window.fetch=async (u,o)=>{
     if(o?.body&&u==='/api'){
      const d=JSON.parse(o.body),type=d.message?.type;
      if(d.action==='call_join'&&++window.joins===1&&d.accept_epoch!=null){
       if(run==='join')throw Error('dropped accept');
       if(run==='join-ack'){await f(u,o);throw Error('dropped accept reply');}
      }
      if(d.action==='call_signal'){
       if(type==='offer'){
        window.offers++;
        if(run==='offer'&&offers===1||run==='permanent'||run==='restart'&&opens===1)throw Error('dropped offer');
        if(run==='ack'&&offers===1){await f(u,o);throw Error('dropped acknowledgement');}
       }
       if(type==='answer'&&++window.answers===1&&run==='answer')throw Error('dropped answer');
      }
     }
     return f(u,o);
    };
   });
  }
  await a.goto(origin);await click(a,'startGame');await click(a,'create');await a.locator('#waiting').waitFor();
  await b.goto(origin+'?mesa='+await a.evaluate(()=>session.room));await click(b,'joinButton');
  await each(p=>p.locator('#rollDice').waitFor());
  for(let i=0;i<32&&!await a.locator('#board').isVisible();i++){
   for(const p of pages)if(await p.locator('#rollDice').isVisible()&&await p.locator('#rollDice').isEnabled())await click(p,'rollDice');
   await a.waitForTimeout(800);
  }
  await start('denied',b);
  await a.waitForFunction(()=>$('callStatus').textContent.includes('microfone ou a câmara'));
  await each(p=>p.waitForFunction(()=>!window.biscaCallActive&&!$('localVideo').srcObject));
  console.log('Permission denial cancels just the pending call');
  for(const [run,caller] of [['join',b],['join-ack',b],['slow',b],['offer',b],['answer',a],['ack',b],['restart',b]]){
   await start(run,caller);
   await each(received);
   assert.deepEqual(await each(p=>p.evaluate(()=>[opens,captures])),Array(2).fill([run==='restart'?2:1,1]));
   if(['offer','answer','ack'].includes(run))assert.equal(await (run==='answer'?b:a).evaluate(()=>run==='answer'?answers:offers),2);
   if(run.startsWith('join'))assert.equal(await a.evaluate(()=>joins),run==='join'?2:1);
   await finish();console.log(run,'remote audio energy and decoded video advanced both ways');
  }
  // An opt-out by just one player must keep the original two-click recovery.
  await b.locator('#autoRelay').uncheck();
  await start('permanent',b);
  await each(p=>p.waitForFunction(()=>!$('retryConnection').hidden&&$('callStatus').textContent.startsWith('Falhou a troca')));
  await finish();console.log('Persistent messaging failure reported separately');
  await start('blocked',b);
  await each(p=>click(p,'checkMic'));
  await each(p=>p.waitForFunction(()=>$('micNotice').textContent==='O microfone captou som.'&&$('localVideo').videoWidth>0&&!$('remoteVideo').videoWidth));
  await each(p=>p.waitForFunction(()=>!$('retryConnection').hidden&&$('callStatus').textContent.includes('ligação direta'),null,{timeout:38000}));
  for(const p of pages){
   assert.ok(await p.locator('#callBackupListen').isHidden());
   const alternative=p.getByRole('button',{name:'Tentar por outra via'});
   assert.ok(await alternative.isVisible()&&await alternative.isEnabled());
   assert.equal(await p.locator('#callStatus').getAttribute('role'),'status');
  }
  assert.deepEqual(await each(p=>p.evaluate(()=>[opens,captures])),[[2,1],[2,1]]);
  await click(a,'callMic');await click(a,'callListen');await click(a,'callCam');
  await each(p=>p.evaluate(()=>{window.run='ok';}));
  await click(b,'retryConnection');
  await each(p=>p.waitForFunction(()=>pc.connectionState==='connected'&&$('retryConnection').hidden));
  assert.ok(await b.getByRole('button',{name:'Ouvir por outra via'}).isEnabled());
  assert.ok(await a.evaluate(()=>$('remoteAudio').muted&&!$('localVideo').srcObject.getAudioTracks()[0].enabled&&
   !$('localVideo').srcObject.getVideoTracks().length));
  assert.deepEqual(await each(p=>p.evaluate(()=>[opens,captures])),[[3,1],[3,1]]);
  await click(a,'callMic');await click(a,'callListen');await click(a,'callCam');await each(received);
  await finish();console.log('No route, one automatic retry, manual recovery, both mute settings and teardown OK');
  assert.deepEqual(errors,[]);
 }catch(e){
  console.error(await each(p=>p.evaluate(()=>[$('callStatus')?.textContent,window.pc?.connectionState,window.opens,window.captures,window.lastRx])));
  throw e;
 }finally{await Promise.all(clients.map(c=>c.close()));}
})().catch(err=>{console.error(err);process.exitCode=1;});
