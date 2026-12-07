H.run(async () => { await more(); const r=[...document.querySelectorAll('.list-row,button')].filter(x=>x.getClientRects().length).find(x=>/^내 정보/.test(x.innerText.trim())); r.click(); await H.sleep(1500); const t=T(3000); H.say('X7 '+t.slice(0,900));
 H.say('R D-116|'+(!/share_guardian/.test(t)&&/④/.test(t)?'P':'F')+'|Mina 내 정보 동의 목록: '+(t.match(/[^/]*④[^/]*/g)||['④ 줄 없음']).join(' ; ')+' · share_guardian 글자='+/share_guardian/.test(t));
 await more(); const f=[...document.querySelectorAll('.list-row,button')].filter(x=>x.getClientRects().length).find(x=>/^가족/.test(x.innerText.trim())); f.click(); await H.sleep(1200); H.say('X3 '+T(800)); H.say('IDS '+tids().join(','));
 return 'ok' })
