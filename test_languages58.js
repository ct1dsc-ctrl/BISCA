'use strict';
// Chromium exposes accessible names and descriptions. Android speech is a separate device test.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {execFileSync}=require('node:child_process');
const frames=JSON.parse(execFileSync('python',['-c',[
 'import copy, json, server as g',
 'r,_=g.new_room("learning")',
 'g.begin_dice(r); g.start(r)',
 'r.update(turn=0, hands=[["copas:A","ouros:D"],["copas:7","paus:2"]],trump="paus",stock=[])',
 'a=copy.deepcopy(g.view(r,0)); g.play(r,0,"copas:A"); g.play(r,1,"copas:7")',
 'r["captured"]=[60,60]; g.collect_due(r, r["trick_deadline"])',
 'print(json.dumps([a,g.view(r,0)]))'
].join('\n')],{encoding:'utf8'}));
const locales=['pt-PT','en','es','fr','de','ja','zh-CN','ar','it','pl'];
const failures=[];
(async()=>{
 const browser=await chromium.launch();
 try{
  for(const [idx,lang] of locales.entries()){
   const page=await browser.newPage({viewport:{width:idx%2?360:390,height:830},isMobile:true,hasTouch:true});
   const issues=[];
   page.on('pageerror',e=>issues.push(e.message));
   try{
    await page.addInitScript(()=>{
     localStorage.setItem('bisca-music','0');
     window.SpeechRecognition=class{start(){this.onstart();this.onerror({error:'not-allowed'})}abort(){}};
    });
    await page.goto('http://127.0.0.1:8000/');
    await page.locator('#openMenu').click();
    await page.locator('#language').selectOption(locales[(idx+1)%10]);
    await page.locator('#closeMenu').click();
    await page.locator('#startGame').click();
    const results=await page.evaluate(({frames,lang})=>{
     const [a,z]=frames,errors=[];
     const expect=(ok,what)=>{if(!ok)errors.push(what)};
     const text=id=>$(id).textContent.trim();
     const select=code=>{$('language').value=code;$('language').dispatchEvent(new Event('change'))};
     select(lang);
     for(const el of document.querySelectorAll('#privateFeedback [data-t], #feedbackIntro, [data-t].creator-credit')){
      expect(el.innerText.trim()===tr(el.dataset.t||'Envia-nos uma sugestão ou crítica. O nome e o e-mail são facultativos. As respostas são privadas; evita incluir dados de outras pessoas.'),'feedback label '+el.id);
     }
     select(lang==='en'?'ja':'en');
     state=a;render(null);$('gameMenu').click();$('readSummary').click();
     select(lang);
     expect(document.documentElement.lang===lang&&document.documentElement.dir===(lang==='ar'?'rtl':'ltr'),'language');
     expect(text('offerBreak')===tr('Pausa'),'pause');
     expect(text('turn')===text('notice')&&text('handTurn')===text('turn'),'turn after language switch');
     expect($('gameMenu').textContent===text('openMenu'),'game menu');
     $('openHelp').click();
     const help=$('help').innerText;
     expect(help.includes(text('preferencesNotice')),'new table defaults');
     for(const key of ['O que mudou?','Rever a mão','Pedir conselho','Simular','Desforra','Iniciar novo jogo','Corrigir jogada','Reduzir animações visuais']){
      expect(help.includes(tr(key)),key+' missing in help');
      expect(lang==='pt-PT'||(key==='Simular'&&lang==='es')||tr(key)!==key,key+' not translated');
     }
     expect(!/\{\w+\}|undefined|\bNaN\b/.test(help),'help substitution');
     expect(['11','10','61','90','91','119','120','60','TalkBack'].every(n=>help.includes(n)),'rules or points');
     const cms=Array.from(guide58[lang][6].matchAll(/[«“「„]([^»”」“]+)[»”」“]/g),m=>m[1].trim());
     expect(cms.length===3&&cms.every(x=>window.tableQuery(normalizeVoiceCommand(x),false)),'help examples');
     expect(![...$('help').querySelectorAll('h3,p,button')].some(el=>el.clientWidth&&el.scrollWidth>el.clientWidth+3),'clipped guide');
     $('openHelp').click();render(a);
     $('readSummary').click();
     expect(text('notice').includes(trumpText())&&text('notice').includes(scoreText())&&text('notice').includes(text('turn')),'accessible summary');
     expect(new Set(Object.keys(symbols).flatMap(s=>Object.keys(names).map(r=>label(s+':'+r)))).size===40,'40 distinct cards');
     expect(a.hand.length===2&&a.hand.every((c,i)=>$('hand').children[i].getAttribute('aria-label')===label(c)),'card name');
     expect($('callAudio').getAttribute('aria-label')===tr('Iniciar chamada de voz')&&$('callVideo').getAttribute('aria-label')===tr('Iniciar videochamada'),'call names');
     $('rememberDevice').click();
     expect(text('notice')===tr('Este dispositivo ficará memorizado.'),'remember');
     $('voice').click();
     expect(text('notice')===tr('Não foi possível reconhecer a voz. Verifica a permissão do microfone.'),'microphone');
     if(lang!=='pt-PT')expect(!text('notice').includes('possível'),'microphone language');
     if(!$('settingsMenu').hidden)$('closeMenu').click();
     state=z;render(a);
     expect(document.activeElement===$('startNextHand'),'button focus');
     expect(text('startNextHand')===tr('Iniciar novo jogo')&&normalizeVoiceCommand(text('startNextHand'))==='proxima mao','next hand');
     expect(text('result').includes(tr('O jogo terminou empatado.'))&&text('result').includes('60'),'draw');
     return {errors,result:text('result'),button:text('startNextHand'),card:label('ouros:D'),back:text('closeMenu'),width:innerWidth};
    },{lang,frames});
    issues.push(...results.errors);
    const cdp=await page.context().newCDPSession(page);
    const {nodes}=await cdp.send('Accessibility.getFullAXTree');
    const focused=nodes.find(n=>n.role.value==='button'&&n.name.value===results.button);
    if(focused?.description?.value!==results.result||!focused?.properties?.some(p=>p.name==='focused'&&p.value.value))issues.push('accessibility tree');
    await cdp.detach();
    const score=await page.evaluate(()=>{
     $('gameMenu').click();$('showSheet').click();
     return {back:$('closeSheet').innerText,dialog:$('scoreSheet').open,tie:$('sheetRows').innerText.includes(tr('Empate')),label:tr('Empate')};
    });
    if(!score.dialog||!score.tie||score.back!==results.back||(!['pt-PT','es'].includes(lang)&&score.label==='Empate'))issues.push('score sheet '+JSON.stringify(score));
    if(lang==='es'&&results.card!=='Dama de Oros')issues.push('Spanish queen');
    console.log('LANG',lang,results.width,results.button,issues.length?JSON.stringify(issues):'OK');
   }catch(e){issues.push(e.message);console.log('LANG ERROR',lang,e.message.slice(0,480))}
   finally{await page.close()}
   if(issues.length)failures.push({lang,issues});
  }
  assert.deepEqual(failures,[]);
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
