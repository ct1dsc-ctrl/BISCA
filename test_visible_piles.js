'use strict';
// Exercise the painted areas, including narrow windows, two occupied places,
// a real last trick and the focus scroll that happens when the score appears.
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const views=JSON.parse(execFileSync('python',['-c',`
import copy, json, server as g
r,_=g.new_room(match_mode='five')
g.begin_dice(r)
r['first']=0
g.start(r)
rows=[]
def record():
    rows.append(copy.deepcopy([g.view(r,seat) for seat in (0,1)]))
record()
r.update(tricks=[3,4],turn=0)
g.play(r,0,g.legal(r,0)[0])
g.play(r,1,g.legal(r,1)[0])
record()
r.update(tricks=[10,9],captured=[40,65],stock=[],hands=[['copas:A'],['copas:R']],turn=0,table=[],phase='play')
g.play(r,0,'copas:A')
g.play(r,1,'copas:R')
record()
g.collect_due(r,r['trick_deadline'])
record()
g.next_hand(r,0)
record()
print(json.dumps(rows))
`],{encoding:'utf8'}));

module.exports=async function testVisiblePiles(browser){
 const sizes=[[280,560],[300,620],[319,625],[320,568],[360,710],[390,740],[412,800],[640,360],[844,390],[1280,835]];
 const failures=[];
 for(const seat of [0,1]){
  const page=await browser.newPage({isMobile:true,hasTouch:true,reducedMotion:seat?'reduce':'no-preference'});
  page.on('pageerror',e=>failures.push(e.message));
  try{
   await page.goto('http://127.0.0.1:8000/');
   await page.locator('#startGame').click();
   await page.evaluate(rows=>{
    window.drawFrame=(i,reload=false)=>{const prev=state;state=rows[i];render(reload?null:prev)};
    window.nextPaint=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
    window.measurePiles=()=>{
     const rect=el=>el.getBoundingClientRect();
     const onScreen=r=>r.width>0&&r.height>0&&r.top>=-1&&r.bottom<=innerHeight+1&&r.left>=-1&&r.right<=innerWidth+1;
     const overlap=(a,b)=>a.right>b.left+1&&a.left<b.right-1&&a.bottom>b.top+1&&a.top<b.bottom-1;
     const playing=[...document.querySelectorAll('#casinoStock:not([hidden]),#table .card,#hand button')].map(rect);
     const stacks=[...document.querySelectorAll('.felt-place .trick-stack')];
     const glasses=[...document.querySelectorAll('.felt-place .gin')];
     const items=[...glasses,...stacks.map(s=>s.lastElementChild)].filter(Boolean);
     return {
      visible:items.length===4&&items.every(el=>onScreen(rect(el))&&getComputedStyle(el).visibility==='visible'),
      clear:items.every(el=>!playing.some(p=>overlap(rect(el),p))),
      order:matchMedia('(min-width:560px) and (max-height:520px) and (orientation:landscape)').matches
       ?rect(stacks[0]).right<rect(stacks[1]).left:rect(stacks[0]).bottom<rect(stacks[1]).top,
      backs:stacks.map(s=>s.childElementCount),
      left:glasses.map(g=>Number(g.querySelector('.contents').dataset.left)),
      width:stacks.map(s=>Math.round(rect(s).width)),
      overflow:document.documentElement.scrollWidth-innerWidth
     };
    };
   },views.map(row=>row[seat]));
   for(const [width,height] of sizes){
    const tag=seat+' '+width+'x'+height;
    await page.setViewportSize({width,height});
    const result=await page.evaluate(async()=>{
     drawFrame(0);
     await nextPaint();
     const full=measurePiles().left;
     drawFrame(1,true);
     await nextPaint();
     const mid=measurePiles();
     drawFrame(2,true);
     await nextPaint();
     const last=measurePiles();
     drawFrame(3);drawFrame(3);
     await nextPaint();
     const play=$('casinoCollect').getBoundingClientRect(),button=$('startNextHand').getBoundingClientRect();
     return {full,mid,last,top:Math.round(play.top),bottom:Math.round(play.bottom),
       button:Math.round(button.bottom),focus:document.activeElement.id};
    });
    try{
     assert.deepEqual(result.full,[20,20]);
     for(const m of [result.mid,result.last]){
      assert.ok(m.visible&&m.clear&&m.order&&m.width.every(w=>w>=22)&&m.overflow<=1);
     }
     assert.deepEqual(result.mid.backs,seat?[6,8]:[8,6]);
     assert.deepEqual(result.mid.left,[12,12]);
     assert.deepEqual(result.last.backs,seat?[20,18]:[18,20]);
     assert.deepEqual(result.last.left,[0,0]);
     assert.equal(result.focus,'startNextHand');
     assert.ok(result.top>=-1&&result.bottom<=height+1&&result.button<=height+1);
    }catch(error){failures.push([tag,result,error.message])}
   }
   await page.waitForSelector('.final-stack .casino-card-back:last-child',{timeout:5500});
   const central=await page.evaluate(()=>{
    const pack=document.querySelector('.final-stack'),box=pack.getBoundingClientRect(),felt=$('casinoCollect').getBoundingClientRect();
    const centered=Math.abs(box.left+box.width/2-felt.left-felt.width/2)<1&&Math.abs(box.top+box.height/2-felt.top-felt.height/2)<1;
    const end=pack.childElementCount;
    drawFrame(3,true);
    const restored=pack.childElementCount;
    drawFrame(4);
    return {centered,end,restored,next:pack.childElementCount,full:measurePiles().left};
   });
   assert.deepEqual(central,{centered:true,end:40,restored:40,next:0,full:[20,20]});
  }finally{await page.close()}
 }
 console.log('Visible piles, both players, motion on/off, result focus and new game:',failures.length?JSON.stringify(failures):sizes.length+' sizes OK');
 assert.deepEqual(failures,[]);
};
