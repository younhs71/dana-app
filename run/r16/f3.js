H.run(async () => { await more(); const r=[...document.querySelectorAll('.list-row,button')].filter(x=>x.getClientRects().length).find(x=>/^가족/.test(x.innerText.trim())); r&&r.click(); await H.sleep(1200);
 const j=H.q('X3-join')||B(/받은 초대 코드/); j.click(); await H.sleep(1200); H.say('JOIN at='+H.at()+' '+T(600)+' :: '+tids().join(','));
 const code=H.q('OGC-code')||[...document.querySelectorAll('input')].filter(i=>i.getClientRects().length)[0]; setv(code,'473097'); await H.sleep(300); const ins=[...document.querySelectorAll('input')].filter(i=>i.getClientRects().length); if(ins[1]&&!ins[1].value){ setv(ins[1],'엄마'); await H.sleep(300) } const g=H.q('OGC-guardian'); g&&g.click(); await H.sleep(300);
 const nx=H.q('OGC-next')||B(/연결하기/); nx.click(); await H.sleep(6000); H.say('AFTER at='+H.at()+' '+T(500));
 for(let i=0;i<3;i++){ const b=V().find(x=>/^(시작하기|대화로|확인)/.test(x.innerText.trim())); if(b){ b.click(); await H.sleep(1500) } else break }
 await H.tap('tab-H1'); await H.sleep(1500); H.say('H1 '+T(500)); return 'ok' })
