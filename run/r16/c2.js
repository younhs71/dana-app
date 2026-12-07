H.run(async () => { const nk=B(/^이름을 몰라요/); nk&&nk.click(); await H.sleep(1200); H.say('MD1b '+T(900));
 for(const c of ['하얀','노란','주황']){ const b=V().find(x=>new RegExp('^'+c).test(x.innerText.trim())); b&&b.click(); await H.sleep(600) }
 const on=V().filter(x=>x.getAttribute('aria-pressed')==='true').map(x=>x.innerText.trim()); const t=T(1500); const msg=(t.match(/[^/]*두 가지까지[^/]*/g)||[]).join(' ; ');
 H.say('R D-114|'+(on.filter(x=>/하얀|노란|주황/.test(x)).length<=2?'P':'F')+'|모양으로 찾기 색 하얀 → 노란 → 주황 → 켜진 것: '+on.join(',')+' · 안내: '+msg);
 return 'ok' })
