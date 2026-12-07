import type { Candidate, Envelope } from './envelope'
import { core, editRatio, key } from './drugDict'

/**
 * 기기 안 Gemini Nano 답(JSON 글) → 앱 해석 결과 모양. 깨진 답·빈 값은 비워 둔다(지어내지 않음)
 * (scripts/ocr_eval/parse.mts --nano·--mix도 이것을 쓴다)
 */
export function fromNano(text: string | null | undefined): Envelope {
  const empty: Envelope = { meds: [], received: null, days: null, timesPerDay: null, hospital: null, pharmacy: null }
  const t = (text ?? '').replace(/```(?:json)?/g, '')
  const s = t.indexOf('{')
  const e = t.lastIndexOf('}')
  if (s < 0 || e <= s) return empty
  let j: { received?: unknown; meds?: unknown }
  try {
    j = JSON.parse(t.slice(s, e + 1))
  } catch {
    return empty
  }
  const n = (v: unknown) =>
    typeof v === 'number' && isFinite(v)
      ? v
      : typeof v === 'string' && v.trim() !== '' && isFinite(Number(v))
        ? Number(v)
        : null
  const meds: Candidate[] = (Array.isArray(j.meds) ? j.meds : [])
    .filter(
      (m): m is Record<string, unknown> =>
        !!m && typeof m === 'object' && typeof m.name === 'string' && !!(m.name as string).trim(),
    )
    .map((m) => ({
      name: String(m.name).trim(),
      amount: n(m.amount) ?? 1,
      unit: typeof m.unit === 'string' && m.unit ? m.unit : '정',
      times: n(m.times),
      days: n(m.days),
    }))
  const r = typeof j.received === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(j.received) ? j.received : null
  return { ...empty, meds, received: r }
}

/**
 * 약 목록은 Nano(n), 칸 값은 규칙(r). Nano 약마다 이름이 가장 비슷한 규칙 약(유사도 0.6 이상)의
 * 1회 양·단위·횟수·일수를 쓰고, 규칙에 없는 칸만 Nano 값으로 채운다. 짝이 없는 규칙 약은 버린다.
 * (OCR 검증 v0.7: 실물 15장 규칙 73.5% · Nano 66.4% · 조합 79.5%)
 */
export function mixNano(r: Envelope, n: Envelope): Envelope {
  if (n.meds.length === 0) return r
  const sim = (a: string, b: string) => editRatio(core(key(a)), core(key(b)))
  const pairs: { i: number; j: number; s: number }[] = []
  n.meds.forEach((a, i) =>
    r.meds.forEach((b, j) => {
      const s = sim(a.name, b.name)
      if (s >= 0.6) pairs.push({ i, j, s })
    }),
  )
  pairs.sort((x, y) => y.s - x.s)
  const ni = new Map<number, number>()
  const used = new Set<number>()
  for (const p of pairs) {
    if (ni.has(p.i) || used.has(p.j)) continue
    ni.set(p.i, p.j)
    used.add(p.j)
  }
  const meds = n.meds.map((a, i) => {
    const j = ni.get(i)
    if (j === undefined) return a
    const b = r.meds[j]
    return { ...b, times: b.times ?? a.times, days: b.days ?? a.days }
  })
  return { ...r, meds, received: r.received ?? n.received }
}
