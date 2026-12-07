H.run(async () => {
 await H.tap('X6-chip-view-step'); await H.sleep(600); H.say('NOTE '+(H.q('X6-view-note')||{}).innerText);
 await back(); await H.tap('tab-H1'); await H.sleep(1200); H.say('H1 '+T(700)); H.say('TIDS '+tids().join(','));
 const b=B(/^아픈 곳/); H.say('btn '+(b&&b.innerText)); b&&b.click(); await H.sleep(1500);
 H.say('S1 at='+H.at()+' :: '+T(1200)); H.say('TIDS '+tids().join(','));
 return 'ok' })
