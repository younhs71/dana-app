H.run(async () => {
 const fx=BX('고치기'); fx.click(); await H.sleep(1200); H.say('R3 '+T(1500).slice(-700)); 
 const d=BX('30분'); H.say('30 '+!!d); d&&d.click(); await H.sleep(400); const sv=B(/^고친 대로 저장/); H.say('save dis='+(sv&&sv.disabled)); sv&&sv.click(); await H.sleep(3000);
 H.say('R1 after '+T(900));
 return 'ok' })
