'use strict';
const {chromium,devices,_android}=require('playwright');
const {execFileSync,spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
const assert=require('node:assert/strict');
const mobile=process.argv.includes('--mobile');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const adb=(...args)=>execFileSync('adb',args,{encoding:'utf8',timeout:25000}).trim();
const shell=s=>adb('shell',s);
async function test(){
 const server=spawn('python3',['-u','a11y/fixture.py'],{stdio:['ignore','pipe','inherit']});
 let device,browser;
 try{
  const {port,session:auth}=await new Promise((ok,fail)=>{
   createInterface({input:server.stdout}).once('line',l=>ok(JSON.parse(l)));
   server.on('exit',()=>fail(Error('Local table stopped')));server.on('error',fail);
  });
  let page;
  if(mobile){
   browser=await chromium.launch();
   page=await browser.newPage({...devices['Pixel 7'],locale:'pt-PT'});
   await page.goto('http://127.0.0.1:'+port);
  }else{
   adb('reverse','tcp:8765','tcp:'+port);
   const all=await _android.devices({omitDriverInstall:true});
   device=all.find(d=>d.serial()==='emulator-5554');
   assert.ok(device,'The local emulator should be connected');
   const pkg='pt.bisca.trial';
   console.log('ANDROID host',shell('am start -W '+pkg+'/.Table').slice(0,200));
   const view=await device.webView({pkg,timeout:25000});
   page=await view.page();
  }
  page.setDefaultTimeout(25000);
  await page.waitForFunction(()=>typeof api==='function'&&typeof window.biscaOrderedHand==='function');
  const q=id=>page.locator('#'+id);
  const front=()=>shell('dumpsys window | grep mCurrentFocus || true').slice(0,200);
  const bring=async()=>{
   if(!mobile&&!front().includes('pt.bisca.trial')){
    console.log("ANDROID other window",front());
    shell('input keyevent BACK');
    shell('am start -W --activity-reorder-to-front -n pt.bisca.trial/.Table');
    await wait(1400);
   }
  };
  const select=async(id,value)=>{
   if(mobile)return q(id).selectOption(value);
   await q(id).evaluate((b,v)=>{b.value=v;b.dispatchEvent(new Event('input',{bubbles:true}));b.dispatchEvent(new Event('change',{bubbles:true}))},value);
  };
  await page.evaluate(()=>{
   for(const k of ['audio','music','effects','animals','auto-voice','focus-hand'])localStorage.setItem('bisca-'+k,'0');
   localStorage.setItem('bisca-language','pt-PT');
  });
  console.log('ANDROID engine',await page.evaluate(()=>navigator.userAgent));
  await page.reload();
  await page.waitForFunction(()=>typeof window.biscaOrderedHand==='function');
  await bring();
  await q('startGame').evaluate(e=>e.click());
  await page.evaluate(async auth=>{
   session=auth;await api('state');
   sessionVersion++;session=null;busy=false;
   clearGameAnnouncements();
   const hand=['copas:4','copas:7','ouros:2','ouros:6','ouros:R','espadas:2','espadas:5','espadas:V','espadas:A'];
   window.prepared={...state,hand,legal:hand.slice(),table:[],turn:state.seat,stock_count:22,phase:'play',hand_no:3,
    trick_counts:[0,0],drawn_card:null,last_trick:null,proposal:null,paused:false};
   state=structuredClone(prepared);render(null);
  },auth);
  if(!mobile){
   const google='com.google.android.marvin.talkback',source='com.android.talkback';
   const has=p=>shell('pm list packages '+p).split('\n').includes('package:'+p);
   const reader=has(google)?google:has(source)?source:null;
   console.log('ANDROID TalkBack package:',reader);
   if(!reader)throw Error('No bundled TalkBack in this image');
   shell('settings put secure tts_default_synth pt.bisca.trial');
   shell('settings put secure tts_default_locale pt.bisca.trial:pt-PT');
   const component=reader+'/com.google.android.marvin.talkback.TalkBackService';
   shell('settings put secure enabled_accessibility_services '+component);
   shell('settings put secure accessibility_enabled 1');
   await wait(8000);
   console.log('ANDROID enabled',shell('settings get secure enabled_accessibility_services'));
   const foreground=front;
   console.log('ANDROID foreground',foreground());
   console.log('ANDROID accessibility',shell('dumpsys accessibility | grep -iE "touchExplorationEnabled|Bound services|TalkBackService" || true').slice(0,600));
   console.log('ANDROID engine output',shell('logcat -d -v raw -s BiscaSpoken:I').slice(-650));
   if(!foreground().includes('pt.bisca.trial')){
    shell('input keyevent BACK');
    await wait(1300);
    await bring();
    await wait(2000);
   }
   const utterances=()=>shell('logcat -d -v raw -s BiscaSpoken:I').replace(/\n/g,' ').replace(/\s+/g,' ');
   const at=async (name,fn)=>{
    const start=utterances().length;await fn();await wait(1800);
    const speech=utterances().slice(start).trim();
    console.log('TALKBACK',name,JSON.stringify(speech).slice(0,520));
    return speech;
   };
   console.log('ANDROID before controls',front(),await page.evaluate(()=>[document.visibilityState,document.hasFocus(),state?.hand.length]));
   const focus=async id=>{await q(id).evaluate(e=>{e.scrollIntoView({block:'center',behavior:'instant'});e.focus()});await wait(1500)};
   const activate=async id=>{await focus(id);await q(id).evaluate(e=>e.click())};
   const swipe=async right=>{
    if(!front().includes('pt.bisca.trial'))throw Error('Did not return to the local game');
    shell('input touchscreen swipe '+(right?'200 980 850 980':'850 980 200 980')+' 150');
   };
   await at('menu',()=>activate('gameMenu'));
   await at('organize',()=>activate('organizeHand'));
   await at('next-control',()=>swipe(true));
   await at('next-control',()=>swipe(true));
   await at('suit',()=>activate('suitLater'));
   await select('orderSuit','ouros');
   await select('orderMode','free');
   await wait(1300);
   const move=await at('move',()=>activate('cardLater'));
   const apply=await at('apply',()=>activate('applyOrder'));
   const next=await at('next-card',()=>swipe(true));
   const previous=await at('previous-card',()=>swipe(false));
   const spoken=utterances();
   console.log('ANDROID app',shell('logcat -d -v raw -s BiscaFocus:I').slice(-650));
   console.log('ANDROID trial state',await page.evaluate(()=>[state.hand,document.activeElement?.dataset.card]));
   console.log('ANDROID speech',spoken.slice(-1600));
   assert.ok(spoken.includes('Organizar a mão'),'TalkBack did not receive menu label');
   assert.match(move,/dois de ouros.*2 de 3/i);
   assert.match(apply,/Aplicar.*seis de ouros/i);
   assert.match(next,/dois de ouros/i);
   assert.match(previous,/seis de ouros/i);
   console.log('TALKBACK verified: button movement, position and focus then two actual swipes in order.');
  }
 }finally{server.kill();await device?.close();await browser?.close()}
}
test().catch(error=>{console.error(error);process.exitCode=1});
