'use strict';
// One direction per channel, on the same private peer connection. Phones
// prepare audio on Call/Accept. Older clients still need both manual taps.
// Never acquire a device, unmute a track, persist or relay audio.
window.biscaBackupAudio=function({canListen,microphone,activate,restore,clearNotice}){
 const label='bisca-listen-pcm-v1',Audio=window.AudioContext||window.webkitAudioContext;
 const automaticLabel='bisca-listen-auto-v2',ready='bisca-voice-ready-v2';
 const listen=document.createElement('button'),send=document.createElement('button');
 const note=document.createElement('span'),request=document.createElement('span');
 listen.id='callBackupListen';send.id='callBackupSend';
 note.id='callBackupNotice';request.id='callBackupRequest';
 listen.type=send.type='button';
 for(const el of [note,request]){
  el.setAttribute('role','status');el.setAttribute('aria-live','polite');el.setAttribute('aria-atomic','true');
 }
 document.getElementById('repairCallSound').after(listen,note);
 document.getElementById('callMic').after(send,request);
 let peer=null,rx=null,tx=null,automatic=null;
 // A single context for both directions. In particular, never wait for
 // signaling or permissions before resuming it in the local user gesture.
 function prepare(){
  if(automatic||!Audio||!window.AudioWorkletNode)return;
  let ctx;
  try{
   ctx=new Audio();
   if(!ctx.audioWorklet){ctx.close().catch(()=>{});return;}
   const session=automatic={ctx,send:true,listen:true};
   ctx.resume().catch(()=>{if(automatic===session)disableAuto();});
  }catch{ctx?.close().catch(()=>{});automatic=null;}
 }
 function disableAuto(){
  const session=automatic;automatic=null;
  if(rx?.auto)stopReceiving();
  if(tx?.auto)stopSending();
  session?.ctx.close().catch(()=>{});
 }
 // A capability signal travels on the already negotiated reliable channel.
 // No browser information, microphone samples or game data go in this signal.
 function announce(){
  const a=automatic,track=microphone();
  if(!a?.send||a.control?.readyState!=='open'||peer?.connectionState!=='connected'||
     !track?.enabled||track.readyState!=='live'||a.announced)return;
  try{a.control.send(ready);a.announced=true;}catch{}
 }
 function autoListen(){
  const a=automatic;
  if(!a?.listen||!a.available||rx||!canListen())return;
  a.available=false;
  beginListening(true);
 }
 function connected(){
  announce();autoListen();
 }
 function update(){
  listen.hidden=!rx&&(!Audio||!peer?.createDataChannel||!canListen());
  listen.textContent=tr(rx?'Voltar ao som normal':'Ouvir por outra via');
  send.hidden=!tx||(tx.auto&&!tx.ctx);
  send.disabled=!!tx&&!tx.ctx&&!microphone()?.enabled;
  send.textContent=tr(tx?.ctx?'Parar envio alternativo':'Enviar voz por outra via');
 }
 function dispose(job){
  clearTimeout(job.timeout);clearTimeout(job.silence);
  job.channel.onopen=job.channel.onmessage=job.channel.onclose=job.channel.onerror=null;
  job.channel.close();
  if(job.node){
   job.node.port.onmessage=null;
   if(job.auto)job.node.port.postMessage('stop');
   job.node.port.close();
   job.node.onprocessorerror=null;job.node.disconnect();
  }
  job.input?.disconnect();job.silent?.disconnect();
  if(job.ctx&&!job.auto){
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
  // A fast mute/unmute may deliver the next readiness signal before
  // the previous channel's close event. Consume it once after teardown.
  if(resume&&old?.auto&&automatic?.available)autoListen();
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
 // Queue only a short playout window. A late or duplicated packet must not
 // replay old speech. Leave the regular audio alone until there is signal.
 function play(job,packet){
  if(!(packet instanceof ArrayBuffer)||packet.byteLength!==644)return;
  const samples=new Int16Array(packet),seq=(samples[0]&65535)+(samples[1]&65535)*65536;
  if(seq<=job.last||job.ctx.state!=='running')return;
  job.last=seq;
  const ctx=job.ctx,now=ctx.currentTime;
  if(!job.active){
   let power=0;
   for(let i=2;i<322;i++)power+=samples[i]*samples[i];
   if(power<=320*32768**2*10**(-6.5)){
    if(!job.auto&&!job.silence)job.silence=setTimeout(()=>{
     if(rx===job&&!job.active)note.textContent=tr('A outra via só recebeu silêncio. Pede ao outro jogador que reinicie o microfone.');
    },3500);
    return;
   }
   clearTimeout(job.silence);
   job.active=true;
   activate();
   if(!job.auto)note.textContent=tr('Recebi som pela outra via.');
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
 }
 function beginListening(auto){
  if(rx||!peer||!canListen())return;
  if(!auto)clearNotice();
  let job;
  const fail=()=>{if(rx===job||!job)stopReceiving(true,auto?'':'A outra via não está disponível. Mantém-se o som normal.');};
  try{
   // The existing phrases channel already negotiated the data transport.
   const channel=peer.createDataChannel(auto?automaticLabel:label,{ordered:false,maxRetransmits:0});
   job=rx={channel,auto,last:-1,playing:new Set()};
   channel.binaryType='arraybuffer';
   channel.onclose=channel.onerror=fail;
   const ctx=job.ctx=auto?automatic.ctx:new Audio();
   ctx.resume().catch(fail);
   channel.onmessage=({data})=>{
    if(rx!==job||!(data instanceof ArrayBuffer)||data.byteLength!==644)return;
    try{
     if(ctx.state!=='running')return;
     const last=job.last;
     play(job,data);
     if(job.last!==last)watch(job,fail,3000);
    }catch{fail();}
   };
   watch(job,fail,auto?9000:45000);
   note.textContent=auto?'':tr('À espera que o outro jogador escolha «Enviar voz por outra via».');
   update();
  }catch{fail();}
 }
 listen.onclick=()=>{
  if(automatic)automatic.listen=false;
  if(rx)stopReceiving();else beginListening(false);
 };
 function offer(channel){
  const auto=channel.label===automaticLabel;
  const allowed=automatic?.send&&automatic.announced&&peer?.connectionState==='connected'&&microphone()?.enabled;
  const valid=auto?allowed:channel.label===label;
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
  if(automatic){
   if(!microphone()?.enabled)automatic.announced=false;
   else announce();
  }
  const track=microphone();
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
   const ctx=job.ctx=job.auto?automatic.ctx:new Audio();
   update();watch(job,fail,7000);
   const load=()=>ctx.audioWorklet.addModule('/voiceFrames.js?v=2');
   await Promise.all([ctx.resume(),job.auto?(automatic.module??=load()):load()]);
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
  peer=null;stopReceiving(false);stopSending();
  disableAuto();
 }
 update();
 return {update,reset,changedMic,stopReceiving,prepare,connected,
  control(c){
   if(automatic){automatic.control=c;announce();}
  },
  signal(data){
   if(data!==ready||!automatic)return;
   automatic.compatible=true;automatic.available=true;autoListen();
  },
  resumeListening(){
   if(automatic?.compatible&&automatic.listen){automatic.available=true;autoListen();}
  },
  resumeAudio(){
   const ctx=automatic?.ctx;
   if(ctx&&ctx.state!=='running'&&ctx.state!=='closed')ctx.resume().catch(()=>{});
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
