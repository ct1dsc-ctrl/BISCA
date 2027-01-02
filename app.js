'use strict';
const $=id=>document.getElementById(id), names={'A':'ás','R':'rei','V':'valete','D':'dama','7':'sete','6':'seis','5':'cinco','4':'quatro','3':'três','2':'dois'}, symbols={copas:'♥',ouros:'♦',espadas:'♠',paus:'♣'};
let session=null,state=null,busy=false,sessionVersion=0,handSignature='',tableSignature='',lastNotice='',pendingCard=null,recognition=null,lastTrickEvent=null;
function saved(k){try{return localStorage.getItem(k)}catch{return null}}
function save(k,v){try{if(v===null)localStorage.removeItem(k);else localStorage.setItem(k,v)}catch{}}
function gameLanguage(){return activeGameLanguage}
const cardTranslations={
'en':{suits:{copas:'Hearts',ouros:'Diamonds',espadas:'Spades',paus:'Clubs'},ranks:{'ás':'Ace','sete':'Seven','rei':'King','valete':'Jack','dama':'Queen'}},
'es':{suits:{copas:'Copas',ouros:'Oros',espadas:'Espadas',paus:'Bastos'},ranks:{'Ás':'As','sete':'Siete','rei':'Rey','valete':'Sota','dama':'Dama'}},
'fr':{suits:{copas:'Cœurs',ouros:'Carreaux',espadas:'Piques',paus:'Trèfles'},ranks:{'Ás':'As','sete':'Sept','rei':'Roi','valete':'Valet','dama':'Dame'}},
'de':{suits:{copas:'Herz',ouros:'Karo',espadas:'Pik',paus:'Kreuz'},ranks:{'Ás':'Ass','sete':'Sieben','rei':'König','valete':'Bube','dama':'Dame'}}
};
function localizedCard(card){const [s,r]=card.split(':');const base=names[r],locale=gameLanguage().slice(0,2),data=cardTranslations[locale];if(!data)return base+' de '+s;return (data.ranks[base]||data.ranks['Ás']&&r==='A'&&data.ranks['Ás']||r)+' '+(locale==='en'?'of ':locale==='fr'?'de ':locale==='es'?'de ':'')+(data.suits[s]||s)}
function label(card){return extraCard(card,gameLanguage())||localizedCard(card)}
const gamePhrases={
 en:{youPlayed:'You played ',opponentPlayed:'Your opponent played ',yourTurn:'It is your turn.',theirTurn:"It is your opponent's turn.",wonTrick:'You won the trick.',lostTrick:'Your opponent won the trick.',received:'You drew ',noCards:'You have no cards.',have:'Your cards: ',score:'Match score: you ',opponent:', opponent ',trump:'Trump: ',exposed:' Exposed card: ',lastTrick:'Second-to-last trick.',finalTrick:'Last trick.'},
 es:{youPlayed:'Has jugado ',opponentPlayed:'Tu rival ha jugado ',yourTurn:'Es tu turno.',theirTurn:'Es el turno del rival.',wonTrick:'Has ganado la baza.',lostTrick:'Tu rival ha ganado la baza.',received:'Has recibido ',noCards:'No tienes cartas.',have:'Tus cartas: ',score:'Marcador: tú ',opponent:', rival ',trump:'Triunfo: ',exposed:' Carta descubierta: ',lastTrick:'Penúltima baza.',finalTrick:'Última baza.'},
 fr:{youPlayed:'Tu as joué ',opponentPlayed:"Ton adversaire a joué ",yourTurn:"C'est ton tour.",theirTurn:"C'est le tour de ton adversaire.",wonTrick:'Tu as gagné le pli.',lostTrick:"Ton adversaire a gagné le pli.",received:'Tu as reçu ',noCards:"Tu n'as plus de cartes.",have:'Tes cartes : ',score:'Score : toi ',opponent:', adversaire ',trump:'Atout : ',exposed:' Carte visible : ',lastTrick:'Avant-dernier pli.',finalTrick:'Dernier pli.'},
 de:{youPlayed:'Du hast gespielt: ',opponentPlayed:'Dein Gegner hat gespielt: ',yourTurn:'Du bist am Zug.',theirTurn:'Dein Gegner ist am Zug.',wonTrick:'Du hast den Stich gewonnen.',lostTrick:'Dein Gegner hat den Stich gewonnen.',received:'Du hast gezogen: ',noCards:'Du hast keine Karten.',have:'Deine Karten: ',score:'Spielstand: du ',opponent:', Gegner ',trump:'Trumpf: ',exposed:' Aufgedeckte Karte: ',lastTrick:'Vorletzter Stich.',finalTrick:'Letzter Stich.'}
};
const endPhrases={
 en:{hand:'End of hand. You: ',cardPoints:' card points; opponent: ',gamePoints:' Game points earned: you ',won:'You won the match!',lost:'Your opponent won the match.',waiting:' Waiting for your opponent.'},
 es:{hand:'Fin de la mano. Tú: ',cardPoints:' puntos de cartas; rival: ',gamePoints:' Puntos de juego ganados: tú ',won:'¡Has ganado la partida!',lost:'Tu rival ha ganado la partida.',waiting:' Esperando al rival.'},
 fr:{hand:'Fin de la manche. Toi : ',cardPoints:' points de cartes ; adversaire : ',gamePoints:' Points de jeu gagnés : toi ',won:'Tu as gagné la partie !',lost:'Ton adversaire a gagné la partie.',waiting:" En attente de l'adversaire."},
 de:{hand:'Ende der Runde. Du: ',cardPoints:' Kartenpunkte; Gegner: ',gamePoints:' Gewonnene Spielpunkte: du ',won:'Du hast das Spiel gewonnen!',lost:'Dein Gegner hat das Spiel gewonnen.',waiting:' Warten auf den Gegner.'}
};
function endPhrase(key,fallback){return endPhrases[gameLanguage().slice(0,2)]?.[key]||tr(fallback)}
function phrase(key,fallback){return gamePhrases[gameLanguage().slice(0,2)]?.[key]||tr(fallback)}
function played(t){return phrase(t.seat===state.seat?'youPlayed':'opponentPlayed',t.seat===state.seat?'Jogaste ':'O teu adversário jogou ')+label(t.card)+'.'}
function say(t,queue=false){if(!('speechSynthesis' in window))return;if(recognition&&recognitionMode==='auto')stopVoice();if(!queue)window.speechSynthesis.cancel();const u=new SpeechSynthesisUtterance(t);u.lang=gameLanguage();u.volume=Math.max(0,Math.min(1,Number(saved('bisca-voice-volume')??100)/100));window.speechSynthesis.speak(u)}
function announce(t,force=false,queue=false,privateText='',synthesize=true){
 const spoken=[t,privateText].filter(Boolean).join(' ');
 if(!force&&lastNotice===spoken)return;
 lastNotice=spoken;
 const nodes=[document.createTextNode(t)];
 if(privateText){
  const span=document.createElement('span');
  // Visible only to assistive technology, never shown as a public game message.
  span.style.cssText='position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);clip-path:inset(50%);white-space:nowrap;border:0';
  span.textContent=' '+privateText;nodes.push(span);
 }
 $('notice').replaceChildren(...nodes);
 if(synthesize&&$('audio').checked)say(spoken,queue);
}
// Keep successive game events in the same live region long enough to be read.
const gameQueue=[];let gameTimer=null,seenCards=new Set(),lastOpponentCard=null;
function clearAnnouncementQueue(){
 gameQueue.length=0;if(gameTimer!==null)clearTimeout(gameTimer);gameTimer=null;
}
function clearGameAnnouncements(){
 clearAnnouncementQueue();
 seenCards.clear();lastOpponentCard=null;lastOpponentLine.textContent=tr('O adversário ainda não jogou.');lastOpponentButton.disabled=true;
}
let animalQuietUntil=0;
// Turn prompts expire. Card history and private draws must still be read.
function turnKeyFor(s){
 return s?.phase==='play'&&!s.paused?[s.id,s.hand_no,s.event,s.turn].join(':'):null;
}
function queueGameAnnouncement(text,privateText='',turnKey=null,synthesize=true){
 if(!text&&!privateText)return;
 gameQueue.push({text,privateText,turnKey,synthesize});
 if(gameTimer===null){if(performance.now()<animalQuietUntil)gameTimer=setTimeout(deliverGameAnnouncement,Math.ceil(animalQuietUntil-performance.now()));else deliverGameAnnouncement();}
}
function deliverGameAnnouncement(){
 if(performance.now()<animalQuietUntil){gameTimer=setTimeout(deliverGameAnnouncement,Math.ceil(animalQuietUntil-performance.now()));return;}
 let item;
 while(gameQueue.length){
  item=gameQueue.shift();
  if(!item.turnKey||item.turnKey===turnKeyFor(state))break;
  if(item.privateText){item.text='';break;}
  item=null;
 }
 if(!item){gameTimer=null;return;}
 announce(item.text,true,true,item.privateText,item.synthesize);
 // ARIA live regions do not expose a screen-reader completion callback.
 const duration=Math.max(2800,Math.min(11000,800+(item.text.length+item.privateText.length)*68));
 gameTimer=setTimeout(deliverGameAnnouncement,duration);
}
function read(t){$('notice').textContent=t;if('speechSynthesis' in window)say(t)}
function error(t){
 const el=$('error');el.dataset.message=t||'';
 el.textContent=t?tr(t):'';
}
function requestFailure(t){
 const aliases={'Este pedido de desforra já não está ativo.':'O pedido já não está ativo.',
 'Fotografia inválida ou demasiado grande.':'Fotografia inválida.'};
 const source=Object.hasOwn(aliases,t)?aliases[t]:t;
 if(!source)return 'Pedido falhou.';
 return gameLanguage()==='pt-PT'||tr(source)!==source?source:'Pedido falhou.';
}
let recovering=false,retryAt=0,retryCount=0;
async function api(action,extra={}){
 if(busy)return;busy=true;const version=sessionVersion;const controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),8000);if(action!=='state')error('');
 try{const response=await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...(session||{}),...(['create','join'].includes(action)?{profile:window.biscaProfile?.()||{lang:gameLanguage()}}:{}),...extra}),signal:controller.signal});const data=await response.json();if(version!==sessionVersion)return;if(!response.ok){if(session&&(data.error==='Mesa inexistente ou expirada.'||response.status===403)){returnToLobby(tr('A mesa foi encerrada ou expirou.'));return}throw new Error(requestFailure(data.error));}
 if(recovering){recovering=false;retryCount=0;retryAt=0;error('');announce(tr('Ligação recuperada. A partida continua.'),true);}
 if(data.token){
  clearGameAnnouncements();lastTrickEvent=null;
  session={room:data.state.id,token:data.token};
  save('bisca-session',JSON.stringify(session));history.replaceState(null,'',location.pathname);
  // Only successful seat creation. Polls, reloads and rematches keep the current choices.
  if(action==='create'||action==='join')document.dispatchEvent(new Event('bisca:table-entry'));
 }
 if(data.state){const previous=state;state=data.state;render(previous);}
 }catch(e){if(version!==sessionVersion)return;if(session&&(e.name==='AbortError'||e instanceof TypeError)){if(!recovering){recovering=true;error('Ligação interrompida. A tentar recuperar.');}retryAt=Date.now()+Math.min(8000,500*2**Math.min(retryCount++,4));}else if(action!=='state'||!$('error').textContent)error(requestFailure(e.message));}
 finally{clearTimeout(timeout);if(version===sessionVersion)busy=false}
}
// Classic 40-card pack. Only fixed suit paths and known ranks go into the SVG.
// The button/image owns the translated accessible name. Its artwork is silent.
const printCard=(()=>{
 const shapes={
  copas:'M0 10C-2 7-10 2-10-4A5.6 5.6 0 0 1 0-7A5.6 5.6 0 0 1 10-4C10 2 2 7 0 10Z',
  ouros:'M0-11Q4-4 9 0Q4 4 0 11Q-4 4-9 0Q-4-4 0-11Z',
  espadas:'M0-11C-2-7-10-3-10 2C-10 8-4 9-1 5Q-1 8-5 10H5Q1 8 1 5C4 9 10 8 10 2C10-3 2-7 0-11Z',
  paus:'M-3-2A5 5 0 1 1 3-2A5 5 0 1 1 1 5Q1 8 5 10H-5Q-1 8-1 5A5 5 0 1 1-3-2Z'
 };
 const pair=y=>[[36,y],[64,y]],four=[...pair(25),...pair(125)],six=[...four,...pair(75)];
 const spots={2:[[50,28],[50,122]],3:[[50,28],[50,75],[50,122]],4:four,
  5:[...four,[50,75]],6:six,7:[...six,[50,50]]};
 const flip=markup=>markup+'<g transform="rotate(180 50 75)">'+markup+'</g>';
 const caps={
  R:'<path fill="#f3bd38" d="M37 29L33 13L43 20L49 9L55 20L65 13L61 29Z"/><path fill="#bb1b30" d="M45 23L49 18L53 23L49 27Z"/>',
  D:'<path fill="#f3bd38" d="M34 30L34 18L42 23L49 13L56 23L64 18L62 30Z"/><path fill="#167779" d="M45 25L49 20L53 25L49 29Z"/><circle cx="49" cy="12" r="3" fill="#fff4d2"/>',
  V:'<path fill="#b41d32" d="M35 29C28 25 32 15 45 16C61 16 70 21 62 29Z"/><path fill="#ffcf4e" d="M36 28Q33 12 55 7Q56 19 36 28Z"/>'
 };
 function portrait(rank,suit){
  const king=rank==='R',queen=rank==='D',red=suit==='copas'||suit==='ouros';
  const coat=red?'#c62238':'#204a82',sash=red?'#204a82':'#c62238';
  const hair=queen?'#e7a334':king?'#563124':'#302334';
  return '<g stroke="#172236" stroke-linejoin="round" stroke-width="1.7">'+flip(`
   <path fill="#ffedbc" d="M27 8H77V75H27Z"/>
   <path fill="${coat}" d="M28 75V57L43 49H56L72 58V75Z"/>
   <path fill="${hair}" d="M36 24H59L65 52Q56 58 47 50L31 57Z"/>
   <path fill="#ffdfae" d="M42 27H60L59 34L63 40H59L57 47L51 48V54L42 50V43Q36 39 42 36Z"/>
   <path fill="none" stroke-width="1.4" d="M51 34Q54 32 57 34M53 36H56M54 43H59M37 33L35 48M40 43L39 49"/>
   ${king?'<path fill="#563124" d="M43 40L51 43Q56 38 61 43L56 43L61 47L53 56L44 50Z"/><path stroke="#e4b372" d="M48 46L51 51M55 46L54 50"/>':''}
   ${queen?'<circle fill="#fff" cx="40" cy="42" r="3"/><path stroke="#fff9cd" stroke-width="4" stroke-dasharray="2 2" fill="none" d="M39 49Q47 64 56 50"/>':''}
   ${caps[rank]}
   <path fill="#ffce53" d="M36 27H62V31H36Z"/>
   <path fill="${sash}" d="M29 56L37 51L66 75H49Z"/>
   <path stroke="#fdd05a" stroke-width="4" d="M33 55L56 75M59 55L47 65"/>
   <path fill="#ffdc72" d="M31 62L37 68L31 74Z"/>
   <path stroke="#122344" stroke-width="5" d="M69 70V42"/><path stroke="#f9c640" stroke-width="2.4" d="M69 70V42"/>
   ${queen?'<path fill="#db1935" d="M69 46Q56 40 65 36Q69 24 73 36Q82 40 69 46Z"/><circle cx="69" cy="39" r="3" fill="#ffd356"/>':
     king?'<path fill="#ffca43" d="M69 26L75 37L69 45L63 37Z"/><circle cx="69" cy="37" r="2" fill="#ba1630"/>':
     '<path fill="#eff4ff" d="M66 46V23L69 13L72 23V46Z"/><path stroke="#f4b52e" stroke-width="4" d="M63 46H75"/>'}
   <path fill="#ffe1ad" d="M62 65L63 58L71 56L73 63L69 67Z"/>
  `)+'</g>';
 }
 return (el,s,r)=>{
  if(!Object.hasOwn(shapes,s)||!Object.hasOwn(names,r))return;
  const pip=(x,y,k=1)=>`<path fill="currentColor" d="${shapes[s]}" transform="translate(${x} ${y}) scale(${y>75?-k:k})"/>`;
  const corner=`<text x="14" y="28" text-anchor="middle" fill="currentColor" font-family="Georgia,serif" font-size="30" font-weight="bold">${r}</text>`+pip(14,41,.93);
  let centre;
  if(r==='A'){
   const flourishes='<path fill="none" stroke="#b48b3a" stroke-width="1.8" d="M21 58Q50 10 79 58M31 50Q50 23 69 50"/><path fill="#b48b3a" d="M50 24L54 30L50 36L46 30Z"/>';
   centre=flip(flourishes)+pip(50,75,2.77);
  }else if(spots[r]){
   centre=spots[r].map(([x,y])=>pip(x,y,r<4?1.32:1.04)).join('');
  }else centre=portrait(r,s);
  const print=document.createElement('span');
  print.className='card-print';
  print.setAttribute('aria-hidden','true');
  print.innerHTML='<svg viewBox="0 0 100 150" focusable="false" xmlns="http://www.w3.org/2000/svg">'+centre+flip(corner)+'</svg>';
  el.className+=" illustrated";
  el.append(print);
 };
})();

