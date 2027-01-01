'use strict';
// Each run has an independent server and a synthetic hand. No shared accounts.
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
const {join}=require('node:path');
const pw=require('playwright');
const engine=process.env.BROWSER||'chromium';
const native=process.env.READER;
const mac=native==='voiceOver';
const windowsPreview=native==='nvda'&&process.platform==='win32'&&process.env.PREVIEW_CONFIRM==='1';
const mobile=process.env.PROFILE==='iPhone';
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function startServer(){
 const server=spawn('python',['-u',join(__dirname,'fixture.py')],{stdio:['ignore','pipe','inherit']});
 const input=createInterface({input:server.stdout});
 const info=await new Promise((ok,fail)=>{
  input.once('line',s=>ok(JSON.parse(s)));
  server.once('error',fail);
  server.once('exit',()=>fail(Error('Local test server stopped')));
 });
 return {server,origin:'http://127.0.0.1:'+info.port,session:info.session};
}
async function run(){
 const {origin,session,server}=await startServer();
 let browser,reader;
 const errors=[],issues=[],speech={};
 try{
  browser=await pw[engine].launch({headless:!native});
  const page=await browser.newPage({...mobile?pw.devices['iPhone 13']:{},locale:'pt-PT',reducedMotion:'reduce'});
  page.setDefaultTimeout(13000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{
   for(const k of ['audio','music','effects','animals','auto-voice','focus-hand'])localStorage.setItem('bisca-'+k,'0');
   localStorage.setItem('bisca-language','pt-PT');
  });
  const click=async selector=>{
   if(mobile)await page.locator(selector).tap();
   else{await page.locator(selector).focus();await page.keyboard.press('Enter')}
  };
  const focus=()=>page.evaluate(()=>document.activeElement?.id||document.activeElement?.dataset.card||'no focus');
  const listen=async(step,action,wait=350)=>{
   if(!reader)return await action();
   const captured=await reader.capture(async()=>{await action();await pause(mac?Math.max(wait,650):wait)},{capture:mac?'initial':true});
   speech[step]=captured.spokenPhrase||'';
   console.log('SPEECH',step,JSON.stringify(speech[step]).slice(0,1250));
  };
  async function audit(name){
   if(native)return;
   const findings=await page.evaluate(async()=>{
    const r=await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}});
    return r.violations.map(v=>[v.id,v.impact,v.nodes.length,v.nodes.slice(0,5).map(n=>[n.target.join(' '),n.failureSummary,n.any[0]?.data])]);
   });
   console.log('AUDIT',name,JSON.stringify(findings));
   if(findings.length)issues.push([name,findings]);
  }
  await page.goto(origin);
  if(native){
   reader=require('@guidepup/guidepup')[native];
   await reader.start();
   if(mac){
    const {macOSActivateId}=require('@guidepup/guidepup');
    await macOSActivateId('org.webkit.Playwright');
   }
   await page.bringToFront();
   await pause(1400);
   await reader.clearSpokenPhraseLog();
   console.log('ACTIVE',native,'on',process.platform,engine,browser.version());
  }else await page.addScriptTag({path:require.resolve('axe-core/axe.min.js')});
  await audit('home');
  // Navigate from the previous control once the initial document speech has settled.
  await listen('language',()=>page.locator('#openLanguage').focus());
  await listen('home',()=>page.keyboard.press('Tab'));
  if(await focus()!=='startGame')await listen('start',()=>page.locator('#startGame').focus());
  await listen('lobby',()=>click('#startGame'));
  await page.locator('#create').waitFor();
  await audit('lobby');
  // Resume a local game through the same endpoint used by a saved session.
  await listen('turn',async()=>{
   await page.evaluate(async saved=>{session=saved;await api('state');},session);
   await page.locator('#hand button').first().waitFor();
   await page.waitForFunction(()=>document.getElementById('notice').textContent.includes('tua vez'));
  },500);
  await audit('table');
  const firstCard=page.locator('#hand button').first();
  assert.equal(await firstCard.getAttribute('aria-label'),'dois de copas, indisponível para jogar agora');
  assert.equal(await firstCard.locator('svg use').count(),2);
  assert.ok(await firstCard.locator('svg use').evaluateAll(nodes=>nodes.every(g=>
   g.href.baseVal==='#bisca-rank-2'&&g.getBBox().width>0&&g.getBBox().height>0)));
  assert.equal(await page.getByRole('button',{name:/ás de ouros/i}).count(),1);
  assert.equal(await page.getByRole('button',{name:/dois de copas.*indisponível/i,disabled:true}).count(),1);
  const links=await page.evaluate(()=>[...document.getElementById('hand').parentNode.children].slice(0,4).map(n=>n.id));
  assert.deepEqual(links,['handTrump','handOpponent','handTurn','hand']);
  const hand=await page.locator('#casinoSurface').ariaSnapshot();
  console.log('HAND',hand.slice(0,900));
  assert.match(hand,/Trunfo: paus/i);
  assert.match(hand,/dois de ouros/i);
  assert.match(hand,/tua vez/i);
  assert.doesNotMatch(hand,/três de espadas/i);
  if(process.platform==='win32'&&engine==='chromium'){
   // Check the browser output independently of any connected screen reader.
   const ax=await page.context().newCDPSession(page);
   try{
    const {nodes}=await ax.send('Accessibility.getFullAXTree');
    const exposed=nodes.filter(n=>!n.ignored);
    const buttons=exposed.filter(n=>n.role.value==='button');
    const status=exposed.find(n=>n.role.value==='status'&&n.properties?.some(p=>p.name==='live'&&p.value.value==='polite')&&
      n.childIds?.some(id=>exposed.find(x=>x.nodeId===id)?.name?.value?.includes('tua vez')));
    assert.ok(status,'Expected the current turn in a polite live region');
    assert.ok(buttons.some(b=>/dois de copas, indisponível/i.test(b.name.value)&&b.properties.some(p=>p.name==='disabled'&&p.value.value)));
    assert.ok(buttons.some(b=>b.name.value==='ás de ouros'));
    assert.match(hand,/Trunfo: paus[\s\S]*Última carta do adversário: dois de ouros[\s\S]*tua vez[\s\S]*dois de copas[\s\S]*ás de ouros/i);
    console.log('WINDOWS AX: named cards, availability, reading order and current turn OK');
   }finally{await ax.detach()}
  }
  await listen('disabled',()=>page.locator('#hand button').first().focus());
  const card='#hand button[aria-disabled=false]';
  if(!mobile){
   if(reader&&!mac){
    await reader.press('Tab',{capture:true});
    speech.card=await reader.lastSpokenPhrase();
    console.log('SPEECH card',JSON.stringify(speech.card));
   }else await listen('tab-card',()=>page.keyboard.press('Tab'));
   console.log('TAB',await focus());
   if(await focus()!=='ouros:A')await listen('focused-card',()=>page.locator(card).focus());
  }
  // Only test the proposed description in this disposable Windows tab.
  // Never ship a different name or change any player's TalkBack behaviour.
  if(windowsPreview){
   await page.evaluate(()=>{
    const dialog=document.querySelector('#confirm');
    dialog.removeAttribute('aria-labelledby');
    dialog.setAttribute('aria-label','Jogada');
    document.querySelector('#yes').setAttribute('aria-describedby','confirmText');
   });
   console.log('WINDOWS PREVIEW - confirmation description on the focused button, test tab only');
  }
  await page.evaluate(()=>{
   window.focusedInConfirm=[];
   document.querySelector('#confirm').addEventListener('focusin',e=>window.focusedInConfirm.push(e.target.id));
  });
  await listen('confirm',()=>click(card));
  await page.locator('#confirm[open]').waitFor();
  assert.equal(await focus(),'yes');
  assert.match(await page.locator('#confirmText').innerText(),/ás de ouros/i);
  if(windowsPreview){
   assert.equal(await page.getByRole('button',{name:'Confirmar jogada',exact:true}).count(),1);
   assert.equal(await page.locator('#yes').getAttribute('aria-describedby'),'confirmText');
  }else assert.equal(await page.getByRole('alertdialog',{name:/Confirmas jogar ás de ouros/i}).count(),1);
  assert.deepEqual(await page.evaluate(()=>window.focusedInConfirm),['yes']);
  await audit('confirm');
  await listen('cancel',()=>click('#no'));
  console.log('RESTORE',await focus());
  if(!mobile)assert.equal(await focus(),'ouros:A');
  await listen('confirm-again',()=>click(card));
  await page.locator('#confirm[open]').waitFor();
  assert.deepEqual(await page.evaluate(()=>window.focusedInConfirm.filter(id=>id==='yes')),['yes','yes']);
  await Promise.all([
   page.waitForFunction(()=>state?.phase==='trick'),
   listen('trick',()=>click('#yes'),500)
  ]);
  await listen('result',()=>page.locator('#startNextHand').waitFor(),700);
  assert.equal(await focus(),'startNextHand');
  const result=await page.locator('#result').innerText();
  assert.match(result,/Tu 66, adversário 54/);
  assert.equal(await page.getByRole('button',{name:'Iniciar novo jogo',exact:true}).count(),1);
  assert.equal(await page.locator('#startNextHand').getAttribute('aria-describedby'),'result');
  await audit('result');
  await listen('next-hand',()=>click('#startNextHand'));
  await page.waitForFunction(()=>state?.hand_no===2&&state.phase==='play');
  assert.equal(await page.locator('#hand button').count(),9);
  console.log('NEXT FOCUS',await focus());
  console.log('JOURNEY OK',engine,mobile?'iPhone emulation':process.platform,'66-54, new hand');
  if(!reader)await require('./deck.cjs')(browser,origin);
  if(reader){
   const report={};
   for(const [key,re] of Object.entries({card:/ás de ouros/i,confirm:/confirmar jogada/i,turn:/tua vez/i,result:/66.+54/i,next:/iniciar novo jogo/i}))
    report[key]=Object.values(speech).some(s=>re.test(s));
   console.log('SPOKEN CHECKS',JSON.stringify(report));
   if(native==='nvda'){
    assert.ok(Object.values(report).every(Boolean),'Missing spoken game information');
    assert.match(speech.disabled,/dois de copas.*indisponível/i);
    if(windowsPreview)for(const key of ['confirm','confirm-again']){
     assert.equal((speech[key].match(/Confirmas jogar ás de ouros/gi)||[]).length,1,'Expected a single question at '+key);
    }
   }else assert.ok(Object.values(report).every(Boolean),'Incomplete VoiceOver speech capture');
  }
  assert.deepEqual(errors,[]);
  assert.deepEqual(issues,[]);
 }finally{
  try{if(reader)await reader.stop()}finally{server.kill();await browser?.close()}
 }
}
run().catch(e=>{console.error(e);process.exitCode=1});
