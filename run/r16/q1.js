H.run(async () => { const d=V().filter(b=>b.innerText.trim()==='고치기'); d[0].click(); await H.sleep(1200); BX('30분').click(); await H.sleep(300); B(/^고친 대로 저장/).click(); await H.sleep(2500);
 const day=(T(2000).match(/12월 7일 · 아픈 곳.*?약 /)||[''])[0]; H.say('R D-121|'+(/30분쯤 · 직접 적음 · 고침/.test(day)?'P':'F')+'|나 머리 5 → 고치기 30분 → "'+day.slice(0,160)+'"'); return 'ok' })
