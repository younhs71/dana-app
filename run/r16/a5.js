H.run(async () => {
 await H.tap('H1-q-records'); await H.sleep(1500); H.say('R1 at='+H.at()+' :: '+T(1500)); H.say('TIDS '+tids().join(','));
 return 'ok' })
