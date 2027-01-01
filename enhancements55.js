'use strict';
(() => {
const $=id=>document.getElementById(id);
function stored(key,fallback=''){try{return localStorage.getItem(key)??fallback}catch{return fallback}}
function keep(key,value){try{localStorage.setItem(key,value)}catch{}}
let photo=stored('bisca-photo');
if(!photo.startsWith('data:image/jpeg;base64,')||photo.length>40000)photo='';
$('profileName').value=stored('bisca-player-name').slice(0,40);
$('profileName').addEventListener('input',()=>keep('bisca-player-name',$('profileName').value));
function preview(node,url){
 if(url&&url.startsWith('data:image/jpeg;base64,')&&url.length<=40000){if(node.src!==url)node.src=url;node.hidden=false;}
 else{node.removeAttribute('src');node.hidden=true;}
}
preview($('profilePreview'),photo);
let photoVersion=0;
$('profilePhoto').addEventListener('change',async()=>{
 const file=$('profilePhoto').files?.[0],version=++photoVersion;
 if(!file)return;
 if(file.size>15*1024*1024){error('Fotografia demasiado grande.');return;}
 const url=URL.createObjectURL(file);
 try{
  const img=new Image();
  await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=reject;img.src=url});
  if(version!==photoVersion)return;
  const canvas=document.createElement('canvas');canvas.width=160;canvas.height=160;
  const ctx=canvas.getContext('2d'),n=Math.min(img.naturalWidth,img.naturalHeight);
  ctx.drawImage(img,(img.naturalWidth-n)/2,(img.naturalHeight-n)/2,n,n,0,0,160,160);
  const compressed=canvas.toDataURL('image/jpeg',.65);
  if(compressed.length>40000)throw Error('Fotografia demasiado grande.');
  photo=compressed;keep('bisca-photo',photo);preview($('profilePreview'),photo);
  announce(tr('Fotografia guardada.'),true);
 }catch{error('Não foi possível carregar a fotografia.');}
 finally{URL.revokeObjectURL(url);$('profilePhoto').value='';}
});
$('removePhoto').onclick=()=>{photoVersion++;photo='';keep('bisca-photo','');preview($('profilePreview'),'');$('profilePhoto').value='';};
window.biscaProfile=()=>({name:$('profileName').value.trim().slice(0,40),photo,lang:gameLanguage()});

