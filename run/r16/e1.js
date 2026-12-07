H.run(async () => { window.__danaNow('2026-12-08T08:05'); await H.sleep(600); await H.tap('tab-C7'); await H.sleep(1200); const r=[...document.querySelectorAll('button,.list-row,[role=button]')].filter(x=>x.getClientRects().length).find(x=>/^haneul/.test(x.innerText.trim())); r&&r.click(); await H.sleep(2000);
 H.say('ROOM at='+H.at()+' '+T(3000).slice(-700)); H.say('TIDS '+tids().filter(x=>/^C/.test(x)).join(','));
 const g=B(/^먹였어요$/); H.say('btn '+!!g); g&&g.click(); await H.sleep(2000); H.say('AFTER '+T(3000).slice(-500)); H.say('TIDS '+tids().filter(x=>/^C/.test(x)).join(','));
 return 'ok' })
