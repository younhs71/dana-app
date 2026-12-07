H.run(async () => { await more(); const r=[...document.querySelectorAll('.list-row,button')].filter(x=>x.getClientRects().length).find(x=>/^가족/.test(x.innerText.trim())); r&&r.click(); await H.sleep(1200);
 const a=B(/가족 초대/); a&&a.click(); await H.sleep(1500); H.say('X3i at='+H.at()+' '+T(1500)); H.say('TIDS '+tids().join(',')); return 'ok' })
