// 앱 결과 만들기: 에뮬레이터가 쓴 <사진>.lines.json(ML Kit 줄)을 앱과 같은 parseEnvelope로 해석해
// <사진>.app.json 을 쓴다. 해석 규칙만 바꿨을 때는 사진을 다시 읽지 않고 이것만 다시 돈다.
//   node --experimental-strip-types scripts/ocr_eval/parse.mts <lines 폴더> <app 폴더> [오늘 YYYY-MM-DD]
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseEnvelope, type OcrLine } from '../../apps/mobile/web/src/data/envelope.ts'
import type { Result } from './common.mts'

const [linesDir, appDir, todayArg] = process.argv.slice(2)
if (!linesDir || !appDir) {
  console.error('쓰는 법: parse.mts <lines 폴더> <app 폴더> [오늘]')
  process.exit(2)
}
const today = todayArg ?? new Date().toISOString().slice(0, 10)
mkdirSync(appDir, { recursive: true })
let n = 0
let failed = 0
for (const f of readdirSync(linesDir).filter((x) => x.endsWith('.lines.json'))) {
  const raw = JSON.parse(readFileSync(join(linesDir, f), 'utf8')) as { file: string; lines?: OcrLine[]; error?: string }
  const file = raw.file ?? f.replace(/\.lines\.json$/, '')
  let out: Result & { error?: string; ms?: number }
  if (raw.error || !raw.lines) {
    failed++
    out = { file, meds: [], received: null, error: raw.error ?? '줄 없음' }
  } else {
    const e = parseEnvelope(raw.lines, today)
    out = {
      file,
      kind: null,
      meds: e.meds.map((m) => ({
        name: m.name,
        dose_amount: m.amount,
        dose_unit: m.unit,
        // 지금 앱은 하루 횟수·일수를 사진 한 장에 하나만 잡는다 → 모든 약에 같은 값
        times_per_day: e.timesPerDay,
        days: e.days,
      })),
      received: e.received,
      hospital_kind: e.hospital ? '병원' : e.pharmacy ? '약국' : null,
    }
  }
  writeFileSync(join(appDir, file + '.app.json'), JSON.stringify(out, null, 1))
  n++
}
console.log(`해석 ${n}장 (읽기 실패 ${failed}장) → ${appDir}`)
