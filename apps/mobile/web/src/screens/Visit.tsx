import { useState } from 'react'
import { nameOf, useApp, useRows } from '../app/context'
import { addDays, hhmm, monthDay } from '../app/time'
import { shortDay, writeLine } from '../data/recordLines'
import type { Row } from '../bridge/core'
import { newId, todayIso } from '../data/store'
import { remindOf } from '../data/scenarioRun'
import { partialText, sheetText, summarize, topText } from '../data/visitSheet'
import { useDoses } from './Dose'
import { SheetGlance } from './History'
import { Badge, Chips, ICONS, PEN, Screen, Sheet } from '../ui/kit'
import { TimeSheet } from '../ui/TimeSheet'
import { ampmLabel } from '../app/timePick'
import { useLeaveGuard } from '../ui/leave'
import { now as nowMs, nowDate } from '../app/clock'
import { shareText } from '../data/shareText'

const DAY = ['일', '월', '화', '수', '목', '금', '토']

/** '12월 11일 (금) 10:30' */
export function visitWhen(iso: string): string {
  const d = new Date(iso)
  const md = `${d.getMonth() + 1}월 ${d.getDate()}일 (${DAY[d.getDay()]})`
  return `${md} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`
}

const localDate = (iso: string) => {
  const d = new Date(iso)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function useVisits() {
  const app = useApp()
  const all = useRows('visit', { person_id: app.person }, 'starts_at').filter((v) => !v.deleted_at)
  const now = nowMs()
  const upcoming = all.filter((v) => new Date(String(v.starts_at)).getTime() >= now - 3 * 3600_000)
  const next = upcoming[0]
  const past = all.filter((v) => new Date(String(v.starts_at)).getTime() < now - 3 * 3600_000).reverse()
  return { all, next, later: upcoming.slice(1), past }
}

/** X2 진료 */
export function VisitHome(props: {
  onBack: () => void
  edit: (visitId: string | null, memo?: boolean) => void
  sheet: (visitId: string | null) => void
}) {
  const app = useApp()
  const { next, later, past } = useVisits()
  return (
    <Screen
      id="X2"
      title={
        app.person !== app.me
          ? `진료 · ${nameOf(app.persons, app.person)}`
          : app.persons.length > 1
            ? '진료 · 나'
            : '진료'
      }
      onBack={props.onBack}
    >
      {next ? (
        <div className="card">
          <p className="sub">다음 진료</p>
          <strong style={{ fontSize: '1.4em' }}>{visitWhen(String(next.starts_at))}</strong>
          {next.hospital ? <p className="sub">{String(next.hospital)}</p> : null}
          <div className="row" style={{ gap: 8, marginTop: 12 }}>
            <button className="btn primary grow" onClick={() => props.sheet(String(next.id))}>
              보여 줄 한 장
            </button>
            <button className="btn" onClick={() => props.edit(String(next.id))}>
              일정 고치기
            </button>
          </div>
        </div>
      ) : (
        <div className="card">
          <div className="row">
            <Badge d={ICONS.calendar} small />
            <span className="grow">
              <strong>다음 진료가 아직 없어요</strong>
              <small className="sub" style={{ display: 'block' }}>
                진료 날을 넣으면 그날까지의 기록을 한 장으로 모아요
              </small>
            </span>
          </div>
          <button className="btn primary" onClick={() => props.sheet(null)}>
            보여 줄 한 장 지금 보기
          </button>
        </div>
      )}
      {/* D-094: 다가올 진료가 둘 이상이면 뒤 진료도 모두 — 눌러서 고치기 · 지우기(X8) */}
      {later.length > 0 && (
        <>
          <p className="section">그 뒤 진료</p>
          {later.map((v) => (
            <button
              key={String(v.id)}
              className="choice"
              data-testid={`X2-up-${String(v.id)}`}
              onClick={() => props.edit(String(v.id))}
            >
              {visitWhen(String(v.starts_at))}
              <small>{v.hospital ? `${String(v.hospital)} · ` : ''}일정 고치기 · 지우기</small>
            </button>
          ))}
        </>
      )}
      {past[0] && (
        <>
          <button className="choice" onClick={() => props.sheet(String(past[0].id))}>
            지난 한 장<small>{monthDay(localDate(String(past[0].starts_at)))} 진료 때</small>
          </button>
          <button className="choice" onClick={() => props.edit(String(past[0].id), true)}>
            진료 뒤 메모
            <small>{past[0].memo ? String(past[0].memo).slice(0, 24) : '의사가 말한 것 적기'}</small>
          </button>
        </>
      )}
      <button className="choice" onClick={() => props.edit(null)}>
        + 진료 일정 더하기
      </button>
    </Screen>
  )
}

/** X8 진료 일정(날짜·시각·병원·진료 뒤 메모). 알림은 일주일 전 카드(시나리오) */
export function VisitEdit(props: { visitId: string | null; memo?: boolean; onDone: () => void }) {
  const app = useApp()
  const rows = useRows('visit', props.visitId ? { id: props.visitId } : null)
  const v: Row | undefined = rows[0]
  const [date, setDate] = useState<string | null>(null)
  const [time, setTime] = useState<string | null>(null)
  // TP1 시각 고르기(G-C2)
  const [pickTime, setPickTime] = useState(false)
  const [hospital, setHospital] = useState<string | null>(null)
  const [memo, setMemo] = useState<string | null>(null)
  const [remind, setRemind] = useState<string[] | null>(null)
  const { tryLeave, guard } = useLeaveGuard(
    date !== null || time !== null || hospital !== null || memo !== null || remind !== null,
  )
  const leave = () => tryLeave(props.onDone)
  const [askRemove, setAskRemove] = useState(false)
  if (props.visitId && !v)
    return (
      <Screen id="X8" title="진료 일정" onBack={props.onDone}>
        {null}
      </Screen>
    )
  const d0 = v ? localDate(String(v.starts_at)) : addDays(todayIso(), 7)
  const t0 = v ? new Date(String(v.starts_at)).toTimeString().slice(0, 5) : '10:00'
  const dd = date ?? d0
  const tt = time ?? t0
  const rr = remind ?? remindOf(v?.remind) ?? ['week']

  // D-024 날짜·시각을 비우면 저장하지 않고 안내(예전엔 아무 반응 없음)
  const when = dd && tt ? new Date(`${dd}T${tt}:00`) : null
  const bad = !when || Number.isNaN(when.getTime())
  async function save() {
    if (bad) return
    await app.store.write('visit', {
      ...(v ? { id: v.id, version: v.version } : { id: newId(), person_id: app.person }),
      starts_at: when!.toISOString(),
      hospital: (hospital ?? String(v?.hospital ?? '')).trim() || null,
      memo: (memo ?? String(v?.memo ?? '')).trim() || null,
      remind: rr,
    })
    // 명세 v4.28 #10: '12/27 10:00 진료 일정 적음'(날짜 · 시각을 바꾸면 '고침')
    if (!v || dd !== d0 || tt !== t0)
      await writeLine(app.store, {
        person: app.person,
        me: app.me,
        kind: 'visit',
        vals: { what: `${shortDay(dd)} ${hhmm(tt)}`, after: v ? '고침' : '적음' },
      })
    app.bump()
    props.onDone()
  }
  async function remove() {
    await app.store.write('visit', { id: v!.id, version: v!.version }, { delete: true })
    await writeLine(app.store, {
      person: app.person,
      me: app.me,
      kind: 'visit',
      vals: { what: `${shortDay(d0)} ${hhmm(t0)}`, after: '지움' },
    })
    app.bump()
    props.onDone()
  }
  return (
    <Screen
      id="X8"
      title="진료 일정"
      onBack={leave}
      footer={
        <div className="pair-foot">
          {v && (
            <button className="btn l warn-text" data-testid="X8-remove" onClick={() => setAskRemove(true)}>
              지우기
            </button>
          )}
          <button className="btn l primary" disabled={bad} onClick={save}>
            저장
          </button>
        </div>
      }
    >
      {pickTime && (
        <TimeSheet
          title="진료는 몇 시예요?"
          value={tt || '10:00'}
          onClose={() => setPickTime(false)}
          onPick={(t) => {
            setTime(t)
            setPickTime(false)
          }}
        />
      )}
      {guard}
      <div className="x8-group">
        <span className="label">날짜 · 시각</span>
        <div className="x8-pair">
          <label className="field pick">
            {dd ? `${monthDay(dd)} (${DAY[new Date(`${dd}T00:00`).getDay()]})` : '날짜 고르기'}
            <input type="date" aria-label="날짜" value={dd} onChange={(e) => setDate(e.target.value)} />
          </label>
          {/* 와이어프레임 B4 v4.7 X8: '오전 10:30' + 연필 → TP1 시각 고르기 */}
          <button
            className={tt ? 'field filled pick' : 'field pick'}
            data-testid="X8-time"
            onClick={() => setPickTime(true)}
          >
            <span className="grow">{tt ? ampmLabel(tt) : '시각 고르기'}</span>
            {PEN}
          </button>
        </div>
      </div>
      <div className="x8-group">
        <span className="label">병원 · 진료과</span>
        <input
          className="field"
          aria-label="병원"
          maxLength={40}
          value={hospital ?? String(v?.hospital ?? '')}
          onChange={(e) => setHospital(e.target.value)}
        />
      </div>
      <div className="x8-group">
        <span className="label">알림</span>
        <Chips
          options={[
            { value: 'week', label: '일주일 전' },
            { value: 'day', label: '하루 전' },
            { value: 'morning', label: '당일 아침' },
          ]}
          value={rr}
          onChange={(k) => setRemind(rr.includes(k) ? rr.filter((x) => x !== k) : [...rr, k])}
          className="fill"
        />
        {rr.includes('week') && (
          <small className="field-hint">일주일 전에 여남이가 '한 장을 미리 볼까요?' 카드를 보내요</small>
        )}
      </div>
      <div className="x8-group">
        <span className="label">진료 뒤 메모</span>
        <textarea
          className="field memo"
          aria-label="진료 뒤 메모"
          rows={3}
          maxLength={500}
          placeholder="의사가 말한 것"
          autoFocus={props.memo}
          value={memo ?? String(v?.memo ?? '')}
          onChange={(e) => setMemo(e.target.value)}
        />
      </div>
      {bad && <p className="notice">날짜와 시각을 골라 주세요</p>}
      {/* I-040 지우기 전에 한 번 묻기(메모도 같이 지워짐) */}
      {askRemove && (
        <Sheet title="이 진료 일정을 지울까요?" onClose={() => setAskRemove(false)}>
          <p className="sub">진료 뒤 메모도 같이 지워져요.</p>
          <button className="btn primary" data-testid="X8-remove-yes" onClick={remove}>
            지울게요
          </button>
          <button className="btn text" onClick={() => setAskRemove(false)}>
            그대로 둘게요
          </button>
        </Sheet>
      )}
    </Screen>
  )
}

const CHANGE_WORD: Record<string, string> = {
  start: '먹기 시작',
  end: '그만 먹음',
  dose: '양 바뀜',
  new_bundle: '새 묶음',
  time: '시각 바뀜',
}

/** X9 보여 줄 한 장: 지난 진료 다음 날 ~ 이번 진료(또는 오늘). 아픈 곳 먼저 · 약 · 적은 이 */
export function VisitSheet(props: { visitId: string | null; onBack: () => void }) {
  const app = useApp()
  const person = app.person!
  const { all } = useVisits()
  const visit = all.find((v) => v.id === props.visitId)
  const before = all.filter((v) => !visit || String(v.starts_at) < String(visit.starts_at))
  const prev = visit ? before[before.length - 1] : all.filter((v) => new Date(String(v.starts_at)) < nowDate()).pop()
  // 견줄 '지난번 진료 사이': 지난 진료의 앞 진료가 있을 때만
  const prev2 = prev ? all.filter((v) => String(v.starts_at) < String(prev.starts_at)).pop() : undefined
  const to = visit
    ? localDate(String(visit.starts_at)) < todayIso()
      ? localDate(String(visit.starts_at))
      : todayIso()
    : todayIso()
  const from = prev ? addDays(localDate(String(prev.starts_at)), 1) : addDays(to, -29)
  const prevMemo = prev?.memo ? String(prev.memo).trim() : ''
  const records = useRows('symptom_record', { person_id: person }, 'local_date desc', 1000)
  const noSymptom = useRows('no_symptom_day', { person_id: person }, 'local_date desc', 400)
  const occurrences = useRows('dose_occurrence', { person_id: person }, 'local_date desc', 1000)
  const bundles = useRows('med_bundle', { person_id: person })
  const exceptions = useRows('dose_exception', { person_id: person }, undefined, 1000)
  const medications = useRows('medication', { person_id: person })
  // M10 알림 쉰 기간(기간과 겹치는 것만)
  const pauses = useRows('med_pause', { person_id: person }).filter(
    (p) => !p.deleted_at && String(p.starts_date) <= to && String(p.ends_date) >= from,
  )
  const changes = useRows('med_change', { person_id: person }, 'on_date', 200).filter(
    (c) => String(c.on_date) >= from && String(c.on_date) <= to,
  )
  // D-083: '이어서' 넣은 묶음은 넣은 날이 아니라 먹기 시작하는 날(일정 시작)로
  const schedules = useRows('dose_schedule', { person_id: person })
  const startOf = (bundleId: unknown) =>
    schedules
      .filter((x) => x.bundle_id === bundleId && !x.deleted_at && x.starts_date)
      .map((x) => String(x.starts_date))
      .sort()[0]
  const changeLines: { key: string; name: string; on: string; kind: string; n: number }[] = []
  for (const c of changes) {
    const begins = c.kind === 'start' ? startOf(c.bundle_id) : undefined
    const on = begins && begins > String(c.on_date) ? begins : String(c.on_date)
    if (on > to) continue
    const key = `${String(c.bundle_id)}|${on}|${String(c.kind)}`
    const hit = changeLines.find((l) => l.key === key)
    if (hit) hit.n += c.medication_id ? 1 : 0
    else
      changeLines.push({
        key,
        name: String(bundles.find((b) => b.id === c.bundle_id)?.name ?? '약'),
        on,
        kind: String(c.kind),
        n: 1,
      })
  }
  const saved = useRows('visit_sheet', props.visitId ? { visit_id: props.visitId } : null)[0]
  const [full, setFull] = useState(false)
  const [helpful, setHelpful] = useState<boolean | null>(null)
  // D-034: 오늘이 기간 안이면 오늘 회차(아직 기록 줄이 없는 저녁 약 등)도 '오늘 남음'으로
  const todayDoses = useDoses()
  const today = to === todayIso() ? todayDoses.map((d) => ({ ...d, date: to })) : []
  const s = summarize({ today, records, noSymptom, occurrences, bundles, person, exceptions, medications }, from, to)
  // OP7·OP8 병 이름 · 진단받은 해(진료 한 장 맨 위)
  const who = person === app.me ? '' : ` · ${nameOf(app.persons, person)}`
  const conds = conditionsOf(app.persons.find((p) => p.id === person)?.conditions)
  const answered = helpful ?? (saved?.helpful as boolean | null | undefined) ?? null

  async function rate(yes: boolean) {
    setHelpful(yes)
    await app.store.write('visit_sheet', {
      ...(saved
        ? { id: saved.id, version: saved.version }
        : { id: newId(), person_id: person, visit_id: props.visitId, place_ids: '[]' }),
      from_date: from,
      to_date: to,
      helpful: yes,
    })
    app.bump()
  }
  async function share() {
    const head = conds.map((c) => `${c.name}${c.year ? `(${c.year}년 진단)` : ''}`).join(' · ')
    const memo = prevMemo
      ? `[지난 진료(${monthDay(localDate(String(prev!.starts_at)))}) 때 들은 말]\n${prevMemo}\n\n`
      : ''
    const text = (head ? `${head}\n` : '') + memo + sheetText(s, monthDay)
    await shareText(text)
  }

  const body = (
    <div className={full ? 'sheet-full' : ''} style={full ? { fontSize: '1.25em' } : undefined}>
      <p className="sub">
        {monthDay(from)} ~ {monthDay(to)}
      </p>
      {conds.length > 0 && <p>{conds.map((c) => `${c.name}${c.year ? `(${c.year}년 진단)` : ''}`).join(' · ')}</p>}
      {prevMemo && (
        // D-092(FR-VIS-006): 지난 진료 때 들은 말을 다음 진료 한 장에. 긴 메모도 줄을 바꿔 가로로 넘치지 않게
        <div className="card" data-testid="X9-prev-memo">
          <strong>지난 진료({monthDay(localDate(String(prev!.starts_at)))}) 때 들은 말</strong>
          <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', margin: '6px 0 0' }}>{prevMemo}</p>
        </div>
      )}
      <SheetGlance
        person={person}
        range={{ from, to }}
        prev={prev && prev2 ? { from: addDays(localDate(String(prev2.starts_at)), 1), to: addDays(from, -1) } : null}
      />
      <h3>아픈 곳</h3>
      {s.places.length === 0 && <p className="sub">기록이 없어요</p>}
      {s.places.map((p) => (
        <div key={p.placeId} className="row card">
          <strong className="grow">{p.name}</strong>
          <span>
            {p.days}일 · {p.times}번 · 가장 셀 때 {topText(p)}
          </span>
        </div>
      ))}
      {s.noSymptomDays > 0 && <p className="sub">아픈 곳 없었던 날 {s.noSymptomDays}일</p>}
      <h3>약</h3>
      {s.meds.length === 0 && <p className="sub">기록이 없어요</p>}
      {s.meds.map((m) => (
        // 갭분석 t1528: 묶음 이름은 한 줄(넘치면 …), 숫자는 아래 줄 — '오늘 남음'이 붙어도 이름이 세로로 꺾이지 않게
        <div key={m.bundleId} className="card" data-testid="X9-med">
          <strong className="one-line" title={m.name}>
            {m.name}
          </strong>
          <div className="sub">
            먹음 {m.taken}
            {partialText(m)} · 안 먹음 {m.notTaken} · 기록 없음 {m.none}
            {m.later > 0 && ` · 오늘 남음 ${m.later}`}
          </div>
        </div>
      ))}
      {changeLines.map((c) => (
        // I-033: 약이 바뀐 날(시작 · 끝 · 양 · 시각)도 한 장에. I-041: 같은 묶음 · 같은 날 · 같은 일은 한 줄(n가지)
        <p key={c.key} className="sub" data-testid="X9-change">
          약 바뀜: {c.name} · {monthDay(c.on)} {CHANGE_WORD[c.kind] ?? '바뀜'}
          {c.n > 1 ? ` · ${c.n}가지` : ''}
        </p>
      ))}
      {pauses.map((p) => (
        <p key={p.id} className="sub">
          알림 쉼: {p.bundle_id ? String(bundles.find((b) => b.id === p.bundle_id)?.name ?? '약') : '모든 약'} ·{' '}
          {monthDay(String(p.starts_date))}~{monthDay(String(p.ends_date))}
          {p.reason ? ` · ${String(p.reason)}` : ''}
        </p>
      ))}
      <p className="sub">
        적은 이: 직접 {s.writers.self} · 보호자 {s.writers.guardian}
      </p>
    </div>
  )

  if (full)
    return (
      <Screen id="X9" title={`보여 줄 한 장${who}`} onBack={() => setFull(false)}>
        {body}
      </Screen>
    )
  return (
    <Screen id="X9" title={`보여 줄 한 장${who}`} onBack={props.onBack}>
      {body}
      <div className="row" style={{ gap: 8, marginTop: 12 }}>
        <button className="btn grow" onClick={() => setFull(true)}>
          전체 화면으로
        </button>
        <button className="btn grow" onClick={share}>
          PDF · 공유
        </button>
      </div>
      <div className="card" style={{ marginTop: 12 }}>
        {answered === null ? (
          <div className="row" style={{ gap: 8 }}>
            <span className="grow">진료 때 도움 됐나요?</span>
            <button className="btn small" onClick={() => rate(true)}>
              네
            </button>
            <button className="btn small" onClick={() => rate(false)}>
              아니요
            </button>
          </div>
        ) : (
          <span className="sub">알려 주셔서 고마워요</span>
        )}
      </div>
    </Screen>
  )
}

export function conditionsOf(raw: unknown): { name: string; year: number | null }[] {
  try {
    const v = JSON.parse(String(raw ?? '[]')) as { name: string; year: number | null }[]
    return Array.isArray(v) ? v.filter((c) => c && typeof c.name === 'string') : []
  } catch {
    return []
  }
}
