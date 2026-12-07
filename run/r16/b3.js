H.run(async () => {
 await back(); await H.sleep(500); await H.tap('tab-H1'); await H.sleep(800); const me=BX('나'); me&&me.click(); await H.sleep(800); await H.tap('H1-q-pain'); await H.sleep(1200);
 const t1=BX('배'); t1&&t1.click(); await H.sleep(500); const lv=V().find(b=>/^3/.test(b.innerText.trim())&&b.closest('[data-testid=screen-S1]')); lv&&lv.click(); await H.sleep(400);
 await H.tap('S1-chip-0'); await H.sleep(300); const rec=B(/^기록하기$/); rec&&rec.click(); await H.sleep(2500);
 await H.tap('H1-q-records'); await H.sleep(1800); const fx=V().filter(b=>b.innerText.trim()==='고치기'); H.say('rows '+fx.length+' '+T(1200).match(/12월 7일 · 아픈 곳.*?약 0/)); 
 const row=[...document.querySelectorAll('*')].filter(e=>e.children.length<12&&/^배/.test(e.innerText||'')&&e.querySelector&&[...e.querySelectorAll('button')].some(b=>b.innerText.trim()==='고치기'))[0]; const b=row?[...row.querySelectorAll('button')].find(b=>b.innerText.trim()==='고치기'):fx[0]; b.click(); await H.sleep(1200);
 const d=BX('1시간'); d&&d.click(); await H.sleep(400); const sv=B(/^고친 대로 저장/); sv&&sv.click(); await H.sleep(3000);
 H.say('R1 offline after '+(T(1500).match(/12월 7일 · 아픈 곳.*?약 0/)||[T(900)])[0]);
 return 'ok' })
