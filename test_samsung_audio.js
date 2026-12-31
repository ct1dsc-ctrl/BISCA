'use strict';
// Exercise the actual call controller with simulated media and signaling.
// No real Android device or microphone is accessed by this test.
const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs');
const code=fs.readFileSync('call55.js','utf8');
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function fixture({ua='Android SamsungBrowser/30.0 Chrome/143',brands=[],failure='',stats='sound',graph='normal',ringtone=false,missing=false}={}){
 const nodes=new Map(),contexts=[],trace=[],timers=new Map(),events={};
 let peer,poll,seq=0,reads=0,invite,clock=0;
 class El{
  constructor(){this.textContent='';this.style={};this.attrs={};this.children=[];this.paused=true;this.muted=false;this.currentTime=0;this.readyState=3;this.classList={toggle(){}};}
  set id(v){nodes.set(v,this);}
  append(...els){this.children.push(...els);}
  after(...els){this.afterNodes=els;}
  before(){} removeAttribute(k){delete this[k];}
  setAttribute(a,v){this.attrs[a]=v;}
  getAttribute(a){return this.attrs[a];}
  play(){if(failure==='element'||(failure==='native'&&this.srcObject&&!this.muted&&!this.rejected&&(this.rejected=true)))return Promise.reject(Error());this.paused=false;return Promise.resolve();}
  pause(){this.paused=true;this.onpause?.();}
  focus(){} animate(){} contains(){return false;}
 }
 function get(k){if(!nodes.has(k))nodes.set(k,new El());return nodes.get(k);}
 const document={body:new El(),getElementById:get,createElement:()=>new El(),addEventListener:(k,fn)=>events[k]=fn,querySelector:()=>null};
 class MediaStream{
  constructor(tracks){this.tracks=tracks;}
  getTracks(){return this.tracks;}
  getAudioTracks(){return this.tracks.filter(t=>t.kind==='audio');}
  getVideoTracks(){return [];}
 }
 class Track extends EventTarget{
  constructor(){super();this.kind='audio';this.readyState='live';this.enabled=true;}
  stop(){this.readyState='ended';}
 }
 const local=new Track(),remote=new Track();
 class Context{
  constructor(){this.state='suspended';this.destination={};contexts.push(this);}
  get currentTime(){return graph==='silent-decoder'||graph==='decoded'?clock:undefined;}
  resume(){trace.push('resume');if(failure==='resume')return Promise.reject(Error());if(failure==='pending')return new Promise(()=>{});this.state='running';return Promise.resolve();}
  createOscillator(){return {frequency:{},connect(){},start(){},stop(){}};}
  createGain(){return {gain:{setValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){},disconnect(){}};}
  createAnalyser(){
   return {fftSize:2048,connect(){},disconnect(){},getFloatTimeDomainData(levels){levels.fill(graph==='normal'||graph==='decoded'?0.1:0);}};
  }
  createMediaStreamSource(stream){
   if(failure==='source')throw Error();
   this.track=stream.getTracks()[0];
   return {connect:()=>{this.connected=true;},disconnect:node=>{if(!node)this.connected=false;}};
  }
  close(){this.state='closed';return Promise.resolve();}
 }
 class Peer{
  constructor(){peer=this;}
  addTrack(){}
  close(){this.closed=true;}
  async getStats(){
   reads++;if(stats==='unsupported')throw Error();
   return new Map([[1,{type:'inbound-rtp',kind:'audio',id:'rx',packetsReceived:stats==='none'?5:reads*5,totalSamplesDuration:stats==='stalled-decoder'?0:3*reads,totalAudioEnergy:stats==='sound'?reads:stats==='residual'?reads*3e-9:0}]]);
  }
 }
 const window={RTCPeerConnection:Peer,addEventListener(){},AudioContext:failure==='unsupported'?undefined:Context};
 const navigator={userAgent:ua,userAgentData:{brands:brands.map(brand=>({brand}))},mediaDevices:{getUserMedia:async()=>{
  if(ringtone)assert.equal(contexts[0].state,'closed');
  trace.push('microphone');if(failure==='permission')throw Error();return new MediaStream([local]);
 }}};
 const env={document,window,navigator,MediaStream,RTCPeerConnection:Peer,AbortController,btoa,tr:t=>t,stopVoice(){},
  session:{room:'test'},state:{seat:1,phase:'play'},setInterval:f=>poll=f,
  setTimeout:(f,ms)=>{timers.set(++seq,{f,ms});return seq;},clearTimeout:id=>timers.delete(id),
  requestAnimationFrame:f=>f(),matchMedia:()=>({matches:true}),
  fetch:async(_,opts)=>{
   const data=JSON.parse(opts.body);
   if(data.action==='call_poll')return {ok:true,json:async()=>({call:{modes:[invite,null],epoch:1}})};
   return {ok:true,json:async()=>({call:{modes:[data.mode,data.mode],messages:[],epoch:1}})};
  }};
 vm.runInNewContext(code,env);
 return {get,trace,contexts,local,remote,events,
  expire(){for(const t of timers.values())if(t.ms===1500)t.f();},
  async connect(kind='audio',incoming=false){
   if(incoming){
    // Avoid creating a ringtone context in the test double while polling.
    invite=kind;const C=window.AudioContext;if(!ringtone)window.AudioContext=undefined;await poll();window.AudioContext=C;
    document.body.children.find(e=>e.children?.length===3).children[1].onclick();
   }else await get(kind==='audio'?'callAudio':'callVideo').onclick();
   await flush();if(!missing)peer?.ontrack({track:remote});await flush();
   if(peer){peer.connectionState='connected';peer.onconnectionstatechange();await flush();}
  },
  lateTrack(){peer.ontrack({track:remote});},
  async probe(){
   for(let i=0;i<42;i++){
    const timer=[...timers].find(([,t])=>t.ms===200);
    if(!timer)break;
    timers.delete(timer[0]);await timer[1].f();
   }
  },
  async sample(){
   await flush();
   for(let i=0;i<30;i++){
    const timer=[...timers].find(([,t])=>t.ms===100);
    if(!timer)break;
    clock+=.1;timers.delete(timer[0]);timer[1].f();
   }
   if(failure!=='stalled')get('remoteAudio').currentTime+=3;
   for(const [id,t] of timers)if(t.ms===3000){timers.delete(id);t.f();}
   await flush();return get('repairCallSound').afterNodes?.[0]?.textContent;
  }
 };
}
(async()=>{
 for(const [kind,incoming] of [['video',false],['audio',false]]){
  const f=fixture();await f.connect(kind,incoming);
  const a=f.get('remoteAudio'),listen=f.get('callListen'),repair=f.get('repairCallSound'),ctx=f.contexts[0];
  assert.deepEqual(f.trace,['resume','microphone']);
  assert.ok(ctx.connected&&a.muted&&!a.paused&&!repair.hidden);
  assert.equal(ctx.track,f.remote);
  assert.equal(listen.getAttribute('aria-pressed'),'false');
  listen.onclick();assert.ok(!ctx.connected&&a.muted&&repair.hidden&&f.local.enabled);
  listen.onclick();assert.ok(f.contexts[1].connected&&!repair.hidden);
  repair.onclick();assert.ok(!a.muted&&!a.paused&&!f.contexts[1].connected);
  assert.equal(await f.sample(),'O navegador recebeu som.');
  repair.onclick();await flush();assert.ok(!a.paused&&a.muted&&f.contexts[2].connected);
  await f.get('callEnd').onclick();assert.ok(!a.srcObject&&f.contexts.every(c=>c.state==='closed'));
  assert.equal(await f.sample(),'');
  assert.equal(f.local.readyState,'ended');
 }
 for(const stats of ['sound','silent','none']){
  const f=fixture({graph:'stalled',stats,failure:'native'});await f.connect('audio',true);
  const a=f.get('remoteAudio');
  assert.ok(a.muted&&!a.paused);
  await f.probe();
  assert.equal(f.contexts[0].connected,stats==='none');
  assert.equal(a.muted,stats==='none');
  assert.equal(a.paused,false);
  assert.equal(f.local.enabled,true);
 }
 for(const action of ['callListen','callEnd','repairCallSound']){
  const f=fixture({graph:'stalled',failure:'native'});await f.connect('audio',true);
  await f.get(action).onclick();await f.probe();
  assert.equal(f.contexts[0].state,'closed');
  if(action==='callListen')assert.ok(f.get('remoteAudio').muted);
  if(action==='callEnd')assert.ok(!f.get('remoteAudio').srcObject);
 }
 for(const ua of ['Android Chrome/143','Android SamsungBrowser/30.0']){
  for(const kind of ['audio','video']){
   const f=fixture({ua,ringtone:true});await f.connect(kind,true);
   const a=f.get('remoteAudio');
   assert.ok(!a.paused&&!a.muted&&!f.contexts[1].connected);
   assert.equal(await f.sample(),'O navegador recebeu som.');
   assert.equal(f.contexts[1].state,'closed');
   assert.equal(f.get('callReception').getAttribute('aria-live'),'polite');
   f.get('repairCallSound').onclick();await flush();
   assert.ok(!a.paused&&a.muted&&f.contexts[2].connected);
   f.get('repairCallSound').onclick();await flush();
   assert.ok(!a.paused&&!a.muted&&!f.contexts[2].connected);
   assert.equal(await f.sample(),'O navegador recebeu som.');
  }
 }
 for(const [stats,message] of [['none','Não chegaram dados de áudio nos últimos três segundos.'],['silent','Chegaram dados de áudio, mas só houve silêncio.'],['residual','Chegaram dados de áudio, mas só houve silêncio.'],['unsupported','Não foi possível verificar a receção de som.']]){
  const f=fixture({stats});await f.connect('audio',true);
  assert.equal(await f.sample(),message);
 }
 const decoder=fixture({stats:'stalled-decoder'});await decoder.connect('audio',true);
 assert.equal(await decoder.sample(),'Não foi possível verificar a receção de som.');
 for(const ua of ['Android SamsungBrowser/30.0','Android Chrome/145']){
  const quiet=fixture({ua,stats:'sound',graph:'silent-decoder'});await quiet.connect('audio',true);
  assert.notEqual(await quiet.sample(),'O navegador recebeu som.','packet energy does not prove decoded sound');
  assert.ok(quiet.contexts[0].state==='closed'&&!quiet.get('remoteAudio').muted);
  const decoded=fixture({ua,stats:'silent',graph:'decoded'});await decoded.connect('video',true);
  assert.equal(await decoded.sample(),'O navegador recebeu som.','decoded samples take priority over a silent counter');
 }
 const late=fixture({missing:true});await late.connect('video',true);
 assert.equal(await late.sample(),'Não chegaram dados de áudio nos últimos três segundos.');
 late.lateTrack();assert.equal(await late.sample(),'O navegador recebeu som.');
 const stalled=fixture({failure:'stalled'});await stalled.connect('audio',true);
 await stalled.sample();assert.ok(stalled.contexts[0].connected&&stalled.get('remoteAudio').muted);
 for(const action of ['callListen','callEnd']){
  const f=fixture();await f.connect('audio',true);await f.get(action).onclick();
  assert.equal(await f.sample(),'');assert.equal(f.contexts[0].state,'closed');
 }
 const interrupted=fixture({ua:'iPhone Safari'});await interrupted.connect();
 interrupted.local.muted=true;interrupted.local.dispatchEvent(new Event('mute'));interrupted.expire();
 assert.ok(interrupted.get('micNotice').textContent.includes('Reiniciar microfone'));
 assert.deepEqual(interrupted.trace,['microphone']);
 interrupted.local.muted=false;interrupted.local.dispatchEvent(new Event('unmute'));
 assert.equal(interrupted.get('micNotice').textContent,'');
 await interrupted.get('callEnd').onclick();
 interrupted.local.dispatchEvent(new Event('mute'));interrupted.expire();
 assert.equal(interrupted.get('micNotice').textContent,'');
 for(const ua of ['Android Chrome/143','iPhone Safari','Windows SamsungBrowser/31']){
  const f=fixture({ua});await f.connect();
  assert.equal(f.contexts.length,0);assert.ok(!f.get('remoteAudio').paused&&!f.get('remoteAudio').muted);
  f.get('repairCallSound').onclick();assert.ok(f.contexts[0].connected&&f.get('remoteAudio').paused);
  assert.equal(await f.sample(),'');
 }
 for(const failure of ['resume','source','unsupported','permission']){
  const f=fixture({failure});await f.connect();
  assert.ok(f.contexts.every(c=>c.state==='closed'));
  if(failure!=='permission')assert.ok(!f.get('remoteAudio').paused&&!f.get('remoteAudio').muted);
  else assert.ok(!f.get('remoteAudio').srcObject);
 }
 const blocked=fixture({failure:'element'});
 await blocked.connect('audio',true);
 assert.ok(blocked.contexts[0].connected&&blocked.get('remoteAudio').paused);
 blocked.get('repairCallSound').onclick();await flush();
 assert.equal(blocked.get('resumeCallSound').hidden,false);
 blocked.events['bisca:return-home']();
 assert.equal(await blocked.sample(),'');
 const pending=fixture({failure:'pending'});
 await pending.connect();pending.expire();
 assert.ok(!pending.contexts[0].connected&&!pending.get('remoteAudio').muted);
 for(const [stats,message] of [['none','Não chegaram dados de áudio nos últimos três segundos.'],['silent','Chegaram dados de áudio, mas só houve silêncio.']]){
  const f=fixture({ua:'Android Chrome',brands:['Samsung Internet'],stats});await f.connect();
  const ctx=f.contexts[0];ctx.state='suspended';ctx.onstatechange();
  assert.ok(!ctx.connected&&!f.get('remoteAudio').muted&&!f.get('remoteAudio').paused);
  f.get('repairCallSound').onclick();assert.equal(await f.sample(),message);
  f.remote.stop();f.remote.dispatchEvent(new Event('ended'));
  assert.ok(f.contexts.every(c=>c.state==='closed')&&!f.get('remoteAudio').srcObject);
 }
 console.log('Simulated Samsung, Chrome and Safari call audio: OK');
})().catch(err=>{console.error(err);process.exitCode=1;});
