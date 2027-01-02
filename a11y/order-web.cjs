'use strict';
const assert=require('node:assert/strict');
module.exports=async function testOrder(page,engine,touch){
 const q=id=>page.locator('#'+id);
 const click=async id=>touch?q(id).tap():q(id).click();
 const value=id=>q(id).inputValue();
 const select=(id,v)=>q(id).selectOption(v);
 const current=()=>page.evaluate(()=>Array.from($('hand').children,n=>n.dataset.card));
 const initial=['copas:4','copas:7','ouros:2','ouros:6','ouros:R','espadas:2','espadas:5','espadas:V','espadas:A'];
 await page.evaluate(hand=>{
  sessionVersion++;session=null;busy=false;
  clearGameAnnouncements();
  $('autoFocusHand').checked=false;
  window.deal={...structuredClone(state),hand,legal:hand.slice(),table:[],turn:state.seat,stock_count:22,
   phase:'play',hand_no:3,trick_counts:[0,0],drawn_card:null,last_trick:null,proposal:null,paused:false};
  window.present=change=>{
   const old=state;
   state=structuredClone({...deal,...change});
   render(old);
  };
  present({});
 },initial);
 const present=change=>page.evaluate(change=>present(change),change);
 const open=async()=>{
  if(await q('settingsMenu').isHidden())await click('gameMenu');
  await click('organizeHand');
  await q('handOrganizer').waitFor();
 };
 const snapshot=()=>q('handOrganizer').ariaSnapshot();
 const available=async (expected,label)=>{
  assert.equal(await q('applyOrder').isEnabled(),expected,label);
  assert.equal(await q('applyOrder').evaluate(b=>b.disabled),!expected);
 };
 const check=async expected=>{
  assert.deepEqual(await current(),expected);
  assert.ok(await page.evaluate(wanted=>handText()==='Tens '+wanted.map(label).join(', ')+'.'&&
   wanted.every((c,i)=>$('hand').children[i].getAttribute('aria-label').startsWith(label(c))),expected));
 };
 await check(initial);
 await open();
 await available(false,'No changes to this hand');
 await q('applyOrder').evaluate(b=>b.click());
 assert.ok(await q('handOrganizer').isVisible());
 await select('orderSuit','ouros');
 await available(false,'Selecting a suit changes nothing');
 await select('orderMode','desc');
 await available(true,'Descending rule selected');
 await select('orderMode','asc');
 await available(false,'Undo descending rule');
 await select('orderSuit','copas');
 assert.equal(await page.getByRole('group',{name:'Organizar a mão'}).count(),1);
 assert.equal(await q('organizeHand').getAttribute('aria-expanded'),'true');
 assert.equal(await page.getByRole('combobox',{name:'Naipe',exact:true}).count(),1);
 assert.match(await snapshot(),/Adiantar naipe/);
 assert.equal(await q('orderSuit').locator('option').count(),4);
 assert.equal(await value('orderMode'),'asc');
 assert.ok(await q('handOrganizer').evaluate(e=>e.scrollWidth<=e.clientWidth+1));
 await click('suitLater');
 await available(true,'Changed the suit order');
 await click('suitEarlier');
 await available(false,'Undid the suit order');
 await click('suitLater');
 assert.match(await q('orderStatus').innerText(),/copas, 2 de 4/i);
 await check(initial);
 if(touch)await click('cancelOrder');
 else await page.keyboard.press('Escape');
 await q('handOrganizer').waitFor({state:'hidden'});
 await check(initial);
 await open();
 await page.evaluate(()=>{$('incomingCall').hidden=false});
 await q('handOrganizer').waitFor({state:'hidden'});
 await page.evaluate(()=>{$('incomingCall').hidden=true});
 await check(initial);
 await open();
 const drag=async (from,to)=>{
  await q('handOrganizer').evaluate(e=>e.scrollIntoView({block:'start',behavior:'instant'}));
  const mid=async loc=>{const b=await page.locator('#orderDeck '+loc).boundingBox();return {x:b.x+b.width/2,y:b.y+b.height/2}};
  const a=await mid(from),b=await mid(to);
  if(touch&&engine==='chromium'){
   const session=await page.context().newCDPSession(page);
   const send=(type,point)=>session.send('Input.dispatchTouchEvent',{type,touchPoints:point?[point]:[]});
   await send('touchStart',a);
   for(let i=1;i<=8;i++)await send('touchMove',{x:a.x+(b.x-a.x)*i/8,y:a.y+(b.y-a.y)*i/8});
   await send('touchEnd');
   await session.detach();
  }else{
   await page.mouse.move(a.x,a.y);
   await page.mouse.down();
   await page.mouse.move(b.x,b.y,{steps:10});
   await page.mouse.up();
  }
  await page.waitForTimeout(100);
 };
 const grip=s=>'[data-suit="'+s+'"] .orderGrip';
 const tile=c=>'[data-value="'+c+'"]';
 await drag(tile('ouros:R'),tile('ouros:2'));
 await available(true,'First drag enables Apply');
 await drag(tile('ouros:R'),tile('ouros:6'));
 await available(false,'Reversing the drag restores the original rule');
 assert.equal(await value('orderMode'),'asc');
 await drag(grip('paus'),grip('copas'));
 await available(true,'Moving an empty suit affects future draws');
 assert.equal(await value('orderSuit'),'paus','Moved the empty suit');
 assert.equal(await page.evaluate(()=>$('orderSuit').selectedIndex),0);
 await drag(tile('ouros:R'),tile('ouros:2'));
 assert.equal(await value('orderMode'),'free');
 assert.equal(await value('orderCard'),'ouros:R');
 assert.equal(await page.evaluate(()=>$('orderCard').selectedIndex),0);
 assert.equal(await q('orderCard').locator('option').count(),3);
 await drag(tile('copas:4'),tile('ouros:6'));
 assert.equal(await value('orderCard'),'ouros:R');
 assert.equal(await q('orderDeck').locator('.orderMoving,.orderGhost,.orderTo').count(),0);
 await check(initial);
 console.log('ORDER drag:',touch&&engine==='chromium'?'touch':'mouse','whole empty suit, card, invalid cross-suit drop OK');
 await click('resetOrder');
 await available(false,'Reset without previous changes');
 assert.equal(await value('orderMode'),'asc');
 assert.equal(await value('orderSuit'),'copas');
 await select('orderSuit','paus');
 await click('suitEarlier');await click('suitEarlier');await click('suitEarlier');
 assert.equal(await q('suitEarlier').getAttribute('aria-disabled'),'true');
 await select('orderSuit','espadas');
 await click('suitEarlier');await click('suitEarlier');
 await select('orderMode','desc');
 await select('orderSuit','ouros');
 await select('orderMode','free');
 await select('orderCard','ouros:6');
 await click('cardEarlier');
 assert.match(await q('orderStatus').innerText(),/seis de ouros, 1 de 3/i);
 assert.ok((await snapshot()).includes('Atrasar carta'));
 await present({}); // A poll shouldn't reset the player's draft.
 await available(true,'Poll preserved edits');
 assert.equal(await value('orderCard'),'ouros:6');
 assert.equal(await page.evaluate(()=>$('orderCard').selectedIndex),0);
 await click('applyOrder');
 const arranged=['espadas:A','espadas:V','espadas:5','espadas:2','copas:4','copas:7','ouros:6','ouros:2','ouros:R'];
 await check(arranged);
 assert.equal(await page.evaluate(()=>document.activeElement?.dataset.card),'espadas:A');
 assert.ok(await q('settingsMenu').isHidden());
 assert.deepEqual(await page.evaluate(()=>state.legal),arranged);
 if(!touch){
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(()=>document.activeElement.dataset.card),'espadas:V');
 }
 await present({});
 await check(arranged);
 // Two independent browser tabs on the same table. No network actions:
 // supply only the other seat's public snapshot, without the first hand.
 const seatContext=await page.context().browser().newContext({locale:'pt-PT'});
 const other=await seatContext.newPage();
 try{
  await other.addInitScript(()=>{
   for(const k of ['audio','music','effects','animals','auto-voice','focus-hand'])localStorage.setItem('bisca-'+k,'0');
   localStorage.setItem('bisca-language','pt-PT');
  });
  await other.goto(page.url());
  await other.locator('#startGame').click();
  const second=await page.evaluate(()=>{
   const opponent=['copas:2','copas:3','copas:D','ouros:4','ouros:5','espadas:3','espadas:4','paus:3','paus:5'];
   return {...deal,seat:1,hand:opponent,legal:[]};
  });
  await other.evaluate(s=>{state=s;render(null);$('gameMenu').click();$('organizeHand').click()},second);
  assert.ok(await other.locator('#applyOrder').isDisabled());
  await open();
  await available(false,'No changes on the first seat');
  await other.locator('#suitLater').click();
  assert.ok(await other.locator('#applyOrder').isEnabled());
  await available(false,'A change on the second seat cannot enable the first');
  await other.locator('#applyOrder').click();
  await check(arranged);
  assert.deepEqual(await other.evaluate(()=>state.hand),[...second.hand.slice(3,5),...second.hand.slice(0,3),...second.hand.slice(5)]);
  await available(false,'Applying on the second seat cannot enable the first');
  await other.reload();
  await other.locator('#startGame').click();
  await other.evaluate(s=>{state=s;render(null)},second);
  assert.equal(await other.evaluate(()=>state.hand[0]),'ouros:4');
  console.log('ORDER privacy: two independent seats, editing or applying on one did not enable the other. Reload preserved the deal.');
 }finally{await seatContext.close();await page.bringToFront()}
 await available(false,'Reopen compares with last applied order');
 await select('orderSuit','ouros');
 await select('orderCard','ouros:2');
 await available(false,'Only selecting a card');
 await click('cardLater');
 await available(true,'Shifted card via button');
 await click('cardEarlier');
 await available(false,'Restored free order');
 await click('resetOrder');
 await available(true,'Restoring the dealt order is a change');
 await click('cancelOrder');
 await check(arranged);
 await click('gameMenu');
 await present({table:[{seat:1,card:'paus:3'}],legal:['ouros:2','ouros:6','ouros:R']});
 assert.ok(await page.evaluate(()=>!$('organizeHand').hidden));
 await open();
 await available(false,'The other player cannot enable my button');
 await click('cancelOrder');
 await click('gameMenu');
 console.log('ORDER Apply: disabled on open, unchanged selection, reset, undo by buttons and drag, or opponent action. Enabled only for local edits.');
 assert.deepEqual(await page.evaluate(()=>state.legal),['ouros:6','ouros:2','ouros:R']);
 await present({hand:initial.slice(1),legal:[],table:[{seat:0,card:initial[0]}],turn:1});
 assert.ok(await page.evaluate(()=>$('organizeHand').hidden));
 const drawn=initial.slice(1).concat('paus:5');
 await present({hand:drawn,legal:drawn,stock_count:20,trick_counts:[1,0],
  last_trick:{winner:0,event:901,cards:[{seat:0,card:'copas:4'},{seat:1,card:'copas:2'}]}});
 const after=['paus:5',...arranged.filter(c=>c!=='copas:4')];
 await check(after);
 assert.ok(await page.evaluate(()=>$('organizeHand').hidden));
 const later=drawn.filter(c=>c!=='espadas:2').concat('ouros:3');
 await present({hand:later,legal:later,stock_count:18,trick_counts:[2,0],
  last_trick:{winner:0,event:902,cards:[{seat:0,card:'espadas:2'},{seat:1,card:'copas:3'}]}});
 await check([...after.filter(c=>c!=='espadas:2'),'ouros:3']);
 await present({hand_no:4});
 await check(initial);
 assert.equal(await page.evaluate(()=>sessionStorage.getItem('bisca-hand-order-58')),null);
 console.log('ORDER verified: menu, labels, escape, incoming call, poll, order, legal cards, first suit draw, free insert, reset OK');
};

