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
     const ctx=window.testCtx=new AudioContext(),source=ctx.createOscillator(),gain=ctx.createGain(),sink=ctx.createMediaStreamDestination();
     source.frequency.value=hz;gain.gain.value=.18;source.connect(gain);gain.connect(sink);source.start();await ctx.resume();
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
   for(const p of pages){
    await p.waitForFunction(()=>window.pc?.connectionState==='connected');
    await p.waitForFunction(()=>!$('remoteAudio').paused&&$('remoteAudio').currentTime>0);
    if(video)await p.waitForFunction(()=>$('remoteVideo').videoWidth>0&&$('remoteVideo').currentTime>0);
    await p.evaluate(()=>{
     const node=window.tap=testCtx.createMediaStreamSource($('remoteAudio').srcObject);
     window.wave=testCtx.createAnalyser();node.connect(wave);
    });
    await p.waitForFunction(hz=>{
     const v=new Float32Array(wave.fftSize);wave.getFloatTimeDomainData(v);
     let n=0,power=0;
     for(let i=1;i<v.length;i++){if(v[i-1]<=0&&v[i]>0)n++;power+=v[i]*v[i];}
     return power/v.length>.0001&&Math.abs(n*testCtx.sampleRate/v.length-hz)<80;
    },p===a?730:440);
   }
   console.log(caller===a?'Chrome calls':'WebKit calls',video?'video':'voice','bidirectional tones OK');
   await caller.locator('#callEnd').click();
   for(const p of pages){
    await p.waitForFunction(()=>!window.biscaCallActive&&!$('remoteAudio').srcObject);
    await p.evaluate(()=>{clearInterval(window.videoTick);testCtx.close();});
   }
  }
 }catch(e){
  for(const p of pages)console.log(await p.evaluate(()=>[window.pc?.connectionState,window.pc?.iceConnectionState,
    window.testCtx?.state,document.getElementById('callStatus')?.innerText,window.biscaCallActive,
    document.getElementById('callAudio')?.disabled,document.getElementById('remoteAudio')?.paused]));
  throw e;
 }finally{await apple.close();await chrome.close();}
})().catch(err=>{console.error(err);process.exit(1);});
