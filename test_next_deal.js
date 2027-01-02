'use strict';
// Use real snapshots from the game engine. A poll or an early lead (including
// the computer's) must not put any face or card button under the moving pack.
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const rows=JSON.parse(execFileSync('python',['-c',`
import copy, json, server as g
r,_=g.new_room(match_mode='five')
g.begin_dice(r)
r['first']=0
g.start(r)
r.update(tricks=[10,9],captured=[40,65],stock=[],hands=[['copas:A'],['copas:R']],turn=0)
g.play(r,0,'copas:A')
g.play(r,1,'copas:R')
g.collect_due(r,r['trick_deadline'])
def record():
    return copy.deepcopy([g.view(r,seat) for seat in (0,1)])
end=record()
g.next_hand(r,0)
start=record()
g.play(r,1,g.legal(r,1)[0])
print(json.dumps([end,start,record()]))
`],{encoding:'utf8'}));
module.exports=async function testNextDeal(browser){
 for(const seat of [0,1]){
  const page=await browser.newPage({isMobile:true,hasTouch:true,reducedMotion:'no-preference',viewport:{width:seat?320:390,height:seat?568:830}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  try{
   await page.addInitScript(()=>localStorage.setItem('bisca-focus-hand','1'));
   await page.goto('http://127.0.0.1:8000/');
   await page.locator('#startGame').click();
   const report=await page.evaluate(async rows=>{
    const show=s=>{const prev=state;state=structuredClone(s);render(prev)};
    const delay=ms=>new Promise(r=>setTimeout(r,ms));
    const [end,start,lead]=rows;
    show(end);
    await delay(300);
    let shuffles=0,painted=0;
    document.addEventListener('bisca:paper',e=>{if(e.detail==='riffle')shuffles++});
    const t0=performance.now();
    const samples=[];
    const peek=()=>{
     const pack=document.querySelector('#casinoCollect>.riffle');
     const box=pack?.getBoundingClientRect();
     const alone=!document.querySelector('#hand button,#casinoOpponentCards span,#table .card,#casinoExposed .card,.trick-stack .casino-card-back')&&
      $('casinoStock').hidden&&$('startNextHand').hidden&&!$('result').textContent&&!$('trump').textContent&&!$('notice').textContent;
     samples.push({ms:Math.round(performance.now()-t0),alone,count:pack?.childElementCount,
      visible:box?.width>0&&box.top>=0&&box.bottom<=innerHeight+1,
      silent:pack?.inert&&pack.getAttribute('aria-hidden')==='true'});
    };
    // Measure the actual DOM change. A busy renderer may service a short
    // timeout after the deal, so do not sum consecutive sleep intervals.
    const dealt=new Promise(resolve=>{
     const observer=new MutationObserver(()=>{
      if(!$('hand').childElementCount)return;
      observer.disconnect();
      resolve({elapsed:performance.now()-t0,overlap:!!document.querySelector('.riffle')});
     });
     observer.observe($('hand'),{childList:true});
    });
    show(start);peek();
    show(start);show(lead);peek();
    function frame(){
     if(state.phase!=='shuffling')return;
     const pack=document.querySelector('#casinoCollect>.riffle');
     if(pack&&Number(getComputedStyle(pack).opacity)>.1)painted++;
     if(samples.length<3||performance.now()-t0>samples.at(-1).ms+350)peek();
     requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
    const timing=await Promise.race([dealt,delay(5000).then(()=>({elapsed:-1}))]);
    await delay(450);
    return {...timing,samples,painted,shuffles,cards:$('hand').childElementCount,
     opponent:$('casinoOpponentCards').childElementCount,
     lead:document.querySelectorAll('#table .card').length,exposed:$('casinoExposed').dataset.card===lead.exposed,
     focus:lead.seat!==lead.turn||document.activeElement.dataset.card===lead.legal[0]};
   },rows.map(pair=>pair[seat]));
   console.log('Deal timeline',seat,JSON.stringify(report),errors);
   for(const sample of report.samples)assert.ok(sample.alone&&sample.visible&&sample.silent&&sample.count===40);
   assert.ok(report.painted>0&&report.elapsed>=1990&&report.elapsed<3300,JSON.stringify(report));
   assert.deepEqual([report.shuffles,report.overlap,report.cards,report.opponent,report.lead,report.exposed,report.focus],
    [1,false,seat?8:9,seat?9:8,1,true,true]);
   const cleanup=await page.evaluate(async rows=>{
    const show=(s,reload=false)=>{const prev=state;state=structuredClone(s);render(reload?null:prev)};
    const [end,start]=rows;
    show(end,true);show(start);
    show({...start,paused:true,turn:null,legal:[]});
    const paused=state.paused&&!document.querySelector('.riffle')&&$('hand').childElementCount===9;
    show(end,true);show(start);returnToLobby('OK');
    await new Promise(resolve=>setTimeout(resolve,2200));
    const left=state===null&&$('game').hidden&&!document.querySelector('.riffle,#hand button');
    show(start,true);
    const resumed=!document.querySelector('.riffle')&&$('hand').childElementCount===9;
    return {paused,left,resumed};
   },rows.map(pair=>pair[seat]));
   assert.deepEqual(cleanup,{paused:true,left:true,resumed:true});
   assert.deepEqual(errors,[]);
   console.log('Shuffle',seat,Math.round(report.elapsed)+'ms, 40 backs alone, latest lead, focus, pause, exit, reload OK');
  }finally{await page.close()}
 }
};
