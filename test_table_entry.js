'use strict';
const assert=require('node:assert/strict');

module.exports=async function testEntry(browser){
 const origin='http://127.0.0.1:8000';
 const errors=[];
 async function setup(volume){
  const p=await browser.newPage({isMobile:true,hasTouch:true,viewport:{width:390,height:820}});
  p.on('pageerror',err=>errors.push(err.message));
  await p.addInitScript(v=>{
   if(localStorage.getItem('testReady'))return;
   for(const k of ['music','effects','animals','vibration'])localStorage.setItem('bisca-'+k,'0');
   localStorage.setItem('bisca-sound-profile','essential');
   localStorage.setItem('bisca-effects-volume',v);
   localStorage.setItem('bisca-reduce-motion','1');
   localStorage.setItem('bisca-focus-hand','1');
   localStorage.setItem('testReady','1');
  },volume);
  return p;
 }
 async function verify(p,on,volume){
  const status=await p.evaluate(()=>[
   $('soundEffects').checked,$('vibrationEffects').checked,$('animalEffects').checked,
   !$('reduceMotion').checked,!document.body.classList.contains('bisca-no-motion'),
   $('backgroundMusicMenu').getAttribute('aria-pressed'),$('effectsVolume').value,
   $('autoFocusHand').checked,$('audio').checked,autoVoice.checked
  ]);
  assert.deepEqual(status,[on,on,on,on,on,String(on),volume,true,false,false]);
  if(on)assert.equal(await p.locator('#soundProfile').inputValue(),'full');
 }
 const a=await setup('0'),b=await setup('35');
 try{
  await a.goto(origin);
  await verify(a,false,'0');
  await a.locator('#startGame').click();
  await a.locator('#create').click();
  await a.locator('#waiting').waitFor();
  await verify(a,true,'80');
  const id=await a.evaluate(()=>session.room);
  await b.goto(origin+'/?mesa='+id);
  await verify(b,false,'35');
  await b.locator('#joinButton').click();
  for(const p of [a,b])await p.locator('#rollDice').waitFor();
  await verify(b,true,'35');
  await a.locator('#gameMenu').click();
  for(const id of ['soundEffects','vibrationEffects','animalEffects','reduceMotion','backgroundMusicMenu'])
   await a.locator('#'+id).click();
  await a.locator('#closeMenu').click();
  await verify(a,false,'80');
  await a.reload();
  await a.locator('#rollDice').waitFor();
  await verify(a,false,'80');
  await verify(b,true,'35');
  await a.locator('#gameMenu').click();
  await a.locator('#leave').click();
  await a.locator('#confirmLeave').click();
  await a.locator('#startGame').click();
  await a.locator('#createBot').click();
  await a.locator('#botStart').click();
  await a.locator('#rollDice').waitFor();
  await verify(a,true,'80');
  assert.deepEqual(errors,[]);
  console.log('Table entry: host, guest, independent menu settings, reload, next table against bot OK');
 }finally{await a.close();await b.close()}
};
