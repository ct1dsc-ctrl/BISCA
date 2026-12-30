'use strict';
// Two real peer connections on localhost. A generated input lets us silence
// the microphone separately from the normal WebRTC audio sender.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({...(process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{}),headless:true,
  args:['--no-sandbox','--allow-loopback-in-peer-connection','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
 const origin='http://127.0.0.1:8000',errors=[];
 const a=await browser.newPage({viewport:{width:360,height:800}}),b=await browser.newPage();
 for(const p of [a,b]){
  p.setDefaultTimeout(20000);
  await p.context().grantPermissions(['microphone','camera']);
  p.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
  await p.addInitScript(receiving=>{
   Object.defineProperty(navigator,'userAgent',{value:receiving?'Android SamsungBrowser/30.0':'iPhone Safari'});
   window.RTCPeerConnection=class extends RTCPeerConnection{
    constructor(config){super({...config,iceServers:[]});window.pc=this;}
   };
   // Tap the output immediately before the destination. Do not rely on UI
   // messages, data counters or the presence of a live track alone.
   const connect=AudioNode.prototype.connect;
   AudioNode.prototype.connect=function(destination,...args){
    if(receiving&&this instanceof AudioBufferSourceNode&&this.buffer?.sampleRate===16000&&this.buffer.length===320){
     if(window.output?.context!==this.context){
      window.output=this.context.createAnalyser();
      connect.call(output,destination);
     }
     return connect.call(this,output);
    }
    return connect.call(this,destination,...args);
   };
   if(receiving)return;
   window.inputs=[];
   navigator.mediaDevices.getUserMedia=async()=>{
    const ctx=new AudioContext(),tone=ctx.createOscillator(),gain=ctx.createGain(),sink=ctx.createMediaStreamDestination();
    gain.gain.value=0.25;tone.frequency.value=640;tone.connect(gain);gain.connect(sink);tone.start();await ctx.resume();
    inputs.push({ctx,gain,track:sink.stream.getAudioTracks()[0]});
    return sink.stream;
   };
  },p===a);
 }
 const waitSound=()=>a.waitForFunction(()=>{
  if(!window.output||output.context.state!=='running')return false;
  const samples=new Float32Array(output.fftSize);output.getFloatTimeDomainData(samples);
  let squares=0,crossings=0;
  samples.forEach((v,i)=>{squares+=v*v;if(v>0&&samples[i-1]<=0)crossings++;});
  const hz=crossings*output.context.sampleRate/samples.length;
  return squares/samples.length>.01&&hz>560&&hz<720;
 });
 const request=async()=>{
  await a.getByRole('button',{name:'Ouvir por outra via'}).click();
  await b.getByRole('button',{name:'Enviar voz por outra via'}).waitFor();
 };
 const accept=()=>b.getByRole('button',{name:'Enviar voz por outra via'}).click();
 const restored=async()=>{
  await a.waitForFunction(()=>$('callBackupListen').textContent==='Ouvir por outra via'&&!$('remoteAudio').muted&&!$('remoteAudio').paused);
  await b.locator('#callBackupSend').waitFor({state:'hidden'});
 };
 try{
  await a.goto(origin);await a.locator('#startGame').click();await a.locator('#create').click();await a.locator('#waiting').waitFor();
  await b.goto(origin+'/?mesa='+await a.evaluate(()=>session.room));await b.locator('#joinButton').click();
  await Promise.all([a,b].map(p=>p.locator('#rollDice').waitFor()));
  for(let i=0;i<24&&!await a.locator('#board').isVisible();i++){
   for(const p of [a,b])if(await p.locator('#rollDice').isVisible()&&await p.locator('#rollDice').isEnabled())await p.locator('#rollDice').click();
   await a.waitForTimeout(800);
  }
  await b.locator('#callAudio').click();await a.getByRole('button',{name:'Aceitar chamada de voz'}).click();
  for(const p of [a,b])await p.waitForFunction(()=>$('callStatus').textContent==='Chamada ligada.'&&!$('remoteAudio').paused);
  // Both mobile clients now start automatically. Explicitly return each
  // direction to ordinary playback before testing the manual recovery UI.
  await waitSound();
  for(const p of [a,b])await p.getByRole('button',{name:'Voltar ao som normal'}).click();
  await restored();
  await a.waitForFunction(()=>$('callBackupSend').hidden);
  await a.evaluate(()=>{window.initialOutput=window.output;});
  // Remove only the normal audio transmission from B to A. B's microphone
  // stays enabled. Confirm the normal RTP counter actually stops advancing.
  await b.evaluate(async()=>{
   window.sender=pc.getSenders().find(x=>x.track?.kind==='audio');
   const p=sender.getParameters();p.encodings[0].active=false;await sender.setParameters(p);
  });
  const stats=p=>p.evaluate(async()=>{
   const r=[...(await pc.getStats()).values()].find(x=>x.type==='inbound-rtp'&&x.kind==='audio');
   return [r?.packetsReceived||0,r?.totalAudioEnergy||0];
  });
  await a.waitForTimeout(600);
  const incoming=await stats(a),outgoing=await stats(b);
  await request();
  assert.equal(await b.locator('#callBackupRequest').getAttribute('role'),'status');
  assert.equal(await a.locator('#callBackupNotice').getAttribute('aria-live'),'polite');
  assert.ok(await a.evaluate(()=>window.output===window.initialOutput&&!$('remoteAudio').muted));
  await accept();await waitSound();
  assert.ok(await a.evaluate(()=>window.output!==window.initialOutput));
  assert.ok(await a.evaluate(()=>$('remoteAudio').muted&&$('callListen').getAttribute('aria-pressed')==='false'));
  assert.ok(await b.evaluate(()=>!$('remoteAudio').muted&&!$('remoteAudio').paused&&inputs.length===1));
  assert.equal((await stats(a))[0],incoming[0]);
  await b.waitForFunction(async start=>[...(await pc.getStats()).values()].some(x=>x.type==='inbound-rtp'&&x.kind==='audio'&&x.totalAudioEnergy>start),outgoing[1]);
  console.log('Normal RTP interrupted in one direction, 640 Hz at backup output, reverse RTP sound OK');
  await a.locator('#callListen').click();
  await a.waitForFunction(()=>output.context.state==='closed'&&$('remoteAudio').muted&&$('callBackupListen').hidden);
  await a.locator('#callListen').click();await restored();
  // This time packets flow but the microphone supplies only digital silence.
  await b.evaluate(async()=>{
   inputs[0].gain.gain.value=0;
   const p=sender.getParameters();p.encodings[0].active=true;await sender.setParameters(p);
  });
  await a.waitForTimeout(900);
  const quiet=await stats(a);
  await request();await accept();
  await a.waitForFunction(()=>$('callBackupNotice').textContent.includes('silêncio'));
  const stillQuiet=await stats(a);
  assert.ok(stillQuiet[0]>quiet[0]&&stillQuiet[1]-quiet[1]<.00001);
  assert.equal(await a.locator('#remoteAudio').evaluate(el=>el.muted),false);
  await b.locator('#restartMic').click();
  await waitSound();
  assert.ok(await b.evaluate(()=>inputs.length===2&&inputs[0].track.readyState==='ended'&&sender.track===inputs[1].track));
  await b.locator('#callMic').click();await restored();
  assert.ok(await b.evaluate(()=>!inputs[1].track.enabled));
  await request();
  assert.ok(await b.locator('#callBackupSend').isDisabled());
  await a.locator('#callBackupListen').click();await restored();
  await b.locator('#callMic').click();
  // An enabled sender and incoming packets do not guarantee playback.
  await a.evaluate(()=>{
   const el=$('remoteAudio');el.srcObject.getAudioTracks()[0].enabled=false;el.volume=0;
  });
  const flowing=await stats(a);
  await request();await accept();await waitSound();
  assert.ok((await stats(a))[0]>flowing[0]);
  await a.getByRole('button',{name:'Voltar ao som normal'}).click();await restored();
  await a.locator('#repairCallSound').click();
  assert.ok(await a.evaluate(()=>$('remoteAudio').srcObject.getAudioTracks()[0].enabled&&$('remoteAudio').volume===1));
  await a.waitForFunction(()=>$('callReception').textContent==='O navegador recebeu som.');
  await a.locator('#repairCallSound').click();await restored();
  console.log('Listener mute, silent source, mic replacement, sender mute, cancellation and reset OK');
  // Unsupported worklet: preserve the ordinary routes and allow a retry.
  await b.evaluate(()=>{
   const proto=Object.getPrototypeOf(inputs[0].ctx.audioWorklet);
   window.loadWorklet=proto.addModule;
   proto.addModule=()=>Promise.reject(Error('unavailable'));
  });
  await request();await accept();
  await b.waitForFunction(()=>$('callBackupRequest').textContent.includes('Não foi possível'));
  await restored();
  await b.evaluate(()=>{Object.getPrototypeOf(inputs[0].ctx.audioWorklet).addModule=loadWorklet;});
  assert.ok(await b.evaluate(()=>inputs.length===2&&sender.track.enabled&&!$('remoteAudio').muted));
  console.log('Failure to load the audio processor leaves the original call intact');
  await request();await accept();await waitSound();
  await b.locator('#callEnd').click();
  for(const p of [a,b]){
   await p.waitForFunction(()=>!window.biscaCallActive&&!$('remoteAudio').srcObject);
   assert.ok(await p.evaluate(()=>$('callBackupListen').hidden&&$('callBackupSend').hidden&&!$('callBackupNotice').textContent&&!$('callBackupRequest').textContent));
  }
  assert.ok(await a.evaluate(()=>output.context.state==='closed'));
  assert.ok(await b.evaluate(()=>inputs.every(x=>x.track.readyState==='ended')));
  assert.deepEqual(errors,[]);
  console.log('Call termination and cleanup OK');
 }catch(e){
  for(const p of [a,b])console.error(await p.evaluate(()=>[window.pc?.connectionState,window.pc?.iceConnectionState,document.querySelector('#callPanel')?.innerText]));
  throw e;
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
