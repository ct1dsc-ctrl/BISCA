'use strict';
(()=>{
 const button=(id,fn)=>{
  const b=document.createElement('button');
  b.type='button'; b.id=id; b.onclick=fn;
  return b;
 };
 const write=(id,value)=>{if($(id).textContent!==value)$(id).textContent=value};
 const points=t=>t.cards.reduce((sum,c)=>sum+({A:11,7:10,R:4,V:3,D:2}[c.card.split(':')[1]]||0),0);
 const who=(seat)=>tr(seat===state.seat?'Tu':'Adversário');
 const outcome=t=>t.winner===state.seat?phrase('wonTrick','Ganhaste a baza.'):phrase('lostTrick','O adversário ganhou a baza.');
 const value=n=>tr('Pontos')+' '+n+'.';
 const describe=t=>t.cards.map(played).join(' ')+' '+outcome(t)+' '+value(points(t));
 const suit=name=>extraSuits[gameLanguage()]?.[['copas','ouros','espadas','paus'].indexOf(name)]||cardTranslations[gameLanguage().slice(0,2)]?.suits[name]||name;
 const review=$('handReview'),select=$('trickNumber'),trial=$('trialCard');
 const changes=button('whatChanged',recap),open=button('reviewHand',openReview);
 open.hidden=true;open.setAttribute('aria-haspopup','dialog');open.setAttribute('aria-controls',review.id);
 $('tableQueries').append(changes);
 $('startNextHand').after(open);
 let hand=null,index=0,reviewMatch=null;
 function localize(){
  for(const [id,source] of Object.entries({
   reviewHand:'Rever a mão',whatChanged:'O que mudou?',prevTrick:'Vaza anterior',nextTrick:'Vaza seguinte',
   listenTrick:'Ouvir vaza',trickLabel:'Vaza',practiceTitle:'Experimentar outra carta',trialLabel:'Outra carta',
   tryCard:'Simular'
  }))write(id,tr(source));
 }
 localize();
 write('exitReview',$('closeMenu').textContent);
 document.addEventListener('bisca:language',()=>{localize();write('exitReview',$('closeMenu').textContent);if(state)updateActions(state)});
 // Each player acts once per trick. At most one completed trick and one new lead
 // can follow the player's last card. The server supplies only this seat's draw.
 function recap(){
  const s=state;
  if(!s?.hand)return;
  const text=[],t=s.last_trick;
  if(t&&!(s.phase==='play'&&s.table[0]?.seat===s.seat)){
   if(t.cards[0].seat===s.seat)text.push(played(t.cards[1]));
   text.push(outcome(t),value(points(t)));
  }
  const draw=s.drawn_card&&s.hand.includes(s.drawn_card)?phrase('received','Recebeste ')+label(s.drawn_card)+'.':'';
  if(s.phase==='play')text.push(...s.table.map(played));
  if(s.paused)text.push(tr('Jogo em pausa.'));
  else if(s.phase==='play')text.push(s.turn===s.seat?phrase('yourTurn','É a tua vez de jogar.'):phrase('theirTurn','É a vez do adversário.'));
  else if(s.phase==='trick')text.push(tr('A recolher a vaza.'));
  else if(s.result)text.push($('result').textContent);
  if(!t&&!s.table.length)text.unshift(trumpText());
  announce(text.join(' '),true,false,draw,false);
  say([...text,draw].join(' '));
 }
 function openReview(){
  if(!state?.previous_hand?.tricks?.length){read(tr('Ainda não há uma vaza concluída.'));return;}
  if(review.open)return;
  stopVoice();
  hand=state.previous_hand;reviewMatch=state.match_id;
  write('reviewTitle',tr('Vazas da mão {n}',{n:hand.number}));
  const totals=hand.points.map((n,i)=>who(i)+' '+n).join(', ');
  write('reviewTotal',totals+'. '+(hand.trump?phrase('trump','Trunfo: ')+suit(hand.trump)+'.':''));
  select.replaceChildren(...hand.tricks.map((t,i)=>new Option((i+1)+' · '+who(t.winner)+' · '+value(points(t)),i)));
  write('reviewChange',state.hand_no!==hand.number?tr('A mão seguinte já começou.'):'');
  navigate(0);
  review.showModal();
  review.scrollTop=0;
  if($('audio').checked)say($('trickText').textContent);
 }
 function navigate(i){
  if(!hand||i<0||i>=hand.tricks.length)return;
  index=i; select.value=String(i);
  const t=hand.tricks[i];
  const text=tr('Vaza')+' '+(i+1)+' / '+hand.tricks.length+'. '+describe(t);
  write('trickText',text);
  if(review.open&&$('audio').checked)say(text);
  $('prevTrick').setAttribute('aria-disabled',String(i===0));
  $('nextTrick').setAttribute('aria-disabled',String(i+1===hand.tricks.length));
  const options=hand.practice?.[i]||[];
  $('practice').hidden=state.difficulty!=='learning'||!hand.practice;
  trial.replaceChildren(...options.map((a,j)=>new Option(label(a.card),j)));
  for(const id of ['trialLabel','trialCard','tryCard'])$(id).hidden=!options.length;
  write('practiceNote',tr(options.length?'Só esta vaza é simulada. A partida mantém-se.':'Era a única carta permitida.'));
  write('trialResult','');
 }
 select.onchange=()=>navigate(Number(select.value));
 $('prevTrick').onclick=()=>navigate(index-1);
 $('nextTrick').onclick=()=>navigate(index+1);
 $('listenTrick').onclick=()=>say($('trickText').textContent);
 trial.onchange=()=>write('trialResult','');
 $('tryCard').onclick=()=>{
  const a=hand?.practice?.[index]?.[Number(trial.value)];
  if(!a)return;
  const original=hand.tricks[index],cards=original.cards.map(t=>who(t.seat)+' — '+label(t.seat===0?a.card:a.reply));
  const text=tr('Simulação')+'. '+cards.join('. ')+'. '+tr('Vencedor')+' — '+who(a.winner)+'. '+value(a.points);
  $('trialResult').textContent=text;
  if($('audio').checked)say(text);
 };
 $('exitReview').onclick=()=>review.close();
 review.addEventListener('close',()=>{
  hand=null;trial.replaceChildren();select.replaceChildren();
  if(!open.hidden&&state?.match_id===reviewMatch)open.focus();
 });
 function rematch(choice){
  if(state?.phase!=='match_end')return;
  const {match_id,event}=state;
  const submit=()=>{
   if(state?.phase!=='match_end'||state.match_id!==match_id||state.event!==event)return;
   if(busy){setTimeout(submit,100);return;}
   api('rematch',{match_id,event,choice});
  };
  submit();
 }
 $('next').onclick=()=>rematch(state.rematch_pending?'accept':'offer');
 $('declineRematch').onclick=()=>rematch(state.acknowledged?'cancel':'decline');
 function updateActions(s){
  open.hidden=!s.previous_hand?.tricks?.length;
  if(review.open){
   if(s.match_id!==reviewMatch)review.close();
   else if(s.hand_no!==hand.number)write('reviewChange',tr('A mão seguinte já começou.'));
  }
  const end=s.phase==='match_end',mine=s.acknowledged,other=s.rematch_pending;
  $('rematch').hidden=!end;
  $('next').hidden=!end||!!mine;
  $('declineRematch').hidden=!end||(!mine&&!other);
  write('next',tr(other?'Aceitar desforra':'Desforra'));
  write('declineRematch',tr(mine?'Cancelar pedido':'Recusar'));
  const note=other?'O adversário pede desforra.':mine?'À espera de resposta.':
   s.rematch_note==='decline'?'Desforra recusada.':s.rematch_note==='cancel'?'Pedido cancelado.':'';
  const status=end&&note?tr(note):'';
  if(status!==$('rematchStatus').textContent){
   write('rematchStatus',status);
   if(status&&$('audio').checked)say(status,true);
  }
 }
 document.addEventListener('bisca:state',e=>updateActions(e.detail.current));
 document.addEventListener('bisca:return-home',()=>{if(review.open)review.close();if($('feedbackDialog').open)$('feedbackDialog').close()});
 window.reviewCommand=(t,execute,automatic)=>{
  const matches=key=>t===normal(key)||t===normal(tr(key));
  let action;
  if(matches('O que mudou?')||t==='que mudou')action=recap;
  else if(matches('Rever a mão')||t==='rever mao')action=openReview;
  else if(state?.phase==='match_end'){
   if(state.rematch_pending&&(t==='nova partida'||(!automatic&&matches('Aceitar desforra'))))action=()=>rematch('accept');
   else if(!state.rematch_pending&&!state.acknowledged&&(t==='pedir desforra'||t==='nova partida'||(!automatic&&matches('Desforra'))))action=()=>rematch('offer');
   else if(!automatic&&t==='recusar desforra'&&state.rematch_pending)action=()=>rematch('decline');
   else if(!automatic&&t==='cancelar desforra'&&state.acknowledged)action=()=>rematch('cancel');
  }
  if(!action)return false;
  if(execute)action();
  return true;
 };
})();

