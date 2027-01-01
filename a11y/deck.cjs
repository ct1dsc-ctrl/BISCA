'use strict';
const assert=require('node:assert/strict');

// Run on an isolated page. Never add cards to a player's table.
module.exports=async function checkPack(browser,origin){
 const page=await browser.newPage({locale:'pt-PT'});
 try{
  await page.goto(origin);
  await page.addScriptTag({path:require.resolve('axe-core/axe.min.js')});
  const result=await page.evaluate(async()=>{
   const pack=document.createElement('div');
   document.querySelector('main').append(pack);
   const failures=[];
   const cards=Object.keys(symbols).flatMap(s=>Object.keys(names).map(r=>s+':'+r));
   const languages=Array.from($('language').options,o=>o.value);
   for(const lang of languages){
    $('language').value=lang;
    $('language').dispatchEvent(new Event('change'));
    if(gameLanguage()!==lang)failures.push(lang+' language');
    const seen=new Set();
    for(const c of cards){
     const full=label(c);
     seen.add(full);
     for(const allowed of [true,false]){
      const btn=cardNode(c,true,allowed);
      const expected=full+(allowed?'':tr(', indisponível para jogar agora'));
      if(!full||btn.getAttribute('aria-label')!==expected||
         btn.getAttribute('aria-disabled')!==String(!allowed)||
         Array.from(btn.children).some(n=>n.getAttribute('aria-hidden')!=='true'))
       failures.push(lang+' '+c+' name or state');
     }
    }
    if(seen.size!==40)failures.push(lang+' ambiguous names');
   }
   $('language').value='pt-PT';
   $('language').dispatchEvent(new Event('change'));
   pack.append(...cards.map((c,i)=>cardNode(c,true,i%2===0)));
   for(const mode of ['classic','large','high']){
    document.body.dataset.deck=mode==='large'?'large':'normal';
    document.body.dataset.contrast=mode==='high'?'high':'normal';
    for(const btn of pack.children){
     const card=btn.dataset.card;
     const rank=card.split(':')[1];
     if(mode==='classic'){
      const corners=Array.from(btn.querySelectorAll('.card-print use'));
      if(corners.length!==2||corners.some(n=>n.href.baseVal!=='#bisca-rank-'+rank||
       document.getElementById(n.href.baseVal.slice(1))?.textContent!==rank||
       n.getBBox().width<=0||n.getBBox().height<=0))failures.push(card+' printed indices');
     }else{
      const glyph=btn.querySelector('.card-rank');
      if(!glyph.offsetWidth||glyph.dataset.rank!==rank||
         !getComputedStyle(glyph,'::before').content.includes(rank))failures.push(card+' '+mode+' rank');
     }
    }
    const checks=await axe.run(pack,{runOnly:{type:'rule',values:['button-name','label-content-name-mismatch']}});
    for(const v of checks.violations)failures.push([mode,v.id,v.nodes.length,v.nodes[0].target]);
   }
   return {cards:cards.length,languages:languages.length,failures};
  });
  console.log('DECK',JSON.stringify(result));
  assert.deepEqual(result,{cards:40,languages:10,failures:[]});
 }finally{await page.close()}
};
