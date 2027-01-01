'use strict';
// Exercise a real server and two separate mobile browser contexts. Only the
// wait for collecting tricks is shortened. The results wait uses real time.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
(async()=>{
 const browser=await chromium.launch(process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{});
 const server=spawn('python',['-u','-c',[
  'import server as s',
  's.TRICK_DELAY=0',
  'http=s.BiscaServer(("127.0.0.1",0),s.Handler)',
  'print(http.server_port)',
  'http.serve_forever()'
 ].join('\n')],{stdio:['ignore','pipe','inherit']});
 try{
  const [port]=await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('server stopped')})]);
  const origin='http://127.0.0.1:'+String(port).trim();
  async function send(action,auth={},extra={}){
   const res=await fetch(origin+'/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...auth,...extra})});
   const data=await res.json();
   assert.ok(res.ok,data.error);
   return data;
  }
  const created=await send('create',{match_mode:'five'}),room=created.state.id;
  const joined=await send('join',{room});
  const auth=[created,joined].map(d=>({room,token:d.token}));
  let s=joined.state;
  while(s.phase==='dice'){
   await send('roll',auth[0]);s=(await send('roll',auth[1])).state;
  }
  const pages=[],errors=[];
  for(const seat of [0,1]){
   const page=await browser.newPage({isMobile:true,hasTouch:true,viewport:{width:390,height:830}});
   pages.push(page);
   page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
   await page.addInitScript(a=>{
    localStorage.setItem('bisca-session',JSON.stringify(a));
    window.SpeechRecognition=class{
     start(){window.testVoice=this;this.onstart()}
     abort(){}
    };
   },auth[seat]);
   await page.goto(origin);
   await page.waitForFunction(()=>state?.phase==='play');
  }
  async function finish(){
   for(let n=0;n<45;n++){
    const current=(await send('state',auth[0])).state;
    if(current.result)return current;
    const seat=current.turn;
    const hand=seat===0?current:(await send('state',auth[seat])).state;
    await send('play',auth[seat],{card:hand.legal[0]});
   }
   throw Error('Game did not finish');
  }
  async function check(page){
   const btn=page.getByRole('button',{name:'Iniciar novo jogo',exact:true});
   await btn.waitFor();
   await page.waitForFunction(()=>document.activeElement.id==='startNextHand',null,{timeout:5000});
   assert.equal(await btn.evaluate(el=>el.previousElementSibling.id),'result');
   const summary=await page.locator('#result').innerText();
   assert.match(summary,/Pontos nas cartas.*Pontos de jogo ganhos.*Pontuação da partida/);
   const cdp=await page.context().newCDPSession(page);
   const {nodes}=await cdp.send('Accessibility.getFullAXTree');
   const button=nodes.find(n=>n.role.value==='button'&&n.name.value==='Iniciar novo jogo');
   assert.equal(button?.description?.value,summary);
   assert.ok(button.properties.some(p=>p.name==='focused'&&p.value.value));
   await cdp.detach();
   return summary;
  }
  for(let n=1;n<=5;n++){
   const ended=await finish();
   assert.equal(ended.hand_no,n);
   if(n===5)break;
   const results=await Promise.all(pages.map(check));
   if(n===1){
    await pages[0].locator('#reviewHand').focus();
    await pages[0].waitForTimeout(11000);
    assert.equal(await pages[0].evaluate(()=>document.activeElement.id),'reviewHand');
    assert.equal(await pages[1].evaluate(()=>document.activeElement.id),'startNextHand');
    for(const [i,p] of pages.entries())assert.equal(await p.locator('#result').innerText(),results[i]);
    await pages[0].reload();
    assert.equal(await check(pages[0]),results[0]);
    console.log('Both players: focused button, accessible score, 11s wait, navigation and reload passed');
   }
   if(n===2){
    await pages[0].locator('#gameMenu').click();
    await pages[0].locator('#voice').click();
    await pages[0].evaluate(()=>testVoice.onresult({results:[[{transcript:'Iniciar novo jogo.'}]]}));
   }else if(n===3)await Promise.all(pages.map(p=>p.locator('#startNextHand').evaluate(b=>b.click())));
   else await pages[n%2].locator('#startNextHand').click();
   for(const p of pages){
    await p.waitForFunction(k=>state.hand_no===k+1&&state.phase==='play',n);
    assert.ok(await p.locator('#startNextHand').isHidden());
    assert.deepEqual(await p.evaluate(()=>state.score),ended.score);
   }
  }
  for(const p of pages){
   await p.locator('#next').waitFor();
   assert.ok(await p.locator('#startNextHand').isHidden());
   assert.match(await p.locator('#result').innerText(),/partida/);
  }
  assert.deepEqual(errors,[]);
  console.log('Button, simulated voice command, simultaneous starts and final rematch passed');
 }finally{server.kill();await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
