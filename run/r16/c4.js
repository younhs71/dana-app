H.run(async () => { const bk=H.q('MD1b-back')||null; const ins=()=>[...document.querySelectorAll('[data-testid=screen-MD1] input')].filter(i=>i.getClientRects().length);
 if(!ins().length){ await back(1); await H.sleep(800) } H.say('at='+H.at()+' inputs='+ins().length);
 const i=ins()[0]; i.focus(); setv(i,'메파'); await H.sleep(1500); const t=T(2500); H.say('CAND '+t.slice(t.indexOf('약 이름을 적어'),t.indexOf('약 이름을 적어')+500));
 const n=(t.match(/\(시험\)/g)||[]).length; H.say('R UT-MD1f-02|'+(n>=1&&/식약처 허가 목록에서 찾았어요\. 없으면 적은 이름 그대로 넣어도 돼요/.test(t)?'P':'F')+'|seed 뒤 "메파" 입력 → 후보 '+n+'개 · '+(t.match(/[^/]*식약처 허가 목록에서 찾았어요[^/]*/)||['안내 없음'])[0]);
 const c=V().find(b=>/메파정\(시험\)/.test(b.innerText)); H.say('cand btn '+(c&&c.innerText.replace(/\n/g,' ')));c&&c.click(); await H.sleep(1000); H.say('AFTER '+T(800).slice(0,500)+' val='+(ins()[0]&&ins()[0].value));
 return 'ok' })
