'use strict';
// WebKit's test browser is not the Safari app. No physical devices.
const {chromium,webkit,devices}=require('playwright');
const assert=require('node:assert/strict');
const origin='http://127.0.0.1:8000';
(async()=>{
 const chrome=await chromium.launch({channel:'chrome',args:['--allow-loopback-in-peer-connection',
  '--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
 const apple=await webkit.launch();
 const a=await chrome.newPage(),b=await apple.newPage({...devices['iPhone 13']});
 const pages=[a,b];
 try{
  await a.context().grantPermissions(['microphone','camera'],{origin});
  const profile=process.env.ANDROID_PROFILE||'Desktop';
  const mobile=profile!=='Desktop';
  if(mobile)await a.addInitScript(profile=>{
   Object.defineProperty(navigator,'userAgent',{value:profile==='Samsung'?'Android SamsungBrowser/30.0':'Android Chrome/145'});
   const connect=AudioNode.prototype.connect;
   AudioNode.prototype.connect=function(destination,...args){
    if(this instanceof AudioBufferSourceNode&&this.buffer?.sampleRate===16000&&this.buffer.length===320){
     if(window.output?.context!==this.context){
      window.output=this.context.createAnalyser();
      connect.call(output,destination);
     }
     return connect.call(this,output);
    }
    return connect.call(this,destination,...args);
   };
  },profile);
  console.log('Chrome test profile',profile);
  async function setup(p){
   p.setDefaultTimeout(18000);
   p.on('pageerror',e=>console.error(e.message));
   p.on('console',m=>{if(m.text().startsWith('audio:'))console.log(p===a?'Chrome':'WebKit',m.text());});
   await p.evaluate(hz=>{
    new MutationObserver(()=>console.log('audio:',document.getElementById('callStatus').textContent))
     .observe(document.getElementById('callStatus'),{childList:true});
    document.addEventListener('click',e=>console.log('audio: click',e.target.id),true);
    if(!window.RTCPeerConnection||!navigator.mediaDevices)return;
    const RTC=window.RTCPeerConnection;
    window.RTCPeerConnection=function(config){
     const pc=window.pc=new RTC({...config,iceServers:[]});
     pc.addEventListener('iceconnectionstatechange',()=>console.log('audio: ICE',pc.iceConnectionState));
     pc.addEventListener('icegatheringstatechange',()=>console.log('audio: gathering',pc.iceGatheringState));
     pc.addEventListener('signalingstatechange',()=>console.log('audio: signaling',pc.signalingState));
     pc.addEventListener('icecandidate',({candidate:c})=>console.log('audio: candidate',
      c?c.type:'done',c?.protocol,c?.address?.endsWith('.local')?'mdns':''));
     pc.addEventListener('track',({track:t})=>console.log('audio: remote track',t.kind));
     return pc;
    };
    // Keep a strong reference to the synthetic input for the whole call.
    // Do not request a real capture device, even after WebKit collects wrappers.
    const input=window.testInput=async constraints=>{
     console.log('audio: starting synthetic capture');
     // Keep the synthetic input mono and clocked at the Opus rate.
     // This avoids making the test microphone depend on a stereo mixer.
     window.testPrefs=constraints.audio;
     const sampleRate=constraints.audio?.sampleRate?.ideal??48000;
     const ctx=window.testCtx=new AudioContext({sampleRate}),source=ctx.createOscillator(),gain=ctx.createGain(),sink=ctx.createMediaStreamDestination();
     sink.channelCount=constraints.audio?.channelCount?.ideal??1;
     source.frequency.value=hz;gain.gain.value=.18;source.connect(gain);gain.connect(sink);source.start();await ctx.resume();
     window.inputMeter=ctx.createAnalyser();gain.connect(inputMeter);
     window.testSource=source;
     if(constraints.video){
      const canvas=window.testCanvas=document.createElement('canvas'),g=canvas.getContext('2d');
      canvas.width=320;canvas.height=240;
      const paint=()=>{g.fillStyle='hsl('+(Date.now()%360)+' 80% 50%)';g.fillRect(0,0,320,240);};
      paint();window.videoTick=setInterval(paint,70);
      sink.stream.addTrack(canvas.captureStream(12).getVideoTracks()[0]);
     }
     return sink.stream;
    };
    Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:input}});
    document.addEventListener('click',()=>console.log('audio: test input installed',
      navigator.mediaDevices.getUserMedia===window.testInput),true);
   },p===a?440:730);
  }
  console.log('Chrome',chrome.version(),'and Playwright WebKit',apple.version());
  await a.goto(origin);await a.locator('#startGame').click();await a.locator('#create').click();await a.locator('#waiting').waitFor();
  await b.goto(origin+'/?mesa='+await a.evaluate(()=>session.room));
  const supports=await b.evaluate(()=>[!!window.RTCPeerConnection,!!navigator.mediaDevices,!!window.AudioWorkletNode]);
  console.log('WebKit peer, devices and worklet',supports);
  assert.ok(supports.every(Boolean));
  for(const p of pages)await setup(p);
  await b.locator('#joinButton').click();
  for(let i=0;i<24&&!await a.locator('#board').isVisible();i++){
   for(const p of pages)if(await p.locator('#rollDice').isVisible()&&await p.locator('#rollDice').isEnabled())await p.locator('#rollDice').click();
   await a.waitForTimeout(800);
  }
  for(const p of pages)await p.locator('#board').waitFor();
  for(const video of [false,true])for(const [caller,callee] of [[b,a],[a,b]]){
   for(const p of pages)assert.ok(await p.evaluate(()=>!!window.testInput&&navigator.mediaDevices.getUserMedia===window.testInput));
   await caller.locator(video?'#callVideo':'#callAudio').click();
   await callee.getByRole('button',{name:video?'Aceitar videochamada':'Aceitar chamada de voz'}).click();
   if(caller===b)assert.deepEqual(await b.evaluate(()=>window.testPrefs),
    {channelCount:{ideal:1},sampleRate:{ideal:48000}});
   await Promise.all(pages.map(async p=>{
    const side=p===a?'Chrome':'WebKit';
    await p.waitForFunction(()=>window.pc?.connectionState==='connected');
    await p.waitForFunction(()=>!$('remoteAudio').paused&&$('remoteAudio').currentTime>0);
    if(video)await p.waitForFunction(()=>$('remoteVideo').videoWidth>0&&$('remoteVideo').currentTime>0);
    await p.evaluate(()=>{
     const node=window.tap=testCtx.createMediaStreamSource($('remoteAudio').srcObject);
     window.wave=testCtx.createAnalyser();node.connect(wave);
     // Keep the measuring branch rendering without adding a second
     // audible output. Some engines prune a disconnected analyser.
     const zero=window.testZero=testCtx.createGain();zero.gain.value=0;
     wave.connect(zero);zero.connect(testCtx.destination);
    });
    await p.evaluate(()=>{window.readTone=meter=>{
     if(!meter||meter.context.state!=='running')return false;
     const v=new Float32Array(meter.fftSize);meter.getFloatTimeDomainData(v);
     let n=0,power=0;
     for(let i=1;i<v.length;i++){if(v[i-1]<=0&&v[i]>0)n++;power+=v[i]*v[i];}
     const bins=new Float32Array(meter.frequencyBinCount);meter.getFloatFrequencyData(bins);
     const peak=bins.indexOf(Math.max(...bins));
     return {rms:Math.sqrt(power/v.length),crossings:n*meter.context.sampleRate/v.length,
      peakHz:peak*meter.context.sampleRate/v.length,sampleRate:meter.context.sampleRate};
    };
    window.hasTone=(meter,hz)=>{
     const x=readTone(meter);
     return x&&x.rms>.01&&Math.abs(x.peakHz-hz)<45;
    };});
    await p.waitForFunction(hz=>hasTone(inputMeter,hz),p===a?440:730);
    try{
     await p.waitForFunction(hz=>hasTone(wave,hz),p===a?730:440);
    }catch(error){
     // Diagnose a distorted connection without declaring the primary
     // route successful when only the separate PCM route worked.
     if(mobile&&p===a&&caller===b){
      console.log('Original signal mismatch',await a.evaluate(()=>JSON.stringify(readTone(wave))));
      await a.locator('#callBackupListen').click();
      await b.locator('#callBackupSend').click();
      await a.waitForFunction(()=>hasTone(window.output,730));
      console.log('Manual PCM preserved 730 Hz after original signal mismatch');
     }
     throw error;
    }
    console.log(side,'measured inbound tone',await p.evaluate(()=>JSON.stringify(readTone(wave))));
   }));
   console.log(caller===a?'Chrome calls':'WebKit calls',video?'video':'voice','bidirectional tones OK');
   if(mobile&&caller===b){
    // Silence only the original remote track on Android. The WebKit
    // microphone and the reverse direction stay live.
    await a.evaluate(()=>{$('remoteAudio').srcObject.getAudioTracks()[0].enabled=false;});
    await a.waitForFunction(()=>$('remoteAudio').muted&&hasTone(window.output,730));
    await b.waitForFunction(()=>hasTone(wave,440));
    if(video)for(const p of pages)assert.ok(await p.evaluate(()=>!$('remoteVideo').paused&&$('remoteVideo').videoWidth>0));
    await a.evaluate(()=>{$('remoteAudio').srcObject.getAudioTracks()[0].enabled=true;});
    await a.waitForFunction(()=>!$('remoteAudio').muted&&output.context.state==='closed'&&hasTone(wave,730));
    await b.waitForFunction(()=>$('callBackupSend').hidden&&hasTone(wave,440));
    console.log('WebKit to',profile,video?'video':'voice','730 Hz recovery and release, reverse 440 Hz OK');
   }
   await caller.locator('#callEnd').click();
   for(const p of pages){
    await p.waitForFunction(()=>!window.biscaCallActive&&!$('remoteAudio').srcObject);
    await p.evaluate(()=>{clearInterval(window.videoTick);testCtx.close();});
   }
  }
 }catch(e){
  for(const p of pages)console.log(p===a?'Chrome':'WebKit',await p.evaluate(async()=>{
   const reports=window.pc?[...(await pc.getStats()).values()].filter(s=>
    s.type==='inbound-rtp'&&(s.kind||s.mediaType)==='audio').map(s=>[s.packetsReceived,s.totalAudioEnergy]):[];
   return [JSON.stringify({input:window.readTone?.(window.inputMeter),received:window.readTone?.(window.wave),
    backup:window.readTone?.(window.output)}),reports,window.pc?.connectionState,window.pc?.iceConnectionState,
    window.testCtx?.state,document.getElementById('callStatus')?.innerText,window.biscaCallActive,
    document.getElementById('callAudio')?.disabled,document.getElementById('remoteAudio')?.paused,
    document.getElementById('callBackupSend')?.hidden,window.output?.context?.state,
    document.getElementById('remoteAudio')?.muted,document.getElementById('callReception')?.innerText,
    document.getElementById('callPhrases')?.hidden];}));
  throw e;
 }finally{await apple.close();await chrome.close();}
})().catch(err=>{console.error(err);process.exit(1);});