for(const [id,key,defaultValue] of [['effectsVolume','bisca-effects-volume','80'],['voiceVolume','bisca-voice-volume','100']]){
 const el=$(id);el.value=stored(key,defaultValue);
 el.oninput=()=>keep(key,el.value);
}
const staticText=new Map();
function attachStatic(){
 for(const el of document.querySelectorAll('[data-t]'))staticText.set(el,el.dataset.t);
 const selectors=['#feedbackIntro','#feedbackHere','#feedbackLink','#game .toolbar > button','#leavePanel p','#leavePanel button','#waiting','#board > h2','#handTitle','#handHint','#voiceHelp','#board .toolbar button','#confirm h2','#confirm button','label[for="difficulty"]','#lastOpponentButton'];
 for(const selector of selectors)for(const el of document.querySelectorAll(selector)){if(['next','backgroundMusicGame','gameFeedback','declineRematch'].includes(el.id)||el.id?.startsWith('call'))continue;if(!staticText.has(el))staticText.set(el,el.textContent.trim());}
 for(const el of document.querySelectorAll('#settingsMenu label.check,#board label.check')){
  const text=[...el.childNodes].find(n=>n.nodeType===3&&n.textContent.trim());if(text)staticText.set(text,text.textContent.trim());
 }
 for(const el of [autoHelp,autoYes,autoNo])staticText.set(el,el.textContent.trim());
 for(const el of document.querySelectorAll('#board > p'))if(el.textContent.startsWith('Se usas TalkBack'))staticText.set(el,el.textContent.trim());
 for(const id of ['audio','voice','readHand','readTrump','readScore']){const el=$(id);if(el?.tagName==='BUTTON'&&!staticText.has(el))staticText.set(el,el.textContent.trim());}
}
function relabel(){
 const lang=gameLanguage();
 for(const [el,source] of staticText){el.textContent=(el.nodeType===3?' ':'')+tr(source);}
 botLegend.textContent=tr('Escolhe a dificuldade do jogador virtual');
 for(const [level,button] of Object.entries(botButtons))button.textContent=tr('Nível ')+tr(difficultyNames[level]);
 botStart.textContent=tr('Iniciar partida contra o computador');botCancel.textContent=tr('Cancelar escolha de dificuldade');
 replayTrickButton.textContent=tr('Ouvir última vaza');
 adviceButton.textContent=tr('Pedir conselho');
 autoYes.textContent=tr('Confirmar jogada por voz');
 autoNo.textContent=tr('Cancelar jogada por voz');
 if(autoBlocked)translateVoiceProblem();
 else if(!recognition)voiceStatus(tr(!SR?'O navegador não disponibiliza reconhecimento de voz.':autoVoice.checked?'Escuta automática em espera.':'Escuta automática desligada.'));
 lastOpponentButton.textContent=tr('Ouvir última carta do adversário');
 if(!lastOpponentCard)lastOpponentLine.textContent=tr('O adversário ainda não jogou.');
 // Translate accessible names for static regions, also preserve text orientation.
 for(const el of document.querySelectorAll('[aria-label]')){
  if(el.id==='openLanguage'||el.id?.startsWith('backgroundMusic')||el.id?.startsWith('call')||el.dataset.card)continue;
  if(!el.dataset.originalLabel)el.dataset.originalLabel=el.getAttribute('aria-label');
  if(el.dataset.originalLabel&&!el.dataset.card)el.setAttribute('aria-label',tr(el.dataset.originalLabel));
 }
 document.documentElement.dir=lang==='ar'?'rtl':'ltr';
}
attachStatic();relabel();document.addEventListener('bisca:language',relabel);
document.addEventListener('bisca:state',e=>{
 const s=e.detail.current;if(!s)return;
 const player=s.profiles?.[s.seat],other=s.profiles?.[1-s.seat];
 const a=player?.name||tr('Tu'),b=s.difficulty?tr('Adversário virtual'):other?.name||tr('Adversário');
 $('casinoPlayerName').textContent=a;
 $('namesAccessible').textContent=a+' — '+b;
 preview($('playerPhoto'),player?.photo);preview($('opponentPhoto'),s.difficulty?'':other?.photo);
});
})();


document.addEventListener('bisca:language',()=>{
 // The previous live region and scheduled announcements are in the old
 // language. Keep the current position and focus, never replay a completed trick.
 clearAnnouncementQueue();lastNotice='';
 $('notice').replaceChildren();
 const issue=$('error');
 if(issue.textContent&&issue.dataset.message)error(requestFailure(issue.dataset.message));
 if(!state)return;
 if(state.phase==='waiting'){$('notice').textContent=tr('Mesa criada. À espera do segundo jogador.');return;}
 if(!state.hand)return;
 // Refresh existing cards without disturbing focus or repeating earlier plays.
 handSignature='';tableSignature='';
 for(const el of document.querySelectorAll('#hand [data-card]')){
  const card=el.dataset.card;
  el.setAttribute('aria-label',label(card)+(state.legal.includes(card)?'':tr(', indisponível para jogar agora')));
  const suit=el.querySelector('small');
  if(suit)suit.textContent=cardNode(card,false,true).querySelector('small').textContent;
 }
 if(lastOpponentCard)lastOpponentLine.textContent=tr('Última carta do adversário: ')+label(lastOpponentCard)+'.';
 if(pendingCard){
  const text=tr('Confirmas jogar {card}?',{card:label(pendingCard)});
  $('confirmText').textContent=text;
  if(!autoConfirmation.hidden)autoPrompt.textContent=text;
 }
 const current=state;
 const turn=current.paused?tr('Jogo em pausa.'):current.phase==='play'?
  (current.turn===current.seat?phrase('yourTurn','É a tua vez de jogar.'):phrase('theirTurn','É a vez do adversário.')):' ';
 $('turn').textContent=turn;
 $('score').textContent=scoreText();
 $('trump').textContent=trumpText();
 updateHandReading(current);
 if(current.result)$('result').textContent=resultText(current);
 else if(turn.trim())$('notice').textContent=turn;
});
