H.run(async () => {
 const me=BX('나'); me&&me.click(); await H.sleep(1000); await H.tap('H1-q-pain'); await H.sleep(1200);
 const t1=BX('머리'); t1&&t1.click(); await H.sleep(500); const lv=V().find(b=>/^5/.test(b.innerText.trim())&&b.closest('[data-testid=screen-S1]')); lv&&lv.click(); await H.sleep(400);
 await H.tap('S1-chip-0'); await H.sleep(300); const rec=B(/^기록하기$/); rec&&rec.click(); await H.sleep(2500); H.say('after rec at='+H.at());
 const t2=BX('배'); if(H.at()==='S1'||H.q('screen-S1')){} 
 await H.tap('H1-q-records'); await H.sleep(2000); H.say('R1 '+T(900)); H.say('TIDS '+tids().filter(x=>/R1|R3/.test(x)).join(','));
 return 'ok' })
