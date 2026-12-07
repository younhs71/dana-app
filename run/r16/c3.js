H.run(async () => { const nr=V().find(x=>/^노란/.test(x.innerText.trim())&&x.getAttribute('aria-pressed')==='true'); nr&&nr.click(); await H.sleep(300); const rd=V().find(x=>/^둥근/.test(x.innerText.trim())); rd&&rd.click(); await H.sleep(300);
 const f=B(/^약 찾기$/); f.click(); await H.sleep(150); const t0=T(2500); H.say('NOW '+(t0.match(/[^/]*찾는 중[^/]*/)||['(찾는 중 없음)'])[0]); await H.sleep(3000); const t=T(3000); const res=t.slice(t.indexOf('약 찾기')); H.say('RES '+res.slice(0,700)); H.say('TIDS '+tids().filter(x=>/MD1b/.test(x)).join(','));
 H.say('R UT-MD1b-03|'+(/\(시험\)/.test(res)?'P':'F')+'|seed 뒤 하얀 · 둥근 → 약 찾기 → '+res.slice(0,200));
 H.say('R UT-MD1b-05|'+(/찾은 결과는 약을 알아보는 데 돕는 참고예요\. 맞는 약인지는 약사에게 꼭 확인해 주세요/.test(t)?'P':'F')+'|결과 아래 안내: '+(t.match(/[^/]*약사에게[^/]*/)||['없음'])[0]);
 return 'ok' })
