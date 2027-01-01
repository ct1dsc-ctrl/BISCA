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
    const sounds=[];
    document.addEventListener('bisca:paper',e=>{if(e.detail==='riffle')sounds.push(performance.now())});
    const samples=[],timeline=[];
    const peek=()=>{
     const pack=document.querySelector('#casinoCollect>.riffle');
     const box=pack?.getBoundingClientRect();
     timeline.push([Math.round(performance.now()-t0),state.phase,document.visibilityState,
      matchMedia('(prefers-reduced-motion: reduce)').matches,document.body.classList.contains('bisca-no-motion'),
      typeof window.biscaShuffleDeal,document.querySelectorAll('#hand button').length]);
     samples.push({
      pack:pack?.childElementCount,visible:box?.width>0&&box.top>=0&&box.bottom<=innerHeight+1,
      silent:pack?.inert&&pack.getAttribute('aria-hidden')==='true',
      clear:!document.querySelector('#hand button,#casinoOpponentCards span,#table .card,#casinoExposed .card,.trick-stack .casino-card-back')&&
       $('casinoStock').hidden&&$('startNextHand').hidden&&!$('result').textContent&&!$('trump').textContent&&!$('notice').textContent
     });
    };
    const t0=performance.now();
    show(start);peek();
    await delay(500);show(start);peek();
    await delay(650);show(lead);peek();
    await delay(450);show(lead);peek();
    while(!$('hand').childElementCount&&performance.now()-t0<4000)await delay(15);
    const elapsed=performance.now()-t0;
    await delay(410);
    const exposed=$('casinoExposed').dataset.card;
    return {elapsed,timeline,samples,shuffles:sounds.length,group:!!document.querySelector('.riffle'),
     cards:$('hand').childElementCount,opponent:$('casinoOpponentCards').childElementCount,
     lead:document.querySelectorAll('#table .card').length,exposed:exposed===lead.exposed,
     focus:lead.seat!==lead.turn||document.activeElement.dataset.card===lead.legal[0]};
   },rows.map(pair=>pair[seat]));
   console.log('Deal timeline',seat,JSON.stringify(report),errors);
   for(const sample of report.samples)assert.deepEqual(sample,{pack:40,visible:true,silent:true,clear:true});
   assert.ok(report.elapsed>=1990&&report.elapsed<3200,JSON.stringify(report));
   assert.deepEqual([report.shuffles,report.group,report.cards,report.opponent,report.lead,report.exposed,report.focus],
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
