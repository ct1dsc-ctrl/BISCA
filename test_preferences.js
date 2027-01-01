'use strict';
// Exercise the production scripts in a minimal DOM/storage test double.
// The game engine and preferences are real; native browser/Android behavior is separate.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

function boot(storage=new Map(),supportsVoice=true){
 const byId=new Map(),listeners=new Map(),recognizers=[];
 class El{
  constructor(tag='div'){this.tagName=tag;this.children=[];this.attrs=new Map();this.style={};this.dataset={};this.hidden=false;this.checked=false;this.textContent='';this.value='';this.parentElement={before(){}};this._classes=new Set();this.classList={add:x=>this._classes.add(x),remove:x=>this._classes.delete(x),contains:x=>this._classes.has(x),toggle:(x,v)=>v?this._classes.add(x):this._classes.delete(x)};}
  set id(v){this._id=v;byId.set(v,this)} get id(){return this._id}
  append(...nodes){this.children.push(...nodes)}
  replaceChildren(...nodes){this.children=nodes}
  addEventListener(){}
  setAttribute(a,v){this.attrs.set(a,String(v))}
  getAttribute(a){return this.attrs.get(a)||null}
  after(){}
  cloneNode(deep){const copy=new El(this.tagName);copy.textContent=this.textContent;if(deep)copy.children=this.children.map(n=>n.cloneNode?.(true)??n);return copy;}
  before(){}
  querySelector(){return new El()}
  focus(){}
  close(){this.open=false}
 }
 function get(id){if(!byId.has(id)){const e=new El();e.id=id;}return byId.get(id)}
 get('language').options=['pt-PT','en','es','fr','de','ja','zh-CN','ar','it','pl'].map(value=>({value,textContent:value}));
 for(const id of ['leavePanel','settingsMenu','game','lobby','board'])get(id).hidden=true;
 const document={getElementById:get,createElement:tag=>new El(tag),createTextNode:t=>t,querySelector:q=>q==='dialog[open]'?null:new El(),body:new El('body'),documentElement:new El('html'),hidden:false,
   addEventListener:(name,fn)=>{if(!listeners.has(name))listeners.set(name,[]);listeners.get(name).push(fn)},
   dispatchEvent:e=>{for(const f of listeners.get(e.type)||[])f(e)}};
 class SpeechRecognition{constructor(){recognizers.push(this)}start(){this.started=true;}abort(){this.aborted=true;}}
 const localStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)};
 const window={addEventListener(){}};
 if(supportsVoice)window.SpeechRecognition=SpeechRecognition;
 const context=vm.createContext({document,window,localStorage,navigator:{},location:{href:'https://bisca.invalid/',pathname:'/'},history:{replaceState(){}},URL,
  Event:class{constructor(type){this.type=type}},CustomEvent:class{constructor(type,options){this.type=type;this.detail=options.detail}},
  matchMedia:()=>({matches:false}),setTimeout:()=>1,clearTimeout(){},setInterval(){},console});
 for(const script of ['locales55.js','app.js','ui53.js','effects53.js'])vm.runInContext(fs.readFileSync(script,'utf8'),context,{filename:script});
 return {storage,get,recognizers,run:source=>vm.runInContext(source,context)};
}
function choose(box,id,checked){const e=box.get(id);e.checked=checked;e.onchange();}
const first=boot();
assert.deepEqual(Array.from(first.run('Object.keys(botButtons)')),['learning','easy','medium','hard','expert']);
assert.equal(first.get('autoVoice').checked,false,'Voice must not be enabled without explicit consent');
first.get('language').value='fr';first.get('language').onchange();
choose(first,'audio',true);choose(first,'autoVoice',true);choose(first,'soundEffects',false);
choose(first,'vibrationEffects',false);choose(first,'reduceMotion',true);choose(first,'autoFocusHand',true);
first.run("selectBotDifficulty('expert',true)");
assert.equal(first.recognizers.length,0,'Enabling the preference in the lobby cannot open the microphone');
first.run("session={room:'old-room',token:'old-token'};save('bisca-session',JSON.stringify(session));state={phase:'play',turn:0,seat:0,legal:['copas:A']};gameTimer=null;syncAutoVoice()");
assert.equal(first.recognizers.length,1);assert.equal(first.recognizers[0].started,true);
first.run("returnToLobby('Saíste da mesa.')");
assert.equal(first.storage.has('bisca-session'),false);
assert.equal(first.recognizers[0].aborted,true);
assert.equal(first.run('session===null&&state===null'),true);
assert.equal(first.get('autoVoice').checked,true);
first.run('syncAutoVoice()');
assert.equal(first.recognizers.length,1,'Leaving must not reopen the microphone');
const restarted=boot(first.storage);
assert.equal(restarted.get('language').value,'fr');
assert.equal(restarted.get('audio').checked,true);
assert.equal(restarted.get('autoVoice').checked,true);
assert.equal(restarted.get('soundEffects').checked,false);
assert.equal(restarted.get('vibrationEffects').checked,false);
assert.equal(restarted.get('reduceMotion').checked,true);
assert.equal(restarted.get('autoFocusHand').checked,true);
assert.equal(restarted.run('botDifficulty'),'expert');
assert.equal(restarted.run("botButtons.expert.getAttribute('aria-pressed')"),'true');
assert.equal(restarted.run('session===null&&state===null'),true);
assert.equal(restarted.recognizers.length,0);
restarted.run("disableAutomatic('Permissão indisponível.');syncAutoVoice()");
assert.equal(restarted.storage.get('bisca-auto-voice'),'1','Runtime permission failure must not erase the selected preference');
assert.equal(restarted.recognizers.length,0);
const unsupported=boot(first.storage,false);
assert.equal(unsupported.get('autoVoice').disabled,true);
assert.equal(unsupported.storage.get('bisca-auto-voice'),'1');
choose(restarted,'autoVoice',false);
assert.equal(boot(first.storage).get('autoVoice').checked,false,'An explicit opt-out must persist');
first.storage.set('bisca-bot-difficulty','invalid');
assert.equal(boot(first.storage).run('botDifficulty'),'medium','Unknown difficulty returns to safe default');
for(const [locale,title,card] of [
 ['ja','ゲームを開始','ハートのエース'],['zh-CN','开始游戏','红桃A'],['ar','ابدأ اللعب','آس قلوب'],
 ['it','Inizia partita','asso di cuori'],['pl','Rozpocznij grę','as kier']]){
 const box=boot();box.get('language').value=locale;box.get('language').onchange();
 assert.equal(box.get('startGame').textContent,title);
 assert.equal(box.run("label('copas:A')"),card);
 assert.equal(box.run('document.documentElement.dir'),locale==='ar'?'rtl':'ltr');
 assert.equal(boot(box.storage).get('language').value,locale);
}
console.log('Preferências: guardar, sair, reabrir, opt-in/opt-out, microfone parado e sessão independente: OK.');

