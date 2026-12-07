H.run(async () => { const g=[...document.querySelectorAll('[data-testid=C1-ask] button, button')].filter(b=>b.getClientRects().length).find(b=>b.innerText.trim()==='대신 적기'); g.click(); await H.sleep(1200); H.say('SHEET '+T(3500).slice(-500)); H.say('TIDS '+tids().join(','));
 const e=B(/^먹였어요|^먹었어요/); H.say('eat '+(e&&e.innerText)); e&&e.click(); await H.sleep(2500); H.say('AFTER '+T(3500).slice(-600)); H.say('TIDS '+tids().filter(x=>/^C/.test(x)).join(','));
 return 'ok' })
