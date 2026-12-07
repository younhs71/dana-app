H.run(async () => { const ta=()=>{const e=H.q('C2-taken-at'); return e?e.closest('[data-testid=C2-answer]')?.innerText.replace(/\n+/g,' / '):'(없음)'}; H.say('B0 '+ta());
 const fx=B(/시각 고치기/); fx.click(); await H.sleep(1200); const c0=H.q('C10-current'); H.say('C10 '+T(3500).slice(-400)+' cur='+(c0&&c0.innerText));
 const f5=BX('5분 전'); f5&&f5.click(); await H.sleep(2500); H.say('B1 '+ta());
 const fx2=B(/시각 고치기/); fx2.click(); await H.sleep(1200); const c1=H.q('C10-current'); const cur=c1&&c1.innerText.replace(/\n+/g,' '); H.say('C10b cur='+cur);
 const b1=ta(); H.say('R I-054|'+(/먹었어요 · .*\d{1,2}:\d\d/.test(b1)&&c1?'P':'F')+'|대신 먹었어요(14:59) → 시각 고치기 › 5분 전 → 말풍선 "'+b1+'" · 다시 연 시트 지금 적힌 시각 "'+cur+'"');
 await back(1); return 'ok' })
