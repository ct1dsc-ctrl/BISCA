'use strict';
// Browser checks for the public test service only. No account or real opponent.
const assert=require('node:assert/strict');
const {chromium,firefox}=require('playwright');
const address='https://bisca-experimental.onrender.com/';
async function test(kind,touch=false){
 const name=kind.name()+(touch?'-mobile-fallback':'-desktop');
 const log=(...args)=>console.log('RESULT',name,...args);
 const browser=await kind.launch({headless:false});
 let stage='open',inGame=false;
 const page=await browser.newPage({locale:'pt-PT',viewport:touch?{width:390,height:844}:{width:1366,height:768},hasTouch:touch,...(touch?{isMobile:true}:{})});
 page.setDefaultTimeout(18000);
 const errors=[];
 page.on('pageerror',err=>errors.push(err.message.slice(0,125)));
 const at=css=>page.locator(css), show=id=>at(id).isVisible();
 const press=async id=>{const el=at(id).first();await el.waitFor();if(touch)await el.tap();else{await el.focus();await page.keyboard.press('Enter')}};
 const leave=async()=>{
  if(!inGame||!await show('#gameMenu'))return;
  if(!await show('#leave'))await press('#gameMenu');
  await press('#leave');await press('#confirmLeave');await at('#startGame').waitFor({timeout:5000});
  inGame=false;
 };
 try{
  if(touch)await page.addInitScript(()=>{
   for(const key of ['SpeechRecognition','webkitSpeechRecognition'])Object.defineProperty(window,key,{value:undefined});
   Object.defineProperty(navigator,'vibrate',{value:undefined});
  });
  const response=await page.goto(address,{timeout:65000,waitUntil:'domcontentloaded'});
  log('Linux',process.platform,browser.version(),'HTTP',response.status());
  assert.equal(process.platform,'linux');assert.equal(response.status(),200);
  assert.equal(await page.title(),'Bisca de Nove 5.8 Experimental');
  stage='help';await press('#openMenu');assert.equal(await at('#language option').count(),10);await press('#openHelp');
  assert.match(await at('#help').innerText(),/Som e movimento/);
  assert.match(await at('#help').innerText(),/varre para a esquerda/);
  await press('#openHelp');await press('#closeMenu');
  stage='bot';await press('#startGame');await at('#matchMode').selectOption({value:'five'});await press('#createBot');await press('#botStart');
  await at('#rollDice').waitFor();inGame=true;
  stage='dice';
  for(let n=0;n<12&&!await show('#board');n++){
   if(await show('#rollDice')&&await at('#rollDice').isEnabled())await press('#rollDice');
   await page.waitForTimeout(650);
  }
  await at('#hand button').first().waitFor();
  assert.equal(await at('#hand button').count(),9);
  const names=await at('#hand button').evaluateAll(list=>list.map(x=>x.getAttribute('aria-label')));
  assert.ok(names.every(Boolean));assert.equal(new Set(names).size,9);
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
  log('help, 10 options, dice, 9 labelled cards; overflow px',overflow);
  assert.ok(overflow<=2);
  stage='menu';await press('#gameMenu');await at('#offerBreak').waitFor();await press('#closeMenu');
  if(!touch)assert.equal(await page.evaluate(()=>document.activeElement.id),'gameMenu');
  let tricks=0;
  const playable='#hand button[aria-disabled=false]';
  for(;tricks<=20;tricks++){
   stage='play '+(tricks+1);
   await at(playable+':visible,#startNextHand:visible').first().waitFor({timeout:22000});
   if(await show('#startNextHand'))break;
   assert.ok(tricks<20);const card=await at(playable).first().getAttribute('data-card');
   await press(playable);await at('#confirm[open]').waitFor();await press('#confirm #yes');
   await at('#hand button[data-card="'+card+'"]').waitFor({state:'detached'});
   if([0,9].includes(tricks))log('played',tricks+1);
  }
  stage='results';
  const next=at('#startNextHand');const summary=await at('#result').innerText();
  assert.match(summary,/Pontos nas cartas.*Pontos de jogo ganhos.*Pontuação da partida/s);
  assert.equal(await next.getAttribute('aria-describedby'),'result');
  assert.equal(await next.innerText(),'Iniciar novo jogo');
  await page.waitForFunction(()=>document.activeElement.id==='startNextHand',null,{timeout:4000});
  log('score, description and focus after tricks',tricks);
  await page.waitForTimeout(11000);
  assert.ok(await next.isVisible());assert.equal(await at('#result').innerText(),summary);
  stage='next';await press('#startNextHand');await next.waitFor({state:'hidden'});
  await at('#hand button').first().waitFor();assert.equal(await at('#hand button').count(),9);
  stage='exit';await leave();assert.deepEqual(errors,[]);
  log('PASS: 11 second wait, manual restart, 9 cards, exit, no script errors');
 }catch(e){log('FAIL at',stage,String(e.message).split('\n').slice(0,4).join(' ').slice(0,220),errors.slice(0,2));throw e}
 finally{if(inGame)await leave().catch(()=>{});await browser.close()}
}
(async()=>{
 const outcomes=await Promise.allSettled([test(chromium),test(firefox),test(chromium,true)]);
 for(const o of outcomes)if(o.status==='rejected'){console.error(o.reason.message.slice(0,270));process.exitCode=1}
})().catch(err=>{console.error(err.message.slice(0,200));process.exitCode=1});
