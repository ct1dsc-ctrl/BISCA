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
let ctx=null;
function effectVolume(){try{return Math.max(0,Math.min(1,Number(localStorage.getItem('bisca-effects-volume')??80)/100))}catch{return .8}}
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
function cardSlap(){
 const a=audio();if(!a||a.state!=='running')return;
 if(!cardBuffer){
  cardBuffer=a.createBuffer(1,Math.ceil(a.sampleRate*.15),a.sampleRate);
  const data=cardBuffer.getChannelData(0);
  for(let i=0;i<data.length;i++)data[i]=(Math.random()*2-1)*(1-i/data.length);
 }
 const now=a.currentTime,src=a.createBufferSource(),filter=a.createBiquadFilter(),gain=a.createGain();
 src.buffer=cardBuffer;filter.type='lowpass';filter.frequency.setValueAtTime(2100,now);
 filter.frequency.exponentialRampToValueAtTime(550,now+.11);
 gain.gain.setValueAtTime(.0001,now);
 gain.gain.exponentialRampToValueAtTime(Math.max(.0001,.30*effectVolume()),now+.008);
 gain.gain.exponentialRampToValueAtTime(.0001,now+.13);
 src.connect(filter);filter.connect(gain);gain.connect(a.destination);
 src.start(now);src.stop(now+.14);
}
function cue(type){
 if(type==='card')vibrate(45);
 if(type==='win')vibrate([90,65,90,65,150]);
 if(type==='lose')vibrate([170,100,170]);
 if(type==='start'){[392,494,587].forEach((f,i)=>tone(f,i*.055,.35));}
 if(type==='card'){cardSlap();}
 if(type==='win'){for(let i=0;i<4;i++){tone(600+i*35,i*.11,.07,'triangle',.04);tone(820+i*40,i*.11+.025,.055,'triangle',.025);}}
 if(type==='lose'){tone(350,0,.19,'sawtooth',.025);tone(270,.16,.24,'sawtooth',.022);tone(190,.35,.18,'triangle',.025);}
}
const animalLabel=document.createElement('label');animalLabel.className='check';
const animalCheck=document.createElement('input');animalCheck.type='checkbox';animalCheck.id='animalEffects';
try{animalCheck.checked=localStorage.getItem('bisca-animals')!=='0'}catch{animalCheck.checked=true}
animalLabel.append(animalCheck,document.createTextNode(' Animações do macaco e do leão'));$('settingsMenu').append(animalLabel);
animalCheck.onchange=()=>{try{localStorage.setItem('bisca-animals',animalCheck.checked?'1':'0')}catch{}};
document.addEventListener('bisca:animal',e=>{
 if(!animalCheck.checked)return;
 const won=e.detail.won;
 const animal=document.createElement('span');animal.className='trick-animal '+(won?'monkey':'lion');animal.textContent=won?'🐵':'🦁';animal.setAttribute('aria-hidden','true');$('board').append(animal);
 setTimeout(()=>animal.remove(),550);
 if(won){[640,510,690,540].forEach((f,i)=>tone(f,i*.09,.075,'triangle',.055));}
 else{[115,90,70].forEach((f,i)=>tone(f,i*.11,.18,'sawtooth',.035));}
});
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
 const s=event.detail.current,prev=event.detail.previous;
 monitorTurn(s);
 if(!s||s.phase==='waiting')return;
 const roomKey=s.id,handKey=s.hand_no;
 const sameRoom=prev&&prev.id===roomKey;
 const newHand=sameRoom&&prev.hand_no!==handKey&&s.phase==='play';
 const firstHand=sameRoom&&['waiting','dice'].includes(prev.phase)&&s.phase==='play';
 if(room!==roomKey||hand!==handKey){room=roomKey;hand=handKey;finished=false;}
 if(newHand||firstHand||(!prev&&s.phase==='play'))cue('start');
 // Only sound newly played cards in the same hand, not the initial
 // snapshot received on reconnect or cards already lying on the table.
 if(sameRoom&&prev.hand_no===handKey&&Array.isArray(prev.table)&&Array.isArray(s.table)){
  const previousCards=new Set(prev.table.map(t=>t.seat+':'+t.card));
  for(const t of s.table){if(!previousCards.has(t.seat+':'+t.card))cue('card');}
 }
 if((s.phase==='hand_end'||s.phase==='match_end')&&!finished&&s.score&&typeof s.seat==='number'){
  finished=true;const won=s.result&&Array.isArray(s.result.points)?s.result.points[s.seat]>s.result.points[1-s.seat]:s.score[s.seat]>s.score[1-s.seat];cue(won?'win':'lose');
  if(won&&!document.body.classList.contains('bisca-no-motion')&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
   const board=$('board');if(board){board.classList.remove('celebrate');void board.offsetWidth;board.classList.add('celebrate');}
  }
 }
});
document.addEventListener('bisca:return-home',()=>{room=null;hand=null;finished=false;clearTurn();});
})();
