'use strict';
// Optional local Chromium integration regression; run with Playwright available.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({...(process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{}),headless:true,args:['--no-sandbox','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--autoplay-policy=no-user-gesture-required']});
 const origin='http://127.0.0.1:8000';
 const first=await browser.newContext({permissions:['microphone','camera']}),second=await browser.newContext({permissions:['microphone','camera']});
 const pa=await first.newPage(),pb=await second.newPage();const errors=[];
 for(const p of [pa,pb])p.on('pageerror',e=>{errors.push(e.message);console.log('Page error:',e.message)});
 try{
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
  await pa.locator('#profileName').fill('Manuel');await pb.locator('#profileName').fill('Filho');
  const jpg=await pa.evaluate(()=>{const c=document.createElement('canvas');c.width=c.height=64;c.getContext('2d').fillRect(0,0,64,64);return c.toDataURL('image/jpeg').split(',')[1]});
  await pa.locator('#profilePhoto').setInputFiles({name:'avatar.jpg',mimeType:'image/jpeg',buffer:Buffer.from(jpg,'base64')});
  await pa.locator('#profilePreview').waitFor({state:'visible'});
  await pa.locator('#create').click();await pa.locator('#waiting').waitFor();
  const id=await pa.evaluate(()=>session.room);
  await pb.locator('#code').fill(id);await pb.locator('#joinForm button').click();
  await Promise.all([pa.locator('#rollDice').waitFor(),pb.locator('#rollDice').waitFor()]);
  for(let i=0;i<20;i++){
   if(await pa.locator('#board').isVisible())break;
   for(const p of [pa,pb])if(await p.locator('#rollDice').isVisible()&&await p.locator('#rollDice').isEnabled())await p.locator('#rollDice').click();
   await pa.waitForTimeout(1000);
  }
  await Promise.all([pa.locator('#board').waitFor(),pb.locator('#board').waitFor()]);
  assert.equal(await pa.locator('#casinoOpponentName').textContent(),'Filho');
  await pb.locator('#opponentPhoto').waitFor({state:'visible'});
  assert.equal(await pb.locator('#casinoOpponentName').textContent(),'Manuel');
  const turn=await pa.evaluate(()=>state.turn===state.seat);
  const current=turn?pa:pb;
  assert.equal(await current.locator('#turn').getAttribute('data-active'),'true');
  await current.locator('#hand button[aria-disabled=false]').first().click();
  await current.locator('#confirm').waitFor({state:'visible'});
  assert.equal(await current.evaluate(()=>state.table.length),0);
  const other=turn?pb:pa;
  assert.equal(await other.evaluate(()=>state.table.length),0);
  await current.locator('#no').click();
  await current.locator('#confirm').waitFor({state:'hidden'});
  assert.equal(await current.evaluate(()=>state.table.length),0);
  await current.locator('#hand button[aria-disabled=false]').first().click();
  await current.locator('#yes').click();
  await current.waitForFunction(()=>state.table.length>0);
  await other.waitForFunction(()=>state.table.length>0);
  await first.setOffline(true);
  await pa.waitForTimeout(1400);
  await first.setOffline(false);
  await pa.waitForFunction(()=>!recovering,null,{timeout:10000});
  assert.equal(await pa.evaluate(()=>session.room),id);
  await pa.locator('#callVideo').click();
  await pb.waitForFunction(()=>document.querySelector('#callStatus').textContent.includes('quer iniciar'),null,{timeout:10000});
  await pb.locator('#callVideo').click();
  await Promise.all([pa.waitForFunction(()=>document.querySelector('#callStatus').textContent==='Chamada ligada.',null,{timeout:20000}),pb.waitForFunction(()=>document.querySelector('#callStatus').textContent==='Chamada ligada.',null,{timeout:20000})]);
  for(const page of [pa,pb]){
   await page.waitForFunction(()=>document.querySelector('#remoteAudio').srcObject?.getAudioTracks().some(t=>t.readyState==='live'),null,{timeout:15000});
   await page.waitForFunction(()=>document.querySelector('#remoteVideo').srcObject?.getVideoTracks().some(t=>t.readyState==='live'),null,{timeout:15000});
  }
  await pa.locator('#callMic').click();assert.equal(await pa.locator('#callMic').getAttribute('aria-pressed'),'true');
  await pa.locator('#callCam').click();await pa.waitForFunction(()=>document.querySelector('#callCam').getAttribute('aria-pressed')==='true',null,{timeout:5000});assert.equal(await pa.evaluate(()=>document.querySelector('#localVideo').srcObject.getVideoTracks().length),0);
  await pa.locator('#callEnd').click();
  await pa.waitForFunction(()=>document.querySelector('#localVideo').srcObject===null);
  await pb.waitForFunction(()=>document.querySelector('#localVideo').srcObject===null);
  await pb.locator('#callAudio').click();
  await pa.waitForFunction(()=>document.querySelector('#callStatus').textContent.includes('quer iniciar'),null,{timeout:10000});
  await pa.locator('#callAudio').click();
  for(const page of [pa,pb]){
   await page.waitForFunction(()=>document.querySelector('#callStatus').textContent==='Chamada ligada.',null,{timeout:20000});
   await page.waitForFunction(()=>{const a=document.querySelector('#remoteAudio');return !a.paused&&!a.muted&&a.srcObject?.getAudioTracks().some(t=>t.readyState==='live'&&!t.muted);},null,{timeout:15000});
  }
  await pb.locator('#callEnd').click();
  await pa.waitForFunction(()=>document.querySelector('#localVideo').srcObject===null);
  await pa.reload();await pa.locator('#board').waitFor();
  assert.equal(await pa.evaluate(()=>localStorage.getItem('bisca-effects-volume')),'35');
  assert.equal(await pa.evaluate(()=>localStorage.getItem('bisca-voice-volume')),'60');
  assert.equal(await pa.evaluate(()=>session.room),id);
  assert.deepEqual(errors,[]);
  console.log('Chromium: idiomas, perfil/foto, volumes, recuperação, chamada áudio/vídeo, microfone e câmara: OK.');
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});

