'use strict';
// Optional local Chromium integration regression; run with Playwright available.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({...(process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{}),headless:true,args:['--no-sandbox','--allow-loopback-in-peer-connection','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
 const origin='http://127.0.0.1:8000';
 const first=await browser.newContext({permissions:['microphone','camera']}),second=await browser.newContext({permissions:['microphone','camera']});
 const pa=await first.newPage(),pb=await second.newPage();const errors=[];
 for(const p of [pa,pb])p.on('pageerror',e=>{errors.push(e.message);console.log('Page error:',e.message)});
 try{
  for(const p of [pa,pb])await p.addInitScript(()=>{
   const original=AudioContext.prototype.createMediaStreamSource;
   AudioContext.prototype.createMediaStreamSource=function(media){
    const node=original.call(this,media);
    if(media===document.querySelector('#remoteAudio')?.srcObject){
     window.meter=this.createAnalyser();
     node.connect(meter);
    }
    return node;
   };
   window.RTCPeerConnection=class extends RTCPeerConnection{
    constructor(config){super(config);window.testPeer=this;}
   };
  });
  await pa.goto(origin);await pb.goto(origin);
  await pa.locator('#openMenu').click();
  assert.equal(await pa.locator('#language option').count(),10);
  for(const [lang,heading,dir] of [['ja','ゲームを開始','ltr'],['zh-CN','开始游戏','ltr'],['ar','ابدأ اللعب','rtl'],['it','Inizia partita','ltr'],['pl','Rozpocznij grę','ltr'],['pt-PT','Iniciar jogo','ltr']]){
   await pa.locator('#language').selectOption(lang);
   assert.equal(await pa.locator('#startGame').textContent(),heading);
   assert.equal(await pa.locator('html').getAttribute('dir'),dir);
   assert.equal(await pa.locator('#language option').count(),10);
  }
  await pa.locator('#effectsVolume').evaluate(el=>{el.value='35';el.dispatchEvent(new Event('input',{bubbles:true}))});
  await pa.locator('#voiceVolume').evaluate(el=>{el.value='60';el.dispatchEvent(new Event('input',{bubbles:true}))});
  await pa.locator('#closeMenu').click();
  await pa.locator('#startGame').click();await pb.locator('#startGame').click();
  for(const p of [pa,pb]){
   assert.ok(await p.locator('#code').isHidden());
   await p.locator('#manualTitle').click();
   assert.ok(await p.locator('#code').isVisible());
   await p.locator('#manualTitle').click();
   await p.locator('#editProfile summary').click();
  }
  await pa.locator('#profileName').fill('Manuel');await pb.locator('#profileName').fill('Filho');
  const jpg=await pa.evaluate(()=>{const c=document.createElement('canvas');c.width=c.height=64;c.getContext('2d').fillRect(0,0,64,64);return c.toDataURL('image/jpeg').split(',')[1]});
  await pa.locator('#profilePhoto').setInputFiles({name:'avatar.jpg',mimeType:'image/jpeg',buffer:Buffer.from(jpg,'base64')});
  await pa.locator('#profilePreview').waitFor({state:'visible'});
  await pa.locator('#create').click();await pa.locator('#waiting').waitFor();
  const id=await pa.evaluate(()=>session.room);
  assert.ok(await pa.locator('#share').isVisible());
  assert.ok(await pa.locator('#roomCode').isHidden());
  await pa.locator('#gameMenu').click();
  assert.ok((await pa.locator('#roomCode').innerText()).includes(id));
  await pa.keyboard.press('Escape');
  await pb.goto(origin+'/?mesa='+id);
  assert.ok(await pb.locator('#joinButton').isVisible());
  for(const name of ['startGame','create','code','codeLabel','profileSettings','createBot','matchMode']){
   assert.ok(await pb.locator('#'+name).isHidden(),name);
  }
  assert.equal(await pb.evaluate(()=>document.activeElement.id),'joinButton');
  await pb.locator('#joinButton').click();
  await Promise.all([pa.locator('#rollDice').waitFor(),pb.locator('#rollDice').waitFor()]);
  for(let i=0;i<20;i++){
   if(await pa.locator('#board').isVisible())break;
   for(const p of [pa,pb])if(await p.locator('#rollDice').isVisible()&&await p.locator('#rollDice').isEnabled())await p.locator('#rollDice').click();
   await pa.waitForTimeout(1000);
  }
  await Promise.all([pa.locator('#board').waitFor(),pb.locator('#board').waitFor()]);
  for(const p of [pa,pb]){
   assert.match(await p.locator('#notice').textContent(),/tirou [1-6]\. .*tirou [1-6]\. .*ganhou o lançamento e começa a jogar/);
   for(const name of ['startGame','openLanguage','share','roomCode','audio','autoVoice','voice','tableActions','leave','offerBreak','backgroundMusicMenu']){
    assert.ok(await p.locator('#'+name).isHidden(),name);
   }
   assert.equal(await p.locator('#hand button').count(),9);
   await p.locator('#gameMenu').click();
   for(const name of ['audio','autoVoice','voice','tableActions','leave','offerBreak','backgroundMusicMenu','pref-detail']){
    assert.ok(await p.locator('#'+name).isVisible(),name);
   }
   await p.locator('#closeMenu').click();
   assert.equal(await p.evaluate(()=>document.activeElement.id),'gameMenu');
  }
  const report=await pa.evaluate(()=>[[5,3],[2,6],[4,4]].map(d=>diceReport(state,d)));
  assert.deepEqual(report,[
   'Manuel tirou 5. Filho tirou 3. Manuel ganhou o lançamento e começa a jogar.',
   'Manuel tirou 2. Filho tirou 6. Filho ganhou o lançamento e começa a jogar.',
   'Manuel tirou 4. Filho tirou 4. Empate. Novo lançamento.'
  ]);
  console.log('Convite direto, dados e Menu: OK');
  assert.equal(await pa.locator('#casinoOpponentName').textContent(),'Filho');
  await pb.locator('#opponentPhoto').waitFor({state:'visible'});
  assert.equal(await pb.locator('#casinoOpponentName').textContent(),'Manuel');
  // Scores and trump stay readable but scroll away in both layouts.
  async function checkBar(){
   assert.ok(await pa.evaluate(()=>{
    $('tableBar').scrollIntoView({block:'start',behavior:'instant'});
    const top=$('tableBar').getBoundingClientRect();
    const info=[$('score'),$('trump')].every(e=>e.innerText.length&&e.offsetHeight);
    $('casinoSurface').scrollIntoView({block:'start',behavior:'instant'});
    const bottom=$('tableBar').getBoundingClientRect().bottom;
    const reachedEnd=scrollY+innerHeight>=document.documentElement.scrollHeight-1;
    $('tableBar').scrollIntoView({block:'start',behavior:'instant'});
    return info&&top.top>=-1&&top.bottom<=innerHeight&&getComputedStyle($('tableBar')).position==='static'&&(bottom<=0||reachedEnd)&&$('tableBar').getBoundingClientRect().top>=-1;
   }));
  }
  await pa.setViewportSize({width:390,height:780});
  await checkBar();
  await pa.locator('#gameMenu').click();
  await pa.getByRole('button',{name:'Ampliar mesa'}).click();
  assert.ok(await pa.locator('#leave').isHidden());
  assert.ok(await pb.locator('#leave').isHidden());
  for(const width of [320,360,390,430,768,1280]){
   await pa.setViewportSize({width,height:820});
   if(width<=430)await checkBar();
   const issues=await pa.evaluate(()=>{
    const elements=document.querySelectorAll('#callAudio,#callVideo,#gameMenu,#hand button,#score,#trump,#casinoStock');
    return [...elements].filter(e=>{
     const r=e.getBoundingClientRect();
     return r.width===0||r.left<0||r.right>innerWidth+1;
    }).map(e=>e.id||e.dataset.card);
   });
   assert.deepEqual(issues,[],String(width)+'px '+issues);
   assert.ok(await pa.evaluate(()=>{
    const header=document.querySelector('main > header').getBoundingClientRect();
    const [a,v]=['callAudio','callVideo'].map(id=>$(id).getBoundingClientRect());
    return $('settingsMenu').hidden&&a.width>=44&&v.width>=44&&a.right<=v.left&&
     v.right<=header.right&&v.right>=header.right-25&&a.top<header.top+24&&v.top===a.top;
   }),String(width)+'px: atalhos no canto superior direito');
   for(const name of ['Iniciar chamada de voz','Iniciar videochamada'])
    assert.ok(await pa.getByRole('button',{name,exact:true}).isVisible());
  }
  assert.ok(await pa.evaluate(()=>[...$('hand').children].every(c=>
    c.classList.contains('isTrump')===(c.dataset.card.split(':')[0]===state.trump))));
  assert.ok(await pa.locator('#casinoExposed .isTrump').isVisible());
  await pa.locator('#gameMenu').click();
  await pa.getByRole('button',{name:'Boletim de resultados'}).click();
  assert.ok(await pa.locator('#scoreSheet').isVisible());
  assert.match(await pa.locator('#sheetEmpty').innerText(),/Ainda/);
  await pa.locator('#closeSheet').click();
  await pa.waitForFunction(()=>document.activeElement===$('showSheet'));
  await pa.getByRole('button',{name:'Mostrar controlos'}).click();
  assert.ok(await pa.locator('#leave').isHidden());
  console.log('Mesa, controlos, foco do boletim e trunfos de 320 a 1280 px: OK');
  const turn=await pa.evaluate(()=>state.turn===state.seat);
  const current=turn?pa:pb;
  assert.equal(await current.locator('#turn').getAttribute('data-active'),'true');
  await current.locator('#hand button[aria-disabled=false]').first().click();
  await current.locator('#confirm').waitFor({state:'visible'});
  assert.equal(await current.evaluate(()=>state.table.length),0);
  const other=turn?pb:pa;
  assert.equal(await other.evaluate(()=>state.table.length),0);
  await current.locator('#hand .picked').waitFor({state:'attached'});
  await current.locator('#no').click();
  await current.locator('#hand .picked').waitFor({state:'detached'});
  await current.locator('#confirm').waitFor({state:'hidden'});
  assert.equal(await current.evaluate(()=>state.table.length),0);
  await current.locator('#hand button[aria-disabled=false]').first().click();
  // A fast reply can arrive while the opponent's card is still being read.
  await other.evaluate(()=>{
   window.notices=[];
   new MutationObserver(()=>notices.push($('notice').textContent)).observe($('notice'),{childList:true});
   animalQuietUntil=performance.now()+2400;
  });
  await current.locator('#yes').click();
  await current.waitForFunction(()=>state.table.length>0);
  await other.waitForFunction(()=>state.table.length>0);
  await other.locator('#hand button[aria-disabled=false]').first().click();
  await other.locator('#yes').click();
  await other.waitForFunction(()=>state.phase==='trick');
  const stale=await other.evaluate(()=>{
   // Drain the pending notices during collection, before the next valid turn.
   animalQuietUntil=0;
   while(gameQueue.length){clearTimeout(gameTimer);deliverGameAnnouncement();notices.push($('notice').textContent);}
   return notices.slice();
  });
  assert.ok(stale.some(t=>t.includes('O teu adversário jogou')),JSON.stringify(stale));
  assert.ok(!stale.some(t=>t.includes('É a tua vez de jogar')),JSON.stringify(stale));
  await other.waitForFunction(()=>state.phase==='play'&&state.table.length===0);
  const next=await other.evaluate(()=>state.turn===state.seat)?other:current;
  await next.waitForFunction(()=>$('notice').textContent.includes('É a tua vez de jogar'),null,{timeout:22000});
  await first.setOffline(true);
  await pa.waitForTimeout(1400);
  assert.equal(await pb.locator('#peerNotice').textContent(),'');
  await pb.waitForFunction(()=>$('peerNotice').textContent==='Manuel perdeu a ligação.',null,{timeout:23000});
  await first.setOffline(false);
  await pb.waitForFunction(()=>$('peerNotice').textContent==='Manuel voltou à mesa.',null,{timeout:16000});
  console.log('Aviso de ausência e regresso: OK');
  await pa.waitForFunction(()=>!recovering,null,{timeout:10000});
  assert.equal(await pa.evaluate(()=>session.room),id);
  async function checkMedia(video){
   await Promise.all([pa,pb].map(async page=>{
    await page.waitForFunction(()=>$('callStatus').textContent==='Chamada ligada.',null,{timeout:20000});
    await page.waitForFunction(()=>{
     const a=$('remoteAudio'),track=a.srcObject?.getAudioTracks()[0];
     return track?.readyState==='live'&&!track.muted&&!a.paused&&!a.muted&&a.readyState>=2&&a.currentTime>0;
    },null,{timeout:15000});
    // Require decoded sound, even when the browser reports a connected call.
    let stats;
    for(let i=0;i<32;i++){
     stats=await page.evaluate(async()=>{
      const entries=await window.testPeer.getStats();
      const audio=[...entries.values()].find(s=>s.type==='inbound-rtp'&&s.kind==='audio');
      return {packets:audio?.packetsReceived,energy:audio?.totalAudioEnergy};
     });
     if(stats.packets>=20&&stats.energy>0)break;
     await page.waitForTimeout(250);
    }
    assert.ok(stats.packets>=20&&stats.energy>0,JSON.stringify(stats));
    console.log(page===pa?'A':'B',video?'vídeo':'voz',stats);
    if(video)await page.waitForFunction(()=>{
     const v=$('remoteVideo');
     return !v.paused&&v.videoWidth>0&&v.videoHeight>0&&v.currentTime>0;
    },null,{timeout:15000});
   }));
  }
  await pa.locator('#callVideo').click();
  await pb.getByRole('button',{name:'Aceitar videochamada'}).click();
  await checkMedia(true);
  await pa.locator('#callMic').click();assert.equal(await pa.locator('#callMic').getAttribute('aria-pressed'),'true');
  await pa.locator('#callCam').click();await pa.waitForFunction(()=>document.querySelector('#callCam').getAttribute('aria-pressed')==='true',null,{timeout:5000});assert.equal(await pa.evaluate(()=>document.querySelector('#localVideo').srcObject.getVideoTracks().length),0);
  await pa.locator('#callEnd').click();
  await pa.waitForFunction(()=>document.querySelector('#localVideo').srcObject===null);
  await pb.waitForFunction(()=>document.querySelector('#localVideo').srcObject===null);
  await pb.locator('#callAudio').click();
  await pa.getByRole('button',{name:'Aceitar chamada de voz'}).click();
  await checkMedia(false);
  // Recovery on the receiving phone: interruption, then a browser block.
  await pa.evaluate(()=>$('remoteAudio').pause());
  await pa.waitForFunction(()=>!$('remoteAudio').paused,null,{timeout:5000});
  await pa.evaluate(()=>{
   const a=$('remoteAudio');
   a.play=()=>Promise.reject(new DOMException('Gesture required','NotAllowedError'));
   a.pause();
  });
  await pa.locator('#resumeCallSound').waitFor({state:'visible',timeout:5000});
  await pa.evaluate(()=>{delete $('remoteAudio').play;});
  await pa.getByRole('button',{name:'Ativar som da chamada'}).click();
  await pa.locator('#resumeCallSound').waitFor({state:'hidden',timeout:5000});
  await checkMedia(false);
  await pa.locator('#callListen').click();
  assert.ok(await pa.evaluate(()=>$('remoteAudio').muted));
  await pa.locator('#callListen').click();
  await checkMedia(false);
  await pa.getByRole('button',{name:'Recuperar som da chamada'}).click();
  await pa.waitForFunction(()=>{
   if(!window.meter||!$('remoteAudio').paused)return false;
   const samples=new Float32Array(meter.fftSize);meter.getFloatTimeDomainData(samples);
   return samples.some(v=>Math.abs(v)>.001);
  },null,{timeout:6000});
  await pa.locator('#callListen').click();
  await pa.waitForFunction(()=>meter.context.state==='closed'&&$('remoteAudio').muted);
  await pa.locator('#callListen').click();
  await checkMedia(false);
  for(const p of [pa,pb])await p.evaluate(()=>{
   window.endNotices=[];
   new MutationObserver(()=>{if($('callStatus').textContent)endNotices.push($('callStatus').textContent);})
    .observe($('callStatus'),{childList:true});
  });
  await pb.locator('#callEnd').click();
  for(const p of [pa,pb])await p.waitForFunction(()=>!window.biscaCallActive&&!$('remoteAudio').srcObject);
  const lead=await pa.evaluate(()=>state.turn===state.seat)?pa:pb;
  for(const p of [lead,lead===pa?pb:pa]){
   await p.locator('#hand button[aria-disabled=false]').first().click();
   await p.locator('#yes').click();
  }
  await Promise.all([pa,pb].map(p=>p.waitForFunction(()=>state.phase==='trick'&&!$('callStatus').textContent)));
  for(const p of [pa,pb]){
   await p.waitForFunction(()=>state.phase==='play');
   assert.deepEqual(await p.evaluate(()=>endNotices),[p===pa?'Chamada terminada pelo adversário.':'Chamada terminada.']);
   assert.equal(await p.locator('#callStatus').textContent(),'');
  }
  console.log('Som alternativo e aviso único ao terminar e jogar: OK');
  // Exercise Android's incoming output using a real WebRTC track, not a mock track.
  await pa.evaluate(()=>Object.defineProperty(navigator,'userAgent',{configurable:true,value:'Android'}));
  await pb.locator('#callVideo').click();
  await pa.getByRole('button',{name:'Aceitar videochamada'}).click();
  await checkMedia(true);
  await pa.waitForFunction(()=>$('callReception').textContent==='O navegador recebeu som.');
  assert.equal(await pa.locator('#callReception').getAttribute('role'),'status');
  await pa.evaluate(()=>{$('remoteVideo').pause();$('remoteAudio').pause();});
  await pa.waitForFunction(()=>!$('remoteVideo').paused&&!$('remoteAudio').paused&&!$('remoteAudio').muted,null,{timeout:5000});
  console.log('Receção direta, aviso acessível e retoma após pausa ao atender: OK');
  await pa.locator('#repairCallSound').click();
  await pa.waitForFunction(()=>{
   if(!window.meter||meter.context.state!=='running'||$('remoteAudio').paused||!$('remoteAudio').muted)return false;
   const samples=new Float32Array(meter.fftSize);meter.getFloatTimeDomainData(samples);
   return samples.some(v=>Math.abs(v)>.001);
  },null,{timeout:16000});
  await pa.locator('#repairCallSound').click();
  await pa.waitForFunction(()=>meter.context.state==='closed');
  await checkMedia(true);
  await pa.locator('#callEnd').click();
  await pb.waitForFunction(()=>!window.biscaCallActive&&!$('remoteAudio').srcObject);
  await pa.locator('#callAudio').click();
  await pb.getByRole('button',{name:'Aceitar chamada de voz'}).click();
  await checkMedia(false);
  await pa.locator('#callEnd').click();
  await pb.waitForFunction(()=>!window.biscaCallActive&&!$('remoteAudio').srcObject);
  // Exercise an incoming voice-only call with Samsung browser detection.
  await pa.evaluate(()=>Object.defineProperty(navigator,'userAgent',{configurable:true,value:'Android SamsungBrowser/30.0'}));
  await pb.locator('#callAudio').click();
  await pa.getByRole('button',{name:'Aceitar chamada de voz'}).click();
  await checkMedia(false);
  await pa.waitForFunction(()=>$('callReception').textContent==='O navegador recebeu som.',null,{timeout:8000});
  assert.equal(await pa.locator('#remoteAudio').evaluate(a=>a.muted||a.paused),false);
  await pb.locator('#callEnd').click();
  await pa.waitForFunction(()=>!window.biscaCallActive&&!$('callReception').textContent);
  console.log('Voz recebida com deteção de Samsung Internet: OK');
  // Caller starts with an enabled but silent microphone. Replace only the
  // audio sender during the call, then verify signal on both sides.
  await pb.evaluate(()=>{
   Object.defineProperty(navigator,'userAgent',{configurable:true,value:'iPhone Safari'});
   window.getOriginal=navigator.mediaDevices.getUserMedia;
   window.inputs=[];
   navigator.mediaDevices.getUserMedia=async constraints=>{
    const audio=new AudioContext(),output=audio.createMediaStreamDestination(),tone=audio.createOscillator();
    const gain=audio.createGain();gain.gain.value=inputs.length?0.4:0;tone.connect(gain);gain.connect(output);
    tone.start();await audio.resume();inputs.push({audio,track:output.stream.getAudioTracks()[0],constraints});
    return output.stream;
   };
  });
  await pb.locator('#callAudio').click();
  await pa.getByRole('button',{name:'Aceitar chamada de voz'}).click();
  await pa.waitForFunction(()=>$('callReception').textContent.includes('silêncio'),null,{timeout:12000});
  await pb.locator('#checkMic').click();
  await pb.waitForFunction(()=>$('micNotice').textContent.includes('Não foi detetado'),null,{timeout:6000});
  await pb.locator('#restartMic').click();
  await pb.waitForFunction(()=>$('micNotice').textContent==='O microfone captou som.',null,{timeout:6000});
  // Both user gestures should prefer the same format without making
  // any value mandatory. This simulated device uses its own defaults.
  const iosMic={channelCount:{ideal:1},sampleRate:{ideal:48000}};
  assert.deepEqual(await pb.evaluate(()=>inputs.map(x=>x.constraints)),[
   {audio:iosMic,video:false},{audio:iosMic,video:false}
  ]);
  assert.ok(await pb.evaluate(()=>inputs[0].track.readyState==='ended'&&inputs[1].track.enabled&&
   inputs[1].track.readyState==='live'&&testPeer.getSenders().some(x=>x.track===inputs[1].track)));
  await pa.waitForFunction(async()=>[...(await testPeer.getStats()).values()].some(x=>x.type==='inbound-rtp'&&x.kind==='audio'&&x.totalAudioEnergy>.01),null,{timeout:5000});
  await pb.locator('#callMic').click();
  assert.ok(await pb.locator('#restartMic').isDisabled());
  await pb.locator('#callMic').click();
  await pb.evaluate(()=>{navigator.mediaDevices.getUserMedia=async()=>{throw Error('denied');};});
  await pb.locator('#restartMic').click();
  await pb.waitForFunction(()=>$('micNotice').textContent.includes('Não foi possível reiniciar'));
  assert.ok(await pb.evaluate(()=>inputs[1].track.enabled&&inputs[1].track.readyState==='live'));
  await pb.locator('#callEnd').click();
  await pa.waitForFunction(()=>!window.biscaCallActive);
  assert.ok(await pb.evaluate(()=>inputs.every(x=>x.track.readyState==='ended')));
  await pb.evaluate(()=>{
   delete navigator.userAgent;
   navigator.mediaDevices.getUserMedia=window.getOriginal;
   return Promise.all(inputs.map(x=>x.audio.close()));
  });
  console.log('Microfone silencioso, substituição, som recebido, recusa e fim: OK');
  // Check real encoded silence, including residual decoder noise, then a
  // controlled test signal on the same connection after unmuting.
  await pb.evaluate(()=>{
   window.realMedia=navigator.mediaDevices.getUserMedia;
   navigator.mediaDevices.getUserMedia=async()=>{
    const audio=new AudioContext(), output=audio.createMediaStreamDestination(), tone=audio.createOscillator();
    tone.connect(output);tone.start();await audio.resume();window.testAudio=audio;
    return output.stream;
   };
  });
  await pb.locator('#callAudio').click();
  await pb.locator('#callMic').click();
  await pa.getByRole('button',{name:'Aceitar chamada de voz'}).click();
  await pa.waitForFunction(()=>$('callReception').textContent.length,null,{timeout:16000});
  console.log('Caller muted:',await pa.locator('#callReception').textContent());
  assert.equal(await pa.locator('#callReception').textContent(),'Chegaram dados de áudio, mas só houve silêncio.');
  await pb.locator('#callMic').click();
  await pa.locator('#repairCallSound').click();
  await pa.waitForFunction(()=>$('callReception').textContent==='O navegador recebeu som.',null,{timeout:10000});
  await pa.waitForFunction(()=>{
   const samples=new Float32Array(meter.fftSize);meter.getFloatTimeDomainData(samples);
   return samples.some(v=>Math.abs(v)>.01);
  },null,{timeout:5000});
  await pb.evaluate(()=>{navigator.mediaDevices.getUserMedia=window.realMedia;return testAudio.close();});
  console.log('Caller unmuted + recovery: OK');
  await pa.locator('#callEnd').click();
  await pb.waitForFunction(()=>!window.biscaCallActive);
  // Simulate a silent Web Audio path while real RTP keeps delivering sound.
  await pa.evaluate(()=>{
   const a=$('remoteAudio');
   a.play=function(){
    if(this.srcObject&&!this.muted){
     delete this.play;
     return Promise.reject(new DOMException('Gesture required','NotAllowedError'));
    }
    return HTMLMediaElement.prototype.play.call(this);
   };
   const create=AudioContext.prototype.createMediaStreamSource;
   AudioContext.prototype.createMediaStreamSource=function(media){
    if(media===$('remoteAudio').srcObject)return this.createGain();
    return create.call(this,media);
   };
  });
  await pb.locator('#callAudio').click();
  await pa.getByRole('button',{name:'Aceitar chamada de voz'}).click();
  await pa.waitForFunction(()=>$('remoteAudio').muted&&!!$('remoteAudio').srcObject);
  await checkMedia(false);
  console.log('Recuperação automática com receção de som e saída muda: OK');
  await pb.locator('#callEnd').click();
  await pa.waitForFunction(()=>!window.biscaCallActive&&!$('remoteAudio').srcObject);
  await pa.reload();await pa.locator('#board').waitFor();
  assert.equal(await pa.evaluate(()=>localStorage.getItem('bisca-effects-volume')),'35');
  assert.equal(await pa.evaluate(()=>localStorage.getItem('bisca-voice-volume')),'60');
  assert.equal(await pa.evaluate(()=>session.room),id);
  assert.deepEqual(errors,[]);
  console.log('Chromium: idiomas, perfil/foto, volumes, recuperação, chamada áudio/vídeo, microfone e câmara: OK.');
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});

