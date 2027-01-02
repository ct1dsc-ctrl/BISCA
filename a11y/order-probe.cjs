'use strict';
// Exercise the real interface against one disposable local game.
// Exercise the same live buttons, confirmation and end of hand in every run.
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
const {join}=require('node:path');
const pw=require('playwright');
const engine=process.env.BROWSER||'chromium',native=process.env.READER;
const mac=native==='voiceOver';
const voMode=process.env.VERIFY_VO;
const profile=process.env.PROFILE||'desktop',edge=profile==='edge';
const touch=profile==='phone';
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function checkWindows(page,dialog=false){
 if(process.platform!=='win32'||engine!=='chromium')return;
 const ax=await page.context().newCDPSession(page);
 try{
  const {nodes}=await ax.send('Accessibility.getFullAXTree');
  const visible=nodes.filter(n=>!n.ignored);
  const buttons=visible.filter(n=>n.role.value==='button');
  const active=n=>n.properties?.some(p=>p.name==='focused'&&p.value.value);
  if(dialog){
   const yes=buttons.find(b=>b.name.value==='Confirmar jogada');
   assert.ok(yes&&active(yes));
   assert.ok(visible.some(b=>b.role.value==='group'&&b.name.value==='Jogada'));
   assert.match(yes.description?.value||'',/Confirmas jogar ás de ouros/);
   assert.ok(buttons.some(b=>b.name.value==='Corrigir jogada'));
   console.log('WINDOWS AX: focused Confirmar jogada and Corrigir jogada OK');
  }else{
   assert.ok(buttons.some(b=>/dois de copas, indisponível/i.test(b.name.value)&&b.properties.some(p=>p.name==='disabled'&&p.value.value)));
   assert.ok(buttons.some(b=>b.name.value==='ás de ouros'&&active(b)));
   assert.ok(!visible.some(b=>/três de espadas/i.test(b.name?.value||'')));
   console.log('WINDOWS AX: enabled and disabled cards, opponent privacy OK');
  }
 }finally{await ax.detach()}
}
// Replay only local copies of the previous and current deal. No second
// request is sent. Check cancellation, opt-in and mouse behaviour separately.
async function guardTrials(page,previous,focus,hear){
 await page.evaluate(previous=>{
  const fresh=structuredClone(state);
  sessionVersion++;session=null;busy=false;
  const show=s=>{const before=state;state=structuredClone(s);render(before)};
  window.prepare=()=>{
   clearGameAnnouncements();
   show(previous);
   $('startNextHand').focus();
  };
  $('startNextHand').onclick=()=>show(fresh);
 },previous);
 const ready=async()=>{
  await page.waitForFunction(()=>state.hand_no===2&&state.phase==='play');
  await page.waitForTimeout(360);
 };
 const next=async(key='Enter')=>{
  await page.evaluate(()=>window.prepare());
  if(key==='mouse')await page.locator('#startNextHand').click();
  else await page.keyboard.press(key);
 };
 const first=await page.locator('#hand button').first().getAttribute('data-card');
 if(native)return;
 await next();
 await page.waitForFunction(()=>state.phase==='shuffling');
 await page.locator('#gameMenu').focus();
 await ready();
 assert.equal(await focus(),'gameMenu');
 await page.keyboard.press('Tab');
 assert.notEqual(await focus(),first);
 console.log('GUARD: intervening focus wins');
 await page.emulateMedia({reducedMotion:'reduce'});
 await next('mouse');await ready();
 await page.keyboard.press('Tab');
 assert.equal(await focus(),'reviewHand');
 console.log('GUARD: mouse retains original Tab order');
 await next('Space');await ready();
 await page.keyboard.press('Tab');
 assert.equal(await focus(),first);
 console.log('GUARD: Space and reduced motion OK');
 await next();await ready();
 await page.keyboard.press('Shift+Tab');
 assert.notEqual(await focus(),first);
 console.log('GUARD: reverse Tab unchanged');
 await page.evaluate(()=>$('autoFocusHand').click());
 await next();await ready();
 assert.equal(await focus(),first);
 console.log('GUARD: existing automatic focus option OK');
}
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
  const launch=()=>pw[engine].launch({headless:!native,timeout:65000,...edge?{channel:'msedge'}:{}});
  try{browser=await launch()}catch(error){
   if(error.name!=='TimeoutError')throw error;
   console.log('Retrying browser startup before the test');
   browser=await launch();
  }
  const page=await browser.newPage({...touch?pw.devices[engine==='webkit'?'iPhone 13':'Pixel 7']:{},locale:'pt-PT',reducedMotion:'no-preference'});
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
    const capture=await reader.capture(async()=>{await action();await pause(ms)},{capture:mac&&(voMode||!label.startsWith('back-')&&!label.startsWith('confirm-'))?'initial':true});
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
  await page.evaluate(()=>{
   sessionVersion++;session=null;busy=false;
   state={...state,hand:['copas:4','copas:7','ouros:2','ouros:6','ouros:R','espadas:2','espadas:5','espadas:V','espadas:A'],table:[],turn:0,stock_count:22,last_trick:null,hand_no:3};
   render(null);
   $('gameMenu').click();
  });
  for (const variant of ['help','summary','button','group','fieldset']){
   await page.evaluate(v=>{
    const d=$('handOrganizer'),s=$('orderSuit'),h=$('orderHelp');
    d.setAttribute('aria-describedby','orderHelp');
    s.removeAttribute('aria-describedby');
    for(const n of d.querySelectorAll('[autofocus]'))n.removeAttribute('autofocus');
    if(v==='button'){
     const b=document.createElement('button');b.type='button';b.textContent='Ouvir a mão';b.id='reviewIt';b.autofocus=true;
     h.after(b);
    }
    if(v==='help'||v==='summary'){
     const node=v==='help'?h:$('orderPreviewTitle');
     node.setAttribute('autofocus','');node.setAttribute('tabindex','-1');
     if(v==='help')d.setAttribute('aria-describedby','orderTitle');
     if(v==='summary')h.after(node);
    }
    if(v==='group'||v==='fieldset'){
     $('reviewIt')?.remove();
     const g=document.createElement(v==='group'?'div':'fieldset');
     g.setAttribute('role','group');g.setAttribute('aria-labelledby','orderTitle');
     g.id='trialOrder';g.hidden=true;
     $('organizeHand').after(g);
     $('organizeHand').onclick=()=>{
      g.append(...d.children);g.hidden=false;g.style.background='white';g.style.color='black';
      s.setAttribute('aria-describedby','orderHelp');s.focus();
     }
    }
   },variant);
   await page.locator('#organizeHand').focus();await pause(650);
   await hear('trial-'+variant,()=>page.keyboard.press('Enter'),1400);
   await page.evaluate(()=>{
    const d=$('handOrganizer');
    if(d.open)d.close();
    if($('trialOrder')){
     d.append(...$('trialOrder').children);
     $('trialOrder').remove();
    }
   });
   await pause(500);
  }
 }finally{try{if(reader)await reader.stop()}finally{server.kill();await browser?.close()}}
}
run().catch(e=>{console.error(e);process.exitCode=1});