// Some accessibility actions generate an entire mouse sequence. Only use
// the pointer dialog for a press at the actual cursor position. Fall back
// to the same accessible controls as the keyboard when the origin is unclear.
let pressedControl=null,mousePoint=null;
const playControl=e=>e.target.closest?.('#hand button, #startNextHand')||null;
document.addEventListener('pointermove',e=>{
 const control=e.isTrusted&&e.pointerType==='mouse'&&playControl(e);
 mousePoint=control?{control,x:e.clientX,y:e.clientY}:null;
},{capture:true,passive:true});
document.addEventListener('pointerdown',e=>{
 const target=playControl(e);
 const direct=mousePoint&&target===mousePoint.control&&e.clientX===mousePoint.x&&e.clientY===mousePoint.y;
 pressedControl=e.pointerType==='touch'||e.pointerType==='pen'||direct?target:null;
 mousePoint=null;
},true);
document.addEventListener('mousedown',e=>{
 if(!e.detail||!(e.buttons&1)||playControl(e)!==pressedControl)pressedControl=null;
},true);
for(const event of ['pointercancel','keydown','visibilitychange','bisca:return-home'])
 document.addEventListener(event,()=>{pressedControl=mousePoint=null},true);
document.addEventListener('mouseup',()=>{
 const pressed=pressedControl;
 if(pressed)setTimeout(()=>{if(pressedControl===pressed)pressedControl=null},0);
},true);
function keyboardOrReader(e,button){
 const pointer=pressedControl===button;
 pressedControl=mousePoint=null;
 return !pointer&&e.pointerType!=='touch'&&e.pointerType!=='pen'&&
  !e.sourceCapabilities?.firesTouchEvents&&!matchMedia('(pointer:coarse)').matches;
}

