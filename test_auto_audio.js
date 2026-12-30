'use strict';
// Two local WebRTC peers in Chromium. User agents exercise the mobile code
// paths, not the physical iPhone or Android sound drivers. No real devices.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({...(process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{}),headless:true,
  args:['--no-sandbox','--allow-loopback-in-peer-connection','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
 const origin='http://127.0.0.1:8000',errors=[];
 const androidUA=process.env.ANDROID_CHROME?'Android Chrome/145':'Android SamsungBrowser/30.0';
 const a=await browser.newPage({viewport:{width:360,height:800}}),b=await browser.newPage(),both=[a,b];
 for(const p of both){
  p.setDefaultTimeout(16000);
  await p.context().grantPermissions(['microphone','camera']);
  p.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
  await p.addInitScript(({android,androidUA})=>{
   Object.defineProperty(navigator,'userAgent',{value:android?androidUA:'iPhone Safari'});
   window.inputHz=android?440:730;
   window.inputs=[];window.output=null;window.contexts=[];window.frames=0;
   window.RTCPeerConnection=class extends RTCPeerConnection{
    constructor(config){super({...config,iceServers:[]});window.pc=this;}
   };
   const send=RTCDataChannel.prototype.send;
   RTCDataChannel.prototype.send=function(data){
    if(data instanceof ArrayBuffer&&data.byteLength===644)window.frames++;
    return send.call(this,data);
   };
   const media=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
   navigator.mediaDevices.getUserMedia=async constraints=>{
    const ctx=new AudioContext(),tone=ctx.createOscillator(),gain=ctx.createGain(),sink=ctx.createMediaStreamDestination();
    gain.gain.value=0.25;tone.frequency.value=inputHz;tone.connect(gain);gain.connect(sink);tone.start();await ctx.resume();
    const track=sink.stream.getAudioTracks()[0];
    inputs.push({ctx,track,gain});
    if(constraints.video){
     const camera=await media({video:true});
     sink.stream.addTrack(camera.getVideoTracks()[0]);
    }
    return sink.stream;
   };
   // Measure the actual remote waveform before the Web Audio destination.
   const connect=AudioNode.prototype.connect;
   AudioNode.prototype.connect=function(destination,...args){
    if(this instanceof MediaStreamAudioSourceNode&&this.mediaStream===document.getElementById('remoteAudio')?.srcObject&&
       destination===this.context.destination){
     window.nativeMeter=this.context.createAnalyser();
     connect.call(nativeMeter,destination);
     return connect.call(this,nativeMeter);
    }
    if(this instanceof AudioBufferSourceNode&&this.buffer?.sampleRate===16000&&this.buffer.length===320){
     if(window.output?.context!==this.context){
      window.output=this.context.createAnalyser();
      contexts.push(this.context);
      connect.call(output,destination);
     }
     return connect.call(this,output);
    }
    return connect.call(this,destination,...args);
   };
  },{android:p===a,androidUA});
 }
 const sound=p=>p.waitForFunction(()=>{
  if(!window.output||output.context.state!=='running'||!$('remoteAudio').muted)return false;
  const samples=new Float32Array(output.fftSize);output.getFloatTimeDomainData(samples);
  let squares=0,crossings=0;
  samples.forEach((v,i)=>{squares+=v*v;if(v>0&&samples[i-1]<=0)crossings++;});
  const hz=crossings*output.context.sampleRate/samples.length;
  return squares/samples.length>.01&&Math.abs(hz-(inputHz===440?730:440))<50;
 });
 const voice=()=>Promise.all(both.map(sound));
 const start=async(caller,video)=>{
  const callee=caller===a?b:a;
  const counts=await Promise.all(both.map(p=>p.evaluate(()=>inputs.length)));
  await caller.locator(video?'#callVideo':'#callAudio').click();
  await callee.getByRole('button',{name:video?'Aceitar videochamada':'Aceitar chamada de voz'}).waitFor();
  assert.equal(await callee.evaluate(()=>inputs.length),counts[both.indexOf(callee)]);
  assert.ok(await caller.evaluate(()=>!window.pc||pc.connectionState==='closed'));
  await callee.getByRole('button',{name:video?'Aceitar videochamada':'Aceitar chamada de voz'}).click();
  await Promise.all(both.map(p=>p.waitForFunction(()=>$('callStatus').textContent==='Chamada ligada.')));
  await voice();
  for(const p of both){
   assert.equal(await p.evaluate(()=>inputs.length),counts[both.indexOf(p)]+1);
   assert.ok(await p.evaluate(()=>!$('callBackupNotice').textContent&&!$('callBackupRequest').textContent&&
    $('callBackupSend').textContent==='Parar envio alternativo'&&$('callListen').getAttribute('aria-pressed')==='false'));
   if(video)await p.waitForFunction(()=>!$('remoteVideo').paused&&$('remoteVideo').videoWidth>0&&$('remoteVideo').currentTime>0);
  }
  console.log(video?'Video':'Voice',caller===a?'Android calls':'iPhone calls','440 Hz and 730 Hz heard on opposite outputs after Call/Accept');
 };
 const end=async p=>{
  await p.locator('#callEnd').click();
  for(const q of both){
   await q.waitForFunction(()=>!window.biscaCallActive&&!$('remoteAudio').srcObject&&contexts.every(ctx=>ctx.state==='closed'));
   assert.ok(await q.evaluate(()=>inputs.every(x=>x.track.readyState==='ended')&&$('callBackupSend').hidden&&$('callBackupListen').hidden));
   await q.evaluate(()=>Promise.all(inputs.map(x=>x.ctx.state==='closed'?null:x.ctx.close())));
  }
 };
 try{
  await a.goto(origin);await a.locator('#startGame').click();await a.locator('#create').click();await a.locator('#waiting').waitFor();
  await b.goto(origin+'/?mesa='+await a.evaluate(()=>session.room));await b.locator('#joinButton').click();
  await Promise.all(both.map(p=>p.locator('#rollDice').waitFor()));
  for(let i=0;i<24&&!await a.locator('#board').isVisible();i++){
   for(const p of both)if(await p.locator('#rollDice').isVisible()&&await p.locator('#rollDice').isEnabled())await p.locator('#rollDice').click();
   await a.waitForTimeout(800);
  }
  await start(b,false);
  await b.evaluate(async()=>{
   const sender=pc.getSenders().find(x=>x.track?.kind==='audio');
   const p=sender.getParameters();p.encodings[0].active=false;await sender.setParameters(p);
  });
  const packets=()=>a.evaluate(async()=>[...(await pc.getStats()).values()].find(x=>x.type==='inbound-rtp'&&x.kind==='audio')?.packetsReceived||0);
  await a.waitForTimeout(550);
  const old=await packets();await a.waitForTimeout(500);await voice();
  assert.equal(await packets(),old);
  await b.locator('#callMic').click();
  await a.waitForFunction(()=>!$('remoteAudio').muted&&$('callBackupListen').textContent==='Ouvir por outra via');
  const sent=await b.evaluate(()=>frames);
  await b.waitForTimeout(400);await sound(b);
  assert.equal(await b.evaluate(()=>frames),sent);
  assert.ok(await b.evaluate(()=>!inputs.at(-1).track.enabled));
  await b.locator('#callMic').click();await voice();
  await b.locator('#callListen').click();
  await a.waitForFunction(()=>$('callBackupSend').hidden);
  assert.ok(await b.evaluate(()=>$('remoteAudio').muted&&$('callListen').getAttribute('aria-pressed')==='true'));
  await sound(a);await b.locator('#callListen').click();await voice();
  console.log('One-way RTP loss, microphone mute, listener mute and independent recovery OK');
  await a.getByRole('button',{name:'Voltar ao som normal'}).click();
  await b.waitForFunction(()=>$('callBackupSend').hidden);
  await b.locator('#callMic').click();await b.locator('#callMic').click();await a.waitForTimeout(450);
  assert.ok(await a.evaluate(()=>!$('remoteAudio').muted&&$('callBackupListen').textContent==='Ouvir por outra via'));
  await end(b);
  await start(a,true);await end(a);
  await start(b,true);await end(a);
  await start(a,false);await end(b);
  // Keep the caller's mic muted through negotiation, then turn it on.
  await b.locator('#callAudio').click();await b.locator('#callMic').click();
  const mutedFrames=await b.evaluate(()=>frames);
  await a.getByRole('button',{name:'Aceitar chamada de voz'}).click();
  await sound(b);await a.waitForTimeout(500);
  assert.equal(await b.evaluate(()=>frames),mutedFrames);
  assert.ok(await a.evaluate(()=>!$('remoteAudio').muted));
  await b.locator('#callMic').click();await voice();
  await b.locator('#callBackupSend').click();
  await a.waitForFunction(()=>!$('remoteAudio').muted);
  await b.locator('#callMic').click();await b.locator('#callMic').click();
  await a.waitForTimeout(500);
  assert.ok(await b.evaluate(()=>$('callBackupSend').hidden));
  await sound(b);await end(a);
  // An unavailable processor on just one phone must leave that direction
  // on the enabled media element and keep the opposite direction working.
  await b.evaluate(()=>{
   const proto=Object.getPrototypeOf(inputs[0].ctx.audioWorklet);
   proto.addModule=()=>{window.loadFailed=true;return Promise.reject(Error('unsupported'));};
  });
  await a.locator('#callAudio').click();
  await b.getByRole('button',{name:'Aceitar chamada de voz'}).click();
  await sound(b);await b.waitForFunction(()=>window.loadFailed);
  await a.waitForFunction(()=>{
   const el=$('remoteAudio');
   if(el.paused||$('callBackupListen').textContent!=='Ouvir por outra via')return false;
   if(!el.muted)return el.currentTime>0;
   // Outgoing Samsung calls normally render the WebRTC stream through
   // Web Audio while keeping the HTML audio element muted.
   if(window.nativeMeter?.context.state!=='running')return false;
   const samples=new Float32Array(nativeMeter.fftSize);nativeMeter.getFloatTimeDomainData(samples);
   return samples.some(v=>Math.abs(v)>.01);
  });
  await a.waitForFunction(async()=>[...(await pc.getStats()).values()].some(x=>
   x.type==='inbound-rtp'&&x.kind==='audio'&&x.totalAudioEnergy>.001));
  await end(b);
  console.log('Pre-call mute, explicit stop and fallback on failed processor OK');
  assert.deepEqual(errors,[]);
  console.log('Manual return, call teardown and repeat calls OK');
 }catch(e){
  for(const p of both)console.error(await p.evaluate(()=>[window.pc?.connectionState,window.output?.context?.state,window.frames,document.querySelector('#callPanel')?.innerText]));
  throw e;
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
