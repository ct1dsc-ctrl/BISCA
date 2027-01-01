'use strict';
// Two local WebRTC peers in Chromium. User agents exercise the mobile code
// paths, not the physical iPhone or Android sound drivers. No real devices.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({...(process.env.CHROME?{channel:'chrome'}:{}),...(process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{}),headless:true,
  args:['--no-sandbox','--allow-loopback-in-peer-connection','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
 const origin='http://127.0.0.1:8000',errors=[];
 const androidUA=process.env.ANDROID_CHROME?'Android Chrome/145':'Android SamsungBrowser/30.0';
 const callerUA=process.env.TWO_ANDROID?'Android Chrome/145':'iPhone Safari';
 console.log(process.env.CHROME?'Google Chrome':'Chromium', browser.version(),'simulated profiles:',androidUA,'and',callerUA);
 const a=await browser.newPage({viewport:{width:360,height:800}}),b=await browser.newPage(),both=[a,b];
 for(const p of both){
  p.setDefaultTimeout(16000);
  await p.context().grantPermissions(['microphone','camera']);
  p.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
  await p.addInitScript(({android,androidUA,callerUA})=>{
   Object.defineProperty(navigator,'userAgent',{value:android?androidUA:callerUA});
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
  },{android:p===a,androidUA,callerUA});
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
 const rtp=(p,active)=>p.evaluate(async active=>{
  const sender=pc.getSenders().find(x=>x.track?.kind==='audio');
  const params=sender.getParameters();params.encodings[0].active=active;await sender.setParameters(params);
 },active);
 async function nativeSound(p){
  // Check real boolean results, including the first time a muted element
  // is sampled. A promise alone is never evidence of speaker output.
  for(let i=0;i<120;i++){
   const ready=await p.evaluate(async()=>{
    if(!window.pc||pc.connectionState!=='connected')return false;
    const el=$('remoteAudio');
    if(!el.srcObject||el.paused||el.currentTime<=0||el.srcObject.getAudioTracks()[0].muted)return false;
    if(el.muted){
     if(window.nativeMeter?.context.state!=='running')return false;
     const samples=new Float32Array(nativeMeter.fftSize);nativeMeter.getFloatTimeDomainData(samples);
     let power=0,crossings=0;
     for(let j=1;j<samples.length;j++){
      power+=samples[j]**2;if(samples[j]>0&&samples[j-1]<=0)crossings++;
     }
     return power/samples.length>.001&&Math.abs(crossings*nativeMeter.context.sampleRate/samples.length-(inputHz===440?730:440))<65;
    }
    const audio=[...(await pc.getStats()).values()].find(x=>x.type==='inbound-rtp'&&x.kind==='audio');
    const last=window.lastEnergy;window.lastEnergy=audio?.totalAudioEnergy;
    return audio?.packetsReceived>5&&audio.totalAudioEnergy>last+.00001;
   });
   if(ready===true)return;
   await p.waitForTimeout(100);
  }
  console.log('Native route',await p.evaluate(async()=>{
   const el=$('remoteAudio');
   const r=[...(await pc.getStats()).values()].find(x=>x.type==='inbound-rtp'&&x.kind==='audio');
   return [el.paused,el.muted,el.currentTime,el.srcObject?.getAudioTracks()[0]?.muted,window.nativeMeter?.context.state,r?.totalAudioEnergy,r?.packetsReceived];
  }));
  throw Error('No advancing native receive energy on '+(p===a?'A':'B'));
 }
 const start=async(caller,video)=>{
  const callee=caller===a?b:a;
  const counts=await Promise.all(both.map(p=>p.evaluate(()=>inputs.length)));
  await caller.locator(video?'#callVideo':'#callAudio').click();
  await callee.getByRole('button',{name:video?'Aceitar videochamada':'Aceitar chamada de voz'}).waitFor();
  assert.equal(await callee.evaluate(()=>inputs.length),counts[both.indexOf(callee)]);
  assert.ok(await caller.evaluate(()=>!window.pc||pc.connectionState==='closed'));
  await callee.getByRole('button',{name:video?'Aceitar videochamada':'Aceitar chamada de voz'}).click();
  await Promise.all(both.map(p=>p.waitForFunction(()=>$('callStatus').textContent==='Chamada ligada.')));
  await Promise.all(both.map(nativeSound));
  for(const p of both){
   assert.equal(await p.evaluate(()=>inputs.length),counts[both.indexOf(p)]+1);
   assert.ok(await p.evaluate(()=>!$('callBackupNotice').textContent&&!$('callBackupRequest').textContent&&
    $('callBackupSend').hidden&&$('callBackupListen').textContent==='Ouvir por outra via'&&
    $('callListen').getAttribute('aria-pressed')==='false'));
   if(video)await p.waitForFunction(()=>!$('remoteVideo').paused&&$('remoteVideo').videoWidth>0&&$('remoteVideo').currentTime>0);
  }
  console.log(video?'Video':'Voice',caller===a?androidUA:callerUA,'calls, ordinary audio decoded in both directions');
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
  if(process.env.LONG_PAUSES==='1'){
   // Synthetic, independent local media. The remote audio must have the
   // OTHER player's frequency, and the video must advance across the pause.
   await start(b,true);
   const started=Date.now();
   const elapsed=()=>Math.round((Date.now()-started)/1000);
   const waitUntil=async seconds=>{
    while(Date.now()-started<seconds*1000){
     await a.waitForTimeout(Math.min(15000,Math.max(1,seconds*1000-Date.now()+started)));
     await checkAudio();
    }
   };
   const videoFrames=()=>Promise.all(both.map(p=>p.evaluate(async()=>{
    const v=[...(await pc.getStats()).values()].find(x=>x.type==='inbound-rtp'&&x.kind==='video');
    if($('remoteVideo').paused||!$('remoteVideo').videoWidth||!v?.framesDecoded)throw Error('Missing video');
    return v.framesDecoded;
   })));
   const setQuiet=(senders,value)=>Promise.all(senders.map(p=>p.evaluate(q=>{inputs.at(-1).gain.gain.value=q?0:.25;},value)));
   const checkPause=async(senders,ms)=>{
    const before=await videoFrames();
    const counts=await Promise.all(both.map(p=>p.evaluate(()=>contexts.length)));
    await setQuiet(senders,true);
    await a.waitForTimeout(ms);
    const after=await videoFrames();
    assert.ok(after.every((n,i)=>n>before[i]),'Video stopped during the pause');
    if(senders.length===1)await nativeSound(a);
    for(const p of senders)assert.ok(await p.evaluate(()=>inputs.at(-1).track.enabled));
    await setQuiet(senders,false);
    await checkAudio();
    assert.deepEqual(await Promise.all(both.map(p=>p.evaluate(()=>contexts.length))),counts);
    console.log('Elapsed',elapsed(),'s: pause',ms,'ms, silent directions',senders.length,
     'audio resumed, video frames gained',after.map((n,i)=>n-before[i]),'no manual retry or new audio context');
   };
   let paired=false;
   const checkAudio=()=>paired?voice():Promise.all([nativeSound(a),sound(b)]);
   await rtp(a,false);
   await checkAudio();
   await waitUntil(120);
   await checkPause([a],13000);
   assert.equal(await a.evaluate(()=>contexts.length),0,'Healthy incoming route must stay unchanged');
   await rtp(b,false);paired=true;
   await checkAudio();
   await waitUntil(180);
   await checkPause(both,15000);
   await Promise.all(both.map(p=>rtp(p,true)));
   await Promise.all(both.map(nativeSound));
   for(const p of both){
    await p.waitForFunction(()=>$('callBackupSend').hidden);
    assert.equal(await p.evaluate(()=>inputs.length),1,'No new microphone request');
   }
   await end(b);
   assert.deepEqual(errors,[]);
   console.log('Long call ended, direct sound restored and all automatic contexts closed');
   return;
  }
  // Both players explicitly select the manual route. Neither a pause nor
  // restored RTP should switch either one away from their chosen output.
  await start(b,true);
  const tapBoth=name=>Promise.all(both.map(p=>p.getByRole('button',{name,exact:true}).click()));
  await tapBoth('Ouvir por outra via');
  await tapBoth('Enviar voz por outra via');
  await voice();
  await Promise.all(both.map(p=>rtp(p,false)));
  await voice();
  await Promise.all(both.map(p=>p.evaluate(()=>{inputs.at(-1).gain.gain.value=0;})));
  await a.waitForTimeout(3600);
  for(const p of both){
   assert.ok(await p.evaluate(()=>$('remoteAudio').muted&&$('callBackupListen').textContent==='Voltar ao som normal'&&
    !$('remoteVideo').paused&&$('remoteVideo').videoWidth>0));
   await p.evaluate(()=>{inputs.at(-1).gain.gain.value=.25;});
  }
  await voice();
  await Promise.all(both.map(p=>rtp(p,true)));
  await a.waitForTimeout(2600);await voice();
  await tapBoth('Voltar ao som normal');
  await Promise.all(both.map(nativeSound));
  await end(b);
  console.log('Both manual directions: 440 and 730 Hz after pause, video, normal return and hangup OK');
  if(process.env.MANUAL_ONLY){assert.deepEqual(errors,[]);return;}
  await Promise.all(both.map(p=>p.evaluate(()=>{window.frames=0;})));
  // No extra stream or muted native element in a healthy call.
  await start(b,false);
  await a.waitForTimeout(4200);
  for(const p of both)assert.ok(await p.evaluate(()=>frames===0&&!$('remoteAudio').paused&&!$('remoteAudio').muted));
  // Disable just B's audio encoding. Measure the opposite waveform on A
  // and make sure B continues to decode ordinary audio throughout.
  await rtp(b,false);await sound(a);await nativeSound(b);
  assert.equal(await a.evaluate(()=>frames),0);
  await a.getByRole('button',{name:'Ouvir por outra via'}).click();
  await b.getByRole('button',{name:'Enviar voz por outra via'}).click();
  await sound(a);await nativeSound(b);
  await a.getByRole('button',{name:'Voltar ao som normal'}).click();
  await b.waitForFunction(()=>$('callBackupSend').hidden);
  await rtp(b,true);await nativeSound(a);await end(b);
  console.log('One-way failure, automatic and manual recovery without disrupting reverse audio OK');
  for(const [caller,video] of [[a,true],[b,true],[a,false],[b,false]]){
   await start(caller,video);
   await Promise.all(both.map(p=>rtp(p,false)));
   await voice();
   if(video)for(const p of both)assert.ok(await p.evaluate(()=>!$('remoteVideo').paused&&$('remoteVideo').videoWidth>0));
   console.log('440 Hz and 730 Hz measured at opposite backup outputs',video?'with video':'voice only');
   if(video&&caller===a){
    await b.locator('#callMic').click();
    await a.waitForFunction(()=>!$('remoteAudio').muted&&$('callBackupListen').textContent==='Ouvir por outra via');
    const sent=await b.evaluate(()=>frames);
    await b.waitForTimeout(450);await sound(b);
    assert.equal(await b.evaluate(()=>frames),sent);
    assert.ok(await b.evaluate(()=>!inputs.at(-1).track.enabled));
    await b.locator('#callMic').click();await voice();
    await b.locator('#callListen').click();
    await a.waitForFunction(()=>$('callBackupSend').hidden);
    assert.ok(await b.evaluate(()=>$('remoteAudio').muted&&$('callListen').getAttribute('aria-pressed')==='true'));
    await sound(a);await b.locator('#callListen').click();await voice();
    console.log('Independent mute and unmute on outgoing and incoming audio OK');
   }
   if(!video&&caller===a){
    await a.getByRole('button',{name:'Voltar ao som normal'}).click();
    await b.waitForFunction(()=>$('callBackupSend').hidden);
    await b.locator('#callMic').click();await b.locator('#callMic').click();await a.waitForTimeout(3800);
    assert.ok(await a.evaluate(()=>!$('remoteAudio').muted&&$('callBackupListen').textContent==='Ouvir por outra via'));
    await sound(b);
   }else{
    await Promise.all(both.map(p=>rtp(p,true)));
    await Promise.all(both.map(nativeSound));
    for(const p of both)await p.waitForFunction(()=>$('callBackupSend').hidden);
   }
   await end(caller);
  }
  await b.locator('#callAudio').click();await b.locator('#callMic').click();
  const mutedFrames=await b.evaluate(()=>frames);
  await a.getByRole('button',{name:'Aceitar chamada de voz'}).click();
  await nativeSound(b);await a.waitForTimeout(3700);
  assert.equal(await b.evaluate(()=>frames),mutedFrames);
  assert.ok(await a.evaluate(()=>!$('remoteAudio').muted));
  await b.locator('#callMic').click();await nativeSound(a);
  await rtp(b,false);await sound(a);await b.locator('#callBackupSend').click();
  await a.waitForFunction(()=>!$('remoteAudio').muted);
  await b.locator('#callMic').click();await b.locator('#callMic').click();
  await a.waitForTimeout(3600);
  assert.ok(await b.evaluate(()=>$('callBackupSend').hidden));
  await nativeSound(b);await end(a);
  await b.evaluate(()=>{
   const proto=Object.getPrototypeOf(inputs[0].ctx.audioWorklet);
   proto.addModule=()=>{window.loadFailed=true;return Promise.reject(Error('unsupported'));};
  });
  await start(b,false);await rtp(b,false);
  await b.waitForFunction(()=>window.loadFailed);
  await a.waitForFunction(()=>!$('remoteAudio').muted&&!$('callBackupListen').hidden);
  await rtp(b,true);await nativeSound(a);await nativeSound(b);await end(b);
  console.log('Pre-call mute, explicit stop and unavailable worklet OK');
  assert.deepEqual(errors,[]);
  console.log('Manual return, call teardown and repeat calls OK');
 }catch(e){
  for(const p of both)console.error(await p.evaluate(()=>[window.pc?.connectionState,window.output?.context?.state,window.frames,document.querySelector('#callPanel')?.innerText]));
  throw e;
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
