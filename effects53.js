'use strict';
/* Short original synthesized cues. No downloaded recordings, no speech interruption. */
(() => {
const $=id=>document.getElementById(id);
const label=document.createElement('label');label.className='check';
const checkbox=document.createElement('input');checkbox.type='checkbox';checkbox.id='soundEffects';
label.append(checkbox,document.createTextNode(' Efeitos sonoros do jogo'));
$('settingsMenu').append(label);
let enabled=true;try{enabled=localStorage.getItem('bisca-effects')!=='0'}catch{}
checkbox.checked=enabled;
checkbox.onchange=()=>{enabled=checkbox.checked;try{localStorage.setItem('bisca-effects',enabled?'1':'0')}catch{}};
const vibrationLabel=document.createElement('label');vibrationLabel.className='check';
const vibrationCheck=document.createElement('input');vibrationCheck.type='checkbox';vibrationCheck.id='vibrationEffects';
vibrationLabel.append(vibrationCheck,document.createTextNode(' Vibração ao jogar cartas e no fim da partida'));
$('settingsMenu').append(vibrationLabel);
let vibrationEnabled=true;try{vibrationEnabled=localStorage.getItem('bisca-vibration')!=='0'}catch{}
vibrationCheck.checked=vibrationEnabled;
vibrationCheck.onchange=()=>{vibrationEnabled=vibrationCheck.checked;try{localStorage.setItem('bisca-vibration',vibrationEnabled?'1':'0')}catch{}};
function vibrate(pattern){if(vibrationEnabled&&navigator.vibrate)try{navigator.vibrate(pattern)}catch{}}

 // Independent, original quiet instrumental loop, only during active play.
 const musicButtons=[$('backgroundMusicMenu'),$('backgroundMusicGame')];
 let musicEnabled=true;try{musicEnabled=localStorage.getItem('bisca-music')!=='0'}catch{}
 const musicLabels={'pt-PT':['Música de fundo','ligada','desligada'],en:['Background music','on','off'],es:['Música de fondo','activada','desactivada'],fr:['Musique de fond','activée','désactivée'],de:['Hintergrundmusik','an','aus'],ja:['BGM','オン','オフ'],'zh-CN':['背景音乐','开启','关闭'],ar:['موسيقى الخلفية','مفعّلة','متوقفة'],it:['Musica di sottofondo','attiva','disattivata'],pl:['Muzyka w tle','włączona','wyłączona']};
 function renderMusicButtons(){const [label,on,off]=musicLabels[document.documentElement.lang]||musicLabels['pt-PT'];musicButtons.forEach(b=>{b.textContent=label+': '+(musicEnabled?on:off);b.setAttribute('aria-label',label);b.setAttribute('aria-pressed',String(musicEnabled));});}
 renderMusicButtons();document.addEventListener('bisca:language',renderMusicButtons);
 let musicContext=null,musicGain=null,musicTimer=null,musicPlaying=false,musicStep=0;
 const musicNotes=[261.63,329.63,392,329.63,220,261.63,329.63,261.63,174.61,261.63,349.23,261.63,196,293.66,392,293.66];
 function stopMusic(){if(musicTimer!==null)clearInterval(musicTimer);musicTimer=null;if(musicGain&&musicContext)musicGain.gain.setTargetAtTime(0,musicContext.currentTime,.025);}
 function musicTick(){if(!musicContext||musicContext.state!=='running'||!musicPlaying||!musicEnabled||document.hidden)return;
 const t=musicContext.currentTime,o=musicContext.createOscillator(),g=musicContext.createGain();
 o.type='sine';o.frequency.value=musicNotes[musicStep++%musicNotes.length];g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(.018,t+.12);g.gain.exponentialRampToValueAtTime(.0001,t+1.25);o.connect(g);g.connect(musicGain);o.start(t);o.stop(t+1.3);}
 function syncMusic(){if(!musicPlaying||!musicEnabled||document.hidden){stopMusic();return;}try{
 if(!musicContext){musicContext=new (window.AudioContext||window.webkitAudioContext)();musicGain=musicContext.createGain();musicGain.gain.value=0;musicGain.connect(musicContext.destination);}
 if(musicContext.state==='suspended')musicContext.resume().catch(()=>{});
 musicGain.gain.setTargetAtTime(.55,musicContext.currentTime,.05);
 if(musicTimer===null){musicTick();musicTimer=setInterval(musicTick,900);}
 }catch{}}
 musicButtons.forEach(button=>button.addEventListener('click',()=>{musicEnabled=!musicEnabled;try{localStorage.setItem('bisca-music',musicEnabled?'1':'0')}catch{}renderMusicButtons();syncMusic();}));
 document.addEventListener('bisca:state',e=>{musicPlaying=e.detail.current?.phase==='play';syncMusic();});
 document.addEventListener('bisca:return-home',()=>{musicPlaying=false;stopMusic();});
 document.addEventListener('visibilitychange',syncMusic);
 document.addEventListener('click',syncMusic,true);
 document.addEventListener('keydown',syncMusic,true);

const profileLabel=document.createElement('label');
const profileSelect=document.createElement('select');
profileSelect.id='soundProfile';
profileLabel.htmlFor=profileSelect.id;
const profileNames={'pt-PT':['Perfil sonoro','Completo','Discreto','Essencial'],en:['Sound profile','Full','Quiet','Essential'],es:['Perfil sonoro','Completo','Discreto','Esencial'],fr:['Profil sonore','Complet','Discret','Essentiel'],de:['Klangprofil','Vollständig','Leise','Wesentlich'],it:['Profilo sonoro','Completo','Discreto','Essenziale'],pl:['Profil dźwięku','Pełny','Cichy','Podstawowy'],ja:['サウンド設定','すべて','控えめ','必要のみ'],'zh-CN':['声音模式','完整','安静','必要'],ar:['نمط الصوت','كامل','هادئ','أساسي']};
let soundProfile='full';
try{const saved=localStorage.getItem('bisca-sound-profile');if(['full','quiet','essential'].includes(saved))soundProfile=saved;}catch{}
function renderProfile(){
 const names=profileNames[document.documentElement.lang]||profileNames['pt-PT'];
 profileLabel.textContent=names[0];
 profileSelect.replaceChildren();
 ['full','quiet','essential'].forEach((value,i)=>{const option=document.createElement('option');option.value=value;option.textContent=names[i+1];profileSelect.append(option);});
 profileSelect.value=soundProfile;
}
$('settingsMenu').append(profileLabel,profileSelect);
renderProfile();
document.addEventListener('bisca:language',renderProfile);
profileSelect.addEventListener('change',()=>{soundProfile=profileSelect.value;try{localStorage.setItem('bisca-sound-profile',soundProfile)}catch{}});
let ctx=null;
function effectVolume(){try{return Math.max(0,Math.min(1,Number(localStorage.getItem('bisca-effects-volume')??80)/100*(soundProfile==='quiet'?.5:1)))}catch{return .8}}
function audio(){if(!enabled||effectVolume()===0)return null;try{if(!ctx)ctx=new (window.AudioContext||window.webkitAudioContext)();if(ctx.state==='suspended')ctx.resume().catch(()=>{});return ctx}catch{return null}}
document.addEventListener('pointerdown',()=>{if(enabled)audio()},{once:true});
document.addEventListener('keydown',()=>{if(enabled)audio()},{once:true});
// TalkBack often activates controls via synthetic click, without pointerdown.
document.addEventListener('click',()=>{if(enabled)audio()},true);
function tone(frequency,start,duration,kind='sine',volume=.045){
 const a=audio();if(!a||a.state!=='running')return;
 const oscillator=a.createOscillator(),gain=a.createGain();
 oscillator.type=kind;oscillator.frequency.setValueAtTime(frequency,a.currentTime+start);
 gain.gain.setValueAtTime(.0001,a.currentTime+start);
 gain.gain.exponentialRampToValueAtTime(Math.max(.0001,volume*1.3*effectVolume()),a.currentTime+start+.015);
 gain.gain.exponentialRampToValueAtTime(.0001,a.currentTime+start+duration);
 oscillator.connect(gain);gain.connect(a.destination);
 oscillator.start(a.currentTime+start);oscillator.stop(a.currentTime+start+duration+.01);
}
// A short, original filtered-noise impact: paper/card slapping felt rather than a beep.
let cardBuffer=null;
function cardSlap(strong=false){
 const a=audio();if(!a||a.state!=='running')return;
 if(!cardBuffer){
  cardBuffer=a.createBuffer(1,Math.ceil(a.sampleRate*.15),a.sampleRate);
  const data=cardBuffer.getChannelData(0);
  for(let i=0;i<data.length;i++)data[i]=(Math.random()*2-1)*(1-i/data.length);
 }
 const now=a.currentTime,src=a.createBufferSource(),filter=a.createBiquadFilter(),gain=a.createGain();
 src.buffer=cardBuffer;filter.type='lowpass';filter.frequency.setValueAtTime(2100,now);
 filter.frequency.exponentialRampToValueAtTime(strong?430:550,now+.11);
 gain.gain.setValueAtTime(.0001,now);
 gain.gain.exponentialRampToValueAtTime(Math.max(.0001,(strong ? .37 : .30)*effectVolume()),now+.008);
 gain.gain.exponentialRampToValueAtTime(.0001,now+.13);
 src.connect(filter);filter.connect(gain);gain.connect(a.destination);
 src.start(now);src.stop(now+.14);
}
// Generated sounds use the same accessible, persistent effects-volume and mute settings.
function ready(play){
 const a=audio();if(!a)return;
 if(a.state==='running'){play();return;}
 const started=Date.now();
 a.resume().then(()=>{if(enabled&&a.state==='running'&&Date.now()-started<1200)play();}).catch(()=>{});
}
// Keep paper and match effects separate. They share the original local
// volume, sound profile and audio context, without touching speech or music.
const samples=new Map(),sampleNames=['riffle','gather','applause','boo'];
const paper={version:0},crowd={version:0};
function loadSample(a,name){
 if(!samples.has(name)){
  const decoded=fetch('/'+name+'.mp3').then(r=>{
   if(!r.ok)throw Error('Missing game sound');
   return r.arrayBuffer();
  }).then(data=>a.decodeAudioData(data)).catch(()=>{samples.delete(name);return null});
  samples.set(name,decoded);
 }
 return samples.get(name);
}
function stopSample(channel){
 channel.version++;
 if(channel.source){try{channel.source.stop()}catch{}channel.source=null;}
}
function stopSamples(){stopSample(paper);stopSample(crowd)}
function warmSamples(){
 if(soundProfile==='essential'||!enabled)return;
 const a=audio();
 if(a?.decodeAudioData)for(const name of sampleNames)loadSample(a,name);
}
document.addEventListener('bisca:table-entry',warmSamples);
document.addEventListener('pointerdown',warmSamples,{once:true});
function playSample(channel,name){
 stopSample(channel);
 if(!sampleNames.includes(name)||soundProfile==='essential'||document.hidden)return;
 const a=audio();if(!a?.decodeAudioData)return;
 const version=channel.version,deadline=performance.now()+(channel===crowd?120:360);
 loadSample(a,name).then(buffer=>{
  if(version!==channel.version||document.hidden||!enabled||!effectVolume()||
     soundProfile==='essential'||a.state!=='running')return;
  if(!buffer||performance.now()>deadline){
   if(channel===crowd&&performance.now()<deadline+450)(name==='applause'?applause:boo)();
   return;
  }
  const src=a.createBufferSource(),gain=a.createGain();
  src.buffer=buffer;
  gain.gain.value=effectVolume()*($('audio').checked ? .28 : .49);
  src.connect(gain);gain.connect(a.destination);
  src.onended=()=>{if(channel.source===src)channel.source=null;src.disconnect();gain.disconnect()};
  channel.source=src;src.start();
 }).catch(()=>{});
}
document.addEventListener('bisca:paper',e=>playSample(paper,e.detail));
document.addEventListener('bisca:return-home',stopSamples);
document.addEventListener('visibilitychange',()=>{if(document.hidden)stopSamples()});
for(const control of [checkbox,profileSelect])control.addEventListener('change',stopSamples);
$('effectsVolume').addEventListener('input',stopSamples);
function noiseImpact(start,duration,frequency,volume,kind='bandpass'){
 const a=audio();if(!a||a.state!=='running')return;
 const buffer=a.createBuffer(1,Math.ceil(a.sampleRate*duration),a.sampleRate),data=buffer.getChannelData(0);
 for(let i=0;i<data.length;i++){const t=i/data.length;data[i]=(Math.random()*2-1)*Math.pow(1-t,2);}
 const src=a.createBufferSource(),gain=a.createGain(),filter=a.createBiquadFilter(),now=a.currentTime+start;
 src.buffer=buffer;filter.type=kind;filter.frequency.value=frequency;filter.Q.value=.75;
 gain.gain.value=volume*effectVolume();src.connect(filter);filter.connect(gain);gain.connect(a.destination);src.start(now);
}
function diceRoll(impacts=[0,.25,.44,.58,.68,.75,.80]){
 // Short resin clicks over a softer thud, timed to the diminishing bounces.
 impacts.forEach((t,i)=>{
  const energy=[.73,1,.76,.56,.4,.27,.15][i],pitch=1+(Math.random()-.5)*.16;
  noiseImpact(t,.039,2450*pitch,.36*energy);
  noiseImpact(t,.06,670*pitch,.28*energy,'lowpass');
  tone(325*pitch,t,.042,'sine',.055*energy);
  if(i<4)noiseImpact(t+.013,.018,3650*pitch,.15*energy);
 });
}
function applause(){
 for(let i=0;i<34;i++)noiseImpact(.055*i+(i%3)*.008,.12,1300+(i%5)*280,.31*(1-i/48));
}
function boo(){
 // Layered, descending, rounded voices simulate a brief crowd boo.
 [0,.065,.13].forEach((t,i)=>{
  tone(160+i*13,t,1.62,'triangle',.065);
  tone(320+i*26,t,1.56,'sine',.027);
  tone(480+i*39,t,1.5,'sine',.014);
 });
}
function cue(type,impacts,seriesEnd=false){
 if(type==='card')vibrate(45);
 if(type==='win')vibrate([90,65,90,65,150]);
 if(type==='lose')vibrate([170,100,170]);
 if(soundProfile==='essential'&&['start','dice','win','lose','draw'].includes(type))return;
 ready(()=>{
  if(type==='start'){
   [392,494,587,659,587,784,659,523].forEach((f,i)=>{tone(f,i*.16,.23,'triangle',.083);tone(f/2,i*.16,.25,'sine',.035)});
  }
  if(type==='card'||type==='reply'){
   const strong=type==='reply'&&soundProfile!=='essential';
   cardSlap(strong);
   noiseImpact(.005,.07,3600,.29,'highpass');
   tone(strong ? 86 : 100,0,strong ? .085 : .065,'triangle',strong ? .09 : .07);
  }
  if(type==='win')seriesEnd?playSample(crowd,'applause'):applause();
  if(type==='lose')seriesEnd?playSample(crowd,'boo'):boo();
  if(type==='draw'){tone(392,0,.25,'triangle',.05);tone(494,.19,.25,'triangle',.05);}
  if(type==='dice')diceRoll(impacts);
 });
}
document.addEventListener('bisca:dice-roll',e=>cue('dice',e.detail?.impacts));
document.addEventListener('bisca:winning-reply',e=>{
 // One landing. Preserve the winner's three-pulse signal for nonvisual play.
 vibrate(e.detail.won?[65,55,50,55,50]:65);
 cue('reply');
 if(document.body.classList.contains('bisca-no-motion')||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
 const felt=$('casinoSurface');
 felt.classList.add('reply-impact');
 setTimeout(()=>felt.classList.remove('reply-impact'),200);
});
const animalLabel=document.createElement('label');animalLabel.className='check';
const animalCheck=document.createElement('input');animalCheck.type='checkbox';animalCheck.id='animalEffects';
try{animalCheck.checked=localStorage.getItem('bisca-animals')!=='0'}catch{animalCheck.checked=true}
animalLabel.append(animalCheck,document.createTextNode(' Animações do macaco e do leão'));$('settingsMenu').append(animalLabel);
animalCheck.onchange=()=>{try{localStorage.setItem('bisca-animals',animalCheck.checked?'1':'0')}catch{}};
document.addEventListener('bisca:table-entry',()=>{
 // Reuse the menu controls so the displayed and persisted choices agree.
 for(const control of [checkbox,vibrationCheck,animalCheck]){
  control.checked=true;
  control.onchange();
 }
 musicEnabled=true;
 save('bisca-music','1');
 renderMusicButtons();
 soundProfile='full';
 profileSelect.value=soundProfile;
 save('bisca-sound-profile',soundProfile);
 const volume=$('effectsVolume');
 if(!(Number(volume.value)>0)){
  volume.value=volume.defaultValue||'80';
  save('bisca-effects-volume',volume.value);
 }
});
document.addEventListener('bisca:animal',e=>{
 if(!animalCheck.checked)return;
 const won=e.detail.won;
 const animal=document.createElement('span');animal.className='trick-animal-pair';animal.setAttribute('aria-hidden','true');
 for(const isWinner of [!won,won]){const face=document.createElement('span');face.className='trick-animal '+(isWinner?'monkey':'lion');face.textContent=isWinner?'🐵😄':'🦁😠';animal.append(face);}
 $('board').append(animal);
 setTimeout(()=>animal.remove(),550);
 if(soundProfile==='essential')return;
 ready(()=>{
  if(won){[560,430,650,490,580].forEach((f,i)=>{tone(f,i*.09,.07,'triangle',.065);noiseImpact(i*.09,.075,1400,.09);});}
  else{[110,88,68].forEach((f,i)=>{tone(f,i*.11,.19,'sawtooth',.060);noiseImpact(i*.11,.19,340,.16,'lowpass');});}
 });
});
let sounded=new Set();
let room=null,hand=null,finished=false,turnKey='',turnStart=0,turnTimer=null;
function clearTurn(){if(turnTimer!==null)clearTimeout(turnTimer);turnTimer=null;turnKey='';}
function turnCue(){
 if(!turnKey||document.hidden||!state||state.phase!=='play'||state.turn!==state.seat||recovering){clearTurn();return;}
 const urgent=Date.now()-turnStart>=10000;
 tone(urgent?740:540,0,.13,'sine',urgent?.055:.023);
 if(urgent)tone(850,.22,.11,'sine',.04);
 turnTimer=setTimeout(turnCue,urgent?1800:Math.min(4500,Math.max(1,10000-(Date.now()-turnStart))));
}
function monitorTurn(s){
 if(!s||s.phase!=='play'||s.turn!==s.seat||document.hidden){clearTurn();return;}
 const key=[s.id,s.hand_no,s.event].join(':');
 if(key===turnKey)return;
 clearTurn();turnKey=key;turnStart=Date.now();
 // Gentle audible alert follows the turn; the 10-second escalation is capped.
 turnCue();
}
document.addEventListener('visibilitychange',()=>{if(document.hidden)clearTurn();else monitorTurn(state);});

document.addEventListener('bisca:state',event=>{
 const s=event.detail.current,prev=event.detail.previous,reply=event.detail.winningReply;
 if(s?.phase!=='match_end'||s.match_id!==prev?.match_id)stopSample(crowd);
 monitorTurn(s);
 if(!s||s.phase==='waiting')return;
 const roomKey=s.id,handKey=s.hand_no;
 const sameRoom=prev&&prev.id===roomKey;
 const newHand=sameRoom&&prev.hand_no!==handKey&&s.phase==='play';
 const firstHand=sameRoom&&['waiting','dice'].includes(prev.phase)&&s.phase==='play';
 if(room!==roomKey||hand!==handKey){room=roomKey;hand=handKey;finished=false;sounded.clear();}
 if(newHand||firstHand||(!prev&&s.phase==='play'))cue('start');
 if(Array.isArray(s.table)){
  const played=[...(s.last_trick?.cards||[]),...s.table];
  let stagger=0;
  for(const t of played){
   const key=t.seat+':'+t.card;if(sounded.has(key))continue;sounded.add(key);
   // The same reply also occurs in last_trick. Both copies share one cue.
   if(t.card===reply?.card)continue;
   if(sameRoom&&(prev.hand_no===handKey||prev.phase==='dice')){const delay=stagger++*105;if(delay)setTimeout(()=>{if(room===roomKey&&hand===handKey)cue('card');},delay);else cue('card');}
  }
 }
 if((s.phase==='hand_end'||s.phase==='match_end')&&!finished&&s.score&&typeof s.seat==='number'){
  finished=true;
  const seriesEnd=s.phase==='match_end'&&['best3','best5','best7'].includes(s.match_mode);
  const points=seriesEnd?s.wins:(s.result?.points||s.score);
  const won=points[s.seat]>points[1-s.seat];
  cue(points[s.seat]===points[1-s.seat]?'draw':won?'win':'lose',null,seriesEnd);
  if(won&&!document.body.classList.contains('bisca-no-motion')&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
   const board=$('board');if(board){board.classList.remove('celebrate');void board.offsetWidth;board.classList.add('celebrate');}
  }
 }
});
document.addEventListener('bisca:return-home',()=>{room=null;hand=null;finished=false;sounded.clear();clearTurn();});
})();


