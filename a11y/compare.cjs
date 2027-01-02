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
    const firstTab=mac&&label==='first-tab-after-deal';
    const capture=await reader.capture(async()=>{await action();await pause(firstTab?1600:ms)},{capture:mac&&!firstTab&&(voMode||!label.startsWith('back-')&&!label.startsWith('confirm-'))?'initial':true});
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
  await checkWindows(page);
  const failures=[];
  const fail=(label,reading)=>failures.push(label+': '+reading);
  await page.evaluate(()=>{
   window.entered=[];
   window.activity=[];
   for (const type of ['pointermove','pointerdown','pointerup','mousedown','keydown','click']){
    document.addEventListener(type,e=>{
     const node=e.target.closest('button');
     if(node?.dataset.card||node?.id==='startNextHand')
      activity.push([type,node.dataset.card||node.id,e.pointerType,e.detail,e.buttons,e.isTrusted,node.matches(':focus-visible'),node.matches(':hover'),e.pointerId,e.movementX,e.movementY,e.clientX,e.clientY,e.timeStamp]);
    },true);
   }
   document.addEventListener('focusin',e=>{if(e.target.id==='yes')window.entered.push(e.target.id)});
  });
  if(!native&&!touch){
   await allowed.click();
   console.log('MOUSE',JSON.stringify(await page.evaluate(()=>window.activity.slice(-5))));
   assert.ok(await page.locator('#confirm').isVisible());
   assert.equal(await page.locator('#yes').getAttribute('aria-describedby'),null);
   await page.locator('#no').click();
   await page.mouse.move(2,2);
   await allowed.focus();
   // Regression from a real NVDA/Chromium trace. No native keydown.
   await allowed.evaluate(button=>{
    const params={bubbles:true,button:0,buttons:1,pointerType:'mouse'};
    button.dispatchEvent(new PointerEvent('pointerdown',params));
    button.dispatchEvent(new MouseEvent('mousedown',params));
    button.dispatchEvent(new PointerEvent('pointerup',{...params,buttons:0}));
    button.dispatchEvent(new MouseEvent('mouseup',{...params,buttons:0}));
    button.dispatchEvent(new PointerEvent('click',{...params,detail:1}));
   });
   assert.equal(await focus(),'yes');
   assert.ok(await page.locator('#keyboardPlay').isVisible());
   await page.keyboard.press('Escape');
   assert.equal(await focus(),'ouros:A');
   // Firefox also synthesises mousedown, with detail 1 but buttons 0.
   await allowed.evaluate(button=>{
    for(const type of ['mousedown','mouseup','click']){
     button.dispatchEvent(new MouseEvent(type,{bubbles:true,detail:1,buttons:0}));
    }
   });
   assert.equal(await focus(),'yes');
   assert.ok(await page.locator('#keyboardPlay').isVisible());
   await page.keyboard.press('Escape');
   assert.equal(await focus(),'ouros:A');
   await allowed.hover();
   await page.keyboard.press('Shift+Tab');
   await page.keyboard.press('Tab');
   assert.equal(await focus(),'ouros:A');
   await allowed.evaluate(button=>{
    const params={bubbles:true,button:0,buttons:1,detail:1,pointerType:'mouse'};
    button.dispatchEvent(new PointerEvent('pointerdown',params));
    button.dispatchEvent(new MouseEvent('mousedown',params));
    button.dispatchEvent(new PointerEvent('pointerup',{...params,buttons:0}));
    button.dispatchEvent(new MouseEvent('mouseup',{...params,buttons:0}));
    button.dispatchEvent(new PointerEvent('click',{...params,buttons:0}));
   });
   assert.equal(await focus(),'yes');
   assert.ok(await page.locator('#keyboardPlay').isVisible());
   await page.keyboard.press('Escape');
   assert.equal(await focus(),'ouros:A');
   console.log('GUARD: reader-generated pointer events use accessible confirmation');
   await page.keyboard.press('Enter');
   await page.locator('#gameMenu').focus();
   assert.equal(await focus(),'gameMenu');
   assert.equal(await page.evaluate(()=>!pendingCard&&!$('keyboardPlay')),true);
   // Move to the incoming call controls without making a real call.
   await allowed.focus();
   await page.keyboard.press('Enter');
   const incoming=await page.evaluate(()=>{
    const panel=$('incomingCall'),answer=panel.querySelector('button');
    panel.hidden=false;
    answer.focus();
    const ok=document.activeElement===answer&&!pendingCard&&!$('keyboardPlay')&&state.hand.length===2;
    panel.hidden=true;
    return ok;
   });
   assert.ok(incoming,'An incoming call can interrupt a pending choice safely');
   await allowed.focus();
   await page.keyboard.press('Enter');
   await page.evaluate(()=>{
    $('no').focus();$('no').click();
    $('gameMenu').focus();
   });
   await page.waitForTimeout(240);
   assert.equal(await focus(),'gameMenu');
   assert.equal(await allowed.getAttribute('aria-describedby'),null);
   assert.ok(await page.evaluate(()=>!pendingCard&&!$('keyboardPlay')&&state.hand.length===2));
   console.log('GUARD: an intervening action cancels the delayed focus return');
   await allowed.focus();
   await page.evaluate(()=>parseVoice('jogar ás de ouros'));
   assert.ok(await page.locator('#confirm').isVisible());
   assert.equal(await page.locator('#yes').getAttribute('aria-describedby'),null);
   await page.evaluate(()=>parseVoice('não'));
   assert.ok(await page.evaluate(()=>!pendingCard&&!$('confirm').open&&state.hand.length===2));
   console.log('GUARD: incoming controls and cancellation of spoken choice OK');
   await allowed.focus();
   await page.keyboard.press('Enter');
   await page.keyboard.press('Tab');await page.keyboard.press('Tab');
   assert.equal(await focus(),'voiceConfirm');
   await page.keyboard.press('Shift+Tab');
   assert.equal(await focus(),'no');
   await page.keyboard.press('Escape');
   assert.equal(await focus(),'ouros:A');
   console.log('GUARD: pointer dialog, outside focus, voice button and Shift+Tab OK');
  }
  // Repeat the full correction with the same card to catch stale descriptions.
  const corrections=native==='nvda'&&engine==='firefox'?3:1;
  for(const action of (touch?['play']:['escape',...Array(corrections).fill('correct'),'play'])){
   await page.evaluate(()=>{window.entered=[]});
   assert.equal(await focus(),'ouros:A');
   let spoken;
   if(voMode==='command'&&action==='correct'){
    if(mac)await reader.act({capture:'initial'});
    else await reader.press('Enter',{capture:true});
    await pause(800);
    spoken=await reader.lastSpokenPhrase();
    console.log('HEARD reader activation',JSON.stringify(spoken),'FOCUS',await focus());
    console.log('INTERACTION',JSON.stringify(await page.evaluate(()=>window.activity)));
   }else spoken=await hear('confirm-'+action,()=>page.keyboard.press(action==='correct'?'Space':'Enter'),1350);
   assert.equal(await focus(),'yes');
   assert.equal(await allowed.getAttribute('aria-describedby'),null);
   assert.equal(await allowed.getAttribute('aria-label'),'ás de ouros');
   const events=await page.evaluate(()=>window.entered);
   assert.deepEqual(events,['yes']);
   assert.equal(await page.getByRole('button',{name:'Confirmar jogada',exact:true}).count(),1);
   assert.match(await page.locator('#confirmText').innerText(),/ás de ouros/i);
   assert.ok(await allowed.evaluate(e=>e.classList.contains('picked')));
   if(touch){
    assert.ok(await page.locator('#confirm').isVisible());
   }else{
    assert.ok(await page.locator('#keyboardPlay').isVisible());
    assert.equal(await page.locator('#yes').getAttribute('aria-describedby'),'confirmText');
    const questions=(spoken.match(/Confirmas jogar ás de ouros/gi)||[]).length;
    const labels=(spoken.match(/Confirmar jogada/gi)||[]).length;
    if(native){
     console.log('CHECK',action,'questions',questions,'button names',labels,'focus',events.length);
     if(questions!==1||labels!==1)fail(action,spoken);
    }
    await checkWindows(page,true);
   }
   if(action==='play')break;
   if(action==='correct'){
    await hear('tab-correct',()=>page.keyboard.press('Tab'));
    assert.equal(await focus(),'no');
   }
   const back=await hear('back-'+action,async()=>{
    await page.keyboard.press(action==='escape'?'Escape':'Enter');
    await page.waitForFunction(()=>document.activeElement?.dataset.card==='ouros:A',{},{timeout:2000});
   },1250);
   if(native&&!/ás de ouros/i.test(back))fail('return to card '+action,back);
   assert.equal(await allowed.getAttribute('aria-describedby'),action==='correct'?'correctionReason':null);
   assert.equal(await allowed.getAttribute('aria-label'),'ás de ouros');
   if(action==='correct'&&native){
    console.log('CORRECTION: card',/ás de ouros/i.test(back),'notice',/Jogada cancelada/i.test(back));
    if(!/ás de ouros.*jogada cancelada/is.test(back)||(back.match(/jogada cancelada/gi)||[]).length!==1)fail('card then notice',back);
   }
   assert.equal(await focus(),'ouros:A');
   assert.equal(await page.evaluate(()=>state.phase==='play'&&state.hand.length===2&&!pendingCard&&!$('keyboardPlay')&&!$('confirm').open),true);
   assert.equal(await allowed.evaluate(e=>e.classList.contains('picked')),false);
  }
  await hear('play',async()=>{
   if(touch)await page.locator('#yes').tap();
   else await page.keyboard.press('Enter');
   await page.waitForFunction(()=>state.phase==='trick');
  });
  const resultSpeech=await hear('result',()=>page.locator('#startNextHand').waitFor(),950);
  if(native&&(!/Iniciar novo jogo/i.test(resultSpeech)||!/Tu 66, adversário 54/i.test(resultSpeech)))fail('result',resultSpeech);
  assert.equal(await focus(),'startNextHand');
  assert.match(await page.locator('#result').innerText(),/Tu 66, adversário 54/);
  const previous=await page.evaluate(()=>structuredClone(state));
  const dealt=()=>page.waitForFunction(()=>state.hand_no===2&&state.phase==='play');
  if(voMode==='command'){
   // Reader commands have their own capture. Avoid a second capture around it.
   if(mac)await reader.act({capture:'initial'});
   else await reader.press('Enter',{capture:true});
   console.log('NEW HAND ACTIVATION',JSON.stringify(await page.evaluate(()=>window.activity.slice(-5))));
   await dealt();
   await pause(1900);
   console.log('HEARD new-hand',JSON.stringify(await reader.lastSpokenPhrase()),'FOCUS',await focus());
  }else await hear('new-hand',async()=>{
   if(touch)await page.locator('#startNextHand').tap();
   else await page.keyboard.press(engine==='firefox'?'Space':'Enter');
   await dealt();
  },1900);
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
   const firstSpeech=await hear('first-tab-after-deal',()=>page.keyboard.press('Tab'));
   assert.equal(await focus(),first);
   const name=await page.locator('#hand button').first().getAttribute('aria-label');
   if(native&&!firstSpeech.includes(name.split(',')[0]))fail('first card',firstSpeech);
   await hear('second-tab',()=>page.keyboard.press('Tab'));
   assert.equal(await focus(),await page.locator('#hand button').nth(1).getAttribute('data-card'));
   console.log('KEYBOARD: first and second cards in order OK');
   if(native){
    const expected=await require('./order-reader.cjs')(page,hear);
    if(!expected)fail('editor result','missing card name');
   }
   await guardTrials(page,previous,focus,hear);
  }
  if(!native)await require('./order-web.cjs')(page,engine,touch);
  assert.deepEqual(errors,[]);
  assert.deepEqual(failures,[],'Expected exactly one button and question: '+JSON.stringify(failures));
  console.log('COMPLETE: isolated copy, actual result and next deal');
 }finally{
  try{if(reader)await reader.stop()}finally{server.kill();await browser?.close()}
 }
}
run().catch(e=>{console.error(e);process.exitCode=1});