// Passive hand information in backward traversal order, including a hand
// without hearts. The actual card container must only contain cards.
{
 const box=boot(),html=fs.readFileSync('index.html','utf8');
 const block=html.slice(html.indexOf('id="handHint"'),html.indexOf('id="namesAccessible"'));
 const ids=Array.from(block.matchAll(/id="([^"]+)"/g),m=>m[1]).reverse();
 assert.deepEqual(ids,['hand','handTurn','handOpponent','handTrump','handHint']);
 assert.match(block,/<div id="hand" class="cards"><\/div>/);
 for(const id of ids.slice(1,4)){
  const tag=block.match(new RegExp('<p id="'+id+'"[^>]*>'))[0];
  assert.ok(tag.includes('visually-hidden')&&tag.includes('tabindex="-1"')&&!tag.includes('aria-live'));
 }
 const read=()=>ids.slice(1,4).map(box.get).filter(e=>!e.hidden).map(e=>e.textContent);
 const refresh=()=>box.run('updateHandReading(state)');
 const turn=box.get('turn'),trump=box.get('trump');
 box.run("state={phase:'play',hand:['ouros:2'],trump:'paus',exposed:'paus:7'}");
 turn.textContent='É a vez do adversário.';trump.textContent=box.run('trumpText()');
 refresh();
 assert.deepEqual(read(),[turn.textContent,trump.textContent]);
 const other='Última carta do adversário: ás de ouros.';
 box.run("lastOpponentCard='ouros:A';lastOpponentLine.textContent='"+other+"'");
 turn.textContent='É a tua vez de jogar.';refresh();
 assert.deepEqual(read(),[turn.textContent,other,trump.textContent]);
 assert.equal(box.run('gameQueue.length'),0);
 const node=box.get('handTurn');let writes=0,txt=node.textContent;
 Object.defineProperty(node,'textContent',{get:()=>txt,set:v=>{writes++;txt=v;}});
 refresh();assert.equal(writes,0,'Polling may not replace an unchanged reading target');
 box.run("state.exposed=null");trump.textContent=box.run('trumpText()');
 turn.textContent='Jogo em pausa.';refresh();
 assert.deepEqual(read(),['Jogo em pausa.',other,'Trunfo: paus.']);
 box.run("state.phase='trick'");turn.textContent=' ';refresh();
 assert.deepEqual(read(),[other,'Trunfo: paus.']);
 box.run("state.phase='hand_end'");refresh();assert.deepEqual(read(),[]);
 box.run("state.phase='play';lastOpponentCard=null");turn.textContent='É a tua vez de jogar.';refresh();
 assert.deepEqual(read(),[turn.textContent,trump.textContent]);
 console.log('Leitura junto à mão, sem repetição ou avisos extra: OK.');
}

