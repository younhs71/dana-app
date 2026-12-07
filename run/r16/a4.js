H.run(async () => {
 const sc=()=>{const s=H.q('screen-S1'); return s?s.innerText.replace(/\n+/g,' / ').slice(0,80):'(no S1)'};
 await H.tap('S1-step-back'); await H.sleep(800); H.say('R UT-X6-21|'+(/2\/3/.test(sc())?'P':'F')+'|S1 3/3에서 ‹ 앞으로 → '+sc());
 const lv=V().find(b=>/^5/.test(b.innerText.trim())&&b.closest('[data-testid=screen-S1]')); lv&&lv.click(); await H.sleep(800);
 await H.tap('S1-chip-0'); await H.sleep(300); const rec=B(/^기록하기$/); rec&&rec.click(); await H.sleep(2500); H.say('AFTER at='+H.at()+' :: '+T(500));
 return 'ok' })
