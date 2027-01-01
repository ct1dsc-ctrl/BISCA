'use strict';
// Keep ordinary WebRTC first. A manual request always gets a new audio
// context in each player's tap, independent of any automatic test.
// No device acquisition, unmuting of microphones, storage or server relay.
window.biscaBackupAudio=function({canListen,microphone,activate,restore,clearNotice,playback,remoteStream}){
 const label='bisca-listen-pcm-v1',Audio=window.AudioContext||window.webkitAudioContext;
 const automaticLabel='bisca-listen-auto-v2',ready='bisca-voice-ready-v2';
 const listen=document.createElement('button'),send=document.createElement('button');
 const normal=document.createElement('button');
 normal.id='callBackupNormal';normal.type='button';
 const note=document.createElement('span'),request=document.createElement('span');
 listen.id='callBackupListen';send.id='callBackupSend';
 note.id='callBackupNotice';request.id='callBackupRequest';
 listen.type=send.type='button';
 for(const el of [note,request]){
  el.setAttribute('role','status');el.setAttribute('aria-live','polite');el.setAttribute('aria-atomic','true');
 }
 // Put the requested action first in reading order, next to call status.
 // A manual voice channel still needs a working data connection.
 listen.setAttribute('aria-describedby','callStatus');
 document.getElementById('retryConnection').after(send,request,listen,normal,note);
 let peer=null,rx=null,tx=null,automatic=null;
 // No extra audio session while the phone obtains its mic, rings or
 // plays a healthy call. The handshake sends no samples or device details.
 function prepare(){
  // Only the sender needs an AudioWorklet. A phone without one can
  // still play the other player's frames in an AudioContext.
  if(!automatic&&Audio)
   automatic={send:!!window.AudioWorkletNode,listen:true,misses:0,hits:0};
 }
 function announce(){
  const a=automatic,track=microphone();
  if(!a?.send||a.control?.readyState!=='open'||peer?.connectionState!=='connected'||
     !track?.enabled||track.muted||track.readyState!=='live'||a.announced)return;
  try{a.control.send(ready);a.announced=true;a.lastMic=track;}catch{}
 }
 // The counters are cumulative. Compare only successive samples from the
 // same receiver. An unsupported statistic is not proof of silence.
 function health(a,report){
  const media=playback(),old=a.previous;
  a.previous={report,time:media.time};
  if(!old)return;
  if(media.stalled||media.time===old.time)return 'stalled';
  // The Web Audio mixer can have actual samples while the muted media
  // element's totalAudioEnergy stays at zero.
  if(media.signal||rx?.meter&&hasSignal(rx))return 'sound';
  if(rx?.confirmDecoder&&rx.meter)return 'quiet';
  if(!report)return 'stalled';
  const prev=old.report;
  if(!prev||prev.id!==report.id)return;
  if(report.packetsReceived===prev.packetsReceived&&Number.isFinite(report.packetsReceived))return 'stalled';
  const energy=report.totalAudioEnergy-prev.totalAudioEnergy;
  const seconds=report.totalSamplesDuration-prev.totalSamplesDuration;
  if(energy>=0)return energy>Math.max(.01,Number.isFinite(seconds)?seconds:.8)*10**(-6.5)?'sound':'quiet';
  if(Number.isFinite(report.audioLevel))return report.audioLevel>.00056?'sound':'quiet';
 }
 function monitor(){
  const a=automatic,pc=peer;
  if(!a?.listen||!a.compatible||a.timer||a.reading||!pc?.getStats||!canListen())return;
  a.timer=setTimeout(async()=>{
   a.timer=null;
   if(automatic!==a||peer!==pc||!a.listen||!canListen())return;
   a.reading=true;
   try{
    const stats=await pc.getStats();
    if(automatic!==a||peer!==pc||!a.listen||!canListen())return;
    const report=[...stats.values()].find(s=>s.type==='inbound-rtp'&&(s.kind||s.mediaType)==='audio');
    const result=health(a,report);
    if(result==='sound'){
     a.misses=0;
     // A short tap when accepting can give a whole stats interval
     // non-zero energy. Require a second interval before trusting it.
     if(++a.hits>=2){
      a.heard=true;a.attempted=false;
      if(rx?.auto)stopReceiving();
     }
    }else if(result){
     a.hits=0;
     // An ordinary conversational pause after successful playback should
     // not open a second stream. Allow a new attempt on a real stall.
     // Count mixed silent / stalled intervals at startup. After a
     // silent attempt only a sustained decoder stall earns a retry.
     const initial=!a.heard&&!a.attempted;
     const stalled=result==='stalled'&&a.attempted!=='stalled';
     if(!rx&&(initial||stalled)){
      if(++a.misses>=3){
       a.misses=0;a.attempted=result;beginListening(true);
      }
     }else a.misses=0;
    }else a.misses=a.hits=0;
   }catch{a.previous=null;a.misses=a.hits=0;}
   finally{
    a.reading=false;
    if(automatic===a)monitor();
   }
  },800);
 }
 function connected(){
  announce();monitor();
 }
 function update(){
  const manual=rx&&!rx.auto;
  listen.hidden=!manual&&(!Audio||!peer?.createDataChannel||!canListen());
  listen.disabled=!manual&&!canListen();
  const action=tr(manual?'Voltar ao som normal':'Ouvir por outra via');
  if(listen.textContent!==action)listen.textContent=action;
  normal.hidden=!(rx?.auto&&rx.active);
  normal.textContent=tr('Voltar ao som normal');
  send.hidden=!tx||(tx.auto&&!tx.ctx);
  send.disabled=!!tx&&!tx.ctx&&(!microphone()?.enabled||tx.channel.readyState!=='open');
  send.textContent=tr(tx?.ctx?'Parar envio alternativo':'Enviar voz por outra via');
 }
 function dispose(job){
  clearTimeout(job.timeout);clearTimeout(job.silence);clearTimeout(job.startup);
  job.channel.onopen=job.channel.onmessage=job.channel.onclose=job.channel.onerror=null;
  job.channel.close();
  if(job.node){
   job.node.port.onmessage=null;
   job.node.port.postMessage('stop');
   job.node.port.close();
   job.node.onprocessorerror=null;job.node.disconnect();
  }
  job.input?.disconnect();job.silent?.disconnect();
  job.decoder?.disconnect();job.zero?.disconnect();job.meter?.disconnect();
  if(job.ctx){
   job.ctx.onstatechange=null;
   job.ctx.close().catch(()=>{});
  }
 }
 function stopReceiving(resume=true,message=''){
  const old=rx;rx=null;
  if(old){
   for(const node of old.playing){node.onended=null;node.disconnect();node.stop();}
   dispose(old);
   if(resume&&old.active)restore();
  }
  note.textContent=message?tr(message):'';
  update();
 }
 function stopSending(message=''){
  const old=tx;tx=null;
  if(old)dispose(old);
  request.textContent=message?tr(message):'';
  update();
 }
 function watch(job,fail,delay){
  clearTimeout(job.timeout);
  job.timeout=setTimeout(fail,delay);
 }
 // Some browsers stop decoding the muted WebRTC element. Keep a silent
 // consumer in the existing receive context, so inbound energy can advance
 // when ordinary audio returns. Never connect the mic or play both routes.
 function hasSignal(job){
  job.meter.getFloatTimeDomainData(job.levels);
  let power=0;
  for(const sample of job.levels)power+=sample*sample;
  return power>job.levels.length*10**(-6.5);
 }
 function keepDecoderRunning(job){
  if(!job.auto||job.decoder)return;
  const media=remoteStream?.();
  if(!media?.getAudioTracks().length)return;
  try{
   const ctx=job.ctx;
   job.zero=ctx.createGain();job.zero.gain.value=0;
   job.decoder=ctx.createMediaStreamSource(media);
   job.meter=ctx.createAnalyser();
   job.levels=new Float32Array(job.meter.fftSize);
   job.decoder.connect(job.meter);job.meter.connect(job.zero);job.zero.connect(ctx.destination);
  }catch{
   job.decoder?.disconnect();job.zero?.disconnect();job.meter?.disconnect();job.meter=null;
  }
 }
 // Keep an established automatic route across natural pauses, just like
 // a manual one. The packet/clock watchdog and normal recovery still run.
 // Short startup noises must not occupy the route indefinitely.
 const establishedFrames=50; // one second of audible 20 ms frames
 function quiet(job){
  if(job.active&&(!job.auto||job.audibleFrames>=establishedFrames))return;
  if(job.silence)return;
  job.silence=setTimeout(()=>{
   if(rx!==job)return;
   if(job.active){
    job.active=false;job.audibleFrames=0;
    clearTimeout(job.timeout);
    for(const node of job.playing){node.onended=null;node.disconnect();node.stop();}
    job.playing.clear();job.origin=undefined;
    restore();update();
    if(job.auto)job.startup=setTimeout(job.fail,8000);
   }else if(!job.auto){
    note.textContent=tr('A outra via só recebeu silêncio. Pede ao outro jogador que reinicie o microfone.');
   }
  },job.active?1600:3500);
 }
 function play(job,packet){
  const samples=new Int16Array(packet),seq=(samples[0]&65535)+(samples[1]&65535)*65536;
  const ctx=job.ctx,now=ctx.currentTime;
  if(seq<=job.last||ctx.state!=='running')return;
  job.last=seq;
  let power=0;
  for(let i=2;i<322;i++)power+=samples[i]*samples[i];
  const signal=power>320*32768**2*10**(-6.5);
  if(!signal){
   job.hits=0;quiet(job);
   if(!job.active)return;
  }else{
   if(!job.active){
    // One click, an isolated packet or a frozen speaker clock cannot
    // take over playback. Require a short run of audio on a moving clock.
    if(!job.hits||seq-job.startSeq>8){job.startSeq=seq;job.startTime=now;job.hits=0;}
    if(++job.hits<3||now<=job.startTime)return;
   }
   clearTimeout(job.silence);job.silence=null;
  }
  // 80 ms of jitter allowance. Restart the clock after a gap, such as a
  // Bluetooth interruption. Keep scheduling bounded on a stalled clock.
  if(job.playing.size>=12)return;
  let time=job.origin+seq*.02;
  if(!Number.isFinite(time)||time<now||time>now+.2){
   time=now+.08;job.origin=time-seq*.02;
  }
  const buffer=ctx.createBuffer(1,320,16000),out=buffer.getChannelData(0);
  for(let i=0;i<320;i++)out[i]=samples[i+2]/32768;
  const node=ctx.createBufferSource();
  node.buffer=buffer;node.connect(ctx.destination);
  node.onended=()=>{job.playing.delete(node);node.disconnect();};
  job.playing.add(node);node.start(time);
  if(signal&&job.audibleFrames<establishedFrames)job.audibleFrames++;
  if(!job.active){
   clearTimeout(job.startup);
   job.active=true;
   keepDecoderRunning(job);
   activate();
   if(!job.auto&&note.textContent!==tr('Recebi som pela outra via.'))
    note.textContent=tr('Recebi som pela outra via.');
  }
  // An endless stream of packets must not hide a stopped playout clock.
  if(job.clock!==now){job.clock=now;watch(job,job.fail,job.auto?1800:3000);}
 }
 function beginListening(auto,confirmDecoder=false){
  if(rx||!peer||!canListen())return;
  if(!auto)clearNotice();
  let job;
  const fail=()=>{if(rx===job||!job)stopReceiving(true,auto?'':'A outra via não está disponível. Mantém-se o som normal.');};
  try{
   // The existing phrases channel already negotiated the data transport.
   const channel=peer.createDataChannel(auto?automaticLabel:label,{ordered:false,maxRetransmits:0});
   job=rx={channel,auto,confirmDecoder,last:-1,audibleFrames:0,playing:new Set()};
   channel.binaryType='arraybuffer';
   channel.onclose=channel.onerror=fail;
   const ctx=job.ctx=new Audio();
   job.fail=fail;
   ctx.resume().catch(fail);
   if(confirmDecoder)keepDecoderRunning(job);
   ctx.onstatechange=()=>{
    if(rx===job&&job.active&&ctx.state!=='running')fail();
   };
   channel.onmessage=({data})=>{
    if(rx!==job||!(data instanceof ArrayBuffer)||data.byteLength!==644)return;
    try{play(job,data);}catch{fail();}
   };
   // A separate deadline is not extended by silent or malformed packets.
   job.startup=setTimeout(fail,auto?8000:45000);
   note.textContent=auto?'':tr('À espera que o outro jogador escolha «Enviar voz por outra via».');
   update();
  }catch{fail();}
 }
 normal.onclick=()=>{if(automatic)automatic.listen=false;stopReceiving();};
 listen.onclick=()=>{
  if(automatic)automatic.listen=false;
  const manual=rx&&!rx.auto;
  if(rx)stopReceiving();
  if(!manual)beginListening(false);
 };
 function offer(channel){
  const auto=channel.label===automaticLabel;
  const allowed=automatic?.send&&automatic.announced&&peer?.connectionState==='connected'&&microphone()?.enabled;
  const valid=auto?allowed:channel.label===label;
  // The new channel can arrive before its predecessor's close event.
  // Never let an automatic sender monopolise the manual button.
  if(valid&&!auto&&tx?.auto)stopSending();
  if(!valid||tx||!Audio||!window.AudioWorkletNode||!microphone()){
   channel.close();return;
  }
  const job=tx={channel,auto};
  const cancel=()=>{if(tx===job)stopSending();};
  channel.onerror=channel.onclose=cancel;
  if(auto){
   watch(job,cancel,9000);
   if(channel.readyState==='open')beginSending(job);
   else channel.onopen=()=>beginSending(job);
   return;
  }
  watch(job,cancel,45000);
  if(channel.readyState!=='open')channel.onopen=update;
  request.textContent=tr('O outro jogador não te ouve. Escolhe «Enviar voz por outra via».');
  update();
 }
 function attach(job,track){
  job.input?.disconnect();
  job.input=job.ctx.createMediaStreamSource(new MediaStream([track]));
  job.input.connect(job.node);
  job.track=track;
 }
 function changedMic(){
  const track=microphone();
  if(automatic){
   if(!track?.enabled||track.muted||track.readyState!=='live')automatic.announced=false;
   else{
    if(automatic.lastMic!==track)automatic.announced=false;
    announce();
   }
  }
  if(tx?.auto&&!track?.enabled)return stopSending();
  if(!tx?.ctx)return update();
  if(!track?.enabled||track.readyState!=='live')return stopSending();
  if(tx.node&&tx.track!==track){
   try{attach(tx,track);}catch{stopSending('Não foi possível enviar a voz pela outra via.');}
  }
 }
 async function beginSending(job){
  if(tx!==job||job.ctx)return;
  if(!microphone()?.enabled||job.channel.readyState!=='open')return;
  const fail=()=>{if(tx===job)stopSending(job.auto?'':'Não foi possível enviar a voz pela outra via.');};
  try{
   const ctx=job.ctx=new Audio();
   update();watch(job,fail,7000);
   await Promise.all([ctx.resume(),ctx.audioWorklet.addModule('/voiceFrames.js?v=2')]);
   if(tx!==job)return;
   if(!microphone()?.enabled||microphone().readyState!=='live'||ctx.sampleRate<16000)return fail();
   const node=job.node=new AudioWorkletNode(ctx,'bisca-voice-frames',{
    channelCount:1,channelCountMode:'explicit',outputChannelCount:[1]
   });
   node.onprocessorerror=fail;
   node.port.onmessage=({data})=>{
    const track=microphone();
    if(tx!==job||track!==job.track||!track?.enabled||track.muted||track.readyState!=='live')return;
    if(job.channel.readyState!=='open'||job.channel.bufferedAmount>644*5)return;
    try{
     job.channel.send(data);
     if(!job.started){
      clearTimeout(job.timeout);job.started=true;
      if(!job.auto)request.textContent=tr('Envio alternativo ativo.');
     }
    }catch{fail();}
   };
   attach(job,microphone());
   // Keep the processor running on mobile. Its output is silent, and the
   // gain is also zero to prevent any local microphone monitoring.
   const silent=job.silent=ctx.createGain();silent.gain.value=0;
   node.connect(silent);silent.connect(ctx.destination);
  }catch{fail();}
 }
 send.onclick=()=>{
  if(!tx)return;
  if(tx.ctx){
   if(automatic)automatic.send=false;
   stopSending();
  }else if(!tx.auto)beginSending(tx);
 };
 function reset(){
  if(peer)peer.ondatachannel=null;
  clearTimeout(automatic?.timer);automatic=null;
  peer=null;stopReceiving(false);stopSending();
 }
 update();
 return {update,reset,changedMic,stopReceiving,prepare,connected,
  checkDecoder(){
   const a=automatic;
   if(!a?.listen||!a.compatible||rx||a.attempted||!canListen())return;
   a.attempted='quiet';a.misses=a.hits=0;
   beginListening(true,true);
  },
  control(c){
   if(automatic){automatic.control=c;announce();}
  },
  signal(data){
   if(data!==ready||!automatic)return;
   automatic.compatible=true;
   this.resumeListening();
  },
  resumeListening(){
   if(!automatic?.listen)return;
   Object.assign(automatic,{previous:null,attempted:false,heard:false,misses:0,hits:0});
   monitor();
  },
  resumeAudio(){
   for(const job of [rx,tx]){
    const ctx=job?.ctx;
    if(ctx&&ctx.state!=='running'&&ctx.state!=='closed')ctx.resume().catch(()=>{});
   }
   monitor();
  },
  useNormal(){if(automatic)automatic.listen=false;stopReceiving();},
  get active(){return !!rx?.active;},
  get listening(){return !!rx;},
  connect(pc){
   peer=pc;
   pc.ondatachannel=event=>{
    if(peer===pc)offer(event.channel);else event.channel.close();
   };
   update();
  }
 };
};
