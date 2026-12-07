H.run(async () => { await back(); await H.tap('tab-M6'); await H.sleep(1200); const rows=V().filter(b=>/^Meca/.test(b.innerText.trim())); H.say('ROWS '+rows.length+' :: '+rows.map(r=>r.innerText.replace(/\n+/g,' ')).join(' || '));
 const cards=[...document.querySelectorAll('[data-testid^="M6-"]')].map(e=>e.dataset.testid); H.say('IDS '+[...new Set(cards)].join(','));
 if(rows[1]){ rows[1].click(); await H.sleep(1500); H.say('SECOND at='+H.at()+' '+T(800).slice(0,400)); await back(1) } if(rows[0]){ const r0=V().filter(b=>/^Meca/.test(b.innerText.trim()))[0]; r0.click(); await H.sleep(1500); H.say('FIRST at='+H.at()+' '+T(800).slice(0,400)); await back(1) }
 return 'ok' })
