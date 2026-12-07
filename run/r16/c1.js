H.run(async () => { await back(); await H.tap('tab-M6'); await H.sleep(1000); const hn=BX('haneul'); hn&&hn.click(); await H.sleep(800); H.say('M6 '+T(300)+' :: '+tids().join(','));
 const add=B(/약 추가/); add&&add.click(); await H.sleep(1200); H.say('MA1 at='+H.at()+' '+T(500)+' :: '+tids().filter(x=>/MA1/.test(x)).join(','));
 const d=B(/^직접 적기/); d&&d.click(); await H.sleep(1200); H.say('MD1 at='+H.at()+' '+T(700)+' :: '+tids().filter(x=>/MD/.test(x)).join(','));
 return 'ok' })