// Keyboard confirmation is a short group of actions, not a second document
// to read from the beginning. Keep the original modal for touch, pointer,
// spoken moves and browsers without popovers. Reuse its translated controls.
let keyboardChoice=null;
function openCardChoice(card,event){
 const dialog=$('confirm'),yes=$('yes');
 if(!keyboardOrReader(event,card)||
    typeof HTMLElement.prototype.showPopover!=='function'){
  dialog.showModal();
  if(document.activeElement!==yes)yes.focus();
  return;
 }
 const group=document.createElement('div'),listen=new AbortController();
 group.id='keyboardPlay';
 group.popover='manual';
 group.setAttribute('role','group');
 group.setAttribute('aria-label',({en:'Play',es:'Jugada',fr:'Coup',de:'Spielzug',
  it:'Giocata',pl:'Zagranie',ja:'プレイ','zh-CN':'出牌',ar:'اللعب'})[gameLanguage()]||'Jogada');
 dialog.before(group);
 group.append($('confirmText'),yes,$('no'),$('voiceConfirm'));
 yes.setAttribute('aria-describedby','confirmText');
 yes.autofocus=true;
 keyboardChoice={group,card,listen};
 try{group.showPopover()}catch{
  closeKeyboardChoice(false);
  dialog.showModal();
 }
 if(document.activeElement!==yes)yes.focus();
 if(!keyboardChoice)return;
 const options={signal:listen.signal,capture:true};
 group.addEventListener('keydown',e=>{
  if(e.key==='Escape'){
   e.preventDefault();e.stopPropagation();
   clearVoiceConfirmation();stopVoice();
  }else if(e.repeat&&(e.key==='Enter'||e.key===' '))e.preventDefault();
 },options);
 // Moving to e.g. an incoming call cancels the choice, without grabbing
 // focus back or leaving a stale card available to voice recognition.
 const outside=e=>{
  if(group.contains(e.target))return;
  clearVoiceConfirmation(false);stopVoice();
 };
 document.addEventListener('focusin',outside,options);
 document.addEventListener('pointerdown',outside,options);
}
function closeKeyboardChoice(restore){
 if(!keyboardChoice)return;
 const {group,card,listen}=keyboardChoice;
 keyboardChoice=null;
 listen.abort();
 if(group.matches(':popover-open'))group.hidePopover();
 $('yes').removeAttribute('aria-describedby');
 $('yes').autofocus=false;
 $('confirm').append(...group.children);
 group.remove();
 if(restore&&card.isConnected&&document.activeElement!==card)card.focus({preventScroll:true});
}

function cardNode(c,action,allowed){const [s,r]=c.split(':');const el=document.createElement(action?'button':'div');el.className='card'+(['copas','ouros'].includes(s)?' red':'');el.setAttribute('aria-label',label(c)+(action&&!allowed?tr(', indisponível para jogar agora'):''));if(!action)el.setAttribute('role','img');
 const rank=document.createElement('span');rank.textContent=r;rank.className='card-rank';rank.setAttribute('aria-hidden','true');const sym=document.createElement('span');sym.textContent=symbols[s];sym.className='card-suit';sym.setAttribute('aria-hidden','true');const suit=document.createElement('small');suit.textContent=extraSuits[gameLanguage()]?.[['copas','ouros','espadas','paus'].indexOf(s)]||cardTranslations[gameLanguage().slice(0,2)]?.suits[s]||s;suit.setAttribute('aria-hidden','true');const corner=document.createElement('span');corner.className='card-corner';corner.textContent=r+' '+symbols[s];corner.setAttribute('aria-hidden','true');el.append(rank,sym,suit,corner);
 printCard(el,s,r);
 el.classList.toggle('isTrump',s===state?.trump);
 if(action){el.type='button';el.dataset.card=c;el.setAttribute('aria-disabled',String(!allowed));el.onclick=event=>{
  if(!state.legal.includes(c)){announce(tr('Não podes jogar essa carta agora.'),true);return}
  clearVoiceConfirmation();stopVoice();pendingCard=c;
  $('confirmText').textContent=tr('Confirmas jogar {card}?',{card:label(c)});
  openCardChoice(el,event);
 };}
 return el;
}
function scoreText(){
 if(state.match_mode.startsWith('best'))return tr('À melhor de {n}',{n:state.match_mode.slice(-1)})+'. '+tr('Vitórias')+': '+tr('Tu')+' '+state.wins[state.seat]+', '+tr('Adversário')+' '+state.wins[1-state.seat]+'.';
 return (state.match_mode==='five'?tr('Jogo {n} de 5. ',{n:state.hand_no}):'')+phrase('score','Pontuação da partida: tu ')+state.score[state.seat]+phrase('opponent',', adversário ')+state.score[1-state.seat]+'.'}
