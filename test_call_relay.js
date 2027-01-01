'use strict';
// Block direct ICE even on loopback. Verify the *other* player's signal in
// each direction without recovery clicks, or with a manual opt-out.
const {chromium,webkit,devices}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
 const options={...(process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{}),
  ...(process.env.CHROME?{channel:'chrome'}:{}),args:['--no-sandbox','--allow-loopback-in-peer-connection']};
 const browsers=[await chromium.launch(options)];
 // Only run against the public *experimental* service by explicit opt-in.
 // Fresh browser contexts, generated test media, one private test room.
 const online=process.env.BISCA_EXPERIMENTAL==='1';
 const manual=process.env.MANUAL_ONLY==='1',pauseCamera=process.env.PAUSE_CAMERA==='1';
 let cleanup;
 try{
  browsers.push(await (process.env.WEBKIT?webkit.launch():chromium.launch(options)));
  console.log('Call engines:',browsers.map(b=>b.browserType().name()+' '+b.version()).join(' / '));
  // A large-screen Android Chrome profile exercises the Pixel code path.
  // It cannot model a particular phone's camera, speakers, or TalkBack.
  const second=process.env.TWO_ANDROID?{isMobile:true,hasTouch:true,viewport:{width:448,height:998},
   userAgent:'Mozilla/5.0 (Linux; Android 17; Pixel 11 Pro XL) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36'}:devices['iPhone 13'];
  const pages=await Promise.all(browsers.map((b,i)=>b.newPage(i?second:
   {isMobile:true,hasTouch:true,viewport:{width:384,height:827},userAgent:process.env.ANDROID_CHROME?'Android Chrome/145':'Android SamsungBrowser/30.0'})));
  console.log('Simulated profiles',process.env.ANDROID_CHROME?'Android Chrome':'Android Samsung Internet',
   process.env.TWO_ANDROID?'Android Chrome / Pixel':'iPhone');
  const [a,b]=pages,origin=online?'https://bisca-experimental.onrender.com/':'http://127.0.0.1:8000/',errors=[];
  const both=fn=>Promise.all(pages.map(fn)),click=(p,id)=>p.locator('#'+id).click();
  await both(async(p,i)=>{
   p.setDefaultTimeout(20000);
   p.on('pageerror',e=>{errors.push(e.message);console.log('Error',i,e.message);});
   p.on('console',m=>{if(m.text().startsWith('test:'))console.log(i,m.text());});
   await p.addInitScript(({seat,source})=>{
    if(window.top!==window)return;
    if(source==='grab'||source==='preview')window.MediaStreamTrackProcessor=undefined;
    if(source==='preview')window.ImageCapture=undefined;
    if(source==='stalled')window.MediaStreamTrackProcessor=class{
     constructor(){this.readable=new ReadableStream();}
    };
    const f=fetch;
    window.sent=window.captures=window.shown=window.played=window.cameras=window.switched=0;
    window.fetch=async(u,o)=>{
     if(o?.body&&u==='/api'&&JSON.parse(o.body).action==='call_relay'){
      window.sent++;
      if(window.offline)throw Error('interrupted');
      if(sent===5)throw Error('temporary loss');
     }
     return f(u,o);
    };
    const PC=window.RTCPeerConnection;
    window.RTCPeerConnection=function(c){
     window.directAttempts++;
     return window.pc=new PC({...c,iceTransportPolicy:'relay',iceServers:[]});
    };
    window.inputs=[];
    const capture=async c=>{
     window.captures++;
     const stream=new MediaStream();
     if(c.audio){
      const ctx=new AudioContext(),osc=ctx.createOscillator(),gain=ctx.createGain(),sink=ctx.createMediaStreamDestination();
      osc.frequency.value=seat?730:440;gain.gain.value=.25;
      osc.connect(gain);gain.connect(sink);osc.start();await ctx.resume();
      stream.addTrack(sink.stream.getAudioTracks()[0]);inputs.push({osc,ctx});
     }
     if(c.video){
      window.cameras++;
      const canvas=document.createElement('canvas'),g=canvas.getContext('2d');
      canvas.width=320;canvas.height=240;
      window.marker=0;
      const paint=()=>{g.fillStyle=seat?'#0066ff':'#ff6600';g.fillRect(0,0,320,240);
       g.fillStyle='white';g.fillRect(36+200*window.marker,60,48,48);};
      paint();const tick=setInterval(paint,50);inputs.push({canvas,tick});
      stream.addTrack(canvas.captureStream(15).getVideoTracks()[0]);
     }
     return stream;
    };
    Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:capture}});
    const connect=AudioNode.prototype.connect;
    AudioNode.prototype.connect=function(destination,...args){
     if(this instanceof AudioBufferSourceNode&&this.buffer?.sampleRate===16000&&destination===this.context.destination){
      if(window.meter?.context!==this.context){
       window.meter=this.context.createAnalyser();
       connect.call(window.meter,destination);
      }
      window.played++;
      return connect.call(this,window.meter);
     }
     return connect.call(this,destination,...args);
    };
    window.tone=()=>{
     if(!window.meter||meter.context.state!=='running')return false;
     const v=new Float32Array(meter.fftSize);meter.getFloatTimeDomainData(v);
     let n=0,power=0;
     for(let i=1;i<v.length;i++){if(v[i-1]<=0&&v[i]>0)n++;power+=v[i]*v[i];}
     return power/v.length>.005&&Math.abs(n*meter.context.sampleRate/v.length-(seat?440:730))<55;
    };
    document.addEventListener('load',e=>{
     if(e.target.id!=='relayVideo')return;
     const c=document.createElement('canvas'),g=c.getContext('2d');
     g.drawImage(e.target,0,0,320,240);
     const [r,,b]=g.getImageData(5,5,1,1).data;
     if(seat?r>b+150:b>r+150){
      window.shown++;
      const white=x=>g.getImageData(x,84,1,1).data[1]>200;
      window.receivedMarker=white(60)?0:white(260)?1:-1;
     }
    },true);
    document.addEventListener('DOMContentLoaded',()=>{
     if(!document.getElementById('callStatus'))return;
     new MutationObserver(()=>{
      const t=document.getElementById('callStatus').textContent;
      if(t==='A ligar a chamada…'||t==='A tentar ligar a chamada de novo…')window.dialNotices++;
      if(t.includes('automaticamente'))window.switched++;
      if(t==='Chamada ligada por outra via.'&&document.getElementById('callStatus').getAttribute('aria-live')==='polite')window.connectedNotices++;
      console.log('test:',t);
     })
      .observe(document.getElementById('callStatus'),{childList:true});
    });
   },{seat:i,source:process.env.CAMERA_SOURCE});
  });
  await a.goto(origin,{timeout:90000});
  if(online){
   assert.equal(await a.title(),'Bisca de Nove 5.8 Experimental');
   assert.ok(await a.evaluate(()=>typeof window.biscaCallRelay==='function'));
   console.log('Experimental version with relay available');
  }
  await click(a,'startGame');await click(a,'create');await a.locator('#waiting').waitFor();
  if(online){
   const auth=await a.evaluate(()=>({room:session.room,token:session.token}));
   cleanup=async()=>{
    const result=await a.request.post(origin+'api',{data:{...auth,action:'leave'}});
    assert.ok(result.ok()&&(await result.json()).left);
    console.log('Test room closed');
   };
  }
  await b.goto(origin+'?mesa='+await a.evaluate(()=>session.room));await click(b,'joinButton');
  await both(p=>p.locator('#rollDice').waitFor());
  for(let i=0;i<32&&!await a.locator('#board').isVisible();i++){
   for(const p of pages)if(await p.locator('#rollDice').isVisible()&&await p.locator('#rollDice').isEnabled())await click(p,'rollDice');
   await a.waitForTimeout(800);
  }
  for(const video of (process.env.VOICE_ONLY?[false]:process.env.VIDEO_ONLY?[true]:[true,false])){
   const [caller,callee]=video!==!!process.env.REVERSE?[b,a]:[a,b];
   await both(p=>p.evaluate(()=>{
    window.sent=window.shown=window.played=window.cameras=window.captures=window.switched=0;
    window.directAttempts=window.dialNotices=window.connectedNotices=0;
   }));
   await caller.locator('#autoRelay').waitFor();
   await caller.locator('#autoRelay').setChecked(!manual||video);
   assert.equal(await caller.locator(video?'#callVideo':'#callAudio').getAttribute('aria-describedby'),
    manual&&!video?'relayChoiceOff':'relayChoiceText');
   await click(caller,video?'callVideo':'callAudio');
   await callee.locator('#incomingCall #autoRelay').waitFor();
   await callee.locator('#autoRelay').setChecked(!manual||!video);
   assert.deepEqual(await callee.evaluate(()=>[sent,captures]),[0,0]);
   const accepted=Date.now();
   await callee.getByRole('button',{name:video?'Aceitar videochamada':'Aceitar chamada de voz'}).click();
   if(!video){await click(a,'callMic');await click(b,'callListen');}
   if(video&&pauseCamera)await click(b,'callCam');
   const manualSwitch=async()=>{
    const previous=await both(p=>p.evaluate(()=>sent));
    const via=callee.getByRole('button',{name:'Tentar por outra via'});
    await via.focus();await via.press('Enter');
    const accept=caller.getByRole('button',{name:'Aceitar por outra via'});
    await accept.waitFor();
    await caller.waitForTimeout(1100);
    assert.deepEqual(await both(p=>p.evaluate(()=>sent)),previous);
    await accept.click();
   };
   if(manual){
    await both(p=>p.waitForFunction(()=>!$('tryRelay').hidden&&$('callStatus').textContent.includes('ligação direta'),null,{timeout:42000}));
    for(const p of pages){
     assert.ok(await p.locator('#callBackupListen').isHidden());
     assert.ok(await p.getByRole('button',{name:'Tentar por outra via'}).isEnabled());
     assert.deepEqual(await p.evaluate(()=>[sent,captures,shown,played]),[0,1,0,0]);
    }
    await manualSwitch();
   }
   await both(p=>p.waitForFunction(()=>$('callStatus').textContent==='Chamada ligada por outra via.',null,{timeout:42000}));
   const counts=await both(p=>p.evaluate(()=>[directAttempts,dialNotices]));
   console.log('Accept to relay (ms), direct attempts and connecting notices on each phone:',Date.now()-accepted,counts);
   assert.deepEqual(counts,manual?[[2,2],[2,2]]:[[1,1],[1,1]]);
   assert.deepEqual(await both(p=>p.evaluate(()=>switched)),manual?[0,0]:[1,1]);
   assert.deepEqual(await both(p=>p.evaluate(()=>[pc.connectionState,captures])),[['closed',1],['closed',1]]);
   assert.deepEqual(await both(p=>p.evaluate(()=>connectedNotices)),[1,1]);
   if(!video){
    await a.waitForTimeout(900);
    assert.deepEqual(await both(p=>p.evaluate(()=>[shown,cameras])),[[0,0],[0,0]]);
    assert.equal(await b.evaluate(()=>played),0);
    await click(b,'callListen');await a.waitForTimeout(700);
    assert.equal(await b.evaluate(()=>played),0);
    await click(a,'callMic');
   }
   await both(p=>p.waitForFunction(()=>tone()&&played>=5));
   await both(p=>p.waitForFunction(()=>$('callStatus').getAttribute('aria-live')==='off',null,{timeout:8500}));
   if(video&&process.env.LONG_NOTICE)await a.waitForTimeout(65000);
   for(const p of pages){
    assert.equal(await p.locator('#callStatus').innerText(),'Chamada ligada por outra via.');
    assert.equal(await p.locator('#callStatus').getAttribute('role'),null);
    assert.equal(await p.evaluate(()=>connectedNotices),1);
   }
   await both(p=>p.waitForFunction(()=>tone()));
   console.log('One live confirmation per seat, then readable passive text and two-way audio');
   if(video){
    if(pauseCamera){
     await b.waitForFunction(()=>shown>=6);
     assert.equal(await a.evaluate(()=>shown),0);
     assert.equal(await b.evaluate(()=>$('localVideo').srcObject.getVideoTracks().length),0);
     await click(b,'callCam');
    }
    await both(p=>p.waitForFunction(()=>shown>=6&&!$('relayVideo').hidden&&$('relayVideo').naturalWidth>0));
    // A JPEG arriving seven times per second can still be a frozen first frame.
    // Move the marker *after* the call connects. Require actual motion on the other phone.
    const motion=async(sender,receiver)=>{
     for(const pos of [1,0,1]){
      await sender.evaluate(value=>{window.marker=value;},pos);
      await receiver.waitForFunction(value=>window.receivedMarker===value&&tone(),pos,{timeout:4500});
     }
    };
    await both(p=>p.waitForFunction(()=>window.receivedMarker===0));
    if(process.env.FREEZE_PREVIEW){
     await a.evaluate(()=>{const v=$('localVideo');v.pause();v.play=async()=>{};});
    }
    try{await Promise.all([motion(a,b),motion(b,a)]);}
    finally{
     console.log('Motion check [preview paused, live camera, sent marker, received marker, images, tone]',
      await both(p=>p.evaluate(()=>{const v=$('localVideo');return [v.paused,v.srcObject.getVideoTracks()[0]?.readyState,
       window.marker,window.receivedMarker,shown,tone()];})));
    }
    assert.deepEqual(await both(p=>p.evaluate(()=>captures)),[1,pauseCamera?2:1]);
    await click(b,'callMic');await click(b,'callCam');
    await a.waitForFunction(()=>$('relayVideo').hidden&&!tone());
    const n=await a.evaluate(()=>played);
    await a.waitForTimeout(850);assert.equal(await a.evaluate(()=>played),n);
    await b.waitForFunction(()=>tone()&&!$('relayVideo').hidden);
    await click(b,'callMic');
    await a.waitForFunction(()=>tone());
    console.log('Microphone resumed, remote tone detected');
    await click(b,'callCam');
    await b.waitForTimeout(1200);
    console.log('Camera resumed',await b.evaluate(()=>{
     const v=$('localVideo'),t=v.srcObject.getVideoTracks()[0];
     return [v.paused,v.readyState,v.videoWidth,t?.readyState,t?.enabled,t?.muted,cameras];
    }));
    await a.waitForFunction(()=>tone()&&!$('relayVideo').hidden);
    await a.waitForFunction(()=>window.receivedMarker===0);
    await motion(b,a);
    await click(a,'callListen');await a.waitForFunction(()=>!tone());
    await click(a,'callListen');await a.waitForFunction(()=>tone());
   }else{
    await a.evaluate(()=>{window.offline=true;});
    await both(p=>p.waitForFunction(()=>!$('retryConnection').hidden&&$('callStatus').textContent.includes('falhou')));
    await both(p=>p.getByRole('button',{name:'Tentar por outra via'}).waitFor());
    assert.deepEqual(await both(p=>p.evaluate(()=>[$('callStatus').getAttribute('role'),$('callStatus').getAttribute('aria-live')])),
     [['status','polite'],['status','polite']]);
    await a.evaluate(()=>{window.offline=false;});
    await both(p=>p.evaluate(()=>{window.played=0;}));
    await manualSwitch();
    await both(p=>p.waitForFunction(()=>tone()&&played>=5&&$('callStatus').textContent==='Chamada ligada por outra via.'));
    assert.deepEqual(await both(p=>p.evaluate(()=>[captures,cameras,switched])),Array(2).fill([1,0,manual?0:1]));
    console.log('Manual recovery after interruption, two-way sound, no new capture or automatic loop OK');
   }
   await click(caller,'callEnd');
   await both(p=>p.waitForFunction(()=>!window.biscaCallActive&&!$('relayVideo')&&!$('localVideo').srcObject&&$('tryRelay').hidden));
   assert.deepEqual(await both(p=>p.evaluate(()=>[$('callStatus').getAttribute('role'),$('callStatus').getAttribute('aria-live')])),
    [['status','polite'],['status','polite']]);
   const last=await both(p=>p.evaluate(()=>sent));await a.waitForTimeout(900);
   assert.deepEqual(await both(p=>p.evaluate(()=>sent)),last);
   await both(p=>p.evaluate(()=>{for(const t of inputs){clearInterval(t.tick);t.ctx?.close();}inputs=[];}));
   console.log(video?'Video both ways, remote colours, remote tones, camera and mute OK':'Audio only, preserved mutes, network loss and teardown OK');
  }
  assert.deepEqual(errors,[]);
 }finally{
  try{await cleanup?.();}finally{await Promise.all(browsers.map(b=>b.close()));}
 }
})().catch(err=>{console.error(err);process.exitCode=1;});