// Live table controls. Keep the same buttons, card order and Android navigation.
(()=>{
 const labels={
  'pt-PT':['Ampliar mesa','Mostrar controlos','Boletim','Boletim de resultados','Ainda não terminou nenhum jogo.','Jogo','Pontos de partida','{n} perdeu a ligação.','{n} voltou à mesa.','Estão disponíveis os resultados a partir do jogo'],
  en:['Expand table','Show controls','Results','Match results','No games completed yet.','Game','Match points','{n} lost connection.','{n} is back at the table.','Results available from game'],
  es:['Ampliar mesa','Mostrar controles','Resultados','Resultados de la partida','Aún no ha terminado ningún juego.','Juego','Puntos de partida','{n} perdió la conexión.','{n} ha vuelto a la mesa.','Resultados desde el juego'],
  fr:['Agrandir la table','Afficher les commandes','Résultats','Résultats de la partie','Aucune manche terminée.','Manche','Points de partie','{n} a perdu la connexion.','{n} est de retour à la table.','Résultats à partir de la manche'],
  de:['Tisch vergrößern','Steuerung zeigen','Ergebnisse','Spielergebnisse','Noch keine Runde beendet.','Runde','Spielpunkte','{n} hat die Verbindung verloren.','{n} ist wieder am Tisch.','Ergebnisse ab Runde'],
  ja:['テーブルを拡大','操作を表示','結果','対戦結果','終了したゲームはありません。','ゲーム','対戦ポイント','{n}の接続が切れました。','{n}が戻りました。','結果の開始ゲーム'],
  'zh-CN':['放大牌桌','显示控件','战绩','比赛成绩','尚未完成任何一局。','局','比赛积分','{n}已断开连接。','{n}已回到牌桌。','开始记录的局数'],
  ar:['تكبير الطاولة','إظهار أدوات التحكم','النتائج','نتائج المباراة','لم تنته أي جولة بعد.','الجولة','نقاط المباراة','انقطع اتصال {n}.','عاد {n} إلى الطاولة.','النتائج متاحة من الجولة'],
  it:['Amplia tavolo','Mostra comandi','Risultati','Risultati della partita','Nessuna mano completata.','Mano','Punti partita','{n} ha perso la connessione.','{n} è tornato al tavolo.','Risultati dalla mano'],
  pl:['Powiększ stół','Pokaż sterowanie','Wyniki','Wyniki meczu','Brak zakończonych rozdań.','Rozdanie','Punkty meczowe','Utracono połączenie z graczem {n}.','Gracz {n} znów jest przy stole.','Wyniki od rozdania']
 };
 const words=()=>labels[gameLanguage()]||labels['pt-PT'];
 const bar=$('tableBar'),toggle=$('expandTable'),open=$('showSheet'),sheet=$('scoreSheet');
 const info=$('toggleTableInfo'),numbers=$('tableNumbers');
 const infoActions={
  'pt-PT':['Ocultar pontuação e trunfo','Mostrar pontuação e trunfo'],
  en:['Hide score and trump','Show score and trump'],
  es:['Ocultar puntuación y triunfo','Mostrar puntuación y triunfo'],
  fr:['Masquer le score et l’atout','Afficher le score et l’atout'],
  de:['Punktestand und Trumpf ausblenden','Punktestand und Trumpf anzeigen'],
  ja:['得点と切り札を隠す','得点と切り札を表示'],
  'zh-CN':['隐藏比分和王牌','显示比分和王牌'],
  ar:['إخفاء النتيجة والحكم','إظهار النتيجة والحكم'],
  it:['Nascondi punteggio e briscola','Mostra punteggio e briscola'],
  pl:['Ukryj wynik i atut','Pokaż wynik i atut']
 };
 function showNumbers(show){
  numbers.hidden=!show;
  const action=(infoActions[gameLanguage()]||infoActions['pt-PT'])[show?0:1];
  info.setAttribute('aria-expanded',String(show));
  info.setAttribute('aria-label',action);
  info.title=action;
 }
 // Measure after the previous focused button and the dice panel have left
 // the layout. Reframe on entry or user action, never on a poll or a play.
 let pendingFrame,stopFitting;
 function alignTable(){
  if(!document.body.classList.contains('playingTable')||bar.hidden||numbers.hidden||
     !$('settingsMenu').hidden||!$('leavePanel').hidden||$('error').textContent||
     document.querySelector('dialog[open], #keyboardPlay, #incomingCall:not([hidden])'))return;
  const view=window.visualViewport;
  if(view&&view.scale>1.01)return;
  const height=Math.min(innerHeight,view?.height||innerHeight);
  const top=bar.getBoundingClientRect().top;
  const bottom=$('casinoSurface').getBoundingClientRect().bottom+10;
  if(top<0||bottom-top>=height){
   // Restoring focus in the previous screen can leave the page scrolled
   // past the scoreboard. Bring its actual element back into view.
   if(Math.abs(top)>.5)bar.scrollIntoView({block:'start',behavior:'instant'});
  }else if(bottom>height){
   window.scrollBy({top:bottom-height,behavior:'instant'});
  }
 }
 function frameTable(){
  stopFitting?.();
  if($('casinoSurface').classList.contains('hand-complete'))return;
  // The call controls and wrapped text can settle after the first paint.
  // Observe only during entry, and yield immediately to user navigation.
  const observer=window.ResizeObserver?new ResizeObserver(alignTable):null;
  const events=['pointerdown','touchstart','wheel','keydown'];
  const stop=()=>{
   observer?.disconnect();
   clearTimeout(deadline);
   cancelAnimationFrame(pendingFrame);
   for(const name of events)window.removeEventListener(name,stop,true);
   stopFitting=null;
  };
  stopFitting=stop;
  const deadline=setTimeout(stop,650);
  for(const name of events)window.addEventListener(name,stop,{capture:true,passive:true});
  observer?.observe(document.querySelector('main'));
  observer?.observe($('casinoSurface'));
  pendingFrame=requestAnimationFrame(alignTable);
 }
 info.onclick=()=>{
  showNumbers(numbers.hidden);
  if(!numbers.hidden)frameTable();
 };
 // Reframe after rotation, not when the mobile browser chrome scrolls away.
 let lastWidth=innerWidth;
 window.addEventListener('resize',()=>{
  if(innerWidth===lastWidth)return;
  lastWidth=innerWidth;
  if(!numbers.hidden&&!bar.hidden&&bar.getBoundingClientRect().bottom>0)frameTable();
 });
 const peer=$('peerNotice'),shortcuts=$('callAudio').parentElement;
 shortcuts.id='callShortcuts';
 shortcuts.removeAttribute('style');
 shortcuts.hidden=true;
 document.querySelector('main > header').append(shortcuts);
 let wide=false,seenRoom=null,away=false,expiry,signature='';
 const write=(node,text)=>{if(node.textContent!==text)node.textContent=text;};
 function caption(){
  const w=words();
  showNumbers(!numbers.hidden);
  write(toggle,w[wide?1:0]);
  toggle.setAttribute('aria-pressed',String(wide));
  write(open,w[2]);open.setAttribute('aria-label',w[3]);
  write($('sheetTitle'),w[3]);write($('closeSheet'),$('closeMenu').textContent);
 }
 function layout(value){
  wide=value;
  document.body.classList.toggle('wideTable',wide);
  caption();
 }
 toggle.onclick=()=>{
  layout(!wide);
  if(!numbers.hidden)frameTable();
  $('gameMenu').focus({preventScroll:true});
 };
 const name=(s,i)=>i!==s.seat&&s.difficulty?tr('Adversário virtual'):
  s.profiles[i]?.name||tr(i===s.seat?'Tu':'Adversário');
 function renderSheet(s){
  const w=words(),rows=s.scoresheet||[],i=s.seat,j=1-i;
  const key=JSON.stringify([s.match_id,s.score,s.wins,rows,gameLanguage(),i,name(s,i),name(s,j)]);
  if(key===signature)return;
  signature=key;
  write($('sheetTotals'),scoreText());
  const first=rows[0]?.number||0;
  write($('sheetEmpty'),!first?w[4]:first>1?w[9]+' '+first+'.':'');
  $('sheetEmpty').hidden=first===1;
  $('sheetRows').replaceChildren(...rows.map(row=>{
   const li=document.createElement('li'),title=document.createElement('h3');
   const points=document.createElement('p'),gains=document.createElement('p');
   const a=row.points[i],b=row.points[j];
   const outcome=a===b?tr('Empate'):tr('Vencedor')+' — '+name(s,a>b?i:j);
   title.textContent=w[5]+' '+row.number+' · '+outcome;
   const pair=v=>name(s,i)+' '+v[i]+', '+name(s,j)+' '+v[j]+'.';
   points.textContent=tr('Pontos')+' — '+pair(row.points);
   gains.textContent=w[6]+' — '+pair(row.gained);
   li.append(title,points,gains);
   return li;
  }));
 }
 open.onclick=()=>{
  if(!state||bar.hidden||sheet.open)return;
  stopVoice();renderSheet(state);sheet.showModal();sheet.scrollTop=0;
 };
 $('closeSheet').onclick=()=>sheet.close();
 sheet.onclose=()=>{if(!bar.hidden&&!$('game').hidden)open.focus();};
 function clearPeer(){
  clearTimeout(expiry);write(peer,'');seenRoom=null;away=false;
 }
 function presence(s){
  if(seenRoom!==s.id||s.difficulty||s.phase==='waiting')clearPeer();
  if(s.difficulty||s.phase==='waiting')return;
  seenRoom=s.id;
  if(typeof s.opponent_away!=='boolean'||away===s.opponent_away)return;
  away=s.opponent_away;
  clearTimeout(expiry);
  const message=words()[away?7:8].replace('{n}',()=>name(s,1-s.seat));
  peer.dataset.away=String(away);write(peer,message);
  if($('audio').checked)say(message,true);
  if(!away)expiry=setTimeout(()=>write(peer,''),6000);
 }
 function setBoard(visible){
  if(bar.hidden===!visible)return;
  bar.hidden=!visible;
  info.hidden=!visible;
  if(!visible){
   showNumbers(true);
   if(sheet.open)sheet.close();
   layout(false);signature='';
  }

 }
 document.addEventListener('bisca:state',e=>{
  const s=e.detail.current;
  presence(s);
  const playing=s.phase==='play'||s.phase==='trick';
  const start=playing&&(!document.body.classList.contains('playingTable')||$('casinoSurface').classList.contains('hand-complete'));
  if(!playing)stopFitting?.();
  // Keep the compact felt in place while the last trick and both piles land.
  document.body.classList.toggle('playingTable',playing||!!s.result);
  $('casinoSurface').classList.toggle('hand-complete',!!s.result);
  setBoard(Array.isArray(s.hand));
  if(start)frameTable();
  if(!bar.hidden){
   shortcuts.hidden=$('callPanel').hidden;
   if(sheet.open)renderSheet(s);
   if(wide&&(!s.hand.length||s.phase==='match_end'))layout(false);
  }else shortcuts.hidden=true;
 });
 document.addEventListener('bisca:language',()=>{
  caption();
  if(sheet.open)renderSheet(state);
  if(peer.textContent&&state&&seenRoom===state.id)
   write(peer,words()[away?7:8].replace('{n}',()=>name(state,1-state.seat)));
 });
 document.addEventListener('bisca:return-home',()=>{
  stopFitting?.();
  document.body.classList.remove('playingTable');
  $('casinoSurface').classList.remove('hand-complete');
  clearPeer();setBoard(false);shortcuts.hidden=true;
 });
 // Keep a selected card raised while its confirmation is pending, including voice.
 const highlight=()=>{
  const selected=$('confirm').open||$('keyboardPlay')||!autoConfirmation.hidden?pendingCard:null;
  for(const el of $('hand').children)el.classList.toggle('picked',!!selected&&el.dataset.card===selected);
 };
 const observer=new MutationObserver(highlight);
 observer.observe($('confirm'),{attributes:true,attributeFilter:['open'],childList:true});
 observer.observe(autoConfirmation,{attributes:true,attributeFilter:['hidden']});
 caption();
})();

