'use strict';
// Prefer direct WebRTC. Both people can authorise encrypted fallback when
// placing and accepting this call. Switching never opens new devices.
(() => {
const $=id=>document.getElementById(id);
let stream=null,peer=null,epoch=-1,ack=0,pending=[],mode=null,roomKey=null,busyPoll=false,joining=false,gen=0,cameraSender=null,offered=false,failed=false,signalQueue=Promise.resolve(),callSession=null;
let translator=null,recognizer=null,translationGen=0,translationActive=false;
const remote=$('remoteVideo'),local=$('localVideo');
const translationButton=document.createElement('button');translationButton.type='button';translationButton.hidden=true;translationButton.textContent=tr('Ativar tradução');
const translationNote=document.createElement('p');translationNote.setAttribute('role','status');translationNote.hidden=true;
const translationTranscript=document.createElement('p');translationTranscript.setAttribute('aria-live','off');translationTranscript.hidden=true;
$('callEnd').after(translationButton,translationNote,translationTranscript);
const voice=$('remoteAudio');
// A voice-only call must not depend on the visibility of the video panel.
$('callMedia').before(voice);
const retry=document.createElement('button'),soundNote=document.createElement('p');
retry.type='button';retry.id='resumeCallSound';retry.hidden=true;
retry.style.cssText='position:fixed;inset:auto 5% 1rem;z-index:101;max-width:90%;margin:auto;background:#105d36;color:white;border:2px solid white;padding:1rem';
soundNote.setAttribute('role','status');soundNote.id='soundNotice';
$('callStatus').after(soundNote,retry);
let audioAttempt=0,playTimer,resumeTimer,blocked=false;
const repair=document.createElement('button');
repair.type='button';repair.id='repairCallSound';repair.hidden=true;
$('callListen').after(repair);
const reconnect=document.createElement('button');
reconnect.type='button';reconnect.id='retryConnection';reconnect.hidden=true;
$('callStatus').after(reconnect);
let attempt=0,deadline=0,manualRetry=false,signalNo=0,pollErrors=0,sentDescription=false,handshakeTimer;
const signalingError='Falhou a troca de dados para iniciar a chamada.';
const directError='Chamada aceite, mas a ligação direta entre os dois aparelhos falhou.';
const retrying='A tentar ligar a chamada de novo…';
const serverError='Sem resposta do servidor da chamada. A tentar novamente…';
const via=document.createElement('button'),viaInfo=document.createElement('p');
via.id='tryRelay';via.type='button';via.hidden=true;
viaInfo.id='relayInfo';viaInfo.hidden=true;
via.setAttribute('aria-describedby','relayInfo');
$('callStatus').after(via,viaInfo);
let relay=null,canRelay=false,relayInvite=false,relayVideo=false,cancelRelay=null;
let authorised=false,armed=false,firstRelay=false,cancelAuto=false,relayOutput=null;
const choice=$('relayChoice'),autoRelay=$('autoRelay');
const canSwitch=()=>armed&&canRelay&&(firstRelay||attempt===1)&&!relayInvite&&!manualRetry;
function discardRelayOutput(){
 const ctx=relayOutput;relayOutput=null;
 if(ctx)ctx.close().catch(()=>{});
}
function prepareRelayOutput(){
 // Unlock only the output in the user gesture. There is no media source,
 // worklet, key exchange or server transmission during the direct attempts.
 try{
  const ctx=relayOutput=new (window.AudioContext||window.webkitAudioContext)();
  ctx.resume().then(()=>{
   // Leave the sound device free for the ordinary call and its controls.
   if(relayOutput===ctx)return ctx.suspend();
  }).catch(()=>{if(relayOutput===ctx)discardRelayOutput();});
 }catch{discardRelayOutput();}
}
function relayControls(){
 const visible=!!mode&&canRelay&&(failed||relayInvite)&&!relay&&!manualRetry&&!cancelRelay&&!cancelAuto&&!canSwitch();
 via.hidden=viaInfo.hidden=!visible;
 if(!visible)return;
 const label=tr(relayInvite?'Aceitar por outra via':'Tentar por outra via');
 const info=tr(relayVideo?'Se ambos aceitarem, o servidor da Bisca transmite som e vídeo cifrados.':
  'Se ambos aceitarem, o servidor da Bisca transmite o som cifrado.');
 if(via.textContent!==label)via.textContent=label;
 if(viaInfo.textContent!==info)viaInfo.textContent=info;
}
function stopRelay(){
 const old=relay;relay=null;
 old?.route?.stop();canRelay=relayInvite=relayVideo=false;cancelRelay=null;
 via.hidden=viaInfo.hidden=true;
 if(old)promptSound(false);
}
function relayError(job){
 if(relay!==job)return;
 stopRelay();cancelRelay=job.id||null;failed=true;
 if(job.auto)cancelAuto=true;
 reconnect.hidden=false;reconnect.disabled=false;
 status('A outra via falhou ou o pedido expirou. Podes tentar novamente.');
 updateButtons();poll();
}
via.onclick=()=>{if(!via.hidden)beginRelay(false);};
function beginRelay(auto){
 if(!mode||!stream||relay||ending||!canRelay||manualRetry||cancelAuto||cancelRelay)return;
 const auth=callSession,at=epoch,muted=silenced();
 // Keep the exact same local tracks, including any previous mute choices.
 closePeer();voice.muted=muted;failed=true;relayInvite=false;
 const job=relay={auto};
 authorised=armed=false;
 status(auto?'A ligação direta falhou. A mudar de via automaticamente…':'A preparar a outra via…');
 reconnect.hidden=false;reconnect.disabled=false;
 updateButtons();
 try{
  job.route=window.biscaCallRelay({
   seat:state.seat,video:relayVideo,local,remote,auto,output:auto?relayOutput:null,
   microphone:()=>stream?.getAudioTracks()[0],muted:silenced,
   async exchange(seq,packet){
    try{return await request('call_relay',{epoch:at,link:job.id,seq,packet},auth);}
    catch(error){
     // A normal hang-up invalidates the media path before the next poll.
     if(relay===job&&error.status===400)await poll();
     throw error;
    }
   },
   onReady(key){
    if(relay!==job)return;
    job.key=key;poll();
   },
   onConnected(){
    if(relay!==job)return;
    job.connected=true;failed=false;reconnect.hidden=true;
    status('Chamada ligada por outra via.');
   },
   onBlocked:flag=>{if(relay===job)promptSound(flag);},
   onError:()=>relayError(job)
  });
  if(auto)relayOutput=null;else discardRelayOutput();
  job.route.open();
 }catch{discardRelayOutput();relayError(job);}
}
function syncRelay(data){
 canRelay=!!(data.relay_capable&&window.biscaCallRelay);
 armed=authorised&&data.auto_relay===true;
 firstRelay=armed&&data.first_relay===true;
 if(!armed)discardRelayOutput();
 relayVideo=data.modes.every(m=>m==='video');
 const info=data.relay,job=relay;
 if(cancelRelay&&info?.id!==cancelRelay)cancelRelay=null;
 if(cancelAuto&&!data.switch_relay)cancelAuto=false;
 if(job){
  if(job.auto&&!data.switch_relay){relayError(job);return true;}
  if(job.id&&job.id!==info?.id){relayError(job);return true;}
  if(info?.mine&&job.key){
   job.id=info.id;
   if(info.key){
    if(!job.started){
     job.started=true;if(!job.auto)status('A ligar por outra via…');
     job.route.connect(info.id,info.key);
    }
   }else if(!job.auto)status('Pedido enviado. À espera que o outro jogador aceite.');
  }
  return true;
 }
 if(data.switch_relay&&canSwitch()){
  beginRelay(true);
  return true;
 }
 const incoming=canRelay&&info?.key&&!cancelRelay&&!data.switch_relay;
 if(incoming&&!relayInvite){
  relayInvite=true;
  status('O outro jogador quer ligar pelo servidor da Bisca. Escolhe «Aceitar por outra via».');
 }else if(!incoming&&relayInvite){
  relayInvite=false;
  status(peer?.connectionState==='connected'?'Chamada ligada.':directError);
 }
 relayControls();
 return !peer&&failed;
}
// On Android answer through the unmuted media element. Prepare Web Audio
// during the gesture as a fallback. Keep Samsung's outgoing route unchanged.
const hints=navigator.userAgentData,ua=navigator.userAgent||'';
const android=()=>hints?.platform==='Android'||/Android/i.test(navigator.userAgent||'');
const samsungAudio=android()&&
 (/SamsungBrowser\//i.test(ua)||hints?.brands?.some(b=>/^Samsung ?(Browser|Internet)$/i.test(b.brand)));
let prepared=null,incomingAndroid=false;
function prepareCallOutput(){
 if(!(samsungAudio||incomingAndroid)||prepared||alternate)return;
 try{
  const ctx=prepared=new (window.AudioContext||window.webkitAudioContext)();
  ctx.resume().catch(()=>{if(prepared===ctx)discardPrepared();});
 }catch{discardPrepared();}
}
function discardPrepared(){
 stopMeter();
 const ctx=prepared;prepared=null;
 if(ctx)ctx.close().catch(()=>{});
}
// Use the actual tap (especially Accept) before permission and signaling awaits.
// A short silent WAV primes this same element without playing the local microphone.
function prepareVoice(){
 prepareCallOutput();
 voice.muted=false;voice.autoplay=true;
 try{
  voice.src='data:audio/wav;base64,'+btoa('RIFF'+String.fromCharCode(100,0,0,0)+'WAVEfmt '+
   String.fromCharCode(16,0,0,0,1,0,1,0,64,31,0,0,64,31,0,0,1,0,8,0)+'data'+
   String.fromCharCode(64,0,0,0)+String.fromCharCode(128).repeat(64));
  voice.play().catch(()=>{});
 }catch{} // The incoming stream can still play normally.
}
// An element can report playing while its output is silent on a phone.
// A deliberate recovery tap switches to a separate local Web Audio output.
let alternate=null;
// A muted media element keeps the WebRTC receiver running. Only the graph
// is audible in this mode. Its mute flag is not the player's mute choice.
function silenced(){return voice.muted&&!alternate?.samsung&&!backup?.active;}
function stopAlternate(keepMuted=false){
 discardPrepared();
 const old=alternate;alternate=null;
 if(!old)return;
 clearTimeout(old.startTimer);
 old.stopProbe?.();
 old.source.disconnect();old.ctx.onstatechange=null;
 if(old.samsung&&!keepMuted)voice.muted=false;
 old.ctx.close().catch(()=>{});
}
// A running AudioContext need not be rendering the incoming track. During
// startup compare incoming packets and energy with the graph's signal.
// Without a consumer even the receiver energy may stay at zero. No samples or measurements leave this page.
const minPower=10**(-6.5);
function checkIncomingOutput(route,pc){
 if(!pc?.getStats||!route.ctx.createAnalyser)return;
 let meter,levels,timer,first,misses=0,flow=0,ticks=0;
 const stop=()=>{
  clearTimeout(timer);
  try{route.source.disconnect(meter);}catch{}
  route.stopProbe=null;
 };
 const active=()=>alternate===route&&route.stopProbe===stop&&peer===pc&&mode;
 const check=async()=>{
  if(!active())return;
  try{
   if(document.hidden||++ticks>40)return stop();
   meter.getFloatTimeDomainData(levels);
   let power=0;
   for(const v of levels)power+=v*v;
   if(power>levels.length*minPower){
    route.signalAt=Date.now();flow=misses=0;first=null;
   }
   if(ticks%5===1){
    const stats=await pc.getStats();
    if(!active())return;
    const rx=[...stats.values()].find(s=>s.type==='inbound-rtp'&&(s.kind||s.mediaType)==='audio');
    if(rx&&first&&rx.id===first.id&&rx.packetsReceived>first.packetsReceived){
     flow++;
     misses=rx.totalAudioEnergy>first.totalAudioEnergy?misses+1:0;
     // Switch once after two seconds of lost sound or five seconds of
     // continuous packets with no signal. Never override a user mute.
     if(misses>=2||flow>=5){
      stopAlternate();playVoice(true);return;
     }
    }else{flow=0;misses=0;}
    first=rx;
   }
   timer=setTimeout(check,200);
  }catch{stop();}
 };
 try{
  meter=route.ctx.createAnalyser();
  meter.fftSize=8192;
  levels=new Float32Array(meter.fftSize);
  route.source.connect(meter);
  route.stopProbe=stop;
  timer=setTimeout(check,200);
 }catch{if(meter)stop();}
}
function useCallOutput(){
 const ctx=prepared;
 if(!ctx)return;
 stopMeter();
 if(ctx.state==='closed'||voice.muted||!voice.srcObject){
  discardPrepared();return;
 }
 try{
  const source=ctx.createMediaStreamSource(voice.srcObject);
  alternate={ctx,source,samsung:true};prepared=null;
  ++audioAttempt;clearTimeout(playTimer);clearTimeout(resumeTimer);
  voice.muted=true;voice.autoplay=true;
  source.connect(ctx.destination);
  const fallback=()=>{
   if(alternate?.ctx!==ctx||ctx.state==='running')return;
   stopAlternate();playVoice(true);
  };
  // On Android resume() can finish after the track has arrived.
  let started=ctx.state==='running';
  ctx.onstatechange=()=>{
   if(alternate?.ctx!==ctx)return;
   if(ctx.state==='running'){started=true;clearTimeout(alternate.startTimer);}
   else if(started||ctx.state==='closed')fallback();
  };
  if(!started)alternate.startTimer=setTimeout(fallback,1500);
  voice.play().catch(()=>{});
  checkIncomingOutput(alternate,peer);
  promptSound(false);
 }catch{stopAlternate();}
}
// Announce one local result on Android answer, or after explicit recovery.
// Incoming energy is not proof of audible speaker output.
let receptionId=0,checkedPeer=null,checkedTrack=null,answerMeter=null;
// Sample only the remote stream during the existing reception check.
// The analyser is silent and uses the context unlocked by the Accept tap.
function stopMeter(){
 const m=answerMeter;answerMeter=null;
 if(!m)return;
 clearTimeout(m.timer);
 for(const node of [m.input,m.meter,m.zero])try{node?.disconnect();}catch{}
}
function measureAnswer(ctx){
 if(!ctx||!Number.isFinite(ctx.currentTime)||!voice.srcObject)return;
 const m=answerMeter={count:0,hits:0,time:ctx.currentTime,ticks:0};
 try{
  m.input=ctx.createMediaStreamSource(voice.srcObject);
  m.meter=ctx.createAnalyser();
  m.zero=ctx.createGain();m.zero.gain.value=0;
  m.input.connect(m.meter);m.meter.connect(m.zero);m.zero.connect(ctx.destination);
  const data=new Float32Array(m.meter.fftSize);
  const tick=()=>{
   if(answerMeter!==m)return;
   if(ctx.state==='running'&&ctx.currentTime>m.time&&!document.hidden){
    m.time=ctx.currentTime;
    try{m.meter.getFloatTimeDomainData(data);}catch{return stopMeter();}
    let power=0;
    for(const sample of data)power+=sample*sample;
    if(power>data.length*minPower)m.hits++;
    m.count++;
   }
   if(++m.ticks<32&&ctx.state!=='closed')m.timer=setTimeout(tick,100);
  };
  m.timer=setTimeout(tick,100);
 }catch{stopMeter();}
}
const receptionNote=document.createElement('span');
receptionNote.id='callReception';
receptionNote.setAttribute('role','status');
receptionNote.setAttribute('aria-live','polite');
receptionNote.setAttribute('aria-atomic','true');
repair.after(receptionNote);
function clearReception(){
 stopMeter();
 ++receptionId;
 receptionNote.textContent='';
}
async function checkReception(pc,track){
 clearReception();
 if(incomingAndroid&&track&&prepared&&!alternate)measureAnswer(prepared);
 const id=receptionId,initialTime=voice.currentTime,startedAt=Date.now();
 const current=()=>id===receptionId&&pc===peer&&mode&&!silenced()&&
  voice.srcObject?.getAudioTracks()[0]===track&&(!track||track.readyState==='live');
 const read=async()=>[...(await pc.getStats()).values()].find(s=>
  s.type==='inbound-rtp'&&(s.kind||s.mediaType)==='audio');
 let first,last,statsAvailable=false;
 try{first=await read();}catch{}
 if(!current())return;
 await new Promise(resolve=>setTimeout(resolve,3000));
 if(!current())return;
 try{last=await read();statsAvailable=true;}catch{}
 if(!current())return;
 const delta=key=>first&&last&&last.id===first.id?last[key]-first[key]:!first?last?.[key]:undefined;
 const packets=delta('packetsReceived'),energy=delta('totalAudioEnergy'),duration=delta('totalSamplesDuration');
 // Opus can decode digital silence with tiny nonzero energy. Ignore values
 // below -65 dBFS RMS. This tests signal level, not speech intelligibility.
 const floor=(duration>0?duration:3)*minPower;
 const measured=answerMeter?.count>=12?answerMeter.hits:null;
 stopMeter();
 if(!track)discardPrepared();
 if(incomingAndroid&&track&&prepared&&!alternate){
  // When the native clock stalls despite incoming data, use the backup once.
  if(voice.paused||voice.readyState<2||(packets>0&&voice.currentTime===initialTime)){
   useCallOutput();
   if(!alternate)playVoice(true);
  }else discardPrepared();
 }
 if(blocked)return;
 let message='Não foi possível verificar a receção de som.';
 if(!track||packets===0||(track.muted&&!last&&statsAvailable))message='Não chegaram dados de áudio nos últimos três segundos.';
 else if(alternate?.signalAt>=startedAt||measured>=2||(measured===null&&energy>floor))message='O navegador recebeu som.';
 else if(measured===0&&packets>0&&energy>floor){
  // Packet statistics disagree with the decoded stream. Check the
  // other route before claiming that sound reached this device.
  backup?.checkDecoder();
 }
 else if(packets>0&&duration>0&&energy>=0&&energy<=floor)message='Chegaram dados de áudio, mas só houve silêncio.';
 receptionNote.textContent=tr(message);
}
function checkAnswer(pc){
 if(!incomingAndroid||pc!==peer||pc.connectionState!=='connected'||silenced()||backup?.active)return;
 const track=voice.srcObject?.getAudioTracks()[0];
 if(checkedPeer===pc&&(!track||checkedTrack===track))return;
 checkedPeer=pc;checkedTrack=track;
 checkReception(pc,track);
}
repair.onclick=()=>{
 backup?.useNormal();
 const media=voice.srcObject,track=media?.getAudioTracks()[0];
 if(!mode||silenced()||track?.readyState!=='live')return;
 // This tap explicitly requests playback. Restore only the remote track
 // and element. Never change device volume or the local microphone.
 if(!track.enabled)track.enabled=true;
 if(voice.volume===0)voice.volume=1;
 if(samsungAudio||incomingAndroid)checkReception(peer,track);
 if(alternate){stopAlternate();playVoice(true);return;}
 if(incomingAndroid||samsungAudio){
  // Pausing the element can stall remote decoding even as RTP arrives.
  prepareCallOutput();useCallOutput();
  if(!alternate)playVoice(true);
  return;
 }
 discardPrepared();
 let ctx;
 try{
  ctx=new (window.AudioContext||window.webkitAudioContext)();
  const source=ctx.createMediaStreamSource(media);
  alternate={ctx,source};
  ++audioAttempt;clearTimeout(playTimer);clearTimeout(resumeTimer);
  voice.autoplay=false;voice.pause();
  source.connect(ctx.destination);
  const check=()=>{if(alternate?.ctx===ctx)promptSound(ctx.state!=='running');};
  ctx.onstatechange=check;
  ctx.resume().then(check,check);
  check();
 }catch{
  if(alternate)stopAlternate();else ctx?.close().catch(()=>{});
  playVoice(true);
 }
};
function promptSound(value){
 blocked=value;
 const label=tr('Ativar som da chamada');
 retry.textContent=label;
 if(!value&&document.activeElement===retry&&mode)$('callListen').focus();
 retry.hidden=!value;
 const message=value?label:'';
 if(soundNote.textContent!==message)soundNote.textContent=message;
}
function resetVoice(){
 backup?.stopReceiving(false);clearReception();
 stopAlternate(true);voice.autoplay=false;voice.removeAttribute('src');
 ++audioAttempt;clearTimeout(playTimer);clearTimeout(resumeTimer);voice.onpause=voice.onplaying=null;
 voice.pause();voice.srcObject=null;voice.muted=false;promptSound(false);
}
// A rejected play() must have an accessible, user-activated recovery path.
function playVoice(force=false){
 const track=voice.srcObject?.getAudioTracks()[0];
 if(alternate)return;
 if(!mode||!peer||!track||track.readyState!=='live'||voice.muted)return;
 if(!force&&!voice.paused&&voice.readyState>=2&&!blocked)return;
 clearTimeout(resumeTimer);
 const seq=++audioAttempt;
 clearTimeout(playTimer);
 const valid=()=>seq===audioAttempt&&mode&&!voice.muted;
 const failed=()=>{
  if(!valid())return;
  if(incomingAndroid&&prepared)useCallOutput();
  if(!alternate)promptSound(true);
 };
 playTimer=setTimeout(()=>{if(voice.paused||voice.readyState<2)failed();},4000);
 try{
  Promise.resolve(voice.play()).then(()=>{
   if(!valid())return;
   clearTimeout(playTimer);promptSound(voice.paused);
  },failed);
 }catch{failed();}
}
retry.onclick=()=>{if(relay)return relay.route.resume();stopAlternate();playVoice(true);};
function resumeMedia(){
 if(relay&&!document.hidden){relay.route.resume();return;}
 if(!mode||!peer||document.hidden)return;
 backup?.resumeAudio();
 if(alternate?.samsung&&voice.paused)voice.play().catch(()=>{});
 else playVoice();
 if(remote.srcObject&&remote.paused)remote.play().catch(()=>{});
}
function receiveTrack(pc,track){
 const audio=track.kind==='audio',element=audio?voice:remote;
 if(element.srcObject?.getTracks()[0]===track)return;
 const current=()=>peer===pc&&element.srcObject?.getTracks()[0]===track;
 const resume=()=>{
  if(!current())return;
  resumeMedia();
 };
 if(audio){
  if(voice.srcObject){backup?.stopReceiving();clearReception();stopTranslation();stopAlternate();prepareCallOutput();}
  voice.autoplay=incomingAndroid||!prepared;
  voice.onplaying=()=>{if(current()){clearTimeout(playTimer);promptSound(false);}};
  // A mobile browser may suspend playback during a call. Try once, then
  // leave the accessible sound button available if a gesture is required.
  voice.onpause=()=>{
   if(!current()||silenced()||document.hidden||!voice.paused)return;
   clearTimeout(resumeTimer);
   resumeTimer=setTimeout(()=>{
    if(current()&&voice.paused&&!silenced())resumeMedia();
   },350);
  };
 }else{
  remote.muted=true;
  remote.onpause=()=>{
   if(current()&&!document.hidden&&remote.paused)
    setTimeout(()=>{if(current())resumeMedia();},350);
  };
 }
 element.srcObject=new MediaStream([track]);
 if(audio){
  if(incomingAndroid)playVoice(true);
  else useCallOutput();
 }
 track.addEventListener('unmute',resume);
 track.addEventListener('ended',()=>{
  if(!current())return;
  if(audio){stopTranslation();resetVoice();}else remote.srcObject=null;
  updateButtons();
 });
 if(!audio||!incomingAndroid)resume();
 updateButtons();
 if(audio)checkAnswer(pc);
}
document.addEventListener('visibilitychange',resumeMedia);
window.addEventListener('pageshow',resumeMedia);
// Fixed phrases work without speech recognition or a translation service.
// The reliable channel also carries a capability marker for audio recovery.
const phrases=['Consegues ouvir-me?','Ouço-te bem.','Não te ouço.','Podes repetir?','Um momento, por favor.','Boa jogada!','Obrigado!'];
const quick=document.createElement('details'),heading=document.createElement('summary'),received=document.createElement('p');
quick.hidden=true;quick.id='callPhrases';received.setAttribute('role','status');
received.setAttribute('aria-atomic','true');received.id='receivedPhrase';
quick.append(heading);translationTranscript.after(quick,received);
let channel=null,lastPhraseAt=0;
const phraseButtons=phrases.map((key,i)=>{
 const b=document.createElement('button');b.type='button';
 b.onclick=()=>{
  if(channel?.readyState!=='open')return;
  try{channel.send(String(i));}catch{quick.hidden=true;}
 };
 quick.append(b);return b;
});
function resetPhrases(){
 const old=channel;channel=null;lastPhraseAt=0;
 if(old)old.close();
 quick.hidden=true;quick.open=false;received.textContent='';
}
function connectPhrases(pc){
 if(!pc.createDataChannel)return;
 try{
  const c=pc.createDataChannel('bisca-phrases',{negotiated:true,id:4});
  channel=c;
  c.onopen=()=>{if(channel===c){quick.hidden=false;backup?.control(c);}};
  c.onclose=()=>{if(channel===c)quick.hidden=true;};
  c.onmessage=({data})=>{
   if(channel!==c||typeof data!=='string')return;
   if(!/^\d$/.test(data)){backup?.signal(data);return;}
   if(!phrases[data])return;
   const now=Date.now();if(now-lastPhraseAt<900)return;
   lastPhraseAt=now;
   const text=tr('Adversário')+' — '+tr(phrases[data]);
   received.replaceChildren(document.createTextNode(text));
   if($('audio').checked)say(text,true);
  };
 }catch{} // The audio/video call can proceed without a data channel.
}
// Keep the live region empty when idle. Polls must not retrigger TalkBack.
let confirmationTimer;
function status(t){
 const el=$('callStatus'),out=t?tr(t):'';
 if(el.textContent===out)return;
 clearTimeout(confirmationTimer);
 if(el.getAttribute('aria-live')==='off'){
  // Remove the old confirmation while it is still passive.
  el.textContent='';
  el.setAttribute('role','status');
 }
 const incoming=t.startsWith('O adversário quer iniciar uma chamada.');
 el.classList.toggle('incoming-call',incoming);
 const priority=incoming?'assertive':'polite';
 if(el.getAttribute('aria-live')!==priority)el.setAttribute('aria-live',priority);
 el.textContent=out;
 // Only the successful relay confirmation becomes ordinary, readable text.
 // A failure, an invitation or a hang-up always gets its own live update.
 if(t==='Chamada ligada por outra via.'){
  confirmationTimer=setTimeout(()=>{
   if(el.textContent!==out)return;
   el.setAttribute('aria-live','off');
   el.removeAttribute('role');
  },5000);
 }
 if(incoming)ring();
}
let ringtone=null;
function stopRing(){
 const old=ringtone;ringtone=null;
 if(!old)return;
 clearTimeout(old.timer);
 old.ctx.close().catch(()=>{});
}
function ring(){
 stopRing();
 try{navigator.vibrate?.([180,100,180]);}catch{}
 const C=window.AudioContext||window.webkitAudioContext;
 if(!C)return;
 try{
  const a=new C(),r=ringtone={ctx:a};
  const finish=()=>{if(ringtone===r)stopRing();};
  r.timer=setTimeout(finish,850);
  a.resume().then(()=>{
   if(ringtone!==r)return;
   for(const [i,hz] of [660,880,660].entries()){
    const o=a.createOscillator(),g=a.createGain(),t=a.currentTime+i*.19;
    o.frequency.value=hz;g.gain.setValueAtTime(.12,t);g.gain.exponentialRampToValueAtTime(.001,t+.15);
    o.connect(g);g.connect(a.destination);o.start(t);o.stop(t+.16);
   }
  }).catch(finish);
 }catch{stopRing();}
}
let incomingKey=null,ending=false,noticeTimer=null;
function clearEndNotice(){
 if(noticeTimer===null)return;
 clearTimeout(noticeTimer);noticeTimer=null;status('');
}
function endNotice(text){
 clearEndNotice();
 status(text);
 noticeTimer=setTimeout(clearEndNotice,3500);
}
const incomingBox=document.createElement('div');incomingBox.hidden=true;incomingBox.style.cssText='position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);z-index:10000;background:#173c4c;color:#fff4ce;padding:24px;border:3px solid #d5b77b;border-radius:16px;text-align:center;box-shadow:0 4px 24px #0008';
incomingBox.id='incomingCall';
const incomingIcon=document.createElement('div');incomingIcon.style.fontSize='64px';incomingIcon.setAttribute('aria-hidden','true');
const accept=document.createElement('button');accept.type='button';
const decline=document.createElement('button');decline.type='button';decline.style.cssText='background:#a51d2d;color:white;margin:8px';accept.style.cssText='background:#176b36;color:white;margin:8px';
incomingBox.append(incomingIcon,accept,decline);document.body.append(incomingBox);
const choiceHome=choice?.parentElement;
if(window.biscaCallRelay&&choiceHome&&autoRelay){
 choice.hidden=false;
 autoRelay.onchange=()=>{
  const label=autoRelay.checked?'relayChoiceText':'relayChoiceOff';
  for(const button of [$('callAudio'),$('callVideo'),accept])button.setAttribute('aria-describedby',label);
 };
 autoRelay.onchange();
}
function restoreTableFocus(){
 const board=$('board'),turn=$('turn');
 if(!board||board.hidden||$('game').hidden||!turn||!$('leavePanel').hidden||document.querySelector('dialog[open]'))return;
 turn.setAttribute('tabindex','-1');turn.focus({preventScroll:true});
}
function showIncoming(which,key){
 if(!which){
  stopRing();incomingBox.hidden=true;incomingKey=null;
  if(choice?.parentElement===incomingBox)choiceHome.append(choice);
  return;
 }
 if(incomingKey===key)return;
 incomingKey=key;incomingIcon.textContent=which==='video'?'🎥':'☎';
 accept.textContent=tr(which==='video'?'Aceitar videochamada':'Aceitar chamada de voz');
 decline.textContent=tr('Recusar');
 decline.onclick=async()=>{if(incomingKey!==key||ending||joining)return;const auth={...session},g=++gen;ending=true;accept.disabled=decline.disabled=true;try{const data=await request('call_decline',{epoch:Number(key.split(':')[1])},auth);if(g===gen&&session?.room===auth.room){showIncoming(null);restoreTableFocus();await process(data);if(!incomingKey)endNotice('Chamada terminada.');}}catch{if(g===gen)endNotice('Não foi possível confirmar o fim da chamada.');}finally{ending=false;accept.disabled=decline.disabled=false;updateButtons();}};
 accept.onclick=()=>{showIncoming(null);start(which,Number(key.split(':')[1]));};
 if(choiceHome&&!choice.hidden)incomingIcon.after(choice);
 incomingBox.hidden=false;
 incomingBox.setAttribute('role','region');incomingBox.setAttribute('aria-label',accept.textContent);
 requestAnimationFrame(()=>{if(incomingKey===key&&!incomingBox.hidden)accept.focus({preventScroll:true});});
 if(!matchMedia('(prefers-reduced-motion: reduce)').matches)incomingIcon.animate([{opacity:1},{opacity:0},{opacity:1},{opacity:0},{opacity:1}],{duration:1200,iterations:1});
}
const supported=()=>!!(window.RTCPeerConnection&&navigator.mediaDevices?.getUserMedia);
const translationSupported=()=>!!(window.Translator&&window.SpeechRecognition?.available&&window.SpeechRecognition?.install&&window.speechSynthesis);
async function request(action,extra={},auth=session){
 if(!auth)throw Error('Sem sessão.');
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),6000);
 try{
  const response=await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...auth,...extra}),signal:controller.signal});
  if(!response.ok)throw Object.assign(Error('Chamada indisponível.'),{status:response.status});
  return (await response.json()).call;
 }finally{clearTimeout(timer)}
}
// Local check, requested by the person using this microphone. No recording,
// playback, server upload or remote control of the microphone.
const checkMic=document.createElement('button'),restartMic=document.createElement('button');
const micNote=document.createElement('span');
checkMic.id='checkMic';restartMic.id='restartMic';micNote.id='micNotice';
checkMic.type=restartMic.type='button';
micNote.setAttribute('role','status');micNote.setAttribute('aria-atomic','true');
$('callMic').after(checkMic,restartMic,micNote);
let micSender=null,micJob=null,probe=null;
const interruptedMic='O navegador interrompeu o microfone. Usa «Reiniciar microfone».';
const interrupted=t=>t?.enabled&&(t.muted||t.readyState==='ended');
// An open sender can still be sending silence after a phone interruption.
// Report persistent loss of capture locally. Never acquire the mic from an event.
let micTimer;
function monitorMic(track){
 clearTimeout(micTimer);
 if(!track)return;
 const current=()=>mode&&track===stream?.getAudioTracks()[0];
 const check=()=>{
  if(!current())return;
  clearTimeout(micTimer);
  if(!interrupted(track)){
   if(micNote.textContent===tr(interruptedMic))micNote.textContent='';
   return;
  }
  micTimer=setTimeout(()=>{
   if(current()&&interrupted(track)&&!probe&&!micJob)micNote.textContent=tr(interruptedMic);
  },1500);
 };
 // iOS can interrupt capture without replacing the track. Tell the
 // receiver when this same live mic resumes so it can recheck the route.
 for(const event of ['mute','unmute','ended'])track.addEventListener(event,()=>{
  if(!current())return;
  check();backup?.changedMic();relay?.route.micChanged();
 });
 check();
}
// Each direction can switch independently. Keep the ordinary sender and
// video alive, suppressing ordinary playout only on actual incoming signal.
const backup=window.biscaBackupAudio?.({
 canListen:()=>!!mode&&peer?.connectionState==='connected'&&!silenced(),
 remoteStream:()=>voice.srcObject,
 playback(){
  const track=voice.srcObject?.getAudioTracks()[0];
  if(alternate)return {stalled:alternate.ctx.state!=='running',time:alternate.ctx.currentTime,
   signal:alternate.signalAt>Date.now()-1200};
  return {stalled:!track?.enabled||track.muted||voice.paused||voice.readyState<2||voice.volume===0||blocked,
   time:voice.currentTime};
 },
 microphone:()=>mode&&micSender?.track===stream?.getAudioTracks()[0]?micSender?.track:null,
 clearNotice:clearReception,
 activate(){
  clearReception();stopAlternate(true);
  ++audioAttempt;clearTimeout(playTimer);clearTimeout(resumeTimer);
  voice.muted=true;voice.autoplay=true;promptSound(false);
  if(voice.paused)voice.play().catch(()=>{});
  updateButtons();
 },
 restore(){
  voice.muted=false;playVoice(true);updateButtons();
 }
});
function stopMicCheck(){
 const old=probe;probe=null;
 if(old){
  clearInterval(old.interval);clearTimeout(old.timer);
  try{old.source?.disconnect();}catch{}
  old.ctx?.close().catch(()=>{});
 }
 micNote.textContent='';
}
function cancelMicJob(){
 stopMicCheck();
 micJob?.track?.stop();
 micJob=null;restartMic.disabled=false;
}
function testMic(){
 const track=stream?.getAudioTracks()[0],pc=peer;
 if((!pc&&!relay)||!mode||!track?.enabled||micJob)return;
 stopMicCheck();
 const job=probe={};
 micNote.textContent=tr('Fala agora durante três segundos.');
 const read=async()=>{
  try{
   const reports=await pc.getStats();
   return [...reports.values()].find(s=>s.type==='media-source'&&s.kind==='audio'&&
    (!s.trackIdentifier||s.trackIdentifier===track.id));
  }catch{}
 };
 const first=read();
 try{
  const ctx=job.ctx=new (window.AudioContext||window.webkitAudioContext)();
  const meter=ctx.createAnalyser();meter.fftSize=2048;
  job.source=ctx.createMediaStreamSource(new MediaStream([track]));
  job.source.connect(meter);
  const samples=new Float32Array(meter.fftSize);
  ctx.resume().catch(()=>{});
  job.interval=setInterval(()=>{
   if(probe!==job||ctx.state!=='running')return;
   meter.getFloatTimeDomainData(samples);
   let power=0;
   for(const v of samples)power+=v*v;
   if(power>samples.length*minPower)job.signal=true;
   job.readings=(job.readings||0)+1;
  },45);
 }catch{}
 job.timer=setTimeout(async()=>{
  const [a,b]=await Promise.race([Promise.all([first,read()]),new Promise(resolve=>setTimeout(()=>resolve([]),500))]);
  if(probe!==job||pc!==peer)return;
  stopMicCheck();
  if(!track.enabled)return;
  const energy=a&&b&&a.id===b.id?b.totalAudioEnergy-a.totalAudioEnergy:NaN;
  const sound=job.signal||energy>3*minPower;
  const known=Number.isFinite(energy)||job.readings>=20||track.muted||track.readyState==='ended';
  micNote.textContent=tr(interrupted(track)?interruptedMic:sound?'O microfone captou som.':known?'Não foi detetado som no microfone. Tenta reiniciar o microfone.':'Não foi possível verificar o microfone.');
 },3000);
}
checkMic.onclick=testMic;
restartMic.onclick=async()=>{
 const pc=peer,media=stream,sender=micSender,old=media?.getAudioTracks()[0];
 if(!mode||!old?.enabled||(!relay&&(!pc||!sender?.replaceTrack))||micJob)return;
 const route=relay;
 stopMicCheck();
 const job=micJob={};
 restartMic.disabled=true;
 const current=()=>micJob===job&&peer===pc&&relay===route&&stream===media&&mode;
 let fresh;
 try{
  const input=await navigator.mediaDevices.getUserMedia({audio:micPreferences,video:false});
  fresh=job.track=input.getAudioTracks()[0];
  if(!current()||!old.enabled)return;
  if(!fresh||fresh.readyState!=='live')throw Error();
  fresh.enabled=false;
  if(sender)await sender.replaceTrack(fresh);
  if(!current())return;
  media.removeTrack(old);media.addTrack(fresh);
  fresh.enabled=old.enabled;monitorMic(fresh);backup?.changedMic();route?.route.micChanged();
  old.stop();fresh=null;
  micJob=null;restartMic.disabled=false;updateButtons();
  testMic();
 }catch{
  if(current())micNote.textContent=tr('Não foi possível reiniciar o microfone.');
 }finally{
  fresh?.stop();
  if(current()){micJob=null;restartMic.disabled=false;updateButtons();}
 }
};
function closePeer(){
 deadline=0;manualRetry=false;signalNo=0;signalQueue=Promise.resolve();
 reconnect.hidden=true;sentDescription=false;
 backup?.reset();cancelMicJob();micSender=null;
 if(peer){peer.onicecandidate=null;peer.ontrack=null;peer.onconnectionstatechange=null;peer.close();peer=null;}
 pending=[];cameraSender=null;offered=false;resetVoice();checkedPeer=checkedTrack=null;resetPhrases();remote.onpause=null;remote.srcObject=null;stopTranslation();
}
function updateButtons(){
 relayControls();
 backup?.update();
 if(autoRelay)autoRelay.disabled=!!mode||ending||joining;
 $('callAudio').disabled=$('callVideo').disabled=ending||joining;
 $('callAudio').hidden=!!mode;$('callVideo').hidden=!!mode;
 $('callEnd').hidden=!mode&&!joining;
 checkMic.hidden=restartMic.hidden=!mode||(!relay&&!micSender?.replaceTrack);
 checkMic.disabled=restartMic.disabled=!!micJob||!stream?.getAudioTracks().some(t=>t.enabled);
 $('callMic').hidden=!mode;$('callCam').hidden=mode!=='video';
 $('callListen').hidden=!mode;
 repair.hidden=!mode||peer?.connectionState!=='connected'||silenced()||backup?.active||!voice.srcObject?.getAudioTracks().length;
 $('callMedia').hidden=mode!=='video';
 $('localVideo').hidden=mode!=='video';
 $('callMic').textContent=tr(stream?.getAudioTracks().some(t=>t.enabled)?'Silenciar microfone':'Ativar microfone');
 $('callMic').setAttribute('aria-pressed',String(!stream?.getAudioTracks().some(t=>t.enabled)));
 $('callCam').textContent=tr(stream?.getVideoTracks().some(t=>t.readyState==='live')?'Desligar câmara':'Ligar câmara');
 $('callCam').setAttribute('aria-pressed',String(!stream?.getVideoTracks().some(t=>t.readyState==='live')));
 $('callListen').textContent=tr(silenced()?'Ouvir voz original':'Silenciar voz original');
 $('callListen').setAttribute('aria-pressed',String(silenced()));
 translationButton.hidden=!mode||!voice.srcObject?.getAudioTracks().length;
 translationButton.setAttribute('aria-pressed',String(translationActive));
}
function stopTranslation(){
 translationGen++;translationActive=false;translationButton.disabled=false;
 if(recognizer){recognizer.onresult=null;recognizer.onerror=null;recognizer.onend=null;try{recognizer.abort()}catch{}recognizer=null;}
 if(translator){try{translator.destroy()}catch{}translator=null;}
 translationButton.textContent=tr('Ativar tradução');translationNote.hidden=true;translationTranscript.hidden=true;translationTranscript.textContent='';
}
function release(){
 clearTimeout(micTimer);clearTimeout(handshakeTimer);
 authorised=armed=firstRelay=cancelAuto=false;discardRelayOutput();
 clearEndNotice();showIncoming(null);gen++;joining=false;mode=null;window.biscaCallActive=false;stopRelay();closePeer();
 if(stream){for(const t of stream.getTracks())t.stop();stream=null;}
 local.srcObject=null;epoch=-1;ack=0;failed=false;attempt=0;pollErrors=0;callSession=null;updateButtons();
}
async function end(silent=false){
 if(ending)return;
 const auth=callSession||session,restore=$('callPanel').contains(document.activeElement);ending=true;release();if(!silent)endNotice('Chamada terminada.');
 try{if(auth)await request('call_leave',{},auth)}catch{if(!silent&&auth?.room===session?.room)endNotice('Não foi possível confirmar o fim da chamada.');}finally{ending=false;updateButtons();if(restore&&!$('callPanel').hidden&&(!document.activeElement||document.activeElement===document.body||$('callPanel').contains(document.activeElement)))restoreTableFocus();}
}
let micPreferences=true;
async function joinCall(auth,accept_epoch,g){
 const options={mode,accept_epoch,auto_relay:authorised,first_relay:true};
 try{return await request('call_join',options,auth);}
 catch(e){
  if(g!==gen||!mode||e.status>=400&&e.status<500&&![408,429].includes(e.status))throw e;
  // The server might already have accepted the call. Check first so a
  // lost HTTP response doesn't reject a previously accepted invitation.
  const current=await request('call_poll',{},auth);
  if(g!==gen||!mode)throw e;
  if(current.modes[state.seat]===mode)return current;
  if(current.modes[state.seat]||accept_epoch!==null&&current.epoch!==accept_epoch||
     accept_epoch===null&&current.ended_by!=null)throw e;
  return request('call_join',options,auth);
 }
}
async function start(which,accept_epoch=null){
 if(mode||joining||ending||!session||state?.difficulty||!supported())return;
 clearEndNotice();joining=true;failed=false;const g=++gen,auth={...session};callSession=auth;updateButtons();
 try{
  incomingAndroid=accept_epoch!==null&&android();
  authorised=!!(window.biscaCallRelay&&choiceHome&&!choice.hidden&&autoRelay?.checked);
  if(authorised)prepareRelayOutput();
  window.biscaCallActive=true;stopVoice();
  // On outgoing iOS calls avoid starting a separate WAV player before capture.
  const ios=/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  const iosCaller=accept_epoch===null&&ios;
  if(iosCaller){
   // Finish any queued app speech before iOS starts capture. This does
   // not change the player's preferences or control the screen reader.
   const speech=window.speechSynthesis;
   if(speech?.speaking||speech?.pending)speech.cancel();
   voice.autoplay=true;voice.muted=false;
  }else prepareVoice();
  // Only an explicit click starts the microphone/camera.
  // An ideal constraint leaves the hardware free to use its own rate.
  micPreferences=iosCaller?{channelCount:{ideal:1},sampleRate:{ideal:48000}}:true;
  const audio=iosCaller?micPreferences:{echoCancellation:true,noiseSuppression:true,autoGainControl:true};
  const media=await navigator.mediaDevices.getUserMedia({audio,video:which==='video'?{width:{ideal:480},height:{ideal:360},facingMode:'user'}:false});
  if(g!==gen||!session||session.room!==auth.room){media.getTracks().forEach(t=>t.stop());return;}
  if(ios||android())backup?.prepare();
  stream=media;mode=which;monitorMic(media.getAudioTracks()[0]);
  if(mode==='video'){local.muted=true;local.srcObject=media;local.play().catch(()=>{});}
  status('À espera de aceitação do adversário.');
  const result=await joinCall(auth,accept_epoch,g);
  if(g!==gen)return;
  await process(result);
  if(g===gen){joining=false;updateButtons();}
 }catch{
  if(g!==gen)return;
  const reason=mode?signalingError:which==='video'?'Não foi possível abrir o microfone ou a câmara.':'Não foi possível abrir o microfone.';
  release();endNotice(reason);
  try{await request('call_leave',{accept_epoch},auth);}catch{}
 }
}
function sendSignal(message,expected=epoch){
 const auth=callSession,g=gen,pc=peer,signal_no=++signalNo;
 const current=()=>g===gen&&auth&&mode&&expected===epoch&&pc===peer;
 // Keep polling while sending. Reuse the same number if the POST succeeded
 // but the acknowledgement never reached us. Do not retry a rejected payload.
 signalQueue=signalQueue.then(async()=>{
  for(const wait of [0,250,750]){
   if(wait)await new Promise(resolve=>setTimeout(resolve,wait));
   if(!current())return;
   try{
    const result=await request('call_signal',{epoch:expected,ack,message,signal_no},auth);
    if(current()&&result?.epoch===expected&&message.type!=='candidate')sentDescription=true;
    return;
   }
   catch(e){if(e.status>=400&&e.status<500&&![408,429].includes(e.status))break;}
  }
  if(current()&&message.type!=='candidate'&&pc.connectionState!=='connected')deadline=Date.now();
 });
}
function connectionFailed(pc){
 if(pc!==peer||pc.connectionState==='connected')return;
 deadline=0;failed=true;reconnect.hidden=false;
 updateButtons();
 if(canSwitch())return;
 const reason=sentDescription&&pc.remoteDescription?directError:signalingError;
 if(!relayInvite)status(canRelay?tr(reason)+' '+tr('Escolhe «Tentar por outra via».'):reason);
}
reconnect.onclick=()=>{
 if(!mode||!failed||ending||manualRetry)return;
 authorised=armed=cancelAuto=false;discardRelayOutput();
 stopRelay();manualRetry=true;reconnect.hidden=true;status(retrying);poll();
};
function setupPeer(){
 if(peer||!mode||!stream)return;
 // Stay on the standard direct path unless both players choose otherwise.
 const pc=new RTCPeerConnection({iceServers:[{urls:'stun:stun.l.google.com:19302'}]});
 peer=pc;deadline=Date.now()+(firstRelay?3500:armed?8000:12000);
 for(const t of stream.getTracks()){
  const sender=pc.addTrack(t,stream);
  if(t.kind==='video')cameraSender=sender;
  if(t.kind==='audio')micSender=sender;
 }
 // Keep a negotiated sender if the user paused the camera before a retry.
 if(mode==='video'&&!cameraSender&&pc.addTransceiver)
  cameraSender=pc.addTransceiver('video',{direction:'sendrecv',streams:[stream]}).sender;
 pc.onicecandidate=e=>{if(e.candidate&&peer===pc)sendSignal({type:'candidate',candidate:e.candidate.toJSON()});};
 updateButtons();
 connectPhrases(pc);backup?.connect(pc);
 pc.ontrack=e=>{if(peer===pc)receiveTrack(pc,e.track);};
 pc.onconnectionstatechange=()=>{
  if(peer!==pc)return;
  if(pc.connectionState==='connected'){
   discardRelayOutput();
   failed=manualRetry=false;deadline=0;reconnect.hidden=true;
   if(!relayInvite)status('Chamada ligada.');
   resumeMedia();backup?.connected();checkAnswer(pc);
  }else if(pc.connectionState==='failed'||pc.connectionState==='closed')deadline=Date.now();
  else if(pc.connectionState==='disconnected'){deadline=Date.now()+6000;status('A ligar a chamada…');}
  updateButtons();
 };
}
async function addCandidate(pc,candidate){
 // One unusable address must not keep the next address or the answer
 // stuck behind the same unacknowledged message on every poll.
 try{await pc.addIceCandidate(candidate);}catch{}
}
async function flushCandidates(pc){
 if(pc!==peer||!pc.remoteDescription)return;
 for(const c of pending.splice(0)){if(pc===peer)await addCandidate(pc,c);}
}
async function process(data){
 if(!data||!session||!state)return;
 const modes=data.modes,g=gen;
 if(!mode){
  const incoming=modes[1-state.seat];
  // An idle poll must never write a previous call's message back to the live region.
  if(!incoming){
   if(incomingKey){showIncoming(null);status('');}
   return;
  }
  clearEndNotice();
  showIncoming(incoming,session.room+':'+data.epoch+':'+incoming);
  status('O adversário quer iniciar uma chamada. '+(incoming==='video'?'Videochamada.':'Chamada de voz.')+' Escolhe Aceitar ou Recusar.');
  return;
 }
 if(data.epoch!==epoch){
  stopRelay();
  cancelAuto=false;
  if(peer||failed||manualRetry){
   const muted=silenced();
   closePeer();
   if(data.attempt){
    // Reuse only the tracks already granted for this call. Do not reopen
    // a camera switched off by the player or undo either mute setting.
    voice.muted=muted;
    if(!muted)prepareCallOutput();
    if(android()||/iPhone|iPad|iPod/.test(ua))backup?.prepare();
   }
  }
  epoch=data.epoch;attempt=data.attempt||0;ack=0;failed=false;reconnect.disabled=false;
 }
 if(modes[state.seat]!==mode){
  // If the server expired our heartbeat, do not silently reopen the microphone or call.
  const restore=$('callPanel').contains(document.activeElement);
  release();endNotice(data.ended_by===1-state.seat?(data.declined?'Chamada recusada pelo adversário.':'Chamada terminada pelo adversário.'):'A chamada terminou.');
  if(restore)restoreTableFocus();
  if(modes[1-state.seat])showIncoming(modes[1-state.seat],session.room+':'+data.epoch+':'+modes[1-state.seat]);
  return;
 }
 if(!modes[1-state.seat]){status('À espera de aceitação do adversário.');return;}
 if(syncRelay(data))return;
 setupPeer();const pc=peer;
 if(!pc)return;
 if(pc.connectionState!=='connected'&&!failed&&!relayInvite)status(attempt&&!firstRelay?retrying:'A ligar a chamada…');
 if(state.seat===0&&!offered){
  offered=true;await pc.setLocalDescription(await pc.createOffer());if(g!==gen||peer!==pc)return;
  sendSignal({type:'offer',sdp:pc.localDescription.sdp});
 }
 for(const item of data.messages){
  if(g!==gen||peer!==pc)return;
  if(item.id<=ack)continue;
  const msg=item.message;
  if(msg.type==='candidate'){if(pc.remoteDescription)await addCandidate(pc,msg.candidate);else pending.push(msg.candidate);}
  else if(msg.type==='offer'&&state.seat===1){
   await pc.setRemoteDescription({type:'offer',sdp:msg.sdp});await flushCandidates(pc);
   if(g!==gen||peer!==pc)return;
   await pc.setLocalDescription(await pc.createAnswer());
   if(g!==gen||peer!==pc)return;
   sendSignal({type:'answer',sdp:pc.localDescription.sdp});
  }else if(msg.type==='answer'&&state.seat===0){await pc.setRemoteDescription({type:'answer',sdp:msg.sdp});await flushCandidates(pc);}
  if(g!==gen||peer!==pc)return;
  ack=item.id;
 }
}
async function poll(){
 if(busyPoll||ending||joining||!session||!state||state.difficulty||state.phase==='waiting'||$('callPanel').hidden)return;
 busyPoll=true;const g=gen,auth={...session};
 try{
  const due=peer&&deadline&&Date.now()>=deadline&&peer.connectionState!=='connected'&&!document.hidden;
  // Recover a lost offer before there is a direct connection to try. Once
  // signaling succeeded, two updated, consenting clients switch immediately.
  const retryDirect=due&&!attempt&&(!canSwitch()||(!sentDescription&&!peer.remoteDescription));
  const retry=manualRetry?'manual':retryDirect?'auto':undefined;
  if(due&&!retry)connectionFailed(peer);
  const data=await request('call_poll',{epoch,ack,retry,
   relay_capable:!!window.biscaCallRelay,relay_key:relay&&!relay.id?relay.key:undefined,
   request_auto:failed&&peer&&canSwitch()||undefined,
   auto_key:relay?.auto||undefined,cancel_auto:cancelAuto||undefined,
   cancel_relay:cancelRelay||undefined},auth);
  if(g!==gen||session?.room!==auth.room)return;
  pollErrors=0;
  try{await process(data);}
  catch{
   if(g!==gen||!mode)return;
   if(peer&&!attempt)deadline=Date.now();
   else if(peer)connectionFailed(peer);
   else status(signalingError);
  }
 }catch{
  if(mode&&g===gen&&++pollErrors>=2&&peer?.connectionState!=='connected'&&!relay?.connected){
   if(manualRetry){manualRetry=false;reconnect.hidden=false;}
   status(serverError);
  }
 }
 finally{
  busyPoll=false;
  // Keep the idle heartbeat. During setup, exchange the offer and the
  // relay keys promptly, without overlapping requests or polling faster in play.
  clearTimeout(handshakeTimer);
  if((firstRelay&&peer&&deadline)||(relay?.auto&&!relay.connected))
   handshakeTimer=setTimeout(poll,250);
 }
}
function refreshCallLabels(){
 promptSound(blocked);
 reconnect.textContent=tr('Tentar ligar novamente');
 repair.textContent=tr('Recuperar som da chamada');
 checkMic.textContent=tr('Testar microfone');restartMic.textContent=tr('Reiniciar microfone');
 heading.textContent=tr('Frases traduzidas');
 phraseButtons.forEach((b,i)=>b.textContent=tr(phrases[i]));
 $('callAudio').textContent='☎';$('callAudio').setAttribute('aria-label',tr('Iniciar chamada de voz'));
 $('callVideo').textContent='🎥';$('callVideo').setAttribute('aria-label',tr('Iniciar videochamada'));
 if(incomingKey&&!incomingBox.hidden){
  accept.textContent=tr(incomingIcon.textContent==='🎥'?'Aceitar videochamada':'Aceitar chamada de voz');
  decline.textContent=tr('Recusar');
  incomingBox.setAttribute('aria-label',accept.textContent);
 }
 updateButtons();
 translationButton.textContent=tr(translationActive?'Desativar tradução':'Ativar tradução');
}
$('callAudio').removeAttribute('data-t');$('callVideo').removeAttribute('data-t');
document.addEventListener('bisca:language',refreshCallLabels);
refreshCallLabels();
const shortcuts=document.createElement('div');shortcuts.style.cssText='position:fixed;top:8px;right:8px;z-index:100;display:flex;gap:6px';shortcuts.append($('callAudio'),$('callVideo'));$('callPanel').append(shortcuts);
$('callAudio').onclick=()=>start('audio');$('callVideo').onclick=()=>start('video');$('callEnd').onclick=()=>end();
$('callMic').onclick=()=>{const tracks=stream?.getAudioTracks()||[];const enabled=!tracks.some(t=>t.enabled);stopMicCheck();for(const t of tracks)t.enabled=enabled;backup?.changedMic();relay?.route.micChanged();updateButtons();};
$('callListen').onclick=()=>{
 if(relay){
  voice.muted=!voice.muted;
  if(voice.muted)relay.route.endPlayback();else relay.route.resume();
  updateButtons();return;
 }
 if(!silenced()){
  backup?.stopReceiving(false);clearReception();stopAlternate(true);voice.muted=true;
  ++audioAttempt;clearTimeout(playTimer);clearTimeout(resumeTimer);promptSound(false);
 }else{
  voice.muted=false;prepareCallOutput();if(!incomingAndroid)useCallOutput();playVoice(true);
  if(incomingAndroid)checkReception(peer,voice.srcObject?.getAudioTracks()[0]);
  backup?.resumeListening();
 }
 updateButtons();};
