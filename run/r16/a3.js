H.run(async () => {
 const sc=()=>{const s=H.q('screen-S1'); return s?s.innerText.replace(/\n+/g,' / '):'(no S1)'};
 const t1=BX('머리'); t1&&t1.click(); await H.sleep(900); H.say('S2 '+sc()); H.say('TIDS '+tids().filter(x=>/S1/.test(x)).join(','));
 const bk=B(/앞으로|^‹/); H.say('backbtn '+(bk&&bk.innerText));
 const lv=V().find(b=>/^5/.test(b.innerText.trim())&&b.closest('[data-testid=screen-S1]')); H.say('lv '+(lv&&lv.innerText)); lv&&lv.click(); await H.sleep(900); H.say('S3 '+sc()); H.say('TIDS '+tids().filter(x=>/S1/.test(x)).join(','));
 return 'ok' })
