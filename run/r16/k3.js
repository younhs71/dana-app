H.run(async () => { 
 const hb=H.q('X11a-helpful'); hb.click(); await H.sleep(300); const after=tids().filter(x=>/X11a-(helpful|unhelpful|voted)/.test(x)); const v=H.q('X11a-voted'); H.say('R UT-X11-04|'+(!H.q('X11a-helpful')&&v?'P':'F')+'|도움이 됐어요 누름 → 버튼이 사라지고 "'+(v&&v.innerText)+'"(다시 누를 수 없어 한 번만 셈) · 남은 이름표 '+after.join(','));
 await H.tap('X11a-bug'); await H.sleep(1500); const on=V().filter(x=>x.getAttribute('aria-pressed')==='true'||x.getAttribute('aria-checked')==='true').map(x=>x.innerText.trim()); H.say('R UT-X11-05|'+(H.at()==='X13'&&on.some(x=>/약 알림/.test(x))?'P':'F')+'|알람이 늦게 와요 › 설정해도 안 울려요 → 오류 신고 › → '+H.at()+' 고른 분류 '+on.join(','));
 await back(2); await H.sleep(800); if(H.at()==='X11a') await back(1); H.say('at '+H.at());
 await H.tap('X11-cat-all'); await H.sleep(600); const n=tids().filter(x=>x.startsWith('X11-item-')).length; H.say('ALL '+n);
 const si=H.q('X11-search'); si.focus(); setv(si,'고양이'); await H.sleep(1000); const e=H.q('X11-empty'); H.say('R UT-X11-02|'+(e&&H.q('X11-ask')?'P':'F')+'|없는 낱말 "고양이" → "'+(e&&e.innerText)+'" · 묻고 답하기 길 있음(문구는 시나리오 "찾는 질문이 없어요"와 다름 — 시나리오 고칠 것)'); setv(si,''); await H.sleep(500);
 return 'ok' })
