H.run(async () => {
 await H.sleep(1500); await H.waitScreen(s=>/^(C7|H1)/.test(s),15000); const ok=H.q('C7a-ok'); ok&&ok.click(); await H.tap('tab-H1'); await H.sleep(1000); const me=BX('나'); me&&me.click(); await H.sleep(800);
 await H.tap('H1-q-records'); await H.sleep(2000); const day=(T(1500).match(/12월 7일 · 아픈 곳.*?약 0/)||[''])[0]; H.say('DAY '+day);
 const tr=H.q('R1-chip-trend'); tr&&tr.click(); await H.sleep(2000); H.say('TREND '+T(700).slice(0,400));
 H.say('R D-112|'+(/머리.*30분쯤/.test(day)&&/배.*60분쯤/.test(day)?'P':'F')+'|나(이 폰에서만) 머리 5 온라인 고치기 30분 · 배 3 비행기 모드 고치기 1시간 → 연결 · 앱 다시 켬 뒤 지난 기록: '+day.slice(0,200));
 return 'ok' })
