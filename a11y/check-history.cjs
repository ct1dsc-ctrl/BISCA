'use strict';
const assert=require('node:assert/strict');

// Only lines from the reader's speech history count. Browser focus,
// assertions, page text and setup output are never used as speech evidence.
function checkHistory(log,firstCard,withEscape=false){
 const lines=log.split(/\r?\n/).filter(l=>l.startsWith('JAWS> ')).map(l=>
    l.slice(6).replace(/[\x00-\x1f]/g,' ').replace(/\s+/g,' ').trim());
 const at=(rx,from=0)=>{
  const found=lines.findIndex((line,i)=>i>=from&&rx.test(line));
  assert.ok(found>=from,'Missing speech in order: '+rx);
  return found;
 };
 const count=(rx,start,end)=>lines.slice(start,end).filter(l=>rx.test(l)).length;
 const disabled=at(/dois de copas, indisponível/i);
 const selected=at(/^ás de ouros/i,disabled+1);
 const correct=at(/^Corrigir jogada/i,selected+1);
 const returned=at(/^ás de ouros/i,correct+1);
 const cancelled=at(/Jogada cancelada/i,returned);
 if(cancelled===returned)assert.match(lines[returned],/^ás de ouros.*Jogada cancelada/i);
 assert.equal((lines.join(' ').match(/Jogada cancelada/gi)||[]).length,1,'One notice per correction');
 const played=at(/^Jogaste ás de ouros/i,cancelled+1);
 const next=at(/^Iniciar novo jogo/i,played+1);
 const result=at(/Tu 66, adversário 54/i,next+1);
 const cards=at(/^Cartas na tua mão/i,result+1);
 assert.ok(lines.slice(cards+1).some(l=>l.toLowerCase().startsWith(firstCard.toLowerCase())),
  'First card must be in the history after dealing');
 const trials=[[selected,correct],[cancelled,played]];
 if(withEscape){
  const firstQuestion=at(/^Confirmas jogar ás de ouros/i,selected);
  const escapeReturn=at(/^ás de ouros/i,firstQuestion+1);
  assert.ok(escapeReturn<correct,'Escape must return to the card');
  trials.splice(0,1,[selected,escapeReturn],[escapeReturn,correct]);
 }
 for (const [from,to] of trials){
  assert.equal(count(/^Confirmar jogada/i,from,to),1,'Button named once per choice');
  assert.equal(count(/^Confirmas jogar ás de ouros/i,from,to),1,'One question per choice');
 }
 assert.ok(!lines.slice(0,next).some(l=>/três de espadas/i.test(l)),'Unexpected card of the other player');
}
module.exports=checkHistory;
