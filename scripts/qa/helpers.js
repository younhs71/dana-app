window.__q = s => document.querySelector('[data-testid="' + s + '"]');
window.__tap = s => { const e = __q(s) || [...document.querySelectorAll('button,a,[role=button],label')].find(b => b.innerText.trim() === s); if (!e) return 'NOT FOUND: ' + s; e.click(); return 'tapped ' + s };
window.__text = () => document.body.innerText.replace(/\n{2,}/g, '\n').slice(0, 3000);
window.__ids = () => [...document.querySelectorAll('[data-testid]')].map(e => e.dataset.testid + (e.disabled ? '(off)' : '')).join(' ');
window.__type = (s, v) => { const e = __q(s); if (!e) return 'NOT FOUND ' + s; const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), 'value').set; set.call(e, v); e.dispatchEvent(new Event('input', { bubbles: true })); return 'typed ' + s };
'ok'
