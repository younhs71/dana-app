// 채점: 참조(<사진>.ref.json)와 앱(<사진>.app.json)을 칸별로 비교한다.
//   node --experimental-strip-types scripts/ocr_eval/score.mts <ref 폴더> <app 폴더> <결과 폴더>
// 결과 폴더에 쓰는 것:
//   report.md  — 집계 숫자만(이름 없음). 보고서에 옮겨도 되는 것
//   diffs.csv  — 서로 다른 칸 목록(약 이름이 들어 있음). 데스크탑 밖으로 내보내지 않는다
//   summary.json — 집계 숫자(판끼리 비교용)
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { coreName, normName, normUnit, similarity, type Med, type Result } from './common.mts'

/** 약 짝짓기: 이름이 이만큼 비슷해야 같은 약으로 본다(자모 기준) */
export const MATCH_MIN = 0.6
/** 이름 '근사 일치'(허가 목록 맞추기로 고칠 수 있는 정도) */
export const NEAR_MIN = 0.85

const FIELDS = ['dose_amount', 'dose_unit', 'times_per_day', 'days'] as const
type Field = (typeof FIELDS)[number]

export interface Diff {
  file: string
  field: string
  ref: string
  app: string
  type: string
}

export interface PhotoScore {
  file: string
  group: Record<string, string>
  failed: boolean
  refMeds: number
  appMeds: number
  countOk: boolean
  nameExact: number
  nameCore: number
  nameNear: number
  medFull: number
  matched: number
  extra: number
  fieldOk: Record<Field, number>
  fieldTotal: Record<Field, number>
  receivedOk: boolean | null
  cellsToFix: number
  allOk: boolean
  dict: DictScore | null
  diffs: Diff[]
}

/**
 * 사전 맞추기 채점(참조에 in_dict, 앱에 needs_check 가 있을 때만).
 * 사전에 있는 이름: 확실히 맞춰 바른 이름이 됨(ok) · 확실히 맞췄는데 다른 이름(wrong) · '확인 필요'로 남김(check) · 약을 못 찾음(missing)
 * 사전에 없는 이름: 확실히 맞춰 버림(matched, 위험) · '확인 필요'(check, 바름) · 못 찾음(missing) · '혹시 ○○?' 제안(suggest)
 */
export interface DictScore {
  realTotal: number
  realOk: number
  realWrong: number
  realCheck: number
  realMissing: number
  fakeTotal: number
  fakeMatched: number
  fakeCheck: number
  fakeMissing: number
  fakeSuggest: number
}

const DICT_KEYS = ['realTotal', 'realOk', 'realWrong', 'realCheck', 'realMissing', 'fakeTotal', 'fakeMatched', 'fakeCheck', 'fakeMissing', 'fakeSuggest'] as const

/** 사전 이름이 정답과 같은 품목인가: 이름이 같거나, 함량을 뺀 이름이 같고 한쪽에 함량이 없을 때(함량이 다르면 다른 품목) */
function sameItem(ref: string, app: string): boolean {
  if (normName(ref) === normName(app)) return true
  if (coreName(ref) !== coreName(app)) return false
  return normName(ref) === coreName(ref) || normName(app) === coreName(app)
}

function scoreDict(ref: Med[], app: Med[], pairs: [number, number][]): DictScore | null {
  if (!ref.some((r) => r.in_dict !== undefined) || !app.some((a) => a.needs_check !== undefined)) return null
  const d = Object.fromEntries(DICT_KEYS.map((k) => [k, 0])) as unknown as DictScore
  ref.forEach((r, i) => {
    if (r.in_dict === undefined) return
    const j = pairs.find(([ii]) => ii === i)?.[1]
    const a = j === undefined ? undefined : app[j]
    const sure = !!a && !!a.how && !a.needs_check
    if (r.in_dict) {
      d.realTotal++
      if (!a) d.realMissing++
      else if (!sure) d.realCheck++
      else if (r.name && sameItem(r.name, a.name ?? '')) d.realOk++
      else d.realWrong++
    } else {
      d.fakeTotal++
      if (!a) d.fakeMissing++
      else if (sure) d.fakeMatched++
      else d.fakeCheck++
      if (a?.suggest) d.fakeSuggest++
    }
  })
  return d
}

