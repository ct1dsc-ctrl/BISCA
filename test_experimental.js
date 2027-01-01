'use strict';
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({...(process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{}),headless:true,args:['--no-sandbox']});
 try{
  await require('./test_table_fit.js')(browser);
  await require('./test_visible_piles.js')(browser);
  await require('./test_next_deal.js')(browser);
  await require('./test_felt.js')(browser);
  await require('./test_table_entry.js')(browser);
  await require('./test_reply_impact.js')(browser);
  for(const width of [360,412,800]){
   const page=await browser.newPage({viewport:{width,height:800}});
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.addInitScript(()=>{
    window.expCounts={dice:0,noise:0,tones:0,flights:0};
    document.addEventListener('bisca:dice-roll',()=>window.expCounts.dice++);
    const orig=AudioBufferSourceNode.prototype.start;AudioBufferSourceNode.prototype.start=function(...args){window.expCounts.noise++;return orig.apply(this,args)};
    const tone=OscillatorNode.prototype.start;OscillatorNode.prototype.start=function(...args){window.expCounts.tones++;return tone.apply(this,args)};
    const animate=Element.prototype.animate;Element.prototype.animate=function(...args){if(this.classList.contains('tablecard'))window.expCounts.flights++;return animate.apply(this,args)};
   });
   await page.goto('http://127.0.0.1:8000');
   await page.locator('#startGame').click();await page.locator('#createBot').click();
   await page.getByRole('button',{name:'Iniciar partida contra o computador'}).click();
   await page.locator('#rollDice').waitFor();
   for(let tries=0;tries<15&&await page.locator('#dicePanel').isVisible();tries++){
     await page.locator('#rollDice').click();
     await page.waitForTimeout(800);
   }
   await page.locator('#board').waitFor();
   assert.ok(await page.evaluate(()=>expCounts.dice>0&&expCounts.noise>=10&&expCounts.tones>0),'Audio dice effect must schedule real Web Audio nodes');
   assert.ok(await page.locator('#casinoSurface #hand').isVisible());
   assert.equal(await page.locator('#hand button').count(),9);
   assert.ok(await page.locator('#casinoStock').isVisible());
   assert.equal(await page.locator('#casinoExposed').getAttribute('data-card'),await page.evaluate(()=>state.exposed));
   assert.equal(await page.locator('#casinoStockCount').textContent(),'22');
   assert.equal(await page.locator('#casinoOpponentCards span').count(),await page.evaluate(()=>state.opponent_count));
   assert.ok(await page.evaluate(()=>!document.querySelector('#casinoOpponentCards [data-card]')));
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'No horizontal overflow');
   await page.locator('#hand button[aria-disabled=false]').first().waitFor();
   const old=await page.evaluate(()=>({...expCounts}));
   await page.locator('#hand button[aria-disabled=false]').first().click();
   await page.locator('#confirm #yes').click();
   await page.waitForFunction(before=>state.table.some(t=>t.seat===state.seat)&&expCounts.flights>before,old.flights);
   assert.ok(await page.evaluate(o=>expCounts.noise>o.noise,old),'Played card must schedule sound');
   await page.screenshot({path:'/tmp/bisca-exp-'+width+'.png',fullPage:true});
   await page.waitForTimeout(2500);
   // Reduced-motion never disables controls or changes game logic.
   await page.emulateMedia({reducedMotion:'reduce'});
   await page.locator('#hand button[aria-disabled=false]').first().waitFor();
   const motion=await page.evaluate(()=>expCounts.flights);
   await page.locator('#hand button[aria-disabled=false]').first().click();
   await page.locator('#confirm #yes').click();
   await page.waitForTimeout(650);
   assert.equal(await page.evaluate(()=>expCounts.flights),motion);
   assert.deepEqual(errors,[]);
   console.log(width+'px: dice sound, stock/trump, private hands, real card flight, audio, reduced motion OK');
   await page.close();
  }
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
