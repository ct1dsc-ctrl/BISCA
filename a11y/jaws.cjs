'use strict';
const {chromium}=require('playwright');
const {execFileSync,spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
const assert=require('node:assert/strict');
const path=require('node:path');
async function test(){
 const server=spawn('python',['-u',path.join(__dirname,'fixture.py')],{stdio:['ignore','pipe','inherit']});
 let browser;
 try{
  const {port,session:auth}=await new Promise((ok,fail)=>{
   createInterface({input:server.stdout}).once('line',l=>ok(JSON.parse(l)));
   server.on('exit',()=>fail(Error('Table stopped')));server.on('error',fail);
  });
  browser=await chromium.launch({channel:'chrome',headless:false,args:['--force-renderer-accessibility']});
  const page=await browser.newPage({locale:'pt-PT',reducedMotion:'no-preference'});
  page.setDefaultTimeout(13000);
  await page.addInitScript(()=>{
   for(const k of ['audio','music','effects','animals','auto-voice','focus-hand'])localStorage.setItem('bisca-'+k,'0');
   localStorage.setItem('bisca-language','pt-PT');
  });
  const wait=ms=>page.waitForTimeout(ms),key=k=>page.keyboard.press(k);
  const history=async label=>{
   await wait(1800);
   console.log('History for',label);
   let text;try{text=execFileSync('powershell',['-NoProfile','-Sta','-File',path.join(__dirname,'history.ps1')],{encoding:'utf8',timeout:42000});}catch(e){console.log(e.stdout||'No reader output');return ''}
   console.log(text);
   await wait(800);
   return text;
  };
  await page.goto('http://127.0.0.1:'+port);
  await page.bringToFront();
  await wait(2200);
  await page.locator('#startGame').focus();await key('Enter');
  await page.evaluate(async auth=>{session=auth;await api('state')},auth);
  await page.waitForFunction(()=>$('notice').textContent.includes('tua vez'));
  await wait(1400);
  await page.locator('#hand button').first().focus();await wait(1400);
  await key('Tab');await wait(1350);
  const focused=()=>page.evaluate(()=>document.activeElement?.dataset.card||document.activeElement?.id);
  assert.equal(await focused(),'ouros:A');
  await key('Enter');await wait(1600);
  assert.equal(await focused(),'yes');
  await key('Escape');await wait(1100);
  assert.equal(await focused(),'ouros:A');
  assert.equal(await page.evaluate(()=>!pendingCard&&state.hand.length===2),true);
  console.log('Escape restored the card without playing it');
  await page.evaluate(()=>{
   window.activation=[];
   for(const name of ['keydown','pointerdown','mousedown','click']){
    document.addEventListener(name,e=>{
     if(e.target.closest('#hand button'))activation.push([name,e.detail,e.buttons,e.pointerType]);
    },true);
   }
  });
  execFileSync('powershell',['-NoProfile','-Sta','-File',path.join(__dirname,'history.ps1'),'-ActivateCard'],{timeout:15000});
  await wait(1900);
  console.log('Windows input with JAWS:',JSON.stringify(await page.evaluate(()=>window.activation)));
  assert.equal(await focused(),'yes');
  await key('Tab');await wait(1000);assert.equal(await focused(),'no');
  await key('Enter');await wait(1500);
  assert.equal(await focused(),'ouros:A');
  console.log('Corrected play, focus returned to card');
  await page.bringToFront();await wait(450);
  assert.equal(await focused(),'ouros:A');
  await key('Enter');await wait(2000);await key('Enter');
  await page.locator('#startNextHand').waitFor();
  await wait(2300);assert.equal(await focused(),'startNextHand');
  await key('Enter');
  await page.waitForFunction(()=>state.hand_no===2&&state.phase==='play');
  await wait(1700);
  await key('Tab');await wait(1100);
  const card=await focused();
  console.log('First Tab on next hand:',card);
  const firstCard=page.locator('#hand button').first();
  const firstName=(await firstCard.getAttribute('aria-label')).split(',')[0];
  assert.equal(card,await firstCard.getAttribute('data-card'));
  const reordered=await require('./order-reader.cjs')(page,async (name,action,ms)=>{
   await action();await wait(ms);
  });
  const last=await history('sequence: escape, correct, play, result, new hand, organize');
  assert.match(last,/JAWS> .*Organizar a m.o/i);
  assert.match(last,/JAWS> .*Atrasar carta/i);
  const review=last.slice(last.lastIndexOf('JAWS> Aplicar'));
  assert.ok(review.toLowerCase().includes(reordered.toLowerCase()),'New first card after applying');
  console.log('ORDER verified: JAWS named the editor, move button, Apply and the new first card');
  require('./check-history.cjs')(last,firstName,true);
  console.log('JAWS verified: three single prompts, Escape, correction, result and first card');
 }finally{server.kill();await browser?.close()}
}
test().catch(error=>{console.error(error.message.slice(0,600));process.exitCode=1});