// A single disclosure keeps dormant controls out of the accessibility tree.
// Move the original controls once so their listeners and saved choices survive.
(()=>{
 const menu=$('settingsMenu'),opener=$('gameMenu'),entry=$('gameEntry');
 const tools=$('gameTools'),actions=$('tableActions'),pause=$('breakControls');
 const options=document.createElement('div'),play=document.createElement('div');
 options.id='gameOptions';options.hidden=true;play.id='playOptions';
 const soundLabel=$('audio').parentElement,explanation=soundLabel.nextElementSibling;
 const commands=$('voice').parentElement;
 $('backgroundMusicGame').hidden=true;
 options.append(tools,$('roomCode'),$('wakeStatus'),play);
 play.append(actions,pause,$('voiceTitle'),commands,soundLabel,explanation,autoLabel,autoStatus,
  autoHelp,$('voiceHelp'),$('tableQueries'),lastOpponentButton,replayTrickButton,adviceButton,
  $('bySuit'),$('trickHistory'),$('handHint'));
 menu.querySelector('h2').after(options);
 const caption=()=>{opener.textContent=$('openMenu').textContent;};
 caption();document.addEventListener('bisca:language',caption);
 function close(restore=true){
  if(!$('handOrganizer').hidden)menu.dispatchEvent(new Event('bisca:close-order'));
  menu.hidden=true;opener.setAttribute('aria-expanded','false');
  $('privateFeedback').open=false;
  if(restore)opener.focus();
 }
 opener.onclick=()=>{
  if(!menu.hidden){close();return;}
  menu.hidden=false;opener.setAttribute('aria-expanded','true');
 };
 const homeClose=$('closeMenu').onclick;
 $('closeMenu').onclick=()=>entry.hidden?homeClose():close();
 document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!entry.hidden&&!menu.hidden&&!document.querySelector('dialog[open], #keyboardPlay')){
   e.preventDefault();
   if(!$('handOrganizer').hidden)$('cancelOrder').click();
   else close();
  }
 });
 for(const el of [$('callAudio'),$('callVideo'),$('expandTable'),$('leave'),$('voice'),$('offerBreak')]){
  el.addEventListener('click',()=>close(el.id!=='leave'),true);
 }
 document.addEventListener('bisca:state',e=>{
  const s=e.detail.current;
  if(entry.hidden){
   $('home').hidden=true;entry.hidden=false;options.hidden=false;close(false);
  }
  play.hidden=!Array.isArray(s.hand);
  // A pause request or resumption is actionable directly on the table.
  if(s.paused||s.proposal!=null){
   if(pause.parentElement!==$('board'))$('turn').after(pause);
  }else if(pause.parentElement!==play)actions.after(pause);
 });
 document.addEventListener('bisca:return-home',()=>{
  close(false);entry.hidden=true;options.hidden=true;
 });
})();

