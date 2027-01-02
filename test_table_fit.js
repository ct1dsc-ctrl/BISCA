'use strict';
// Check the area from the score to the bottom rail, not the height of the
// whole page: history and optional call controls still belong below the hand.
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const frames=JSON.parse(execFileSync('python',['-c',`
import json, server as g
frames=[]
for difficulty in [None,'medium']:
    room,_=g.new_room(difficulty)
    g.begin_dice(room)
    room['first']=1
    g.start(room)
    g.play(room,1,g.legal(room,1)[0])
    frames.append(g.view(room,0))
print(json.dumps(frames))
`],{encoding:'utf8'}));

module.exports=async function testTableFit(browser){
 const sizes=[[320,568],[360,640],[390,740],[412,780],[430,820],[640,360],[844,390],[768,920],[1363,936]];
 const failures=[];
 for(const frame of frames){
  const page=await browser.newPage({isMobile:true,hasTouch:true,reducedMotion:'reduce'});
  const faults=[];
  page.on('pageerror',e=>faults.push(e.message));
  const settled=()=>page.evaluate(async()=>{
   for(let i=0;i<3;i++)await new Promise(r=>requestAnimationFrame(r));
  });
  try{
   for(const [width,height] of sizes){
    const tag=(frame.difficulty?'bot':'duo')+' '+width+'x'+height;
    await page.setViewportSize({width,height});
    await page.goto('http://127.0.0.1:8000/');
    await page.locator('#startGame').click();
    await page.evaluate(s=>{
     state=s;render(null);
     window.entryFrames=[];
     const sample=()=>{
      entryFrames.push([scrollY,Math.round($('tableBar').getBoundingClientRect().top),
       Math.round($('casinoSurface').getBoundingClientRect().bottom),document.activeElement.id]);
      if(entryFrames.length<3)requestAnimationFrame(sample);
     };
     requestAnimationFrame(sample);
    },frame);
    await settled();
    const result=await page.evaluate(()=>{
     const box=el=>el.getBoundingClientRect();
     const cards=Array.from($('hand').children,box);
     const sizes=Array.from(new Set(cards.map(c=>Math.round(c.top))));
     const bad=[$('score'),$('trump'),$('turn'),$('casinoStock'),$('table'),...$('hand').children].filter(el=>{
      const r=box(el);
      return !r.width||r.left< -1||r.right>innerWidth+1||r.top< -1||r.bottom>innerHeight+1;
     });
     const kit=[...document.querySelectorAll('.felt-place .gin,.felt-place .trick-stack')].map(box);
     const faces=[...document.querySelectorAll('#casinoStock,#table .tablecard,#hand button')].map(box);
     const collision=kit.some(p=>!p.width||!p.height||faces.some(c=>p.right>c.left+1&&p.left<c.right-1&&p.top<c.bottom-1&&p.bottom>c.top+1));
     return {kit:kit.length,collision,bad:bad.map(el=>el.id||el.tagName),top:Math.round(box($('tableBar')).top),
      viewport:[innerWidth,innerHeight,visualViewport.height,visualViewport.scale],scrollY,
      entryFrames:bad.length?window.entryFrames:undefined,
      bottom:Math.round(box($('casinoSurface')).bottom),cards:cards.length,
      rows:sizes.map(y=>cards.filter(c=>Math.round(c.top)===y).length),
      width:Math.min(...cards.map(r=>Math.round(r.width))),overflow:document.documentElement.scrollWidth-innerWidth,
      adjacent:Array.from($('hand').parentElement.children).slice(0,4).map(n=>n.id)};
    });
    console.log('Table fit',tag,JSON.stringify(result));
    try{
     assert.deepEqual(result.bad,[],tag);
     assert.equal(result.kit,4,tag);
     assert.equal(result.collision,false,tag+' decorations must not cover playing cards');
     assert.ok(result.top>=-1&&result.bottom<=height+1&&result.overflow<=1,tag);
     assert.equal(result.cards,9);
     assert.deepEqual(result.rows,width<=430?[5,4]:[9],tag);
     assert.ok(result.width>=48,tag);
     assert.deepEqual(result.adjacent,['handTrump','handOpponent','handTurn','hand']);
     const info=page.getByRole('button',{name:'Ocultar pontuação e trunfo'});
     await info.focus();
     await page.keyboard.press('Enter');
     const show=page.getByRole('button',{name:'Mostrar pontuação e trunfo'});
     assert.equal(await show.getAttribute('aria-expanded'),'false');
     assert.ok(await page.locator('#tableNumbers').isHidden());
     assert.ok(await page.evaluate(()=>document.activeElement===$('toggleTableInfo')&&
      $('handTurn').textContent===$('turn').textContent&&$('handOpponent').textContent&&
      $('handTrump').textContent===$('trump').textContent));
     await show.click();
     await settled();
     assert.equal(await info.getAttribute('aria-expanded'),'true');
     assert.ok(await page.locator('#tableNumbers').isVisible());
     assert.ok(await page.evaluate(()=>$('tableBar').getBoundingClientRect().top>=-1&&
      $('casinoSurface').getBoundingClientRect().bottom<=innerHeight+1),tag);
    }catch(error){failures.push(tag+' '+error.message)}
   }
   assert.deepEqual(faults,[]);
  }finally{await page.close()}
 }
 assert.deepEqual(failures,[]);
};
