H.run(async () => { window.__danaNow('2026-12-08T20:30'); await H.sleep(800); await H.tap('tab-H1'); await H.sleep(1200); const al=BX('전체'); al&&al.click(); await H.sleep(1500); const t=T(2000);
 const m=t.match(/[^/]*기록이 아직 없어요[^/]*/g)||[]; H.say('GM1 '+t.slice(0,600));
 H.say('R D-109|'+(m.length&&!m.some(x=>/약 약/.test(x))?'P':'F')+'|화면 시계 12/8 20:30(haneul 아침 8:00 답 없음) → 홈 › 전체: '+(m.join(' ; ')||'문구 없음'));
 return 'ok' })
