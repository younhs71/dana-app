H.run(async () => { const items=()=>tids().filter(x=>x.startsWith('X11-item-'));
 await H.tap('X11-cat-alarm'); await H.sleep(800); const a=items(); await H.tap('X11-cat-alarm'); await H.sleep(800); const b=items();
 H.say('R UT-X11-01|'+(a.length===1&&a[0]==='X11-item-t-alarm-1'&&b.length===6?'P':'F')+'|약 알림 칩 → '+a.join(',')+' · 다시 누름 → '+b.length+'개');
 const s=H.q('X11-search'); const si=s&&(s.tagName==='INPUT'?s:s.querySelector('input')); setv(si,'고양이'); await H.sleep(1200); const t=T(1500); H.say('R UT-X11-02|'+(/찾는 질문이 없어요/.test(t)&&/묻고 답하기/.test(t)?'P':'F')+'|없는 낱말 "고양이" → '+(t.match(/[^/]*찾는 질문[^/]*/)||['문구 없음'])[0]+' · 묻고 답하기 길='+/묻고 답하기/.test(t)); setv(si,''); await H.sleep(800);
 await H.tap('X11-item-t-alarm-1'); await H.sleep(1500); H.say('ITEM at='+H.at()+' '+T(1200)); H.say('IDS '+tids().join(',')); return 'ok' })
