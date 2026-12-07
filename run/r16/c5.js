H.run(async () => { const sc=()=>{const s=document.querySelector('[data-testid^="screen-"]:not([data-testid="screen-M6"])'); return H.at()+' :: '+T(900).slice(0,450)};
 await H.tap('MD1-next'); await H.sleep(1200);
 for(let i=0;i<8;i++){ const at=H.at(); H.say('@'+sc()); H.say('IDS '+tids().filter(x=>x.startsWith(at)).join(','));
  if(at==='MA8') break;
  if(at==='MD2'){ const one=V().find(b=>/^1(정)?$/.test(b.innerText.trim())); one&&one.click(); await H.sleep(300) }
  if(at==='MA5'){ const m=V().find(b=>/^아침/.test(b.innerText.trim())); m&&m.click(); await H.sleep(300) }
  if(at==='MA6'){ const c=V().find(b=>/^7일/.test(b.innerText.trim())); c&&c.click(); await H.sleep(300) }
  const nx=H.q(at+'-next'); if(!nx){ H.say('no next'); break } nx.click(); await H.sleep(1500) }
 return 'ok' })
