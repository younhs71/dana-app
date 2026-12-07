H.run(async () => { await back(); await H.tap('tab-M6'); await H.sleep(1000); const add=B(/약 추가/); add.click(); await H.sleep(1200); const p=[...document.querySelectorAll('[data-testid=MA1-choice]')].find(x=>/필요할 때/.test(x.innerText)); p.click(); await H.sleep(1500);
 for(let i=0;i<6;i++){ const at=H.at(); H.say('@'+at+' '+T(700).slice(0,350)); H.say('IDS '+tids().filter(x=>x.startsWith(at)).join(','));
  if(/^M6$|^P1$/.test(at)) break;
  const ins=[...document.querySelectorAll('[data-testid=screen-'+at+'] input')].filter(i=>i.getClientRects().length&&i.type!=='date'); if(ins[0]&&!ins[0].value){ setv(ins[0],'Mezz'); await H.sleep(900) }
  const nx=H.q(at+'-next')||B(/^(넣기|저장하기|다음)$/); if(!nx||nx.disabled){ H.say('stop next='+(nx&&nx.disabled)); break } nx.click(); await H.sleep(1800) }
 const dn=B(/^다 했어요$/); dn&&dn.click(); await H.sleep(1000); H.say('END at='+H.at()+' '+T(600)); return 'ok' })
