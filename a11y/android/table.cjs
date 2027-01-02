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
  page.setDefaultTimeout(13000);
  await page.waitForFunction(()=>typeof api==='function'&&typeof window.biscaOrderedHand==='function');
  const q=id=>page.locator('#'+id);
  await page.evaluate(()=>{
   for(const k of ['audio','music','effects','animals','auto-voice','focus-hand'])localStorage.setItem('bisca-'+k,'0');
   localStorage.setItem('bisca-language','pt-PT');
  });
  console.log('ANDROID engine',await page.evaluate(()=>navigator.userAgent));
  await page.reload();
  await page.waitForFunction(()=>typeof window.biscaOrderedHand==='function');
  await q('startGame').click();
  await page.evaluate(async auth=>{
   session=auth;await api('state');
   sessionVersion++;session=null;busy=false;
   clearGameAnnouncements();
   const hand=['copas:4','copas:7','ouros:2','ouros:6','ouros:R','espadas:2','espadas:5','espadas:V','espadas:A'];
   window.prepared={...state,hand,legal:hand.slice(),table:[],turn:state.seat,stock_count:22,phase:'play',hand_no:3,
    trick_counts:[0,0],drawn_card:null,last_trick:null,proposal:null,paused:false};
   state=structuredClone(prepared);render(null);
  },auth);
  const ax=await page.context().newCDPSession(page);
  const tree=async()=>{
   const {nodes}=await ax.send('Accessibility.getFullAXTree');
   return nodes.filter(n=>!n.ignored).map(n=>({role:n.role.value,name:n.name?.value||'',
    ...Object.fromEntries((n.properties||[]).filter(p=>['disabled','expanded','focused','live','atomic'].includes(p.name)).map(p=>[p.name,p.value.value]))}));
  };
  const button=(a,name)=>{const found=a.filter(n=>n.role==='button'&&n.name===name);assert.equal(found.length,1,'Unique button '+name);return found[0]};
  const press=async id=>{
   const el=q(id);await el.scrollIntoViewIfNeeded();
   if(mobile)await el.tap();
   else await el.click();
   await wait(230);
  };
  const dump=()=>{
   if(mobile)return '';
   const out=adb('exec-out','uiautomator','dump','/dev/tty');
   return out;
  };
  const platform=async (id,name)=>{
   if(mobile)return;
   await q(id).evaluate(x=>x.scrollIntoView({block:'center',behavior:'instant'}));
   await wait(500);
   let xml=dump();
   if(!xml.includes(name)){await wait(600);xml=dump()}
   const row=xml.match(/<node [^>]+>/g)?.find(line=>line.includes('"'+name+'"'));
   console.log('ANDROID native',name,!!row,row?.match(/enabled="[^"]+"/)?.[0],row?.match(/class="[^"]+"/)?.[0],xml.length);
   if(!row)console.log('Android labels',xml.match(/(?:content-desc|text)="[^"]+"/g)?.slice(0,40));
   return row;
  };
  await press('gameMenu');
  const entry=button(await tree(),'Organizar a mão');
  assert.equal(entry.expanded,false);
  await press('organizeHand');
  let a=await tree();
  assert.equal(button(a,'Organizar a mão').expanded,true);
  assert.ok(a.some(n=>n.name==='Naipe'&&n.role==='combobox'&&n.focused));
  assert.ok(a.some(n=>n.name==='Ordem neste naipe'&&n.role==='combobox'));
  assert.equal(button(a,'Aplicar').disabled,true);
  assert.equal(button(a,'Adiantar naipe').disabled,true);
  assert.ok(!button(a,'Atrasar naipe').disabled);
  assert.ok(!a.some(n=>n.name==='Atrasar carta'));
  const off=await platform('applyOrder','Aplicar');
  await press('suitLater');
  assert.ok(!button(await tree(),'Aplicar').disabled);
  assert.match(await q('orderStatus').innerText(),/copas, 2 de 4/i);
  await press('suitEarlier');
  assert.equal(button(await tree(),'Aplicar').disabled,true);
  await q('orderMode').selectOption('free');
  await press('cardLater');
  a=await tree();
  assert.ok(a.some(n=>n.role==='status'&&n.live==='polite'&&n.atomic));
  assert.match(await q('orderStatus').innerText(),/quatro de copas, 2 de 2/);
  assert.equal(button(a,'Atrasar carta').disabled,true);
  assert.ok(!button(a,'Adiantar carta').disabled);
  assert.ok(!button(a,'Aplicar').disabled);
  console.log('ANDROID AX: named selectors, unique controls, polite position, disabled and enabled states verified');
  const on=await platform('applyOrder','Aplicar');
  await press('applyOrder');
  const expected=['sete de copas','quatro de copas','dois de ouros','seis de ouros','rei de ouros','dois de espadas','cinco de espadas','valete de espadas','ás de espadas'];
  a=await tree();
  const actual=a.filter(n=>n.role==='button'&&expected.includes(n.name));
  console.log('ANDROID AX hand:',actual.map(n=>n.name).join(', '),'focus',actual.find(n=>n.focused)?.name);
  assert.deepEqual(actual.map(n=>n.name),expected);
  assert.ok(actual[0].focused);
  assert.ok(!a.some(n=>n.name==='Aplicar'||n.name==='Atrasar carta'));
  await page.locator('#hand button').first().evaluate(e=>e.scrollIntoView({block:'center'}));
  const native=dump();
  if(!mobile){
   console.log('ANDROID native hand:',expected.filter(n=>native.includes(n)));
   assert.ok(off?.includes('enabled="false"')&&on?.includes('enabled="true"'),'Native Android Apply states');
   assert.ok(native.includes('sete de copas')&&native.indexOf('sete de copas')<native.indexOf('quatro de copas'),'Native Android reordered cards');
  }
  await page.locator('#hand button').first().evaluate(b=>b.click());
  assert.equal(await page.locator('#confirmText').textContent(),'Confirmas jogar sete de copas?');
  await press('no');
  assert.ok(await page.evaluate(()=>!pendingCard&&state.hand.length===9));
  console.log('ANDROID tested: buttons only, no dragging. Reordered, corrected and preserved nine cards.');
  if(!mobile){
   const reader='com.google.android.marvin.talkback';
   const installed=shell('pm path '+reader).includes('package:');
   console.log('ANDROID bundled TalkBack:',installed);
   if(installed){
    shell('settings put secure enabled_accessibility_services '+reader+'/com.google.android.marvin.talkback.TalkBackService');
    shell('settings put secure accessibility_enabled 1');
    await wait(6000);
    console.log('ANDROID enabled',shell('settings get secure enabled_accessibility_services'));
    console.log('ANDROID foreground',shell('dumpsys window | grep mCurrentFocus').slice(0,240));
    console.log('ANDROID accessibility',shell('dumpsys accessibility | grep -iE "touchExplorationEnabled|Bound services|TalkBackService"').slice(0,600));
   }
  }
 }finally{server.kill();await device?.close();await browser?.close()}
}
test().catch(error=>{console.error(error);process.exitCode=1});

