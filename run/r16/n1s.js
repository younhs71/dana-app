H.run(async () => { const vis=re=>[...document.querySelectorAll('button')].filter(b=>b.getClientRects().length).find(b=>re.test(b.innerText.trim())); const choice=async(tid,re)=>{ const e=[...document.querySelectorAll('[data-testid="'+tid+'"]')].find(x=>re.test(x.innerText)); e&&e.click(); await H.sleep(300) };
 const msg=()=>{const t=(H.q('screen-OP5a')||document.body).innerText.replace(/\n+/g,' / '); return (t.match(/[^/]*저장하지 못했어요[^/]*(\/[^/]*\))?/)||['안내 없음'])[0]};
 await H.walk({ O00: () => H.tap('O00-next'), O01: () => H.tap('O01-next'), O02: async () => { const sk=vis(/건너뛰기/); sk?sk.click():await H.tap('O02-next'); await H.sleep(500) },
  O03: async () => { await H.tap('O03-patient'); await H.tap('O03-next') },
  OP1: async () => { await H.fill('OP1-name','Dad'); await H.tap('OP1-next') }, OP2: () => H.tap('OP2-next'),
  OP4: async () => { const a=document.querySelector('[data-testid="screen-OP4"] button.agree'); a&&a.click(); await H.sleep(200); await H.tap('OP4-next') },
  OP5: async () => { H.q('OP5-share')&&H.q('OP5-share').click(); await H.sleep(200); await H.tap('OP5-next') },
  OP7: async () => { const c=H.q('OP7-condition'); if(c){ setv(c,'테스트'); await H.sleep(500); const ad=vis(/^더하기$/); ad&&ad.click(); await H.sleep(500) } await H.tap('OP7-next') }, OP8: () => H.tap('OP8-next'), OP9: () => H.tap('OP9-next'),
  OM1: async () => { await choice('OM1-choice',/직접 적기/) },
  OM3: async () => { await H.fill('OM3-more','Meca'); const a=vis(/약 더 넣기/); a&&a.click(); await H.sleep(400); await H.tap('OM3-next') },
  OM4: () => H.tap('OM4-next'), O08: () => H.tap(/알림 없이 계속/), O09: () => H.tap(/나중에 할게요/),
 }, s => s==='OP5a');
 H.say('AT '+H.at()+' '+T(300).slice(0,120));
 document.querySelector('[data-testid="screen-OP5a"] button.agree.all').click(); await H.sleep(300);
 window.__danaFailWrite('person',1); await H.tap('OP5a-next'); await H.sleep(4000); const m1=msg(); H.say('R UT-OP5a-17|'+(/저장하지 못했어요\. 다시 눌러 주세요/.test(m1)&&/병 이름 저장/.test(m1)?'P':'F')+'|__danaFailWrite(person,1) → 동의하고 연결하기 → '+H.at()+' "'+m1+'"');
 window.__danaFailWrite('dose_schedule',1); await H.tap('OP5a-next'); await H.sleep(4000); const m2=msg(); H.say('R X-SCHED|'+(/저장하지 못했어요\. 다시 눌러 주세요/.test(m2)&&/일정 저장|약 저장/.test(m2)?'P':'F')+'|이어서 __danaFailWrite(medication,1) → 다시 누름 → '+H.at()+' "'+m2+'"');
 await H.tap('OP5a-next'); await H.sleep(4000); H.say('THIRD at='+H.at()+' '+T(300).slice(0,150)); return 'ok' })