function pair(ref: Med[], app: Med[]): [number, number][] {
  const cand: [number, number, number][] = []
  ref.forEach((r, i) =>
    app.forEach((a, j) => {
      if (!r.name || !a.name) return
      // 함량까지 같은 짝을 먼저(같은 제품 5mg·20mg가 한 사진에 있으면 함량 뺀 이름만으로는 짝이 엇갈린다)
      const s = Math.max(similarity(normName(r.name), normName(a.name)), 0.99 * similarity(coreName(r.name), coreName(a.name)))
      if (s >= MATCH_MIN) cand.push([s, i, j])
    }),
  )
  cand.sort((x, y) => y[0] - x[0])
  const ri = new Set<number>()
  const aj = new Set<number>()
  const out: [number, number][] = []
  for (const [, i, j] of cand) {
    if (ri.has(i) || aj.has(j)) continue
    ri.add(i)
    aj.add(j)
    out.push([i, j])
  }
  return out
}

function same(f: Field, r: Med, a: Med | undefined): boolean {
  if (!a) return false
  if (f === 'dose_unit') return normUnit(r.dose_unit) === normUnit(a.dose_unit)
  const x = r[f] as number | null
  const y = a[f] as number | null
  return x !== null && y !== null && Math.abs(x - y) < 1e-9
}

const s = (v: unknown) => (v === null || v === undefined ? '(없음)' : String(v))

export function scorePhoto(ref: Result, app: (Result & { error?: string }) | null): PhotoScore {
  const group = {
    kind: ref.kind ?? '미상',
    condition: ref.condition ?? '미상',
    device: ref.device ?? '미상',
    split: ref.split ?? '전체',
  }
  const appMeds = app?.meds ?? []
  const pairs = pair(ref.meds, appMeds)
  const byRef = new Map(pairs.map(([i, j]) => [i, appMeds[j]]))
  const diffs: Diff[] = []
  const fieldOk = { dose_amount: 0, dose_unit: 0, times_per_day: 0, days: 0 }
  const fieldTotal = { dose_amount: 0, dose_unit: 0, times_per_day: 0, days: 0 }
  let nameExact = 0
  let nameCore = 0
  let nameNear = 0
  let medFull = 0
  let cells = 0
  ref.meds.forEach((r, i) => {
    const a = byRef.get(i)
    const tag = `약${i + 1}`
    if (!a) {
      diffs.push({ file: ref.file, field: `${tag}.이름`, ref: s(r.name), app: '(없음)', type: '약 누락' })
      cells += 1
    } else if (r.name) {
      const exact = normName(r.name) === normName(a.name ?? '')
      const core = coreName(r.name) === coreName(a.name ?? '')
      const near = similarity(normName(r.name), normName(a.name ?? '')) >= NEAR_MIN
      if (exact) nameExact++
      if (core) nameCore++
      if (exact || near) nameNear++
      if (!exact) {
        cells += 1
        const type = core ? '함량 틀림·빠짐' : near ? '이름 글자 조금 틀림' : '이름 많이 틀림'
        diffs.push({ file: ref.file, field: `${tag}.이름`, ref: r.name, app: s(a.name), type })
      }
    }
    // 약 하나가 통째로 맞음: 이름(함량까지)과 정답이 있는 칸(1회 양·단위·하루 횟수·일수)이 모두 같음
    if (a && (!r.name || normName(r.name) === normName(a.name ?? '')) && FIELDS.every((f) => r[f] === null || r[f] === undefined || same(f, r, a)))
      medFull++
    for (const f of FIELDS) {
      if (r[f] === null || r[f] === undefined) continue
      fieldTotal[f]++
      if (same(f, r, a)) {
        fieldOk[f]++
        continue
      }
      cells += 1
      if (!a) continue // 약 누락은 위에서 한 줄로
      const missing = a[f] === null || a[f] === undefined
      const label = { dose_amount: '1회 양', dose_unit: '단위', times_per_day: '하루 횟수', days: '일수' }[f]
      diffs.push({ file: ref.file, field: `${tag}.${label}`, ref: s(r[f]), app: s(a[f]), type: `${label} ${missing ? '못 읽음' : '틀림'}` })
    }
  })
  const extra = appMeds.length - pairs.length
  for (const [j, a] of appMeds.entries()) {
    if (pairs.some(([, jj]) => jj === j)) continue
    diffs.push({ file: ref.file, field: '가짜 후보', ref: '(없음)', app: s(a.name), type: '가짜 약 후보' })
  }
  cells += extra
  let receivedOk: boolean | null = null
  if (ref.received) {
    receivedOk = app?.received === ref.received
    if (!receivedOk) {
      cells += 1
      diffs.push({ file: ref.file, field: '조제일', ref: ref.received, app: s(app?.received), type: app?.received ? '조제일 틀림' : '조제일 못 읽음' })
    }
  }
  if (!app || app.error) diffs.unshift({ file: ref.file, field: '사진', ref: '', app: s(app?.error ?? '결과 없음'), type: '읽기 실패' })
  return {
    file: ref.file,
    group,
    failed: !app || !!app.error,
    refMeds: ref.meds.length,
    appMeds: appMeds.length,
    countOk: ref.meds.length === appMeds.length,
    nameExact,
    nameCore,
    nameNear,
    medFull,
    matched: pairs.length,
    extra,
    fieldOk,
    fieldTotal,
    receivedOk,
    cellsToFix: cells,
    allOk: cells === 0,
    dict: scoreDict(ref.meds, appMeds, pairs),
    diffs,
  }
}

