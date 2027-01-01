'use strict';
// The entire layer is passive: no new buttons, spoken labels or live regions.
// Only the two public trick totals and the seats of played cards are used.
(()=>{
 const byId=id=>document.getElementById(id);
 const felt=byId('casinoCollect'),play=byId('casinoPlay');
 const motion=matchMedia('(prefers-reduced-motion: reduce)');
 const reduced=()=>motion.matches||document.body.classList.contains('bisca-no-motion');
 const moving=()=>!reduced()&&!document.hidden&&typeof felt.animate==='function';
 const paper=name=>document.dispatchEvent(new CustomEvent('bisca:paper',{detail:name}));
 felt.setAttribute('inert','');
 play.classList.add('with-places');

 // Short-stem copa, faceted ice and a cut lime. The glass stays fixed;
 // the meniscus and ice travel together behind the curved wall.
 function glass(id){
  const bowl='M13 18 Q2 49 15 62 C21 70 29 73 37 73 C45 73 54 70 60 62 Q73 48 61 18Z';
  return `<svg class="gin" viewBox="0 0 78 114" aria-hidden="true" focusable="false">
   <defs>
    <linearGradient id="${id}-glass">
     <stop stop-color="#f8ffff" stop-opacity=".87"/><stop offset=".09" stop-color="#eafffb" stop-opacity=".4"/>
     <stop offset=".26" stop-color="#bffbff" stop-opacity=".08"/><stop offset=".65" stop-color="#0f3033" stop-opacity=".17"/>
     <stop offset=".88" stop-color="#fcfffb" stop-opacity=".42"/><stop offset="1" stop-color="#dafefc" stop-opacity=".9"/>
    </linearGradient>
    <linearGradient id="${id}-tonic" x2=".14" y2="1">
     <stop stop-color="#fffdd5" stop-opacity=".95"/><stop offset=".4" stop-color="#ceece1" stop-opacity=".74"/>
     <stop offset=".86" stop-color="#c5e08f" stop-opacity=".7"/><stop offset="1" stop-color="#ffffe2"/>
    </linearGradient>
    <clipPath id="${id}-bowl"><path d="${bowl}"/></clipPath>
    <g id="${id}-cube" stroke-linejoin="round"><path fill="#edffff" fill-opacity=".49" stroke="#fff" d="M0 4L13 0 19 5 17 19 4 22 0 17Z"/>
      <path fill="#fff" opacity=".8" d="M0 4L13 0 19 5 6 9Z"/><path fill="#3ba1bc" opacity=".27" d="M6 9L19 5 17 19 5 22Z"/></g>
   </defs>
   <ellipse cx="41" cy="106" rx="31" ry="6" fill="#06241a" opacity=".5"/>
   <g stroke="#e3fbff" stroke-width="1.65" fill="url(#${id}-glass)">
    <ellipse cx="37" cy="103" rx="21" ry="5"/>
    <path d="M29 71Q37 74 34.6 95Q34 101 22 103Q37 106 52 103Q40 101 39.4 95Q37 74 45 71Z"/>
    <path d="${bowl}"/>
   </g>
   <g clip-path="url(#${id}-bowl)">
    <g class="contents">
     <path d="M3 29Q37 37 70 29V87H3Z" fill="url(#${id}-tonic)"/>
     <ellipse cx="37" cy="29" rx="31" ry="4.3" fill="#f3ffd5" stroke="white" opacity=".86"/>
     <use href="#${id}-cube" transform="translate(15 32) rotate(-17)"/>
     <use href="#${id}-cube" transform="translate(40 24) rotate(21)"/>
     <use href="#${id}-cube" transform="translate(32 44) rotate(-22)"/>
     <path stroke="#f8ffff" stroke-width="2.8" stroke-linecap="round" d="M27 53h0M41 62h0M20 44h0M49 49h0M19 48h0M54 46h0"/>
    </g>
   </g>
   <ellipse cx="37" cy="18" rx="24" ry="4" fill="#def8ff" fill-opacity=".24" stroke="white" stroke-width="1.8"/>
   <path d="M16 26Q8 52 23 62M55 58Q62 47 59 39" stroke="white" opacity=".9" fill="none" stroke-width="3.1" stroke-linecap="round"/>
   <g transform="translate(59 17) rotate(24)">
    <circle r="14" fill="#b4d62a" stroke="#78a323" stroke-width="2.5"/><circle r="11.6" stroke="#f8fac5" stroke-width="2" fill="#d2ea58"/>
    <path d="M0-12V12M-12 0H12M-8-8L8 8M-8 8L8-8" stroke="#faffb0" stroke-width="1.8"/>
    <path d="M0 1L12 8L7 12Z" fill="#46761d"/>
   </g>
  </svg>`;
 }
 function makePlace(side){
  const place=document.createElement('span');
  place.className='felt-place '+side;
  place.innerHTML='<span class="trick-stack"></span>'+glass('copa-'+side);
  felt.append(place);
  return {place,stack:place.firstElementChild,liquid:place.querySelector('.contents')};
 }
 const other=makePlace('other'),mine=makePlace('mine');
 const centrePack={stack:document.createElement('span')};
 centrePack.stack.className='trick-stack final-stack';
 felt.append(centrePack.stack);
 function back(className=''){
  const card=document.createElement('span');
  card.className='casino-card-back '+className;
  return card;
 }
 function fillGlass(place,steps){
  if(place.liquid.dataset.left===String(steps))return;
  place.liquid.dataset.left=String(steps);
  place.liquid.style.transform='translateY('+(steps?2.23*(20-steps):55)+'px)';
 }
 const stacked=i=>'translateY('+(-i*.22)+'px) rotate('+[5,-4,1,-2,3,0][i%6]+'deg)';
 function pile({stack},count){
  if(stack.dataset.tricks===String(count))return;
  stack.dataset.tricks=String(count);
  const stackCards=[];
  // A pair per trick. The offset increases the visible thickness of the pack.
  for(let i=0;i<2*count;i++){
   const card=back();
   card.style.transform=stacked(i);
   stackCards.push(card);
  }
  stack.replaceChildren(...stackCards);
 }
 const timers=new Set(),fragments=new Set();
 let previousKey='',lastState=null;
 function later(delay,task){
  const timer=setTimeout(()=>{timers.delete(timer);task()},delay);
  timers.add(timer);
 }
 function layer(host,name){
  const group=document.createElement('span');
  group.setAttribute('aria-hidden','true');
  group.setAttribute('inert','');
  group.className='felt-effect '+name;
  host.append(group);fragments.add(group);
  return group;
 }
 function discard(group){group.remove();fragments.delete(group)}
 function clear(){
  for(const timer of timers)clearTimeout(timer);
  timers.clear();
  for(const group of fragments)group.remove();
  fragments.clear();
  pile(centrePack,0);
  paper('stop');
 }
 function shuffle(duration=1520,centreOnly=false){
  // Keep the original card movement in sync with the sound. On later
  // deals the squared pack stays in the centre until the cards appear.
  paper('riffle');
  if(!moving())return;
  const dice=byId('diceResultVisual');
  const host=centreOnly?felt:dice&&!dice.hidden?dice:lastState.table?.length?byId('casinoStock'):felt;
  const stage=layer(host,'riffle');
  for(let i=0;i<40;i++){
   const card=back(),side=i%2?1:-1,row=Math.floor(i/2),offset=.15+i*.0094;
   stage.append(card);
   const pose=(x,h,tilt,twist,angle)=>'translate('+x+'%,'+h+'px) rotateZ('+twist+'deg) rotateY('+tilt+'deg) rotateX('+angle+'deg)';
   const cut=pose(side*57,-row*.3,side*12,side*9,13);
   card.animate([
    {offset:0,transform:pose(0,-i*.18,0,0,11)},
    {offset:.14,transform:cut},
    {offset,transform:cut},
    {offset:offset+.042,transform:pose(side*43,-12-i*.2,side*32,side*6,18)},
    {offset:offset+.076,transform:pose(side*31,-i*.21,side*2,side*3,11)},
    {offset:.605,transform:pose(side*30,-i*.22,side*4,side*2,11)},
    {offset:.71,transform:pose(side*8,-7-i*.38,-side*20,side*2,19)},
    {offset:.82,transform:pose(0,-i*.19,0,0,11)},
    {offset:.89,transform:pose(0,-4-i*.2,0,0,12)},
    {offset:.92,transform:pose(0,-i*.2,0,0,11)},
    {offset:1,transform:pose(0,-i*.2,0,0,11)}
   ],{duration:1520,fill:'both'});
  }
  stage.animate([{opacity:0},{opacity:1,offset:.06},{opacity:1,offset:.92},{opacity:0}],{duration,fill:'both'});
  later(duration+10,()=>discard(stage));
 }
 // Only delay a visible shuffle. With reduced motion the existing sound,
 // immediate controls and screen-reader timing are unchanged.
 window.biscaShuffleDeal=duration=>{
  if(!moving())return false;
  clear();
  for(const place of [mine,other]){
   pile(place,0);
   fillGlass(place,20);
  }
  shuffle(duration,true);
  return true;
 };
 function centre(node,base){
  const r=node.getBoundingClientRect();
  return {x:r.left+r.width/2-base.left,y:r.top+r.height/2-base.top,w:r.width};
 }
 // Fly only decorative backs. The real cards and their focus are left to
 // the normal render pass, including the last trick and a quick next lead.
 function collect(winner,origins){
  const base=felt.getBoundingClientRect(),to=centre(winner.stack,base);
  if(!to.w||!base.width)return;
  const sweep=layer(felt,'to-pile');
  sweep.dataset.to=winner===mine?'mine':'other';
  origins.forEach(({x,y,w},i)=>{
   const card=back();
   const dx=x-to.x,dy=y-to.y;
   card.style.left=to.x+'px';card.style.top=to.y+'px';card.style.width=to.w+'px';
   sweep.append(card);
   const size=Math.min(3,w/to.w);
   card.animate([
    {transform:`translate(-50%,-50%) translate(${dx}px,${dy}px) rotateY(77deg) scale(${size})`},
    {offset:.28,transform:`translate(-50%,-50%) translate(${dx*.8}px,${dy*.8-8}px) rotateZ(${i?9:-9}deg) scale(${size*.85})`},
    {transform:'translate(-50%,-50%) rotateZ('+(i?-4:5)+'deg)'}
   ],{duration:335,delay:i*40,easing:'cubic-bezier(.27,.07,.29,1)',fill:'both'});
  });
  later(380,()=>discard(sweep));
 }
 function gather(places,counts){
  paper('gather');
  const base=felt.getBoundingClientRect();
  if(!moving()||!base.width||centrePack.stack.childElementCount){
   places.forEach(p=>pile(p,0));
   pile(centrePack,20);
   return;
  }
  const pack=layer(felt,'gather');
  const total=counts[0]+counts[1];
  // In an early finish both hands can still contain zero-point cards.
  // Their number is public, their identities are never used.
  const cards=[];
  places.forEach((place,i)=>{
   const from=centre(place.stack,base);
   for(let j=0;j<2*counts[i];j++)cards.push(from);
   for(let j=total;j<20;j++)cards.push({x:base.width*(.35+.06*(j-total)),y:place===mine?base.height:0,w:from.w});
   pile(place,0);
  });
  const width=Math.min(52,base.width*.18);
  cards.forEach(({x,y,w},i)=>{
   const card=back(),dx=x-base.width/2,dy=y-base.height/2;
   card.style.width=width+'px';
   pack.append(card);
   card.animate([
    {transform:`translate(-50%,-50%) translate(${dx}px,${dy}px) rotateZ(${i%2?-6:4}deg) scale(${w/width||.6})`},
    {offset:.63,transform:`translate(-50%,-50%) translate(${dx*.22}px,${dy*.35-7}px) rotateZ(${i%2?10:-12}deg)`},
    {transform:'translate(-50%,-50%) '+stacked(i)}
   ],{duration:780,delay:i*8,fill:'both',easing:'ease-in-out'});
  });
  // The last back arrives at 1092 ms. Leave a static pack until the next hand.
  later(1120,()=>{discard(pack);pile(centrePack,20)});
 }
 function seats(s){return s.seat===0?[mine,other]:[other,mine]}
 function countsFor(s){
  const counts=(s.trick_counts||[0,0]).slice();
  // The server awards a trick as soon as the reply lands. Its cards stay
  // face up for four seconds. Add the pair to the pile only on collection.
  if(s.phase==='trick'&&counts[s.trick_winner])counts[s.trick_winner]--;
  return counts;
 }
 function restorePiles(){
  if(!lastState)return;
  const counts=countsFor(lastState);
  seats(lastState).forEach((p,i)=>pile(p,lastState.result?0:counts[i]));
  pile(centrePack,lastState.result?20:0);
 }
 function settle(){clear();restorePiles()}
 function reset(){previousKey='';lastState=null;clear();}
 function update(s,prev){
  if(!Array.isArray(s.hand)){if(lastState)reset();return;}
  const key=[s.id,s.match_id,s.hand_no,s.seat].join(':');
  const same=previousKey===key&&prev?.id===s.id&&prev.match_id===s.match_id&&prev.hand_no===s.hand_no;
  const starting=!same&&s.phase==='play'&&prev?.id===s.id&&['dice','hand_end','waiting'].includes(prev.phase);
  const ending=same&&s.result&&!prev.result;
  if(!same||(s.paused&&!prev?.paused)||ending)clear();
  previousKey=key;lastState=s;
  if(same&&prev.phase===s.phase&&prev.event===s.event&&!!prev.paused===!!s.paused)return;
  const places=seats(s),counts=countsFor(s);
  for(const [i,place] of places.entries()){
   const played=counts[0]+counts[1]+Number(s.table.some(t=>t.seat===i));
   fillGlass(place,s.result?0:Math.max(0,20-played));
  }
  if(s.paused||document.hidden){settle();return;}
  if(s.result&&!ending){
   if(!same)settle();
   return;
  }
  const collected=same&&prev.phase==='trick'&&prev.table?.length===2&&Number.isInteger(prev.trick_winner)&&
   (s.phase!=='trick'||prev.last_trick?.event!==s.last_trick?.event);
  const winningPlace=collected?places[prev.trick_winner]:null;
  const backs=winningPlace&&moving()?[...byId('table').querySelectorAll('.tablecard .card')]:[];
  if(backs.length===2){
   const base=felt.getBoundingClientRect();
   const origins=backs.map(n=>centre(n,base));
   collect(winningPlace,origins);
   later(375,()=>pile(winningPlace,countsFor(lastState)[prev.trick_winner]));
  }
  places.forEach((place,i)=>{if(backs.length!==2||place!==winningPlace)pile(place,counts[i]);});
  if(starting){
   // The existing start cue finishes at 1.37s. Nothing waits on this timer.
   later(1400,()=>{if(lastState.phase==='play'&&!lastState.last_trick)shuffle()});
  }else if(ending){
   // The final crowd lasts 4s. Keep each shorter hand cue unchanged.
   const seriesEnd=s.phase==='match_end'&&['best3','best5','best7'].includes(s.match_mode);
   later(seriesEnd?4250:2050,()=>gather(places,counts));
  }
  if(s.table.length){
   // A quick player can lead immediately. Clear the centre for the card.
   for(const g of fragments)if(g.parentNode===felt&&g.classList.contains('riffle'))discard(g);
  }
 }
 document.addEventListener('bisca:state',e=>update(e.detail.current,e.detail.previous));
 document.addEventListener('bisca:return-home',reset);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)settle()});
 // Reduced motion must not cancel scheduled audible shuffle or collection.
 function settleMotion(){
  if(!reduced())return;
  for(const group of fragments)group.remove();
  fragments.clear();
  restorePiles();
 }
 byId('reduceMotion')?.addEventListener('change',settleMotion);
 motion.addEventListener?.('change',settleMotion);
})();
