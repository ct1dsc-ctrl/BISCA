'use strict';
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');

// Feed the normal renderer private views from the actual rules engine.
// Include an overtake in suit, a trump and a lead that holds.
const views=JSON.parse(execFileSync('python',['-c',`
import json,server as g
games=[]
for lead,first,reply in [(0,'copas:2','copas:A'),(1,'ouros:A','paus:2'),(0,'copas:A','copas:7')]:
    r,_=g.new_room()
    g.begin_dice(r)
    g.start(r)
    hands=[['espadas:2'],['espadas:3']]
    hands[lead].append(first)
    hands[1-lead].append(reply)
    r.update(turn=lead,trump='paus',stock=[],hands=hands)
    frames=[]
    def record():
        frames.append(json.loads(json.dumps([g.view(r,i) for i in [0,1]])))
    record()
    g.play(r,lead,first)
    record()
    g.play(r,1-lead,reply)
    record()
    games.append(frames)
print(json.dumps(games))
`],{encoding:'utf8'}));

module.exports=async function testReply(browser){
 const pages=await Promise.all([0,1].map(async seat=>{
  const page=await browser.newPage({viewport:{width:390,height:820},isMobile:true,hasTouch:true});
  await page.addInitScript(()=>{
   localStorage.setItem('bisca-music','0');
   localStorage.setItem('bisca-animals','0');
   Object.defineProperty(navigator,'vibrate',{value:p=>{window.data?.buzz.push(p);return true}});
   const set=AudioParam.prototype.setValueAtTime;
   AudioParam.prototype.setValueAtTime=function(v,t){
    if(v===86||v===100)window.data?.sounds.push(v);
    return set.call(this,v,t);
   };
   document.addEventListener('bisca:winning-reply',()=>data.hits.push(performance.now()-data.start));
   document.addEventListener('animationstart',e=>{
    if(e.animationName!=='bisca-reply-impact')return;
    const animation=e.target.getAnimations().find(a=>a.animationName===e.animationName);
    const offsets=animation.effect.getKeyframes().map(f=>new DOMMatrix(f.transform).m42);
    data.motion.push([e.target.id,getComputedStyle(e.target).animationDuration,Math.max(...offsets),Math.min(...offsets)]);
   });
  });
  await page.goto('http://127.0.0.1:8000');
  await page.locator('#startGame').click();
  return {page,seat};
 }));
 async function run({page,seat},game,mode='normal'){
  const frames=views[game].map(f=>f[seat]);
  await page.emulateMedia({reducedMotion:mode==='system'?'reduce':'no-preference'});
  const data=await page.evaluate(async({frames,mode})=>{
   const toggle=(id,on)=>{if($(id).checked!==on)$(id).click()};
   toggle('soundEffects',mode!=='silent');
   toggle('vibrationEffects',mode!=='silent');
   toggle('reduceMotion',mode==='reduced');
   $('soundProfile').value=mode==='essential'?'essential':'full';
   $('soundProfile').dispatchEvent(new Event('change'));
   function show(s,old){state=structuredClone(s);render(old)}
   window.data={hits:[],buzz:[],sounds:[],motion:[]};
   const [empty,lead,trick]=frames;
   show(mode==='both'?empty:lead,null);
   $('gameMenu').focus();
   window.data={hits:[],buzz:[],sounds:[],motion:[],start:performance.now()};
   show(trick,mode==='reload'?null:state);
   show(trick,state); // normal polling must not replay the landing
   if(mode==='pause')show({...trick,paused:true,event:trick.event+1},state);
   await Promise.all($('table').getAnimations({subtree:true}).map(a=>a.finished));
   await new Promise(resolve=>setTimeout(resolve,300));
   data.focus=document.activeElement.id;
   data.transform=getComputedStyle($('casinoSurface')).transform;
   return data;
  },{frames,mode});
  const hit=game!==2&&!['reload','pause'].includes(mode);
  assert.equal(data.hits.length,Number(hit),mode);
  const shake=hit&&mode!=='reduced'&&mode!=='system';
  assert.deepEqual(data.motion,shake?[['casinoSurface','0.18s',4,-2]]:[],mode);
  if(shake)assert.ok(data.hits[0]>=800,'Wait for the card to land');
  assert.equal(data.transform,'none');
  assert.equal(data.focus,'gameMenu');
  if(hit){
   const normal=mode==='both'?[100]:[];
   assert.deepEqual(data.sounds,mode==='silent'?[]:[...normal,mode==='essential'?100:86],mode);
   const winner=frames[2].trick_winner===seat;
   assert.deepEqual(data.buzz,mode==='silent'?[]:[...(mode==='both'?[45]:[]),winner?[65,55,50,55,50]:65],mode);
  }
 }
 try{
  for(const [game,mode] of [[0,'normal'],[1,'both'],[2,'normal'],[0,'system'],[1,'reduced'],[0,'silent'],[1,'essential'],[0,'pause'],[1,'reload']]){
   await Promise.all(pages.map(client=>run(client,game,mode)));
   console.log('Reply impact, both seats:',game,mode,'OK');
  }
 }finally{await Promise.all(pages.map(({page})=>page.close()))}
};