export interface Summary {
  photos: number
  failed: number
  refMeds: number
  countOk: number
  nameExact: number
  nameCore: number
  nameNear: number
  medFull: number
  extraPerPhoto: number
  field: Record<Field, number | null>
  received: number | null
  fieldAll: number | null
  allOk: number
  cellsPerPhoto: number
  dict: DictScore | null
}

const pct = (a: number, b: number) => (b === 0 ? null : Math.round((1000 * a) / b) / 10)

export function summarize(ps: PhotoScore[]): Summary {
  const sum = (f: (p: PhotoScore) => number) => ps.reduce((t, p) => t + f(p), 0)
  const refMeds = sum((p) => p.refMeds)
  const field = Object.fromEntries(
    FIELDS.map((f) => [f, pct(sum((p) => p.fieldOk[f]), sum((p) => p.fieldTotal[f]))]),
  ) as Record<Field, number | null>
  const rec = ps.filter((p) => p.receivedOk !== null)
  // 전체 칸 정확도: 이름 + 4칸 + 조제일
  const okAll =
    sum((p) => p.nameExact) + sum((p) => FIELDS.reduce((t, f) => t + p.fieldOk[f], 0)) + rec.filter((p) => p.receivedOk).length
  const totAll = refMeds + sum((p) => FIELDS.reduce((t, f) => t + p.fieldTotal[f], 0)) + rec.length
  return {
    photos: ps.length,
    failed: ps.filter((p) => p.failed).length,
    refMeds,
    countOk: pct(ps.filter((p) => p.countOk).length, ps.length) ?? 0,
    nameExact: pct(sum((p) => p.nameExact), refMeds) ?? 0,
    nameCore: pct(sum((p) => p.nameCore), refMeds) ?? 0,
    nameNear: pct(sum((p) => p.nameNear), refMeds) ?? 0,
    medFull: pct(sum((p) => p.medFull), refMeds) ?? 0,
    extraPerPhoto: ps.length ? Math.round((100 * sum((p) => p.extra)) / ps.length) / 100 : 0,
    field,
    received: pct(rec.filter((p) => p.receivedOk).length, rec.length),
    fieldAll: pct(okAll, totAll),
    allOk: pct(ps.filter((p) => p.allOk).length, ps.length) ?? 0,
    cellsPerPhoto: ps.length ? Math.round((100 * sum((p) => p.cellsToFix)) / ps.length) / 100 : 0,
    dict: ps.some((p) => p.dict)
      ? (Object.fromEntries(DICT_KEYS.map((k) => [k, sum((p) => p.dict?.[k] ?? 0)])) as unknown as DictScore)
      : null,
  }
}

function dictLines(d: DictScore): string[] {
  const p = (a: number, b: number) => `${a} (${v(pct(a, b))}%)`
  return [
    '',
    '## 사전 맞추기',
    '| 정답 이름 | 약 수 | 바르게 맞춤 | 다른 약으로 맞춤(위험) | 확인 필요로 남김 | 약을 못 찾음 |',
    '|---|---:|---:|---:|---:|---:|',
    `| 사전에 있는 이름 | ${d.realTotal} | ${p(d.realOk, d.realTotal)} | ${p(d.realWrong, d.realTotal)} | ${p(d.realCheck, d.realTotal)} | ${p(d.realMissing, d.realTotal)} |`,
    `| 사전에 없는 이름 | ${d.fakeTotal} | - | ${p(d.fakeMatched, d.fakeTotal)} | ${p(d.fakeCheck, d.fakeTotal)} | ${p(d.fakeMissing, d.fakeTotal)} |`,
    '',
    `사전에 없는 이름에 '혹시 ○○?' 제안: ${d.fakeSuggest}건. '바르게 맞춤'은 사전 이름이 정답과 같은 품목(함량까지 같거나 한쪽에 함량이 없음). 함량이 다르면 '다른 약'.`,
  ]
}

const v = (x: number | null) => (x === null ? '-' : String(x))

