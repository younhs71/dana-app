H.run(async () => { const vis=re=>[...document.querySelectorAll('button,a')].filter(b=>b.getClientRects().length).find(b=>re.test(b.innerText.trim())); const choice=async(tid,re)=>{ const e=[...document.querySelectorAll('[data-testid="'+tid+'"]')].find(x=>re.test(x.innerText)); e&&e.click(); await H.sleep(300) };
 await H.walk({ O00: () => H.tap('O00-next'), O01: () => H.tap('O01-next'), O02: async () => { const sk=vis(/건너뛰기/); sk?sk.click():await H.tap('O02-next'); await H.sleep(500) },
  O03: async () => { await H.tap('O03-guardian'); await H.tap('O03-next') }, OG1: async () => { await choice('OG1-choice',/새로 등록/); await H.tap('OG1-next') },
  OGN: async () => { H.say('OGN '+[...document.querySelectorAll('[data-testid="OGN-choice"]')].map(e=>e.innerText.split('\n')[0]).join(' | ')); const cs=[...document.querySelectorAll('[data-testid="OGN-choice"]')]; const c=cs.find(e=>!/아이 폰/.test(e.innerText))||cs[0]; c.click(); await H.sleep(300); await H.tap('OGN-next') },
  OP1: async () => { await H.fill('OP1-name','haneul'); await H.tap('OP1-next') }, OP2: () => H.tap('OP2-next'),
  OP4: async () => { document.querySelector('[data-testid="screen-OP4"] button.agree').click(); await H.sleep(200); const c=[...document.querySelectorAll('[data-testid^="OP4-chip-"]')][0]; c&&c.click(); await H.sleep(200); await H.tap('OP4-next') },
  OP5: async () => { H.q('OP5-share')&&H.q('OP5-share').click(); await H.sleep(200); await H.tap('OP5-next') },
  OP7: () => H.tap(/아직 몰라요/), OP8: () => H.tap('OP8-next'), OP9: () => H.tap('OP9-next'),
  OM1: async () => { await choice('OM1-choice',/나중에/); const n=vis(/나중에 등록/); n&&n.click(); await H.sleep(800) },
  OM3: async () => { await H.tap('OM3-next') }, OM4: () => H.tap('OM4-next'), O08: () => H.tap(/알림 없이 계속/), O09: () => H.tap(/나중에 할게요/),
  OP5a: async () => { document.querySelector('[data-testid="screen-OP5a"] button.agree.all').click(); await H.sleep(300); await H.tap('OP5a-next') },
  ME: async () => { const c=H.q('ME-chip-엄마'); c&&c.click(); await H.sleep(300); await H.tap('ME-next'); await H.sleep(1500) }, OP11: async () => { const n=vis(/나중에 할게요/); n&&n.click(); await H.sleep(1500) }, OF1: () => H.tap('OF1-next'), O10: () => H.tap('O10-next'),
 }, s => s==='C7'||s==='H1');
 const ok=H.q('C7a-ok'); ok&&ok.click(); await H.sleep(800); await H.tap('tab-H1'); await H.sleep(1200); H.say('G '+H.at()+' :: '+T(400)); return H.at() })
