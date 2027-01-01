'use strict';
// QA only. Two isolated guest profiles. Use stock browser testing devices.
// No recorded speech, frames, player details or room codes in test output.
const {chromium,firefox}=require('playwright');
const assert=require('node:assert/strict');
const target='https://bisca-de-nove.onrender.com/';
const kind=(process.argv[2]||'cf').slice(0,2);const order=(process.argv[2]||'cf').slice(2);
const out=(...x)=>console.log('MEDIA',kind,...x);
const sleep=t=>new Promise(r=>setTimeout(r,t));
const {spawn}=require('node:child_process');
const monitors=[];
function measureOutput(tag){
 const proc=spawn('parec',['--raw','--format=s16le','--channels=1','--rate=16000','--latency-msec=35','--device='+tag+'.monitor'],{stdio:['ignore','pipe','inherit']});
 let max=0,count=0;
 proc.stdout.on('data',data=>{
  let sum=0;const len=data.length>>1;
  for(let n=0;n<len;n++){const x=data.readInt16LE(n*2)/32768;sum+=x*x}
  if(len)max=Math.max(max,Math.sqrt(sum/len));count+=len;
 });
 return {reset(){max=count=0},peak(){return Number(max.toFixed(5))},n(){return count},stop(){proc.kill()}};
}
const browsers=[],players=[],errors=[];
let step='initial',call='-';
async function participant(engine){
 const tag='bisca'+players.length;monitors.push(measureOutput(tag));
 const env={...process.env,PULSE_SINK:tag};
 const chrome=engine==='c';
 const browser=chrome
  ?await chromium.launch({env,headless:false,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--allow-loopback-in-peer-connection']})
  :await firefox.launch({env,headless:false,firefoxUserPrefs:{'media.navigator.streams.fake':true,'media.navigator.permission.disabled':true,'media.peerconnection.ice.loopback':true}});
 browsers.push(browser);
 const context=await browser.newContext({locale:'pt-PT',viewport:{width:1366,height:768}});
 if(chrome)await context.grantPermissions(['camera','microphone'],{origin:target});
 const page=await context.newPage();players.push(page);
 page.setDefaultTimeout(18000);
 page.on('pageerror',e=>errors.push(e.name));
 await page.addInitScript(()=>{
  const add=RTCPeerConnection.prototype.addTrack;
  RTCPeerConnection.prototype.addTrack=function(...args){window.lastPeer=this;return Reflect.apply(add,this,args)};
 });
 out('browser',engine,browser.version(),order);
 return page;
}
const click=async(p,id)=>{
 await p.bringToFront();
 const el=p.locator('#'+id);await el.waitFor({state:'visible'});
 await el.press('Enter');
};
async function openRoom(a,b){
 step='home';
 await a.goto(target,{timeout:60000});
 assert.equal(await a.title(),'Bisca de Nove 5.8');
 step='open menu';await click(a,'startGame');
 if(!await a.locator('#create').isVisible()){await sleep(650);if(!await a.locator('#create').isVisible())await click(a,'startGame')}
 step='create';await click(a,'create');
 await a.locator('#waiting').waitFor();
 const code=await a.evaluate(()=>session.room);
 step='invitation';await b.goto(target+'?mesa='+encodeURIComponent(code),{timeout:60000});
 await click(b,'joinButton');
 await Promise.all(players.map(p=>p.locator('#rollDice').waitFor()));
 step='dice';
 for(let i=0;i<20;i++){
  for(const p of players)if(await p.locator('#rollDice:visible:enabled').count())await click(p,'rollDice');
  if(await a.locator('#board').isVisible()&&await b.locator('#board').isVisible())break;
  await sleep(600);
 }
 for(const p of players){
  await p.locator('#hand button').first().waitFor();
  assert.equal(await p.locator('#hand button').count(),9);
  await p.locator('#callAudio').waitFor();
  await click(p,'gameMenu');
  if(await p.locator('#backgroundMusicMenu').getAttribute('aria-pressed')==='true')await click(p,'backgroundMusicMenu');
  if(await p.locator('#soundEffects').isChecked())await p.locator('#soundEffects').press('Space');
  await click(p,'closeMenu');
 }
 out('private table ready');
}
async function inspect(p,video){
 return p.evaluate(async wantVideo=>{
  const a=document.getElementById('remoteAudio'),v=document.getElementById('remoteVideo');
  const at=a.srcObject?.getAudioTracks()[0],vt=v.srcObject?.getVideoTracks()[0];
  const info={playing:false,audio:0,changes:0,frames:0,video:false};
  if(!at)return info;
  const ac=new AudioContext(),src=ac.createMediaStreamSource(a.srcObject),an=ac.createAnalyser();
  an.fftSize=2048;const data=new Float32Array(an.fftSize);
  const silence=ac.createGain();silence.gain.value=0;
  src.connect(an);an.connect(silence);silence.connect(ac.destination);ac.resume().catch(()=>{});
  const c=document.createElement('canvas');c.width=96;c.height=64;
  const ctx=c.getContext('2d',{willReadFrequently:true});
  const t=a.currentTime,u=v.currentTime,c0=ac.currentTime;
  let prev=null,peak=0;
  try{
   for(let j=0;j<90;j++){
    await new Promise(r=>setTimeout(r,50));
    an.getFloatTimeDomainData(data);
    let sum=0;for(const x of data)sum+=x*x;
    peak=Math.max(peak,Math.sqrt(sum/data.length));
    if(wantVideo&&v.videoWidth>0&&v.readyState>=2&&!v.paused&&j%3===0){
     ctx.drawImage(v,0,0,c.width,c.height);
     const f=ctx.getImageData(0,0,c.width,c.height).data;
     if(prev){
      let changed=0;
      for(let k=0;k<f.length;k+=4)if(Math.abs(f[k]-prev[k])+Math.abs(f[k+1]-prev[k+1])+Math.abs(f[k+2]-prev[k+2])>30)changed++;
      if(changed>=4)info.changes++;
     }
     prev=f;info.frames++;
    }
    if(j>=39&&peak>.0005&&(!wantVideo||info.changes>=3))break;
   }
   info.playing=at.readyState==='live'&&at.enabled&&!at.muted&&!a.paused&&!a.muted&&a.volume>0&&a.currentTime>t;
   info.audio=Number(peak.toFixed(5));info.clock=Number((ac.currentTime-c0).toFixed(2));info.ctx=ac.state;
   info.video=!!(vt?.readyState==='live'&&!vt.muted&&!v.paused&&v.videoWidth>0&&v.videoHeight>0&&v.currentTime>u);
   return info;
  }finally{src.disconnect();an.disconnect();silence.disconnect();await ac.close()}
 },video);
}
async function report(reason){
 for(const [i,p] of players.entries()){
  const st=await p.evaluate(async()=>{
   const pc=window.lastPeer,a=document.getElementById('remoteAudio');
   const tr=a?.srcObject?.getAudioTracks()[0];
   const status=document.getElementById('callStatus')?.textContent?.slice(0,53);
   let stats=[];
   if(pc&&!['closed','failed'].includes(pc.connectionState))stats=Array.from((await pc.getStats()).values());
   const audio=stats.find(s=>s.type==='inbound-rtp'&&(s.kind||s.mediaType)==='audio');
   return {pc:pc?.connectionState,packets:audio?.packetsReceived,live:tr?.readyState,trackMuted:tr?.muted,paused:a?.paused,muted:a?.muted,ready:a?.readyState,ct:a?.currentTime,visible:document.visibilityState,status};
  }).catch(()=>({error:true}));
  out('DIAG',call,reason,i,monitors[i].peak(),JSON.stringify(st));
 }
}
async function measure(video,label){
 step=label;
 const timer=setTimeout(()=>report('slow').catch(()=>{}),7500);
 try{await Promise.all(players.map(p=>p.waitForFunction(v=>{
  const a=document.getElementById('remoteAudio'),m=document.getElementById('remoteVideo');
  return a.srcObject?.getAudioTracks().length&&!a.paused&&a.readyState>=2&&(!v||m.videoWidth>0&&m.readyState>=2&&!m.paused);
 },video,{timeout:24000,polling:150})));}finally{clearTimeout(timer);}
 await sleep(650);
 monitors.forEach(m=>m.reset());
 const samples=await Promise.all(players.map(p=>inspect(p,video)));
 for(const [i,s] of samples.entries()){s.output=monitors[i].peak();s.n=monitors[i].n();out(call,label,i,JSON.stringify(s))}
 
 for(const x of samples){
  assert.ok(x.playing&&x.audio>.0005,'no decoded audio');
  assert.ok(x.output>.0005&&x.n>4000,'no signal at Linux audio output');
  if(video)assert.ok(x.video&&x.changes>=3,'no moving image');
 }
}
async function exercise(caller,video){
 call=(video?'video':'voice')+'-'+(caller?'B':'A');
 const x=players[caller],y=players[1-caller];
 step='dial';await click(x,video?'callVideo':'callAudio');
 step='accept';await y.bringToFront();await y.getByRole('button',{name:video?'Aceitar videochamada':'Aceitar chamada de voz',exact:true}).press('Enter');
 await measure(video,'both-directions');
 step='mic-off';await click(x,'callMic');
 assert.equal(await x.locator('#callMic').getAttribute('aria-pressed'),'true');
 await sleep(950);
 const m=monitors[1-caller];m.reset();
 const silence=await inspect(y,false);out(call,'muted output',m.peak(),m.n());
 assert.ok(m.peak()<.001&&m.n()>4000,'mute failed on output');
 out(call,'muted microphone peak',silence.audio);
 assert.ok(silence.audio<.001,'loud while muted');
 step='mic-on';await click(x,'callMic');assert.equal(await x.locator('#callMic').getAttribute('aria-pressed'),'false');
 if(video){
  step='camera-off';await click(x,'callCam');
  await x.waitForFunction(()=>document.querySelector('#localVideo').srcObject?.getVideoTracks().length===0);
  assert.equal(await x.locator('#callCam').getAttribute('aria-pressed'),'true');
  await sleep(600);step='camera-on';await click(x,'callCam');
  await x.waitForFunction(()=>document.querySelector('#localVideo').srcObject?.getVideoTracks()[0]?.readyState==='live');
 }
 await measure(video,'restored');
 step='end';await click(y,'callEnd');
 await Promise.all(players.map(p=>p.waitForFunction(()=>['localVideo','remoteAudio','remoteVideo'].every(k=>!document.getElementById(k).srcObject)&&!document.getElementById('callAudio').hidden&&!document.getElementById('callAudio').disabled,null,{polling:200})));
 out(call,'PASS');
}
async function leave(){
 for(const p of players){
  try{
   if(await p.locator('#callEnd').isVisible())await p.locator('#callEnd').click({timeout:2000});
   if(await p.locator('#gameMenu').isVisible()){
    if(!await p.locator('#leave').isVisible())await p.locator('#gameMenu').click({timeout:2000});
    await p.locator('#leave').click({timeout:2500});
    await p.locator('#confirmLeave').click({timeout:2500});
   }
  }catch{}
 }
}
(async()=>{
 assert.equal(process.platform,'linux');assert.match(kind,/^[cf]{2}$/);
 try{
  const a=await participant(kind[0]),b=await participant(kind[1]);
  await openRoom(a,b);
  const sequence=order==='voice'?[[1,false],[0,false],[0,true],[1,true]]:[[0,true],[1,false],[1,true],[0,false]];
  for(const [who,video] of sequence){await exercise(who,video);if(order==='voice')await sleep(2500);}
  step='back to play';
  for(let turn=1;turn<=2;turn++){
   step='trick '+turn+' lead';
   const previous=await a.evaluate(()=>state?.last_trick?.event??0);
   const lead=await a.locator('#hand button[aria-disabled=false]').count()?a:b;
   const reply=lead===a?b:a;
   for(const p of [lead,reply]){
    step='trick '+turn+(p===lead?' lead':' response');
    await p.bringToFront();
    const card=p.locator('#hand button[aria-disabled=false]').first();
    await card.waitFor();await card.press('Enter');await click(p,'yes');
    if(p===lead)await reply.locator('#hand button[aria-disabled=false]').first().waitFor();
   }
   step='saved trick '+turn;
   const checks=[];
   for(const p of players){
    await p.bringToFront();
    await p.waitForFunction(old=>state.last_trick?.event>old&&state.last_trick.cards?.length===2&&state.phase==='play'&&state.table.length===0,previous,{timeout:24000,polling:150});
    checks.push(await p.evaluate(()=>({event:state.last_trick.event,won:state.last_trick.winner,stock:state.stock_count,turn:state.turn,canPlay:document.querySelectorAll('#hand button[aria-disabled=false]').length>0,buttons:document.querySelectorAll('#hand button').length,available:!document.querySelector('#callAudio').disabled})));
   }
   out('saved trick',turn,JSON.stringify(checks));
   assert.equal(checks[0].event,checks[1].event);
   assert.equal(checks[0].won,checks[1].won);
   assert.equal(checks.filter(c=>c.canPlay).length,1);
   for(const c of checks){assert.equal(c.stock,22-2*turn);assert.equal(c.turn,c.won);assert.equal(c.buttons,9);assert.ok(c.available)}
  }
  assert.deepEqual(errors,[]);out('PASS: all calls ended and two consecutive tricks verified on both players');
 }catch(e){
  await report('failure').catch(()=>{});
  out('FAIL',call,step,e.name,errors,String(e.message).split('\n')[0].replace(/https?:\S+/g,'[url]').slice(0,100));
  for(const p of players)out('status',await p.evaluate(()=>['callStatus','callReception'].map(k=>document.getElementById(k)?.textContent?.slice(0,102))).catch(()=>[]));
  process.exitCode=1;
 }finally{await leave();monitors.forEach(m=>m.stop());await Promise.all(browsers.map(b=>b.close()))}
})().catch(err=>{out('unexpected failure',err.name);process.exitCode=1});
