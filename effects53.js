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
let ctx=null;
function audio(){if(!enabled)return null;try{if(!ctx)ctx=new (window.AudioContext||window.webkitAudioContext)();if(ctx.state==='suspended')ctx.resume().catch(()=>{});return ctx}catch{return null}}
document.addEventListener('pointerdown',()=>{if(enabled)audio()},{once:true});
document.addEventListener('keydown',()=>{if(enabled)audio()},{once:true});
function tone(frequency,start,duration,kind='sine',volume=.045){
 const a=audio();if(!a||a.state!=='running')return;
 const oscillator=a.createOscillator(),gain=a.createGain();
 oscillator.type=kind;oscillator.frequency.setValueAtTime(frequency,a.currentTime+start);
 gain.gain.setValueAtTime(.0001,a.currentTime+start);
 gain.gain.exponentialRampToValueAtTime(volume,a.currentTime+start+.015);
 gain.gain.exponentialRampToValueAtTime(.0001,a.currentTime+start+duration);
 oscillator.connect(gain);gain.connect(a.destination);
 oscillator.start(a.currentTime+start);oscillator.stop(a.currentTime+start+duration+.01);
}
function cue(type){
 if(type==='start'){[392,494,587].forEach((f,i)=>tone(f,i*.055,.35));}
 if(type==='card'){tone(170,0,.055,'triangle',.07);tone(110,.035,.07,'triangle',.035);}
 if(type==='win'){for(let i=0;i<4;i++){tone(600+i*35,i*.11,.07,'triangle',.04);tone(820+i*40,i*.11+.025,.055,'triangle',.025);}}
 if(type==='lose'){tone(350,0,.19,'sawtooth',.025);tone(270,.16,.24,'sawtooth',.022);tone(190,.35,.18,'triangle',.025);}
}
let room=null,hand=null,played=new Set(),finished=false;
document.addEventListener('bisca:state',event=>{
 const s=event.detail.current;if(!s||s.phase==='waiting')return;
 const roomKey=s.id,handKey=s.hand_no;
 if(room!==roomKey||hand!==handKey){
  const isNew=room!==null&&room===roomKey&&hand!==null&&hand!==handKey;
  room=roomKey;hand=handKey;played=new Set();finished=false;
  if(isNew||(s.phase==='play'&&s.hand_no===1&&event.detail.previous?.phase==='waiting'))cue('start');
 }
 const cards=[...(s.last_trick?.cards||[]),...(s.table||[])];
 for(const card of cards){if(!played.has(card.card)){played.add(card.card);if(event.detail.previous)cue('card');}}
 if(s.phase==='match_end'&&!finished&&s.score&&typeof s.seat==='number'){
  finished=true;cue(s.score[s.seat]>=5?'win':'lose');
  if(s.score[s.seat]>=5&&!document.body.classList.contains('bisca-no-motion')&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
   const board=$('board');board.classList.remove('celebrate');void board.offsetWidth;board.classList.add('celebrate');
  }
 }
});
document.addEventListener('bisca:return-home',()=>{room=null;hand=null;played.clear();finished=false;});
})();
