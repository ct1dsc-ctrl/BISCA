'use strict';
// Exercise the production controller with deterministic timers and samples.
// No real microphone, permissions, server, or dependency on a UA string.
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const code=fs.readFileSync('callBackup.js','utf8');
function fixture({worklet=true,decoder=false}={}){
 const controls={},timers=new Map(),outputs=[],contexts=[];
 let clock=0,serial=0,muted=false,seconds=0,energy=0,packets=0,health='sound',announcements=0;
 const track={enabled:true,readyState:'live'};
 const decoded={level:0};
 const timeout=(fn,ms)=>{timers.set(++serial,{fn,due:clock+ms});return serial;};
 async function tick(ms){
  const limit=clock+ms;
  for(;;){
   const next=[...timers].filter(([,t])=>t.due<=limit).sort((a,b)=>a[1].due-b[1].due)[0];
   if(!next)break;
   timers.delete(next[0]);clock=next[1].due;await next[1].fn();
  }
  clock=limit;
 }
 class Context{
  constructor(){this.state='running';contexts.push(this);}
  get currentTime(){return this.frozen??clock/1000;}
  resume(){return Promise.resolve();}
  close(){this.state='closed';return Promise.resolve();}
  createGain(){return {gain:{},connect(){},disconnect(){}};}
  createMediaStreamSource(){return {connect(){},disconnect(){}};}
  createAnalyser(){return {fftSize:32,connect(){},disconnect(){},getFloatTimeDomainData(v){v.fill(decoded.level);}};}
  createBuffer(){return {getChannelData:()=>new Float32Array(320)};}
  createBufferSource(){return {connect(){},disconnect(){},stop(){},start(){timeout(()=>this.onended?.(),110);}};}
 }
 const document={createElement:()=>({setAttribute(){}}),getElementById:()=>({
  after(...items){for(const i of items)controls[i.id]=i;}
 })};
 const window={AudioContext:Context,AudioWorkletNode:worklet?class{}:undefined};
 const channel=label=>({label,readyState:'connecting',close(){this.closed=true;}});
 const pc={connectionState:'connected',createDataChannel(label){
  const c=channel(label);outputs.push(c);return c;
 },async getStats(){
  if(health==='missing')throw Error('stats unavailable');
  if(health!=='stalled'){seconds+=.8;packets+=40;}
  if(health==='sound')energy+=.04;
  return new Map([[0,{id:'voice',type:'inbound-rtp',kind:'audio',packetsReceived:packets,totalAudioEnergy:energy,totalSamplesDuration:seconds}]]);
 }};
 vm.runInNewContext(code,{document,window,tr:s=>s,ArrayBuffer,Int16Array,setTimeout:timeout,clearTimeout:i=>timers.delete(i)});
 const c=window.biscaBackupAudio({canListen:()=>true,playback:()=>({time:clock/1000}),
  remoteStream:()=>decoder?{getAudioTracks:()=>[{}]}:null,
  microphone:()=>track,activate:()=>{muted=true;c.update();},restore:()=>{muted=false;c.update();},clearNotice(){}});
 c.prepare();c.connect(pc);c.control({readyState:'open',send:v=>{
  assert.equal(v,'bisca-voice-ready-v2');announcements++;
 }});c.connected();c.signal('bisca-voice-ready-v2');
 return {c,controls,outputs,contexts,tick,track,pc,decoded,get muted(){return muted;},
  get announcements(){return announcements;},
  async normal(value,ms=4000){health=value;await tick(ms);},
  offer(label){const ch=channel(label);pc.ondatachannel({channel:ch});return ch;},
  async frames(count,level){
   const out=outputs.at(-1);
   for(let i=0;i<count;i++){
    const frame=new Int16Array(322);frame.fill(level,2);frame[0]=out.seq=(out.seq||0)+1;
    out.onmessage?.({data:frame.buffer});await tick(20);
   }
  }};
}
(async()=>{
 // A real pause is not a lost connection. Run the two receive paths
 // independently with virtual clocks and a failed ordinary decoder.
 for(const silentBoth of [false,true]){
  const m=fixture(),v=fixture(),ends=[m,v];
  const both=fn=>Promise.all(ends.map(fn));
  await both(f=>f.normal('stalled',3200));
  await both(f=>f.frames(7500,8000)); // 150 seconds on backup
  await both((f,i)=>f.frames(650,silentBoth||i===1?0:8000)); // 13 seconds
  await both(f=>f.frames(25,8000));
  for(const f of ends){
   assert.ok(f.c.active&&f.muted,'Silence must not return to a stalled decoder');
   assert.equal(f.outputs.length,1,'No reconnection for an ordinary pause');
   assert.equal(f.controls.callBackupNotice.textContent,'');
  }
  await m.tick(2200); // No packets: keep the actual transport watchdog.
  assert.ok(!m.c.listening&&!m.muted);
  await v.normal('sound',1650);
  assert.ok(!v.c.listening&&!v.muted,'Release backup on normal audio recovery');
  await both(f=>f.c.reset());
 }
 // A new call with one stalled receiver and a healthy reverse path.
 for(const duration of [9400,9800,30000]){
  const good=fixture(),bad=fixture();
  await good.normal('sound',120000);await bad.normal('sound',120000);
  await bad.normal('stalled',3200);
  await bad.frames(100,8800);
  await good.normal('sound',duration+5200);await bad.frames(duration/20,0);
  await bad.frames(20,8800);
  assert.ok(bad.c.active&&!good.c.listening&&!good.muted);
  assert.equal(good.outputs.length,0);
  bad.contexts[0].frozen=bad.contexts[0].currentTime;
  await bad.frames(110,0);
  assert.ok(!bad.c.listening&&!bad.muted,'Silent packets must not hide a stopped speaker clock');
  good.c.reset();bad.c.reset();
 }
 console.log('Long calls: pauses at 120 and 150 seconds, one and two directions, missing packets, frozen output and normal return OK');
 const good=fixture();
 await good.normal('sound');await good.normal('quiet');
 assert.equal(good.outputs.length,0,'normal speech followed by a pause must stay on the original route');
 assert.equal(good.contexts.length,0);
 await good.normal('stalled');
 assert.equal(good.outputs.length,1);
 await good.frames(1,8000);await good.frames(600,0);
 assert.ok(!good.muted&&!good.c.listening,'one pulse followed by zeros must never take over or hold the channel');
 assert.equal(good.controls.callBackupListen.textContent,'Ouvir por outra via');
 // A tap at pickup is not sustained speech. The ordinary route may
 // deliver one non-zero report and then keep sending only zeros.
 const click=fixture();
 await click.normal('sound',1600);
 await click.normal('quiet',3200);
 assert.equal(click.outputs.length,1,'one initial pulse must not disable silent-start recovery');
 await click.frames(6,7000);
 assert.ok(click.muted&&click.c.active);
 await click.normal('sound',800);
 assert.ok(click.c.active,'one good reading must not interrupt a working fallback');
 await click.normal('sound',800);
 assert.ok(!click.muted&&!click.c.listening,'sustained ordinary sound must release the fallback');
 // A silent, timed-out first attempt must not disable a later, distinct
 // failure of the normal decoder. Do not retry uninterrupted silence.
 const delayed=fixture();
 await delayed.normal('quiet',24000);
 assert.ok(!delayed.c.listening&&delayed.outputs.length===1);
 await delayed.normal('stalled',3200);
 assert.equal(delayed.outputs.length,2,'a fresh stall can recover after a silent start');
 await delayed.frames(6,7000);assert.ok(delayed.c.active);
 await delayed.frames(600,0);
 assert.ok(!delayed.c.listening&&delayed.outputs.length===2,'bounded retry during a prolonged outage');
 const jitter=fixture();await jitter.normal('quiet',1600);
 await jitter.normal('stalled',800);await jitter.normal('quiet',800);
 assert.equal(jitter.outputs.length,1,'mixed silent and stalled intervals still need recovery');
 const listener=fixture({worklet:false});
 await listener.normal('quiet');await listener.frames(8,7000);
 assert.ok(listener.muted&&listener.c.active,'receiving PCM does not require the sending worklet');
 assert.equal(listener.announcements,0);
 assert.ok(listener.offer('bisca-listen-auto-v2').closed);
 const conflict=fixture({decoder:true});await conflict.normal('sound',2400);
 conflict.c.checkDecoder();await conflict.frames(100,8200);
 assert.ok(conflict.c.active,'packet counters must not displace a working route while the decoder is silent');
 conflict.decoded.level=.1;
 await conflict.frames(100,8200);
 assert.ok(!conflict.c.listening&&!conflict.muted,'actual decoded audio allows a return to normal');
 conflict.c.useNormal();conflict.c.checkDecoder();
 assert.equal(conflict.outputs.length,1,'honour an explicit return to normal');
 const resume=fixture();
 assert.equal(resume.announcements,1);
 resume.track.muted=true;resume.c.changedMic();resume.c.connected();
 assert.equal(resume.announcements,1,'no readiness indication during a capture interruption');
 resume.track.muted=false;resume.c.changedMic();resume.c.changedMic();
 assert.equal(resume.announcements,2,'a single fresh readiness marker on same-track recovery');
 resume.track.enabled=false;resume.c.changedMic();resume.c.connected();
 assert.equal(resume.announcements,2,'never reactivate a user-muted microphone');
 const a=fixture();await a.normal('quiet');await a.frames(5,7000);
 assert.ok(a.muted&&a.c.active);
 assert.equal(a.controls.callBackupListen.textContent,'Ouvir por outra via');
 assert.equal(a.controls.callBackupNormal.hidden,false);
 await a.frames(100,0);
 assert.ok(!a.muted&&!a.c.active,'continuous silent frames must release ordinary sound');
 await a.frames(6,7000);
 assert.ok(a.muted);
 const late=a.outputs[0].onclose;
 a.controls.callBackupListen.onclick();
 assert.equal(a.outputs[1].label,'bisca-listen-pcm-v1');
 assert.ok(a.outputs[0].closed&&!a.muted);
 late();await a.frames(80,7000);
 assert.ok(a.muted);
 assert.equal(a.controls.callBackupListen.textContent,'Voltar ao som normal');
 await a.normal('sound',600);await a.frames(20,7000);
 assert.ok(a.muted,'manual selection takes priority');
 await a.frames(225,0);
 assert.ok(a.c.active&&a.muted,'a pause in conversation must not undo the manual choice');
 await a.frames(10,7000);
 assert.ok(a.c.active&&a.muted);
 a.controls.callBackupListen.onclick();assert.ok(!a.muted);
 await a.normal('stalled');assert.equal(a.outputs.length,2,'respect manual return to normal');
 const b=fixture(),auto=b.offer('bisca-listen-auto-v2');
 const oldClose=auto.onclose;
 const manual=b.offer('bisca-listen-pcm-v1');
 oldClose();
 assert.ok(auto.closed&&!manual.closed&&!b.controls.callBackupSend.hidden);
 assert.equal(b.controls.callBackupSend.textContent,'Enviar voz por outra via');
 assert.ok(b.offer('bisca-listen-auto-v2').closed,'automatic request cannot displace manual consent');
 b.track.enabled=false;b.c.changedMic();assert.ok(b.controls.callBackupSend.disabled);
 const frozen=fixture();await frozen.normal('stalled');await frozen.frames(7,9000);
 assert.ok(frozen.muted);
 frozen.contexts[0].frozen=frozen.contexts[0].currentTime;await frozen.frames(110,9000);
 assert.ok(!frozen.muted&&!frozen.c.listening);
 const missing=fixture();await missing.normal('missing');
 assert.equal(missing.outputs.length,0);
 const reset=fixture();await reset.normal('stalled',2000);reset.c.reset();await reset.tick(6000);
 assert.equal(reset.outputs.length,0,'pending probe cannot reactivate a terminated call');
 for(const f of [a,b,good,frozen,missing,reset,click,delayed,listener,resume,jitter,conflict]){
  f.c.reset();
  assert.ok(f.contexts.every(ctx=>ctx.state==='closed'));
  assert.ok(f.controls.callBackupListen.hidden&&f.controls.callBackupNormal.hidden&&f.controls.callBackupSend.hidden);
 }
 console.log('Audio routes: native sound, silence, pulse, stopped clock, manual priority, mute and teardown OK');
})().catch(err=>{console.error(err);process.exitCode=1;});
