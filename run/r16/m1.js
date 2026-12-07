H.run(async () => { const vis=re=>[...document.querySelectorAll('button')].filter(b=>b.getClientRects().length).find(b=>re.test(b.innerText.trim())); const choice=async(tid,re)=>{ const e=[...document.querySelectorAll('[data-testid="'+tid+'"]')].find(x=>re.test(x.innerText)); e&&e.click(); await H.sleep(300) };
 await H.walk({ O00: () => H.tap('O00-next'), O01: () => H.tap('O01-next'), O02: async () => { const sk=vis(/건너뛰기/); sk?sk.click():await H.tap('O02-next'); await H.sleep(500) },
  O03: async () => { await H.tap('O03-patient'); await H.tap('O03-next') },
  OP1: async () => { await H.fill('OP1-name','Mina'); await H.tap('OP1-next') }, OP2: () => H.tap('OP2-next'),
  OP4: async () => { const a=document.querySelector('[data-testid="screen-OP4"] button.agree'); a&&a.click(); await H.sleep(200); await H.tap('OP4-next') },
  OP5: async () => { H.q('OP5-share')&&H.q('OP5-share').click(); await H.sleep(200); await H.tap('OP5-next') },
  OP7: () => H.tap(/아직 몰라요/), OP8: () => H.tap('OP8-next'), OP9: () => H.tap('OP9-next'),
  OM1: async () => { await choice('OM1-choice',/직접 적기/) },
  OM3: async () => { await H.fill('OM3-more','Meca'); const a=vis(/약 더 넣기/); a&&a.click(); await H.sleep(400); await H.tap('OM3-next') },
  OM4: async () => { const s=H.q('screen-OM4'); const t=(s||document.body).innerText.replace(/\n+/g,' / '); const m=t.match(/(아침|점심|저녁|자기 전)[^/]{0,12}\d{1,2}:\d\d/g)||[]; H.say('R D-117|'+(m.length&&m.every(x=>!/ 0\d:/.test(x))?'P':'F')+'|OM4 시각 칸: '+m.join(' · ')); await H.tap('OM4-next') },
  O08: () => H.tap(/알림 없이 계속/), O09: () => H.tap(/나중에 할게요/),
  OP5a: async () => { document.querySelector('[data-testid="screen-OP5a"] button.agree.all').click(); await H.sleep(300); await H.tap('OP5a-next') },
  ME: async () => { await H.tap('ME-next') }, OP11: () => H.tap(/나중에 할게요/), OF1: () => H.tap('OF1-next'), O10: () => H.tap('O10-next'),
 }, s => s==='C7'||s==='H1');
 const ok=H.q('C7a-ok'); ok&&ok.click(); await H.sleep(500); H.say('MINA '+H.at()); return H.at() })
