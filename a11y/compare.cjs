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
const profile=process.env.PROFILE||'desktop',edge=profile==='edge';
const touch=profile==='phone';
const pause=ms=>new Promise(r=>setTimeout(r,ms));
// Only a physical keyboard start may anchor the new hand. Tab is native.
function keyboardTrial(){
 let pending=null;
 window.trace=[];
 const out=(...values)=>window.trace.push(values);
 const clear=ev=>{if(pending)out('cancel',ev?.type||ev,ev?.target?.id);pending=null};
 const blocked=()=>document.hidden||!$('settingsMenu').hidden||!$('leavePanel').hidden||
   !$('incomingCall').hidden||document.querySelector('dialog[open]')||$('game').hidden;
 const same=(p,s)=>s&&p.version===sessionVersion&&s.id===p.table&&s.match_id===p.match&&s.seat===p.seat;
 for(const name of ['pointerdown','touchstart','focusin','visibilitychange','bisca:return-home'])
  document.addEventListener(name,clear,true);
 window.addEventListener('blur',clear);
 document.addEventListener('keydown',e=>{
  if(['Control','Alt','Shift','Meta'].includes(e.key))return;
  clear(e);
  if(e.target!==$('startNextHand'))return;
  out('start',e.key,!!blocked(),e.defaultPrevented);
  if(e.ctrlKey||e.altKey||e.metaKey||e.shiftKey||e.isComposing||e.defaultPrevented||e.repeat||blocked())return;
  if((e.key==='Enter'||e.key===' ')&&state?.phase==='hand_end'&&!state.paused&&!e.target.disabled)
   pending={version:sessionVersion,table:state.id,match:state.match_id,seat:state.seat,
            hand:state.hand_no+1,expires:performance.now()+12000};
 },true);
 document.addEventListener('bisca:state',ev=>{
  const p=pending;if(!p)return;
  const {current:s,previous}=ev.detail;
  if(!same(p,s)||s.paused||blocked()||performance.now()>=p.expires)return clear('state');
  if(s.hand_no===p.hand-1&&s.phase==='hand_end')return;
  if(s.hand_no!==p.hand||s.phase!=='play'||$('autoFocusHand').checked)return clear('auto');
  if(!same(p,previous)||previous.hand_no!==p.hand-1||!['shuffling','hand_end'].includes(previous.phase))return clear('other');
  queueMicrotask(()=>{
   if(p!==pending)return;
   pending=null;
   if(!same(p,state)||state.paused||blocked()||state.event!==s.event||state.phase!=='play'||
      state.hand_no!==p.hand||$('autoFocusHand').checked||!$('hand').children.length)return;
   const focused=document.activeElement;
   if(focused!==document.body&&focused!==$('startNextHand'))return;
   const title=$(window.trialAnchor||'handTitle');
   title.tabIndex=-1;title.focus({preventScroll:true});
   out('anchor',document.activeElement?.id);
  });
 });
}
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
   assert.ok(visible.some(b=>/dialog$/.test(b.role.value)));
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
 if(native){
  await page.evaluate(()=>{window.trialAnchor='handTurn';window.trace=[];window.prepare()});
  await page.waitForTimeout(1200);
  await hear('turn-anchor',async()=>{await page.keyboard.press('Enter');await ready()},1500);
  console.log('TRACE turn',JSON.stringify(await page.evaluate(()=>window.trace)));
  await hear('turn-tab',()=>page.keyboard.press('Tab'));
  assert.equal(await focus(),first);
  return;
 }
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
  browser=await pw[engine].launch({headless:!native,...edge?{channel:'msedge'}:{}});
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
    const capture=await reader.capture(async()=>{await action();await pause(ms)},{capture:mac?'initial':true});
    said=capture.spokenPhrase||'';
   }else await action();
   console.log('HEARD',label,JSON.stringify(said).slice(0,660),'FOCUS',await focus());
   return said;
  };
  await page.goto(origin);
  await page.evaluate(keyboardTrial);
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
  await checkWindows(page);
  await page.evaluate(()=>{
   window.origHeading=$('confirmHeading');window.origText=$('confirmText');
   window.confirmFocus=[];
   $('confirm').addEventListener('focusin',e=>confirmFocus.push(e.target.id));
  });
  for(const mode of (touch?['published-again']:['published','compact','compact-alert','compact-name','published-again'])){
   // Variants exist only in this page, and are reset before the actual move.
   await page.evaluate(mode=>{
    const d=$('confirm'),b=$('yes');
    window.confirmFocus=[];
    for(const attr of ['aria-labelledby','aria-label','aria-describedby','role','aria-modal'])d.removeAttribute(attr);
    b.removeAttribute('aria-describedby');b.removeAttribute('autofocus');
    if($('confirmText')!==window.origText)$('confirmText').replaceWith(window.origHeading,window.origText);
    if(mode.startsWith('published')){
     d.setAttribute('aria-labelledby','confirmHeading');d.setAttribute('aria-describedby','confirmText');
    }else{
     // Use just one visible question instead of a heading and a paragraph.
     const q=document.createElement('h2');q.id='confirmText';
     window.origHeading.remove();window.origText.replaceWith(q);
     b.setAttribute('autofocus','');
     if(mode!=='compact'){d.setAttribute('role','alertdialog');d.setAttribute('aria-modal','true')}
     if(mode==='compact-name')d.setAttribute('aria-labelledby','confirmText');
     else{
      d.setAttribute('aria-label','Jogada');
      b.setAttribute('aria-describedby','confirmText');
     }
    }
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
   if(mode==='published-again'){await checkWindows(page,true);break}
   if(mode==='compact'||mode==='compact-alert'){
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
  const previous=await page.evaluate(()=>{window.trace=[];return structuredClone(state)});
  await hear('new-hand',async()=>{
   if(touch)await page.locator('#startNextHand').tap();
   else await page.keyboard.press(engine==='firefox'?'Space':'Enter');
   await page.waitForFunction(()=>state.hand_no===2&&state.phase==='play');
  },1900);
  console.log('TRACE',JSON.stringify(await page.evaluate(()=>window.trace)));
  assert.equal(await page.locator('#hand button').count(),9);
  const first=await page.locator('#hand button').first().getAttribute('data-card');
  assert.equal(await page.evaluate(()=>$('hand').contains(document.activeElement)),false);
  if(touch){
   assert.equal(await page.getByRole('button',{name:await page.locator('#hand button').first().getAttribute('aria-label'),exact:true}).count(),1);
   await page.locator('#hand button').first().tap();
   await page.locator('#confirm').waitFor();
   assert.equal(await page.locator('#confirm').getAttribute('aria-describedby'),'confirmText');
   await page.locator('#no').tap();
   assert.equal(await page.evaluate(()=>!pendingCard&&state.hand.length===9),true);
   console.log('TOUCH: no focus jump, original dialog, tap and correct OK');
  }else{
   await hear('first-tab-after-deal',()=>page.keyboard.press('Tab'));
   assert.equal(await focus(),first);
   await hear('second-tab',()=>page.keyboard.press('Tab'));
   assert.equal(await focus(),await page.locator('#hand button').nth(1).getAttribute('data-card'));
   console.log('KEYBOARD: first and second cards in order OK');
   await guardTrials(page,previous,focus,hear);
  }
  assert.deepEqual(errors,[]);
  console.log('COMPLETE: isolated copy, actual result and next deal');
 }finally{
  try{if(reader)await reader.stop()}finally{server.kill();await browser?.close()}
 }
}
run().catch(e=>{console.error(e);process.exitCode=1});