// A hand can end on a draw or before the last zero-value cards are played.
{
 const box=boot(),btn=box.get('startNextHand');
 let focusCount=0;
 btn.focus=()=>{focusCount++;box.run("document.activeElement=$('startNextHand')")};
 box.run(`session={room:'table'};state={id:'table',match_id:'a',phase:'hand_end',hand_no:2,
  match_mode:'five',seat:0,hand:[],legal:[],score:[2,1],result:{points:[60,60],gained:[0,0],early:true}};
  renderResult(state,null)`);
 const text=box.get('result').textContent;
 assert.match(text,/empatado.*Tu 60, adversário 60.*tu 0, adversário 0.*tu 2, adversário 1.*antecipado/);
 assert.equal(btn.hidden,false);
 box.run("document.activeElement=$('reviewHand');renderResult(state,state)");
 assert.equal(focusCount,1);
 assert.equal(box.run('document.activeElement.id'),'reviewHand');
 box.run("autoVoice.checked=true;window.biscaCallActive=true");
 assert.equal(box.run('autoEligible()'),false);
 box.run("window.biscaCallActive=false");
 assert.equal(box.run('autoEligible()'),true);
 box.run("let calls=[];api=(action,data)=>calls.push({action,...data});parseVoice('Não iniciar novo jogo',true)");
 assert.equal(box.run('calls.length'),0);
 box.run("parseVoice('Iniciar novo jogo!',true)");
 assert.deepEqual(JSON.parse(box.run('JSON.stringify(calls)')),[{action:'next',match_id:'a',hand_no:2}]);
 for(const lang of ['pt-PT','en','es','fr','de','ja','zh-CN','ar','it','pl']){
  box.run("activeGameLanguage='"+lang+"'");
  const caption=box.run("tr('Iniciar novo jogo')");
  if(lang!=='pt-PT')assert.notEqual(caption,'Iniciar novo jogo');
  assert.equal(box.run("normalizeVoiceCommand(tr('Iniciar novo jogo'))"),'proxima mao');
 }
 box.run("activeGameLanguage='pt-PT';state.phase='match_end';state.hand_no=5;renderResult(state,null)");
 assert.equal(btn.hidden,true);
 assert.match(box.get('result').textContent,/Ganhaste a partida/);
 assert.equal(focusCount,1);
 console.log('Resultado acessível, foco único e comando de voz entre jogos: OK.');
}

// Successful table entry resets effects, not voice consent or accessibility.
{
 const box=boot(new Map([['bisca-effects','0'],['bisca-vibration','0'],['bisca-music','0'],
  ['bisca-animals','0'],['bisca-reduce-motion','1'],['bisca-sound-profile','essential'],
  ['bisca-effects-volume','0'],['bisca-focus-hand','1'],['bisca-language','en']]));
 box.get('effectsVolume').value='0';
 box.run("document.dispatchEvent(new Event('bisca:table-entry'))");
 for(const id of ['soundEffects','vibrationEffects','animalEffects','autoFocusHand'])assert.equal(box.get(id).checked,true,id);
 for(const id of ['reduceMotion','autoVoice','audio'])assert.equal(box.get(id).checked,false,id);
 assert.equal(box.run("document.body.classList.contains('bisca-no-motion')"),false);
 assert.equal(box.get('soundProfile').value,'full');
 assert.equal(box.get('backgroundMusicMenu').getAttribute('aria-pressed'),'true');
 assert.equal(box.get('effectsVolume').value,'80');
 assert.equal(box.storage.get('bisca-effects-volume'),'80');
 assert.equal(box.recognizers.length,0);
 assert.match(box.get('preferencesNotice').textContent,/new table/);
 box.get('effectsVolume').value='35';
 box.run("document.dispatchEvent(new Event('bisca:table-entry'))");
 assert.equal(box.get('effectsVolume').value,'35');
 console.log('New table: effects enabled, accessibility and voice consent retained: OK.');
}
