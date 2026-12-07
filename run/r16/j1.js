H.run(async () => { await H.sleep(1500); const ok=H.q('C7a-ok'); ok&&ok.click(); await more(); const r=[...document.querySelectorAll('.list-row,button')].filter(x=>x.getClientRects().length).find(x=>/^알림/.test(x.innerText.trim())); r.click(); await H.sleep(1500);
 const s=B(/알림 시험|시험 보내기/); H.say('X5 '+T(1500).slice(0,300)+' sbtn='+(s&&s.innerText)); s&&s.click(); await H.sleep(1200); H.say('X5p at='+H.at()+' '+T(600));
 const b=BX('보내기'); b.click(); b.click(); await H.sleep(300); const x=V().find(e=>/보내는 중/.test(e.innerText)); H.say('R UT-X5p-06|'+(x&&x.disabled?'P':'F')+'|응답 8초 늦춤(delay_ms 8000) → 보내기 두 번 → "'+(x?x.innerText:'보내는 중 없음')+'" disabled='+(x&&x.disabled));
 await H.sleep(9000); H.say('AFTER '+T(700).slice(-250)); return 'ok' })