// Private hand order. The server still owns the deal, turn and legal moves.
(()=>{
'use strict';
const handOrder58=(()=>{
 const suits=['copas','ouros','espadas','paus'];
 const ranks=['2','3','4','5','6','D','V','R','7','A'];
 const key=s=>JSON.stringify([s.id,s.match_id,s.hand_no,s.seat]);
 const group=(cards,suit)=>cards.filter(c=>c.startsWith(suit+':'));
 const value=c=>ranks.indexOf(c.split(':')[1]);
 const natural=(cards,mode)=>[...cards].sort((a,b)=>(mode==='desc'?-1:1)*(value(a)-value(b)));
 const init=()=>({suits:suits.slice(),bySuit:Object.fromEntries(suits.map(s=>[s,{mode:'asc',cards:[]}]))});
 const valid=p=>Array.isArray(p?.suits)&&p.suits.length===4&&suits.every(s=>{
  const a=p.bySuit?.[s];return p.suits.includes(s)&&['asc','desc','free'].includes(a?.mode)&&Array.isArray(a.cards)&&a.cards.length<=10&&new Set(a.cards).size===a.cards.length&&a.cards.every(c=>typeof c==='string'&&ranks.some(r=>c===s+':'+r));
 });
 function apply(s,p){
  if(!Array.isArray(s.hand)||!Array.isArray(s.legal)||!valid(p))return s;
  const hand=p.suits.flatMap(suit=>{
   const part=p.bySuit[suit],arr=group(s.hand,suit);
   if(part.mode!=='free')return natural(arr,part.mode);
   const still=part.cards.filter(c=>arr.includes(c));
   return still.concat(arr.filter(c=>!still.includes(c)));
  });
  if(hand.length!==s.hand.length)return s;
  const legal=hand.filter(c=>s.legal.includes(c));
  return {...s,hand,legal};
 }
 function remember(p,hand){
  for(const suit of p.suits){
   const part=p.bySuit[suit];if(part.mode==='free')part.cards=group(hand,suit);
  }
  return p;
 }
 return {suits,ranks,key,group,init,valid,apply,remember};
})();
const model=handOrder58;
const open=$('organizeHand'),editor=$('handOrganizer'),suits=$('orderSuit'),mode=$('orderMode'),cards=$('orderCard');
// A disclosure keeps navigation in the menu and avoids the two modal
// announcements heard with a native dialog in NVDA.
open.after(editor);
const incoming=$('incomingCall'),status=$('orderStatus'),storage='bisca-hand-order-58';
const editingAllowed=s=>s?.phase==='play'&&!s.paused&&s.proposal==null&&s.hand?.length===9&&
 !s.last_trick&&!s.table.some(play=>play.seat===s.seat);
const blocked=()=>pendingCard||requestedPlay||incoming&&!incoming.hidden||!$('leavePanel').hidden;
const suitName=s=>extraSuits[gameLanguage()]?.[model.suits.indexOf(s)]||cardTranslations[gameLanguage().slice(0,2)]?.suits[s]||s;
let active=null,draft=null,editingKey=null,original=null;
const automaticMode=new Map();
function hasChanges(){
 if(!draft||!original)return false;
 return draft.suits.some((s,i)=>{
  const a=draft.bySuit[s],b=original.bySuit[s];
  return s!==original.suits[i]||a.mode!==b.mode||
   (a.mode==='free'&&a.cards.join(',')!==b.cards.join(','));
 });
}
try{
 const saved=JSON.parse(sessionStorage.getItem(storage));
 if(typeof saved?.key==='string'&&model.valid(saved.plan))active=saved;
}catch{}
function persist(){
 try{
  if(active)sessionStorage.setItem(storage,JSON.stringify(active));
  else sessionStorage.removeItem(storage);
 }catch{} // The same hand still works in memory when storage is disabled.
}
function forget(){if(active){active=null;persist()}}
window.biscaOrderedHand=s=>{
 if(!active)return s;
 if(active.key!==model.key(s)||!['play','trick'].includes(s.phase)){
  forget();return s;
 }
 const result=model.apply(s,active.plan);
 // Save only when the free sequence has changed. A subsequent poll comes
 // back in server order and must not undo the order in which cards arrived.
 const before=JSON.stringify(active.plan);
 model.remember(active.plan,result.hand);
 if(before!==JSON.stringify(active.plan))persist();
 return result;
};
function discard(){
 cancelDrag();
 deck.replaceChildren();
 draft=null;editingKey=null;original=null;automaticMode.clear();
 $('applyOrder').disabled=true;
 cards.replaceChildren();suits.replaceChildren();
 $('orderPreview').textContent='';status.textContent='';
}
function dismiss(){
 editor.hidden=true;
 open.setAttribute('aria-expanded','false');
 discard();
}
function update(s){
 open.hidden=!editingAllowed(s);
 if(!editor.hidden&&(open.hidden||editingKey!==model.key(s)||blocked()))dismiss();
}
document.addEventListener('bisca:state',e=>update(e.detail.current));
$('settingsMenu').addEventListener('bisca:close-order',dismiss);
document.addEventListener('bisca:return-home',()=>{dismiss();forget();open.hidden=true});
if(incoming)new MutationObserver(()=>{
 if(!editor.hidden&&!incoming.hidden)dismiss();
}).observe(incoming,{attributes:true,attributeFilter:['hidden']});
const bounds=(prefix,i,n)=>{
 $(prefix+'Earlier').setAttribute('aria-disabled',String(i<=0));
 $(prefix+'Later').setAttribute('aria-disabled',String(i<0||i>=n-1));
};
function showCards(selected){
 const suit=suits.value,part=draft.bySuit[suit];
 $('applyOrder').disabled=!hasChanges();
 mode.value=part.mode;
 const ordered=model.apply(state,draft).hand;
 $('orderPreview').textContent=ordered.map(label).join(', ')+'.';
 paintDeck(ordered,suit);
 const free=part.mode==='free',list=free?part.cards:[];
 $('freeCards').hidden=!free;
 cards.replaceChildren(...list.map((c,i)=>new Option((i+1)+'. '+label(c),c)));
 if(list.includes(selected))cards.value=selected;
 cards.disabled=!list.length;
 bounds('card',cards.selectedIndex,list.length);
 bounds('suit',suits.selectedIndex,draft.suits.length);
}
function showSuits(selected,card){
 suits.replaceChildren(...draft.suits.map((s,i)=>new Option(
  (i+1)+'. '+suitName(s)+' ('+model.group(state.hand,s).length+')',s)));
 suits.value=selected;
 showCards(card);
}
function begin(){
 if(!editor.hidden){dismiss();return}
 if(!editingAllowed(state)||blocked()||document.querySelector('dialog[open]'))return;
 stopVoice();
 editingKey=model.key(state);
 original=active?.key===editingKey?JSON.parse(JSON.stringify(active.plan)):model.init();
 draft=JSON.parse(JSON.stringify(original));
 automaticMode.clear();
 status.textContent='';
 showSuits(draft.suits[0]);
 open.setAttribute('aria-expanded','true');
 editor.hidden=false;
 editor.scrollTop=0;
 editor.scrollIntoView({block:'start',behavior:'instant'});
 suits.focus();
}
open.onclick=begin;
suits.onchange=()=>{
 showCards();
 status.textContent=mode.selectedOptions[0].textContent;
};
mode.onchange=()=>{
 const suit=suits.value,part=draft.bySuit[suit];
 if(part.mode===mode.value)return;
 automaticMode.delete(suit);
 // Start manual editing from the order the player has just reviewed.
 part.cards=mode.value==='free'?model.group(model.apply(state,draft).hand,suit):[];
 part.mode=mode.value;
 showCards();
 status.textContent=model.group(model.apply(state,draft).hand,suit).map(label).join(', ')||tr('Nenhuma carta.');
};
cards.onchange=()=>{bounds('card',cards.selectedIndex,cards.length);status.textContent=''};
function place(kind,suit,card,to,byDrag=false){
 if(!draft)return;
 const isSuit=kind==='suit',part=draft.bySuit[suit];
 const list=isSuit?draft.suits:model.group(model.apply(state,draft).hand,suit);
 const from=list.indexOf(isSuit?suit:card);
 if(from<0||to<0||to>=list.length||to===from)return;
 if(byDrag&&!isSuit&&part.mode!=='free')automaticMode.set(suit,{mode:part.mode,before:list.slice()});
 list.splice(to,0,list.splice(from,1)[0]);
 if(!isSuit){
  // Undoing a drag also restores the previous automatic insertion rule.
  // An explicitly selected free order stays free, even if it looks sorted.
  if(!byDrag)automaticMode.delete(suit);
  const prior=automaticMode.get(suit);
  if(prior&&prior.before.every((c,i)=>c===list[i])){
   draft.bySuit[suit]={mode:prior.mode,cards:[]};
   automaticMode.delete(suit);
  }else draft.bySuit[suit]={mode:'free',cards:list};
 }
 showSuits(suit,card);
 status.textContent=(isSuit?suitName(suit):label(card))+', '+(to+1)+positionWord+list.length+'.'+
  (isSuit?'':' '+mode.selectedOptions[0].textContent+'.');
}
for(const kind of ['suit','card']){
 const move=delta=>place(kind,suits.value,cards.value,(kind==='suit'?suits:cards).selectedIndex+delta);
 $(kind+'Earlier').onclick=()=>move(-1);
 $(kind+'Later').onclick=()=>move(1);
}
$('resetOrder').onclick=()=>{
 automaticMode.clear();
 draft=model.init();showSuits(draft.suits[0]);
 status.textContent=draft.suits.map(suitName).join(', ')+'. '+$('orderLow').textContent+'.';
};
$('cancelOrder').onclick=()=>{dismiss();if(!open.hidden)open.focus()};
$('applyOrder').onclick=()=>{
 if(!hasChanges())return;
 if(!draft||!editingAllowed(state)||editingKey!==model.key(state)||blocked())return dismiss();
 active={key:editingKey,plan:draft};persist();
 dismiss();
 if(!$('settingsMenu').hidden)$('gameMenu').click();
 render(state);
 $('hand').firstElementChild?.focus();
};

const fields=['orderTitle','orderHelp','orderSuitLabel','suitEarlier','suitLater','orderModeLabel',
 'orderLow','orderHigh','orderFree','freeHelp','orderCardLabel','cardEarlier','cardLater',
 'orderPreviewTitle','applyOrder','cancelOrder','resetOrder'];
const pt=fields.map(id=>$(id).textContent);
const translations={
 en:'Organize hand|Choose the position of each suit and the order of its cards for this deal only.|Suit|Move suit earlier|Move suit later|Order in this suit|Low to high|High to low|Custom order|New cards go at the end of this suit.|Card|Move card earlier|Move card later|Your hand|Apply|Cancel|Restore initial order',
 es:'Organizar la mano|Elige la posición de cada palo y el orden de sus cartas solo para este reparto.|Palo|Adelantar palo|Retrasar palo|Orden de este palo|De menor a mayor|De mayor a menor|Orden libre|Las cartas nuevas van al final de este palo.|Carta|Adelantar carta|Retrasar carta|Tu mano|Aplicar|Cancelar|Restablecer orden inicial',
 fr:'Organiser la main|Choisis la position de chaque couleur et l’ordre de ses cartes pour cette donne.|Couleur|Avancer la couleur|Reculer la couleur|Ordre de cette couleur|Ordre croissant|Ordre décroissant|Ordre libre|Les nouvelles cartes vont à la fin de cette couleur.|Carte|Avancer la carte|Reculer la carte|Ta main|Appliquer|Annuler|Rétablir l’ordre initial',
 de:'Hand ordnen|Wähle die Reihenfolge der Farben und ihrer Karten für diese Runde.|Farbe|Farbe nach vorne|Farbe nach hinten|Reihenfolge dieser Farbe|Aufsteigend|Absteigend|Eigene Reihenfolge|Neue Karten werden am Ende dieser Farbe eingefügt.|Karte|Karte nach vorne|Karte nach hinten|Deine Hand|Anwenden|Abbrechen|Reihenfolge zurücksetzen',
 it:'Organizza la mano|Scegli la posizione di ogni seme e l’ordine delle carte per questa mano.|Seme|Anticipa seme|Posticipa seme|Ordine di questo seme|Crescente|Decrescente|Ordine libero|Le nuove carte vanno alla fine di questo seme.|Carta|Anticipa carta|Posticipa carta|La tua mano|Applica|Annulla|Ripristina ordine iniziale',
 pl:'Ułóż karty|Wybierz pozycję każdego koloru i kolejność jego kart w tym rozdaniu.|Kolor|Przesuń kolor wcześniej|Przesuń kolor później|Kolejność w tym kolorze|Rosnąco|Malejąco|Dowolna kolejność|Nowe karty trafiają na koniec tego koloru.|Karta|Przesuń kartę wcześniej|Przesuń kartę później|Twoje karty|Zastosuj|Anuluj|Przywróć początkową kolejność',
 ja:'手札を並べ替える|今回の手札に限り、各スートの位置とカードの順序を選べます。|スート|スートを前へ|スートを後ろへ|このスートの順序|弱い順|強い順|自由な順序|新しいカードはこのスートの最後に追加されます。|カード|カードを前へ|カードを後ろへ|手札|適用|キャンセル|初期の順序に戻す',
 'zh-CN':'整理手牌|选择各花色的位置和牌的顺序，仅对本局有效。|花色|前移花色|后移花色|此花色的顺序|从小到大|从大到小|自由排序|新牌放在同花色的末尾。|牌|前移这张牌|后移这张牌|你的手牌|应用|取消|恢复初始顺序',
 ar:'ترتيب اليد|اختر موضع كل نوع وترتيب أوراقه لهذه الجولة فقط.|النوع|تقديم النوع|تأخير النوع|ترتيب هذا النوع|من الأصغر إلى الأكبر|من الأكبر إلى الأصغر|ترتيب حر|تضاف الأوراق الجديدة في نهاية هذا النوع.|الورقة|تقديم الورقة|تأخير الورقة|أوراقك|تطبيق|إلغاء|استعادة الترتيب الأصلي'
};
// The board is a visual shortcut to the same draft as the labelled controls.
// Pointer capture is confined to the editor. A cancelled drag cannot play a card.
const deck=$('orderDeck');
let drag=null;
function paintDeck(ordered,chosen){
 cancelDrag();
 const rows=draft.suits.map((s,i)=>{
  const row=document.createElement('div'),grip=document.createElement('span');
  row.className='orderRow'+(s===chosen?' orderChosen':'');
  row.dataset.suit=s;
  grip.className='orderGrip';
  grip.textContent=symbols[s];
  grip.title=suitName(s);
  row.append(grip);
  const group=document.createElement('div');
  group.className='orderGroup';
  for(const c of model.group(ordered,s)){
   const tile=document.createElement('span');
   tile.className='orderTile';
   tile.dataset.value=c;
   tile.title=label(c);
   tile.textContent=c.split(':')[1]+symbols[s];
   group.append(tile);
  }
  if(!group.childElementCount)group.textContent=tr('Nenhuma carta.');
  row.append(group);
  return row;
 });
 deck.replaceChildren(...rows);
}
function cancelDrag(){
 if(!drag)return;
 const {id,ghost,source,target}=drag;
 drag=null;
 source.classList.remove('orderMoving');
 target?.classList.remove('orderTo');
 ghost?.remove();
 if(deck.hasPointerCapture(id))deck.releasePointerCapture(id);
}
deck.addEventListener('pointerdown',e=>{
 const item=e.target.closest('.orderGrip,.orderTile');
 if(drag||!draft||!item||!e.isPrimary||e.button!==0)return;
 const row=item.closest('.orderRow'),card=item.dataset.value;
 deck.setPointerCapture(e.pointerId);
 drag={id:e.pointerId,x:e.clientX,y:e.clientY,source:card?item:row,card,suit:row.dataset.suit};
 e.preventDefault();
});
function dragOver(e){
 if(!drag||drag.id!==e.pointerId)return;
 const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
 if(!drag.ghost){
  if(Math.hypot(dx,dy)<6)return;
  const r=drag.source.getBoundingClientRect();
  const ghost=drag.ghost=drag.source.cloneNode(true);
  ghost.classList.add('orderGhost');
  ghost.dataset.suit=drag.suit;
  Object.assign(ghost.style,{left:r.left+'px',top:r.top+'px',width:r.width+'px',height:r.height+'px'});
  $('orderVisual').append(ghost);
  drag.source.classList.add('orderMoving');
 }
 drag.ghost.style.transform='translate('+dx+'px,'+dy+'px)';
 const hit=document.elementFromPoint(e.clientX,e.clientY);
 let next=hit?.closest(drag.card?'.orderTile':'.orderRow');
 if(!next||!deck.contains(next)||next===drag.source||
    (drag.card&&next.closest('.orderRow').dataset.suit!==drag.suit))next=null;
 drag.target?.classList.remove('orderTo');
 drag.target=next;
 next?.classList.add('orderTo');
}
deck.addEventListener('pointermove',dragOver);
deck.addEventListener('pointerup',e=>{
 if(!drag||drag.id!==e.pointerId)return;
 dragOver(e);
 const {target,card,suit,ghost}=drag;
 cancelDrag();
 if(!ghost){
  if(suits.value!==suit)showSuits(suit,card);
  else if(card&&mode.value==='free')showCards(card);
  status.textContent='';
 }else if(target){
  const to=Array.from(target.parentElement.children).indexOf(target);
  place(card?'card':'suit',suit,card,to,true);
 }
});
for(const event of ['pointercancel','lostpointercapture']){
 deck.addEventListener(event,e=>{if(drag?.id===e.pointerId)cancelDrag()});
}
window.addEventListener('blur',cancelDrag);
const dragHint={
 'pt-PT':'Arrasta o símbolo para mover o naipe ou arrasta uma carta dentro do naipe para passar à ordem livre.',
 en:'Drag a suit symbol to move the suit. Drag a card within its suit for custom order.',
 es:'Arrastra el símbolo para mover el palo o una carta dentro de su palo para usar el orden libre.',
 fr:'Déplace le symbole pour changer la couleur de place, ou une carte dans sa couleur pour un ordre libre.',
 de:'Ziehe ein Symbol, um die Farbe zu verschieben. Ziehe Karten innerhalb der Farbe für eine eigene Reihenfolge.',
 it:'Trascina il simbolo per spostare il seme o una carta nello stesso seme per un ordine libero.',
 pl:'Przeciągnij symbol, aby przesunąć kolor. Przeciągnij kartę w swoim kolorze, aby zmienić jej pozycję.',
 ja:'スートの記号をドラッグして移動します。同じスート内でカードを動かすと自由な順序になります。',
 'zh-CN':'拖动花色符号可移动整组牌。在同花色内拖动牌可自由排序。',
 ar:'اسحب الرمز لتحريك النوع أو اسحب ورقة ضمن نوعها لاختيار ترتيب حر.'
};
let positionWord=' de ';
function translateOrder(){
 const lang=gameLanguage(),words=translations[lang]?.split('|')||pt;
 fields.forEach((id,i)=>{$(id).textContent=words[i]});
 open.textContent=words[0];
 $('orderDragHint').textContent=dragHint[lang]||dragHint.en;
 positionWord=({'pt-PT':' de ',es:' de ',en:' of ',fr:' sur ',de:' von ',it:' di ',pl:' z ',ar:' من '})[lang]||' / ';
 if(draft)showSuits(suits.value);
}
document.addEventListener('bisca:language',translateOrder);
translateOrder();
if(state?.hand){
 if(active)render(state);else update(state);
}
})();

