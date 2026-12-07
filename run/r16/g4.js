H.run(async () => { await H.sleep(3000); await back(); await H.tap('tab-M6'); await H.sleep(1200); const r=V().find(b=>/^Mezz/.test(b.innerText.trim())); r&&r.click(); await H.sleep(1500); const p=T(800); H.say('P1 '+p);
 await back(); await H.tap('tab-H1'); await H.sleep(1000); const rc=H.q('H1-q-records')||BX('지난 기록'); rc&&rc.click(); await H.sleep(2000); const pr=H.q('R1-prn'); const t=T(2500); H.say('R1 '+(t.match(/12월 7일 · 아픈 곳.*/)||[t])[0].slice(0,500));
 H.say('R I-053|'+(/15:05 엄마가/.test(p)&&pr?'P':'F')+'|Mina 폰 P1 "'+(p.match(/오늘 먹은 때[^/]*/)||['?'])[0]+'" · R1 필요할 때 약 줄(R1-prn)='+(pr?pr.innerText.replace(/\n+/g,' '):'없음'));
 return 'ok' })