function row(name: string, m: Summary): string {
  return `| ${name} | ${m.photos} | ${m.refMeds} | ${m.countOk} | ${m.nameExact} | ${m.nameNear} | ${m.medFull} | ${v(m.field.dose_amount)} | ${v(m.field.dose_unit)} | ${v(m.field.times_per_day)} | ${v(m.field.days)} | ${v(m.received)} | ${v(m.fieldAll)} | ${m.allOk} | ${m.cellsPerPhoto} | ${m.extraPerPhoto} |`
}

export function report(ps: PhotoScore[]): string {
  const head =
    '| 묶음 | 사진 | 약(정답) | 약 개수 일치% | 이름 일치% | 이름 근사% | 약 완전 일치% | 1회 양% | 단위% | 하루 횟수% | 일수% | 조제일% | 전체 칸% | 사진 전부 맞음% | 사진당 고칠 칸 | 사진당 가짜 후보 |\n|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|'
  const lines = ['## 전체', head, row('전체', summarize(ps))]
  for (const key of ['kind', 'split', 'condition', 'device']) {
    const groups = [...new Set(ps.map((p) => p.group[key]))].sort()
    if (groups.length < 2) continue
    lines.push('', `## ${{ kind: '종류', split: '묶음 구분', condition: '사진 상태', device: '기종' }[key]}별`, head)
    for (const g of groups) lines.push(row(g, summarize(ps.filter((p) => p.group[key] === g))))
  }
  const all = summarize(ps)
  if (all.dict) lines.push(...dictLines(all.dict))
  const types = new Map<string, number>()
  for (const p of ps) for (const d of p.diffs) types.set(d.type, (types.get(d.type) ?? 0) + 1)
  lines.push('', '## 틀린 유형(건수 많은 순)', '| 유형 | 건수 |', '|---|---:|')
  for (const [t, n] of [...types].sort((a, b) => b[1] - a[1])) lines.push(`| ${t} | ${n} |`)
  lines.push(
    '',
    `이름 일치: 공백·괄호·단위 표기를 맞춘 뒤 함량까지 같음. 이름 근사: 자모 편집거리 비율 ${NEAR_MIN} 이상(허가 목록 맞추기로 고칠 수 있는 정도).`,
    '약 완전 일치: 이름(함량까지)과 정답이 있는 칸(1회 양·단위·하루 횟수·일수)이 모두 같은 약의 비율.',
    '칸 정확도의 분모는 정답 칸 전체(약을 못 찾으면 그 약의 칸은 모두 틀림). 사진당 고칠 칸 = 사용자가 고치거나 넣거나 지워야 할 칸 수.',
  )
  return lines.join('\n') + '\n'
}

const csv = (x: string) => (/[",\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x)

function main() {
  const [refDir, appDir, outDir] = process.argv.slice(2)
  if (!refDir || !appDir || !outDir) {
    console.error('쓰는 법: score.mts <ref 폴더> <app 폴더> <결과 폴더>')
    process.exit(2)
  }
  const ps: PhotoScore[] = []
  for (const f of readdirSync(refDir).filter((x) => x.endsWith('.ref.json')).sort()) {
    const ref = JSON.parse(readFileSync(join(refDir, f), 'utf8')) as Result
    const ap = join(appDir, ref.file + '.app.json')
    const app = existsSync(ap) ? (JSON.parse(readFileSync(ap, 'utf8')) as Result & { error?: string }) : null
    ps.push(scorePhoto(ref, app))
  }
  mkdirSync(outDir, { recursive: true })
  writeFileSync(join(outDir, 'report.md'), report(ps))
  writeFileSync(join(outDir, 'summary.json'), JSON.stringify(summarize(ps), null, 1))
  const rows = ['file,field,ref,app,type', ...ps.flatMap((p) => p.diffs.map((d) => [d.file, d.field, d.ref, d.app, d.type].map(csv).join(',')))]
  writeFileSync(join(outDir, 'diffs.csv'), '﻿' + rows.join('\n') + '\n')
  const m = summarize(ps)
  const dd = m.dict ? ` · 사전 바르게 ${v(pct(m.dict.realOk, m.dict.realTotal))}% · 없는 이름 맞춰 버림 ${m.dict.fakeMatched}건` : ''
  console.log(`사진 ${m.photos}장 · 전체 칸 ${v(m.fieldAll)}% · 이름 ${m.nameExact}%${dd} · 사진당 고칠 칸 ${m.cellsPerPhoto} → ${outDir}`)
}

if (process.argv[1]?.endsWith('score.mts')) main()
