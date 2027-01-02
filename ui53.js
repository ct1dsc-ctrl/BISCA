'use strict';
/* Bisca 5.3: accessible navigation; existing game engine remains in app.js. */
(() => {
const el=id=>document.getElementById(id);
const strings={
'pt-PT':['Iniciar jogo','Menu','Idioma','Memorizar este telemóvel','Esquecer este telemóvel','Ajuda e regras','Voltar','Escolhe como jogar','Voltar ao início','Criar mesa privada para duas pessoas','Jogar contra o computador','Código da mesa','Entrar na mesa'],
en:['Start game','Menu','Language','Remember this device','Forget this device','Help and rules','Back','Choose how to play','Back to home','Create a private two-player table','Play against computer','Table code','Join table'],
es:['Iniciar juego','Menú','Idioma','Recordar este dispositivo','Olvidar este dispositivo','Ayuda y reglas','Volver','Elige cómo jugar','Volver al inicio','Crear mesa privada para dos','Jugar contra el ordenador','Código de mesa','Entrar en la mesa'],
fr:['Commencer','Menu','Langue','Mémoriser cet appareil','Oublier cet appareil','Aide et règles','Retour','Choisir comment jouer','Retour à l’accueil','Créer une table privée pour deux','Jouer contre l’ordinateur','Code de table','Rejoindre la table'],
de:['Spiel starten','Menü','Sprache','Dieses Gerät merken','Dieses Gerät vergessen','Hilfe und Regeln','Zurück','Spielmodus wählen','Zur Startseite','Privaten Tisch für zwei erstellen','Gegen den Computer spielen','Tischcode','Tisch beitreten']};
const help={
'pt-PT':`<h3>Regras da Bisca de Nove</h3><p>Dois jogadores. Depois de esgotado o monte, é obrigatório assistir ao naipe quando tens cartas desse naipe. O trunfo ganha aos outros naipes. Não há trocas de trunfo.</p><p>Valores: ás 11, sete 10, rei 4, valete 3, dama 2; as restantes cartas valem zero. Uma mão tem 120 pontos. De 61 a 90 pontos ganhas 1 ponto de jogo; de 91 a 119, 2; com 120, 4.</p><h3>Como jogar</h3><p>Escolhe jogar com outra pessoa ou contra o computador. Para jogar à distância, cria uma mesa privada e partilha o convite. Seleciona uma carta para jogar; as vazas são recolhidas automaticamente. No modo contra o computador, escolhe a dificuldade antes de iniciar.</p><h3>Acessibilidade</h3><p>Usa o TalkBack para percorrer os botões e as cartas. O botão de voz aceita comandos como «jogar o ás de copas», «as minhas cartas», «trunfo» e «pontuação». A escuta automática é opcional e depende do navegador.</p>`,
en:`<h3>Rules</h3><p>Two players. After the stock runs out, follow suit whenever possible. Trumps beat other suits. No trump exchanges.</p><p>Card points: ace 11, seven 10, king 4, jack 3, queen 2; all others 0. There are 120 card points per hand. Scoring: 61–90 earns 1 game point, 91–119 earns 2, and 120 earns 4.</p><h3>How to play</h3><p>Play against a person or computer. Create a private table and share its invitation, or choose a computer difficulty. Tricks are collected automatically.</p><h3>Accessibility</h3><p>Navigate cards and buttons with a screen reader.</p>`,
es:`<h3>Reglas</h3><p>Dos jugadores. Cuando se agota el mazo, debes seguir el palo si puedes. El triunfo gana a otros palos. No hay intercambio de triunfo.</p><p>As 11, siete 10, rey 4, sota 3, dama 2; las demás 0. Hay 120 puntos por mano. De 61 a 90: 1 punto; de 91 a 119: 2; 120: 4.</p><h3>Cómo jugar</h3><p>Juega contra otra persona o el ordenador. Crea una mesa privada y comparte la invitación. Las bazas se recogen automáticamente.</p><h3>Accesibilidad</h3><p>Usa un lector de pantalla.</p>`,
fr:`<h3>Règles</h3><p>Deux joueurs. Quand la pioche est épuisée, il faut fournir la couleur si possible. L’atout bat les autres couleurs. Aucun échange d’atout.</p><p>As 11, sept 10, roi 4, valet 3, dame 2; autres cartes 0. Total de 120 points. 61–90 : 1 point de partie; 91–119 : 2; 120 : 4.</p><h3>Comment jouer</h3><p>Jouez contre une personne ou l’ordinateur. Créez une table privée et partagez l’invitation. Les plis sont ramassés automatiquement.</p><h3>Accessibilité</h3><p>Utilisez un lecteur d’écran.</p>`,
de:`<h3>Regeln</h3><p>Zwei Spieler. Wenn der Stapel leer ist, muss die ausgespielte Farbe bedient werden, wenn möglich. Trumpf schlägt andere Farben. Kein Trumpftausch.</p><p>Ass 11, Sieben 10, König 4, Bube 3, Dame 2; andere Karten 0. Insgesamt 120 Kartenpunkte. 61–90: 1 Spielpunkt; 91–119: 2; 120: 4.</p><h3>Spielanleitung</h3><p>Spiele gegen eine Person oder den Computer. Erstelle einen privaten Tisch und teile die Einladung. Stiche werden automatisch eingesammelt.</p><h3>Barrierefreiheit</h3><p>Benutze einen Screenreader.</p>`};
const ids=['startGame','openMenu','languageLabel','rememberDevice','forgetDevice','openHelp','closeMenu','lobbyTitle','backHome','create','createBot','codeLabel','joinButton'];
el('lobby').querySelector('h2').id='lobbyTitle';
document.querySelector('label[for="code"]').id='codeLabel';
el('joinForm').querySelector('button').id='joinButton';
let lang;try{lang=localStorage.getItem('bisca-language')||'pt-PT'}catch{lang='pt-PT'}if(!strings[lang]&&!extraLocales.includes(lang))lang='pt-PT';
function translate(){activeGameLanguage=lang;
 el('preferencesNotice').textContent=tr('Em cada mesa nova, a música, os efeitos sonoros, a vibração e as animações começam ligados. Podes ajustá-los no Menu. Ao retomar a mesma mesa, manténs as tuas escolhas.');
 if(extraLocales.includes(lang)){const s=strings['pt-PT'];ids.forEach((id,i)=>{const node=el(id);if(node)node.textContent=tr(s[i])});const h=extraHelp[lang];el('help').innerHTML='<h3>'+h[0]+'</h3><p>'+h[1]+'</p><h3>'+h[2]+'</h3><p>'+h[3]+'</p><h3>'+h[4]+'</h3><p>'+h[5]+'</p>';document.documentElement.lang=lang;document.documentElement.dir=lang==='ar'?'rtl':'ltr';el('language').value=lang;el('languageNotice').hidden=true;document.dispatchEvent(new Event('bisca:language'));return;}document.documentElement.dir='ltr';const s=strings[lang];ids.forEach((id,i)=>{const node=el(id);if(node)node.textContent=s[i]});el('help').innerHTML=help[lang];document.documentElement.lang=lang;el('language').value=lang;el('languageNotice').hidden=true;document.dispatchEvent(new Event('bisca:language'));}
function home(){el('home').hidden=false;el('lobby').hidden=true;el('settingsMenu').hidden=true;el('openMenu').setAttribute('aria-expanded','false');el('startGame').focus();}
el('startGame').onclick=()=>{el('home').hidden=true;el('settingsMenu').hidden=true;el('lobby').hidden=false;el('create').focus();};
el('openMenu').onclick=()=>{el('settingsMenu').hidden=false;el('openMenu').setAttribute('aria-expanded','true');el('backgroundMusicMenu').focus();};
el('closeMenu').onclick=()=>{el('settingsMenu').hidden=true;el('openMenu').setAttribute('aria-expanded','false');el('openMenu').focus();};
el('backHome').onclick=home;
el('openHelp').onclick=()=>{const open=el('help').hidden;el('help').hidden=!open;el('openHelp').setAttribute('aria-expanded',String(open));if(open)el('help').focus();};
const helpDialog=el('helpDialog');
el('homeHelp').onclick=()=>{
 helpDialog.showModal();
 helpDialog.scrollTop=0;
};
el('helpBack').onclick=()=>helpDialog.close();
helpDialog.addEventListener('close',()=>el('homeHelp').focus());
const menuHelpBack=document.createElement('button');
menuHelpBack.type='button';
menuHelpBack.onclick=()=>{
 el('help').hidden=true;
 el('openHelp').setAttribute('aria-expanded','false');
 el('openHelp').focus();
};
// The header is shared by the home screen and links that open the lobby directly.
const picker=el('languagePicker'),opener=el('openLanguage'),selector=el('language');
const choices=Array.from(selector.options);
const browserCode=(navigator.language||'').split('-')[0].toLowerCase();
const browserLang=choices.find(o=>o.value.split('-')[0]===browserCode)?.value;
function chooseLanguage(next){
 try{localStorage.setItem('bisca-language',next)}catch{}
 if(lang!==next){lang=next;translate();}
 if(picker.open){picker.close();opener.focus({preventScroll:true});}
}
selector.onchange=()=>chooseLanguage(selector.value);
const languageButtons=choices.map(option=>{
 const button=document.createElement('button');
 option.lang=button.lang=option.value;
 button.dir=option.value==='ar'?'rtl':'ltr';
 button.type='button';
 button.textContent=option.textContent;
 button.onclick=()=>chooseLanguage(option.value);
 el('languageOptions').append(button);
 return button;
});
document.addEventListener('bisca:language',()=>{
 const label=el('languageLabel').textContent;
 el('languageTitle').textContent=label;
 el('languageHeading').textContent=label;
 el('languageBack').textContent=el('closeMenu').textContent;
 // Give a first-time visitor a visible hint in the browser's own language.
 const hint=browserLang&&browserLang!==lang?browserLang:'en';
 const hintText=el('languageHintText');
 hintText.lang=hint;
 hintText.textContent=strings[hint]?.[2]||localeMap.get('Idioma')[extraLocales.indexOf(hint)];
 el('languageHint').hidden=hint===lang;
 for(const button of languageButtons)button.setAttribute('aria-pressed',String(button.lang===lang));
});
opener.onclick=()=>{
 picker.showModal();
 const target=languageButtons.find(b=>b.lang===lang);
 target?.focus();
};
el('languageBack').onclick=()=>{picker.close();opener.focus({preventScroll:true});};
el('rememberDevice').onclick=()=>{try{localStorage.setItem('bisca-remember','1');el('notice').textContent=tr('Este dispositivo ficará memorizado.');}catch{el('notice').textContent=tr('O navegador não permitiu guardar as preferências. Verifica as definições de armazenamento.');}};
el('forgetDevice').onclick=()=>{try{localStorage.removeItem('bisca-remember');localStorage.removeItem('bisca-session')}catch{}el('notice').textContent=tr('Memorização removida neste navegador. A partida atual não foi interrompida.');};
const motionLabel=document.createElement('label');motionLabel.className='check';
const motionCheck=document.createElement('input');motionCheck.type='checkbox';motionCheck.id='reduceMotion';
motionLabel.append(motionCheck,document.createTextNode(' Reduzir animações visuais'));
el('settingsMenu').append(motionLabel);
let noMotion=false;try{noMotion=localStorage.getItem('bisca-reduce-motion')==='1'}catch{}
motionCheck.checked=noMotion;document.body.classList.toggle('bisca-no-motion',noMotion);
motionCheck.onchange=()=>{document.body.classList.toggle('bisca-no-motion',motionCheck.checked);try{localStorage.setItem('bisca-reduce-motion',motionCheck.checked?'1':'0')}catch{}};
document.addEventListener('bisca:table-entry',()=>{
 // Only reset the game switch. System reduced motion is still respected.
 motionCheck.checked=false;
 motionCheck.onchange();
});
const focusLabel=document.createElement('label');focusLabel.className='check';
const focusCheck=document.createElement('input');focusCheck.type='checkbox';focusCheck.id='autoFocusHand';
focusLabel.append(focusCheck,document.createTextNode(' Focar a primeira carta jogável quando chegar a minha vez (TalkBack)'));
el('settingsMenu').append(focusLabel);
let focusEnabled=false;try{focusEnabled=localStorage.getItem('bisca-focus-hand')==='1'}catch{}
focusCheck.checked=focusEnabled;
focusCheck.onchange=()=>{focusEnabled=focusCheck.checked;try{localStorage.setItem('bisca-focus-hand',focusEnabled?'1':'0')}catch{}};
let lastTurnKey='';
document.addEventListener('bisca:state',event=>{
 const current=event.detail.current;
 if(!current||current.phase!=='play'||current.turn!==current.seat){lastTurnKey='';return;}
 const key=[current.id,current.hand_no,current.event].join(':');
 const prior=event.detail.previous;
 const newlyMyTurn=!prior||prior.id!==current.id||prior.hand_no!==current.hand_no||prior.turn!==current.turn||prior.phase!=='play';
 if(!newlyMyTurn||!focusEnabled||lastTurnKey===key)return;
 lastTurnKey=key;
 setTimeout(()=>{
  if(lastTurnKey!==key||!focusEnabled||el('game').hidden||!el('settingsMenu').hidden||document.querySelector('dialog[open], #keyboardPlay'))return;
  const hand=el('hand');
  const target=[...hand.querySelectorAll('[data-card]')].find(node=>node.getAttribute('aria-disabled')!=='true');
  if(target&&!hand.contains(document.activeElement))target.focus({preventScroll:false});
 },prior?.phase==='dice'?6000:300);
});

// After starting a hand with a physical key, resume just before the cards.
// Keep Tab native, leave touch / voice / mouse alone, and let a new action win.
let nextHandFocus=null;
const cancelNextFocus=()=>{nextHandFocus=null};
const focusBlocked=()=>document.hidden||!el('settingsMenu').hidden||!el('leavePanel').hidden||
 el('game').hidden||document.querySelector('dialog[open], #keyboardPlay, #incomingCall:not([hidden])');
for(const event of ['pointerdown','touchstart','focusin','visibilitychange','bisca:return-home'])
 document.addEventListener(event,cancelNextFocus,true);
window.addEventListener('blur',cancelNextFocus);
document.addEventListener('keydown',e=>{
 if(['Control','Alt','Shift','Meta'].includes(e.key))return;
 cancelNextFocus();
 if(e.target!==el('startNextHand')||!['Enter',' '].includes(e.key)||e.repeat||e.isComposing||
    e.ctrlKey||e.altKey||e.metaKey||e.shiftKey||e.defaultPrevented||!e.isTrusted||
    e.target.disabled||focusCheck.checked||focusBlocked()||state?.phase!=='hand_end'||state.paused)return;
 nextHandFocus={version:sessionVersion,table:state.id,match:state.match_id,seat:state.seat,
                hand:state.hand_no+1,expires:performance.now()+12000};
},true);
document.addEventListener('bisca:state',e=>{
 const goal=nextHandFocus;
 if(!goal)return;
 const {previous,current}=e.detail;
 const same=s=>s&&goal.version===sessionVersion&&s.id===goal.table&&s.match_id===goal.match&&s.seat===goal.seat;
 const available=s=>same(s)&&!s.paused&&!focusCheck.checked&&!focusBlocked()&&performance.now()<goal.expires;
 if(!available(current))return cancelNextFocus();
 if(current.hand_no===goal.hand-1&&current.phase==='hand_end')return;
 if(!same(previous)||previous.hand_no!==goal.hand-1||!['hand_end','shuffling'].includes(previous.phase)||
    current.hand_no!==goal.hand||current.phase!=='play')return cancelNextFocus();
 // bisca:state is sent before the hand is rendered.
 queueMicrotask(()=>{
  if(goal!==nextHandFocus)return;
  cancelNextFocus();
  if(!available(state)||state.hand_no!==goal.hand||state.phase!=='play'||
     state.event!==current.event||!el('hand').children.length)return;
  if(document.activeElement!==document.body&&document.activeElement!==el('startNextHand'))return;
  const title=el('handTitle');
  title.tabIndex=-1;
  title.focus({preventScroll:true});
 });
});

const languageNotice=document.createElement('p');languageNotice.id='languageNotice';languageNotice.setAttribute('role','note');el('settingsMenu').append(languageNotice);
document.addEventListener('bisca:language',()=>{
 const guide=guide58[lang]||guide58['pt-PT'];
 for(const [i,t] of guide.entries()){
  const n=document.createElement(i===0||i===3?'h3':'p');
  n.textContent=t;el('help').append(n);
 }
 const topics=guideTopics58();
 const section=(tag,text)=>{
  const n=document.createElement(tag);n.textContent=text;el('help').append(n);
 };
 section('p',topics[8]);
 for(const index of [0,3,6]){
  section('h3',topics[index]);
  if(index===6)section('p',el('preferencesNotice').textContent);
  section('p',topics[index+1]);
  if(index!==6)section('p',topics[index+2]);
 }
 // Reuse the full translated guide, including the game formats and accessibility notes.
 const label=el('openHelp').textContent;
 el('homeHelp').textContent=el('helpTitle').textContent=label;
 el('homeHelpText').replaceChildren(...Array.from(el('help').children,n=>n.cloneNode(true)));
 el('helpBack').textContent=menuHelpBack.textContent=el('closeMenu').textContent;
 el('help').append(menuHelpBack);
});
document.addEventListener('bisca:language',()=>{el('manualTitle').textContent=el('codeLabel').textContent;});
translate();
const invite=new URL(location.href).searchParams.get('mesa');
if(invite){
 // A shared link already specifies the table. Preserve manual entry elsewhere.
 const exitInvite=()=>{
  if(!document.body.classList.contains('viaInvite'))return;
  document.body.classList.remove('viaInvite');
  el('manualJoin').append(el('joinForm'));
  el('error').textContent='';
  el('code').type='text';el('code').value='';
  history.replaceState(null,'',location.pathname);
 };
 document.body.classList.add('viaInvite');
 el('home').hidden=true;el('lobby').hidden=false;
 el('code').type='hidden';
 el('manualJoin').before(el('joinForm'));
 el('backHome').addEventListener('click',exitInvite,{once:true});
 document.addEventListener('bisca:state',exitInvite,{once:true});
 document.addEventListener('bisca:return-home',exitInvite,{once:true});
 if(!session)el('joinButton').focus();
}
try{if(localStorage.getItem('bisca-session'))el('home').hidden=true}catch{}
document.addEventListener('bisca:return-home',home);


})();
