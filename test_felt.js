'use strict';
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const frames=JSON.parse(execFileSync('python',['-c',`
import json,copy,server as g
r,_=g.new_room()
g.begin_dice(r)
r['first']=0
r['dice_previous']=[6,1]
frames=[]
def record():
    frames.append(copy.deepcopy([g.view(r,seat) for seat in (0,1)]))
record()
g.start(r)
record()
g.play(r,0,g.legal(r,0)[0]);record()
g.play(r,1,g.legal(r,1)[0]);record()
g.collect_due(r,r['trick_deadline']);record()
r.update(tricks=[10,8],stock=[],hands=[['copas:7','ouros:2'],['copas:A','paus:3']],captured=[40,59],turn=0)
g.play(r,0,'copas:7');g.play(r,1,'copas:A');record()
g.collect_due(r,r['trick_deadline']);record()
g.next_hand(r,0);record()
print(json.dumps(frames))
`],{encoding:'utf8'}));
module.exports=async function testFelt(browser){
 const run=async seat=>{
  const page=await browser.newPage({isMobile:true,hasTouch:true,viewport:{width:seat?320:390,height:seat?568:740}});
  const faults=[];
  page.on('pageerror',e=>faults.push(e.message));
  try{
   await page.addInitScript(()=>{
    window.clips=[];
    localStorage.setItem('bisca-music','0');
    localStorage.setItem('bisca-animals','0');
    const start=AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start=function(...args){
     if(this.buffer?.duration>1)clips.push([this.buffer.duration,performance.now()]);
     return start.apply(this,args);
    };
   });
   await page.goto('http://127.0.0.1:8000/');
   await page.locator('#startGame').click();
   await page.evaluate(({seat,rows})=>{
    if(seat)$('soundEffects').click();
    window.showFrame=(n,reload=false)=>{
     const prev=state;state=rows[n];render(reload?null:prev);
    };
    showFrame(0);showFrame(1);showFrame(1);
    $('gameMenu').focus();
   },{seat,rows:frames.map(f=>f[seat])});
   await page.locator('.riffle').waitFor({timeout:3800});
   await page.waitForTimeout(140);
   assert.equal(await page.locator('.riffle .casino-card-back').count(),40);
   assert.equal(await page.evaluate(()=>clips.length),seat?0:1);
   const report=await page.evaluate(async seat=>{
    const peek=()=>['mine','other'].map(side=>{
     const root=document.querySelector('.felt-place.'+side);
     return [+root.querySelector('.contents').dataset.left,root.querySelector('.trick-stack').childElementCount];
    });
    const full=peek();
    showFrame(2);
    const lead=peek();
    showFrame(3);
    const waiting=peek(),winner=state.trick_winner===seat?'mine':'other';
    showFrame(4);showFrame(4);
    const to=document.querySelector('.to-pile')?.dataset.to;
    await new Promise(r=>setTimeout(r,480));
    const after=peek();showFrame(4,true);
    const silent=$('casinoCollect').inert&&$('casinoCollect').getAttribute('aria-hidden')==='true'&&
     !$('casinoCollect').querySelector('[tabindex],button,a,[data-card],[aria-live],input');
    return {full,lead,waiting,after,restored:peek(),silent,to,winner,focus:document.activeElement.id};
   },seat);
   assert.deepEqual(report.full,[[20,0],[20,0]]);
   assert.deepEqual(report.lead,seat?[[20,0],[19,0]]:[[19,0],[20,0]]);
   assert.deepEqual(report.waiting,[[19,0],[19,0]]);
   assert.equal(report.to,report.winner);
   assert.deepEqual(report.after,report.winner==='mine'?[[19,2],[19,0]]:[[19,0],[19,2]]);
   assert.deepEqual(report.restored,report.after);
   assert.equal(report.silent,true);
   assert.equal(report.focus,'gameMenu');
   const end=await page.evaluate(()=>{
    showFrame(5);const now=performance.now();showFrame(6);showFrame(6);
    return {now,early:state.result.early,left:Array.from(document.querySelectorAll('.contents'),n=>+n.dataset.left)};
   });
   assert.ok(end.early);
   assert.deepEqual(end.left,[0,0]);
   await page.locator('.gather').waitFor({timeout:4000});
   assert.equal(await page.locator('.gather .casino-card-back').count(),40);
   await page.waitForTimeout(100);
   const result=await page.evaluate(()=>({clips,focus:document.activeElement.id,summary:$('result').innerText}));
   assert.equal(result.focus,'startNextHand');
   assert.match(result.summary,/Pontos nas cartas/);
   assert.equal(result.clips.length,seat?0:2);
   if(!seat)assert.ok(result.clips[1][1]-end.now>=2000);
   await page.emulateMedia({reducedMotion:'reduce'});
   await page.evaluate(()=>{showFrame(7);showFrame(7)});
   await page.waitForTimeout(1580);
   assert.equal(await page.locator('.felt-effect,.trick-stack .casino-card-back').count(),0);
   assert.equal(await page.evaluate(()=>clips.length),seat?0:3);
   assert.deepEqual(faults,[]);
   console.log('Felt OK',seat,seat?'muted':'audible','shuffle, face-down pair, levels, reload, early gather, focus and reduced motion');
  }finally{await page.close()}
 };
 await Promise.all([run(0),run(1)]);
};
