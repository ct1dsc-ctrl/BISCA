'use strict';
const assert=require('node:assert/strict');
// Use the next actual nine-card deal. Select a suit which must have at
// least three cards. Verify the spoken result against its original second card.
module.exports=async function orderReader(page,hear){
 const hand=await page.evaluate(()=>[...state.hand]);
 const groups=['copas','ouros','espadas','paus'].map(s=>hand.filter(c=>c.startsWith(s+':')));
 const group=groups.slice().sort((a,b)=>b.length-a.length)[0];
 const suit=group[0].split(':')[0],first=group[1];
 const say=async(name,id)=>{
  const button=page.locator('#'+id);
  await hear('order-'+name,()=>button.focus(),850);
  return hear('order-'+name+'-activated',()=>page.keyboard.press('Enter'),1200);
 };
 await say('menu','gameMenu');
 const dialogSpeech=await say('organize','organizeHand');
 await page.locator('#handOrganizer').waitFor();
 assert.ok(await page.locator('#applyOrder').isDisabled());
 assert.equal(await page.evaluate(()=>document.activeElement.id),'orderSuit');
 await page.locator('#orderSuit').selectOption(suit);
 const moves=groups.indexOf(group);
 for(let i=0;i<moves;i++)await say('suit','suitEarlier');
 await page.locator('#orderMode').selectOption('free');
 await page.waitForTimeout(500);
 const moveSpeech=await say('move','cardLater');
 assert.ok(await page.locator('#applyOrder').isEnabled());
 assert.equal(await page.locator('#orderCard').inputValue(),group[0]);
 assert.match(await page.locator('#orderStatus').innerText(),/2 de [3-9]/);
 const speech=await say('apply','applyOrder');
 const expected=[first,group[0],...group.slice(2),...hand.filter(c=>!group.includes(c))];
 const after=await page.evaluate(()=>[...$('hand').children].map(el=>el.dataset.card));
 assert.deepEqual(after,expected);
 assert.equal(await page.evaluate(()=>document.activeElement.dataset.card),first);
 const name=await page.evaluate(c=>label(c),first);
 console.log('ORDER expected',JSON.stringify({name,first,suit,dialogSpeech,speech}));
 // JAWS is checked separately against its own Windows speech history.
 if(process.env.READER){
  assert.ok((dialogSpeech.match(/Escolhe a posição/gi)||[]).length<=1,'Repeated instructions');
  assert.match(moveSpeech,/2 de [3-9].*Ordem livre/i,'Missing spoken position');
  assert.ok(speech.toLowerCase().includes(name.toLowerCase()),'New first card was not spoken');
 }
 return name;
};

