H.run(async () => {
 await more(); H.say('X1 '+T(900));
 const r=[...document.querySelectorAll('.list-row,button')].filter(x=>x.getClientRects().length).find(x=>/^화면/.test(x.innerText.trim())); r&&r.click(); await H.sleep(1200);
 H.say('X6 at='+H.at()+' :: '+T(2500)); H.say('TIDS '+tids().join(','));
 return 'ok' })
