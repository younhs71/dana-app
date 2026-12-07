H.run(async () => { const d=V().filter(b=>/^월\s*7$|^7$/.test(b.innerText.trim().replace(/\n/,' '))); H.say('days '+d.map(b=>b.innerText.replace(/\n/,' ')).join('|')); (d[d.length-1]||{click(){}}).click(); await H.sleep(1500); H.say('DAY '+(T(2000).match(/12월 \d+일 · 아픈 곳.*/)||[''])[0].slice(0,200));
 const v=V().find(b=>b.innerText.trim()==='진료 한 장 보기'); H.say('btn '+!!v); v&&v.click(); await H.sleep(1500); H.say('R D-118|'+(v&&/^X(2|9)$/.test(H.at())?'P':'F')+'|지난 기록 12/7 아픈 곳 줄 버튼 이름 "진료 한 장 보기"(다음 진료 없음) → '+H.at()+' :: '+T(400));
 return 'ok' })
