H.run(async () => { const r=[...document.querySelectorAll('[data-testid=MA8-choice]')].find(x=>/^언제/.test(x.innerText.trim())); r.click(); await H.sleep(1500); const at=H.at(); const t=T(800);
 const mon=H.q('MA5-chip-morning'); const on=mon&&(mon.getAttribute('aria-pressed')==='true'||mon.classList.contains('on')); const nx=H.q(at+'-next');
 H.say('R D-110|'+(at==='MA5'&&on&&nx&&!nx.disabled?'P':'F')+'|약 1개 따로(MA5 아침) → MA8 언제 › → '+at+' 아침 켜짐='+on+' 다음 켜짐='+(nx&&!nx.disabled)+' :: '+t.slice(0,160));
 if(nx&&!nx.disabled){ nx.click(); await H.sleep(1200) } for(let i=0;i<3&&H.at()!=='MA8';i++){ const n=H.q(H.at()+'-next'); n&&n.click(); await H.sleep(1200) }
 H.say('back at '+H.at()+' :: '+T(500)); const sv=H.q('MA8-next'); sv&&sv.click(); await H.sleep(2500); const dn=B(/^다 했어요$/); dn&&dn.click(); await H.sleep(1200); H.say('SAVED at='+H.at()+' '+T(300)); return 'ok' })
