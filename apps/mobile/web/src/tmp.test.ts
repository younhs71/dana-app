import { it } from 'vitest'
import fs from 'node:fs'
import { parseEnvelope } from './data/envelope'
it('x', () => {
  const out: string[] = []
  const d = JSON.parse(fs.readFileSync('/tmp/w/ios.json', 'utf8'))
  for (const k in d) {
    const e = parseEnvelope(d[k], '2026-02-10')
    out.push([k, e.days, e.timesPerDay, '\n' + e.meds.map((m: any) => [m.name, m.amount, m.times, m.days, m.amountUnsure ? '추정' : ''].join(' ')).join('\n')].join(' '))
  }
  fs.writeFileSync('/tmp/w/out.txt', out.join('\n'))
})