function trumpText(){return phrase('trump','Trunfo: ')+ (extraSuits[gameLanguage()]?.[['copas','ouros','espadas','paus'].indexOf(state.trump)]||cardTranslations[gameLanguage().slice(0,2)]?.suits[state.trump]||state.trump)+'.'+(state.exposed?phrase('exposed',' Carta exposta: ')+label(state.exposed)+'.':'')}
function handText(){return state.hand.length?phrase('have','Tens ')+state.hand.map(label).join(', ')+'.':phrase('noCards','Não tens cartas.')}
function stockWarning(count){return count===4?tr('Penúltima vaza antes de esgotar o monte.'):count===2?tr('Última vaza antes de esgotar o monte.'):'';}
// Visual-only opponent representation; the server exposes the count, never the hidden cards.
function renderCasino(s){
 const opponent=$('casinoOpponent'),backs=$('casinoOpponentCards'),player=$('casinoPlayer');
 $('casinoOpponentName').textContent=s.difficulty?tr('Adversário virtual'):s.profiles?.[1-s.seat]?.name||tr('Adversário');
 opponent.dataset.turn=String(!s.paused&&s.phase==='play'&&s.turn!==s.seat);
 player.dataset.turn=String(!s.paused&&s.phase==='play'&&s.turn===s.seat);
 const count=Number.isInteger(s.opponent_count)?Math.max(0,Math.min(9,s.opponent_count)):0;
 if(backs.childElementCount!==count){
  backs.replaceChildren(...Array.from({length:count},()=>{const back=document.createElement('span');back.className='casino-card-back';return back;}));
 }
 const stock=$('casinoStock'),exposed=$('casinoExposed'),deck=$('casinoDeck');
 stock.hidden=!s.stock_count;
 if(s.stock_count){
  if(exposed.dataset.card!==s.exposed){exposed.dataset.card=s.exposed||'';exposed.replaceChildren(...(s.exposed?[cardNode(s.exposed,false,false)]:[]));}
  deck.hidden=s.stock_count<=1;
  $('casinoStockCount').textContent=String(s.stock_count);
  deck.style.setProperty('--stack',s.stock_count>12?'5px':s.stock_count>4?'3px':'1px');
 }else{exposed.replaceChildren();exposed.dataset.card='';}
}
// The server supplies the score. Rotate a rounded cube with opposite faces summing to seven.
const diceArt=(()=>{
 const axesByValue=[[0,0,0],[2,3,1],[3,1,2],[1,2,3],[1,5,4],[3,6,5],[2,4,6]];
 const spots=['','4','08','048','0268','02468','023568'];
 const impacts=[0,.25,.44,.58,.68,.75,.80];
 const reduced=()=>document.body.classList.contains('bisca-no-motion')||matchMedia('(prefers-reduced-motion: reduce)').matches;
 function paint(c,value,side,time){
  const k=side?1:-1,remain=Math.max(0,1-time/.8);
  let lift=0;
  for(let i=1;i<impacts.length;i++){
   const a=impacts[i-1],b=impacts[i];
   if(time>=a&&time<b){lift=1100*(time-a)*(b-time);break;}
  }
  const spin=remain*remain,rock=.13*Math.sin(time*40)*remain;
  const rx=.31+spin*9+rock,ry=k*(.205+spin*6.4),rz=k*(.145+spin*3.1+rock);
  const cx=Math.cos(rx),sx=Math.sin(rx),cy=Math.cos(ry),sy=Math.sin(ry),cz=Math.cos(rz),sz=Math.sin(rz);
  // Orthographic projection. Each column gives the projected direction and depth of one axis.
  const axes=[[cy*cz,cy*sz,-sy],[sx*sy*cz-cx*sz,sx*sy*sz+cx*cz,sx*cy],
              [cx*sy*cz+sx*sz,cx*sy*sz-sx*cz,cx*cy]];
  const faces=axes.map(([x,y,z],i)=>{
   const sign=z<0?-1:1,n=axesByValue[value][i];
   return {x:x*sign,y:y*sign,z:Math.abs(z),u:axes[(i+1)%3],v:axes[(i+2)%3],n:!n?0:sign>0?n:7-n};
  }).sort((a,b)=>a.z-b.z);
  c.save();
  c.setTransform(c.canvas.width/144,0,0,c.canvas.height/160,0,0);
  c.clearRect(0,0,144,160);
  c.translate(72+k*9*spin,87-13*spin);
  c.save();
  c.translate(5+lift*.28,27);c.scale(1.14,.71);
  const shadow=c.createRadialGradient(0,0,5,0,0,52+lift*.4);
  shadow.addColorStop(0,'rgba(1,10,9,'+(.82-lift*.025)+')');shadow.addColorStop(1,'rgba(1,10,9,0)');
  c.fillStyle=shadow;c.fillRect(-65,-65,130,130);c.restore();
  c.translate(0,-lift);c.scale(1+lift*.002,1+lift*.002);
  // Sweep a round bevel around the projected inner cube, then light each visible face.
  const bevel=c.createLinearGradient(-18,-45,15,46);
  bevel.addColorStop(0,'#fffef6');bevel.addColorStop(.45,'#eee8d8');bevel.addColorStop(1,'#968771');
  c.lineJoin='round';c.lineWidth=15;c.fillStyle=c.strokeStyle=bevel;
  for(const {x,y,u,v} of faces){
   c.beginPath();
   for(const [a,b] of [[-1,-1],[1,-1],[1,1],[-1,1]])c.lineTo(29*(x+a*u[0]+b*v[0]),29*(y+a*u[1]+b*v[1]));
   c.closePath();c.fill();c.stroke();
  }
  for(const {x,y,z,u,v,n} of faces){
   if(z<.025)continue;
   c.save();
   const light=Math.max(0,Math.min(1,.18+.8*z-.25*x-.24*y));
   const shade=c.createLinearGradient(-18,-50,20,48);
   const ivory=(d)=>'rgb('+[255,250,236].map((p,i)=>Math.round(p*(.65+.35*light)+d-i*5*(1-light))).join(',')+')';
   shade.addColorStop(0,ivory(22));shade.addColorStop(.45,ivory(7));shade.addColorStop(1,ivory(-16));
   c.transform(u[0],u[1],v[0],v[1],36*x,36*y);
   c.beginPath();c.roundRect(-33,-33,66,66,7);
   c.fillStyle=shade;c.fill();c.lineWidth=1.2;c.strokeStyle='rgba(255,255,255,'+(.15+light*.45)+')';c.stroke();
   if(n){
    for(const pos of spots[n]){
     const px=(Number(pos)%3-1)*19,py=(Math.floor(Number(pos)/3)-1)*19,r=n===1?8:6.25;
     const inset=c.createRadialGradient(px+1.5,py+2.6,.5,px,py,r);
     inset.addColorStop(0,n===1?'#e83b2f':'#394355');inset.addColorStop(.7,n===1?'#b11d1a':'#111827');inset.addColorStop(1,n===1?'#610e0a':'#030810');
     c.beginPath();c.arc(px,py,r,0,Math.PI*2);c.fillStyle=inset;c.fill();
     c.strokeStyle='rgba(255,255,255,.55)';c.lineWidth=.85;c.stroke();
    }
   }else if(z>.8){
    c.fillStyle='#726751';c.font='bold 38px system-ui';c.textAlign='center';c.fillText('?',0,14);
   }
   c.restore();
  }
  c.restore();
 }
 function draw(slot,number,side,roll){
  const value=Number(number)||0,key=String(value);
  if(slot.dataset.face===key)return;
  slot.dataset.face=key;
  const canvas=document.createElement('canvas');
  canvas.width=288;canvas.height=320;canvas.setAttribute('aria-hidden','true');
  const ctx=canvas.getContext('2d');
  if(!ctx||!ctx.roundRect){slot.textContent=value?String.fromCodePoint(0x2680+value-1):'?';return;}
  slot.replaceChildren(canvas);
  const start=performance.now();
  function frame(now){
   if(!canvas.isConnected||slot.firstChild!==canvas)return;
   const t=value&&roll&&!reduced()?Math.max(0,(now-start)/1000):.8;
   paint(ctx,value,side,t);
   if(t<.8)requestAnimationFrame(frame);
  }
  frame(start);
 }
 return {draw,impacts};
})();
function soundDice(){
 document.dispatchEvent(new CustomEvent('bisca:dice-roll',{detail:{impacts:diceArt.impacts}}));
}
let diceVisualTimer=null;
function hideDiceResult(){
 clearTimeout(diceVisualTimer);
 const display=$('diceResultVisual');
 if(display){display.hidden=true;display.replaceChildren();}
}
document.addEventListener('bisca:return-home',hideDiceResult);
function showDiceResult(values,seat,previousDice){
 const display=$('diceResultVisual')||(()=>{const el=document.createElement('div');el.id='diceResultVisual';el.setAttribute('aria-hidden','true');$('game').append(el);return el;})();
 hideDiceResult();
 display.hidden=false;
 [seat,1-seat].forEach((player,i)=>{
  const slot=document.createElement('span');slot.className='dice-face';display.append(slot);
  diceArt.draw(slot,values[player],i,!previousDice?.[player]);
 });
 diceVisualTimer=setTimeout(hideDiceResult,values[0]===values[1]?8000:6000);
 soundDice();
}
function diceReport(s,values){
 const i=s.seat,j=1-i;
 const a=s.profiles?.[i]?.name,b=s.difficulty?tr('Adversário virtual'):s.profiles?.[j]?.name;
 const tie=values[i]===values[j],won=values[i]>values[j];
 if(gameLanguage()!=='pt-PT'){
  return (a||tr('O teu dado'))+': '+values[i]+'. '+(b||tr('Adversário'))+': '+values[j]+'. '+
   tr(tie?'Empate. Novo lançamento.':won?'Começas tu.':'Começa o adversário.');
 }
 const mine=a&&a!==b?a+' tirou':'Tiraste';
 const theirs=b&&a!==b?b:'O adversário';
 const first=won?(a&&a!==b?a+' ganhou o lançamento e começa a jogar.':'Ganhaste o lançamento e começas a jogar.'):
  theirs+' ganhou o lançamento e começa a jogar.';
 return mine+' '+values[i]+'. '+theirs+' tirou '+values[j]+'. '+(tie?'Empate. Novo lançamento.':first);
}
// Backward screen-reader traversal from the first card: turn, opponent, trump.
// Keep these passive and stable. The game announcement queue handles speech.
function updateHandReading(s){
 const active=s.hand?.length&&(s.phase==='play'||s.phase==='trick');
 function sync(id,value){
  const el=$(id),text=active?value.trim():'';
  if(el.textContent!==text)el.textContent=text;
  if(el.hidden!==!text)el.hidden=!text;
 }
 sync('handTurn',$('turn').textContent);
 sync('handOpponent',lastOpponentCard?lastOpponentLine.textContent:'');
 sync('handTrump',$('trump').textContent);
}
// Between hands keep the dealt cards out of the DOM, speech and voice commands
// until the shuffle finishes. Polling continues, including a fast first lead.
let pendingDeal=null;
function cancelDeal(){
 if(pendingDeal)clearTimeout(pendingDeal.timer);
 pendingDeal=null;
}
document.addEventListener('bisca:return-home',cancelDeal);
function waitForShuffle(previous){
 const next=state;
 const opening=next.phase==='play'&&!next.paused&&!next.last_trick&&!document.hidden;
 if(pendingDeal){
  const {waiting,latest}=pendingDeal;
  if(opening&&previous===waiting&&next.id===latest.id&&next.seat===latest.seat&&
     next.match_id===latest.match_id&&next.hand_no===latest.hand_no){
   pendingDeal.latest=next;
   state=waiting;
   return true;
  }
  // A pause, a reload or a change of table takes precedence.
  cancelDeal();
  return false;
 }
 const duration=2000;
 if(!opening||previous?.phase!=='hand_end'||previous.id!==next.id||previous.seat!==next.seat||
    previous.match_id!==next.match_id||next.hand_no!==previous.hand_no+1||
    !window.biscaShuffleDeal?.(duration))return false;
 // The completed hand has no playable cards. Retire its result and start
 // button now, and keep the normal new-turn announcement and focus for later.
 const waiting={...previous,phase:'shuffling',result:null};
 state=waiting;
 const job=pendingDeal={waiting,latest:next};
 job.timer=setTimeout(()=>{
  if(pendingDeal!==job||state!==waiting)return;
  pendingDeal=null;
  state=job.latest;
  render(waiting);
 },duration);
 $('startNextHand').hidden=true;
 $('result').textContent='';
 $('trump').textContent='';
 $('stock').textContent='';
 if($('perfectHand'))$('perfectHand').hidden=true;
 return true;
}
function render(previous){
 if(waitForShuffle(previous))return;
 // Project the server's hand once for the card buttons, speech and legal moves.
 if(window.biscaOrderedHand)state=window.biscaOrderedHand(state);
 const s=state;
 const sameTable=previous&&previous.id===s.id&&previous.match_id===s.match_id&&previous.hand_no===s.hand_no;
 // The server's play order, not the visual order, determines the reply.
 const winningReply=sameTable&&s.phase==='trick'&&s.table.length===2&&s.table[1].seat===s.trick_winner&&
  !previous.table?.some(p=>p.card===s.table[1].card) ? s.table[1] : null;
 document.dispatchEvent(new CustomEvent('bisca:state',{detail:{previous,current:s,winningReply}}));
 $('lobby').hidden=true;$('game').hidden=false;const roomText=s.difficulty?tr('Adversário virtual — nível ')+tr(difficultyNames[s.difficulty]):tr('Código da mesa: ')+s.id;if($('roomCode').textContent!==roomText)$('roomCode').textContent=roomText;$('share').hidden=s.phase!=='waiting'||!!s.difficulty;
 $('waiting').hidden=s.phase!=='waiting';$('board').hidden=s.phase==='waiting';
 const dicePanel=$('dicePanel')||(()=>{const p=document.createElement('section');p.id='dicePanel';const h=document.createElement('h2');h.textContent=tr('Sorteio inicial');const status=document.createElement('p');status.id='diceStatus';const b=document.createElement('button');b.id='rollDice';b.type='button';b.textContent=tr('Lançar dado');b.onclick=()=>api('roll');const faces=document.createElement('div');faces.id='diceFaces';faces.setAttribute('aria-hidden','true');for(let i=0;i<2;i++){const f=document.createElement('span');f.className='dice-face';faces.append(f);}p.append(h,faces,status,b);$('board').before(p);return p;})();
 if(s.phase==='dice'){
  dicePanel.querySelector('h2').textContent=tr('Sorteio inicial');
  if($('rollDice').textContent!==tr('Lançar dado'))$('rollDice').textContent=tr('Lançar dado');
 }
 dicePanel.hidden=s.phase!=='dice';
 if(previous?.id!==s.id||s.phase==='waiting')hideDiceResult();
 if(previous?.id===s.id&&previous.phase==='dice'){
  if(s.phase==='dice'&&s.dice_round!==previous.dice_round&&s.dice_previous)showDiceResult(s.dice_previous,s.seat,previous.dice);
  else if(s.phase!=='dice'&&s.dice_previous)showDiceResult(s.dice_previous,s.seat,previous.dice);
  else if(s.phase==='dice'&&s.dice.some((v,i)=>v&&v!==previous.dice?.[i])){hideDiceResult();soundDice();}
 }
 if(s.phase==='waiting'){if(previous?.phase!=='waiting')announce(tr('Mesa criada. À espera do segundo jogador.'));return;}
 if(s.phase==='dice'){
  $('board').hidden=true;
  const own=s.dice[s.seat],other=s.dice[1-s.seat];
  [own,other].forEach((v,i)=>diceArt.draw($('diceFaces').children[i],v,i,previous?.id===s.id&&previous.phase==='dice'));
  const tie=s.dice_previous&&s.dice_previous[0]===s.dice_previous[1]?
   diceReport(s,s.dice_previous)+' ':'';
  const rival=s.profiles[1-s.seat]?.name||tr('Adversário');
  const prompt=(s.can_roll?tr('Lança o teu dado.')+' ':'')+(!other?tr('Falta lançar o dado: {name}.',{name:rival}):'');
  dicePanel.dataset.ready=String(s.can_roll);
  const message=(s.can_roll?tie:'')+prompt+(own?' '+tr('O teu dado')+': '+own+'.':'')+(other?' '+rival+': '+other+'.':'');
  const roll=$('rollDice');
  roll.setAttribute('aria-describedby','diceStatus');
  roll.disabled=!s.can_roll;
  if($('diceStatus').textContent!==message) $('diceStatus').textContent=message;
  if(previous?.phase!=='dice'||previous.dice_round!==s.dice_round||String(previous.dice)!==String(s.dice)){
   if(s.can_roll && (!previous?.can_roll||previous.dice_round!==s.dice_round)&&document.activeElement!==roll){
    // The focused button already reads its description, including ties.
    roll.focus();
    if(document.activeElement!==roll)announce(message,true,false,'',false);
   }else announce(message,true,false,'',false);
  }

  return;
 }
 if(previous?.phase==='dice'&&s.dice_previous){
  // The first turn used to overwrite the dice result in the very same render.
  queueGameAnnouncement(diceReport(s,s.dice_previous),'',null,false);
 }
 if($('score').textContent!==scoreText())$('score').textContent=scoreText();if($('trump').textContent!==trumpText())$('trump').textContent=trumpText();const warning=stockWarning(s.stock_count);$('stock').textContent=tr('Monte: {n} cartas. O adversário tem {m} cartas.',{n:s.stock_count,m:s.opponent_count})+(warning?' '+warning:'');
 const turn=s.paused?tr('Jogo em pausa.'):s.phase==='play'?(s.turn===s.seat?phrase('yourTurn','É a tua vez de jogar.'):phrase('theirTurn','É a vez do adversário.')):' ';if($('turn').textContent!==turn)$('turn').textContent=turn;$('turn').dataset.active=String(!s.paused&&s.phase==='play'&&s.turn===s.seat);
 const flightOrigins=new Map([...$('hand').children].map(el=>[el.dataset.card,el.getBoundingClientRect()]));
 const opponentOrigin=$('casinoOpponentCards').lastElementChild?.getBoundingClientRect()||$('casinoOpponent').getBoundingClientRect();
 renderCasino(s);
 const sig=JSON.stringify([s.table,s.trick_winner,s.trump,s.profiles.map(p=>p?.name),gameLanguage()]);if(sig!==tableSignature){
  tableSignature=sig;
  const incoming=[];
  $('table').replaceChildren(...s.table.map(t=>{
   const d=document.createElement('div');d.className='tablecard';d.dataset.seat=t.seat===s.seat?'you':'opponent';
   if((sameTable||previous?.phase==='dice')&&!previous?.table?.some(p=>p.card===t.card))incoming.push({d,t});
   const l=document.createElement('span');l.textContent=t.seat!==s.seat&&s.difficulty?tr('Adversário virtual'):s.profiles?.[t.seat]?.name||tr(t.seat===s.seat?'Tu':'Adversário');d.append(l,cardNode(t.card,false,false));return d;
  }));
  let replyFlight=null;
  if(!document.body.classList.contains('bisca-no-motion')&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
   for(const {d,t} of incoming){
    const from=t.seat===s.seat?flightOrigins.get(t.card):opponentOrigin;
    const target=d.getBoundingClientRect();
    const dx=from?from.left+from.width/2-target.left-target.width/2:0;
    const dy=from?from.top+from.height/2-target.top-target.height/2:(t.seat===s.seat?100:-100);
    if(d.animate){
     const flight=d.animate([
      {translate:dx+'px '+dy+'px',scale:'.84',rotate:t.seat===s.seat?'9deg':'-9deg',opacity:.8},
      {translate:'0px 0px',scale:'1',rotate:'0deg',opacity:1}
     ],{duration:900,easing:'cubic-bezier(.15,.7,.25,1)',fill:'none'});
     if(t===winningReply)replyFlight=flight;
    }else{
     d.classList.add('entering');
     if(t===winningReply)replyFlight=d;
    }
   }
  }
  if(winningReply&&!s.paused&&!document.hidden){
   const version=sessionVersion;
   const land=()=>{
    if(version!==sessionVersion||document.hidden||state?.phase!=='trick'||state.paused||
       state.match_id!==s.match_id||state.event!==s.event)return;
    document.dispatchEvent(new CustomEvent('bisca:winning-reply',{detail:{won:s.seat===winningReply.seat}}));
   };
   if(!replyFlight)land(); // Motion disabled: keep sound and touch independent.
   else if(replyFlight instanceof Element)replyFlight.addEventListener('animationend',land,{once:true});
   else replyFlight.addEventListener('finish',land,{once:true});
  }
 }
 const hs=JSON.stringify([s.hand,s.legal,s.trump]);if(hs!==handSignature){handSignature=hs;const focused=document.activeElement?.dataset?.card;const old=[...$('hand').children];const index=old.findIndex(e=>e.dataset.card===focused);const existing=new Map(old.map(e=>[e.dataset.card,e]));for(const c of s.hand){let el=existing.get(c);if(!el)el=cardNode(c,true,s.legal.includes(c));el.classList.toggle('isTrump',c.split(':')[0]===s.trump);const allowed=s.legal.includes(c);const disabled=String(!allowed),description=label(c)+(allowed?'':tr(', indisponível para jogar agora'));if(el.getAttribute('aria-disabled')!==disabled)el.setAttribute('aria-disabled',disabled);if(el.getAttribute('aria-label')!==description)el.setAttribute('aria-label',description);const position=s.hand.indexOf(c),current=$('hand').children[position];if(current!==el)$('hand').insertBefore(el,current||null);existing.delete(c)}for(const e of existing.values())e.remove();if(focused){const target=[...$('hand').children].find(e=>e.dataset.card===focused)||$('hand').children[Math.min(index,$('hand').children.length-1)];if(target&&target!==document.activeElement)target.focus({preventScroll:true})}}

 const sameHand=previous&&previous.id===s.id&&previous.hand_no===s.hand_no&&previous.phase!=='waiting'&&Array.isArray(previous.hand);
 if(!sameHand){seenCards.clear();lastTrickEvent=null;lastOpponentCard=null;lastOpponentLine.textContent=tr('O adversário ainda não jogou.');lastOpponentButton.disabled=true;}
 const parts=[],turnNotices=new Set();
 if(!sameHand&&s.difficulty)parts.push(tr('Estás a jogar contra o computador, nível {level}.',{level:tr(difficultyNames[s.difficulty])}));
 // The last completed trick can have disappeared between two polls.
 // Cards are unique within each hand; do not announce a card again on the next poll.
 replayTrickButton.disabled=!s.last_trick?.cards?.length;
 adviceButton.hidden=s.difficulty!=='learning';adviceButton.disabled=!s.legal?.length;
 const completed=s.last_trick&&s.last_trick.event!==lastTrickEvent;
 const candidates=[...(completed?(s.last_trick.cards||[]):[]),...s.table];
 for(const t of candidates){
  if(seenCards.has(t.card))continue;
  seenCards.add(t.card);
  if(t.seat!==s.seat||saved('bisca-detail')!=='brief')parts.push(played(t));
  if(t.seat!==s.seat){
   lastOpponentCard=t.card;
   lastOpponentLine.textContent=tr('Última carta do adversário: ')+label(t.card)+'.';
   lastOpponentButton.disabled=false;
  }
 }
 updateHandReading(s);
 if(completed){
  if(document.getElementById('animalEffects')?.checked)animalQuietUntil=performance.now()+600;
  document.dispatchEvent(new CustomEvent('bisca:animal',{detail:{won:s.last_trick.winner===s.seat}}));
  parts.push(s.last_trick.winner===s.seat?phrase('wonTrick','Ganhaste a baza.'):phrase('lostTrick','O adversário ganhou a baza.'));
  lastTrickEvent=s.last_trick.event;
 }else if(s.phase==='trick'&&!s.last_trick&&(!sameHand||previous.phase!=='trick')){
  parts.push(s.trick_winner===s.seat?phrase('wonTrick','Ganhaste a baza.'):phrase('lostTrick','O adversário ganhou a baza.'));
 }
 if(!s.paused&&s.phase==='play'&&(!sameHand||previous.paused||previous.phase!==s.phase||previous.turn!==s.turn||parts.length)){turnNotices.add(parts.length);parts.push(turn);}
 if(s.result){
  // The result replaces outstanding turn prompts, including on reconnection.
  // Never compete with a focused button by also reading into the live region.
  if(pendingCard)clearVoiceConfirmation();
  renderResult(s,previous);
  return;
 }
 $('startNextHand').hidden=true;
 if($('result').textContent)$('result').textContent='';
 // Only compare successive snapshots of the same hand and table. Initial dealing
 // and reconnecting must not be mistaken for a purchase from the stock.
 const newWarning=warning&&(!sameHand||previous.stock_count!==s.stock_count)?warning:'';
 const drawn=sameHand&&previous.stock_count>s.stock_count?s.hand.filter(c=>!previous.hand.includes(c)):[];
 const privateText=drawn.map(c=>phrase('received','Recebeste ')+label(c)+'.').join(' ');
 if(newWarning)parts.push(newWarning);
 if(saved('bisca-detail')==='full'&&s.phase==='play'&&!s.paused&&s.turn===s.seat&&(!sameHand||previous.turn!==s.turn||previous.phase!=='play')){
  turnNotices.add(parts.length);
  parts.push(trumpText()+' '+tr('Monte: {n} cartas.',{n:s.stock_count})+' '+tr('Cartas jogáveis: {n}.',{n:s.legal.length}));
 }
 // Announce each event separately so TalkBack does not skip the opponent's card.
 for(let i=0;i<parts.length;i++)queueGameAnnouncement(parts[i],i===parts.length-1?privateText:'',turnNotices.has(i)?turnKeyFor(s):null);
 if(!parts.length&&privateText)queueGameAnnouncement('',privateText);
 if(pendingCard&&!s.legal.includes(pendingCard))clearVoiceConfirmation();
}
function resultText(s){
 const {points:p,gained:g,early}=s.result,i=s.seat,j=1-i;
 const earlyEnd={
  'pt-PT':'Fim antecipado: as cartas restantes não valem pontos. ',
  en:'Hand ended early: the remaining cards are worth zero points. ',
  es:'Fin anticipado: las cartas restantes no valen puntos. ',
  fr:'Fin anticipée : les cartes restantes ne valent aucun point. ',
  de:'Vorzeitiges Ende: Die verbleibenden Karten zählen keine Punkte. ',
  ja:'残りのカードに得点がないため、ラウンドを早期終了しました。 ',
  'zh-CN':'剩余牌均为零分，本局提前结束。 ',
  ar:'انتهت الجولة مبكرًا لأن البطاقات المتبقية لا تساوي نقاطًا. ',
  it:'Mano conclusa in anticipo: le carte rimanenti valgono zero punti. ',
  pl:'Rozdanie zakończone wcześniej: pozostałe karty nie mają wartości punktowej. '
 };
 const outcome=tr(p[i]===p[j]?'O jogo terminou empatado.':p[i]>p[j]?'Ganhaste o jogo.':'O adversário ganhou o jogo.');
 const cards=gameLanguage()==='pt-PT'
  ?'Pontos nas cartas. Tu '+p[i]+', adversário '+p[j]+'.'
  :endPhrase('hand','Fim da mão. Tu: ')+p[i]+endPhrase('cardPoints',' pontos nas cartas; adversário: ')+p[j]+'.';
 let result=outcome+' '+cards+endPhrase('gamePoints',' Pontos de jogo ganhos: tu ')+g[i]+phrase('opponent',', adversário ')+g[j]+'. '+scoreText();
 if(s.phase==='match_end'){
  const tally=s.match_mode.startsWith('best')?s.wins:s.score;
  result+=' '+(tally[i]===tally[j]?tr('A partida terminou empatada.'):tally[i]>tally[j]?endPhrase('won','Ganhaste a partida!'):endPhrase('lost','O adversário ganhou a partida.'));
 }
 if(early)result+=' '+(earlyEnd[gameLanguage()]||earlyEnd.en).trim();
 return result;
}
let pendingResultFocus=false;
function renderResult(s,previous){
 const result=$('result'),button=$('startNextHand'),text=resultText(s);
 const first=!previous?.result||previous.id!==s.id||previous.match_id!==s.match_id||previous.hand_no!==s.hand_no;
 const more=s.phase==='hand_end';
 if(result.textContent!==text)result.textContent=text;
 if(button.hidden===more)button.hidden=!more;
 if(button.disabled!==!!s.paused)button.disabled=!!s.paused;
 if(first){
  clearAnnouncementQueue();
  $('notice').replaceChildren();
  pendingResultFocus=more;
  if($('audio').checked)say(text);
  if(!more)announce(text,true,false,'',false);
 }
 // Wait for the table to be accessible. Do not steal focus on later polls,
 // including after the player moves to the result or opens the score sheet.
 if(!pendingResultFocus||!more||s.paused||document.hidden||!$('settingsMenu').hidden||
    !$('leavePanel').hidden||document.querySelector('dialog[open]'))return;
 pendingResultFocus=false;
 // Keep the score and centre of the felt in view. Default focus scrolling
 // can put the button in the middle and the entire collection above the screen.
 button.focus({preventScroll:true});
 if(document.activeElement===button)button.scrollIntoView?.({block:'nearest',behavior:'instant'});
 if(document.activeElement!==button)announce(text,true,false,'',false);
 // Let the reader finish naming the control before hands-free recognition.
 nextAutoAt=Math.max(nextAutoAt,Date.now()+2500);
}
function startNextHand(){
 if(state?.phase!=='hand_end'||state.paused)return;
 const {match_id,hand_no}=state,version=sessionVersion;
 const submit=()=>{
  if(sessionVersion!==version||state?.phase!=='hand_end'||state.paused||
     state.match_id!==match_id||state.hand_no!==hand_no)return;
  if(busy){setTimeout(submit,80);return;}
  stopVoice();
  api('next',{match_id,hand_no});
 };
 submit();
}
$('startNextHand').onclick=startNextHand;
function readScore(){read(state.result?$('result').textContent:scoreText())}
function normal(t){return t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^\p{L}\p{N} ]/gu,' ').replace(/\s+/g,' ').trim()}
const voiceAliases={
 en:{suits:{copas:['hearts','heart'],ouros:['diamonds','diamond'],espadas:['spades','spade'],paus:['clubs','club']},ranks:{A:['ace'],R:['king'],V:['jack'],D:['queen'],'7':['seven'],'6':['six'],'5':['five'],'4':['four'],'3':['three'],'2':['two']}},
 es:{suits:{copas:['copas'],ouros:['oros'],espadas:['espadas'],paus:['bastos']},ranks:{A:['as'],R:['rey'],V:['sota'],D:['dama','caballo'],'7':['siete'],'6':['seis'],'5':['cinco'],'4':['cuatro'],'3':['tres'],'2':['dos']}},
 fr:{suits:{copas:['coeurs','coeur'],ouros:['carreaux','carreau'],espadas:['piques','pique'],paus:['trefles','trefle']},ranks:{A:['as'],R:['roi'],V:['valet'],D:['dame'],'7':['sept'],'6':['six'],'5':['cinq'],'4':['quatre'],'3':['trois'],'2':['deux']}},
 de:{suits:{copas:['herz'],ouros:['karo'],espadas:['pik'],paus:['kreuz']},ranks:{A:['ass'],R:['konig','koenig'],V:['bube'],D:['dame'],'7':['sieben'],'6':['sechs'],'5':['funf','fuenf'],'4':['vier'],'3':['drei'],'2':['zwei']}}
};
function voiceCardMatch(card,t){
 const [s,r]=card.split(':'),aliases=voiceAliases[gameLanguage().slice(0,2)];
 const lang=gameLanguage();if(extraLocales.includes(lang)){const words=normal(extraCard(card,lang));return t.includes(words);}
 const suitWords=[s,...(aliases?.suits[s]||[])],rankWords=[names[r],r,...(aliases?.ranks[r]||[])];
 return suitWords.some(w=>new RegExp('\\b'+normal(w)+'\\b').test(t))&&rankWords.some(w=>new RegExp('\\b'+normal(w)+'\\b').test(t));
}
const commandAliases={
 en:[['yes','sim'],['confirm','confirmar'],['no','nao'],['cancel','cancelar'],['next hand','proxima mao'],['new game','nova partida'],['score','pontuacao'],['result','resultado'],['trump','trunfo'],['stock','monte'],['my cards','minhas cartas'],['read cards','ler cartas'],['my hand','minhas cartas'],['whose turn','vez'],['table','mesa'],['collect','recolher']],
 es:[['si','sim'],['confirmar','confirmar'],['no','nao'],['cancelar','cancelar'],['siguiente mano','proxima mao'],['nueva partida','nova partida'],['puntuacion','pontuacao'],['resultado','resultado'],['triunfo','trunfo'],['mazo','monte'],['mis cartas','minhas cartas'],['leer cartas','ler cartas'],['mi mano','minhas cartas'],['turno','vez'],['mesa','mesa'],['recoger','recolher']],
 fr:[['oui','sim'],['confirmer','confirmar'],['non','nao'],['annuler','cancelar'],['main suivante','proxima mao'],['nouvelle partie','nova partida'],['score','pontuacao'],['resultat','resultado'],['atout','trunfo'],['pioche','monte'],['mes cartes','minhas cartas'],['lire les cartes','ler cartas'],['mon jeu','minhas cartas'],['tour','vez'],['table','mesa'],['ramasser','recolher']],
 de:[['ja','sim'],['bestatigen','confirmar'],['nein','nao'],['abbrechen','cancelar'],['nachste runde','proxima mao'],['neues spiel','nova partida'],['punktestand','pontuacao'],['ergebnis','resultado'],['trumpf','trunfo'],['stapel','monte'],['meine karten','minhas cartas'],['karten vorlesen','ler cartas'],['meine hand','minhas cartas'],['wer ist dran','vez'],['tisch','mesa'],['einsammeln','recolher']]
};
function normalizeVoiceCommand(raw){
 let t=normal(raw);
 if(state?.phase==='hand_end'&&(t==='iniciar novo jogo'||t===normal(tr('Iniciar novo jogo'))))return 'proxima mao';
 const extra={ja:[['はい','sim'],['いいえ','nao'],['手札','minhas cartas'],['切り札','trunfo'],['得点','pontuacao']], 'zh-CN':[['是','sim'],['否','nao'],['我的手牌','minhas cartas'],['王牌','trunfo'],['比分','pontuacao']],ar:[['نعم','sim'],['لا','nao'],['بطاقاتي','minhas cartas'],['النوع الرابح','trunfo'],['النتيجة','pontuacao']],it:[['si','sim'],['no','nao'],['le mie carte','minhas cartas'],['briscola','trunfo'],['punteggio','pontuacao']],pl:[['tak','sim'],['nie','nao'],['moje karty','minhas cartas'],['atut','trunfo'],['wynik','pontuacao']]};
 const aliases=extra[gameLanguage()]||commandAliases[gameLanguage().slice(0,2)]||[];
 // Translate only whole commands, leaving card names unchanged for voiceCardMatch.
 for(const [source,target] of aliases){
  const term=normal(source);
  if(t===term)return target;
 }
 return t;
}
function parseVoice(raw,automatic=false){const t=normalizeVoiceCommand(raw);if(!state||state.phase==='waiting')return;
 if(!state.hand||automatic&&!autoCommandAllowed(t))return;
 if(!pendingCard&&window.reviewCommand?.(t,true,automatic))return;
 if(!pendingCard&&window.tableQuery?.(t,true))return;
 if(pendingCard){if(/\b(nao|cancelar|cancela)\b/.test(t)){confirm(false);return}if(/\b(sim|confirmo|confirmar|jogar carta)\b/.test(t)){confirm(true);return}if($('audio').checked)say(tr('Diz sim para confirmar ou não para cancelar.'));return}
 if(t==='pedir conselho'&&state.difficulty==='learning'){askAdvice();return;}
 if(/^(?:(?:repetir|ouvir|ler) )?ultima (?:vaza|baza)$/.test(t)){replayLastTrick();return}
 if(/\b(recolher|recolhe)\b/.test(t)){read(tr('As vazas são recolhidas automaticamente.'));return}
 if(t==='proxima mao'&&state.phase==='hand_end'){startNextHand();return}
 if(/\b(pontuacao|resultado)\b/.test(t)){readScore();return}
 if(/\b(trunfo)\b/.test(t)&&!t.includes('jogar')){read(trumpText());return}
 if(/\b(monte)\b/.test(t)){read(tr('Monte: {n} cartas.',{n:state.stock_count}));return}
 if(/\b(minhas cartas|ler cartas|ouvir cartas|mao)\b/.test(t)){read(handText());return}
 if(/\b(vez|mesa|jogada)\b/.test(t)&&!t.includes('jogar')){read(state.table.length?state.table.map(x=>played(x)).join(' '):$('turn').textContent||tr('Não há cartas na mesa.'));return}
 const c=state.hand.find(card=>voiceCardMatch(card,t));
 if(c&&state.legal.includes(c)){pendingCard=c;const prompt=tr('Confirmas jogar {card}?',{card:label(c)});if(automatic){autoPrompt.textContent=prompt;autoConfirmation.hidden=false;announce(prompt,true);nextAutoAt=Date.now()+Math.max(2200,prompt.length*65);}else{$('confirmText').textContent=prompt;$('confirm').showModal();$('yes').focus();if($('audio').checked)say(prompt);}return;}
 announce(c?tr('Essa carta não pode ser jogada agora.'):tr('Não reconheci uma carta da tua mão. Tenta novamente.'),true);
}
function clearVoiceConfirmation(restore=true){
 pendingCard=null;
 closeKeyboardChoice(restore);
 if($('confirm').open)$('confirm').close();
 autoConfirmation.hidden=true;
}
let requestedPlay=null;
function requestCardPlay(card){
 if(requestedPlay||!state?.legal.includes(card))return;
 const version=sessionVersion, event=state.event, until=Date.now()+2500;
 // Invalidate queued reminders immediately, even during a slow play request.
 for(const item of gameQueue)if(item.turnKey)item.turnKey='expired';
 requestedPlay={card,version,event};
 const attempt=()=>{
  if(sessionVersion!==version||state?.event!==event||!state?.legal.includes(card)||Date.now()>until){requestedPlay=null;return;}
  if(busy){setTimeout(attempt,50);return;}
  requestedPlay=null;api('play',{card});
 };
 attempt();
}
// Cancel immediately, but allow the browser to expose the description
// before popover dismissal restores focus. A new action takes precedence.
function correctCardChoice(){
 const choice=keyboardChoice,card=choice?.card,reason=$('correctionReason');
 if(choice?.correcting)return;
 if(!reason||!card?.isConnected||card.hasAttribute('aria-describedby'))return confirm(false);
 choice.correcting=true;
 pendingCard=null;
 stopVoice();
 const previousFocus=document.activeElement;
 const signal=choice.listen.signal;
 card.setAttribute('aria-describedby',reason.id);
 const forget=()=>{
  if(card.getAttribute('aria-describedby')===reason.id)card.removeAttribute('aria-describedby');
 };
 signal.addEventListener('abort',forget,{once:true});
 setTimeout(()=>{
  if(keyboardChoice!==choice)return;
  if(!card.isConnected||document.hidden||document.activeElement!==previousFocus||
     !state?.legal?.includes(card.dataset.card)){
   closeKeyboardChoice(false);
   return;
  }
  signal.removeEventListener('abort',forget);
  card.addEventListener('blur',forget,{once:true});
  closeKeyboardChoice(true);
  if(document.activeElement!==card){
   card.removeEventListener('blur',forget);
   forget();announce(reason.textContent,true);
  }else if($('audio').checked)say(reason.textContent);
 },100);
}
function confirm(ok){if(keyboardChoice?.correcting)return;const c=pendingCard;clearVoiceConfirmation();stopVoice();if(ok&&c)requestCardPlay(c);else announce(tr('Jogada cancelada.'),true)}
// A persistent fallback remains available after automatic trick collection.
const lastOpponentLine=document.createElement('p');
lastOpponentLine.textContent=tr('O adversário ainda não jogou.');
const lastOpponentButton=document.createElement('button');
lastOpponentButton.type='button';lastOpponentButton.textContent=tr('Ouvir última carta do adversário');lastOpponentButton.disabled=true;
lastOpponentButton.onclick=()=>{if(lastOpponentCard)read(phrase('opponentPlayed','O teu adversário jogou ')+label(lastOpponentCard)+'.');};
const replayTrickButton=document.createElement('button');
replayTrickButton.type='button';replayTrickButton.textContent=tr('Ouvir última vaza');replayTrickButton.disabled=true;
function replayLastTrick(){
 const trick=state?.last_trick;
 if(!trick?.cards?.length){read(tr('Ainda não há uma vaza concluída.'));return;}
 read(tr('Última vaza: ')+trick.cards.map(played).join(' ')+' '+(trick.winner===state.seat?phrase('wonTrick','Ganhaste a baza.'):phrase('lostTrick','O adversário ganhou a baza.')));
}
replayTrickButton.onclick=replayLastTrick;
const adviceButton=document.createElement('button');adviceButton.type='button';adviceButton.hidden=true;adviceButton.textContent=tr('Pedir conselho');adviceButton.onclick=askAdvice;
function askAdvice(){
 if(state?.difficulty!=='learning'||!state.legal?.length)return;
 const ranks=['2','3','4','5','6','D','V','R','7','A'],points=[0,0,0,0,0,2,3,4,10,11];
 const split=c=>c.split(':'),rank=c=>ranks.indexOf(split(c)[1]),value=c=>points[rank(c)],cost=c=>value(c)+.18*rank(c)+(split(c)[0]===state.trump?5:0);
 const lead=state.table?.[0]?.card;
 const wins=lead?state.legal.filter(c=>split(c)[0]===split(lead)[0]?rank(c)>rank(lead):split(c)[0]===state.trump):[];
 const pool=wins.length?wins:state.legal;
 const card=[...pool].sort((a,b)=>cost(a)-cost(b))[0];
 read(tr('Sugestão: ')+label(card)+'. '+tr(state.legal.length===1?'É a única carta permitida.':wins.length?'Permite ganhar a vaza com menor custo.':'Poupa cartas de maior valor e trunfos quando possível.'));
}
$('casinoSurface').after(lastOpponentLine,lastOpponentButton,replayTrickButton,adviceButton);
const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
// Explicit opt-in, scoped to the foreground table. Never steal focus in automatic mode.
let recognitionMode=null,nextAutoAt=0,autoErrors=0,autoBlocked=false;
const autoLabel=document.createElement('label');autoLabel.className='check';
const autoVoice=document.createElement('input');autoVoice.type='checkbox';autoVoice.id='autoVoice';
// A deliberate opt-in is remembered for this browser, separately from any table token.
autoVoice.checked=!!SR&&saved('bisca-auto-voice')==='1';
autoLabel.append(autoVoice,document.createTextNode(' Jogar por voz sem tocar no ecrã (experimental)'));
const autoStatus=document.createElement('p');
autoStatus.textContent=autoVoice.checked?tr('Escuta automática em espera.'):tr('Escuta automática desligada.');
const autoHelp=document.createElement('p');
autoHelp.textContent='Quando for a tua vez, diz jogar seguido do nome da carta; depois responde sim ou não. Podes continuar a usar os gestos do TalkBack e os botões. O microfone pode recorrer ao serviço de reconhecimento do navegador.';
const autoConfirmation=document.createElement('section');autoConfirmation.hidden=true;autoConfirmation.setAttribute('aria-label',tr('Confirmar jogada por voz'));
const autoPrompt=document.createElement('p');
const autoYes=document.createElement('button');autoYes.type='button';autoYes.textContent=tr('Confirmar jogada por voz');
const autoNo=document.createElement('button');autoNo.type='button';autoNo.textContent=tr('Cancelar jogada por voz');
autoConfirmation.append(autoPrompt,autoYes,autoNo);autoYes.onclick=()=>confirm(true);autoNo.onclick=()=>confirm(false);
$('voice').parentElement.before(autoLabel,autoStatus,autoHelp,autoConfirmation);
if(!SR){autoVoice.disabled=true;autoStatus.textContent=tr('O navegador não disponibiliza reconhecimento de voz.');}
function autoEligible(){
 return !!(autoVoice.checked&&!autoBlocked&&!window.biscaCallActive&&session&&state&&!document.hidden&&!keyboardChoice&&!document.querySelector('dialog[open], #handOrganizer:not([hidden])')&&$('leavePanel').hidden&&
  ((state.phase==='play'&&state.turn===state.seat&&state.legal.length)||(state.phase==='hand_end'&&!state.paused)||(state.phase==='match_end'&&!state.acknowledged)));
}
function autoCommandAllowed(t){
 if(t==='pedir conselho'&&state?.difficulty==='learning')return true;
 // Never interpret TalkBack reading a bare card as a request to play.
 if(pendingCard)return /^(sim|confirmo|confirmar|nao|cancelar|cancela)$/.test(t);
 if(window.reviewCommand?.(t,false,true)||window.tableQuery?.(t,false))return true;
 if(/^(?:repetir|ouvir|ler) ultima (?:vaza|baza)$/.test(t))return true;
 if(/^(as minhas cartas|minhas cartas|ler cartas|ouvir cartas|trunfo|pontuacao|resultado|monte|vez|mesa|proxima mao|nova partida)$/.test(t))return true;
 return /^(?:jogar|joga)(?: o| a)? (?:as|rei|valete|dama|sete|seis|cinco|quatro|tres|dois|[2-7]) de (?:copas|ouros|espadas|paus)$/.test(t);
}
function voiceStatus(t){if(autoStatus.textContent!==t)autoStatus.textContent=t;}
function stopVoice(){
 const r=recognition;recognition=null;recognitionMode=null;
 $('voice').textContent=tr('Dar comando de voz');
 if(r){r.onresult=null;r.onerror=null;r.onend=null;r.onstart=null;try{r.abort()}catch{}}
}
function translateVoiceProblem(){
 voiceStatus(tr(autoStatus.dataset.problem)+' '+tr('A preferência mantém-se guardada. Para tentar novamente, desativa e volta a ativar a escuta automática.'));
}
function disableAutomatic(message){
 autoBlocked=true;stopVoice();autoStatus.dataset.problem=message;translateVoiceProblem();
 announce(tr(message),true);
}
function startVoice(automatic=false){
 if(window.biscaCallActive){announce(tr('Durante a chamada, usa os botões ou o TalkBack para jogar.'),true);return;}
 if(!SR){announce(tr('O navegador não disponibiliza reconhecimento de voz. Usa o TalkBack e os botões.'),true);return;}
 if(recognition){if(!automatic)recognitionMode='manual';return;}
 if(automatic&&!autoEligible())return;
 if(!automatic)window.speechSynthesis?.cancel();
 const r=new SR();recognition=r;recognitionMode=automatic?'auto':'manual';
 r.lang=gameLanguage();r.interimResults=false;r.maxAlternatives=1;r.continuous=false;
 const version=sessionVersion;
 r.onstart=()=>{if(recognition!==r)return;$('voice').textContent=tr('A ouvir…');if(autoVoice.checked)voiceStatus(tr('Escuta automática ativa.'));};
 r.onresult=e=>{
  if(recognition!==r||version!==sessionVersion||document.hidden||document.querySelector('#handReview[open],#feedbackDialog[open]'))return;
  const isAuto=recognitionMode==='auto';
  if(isAuto&&!autoEligible())return;
  autoErrors=0;nextAutoAt=Date.now()+900;
  const transcript=e.results[0][0].transcript;
  // Release the recognizer before parsing, so an announcement cannot cut off its callback.
  stopVoice();parseVoice(transcript,isAuto);
 };
 r.onerror=e=>{
  if(recognition!==r)return;
  const isAuto=recognitionMode==='auto';stopVoice();
  if(isAuto){
   if(['not-allowed','service-not-allowed','audio-capture','language-not-supported'].includes(e.error)||(++autoErrors>=3&&e.error!=='no-speech')){
    disableAutomatic('Escuta automática indisponível. Podes continuar a usar o botão de voz e o TalkBack.');return;
   }
   nextAutoAt=Date.now()+(e.error==='no-speech'?1000:3000);
   if(e.error==='no-speech')autoErrors=0;
  }else announce(tr('Não foi possível reconhecer a voz. Verifica a permissão do microfone.'),true);
 };
 r.onend=()=>{if(recognition!==r)return;recognition=null;recognitionMode=null;$('voice').textContent=tr('Dar comando de voz');nextAutoAt=Math.max(nextAutoAt,Date.now()+900);};
 try{r.start()}catch{stopVoice();if(automatic){disableAutomatic('Não foi possível reativar o microfone automaticamente. Usa o botão de voz.');}else announce(tr('Não foi possível iniciar o microfone.'),true);}
}
function syncAutoVoice(){
 if(!autoVoice.checked||autoBlocked)return;
 if(!autoEligible()||gameTimer!==null||requestedPlay||window.speechSynthesis?.speaking){
  if(recognitionMode==='auto')stopVoice();
  voiceStatus(tr('Escuta automática em espera.'));return;
 }
 if(!recognition&&Date.now()>=nextAutoAt&&!busy)startVoice(true);
}
autoVoice.onchange=()=>{
 save('bisca-auto-voice',autoVoice.checked?'1':'0');autoBlocked=false;
 if(!autoVoice.checked){stopVoice();voiceStatus(tr('Escuta automática desligada.'));return;}
 autoErrors=0;nextAutoAt=0;voiceStatus(tr('Escuta automática em espera.'));
 // Start from a user gesture when possible; later sessions restart only during the player's turn.
 if(autoEligible()&&gameTimer===null&&!window.speechSynthesis?.speaking)startVoice(true);
};
document.addEventListener('visibilitychange',()=>{if(document.hidden)stopVoice();else nextAutoAt=Date.now()+500;});
window.addEventListener('pagehide',stopVoice);
setInterval(syncAutoVoice,300);
$('voice').onclick=()=>startVoice(false);$('voiceConfirm').onclick=()=>startVoice(false);
$('yes').onclick=()=>confirm(true);$('no').onclick=correctCardChoice;$('confirm').addEventListener('cancel',()=>{clearVoiceConfirmation();stopVoice();});
// Keep the difficulty selection in the lobby, with native, individually focusable buttons.
const botLauncher=$('createBot'), legacyDifficulty=$('difficulty');
const difficultyNames={learning:'aprendizagem',easy:'fácil',medium:'médio',hard:'difícil',expert:'especialista'};
const storedDifficulty=saved('bisca-bot-difficulty');
let botDifficulty=Object.hasOwn(difficultyNames,storedDifficulty)?storedDifficulty:'medium';
const botPanel=document.createElement('fieldset');botPanel.id='botSetup';botPanel.hidden=true;
const botLegend=document.createElement('legend');botLegend.textContent=tr('Escolhe a dificuldade do jogador virtual');
botPanel.append(botLegend);
const botChoices=document.createElement('div');botChoices.className='toolbar bot-difficulty-choices';botPanel.append(botChoices);
const botButtons={};
function selectBotDifficulty(level,notify=false){
 botDifficulty=level;
 for(const [key,button] of Object.entries(botButtons))button.setAttribute('aria-pressed',String(key===level));
 if(notify){save('bisca-bot-difficulty',level);announce(tr('Selecionaste o nível {level}.',{level:tr(difficultyNames[level])}),true);}
}
for(const [level,name] of Object.entries(difficultyNames)){
 const button=document.createElement('button');button.type='button';button.textContent=tr('Nível ')+tr(name);
 button.onclick=()=>selectBotDifficulty(level,true);botButtons[level]=button;botChoices.append(button);
}
const botActions=document.createElement('div');botActions.className='bot-start-actions';botPanel.append(botActions);
const botStart=document.createElement('button');botStart.type='button';botStart.id='botStart';botStart.textContent=tr('Iniciar partida contra o computador');
const botCancel=document.createElement('button');botCancel.type='button';botCancel.id='botCancel';botCancel.textContent=tr('Cancelar escolha de dificuldade');
botActions.append(botStart,botCancel);
legacyDifficulty.hidden=true;document.querySelector('label[for="difficulty"]').hidden=true;
botLauncher.after(botPanel);botLauncher.setAttribute('aria-expanded','false');botLauncher.setAttribute('aria-controls',botPanel.id);
selectBotDifficulty(botDifficulty);
function closeBotSetup(){botPanel.hidden=true;botLauncher.setAttribute('aria-expanded','false');}
botLauncher.onclick=()=>{botPanel.hidden=false;botLauncher.setAttribute('aria-expanded','true');botButtons[botDifficulty].focus();};
botCancel.onclick=()=>{closeBotSetup();botLauncher.focus();};
$('matchMode').value=['five','best3','best5','best7'].includes(saved('bisca-match-mode'))?saved('bisca-match-mode'):'points';
$('matchMode').onchange=()=>save('bisca-match-mode',$('matchMode').value);
botStart.onclick=()=>api('create',{difficulty:botDifficulty,match_mode:$('matchMode').value});
$('create').onclick=()=>api('create',{match_mode:$('matchMode').value});$('joinForm').onsubmit=e=>{e.preventDefault();api('join',{room:$('code').value.trim()})};
$('readHand').onclick=()=>read(handText());$('readTrump').onclick=()=>read(trumpText());$('readScore').onclick=readScore;
$('audio').checked=saved('bisca-audio')==='1';$('audio').onchange=()=>save('bisca-audio',$('audio').checked?'1':'0');
$('share').onclick=async()=>{const url=new URL(location.origin);url.searchParams.set('mesa',session.room);try{if(navigator.share){await navigator.share({title:'Bisca de Nove',url:String(url)});return}await navigator.clipboard.writeText(String(url));announce(tr('Convite copiado.'),true)}catch{window.prompt(tr('Copia o endereço do convite:'),String(url))}};
function returnToLobby(message){
 clearGameAnnouncements();recovering=false;retryAt=0;retryCount=0;sessionVersion++;session=null;state=null;busy=false;pendingCard=null;lastTrickEvent=null;handSignature='';tableSignature='';
 save('bisca-session',null);history.replaceState(null,'',location.pathname);
 clearVoiceConfirmation(false);stopVoice();autoBlocked=false;autoErrors=0;nextAutoAt=0;
 // Only the room/session ends. A saved voice choice is not a request to keep the microphone open.
 voiceStatus(!SR?tr('O navegador não disponibiliza reconhecimento de voz.'):autoVoice.checked?tr('Escuta automática em espera para o próximo jogo.'):tr('Escuta automática desligada.'));
 window.speechSynthesis?.cancel();$('voice').textContent=tr('Dar comando de voz');
 $('leavePanel').hidden=true;$('game').hidden=true;$('lobby').hidden=false;closeBotSetup();
 $('hand').replaceChildren();$('table').replaceChildren();$('code').value='';error('');
 announce(message,true);document.dispatchEvent(new Event('bisca:return-home'));
}
function askLeave(){if(!session)return;stopVoice();clearVoiceConfirmation();$('leavePanel').hidden=false;$('cancelLeave').focus();}
$('leave').onclick=askLeave;
$('cancelLeave').onclick=()=>{$('leavePanel').hidden=true;$('gameMenu').focus()};
$('confirmLeave').onclick=()=>{
 const old=session;if(!old)return;
 returnToLobby(tr('Saíste da mesa. Estás no menu inicial.'));
 const version=sessionVersion;
 fetch('/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'leave',...old}),keepalive:true})
 .then(async response=>{if(!response.ok){const data=await response.json();if(data.error!=='Mesa inexistente ou expirada.')throw new Error(data.error)}})
 .catch(()=>{if(sessionVersion===version&&!session)error('Saíste do jogo neste dispositivo, mas não foi possível confirmar o encerramento da mesa no servidor.')});
};
const invite=new URL(location.href).searchParams.get('mesa');if(invite)$('code').value=invite;
try{const old=JSON.parse(saved('bisca-session'));if(old&&(!invite||invite===old.room)){session=old;api('state')}}catch{}
setInterval(()=>{if(session&&!busy&&Date.now()>=retryAt&&navigator.onLine!==false)api('state')},500);
window.addEventListener('offline',()=>{if(session){recovering=true;error('Ligação interrompida. A tentar recuperar.');}});
window.addEventListener('online',()=>{retryAt=0;if(session&&!busy)api('state')});


