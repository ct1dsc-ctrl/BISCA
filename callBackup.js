'use strict';
// A single direction per channel, on the same private peer connection.
// The listener requests it. Only a separate local tap can send the already
// shared mic. Never acquire a device, unmute a track, persist or relay audio.
window.biscaBackupAudio=function({canListen,microphone,activate,restore,clearNotice}){
 const label='bisca-listen-pcm-v1',Audio=window.AudioContext||window.webkitAudioContext;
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
 let peer=null,rx=null,tx=null;
 function update(){
  listen.hidden=!rx&&(!Audio||!peer?.createDataChannel||!canListen());
  listen.textContent=tr(rx?'Voltar ao som normal':'Ouvir por outra via');
  send.hidden=!tx;
  send.disabled=!!tx&&!tx.ctx&&!microphone()?.enabled;
  send.textContent=tr(tx?.ctx?'Parar envio alternativo':'Enviar voz por outra via');
 }
 function dispose(job){
  clearTimeout(job.timeout);clearTimeout(job.silence);
  job.channel.onmessage=job.channel.onclose=job.channel.onerror=null;
  job.channel.close();
  if(job.node){
   job.node.port.onmessage=null;job.node.port.close();
   job.node.onprocessorerror=null;job.node.disconnect();
  }
  job.input?.disconnect();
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
    if(!job.silence)job.silence=setTimeout(()=>{
     if(rx===job&&!job.active)note.textContent=tr('A outra via só recebeu silêncio. Pede ao outro jogador que reinicie o microfone.');
    },3500);
    return;
   }
   clearTimeout(job.silence);
   job.active=true;
   activate();
   note.textContent=tr('Recebi som pela outra via.');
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
 listen.onclick=()=>{
  if(rx){stopReceiving();return;}
  if(!peer||!canListen())return;
  clearNotice();
  let job;
  const fail=()=>{if(rx===job||!job)stopReceiving(true,'A outra via não está disponível. Mantém-se o som normal.');};
  try{
   // The existing phrases channel already negotiated the data transport.
   const channel=peer.createDataChannel(label,{ordered:false,maxRetransmits:0});
   job=rx={channel,last:-1,playing:new Set()};
   channel.binaryType='arraybuffer';
   channel.onclose=channel.onerror=fail;
   const ctx=job.ctx=new Audio();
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
   watch(job,fail,45000);
   note.textContent=tr('À espera que o outro jogador escolha «Enviar voz por outra via».');
   update();
  }catch{fail();}
 };
 function offer(channel){
  if(channel.label!==label||tx||!Audio||!window.AudioWorkletNode||!microphone()){
   channel.close();return;
  }
  const job=tx={channel};
  const cancel=()=>{if(tx===job)stopSending();};
  channel.onerror=channel.onclose=cancel;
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
  if(!tx?.ctx)return update();
  const track=microphone();
  if(!track?.enabled||track.readyState!=='live')return stopSending();
  if(tx.node&&tx.track!==track){
   try{attach(tx,track);}catch{stopSending('Não foi possível enviar a voz pela outra via.');}
  }
 }
 send.onclick=async()=>{
  const job=tx;
  if(!job)return;
  if(job.ctx){stopSending();return;}
  if(!microphone()?.enabled||job.channel.readyState!=='open')return;
  const fail=()=>{if(tx===job)stopSending('Não foi possível enviar a voz pela outra via.');};
  try{
   const ctx=job.ctx=new Audio();
   update();watch(job,fail,7000);
   await Promise.all([ctx.resume(),ctx.audioWorklet.addModule('/voiceFrames.js?v=1')]);
   if(tx!==job)return;
   if(!microphone()?.enabled||ctx.sampleRate<16000)return fail();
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
      request.textContent=tr('Envio alternativo ativo.');
     }
    }catch{fail();}
   };
   attach(job,microphone());
   // Keep the processor running on mobile. Its output is silent, and the
   // gain is also zero to prevent any local microphone monitoring.
   const silent=ctx.createGain();silent.gain.value=0;
   node.connect(silent);silent.connect(ctx.destination);
  }catch{fail();}
 };
 function reset(){
  if(peer)peer.ondatachannel=null;
  peer=null;stopReceiving(false);stopSending();
 }
 update();
 return {update,reset,changedMic,stopReceiving,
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
