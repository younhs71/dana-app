H.run(async () => { const sync=B(/지금 맞추기/); await more(); const mn=BX('Mina'); H.say('chip '+!!mn); mn&&mn.click(); await H.sleep(1000); const r=[...document.querySelectorAll('.list-row,button')].filter(x=>x.getClientRects().length).find(x=>/^내 정보/.test(x.innerText.trim())); r.click(); await H.sleep(1500);
 const nm=[...document.querySelectorAll('[data-testid=screen-X7] button, [data-testid=screen-X7] input')].filter(e=>e.getClientRects().length); const en=nm.filter(e=>!e.disabled).map(e=>(e.innerText||e.placeholder||e.type).trim()).filter(Boolean);
 const t=T(1500); H.say('X7 '+t.slice(0,500)); H.say('ENABLED '+en.join(' | '));
 const sv=B(/^고친 대로 저장/); const ro=/보기만이라 바꿀 수 없어요/.test(t); const plus=BX('+1');
 H.say('R D-115|'+(ro&&(!sv||sv.disabled)&&(!plus||plus.disabled)?'P':'F')+'|보기만 엄마 폰 Mina 내 정보: 안내 "'+((t.match(/[^/]*보기만[^/]*/)||['없음'])[0])+'" · 저장 버튼 '+(sv?(sv.disabled?'꺼짐':'켜짐'):'없음')+' · +1 '+(plus?(plus.disabled?'꺼짐':'켜짐'):'없음'));
 return 'ok' })
