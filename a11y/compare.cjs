'use strict';
// Local fixture only, no code changes to either served application.
// Exercise the same live buttons, confirmation and end of hand in every run.
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
const {join}=require('node:path');
const pw=require('playwright');
const engine=process.env.BROWSER||'chromium',native=process.env.READER;
const mac=native==='voiceOver';
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function start(){
 const server=spawn('python',['-u',join(__dirname,'fixture.py')],{stdio:['ignore','pipe','inherit']});
 const input=createInterface({input:server.stdout});
 const info=await new Promise((ok,fail)=>{
  input.once('line',s=>ok(JSON.parse(s)));server.once('error',fail);
  server.once('exit',()=>fail(Error('Local test server stopped')));
 });
 return {server,origin:'http://127.0.0.1:'+info.port,session:info.session};
}
async function run(){
 const {origin,session,server}=await start();
 const errors=[];
 let browser,reader;
 try{
  browser=await pw[engine].launch({headless:!native});
  const page=await browser.newPage({locale:'pt-PT',reducedMotion:'no-preference'});
  page.setDefaultTimeout(16000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{
   for(const k of ['audio','music','effects','animals','auto-voice','focus-hand'])localStorage.setItem('bisca-'+k,'0');
   localStorage.setItem('bisca-language','pt-PT');
  });
  const focus=()=>page.evaluate(()=>document.activeElement?.id||document.activeElement?.dataset.card||document.activeElement?.tagName);
  const hear=async(label,action,ms=650)=>{
   let said='';
   if(reader){
    const capture=await reader.capture(async()=>{await action();await pause(ms)},{capture:mac?'initial':true});
    said=capture.spokenPhrase||'';
   }else await action();
   console.log('HEARD',label,JSON.stringify(said).slice(0,660),'FOCUS',await focus());
   return said;
  };
  await page.goto(origin);
  if(native){
   reader=require('@guidepup/guidepup')[native];
   await reader.start();
   if(mac)await require('@guidepup/guidepup').macOSActivateId('org.webkit.Playwright');
   await page.bringToFront();await pause(1500);
   await reader.clearSpokenPhraseLog();
  }
  console.log('ENGINE',engine,browser.version(),native||'keyboard only',process.platform);
  await page.locator('#startGame').focus();await page.keyboard.press('Enter');
  await page.locator('#create').waitFor();
  await hear('initial-turn',async()=>{
   await page.evaluate(async auth=>{session=auth;await api('state')},session);
   await page.waitForFunction(()=>$('notice').textContent.includes('tua vez'));
  });
  const disabled=page.locator('#hand button').first(),allowed=page.locator('#hand button[aria-disabled=false]');
  assert.equal(await disabled.getAttribute('aria-label'),'dois de copas, indisponível para jogar agora');
  assert.equal(await allowed.getAttribute('aria-label'),'ás de ouros');
  assert.equal(await page.getByRole('button',{name:/ás de ouros/i}).count(),1);
  await hear('disabled',()=>disabled.focus());
  await hear('tab',()=>page.keyboard.press('Tab'));
  if(await focus()!=='ouros:A')await hear('legal-card',()=>allowed.focus());
  const a=await page.locator('#casinoSurface').ariaSnapshot();
  assert.match(a,/Trunfo: paus[\s\S]*Última carta do adversário: dois de ouros[\s\S]*tua vez[\s\S]*dois de copas[\s\S]*ás de ouros/i);
  assert.doesNotMatch(a,/três de espadas/i);
  await page.evaluate(()=>{
   window.confirmFocus=[];
   $('confirm').addEventListener('focusin',e=>confirmFocus.push(e.target.id));
  });
  for(const mode of ['published','question','button','published-again']){
   // Variants exist only in this page, and are reset before the actual move.
   await page.evaluate(mode=>{
    const d=$('confirm'),b=$('yes');
    window.confirmFocus=[];
    b.toggleAttribute('autofocus',mode==='question'||mode==='button');
    d.setAttribute('aria-labelledby',mode==='question'?'confirmText':'confirmHeading');
    d.removeAttribute('aria-describedby');b.removeAttribute('aria-describedby');
    if(mode==='button')b.setAttribute('aria-describedby','confirmText');
    if(mode.startsWith('published'))d.setAttribute('aria-describedby','confirmText');
   },mode);
   assert.equal(await focus(),'ouros:A');
   const heard=await hear('confirm-'+mode,()=>page.keyboard.press('Enter'),1050);
   assert.equal(await focus(),'yes');
   const f=await page.evaluate(()=>window.confirmFocus);
   console.log('CONFIRM',mode,'questions',(heard.match(/Confirmas jogar ás de ouros/gi)||[]).length,
    'confirm-labels',(heard.match(/Confirmar jogada/gi)||[]).length,'focus events',JSON.stringify(f));
   assert.ok(await page.locator('#confirm').isVisible());
   assert.match(await page.locator('#confirmText').innerText(),/ás de ouros/i);
   assert.equal(await page.getByRole('button',{name:'Confirmar jogada',exact:true}).count(),1);
   if(mode==='published-again')break;
   if(mode==='question'){
    await page.keyboard.press('Tab');
    if(await focus()!=='no')await page.locator('#no').focus();
    await hear('correct-'+mode,()=>page.keyboard.press('Enter'));
   }else await hear('escape-'+mode,()=>page.keyboard.press('Escape'));
   await page.locator('#confirm').waitFor({state:'hidden'});
   assert.equal(await focus(),'ouros:A');
   assert.equal(await page.evaluate(()=>state.phase==='play'&&state.hand.length===2&&!pendingCard),true);
  }
  await hear('play',async()=>{await page.keyboard.press('Enter');await page.waitForFunction(()=>state.phase==='trick')});
  await hear('result',()=>page.locator('#startNextHand').waitFor(),950);
  assert.equal(await focus(),'startNextHand');
  assert.match(await page.locator('#result').innerText(),/Tu 66, adversário 54/);
  await hear('new-hand',async()=>{
   await page.keyboard.press('Enter');
   await page.waitForFunction(()=>state.hand_no===2&&state.phase==='play');
  },1100);
  assert.equal(await page.locator('#hand button').count(),9);
  await hear('first-tab-after-deal',()=>page.keyboard.press('Tab'));
  // Simulate a heading as a focus anchor without adding any controls.
  await hear('heading',()=>page.evaluate(()=>{const h=$('handTitle');h.tabIndex=-1;h.focus({preventScroll:true})}));
  await hear('tab-from-heading',()=>page.keyboard.press('Tab'));
  const handFocus=await page.evaluate(()=>$('hand').contains(document.activeElement));
  console.log('TAB FROM HEADING ENTERS HAND',handFocus);
  assert.deepEqual(errors,[]);
  console.log('COMPLETE: original game, two isolated variants, correction, actual result and next deal');
 }finally{
  try{if(reader)await reader.stop()}finally{server.kill();await browser?.close()}
 }
}
run().catch(e=>{console.error(e);process.exitCode=1});
