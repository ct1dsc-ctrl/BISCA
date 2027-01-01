'use strict';
(()=>{
 const suits=['copas','ouros','espadas','paus'];
 const node=(tag,id,text)=>{const n=document.createElement(tag);if(id)n.id=id;if(text)n.textContent=text;return n};
 const update=(el,text)=>{if(el.textContent!==text)el.textContent=text};
 const button=(id,text,action)=>{const b=node('button',id,text);b.type='button';b.onclick=action;return b};
 const settings=node('fieldset','appearance');
 settings.append(node('legend',null,'Mesa e acessibilidade'));
 $('backgroundMusicMenu').after(settings);
 function preference(key,title,choices,fallback){
  const select=node('select','pref-'+key);
  for(const [k,v] of Object.entries(choices))select.add(new Option(v,k));
  const l=node('label',null,title);l.htmlFor=select.id;settings.append(l,select);
  const old=saved('bisca-'+key);
  select.value=Object.hasOwn(choices,old)?old:fallback;
  select.onchange=()=>{document.body.dataset[key]=select.value;save('bisca-'+key,select.value)};
  document.body.dataset[key]=select.value;
 }
 preference('felt','Cor da mesa',{green:'Verde',blue:'Azul',wine:'Bordô'},'green');
 preference('deck','Baralho',{standard:'Clássico',large:'Números e naipes grandes'},'standard');
 preference('contrast','Contraste',{normal:'Normal',high:'Alto contraste'},'normal');
 preference('detail','Anúncios do jogo',{brief:'Breves',normal:'Normais',full:'Detalhados'},'normal');
 const stats=node('details','myStats'),numbers=node('p');
 stats.append(node('summary',null,'Estatísticas neste navegador'),numbers);settings.after(stats);
 function statistics(s){
  let record={};try{record=JSON.parse(saved('bisca-record')||'{}')||{}}catch{}
  const r={won:0,lost:0,draw:0,best:0,recent:[],...record};
  if(s?.previous_hand){
   const h=s.previous_hand,key=s.match_id+'-'+h.number;
   if(!r.recent.includes(key)){
    const mine=h.points[s.seat],other=h.points[1-s.seat];
    r[mine>other?'won':mine<other?'lost':'draw']++;r.best=Math.max(mine,r.best);
    r.recent=[key,...r.recent.slice(0,79)];save('bisca-record',JSON.stringify(r));
   }
  }
  const total=r.won+r.lost+r.draw;
  update(numbers,total?[['Mãos',total],['Vitórias',r.won+' ('+Math.round(r.won*100/total)+'%)'],['Derrotas',r.lost],['Empates',r.draw],['Recorde',r.best]].map(([k,v])=>tr(k)+': '+v).join('. '):tr('Ainda não há mãos terminadas neste navegador.'));
 }
 stats.ontoggle=()=>statistics();statistics();
 const tip=node('p','seriesHelp');
 $('matchMode').after(tip);
 const describe=()=>{const v=$('matchMode').value;tip.hidden=!v.startsWith('best');if(!tip.hidden)tip.textContent=tr('Vitórias necessárias: {n}. Os empates não contam.',{n:Math.ceil(Number(v.slice(-1))/2)})};
 $('matchMode').addEventListener('change',describe);describe();
 const queries=node('div','tableQueries');queries.className='toolbar';
 const suitList=node('details','bySuit'),suitButtons=node('div');suitButtons.className='toolbar';
 suitList.append(node('summary',null,'Consultar a mão por naipe'),suitButtons);
 $('hand').after(queries,suitList);
 const legal=button('readLegal','Que cartas posso jogar?',()=>window.tableQuery('que cartas posso jogar',true));
 queries.append(button('readSummary','Resumo da mesa',()=>window.tableQuery('resumo da mesa',true)),legal);
 for(const suit of suits)suitButtons.append(button(null,'Que '+suit+' tenho?',()=>window.tableQuery('que '+suit+' tenho',true)));
 const suitName=suit=>extraSuits[gameLanguage()]?.[suits.indexOf(suit)]||cardTranslations[gameLanguage().slice(0,2)]?.suits[suit]||suit;
 const prize=node('div','perfectHand','120 pontos · 4 pontos de jogo');prize.hidden=true;$('result').before(prize);
 const staticLabels=[...settings.querySelectorAll('legend,label,option'),stats.firstChild,suitList.firstChild,...queries.children,prize].map(el=>[el,el.textContent]);
 function translateExtras(){
  for(const [el,key] of staticLabels)update(el,tr(key));
  for(const opt of $('matchMode').options)if(opt.value.startsWith('best'))opt.textContent=tr('À melhor de {n}',{n:opt.value.slice(-1)});
  suits.forEach((s,i)=>update(suitButtons.children[i],gameLanguage()==='pt-PT'?'Que '+s+' tenho?':suitName(s)));
  describe();statistics();
 }
 document.addEventListener('bisca:language',translateExtras);translateExtras();
 const suitPattern=/^(?:que |quais |quais os |quais as |ouvir |ler |mostra |cartas de |que cartas de )?(copas|ouros|espadas|paus)(?: tenho| tenho na mao)?$/;
 window.tableQuery=(t,execute)=>{
  const suit=t.match(suitPattern)?.[1]||suits.find(s=>t===normal(suitName(s))),summary=t===normal(tr('Resumo da mesa'))||/^(?:ouvir )?resumo(?: da mesa)?$/.test(t);
  const options=t===normal(tr('Que cartas posso jogar?'))||/^(?:que cartas posso jogar|quais (?:as )?cartas (?:que )?posso jogar|cartas (?:jogaveis|permitidas)|o que posso jogar)$/.test(t);
  if(!state?.hand||(!suit&&!summary&&!options))return false;
  if(!execute)return true;
  if(summary){
   const table=state.table.map(played).join(' ')||tr('Mesa sem cartas.');
   const who=state.paused?tr('Jogo em pausa.'):state.phase==='play'?(state.turn===state.seat?phrase('yourTurn','É a tua vez de jogar.'):phrase('theirTurn','É a vez do adversário.')):state.phase==='trick'?(state.trick_winner===state.seat?phrase('wonTrick','Ganhaste a baza.'):phrase('lostTrick','O adversário ganhou a baza.')):$('result').textContent;
   read([trumpText(),scoreText(),table,tr('Monte: {n} cartas.',{n:state.stock_count}),who].join(' '));
  }else{
   const cards=suit?state.hand.filter(c=>c.startsWith(suit+':')):state.legal;
   read(cards.length?cards.map(label).join(', ')+'.':suit?(gameLanguage()==='pt-PT'?'Não tens cartas de '+suit+'.':suitName(suit)+'. '+tr('Nenhuma carta.')):state.paused?tr('Jogo em pausa.'):tr('Cartas jogáveis: {n}.',{n:0}));
  }
  return true;
 };
 const pause=node('div','breakControls'),notice=node('span','breakStatus');
 notice.setAttribute('role','status');notice.setAttribute('aria-atomic','true');
 const offer=button('offerBreak','Pedir pausa',()=>api('pause',{choice:state.proposal==null?'request':'accept'}));
 const cancel=button('cancelBreak','Recusar',()=>api('pause',{choice:'decline'}));
 pause.append(notice,offer,cancel);$('turn').after(pause);
 function renderBreak(s){
  pause.hidden=!['play','trick','hand_end'].includes(s.phase);
  if(pause.hidden)return;
  const mine=s.proposal===s.seat,pending=s.proposal!=null;
  const base=s.paused?tr('Jogo em pausa.')+' ':'';
  update(notice,base+(pending?tr(mine?'À espera de resposta.':s.paused?'O adversário quer retomar.':'O adversário pede uma pausa.'):''));
  offer.hidden=mine;cancel.hidden=!pending;
  update(offer,tr(pending?(s.paused?'Aceitar retoma':'Aceitar pausa'):s.difficulty?(s.paused?'Retomar':'Pausa'):(s.paused?'Pedir para retomar':'Pedir pausa')));
  update(cancel,tr(mine?'Cancelar pedido':'Recusar'));
 }
 const log=node('details','trickHistory'),heading=node('summary'),items=node('ol');
 log.hidden=true;log.append(heading,items);$('result').after(log);
 function renderLog(s){
  const h=s.previous_hand;
  log.hidden=!h;
  prize.hidden=s.result?.points[s.seat]!==120;
  if(!h){log.open=false;items.replaceChildren();return;}
  statistics(s);
  heading.textContent=tr('Vazas da mão {n}',{n:h.number})+' · '+h.points[s.seat]+' – '+h.points[1-s.seat];
  items.replaceChildren(...h.tricks.map(t=>node('li',null,t.cards.map(played).join(' ')+(t.winner===s.seat?' '+phrase('wonTrick','Ganhaste a baza.'):' '+phrase('lostTrick','O adversário ganhou a baza.')))));
 }
 document.addEventListener('bisca:language',()=>{
  if(!state)return;
  renderBreak(state);
  if(state.previous_hand)renderLog(state);
 });
 function buzz(pattern){if($('vibrationEffects')?.checked)try{navigator.vibrate?.(pattern)}catch{}}
 document.addEventListener('bisca:state',e=>{
  const {current:s,previous:p}=e.detail;
  if(p&&p.id===s.id&&p.event===s.event&&s.proposal===p.proposal&&s.paused===p.paused)return;
  renderBreak(s);
  if(!p||p.id!==s.id||p.match_id!==s.match_id||p.previous_hand?.number!==s.previous_hand?.number||s.phase!==p.phase)renderLog(s);
  if(s.phase==='dice'&&s.can_roll&&(!p?.can_roll||p.dice_round!==s.dice_round))buzz([60,60,60]);
  if(s.paused&&!p?.paused){clearVoiceConfirmation();stopVoice();buzz(280);}
  if(s.phase==='play'&&!s.paused&&s.turn===s.seat&&(p?.phase!=='play'||p.turn!==s.turn||p.paused))buzz([100,65,45]);
  if(s.phase==='trick'&&p?.phase!=='trick'&&s.trick_winner===s.seat&&!e.detail.winningReply)buzz([50,55,50,55,50]);
  legal.disabled=!s.legal?.length;
  $('score').classList.toggle('series',!!s.match_mode?.startsWith('best'));
 });
 document.addEventListener('bisca:return-home',()=>{log.open=false;items.replaceChildren();suitList.open=false});
})();