$('callCam').onclick=async()=>{
 if(!stream||mode!=='video')return;
 const g=gen;
 if(stream.getVideoTracks().some(t=>t.readyState==='live')){
  for(const t of stream.getVideoTracks()){t.stop();stream.removeTrack(t);}
  updateButtons();
  if(cameraSender)await cameraSender.replaceTrack(null).catch(()=>{});
 }else{
  try{const media=await navigator.mediaDevices.getUserMedia({video:{width:{ideal:480},height:{ideal:360},facingMode:'user'},audio:false});const track=media.getVideoTracks()[0];
   if(g!==gen||!stream||stream.getVideoTracks().some(t=>t.readyState==='live')){track.stop();return;}
   stream.addTrack(track);
   // WebKit can leave the preview on the ended track after remove/add.
   // Bind the new live track before the relay samples the preview again.
   local.srcObject=null;local.srcObject=stream;local.play().catch(()=>{});
   if(cameraSender)await cameraSender.replaceTrack(track);else if(peer)cameraSender=peer.addTrack(track,stream);
  }catch{status('Não foi possível ligar a chamada. Podes continuar a jogar.');}
 }
 updateButtons();
};
// Optional on-device translation: no API key or paid service, explicitly
// requires browser support for local speech recognition AND local translation.
// Fallback is the original remote voice. Never send speech to a third party.
translationButton.onclick=async()=>{

 if(translationActive){stopTranslation();updateButtons();return;}
 const track=voice.srcObject?.getAudioTracks()[0],source=state?.profiles?.[1-state.seat]?.lang,target=gameLanguage();
 if(!track||!source)return;
 if(!translationSupported()){translationNote.hidden=false;translationNote.textContent=tr('Tradução de voz indisponível. Podes usar as frases traduzidas.');return;}
 if(source===target){translationNote.hidden=false;translationNote.textContent=tr('Os jogadores escolheram o mesmo idioma.');return;}
 const g=++translationGen;translationButton.disabled=true;translationNote.hidden=false;translationNote.textContent=tr('Tradução experimental no dispositivo');
 let engine=null;let r=null;
 try{
  const SR=window.SpeechRecognition,options={langs:[source],processLocally:true};
  const current=()=>g===translationGen&&mode&&track.readyState==='live';
  let availability=await SR.available(options);
  if(!current())return;
  if(['downloadable','downloading'].includes(availability)){if(!await SR.install(options))throw Error();availability=await SR.available(options);}
  if(!current())return;
  if(availability!=='available')throw Error();
  const optionsT={sourceLanguage:source,targetLanguage:target};
  if(await window.Translator.availability(optionsT)==='unavailable')throw Error();
  if(!current())return;
  engine=await window.Translator.create(optionsT);
  if(g!==translationGen||!mode||!track||track.readyState!=='live'){engine.destroy();return;}
  r=new SR();if(!('processLocally' in r))throw Error();
  r.processLocally=true;r.lang=source;r.continuous=true;r.interimResults=false;
  recognizer=r;translator=engine;
  let queue=Promise.resolve();
  r.onresult=event=>{
   for(let i=event.resultIndex;i<event.results.length;i++)if(event.results[i].isFinal){
    const text=event.results[i][0].transcript;
    queue=queue.then(async()=>{if(g!==translationGen)return;const translated=await engine.translate(text);if(g!==translationGen)return;
     const u=new SpeechSynthesisUtterance(translated);u.lang=target;u.volume=Math.max(0,Math.min(1,Number(saved('bisca-voice-volume')??100)/100));window.speechSynthesis.speak(u);
     translationTranscript.hidden=false;translationTranscript.textContent=translated;
    }).catch(()=>{if(g===translationGen)r.onerror();});
   }
  };
  r.onerror=()=>{if(g!==translationGen)return;stopTranslation();translationNote.hidden=false;translationNote.textContent=tr('Tradução de voz indisponível. Podes usar as frases traduzidas.');updateButtons();};
  r.onend=()=>{if(g===translationGen&&mode&&translationActive){stopTranslation();updateButtons();}};
  r.start(track);translationActive=true;translationNote.textContent=tr('Tradução experimental no dispositivo');translationButton.textContent=tr('Desativar tradução');updateButtons();
 }catch{if(g===translationGen){if(engine&&engine!==translator)try{engine.destroy()}catch{}stopTranslation();translationNote.hidden=false;translationNote.textContent=tr('Tradução de voz indisponível. Podes usar as frases traduzidas.');updateButtons();}}
 finally{if(g===translationGen)translationButton.disabled=false}
};
document.addEventListener('bisca:state',e=>{
 const s=e.detail.current;if(!s)return;
 if(roomKey!==s.id){release();status('');roomKey=s.id;}
 if(s.event!==e.detail.previous?.event)clearEndNotice();
 const panel=$('callPanel'),hidden=!!s.difficulty||s.phase==='waiting'||!supported();
 if(panel.hidden!==hidden)panel.hidden=hidden;
});
document.addEventListener('bisca:return-home',()=>{release();roomKey=null;$('callPanel').hidden=true;});
window.addEventListener('pagehide',()=>{const auth=callSession;release();if(auth)fetch('/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'call_leave',...auth}),keepalive:true}).catch(()=>{});});
setInterval(poll,1000);updateButtons();
})();
