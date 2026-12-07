H.run(async () => { await H.tap('tab-H1'); await H.sleep(800); const hn=BX('haneul'); hn&&hn.click(); await H.sleep(800); const rc=BX('지난 기록')||H.q('H1-q-records'); rc&&rc.click(); await H.sleep(2000); const t=T(2500); H.say('R1 haneul '+(t.match(/12월 8일 · 아픈 곳.*/)||[t])[0].slice(0,400));
 window.__danaNow(null); await H.sleep(500);
 const me=BX('나'); me&&me.click(); await H.sleep(1200); const v=V().find(b=>b.innerText.trim()==='진료 한 장 보기'); H.say('btn '+!!v); v&&v.click(); await H.sleep(1500); H.say('R D-118|'+(H.at()==='X2'||H.at()==='X9'?'P':'F')+'|지난 기록 아픈 곳 줄 버튼 이름 "진료 한 장 보기"(다음 진료 없음) → '+H.at()+' :: '+T(400));
 return 'ok' })
