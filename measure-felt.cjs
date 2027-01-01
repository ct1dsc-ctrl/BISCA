const chromium=require('playwright')[process.env.ENGINE||'chromium'];
const {execFileSync}=require('node:child_process');
const samples=JSON.parse(execFileSync('python',['-c',`
import json,copy,server as g
r,_=g.new_room()
g.begin_dice(r)
r['first']=0
r['dice_previous']=[6,1]
frames=[]
def record():
    frames.append(copy.deepcopy(g.view(r,0)))
g.start(r)
record()
while r['phase']=='play':
    g.play(r,r['turn'],g.legal(r,r['turn'])[0])
    g.play(r,r['turn'],g.legal(r,r['turn'])[0])
    record()
    g.collect_due(r,r['trick_deadline']);record()
print(json.dumps(frames))
`],{encoding:'utf8'}));
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
 try{
 const sizes=process.argv.slice(2).map(s=>s.split('x').map(Number));
 await Promise.all(sizes.map(async ([width,height,red,mode])=>{
 const page=await browser.newPage({isMobile:true,hasTouch:true,viewport:{width,height},reducedMotion:red?'reduce':'no-preference'});
 const id=[width,height,red,mode].filter(v=>v!=null).join('-');
 page.on('pageerror',e=>console.log('Error',id,e));
 await page.goto('http://127.0.0.1:8000/');
 await page.locator('#startGame').click();
 await page.evaluate(({samples,mode})=>{
  if(mode===1)document.body.dataset.deck='large';
  if(mode===2)document.body.dataset.contrast='high';
  if(mode===3)document.documentElement.dir='rtl';
  window.step=(n,first=false)=>{const prev=state;state=samples.at(n);render(first?null:prev);};
  step(15,true);
 },{samples,mode});
 const shot=async label=>{
  const info=await page.evaluate(()=>{
    const box=n=>{const el=document.querySelector(n);if(!el)return null;const r=el.getBoundingClientRect();return [r.x,r.y,r.width,r.height].map(Math.round)};
    return {vp:[innerWidth,innerHeight],y:scrollY,board:box('#casinoSurface'),felt:box('#casinoCollect'),glass:box('.mine .gin'),myStack:box('.mine .trick-stack .casino-card-back:last-child'),theirStack:box('.other .trick-stack .casino-card-back:last-child'),n:state.trick_counts,final:box('.gather .casino-card-back:last-child,.final-stack .casino-card-back:last-child'),next:box('#startNextHand'),focus:document.activeElement.id,css:document.body.className};
  });
  console.log(id,label,JSON.stringify(info));
  
 };
 await page.waitForTimeout(400);await shot('during');
 await page.evaluate(()=>step(-2,true));
 await page.waitForTimeout(200);
 await page.evaluate(()=>step(-1));
 await page.waitForTimeout(550);await shot('end');
 await page.waitForTimeout(1850);await shot('collect');await page.waitForTimeout(1000);await shot('settled');await page.close();
 }));
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