// Request screen wakefulness once per foreground session. Never change OS settings.
(()=>{
 const choice=document.createElement('label'),box=document.createElement('input'),note=document.createElement('span');
 const label=document.createTextNode('');
 choice.className='check';box.type='checkbox';box.id='keepScreenOn';
 box.checked=saved('bisca-keep-screen')!=='0';choice.append(box,label);
 $('appearance').append(choice);
 note.id='wakeStatus';note.setAttribute('role','status');$('roomCode').after(note);
 let lock=null,active=false,visible=true,pending=false,denied=false;
 const wanted=()=>box.checked&&active&&visible&&!document.hidden;
 function renderLabel(){
  label.data=' '+tr('Manter o ecrã ligado durante o jogo');
  note.textContent=denied&&wanted()?tr('O dispositivo pode desligar o ecrã.'):'';
 }
 async function sync(){
  if(!wanted()){
   denied=false;renderLabel();
   const old=lock;lock=null;
   if(old)await old.release().catch(()=>{});
   return;
  }
  if(lock||pending)return;
  pending=true;
  try{
   const next=await navigator.wakeLock.request('screen');
   if(!wanted()){await next.release().catch(()=>{});return;}
   if(next.released)throw Error();
   lock=next;denied=false;
   next.addEventListener('release',()=>{
    if(next!==lock)return;
    lock=null;denied=wanted();renderLabel();
   },{once:true});
  }catch{denied=wanted();}
  finally{pending=false;renderLabel();}
 }
 function setActive(s){
  const next=!!s&&s.phase!=='match_end';
  if(next!==active){active=next;sync();}
 }
 box.onchange=()=>{save('bisca-keep-screen',box.checked?'1':'0');sync();};
 document.addEventListener('bisca:state',e=>setActive(e.detail.current));
 document.addEventListener('bisca:return-home',()=>setActive(null));
 document.addEventListener('bisca:language',renderLabel);
 document.addEventListener('visibilitychange',sync);
 window.addEventListener('pagehide',()=>{visible=false;sync();});
 window.addEventListener('pageshow',()=>{visible=true;sync();});
 renderLabel();setActive(state);
})();
