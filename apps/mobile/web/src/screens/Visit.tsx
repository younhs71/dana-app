import { isIosShell } from '../ui/ios'
import { useEffect, useRef, useState } from 'react'
import { nameOf, useApp, useRows, useWriterName } from '../app/context'
import { josa } from '../app/josa'
import { addDays, hhmm, monthDay } from '../app/time'
import { shortDay, writeLine } from '../data/recordLines'
import { partsOf } from '../data/twins'
import type { Row } from '../bridge/core'
import { newId, todayIso } from '../data/store'
import { remindOf } from '../data/scenarioRun'
import { isWord3, partialText, sheetText, summarize, topText } from '../data/visitSheet'
import { pauseName } from '../data/pauses'
import { useDoses } from './Dose'
import { usePauses } from './Pause'
import { SheetGlance, useDayDoses } from './History'
import {
  before as rangeBefore,
  bundleSum,
  daysIn,
  doseSum,
  glance,
  recsIn,
  sevText,
  WHEN,
  whenOf,
} from '../data/history'
import { Badge, Chips, ICONS, PEN, Screen, Sheet } from '../ui/kit'
import { SheetItemCards, useSheetParts } from './SheetItems'
import { TimeSheet } from '../ui/TimeSheet'
import { ampmLabel } from '../app/timePick'
import { useLeaveGuard } from '../ui/leave'
import { now as nowMs, nowDate } from '../app/clock'
import { shareText } from '../data/shareText'
import { elementPdf, sharePdf, toBase64 } from '../data/pdf'
import { appFeatures } from '../data/localPrefs'
import { DanaCore } from '../bridge/core'
import { LineIcon } from '../ui/icons'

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
          {/* 버튼은 켜 둔다(희성님 12/27) — 빈칸 이유는 칸 아래 안내 글이 늘 말해 줌 */}
          <button className="btn l primary" data-off={bad || undefined} onClick={save}>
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
          <small className="field-hint">
            <LineIcon name="bell" />
            일주일 전에 미리 알려 드려요
          </small>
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

/**
 * X9 보여 줄 한 장(B4 v4.93 · 명세 v4.88): 지난 진료 다음 날 ~ 이번 진료(또는 오늘).
 * 누구 · 기간 → 한눈에 → ① 아픈 곳 → ② 약 → ③ 눈여겨볼 기록 → ④ 의사에게 물어볼 것 → 적은 이 → 숫자 읽는 법
 * → 전체 화면 · PDF → 도움 됐나요.
 * visitId: 없으면(undefined) 다음 진료의 한 장(지난 기록 · 대화방에서 열 때), null이면 진료 없이 지금까지
 */
export function VisitSheet(props: { visitId?: string | null; onBack: () => void }) {
  const app = useApp()
  const person = app.person!
  const { all, next } = useVisits()
  const visitId = props.visitId === undefined ? (next?.id ?? null) : props.visitId
  const visit = all.find((v) => v.id === visitId)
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
  const prnDoses = useRows('prn_dose', { person_id: person }, 'taken_at', 1000)
  const writerName = useWriterName(person)
  // M10 알림 쉰 기간(기간과 겹치는 것만)
  const pauses = usePauses(person).filter(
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
  // 견줄 기간: 지난번 진료 사이(지난 진료의 앞 진료가 있을 때), 없으면 같은 길이의 바로 앞 기간. 그 기간에 적은 것이 없으면 견주지 않음
  const range = { from, to }
  const cmpWant = prev2
    ? { from: addDays(localDate(String(prev2.starts_at)), 1), to: addDays(from, -1) }
    : rangeBefore(range)
  const cmpRecs = recsIn(records, cmpWant)
  const cmp =
    cmpRecs.length > 0 ||
    noSymptom.some((n) => !n.deleted_at && String(n.local_date) >= cmpWant.from && String(n.local_date) <= cmpWant.to)
      ? cmpWant
      : null
  const cmpName = prev2 ? '지난번 진료 사이' : `앞 ${daysIn(range)}일`
  // 약 묶음 줄: 지난 기록과 같은 계산(시각이 지난 회차 전부가 분모, 12/20 결정) — 기록 줄이 없는 지난 회차도 '기록 없음'
  const dayDoses = useDayDoses(person, range)
  const planned = bundleSum(dayDoses ?? [], range)
  const sum = dayDoses && doseSum(dayDoses, range)
  // 기록 없는 회차를 때마다('점심 3 · 저녁 1')
  const missAt = new Map<string, number>()
  for (const x of (dayDoses ?? []).flatMap((d) => d.missing)) missAt.set(x.name, (missAt.get(x.name) ?? 0) + 1)
  const missText = [...missAt].map(([n, c]) => `${n} ${c}`).join(' · ')
  const noneOf = (m: { bundleId: string; none: number }) => Math.max(m.none, planned[m.bundleId]?.none ?? 0)
  // 이번 달 복용(12/25 결정): 이번 기간과 따로, 그 달 1일부터 한 장의 끝 날까지. 계산은 한눈에와 같음
  const month = { from: `${to.slice(0, 7)}-01`, to }
  const monthDays = useDayDoses(person, month)
  const monthDose = monthDays ? doseSum(monthDays, month) : null
  const monthName = to.slice(0, 7) === todayIso().slice(0, 7) ? '이번 달' : `${Number(to.slice(5, 7))}월`
  const saved = useRows('visit_sheet', visitId ? { visit_id: visitId } : null)[0]
  const parts = useSheetParts(person, all, visit, records)
  // PDF로 만들 때만 화면 밖에 '누르는 것 없는 한 장'을 한 번 더 그린다
  const [making, setMaking] = useState<'save' | 'share' | null>(null)
  const [done, setDone] = useState('')
  const [pdf, setPdf] = useState(false)
  // 아이폰: 저장과 보내기를 모두 공유 창에서 고른다(APP-IOS-04)
  const byShareSheet = isIosShell()
  useEffect(() => {
    appFeatures().then((i) => setPdf(!!i?.pdf))
  }, [])
  const stage = useRef<HTMLDivElement>(null)
  const fileName = useRef('')
  useEffect(() => {
    if (!making) return
    // 두 번째 그림의 기록 읽기가 끝날 틈을 둔다
    const t = setTimeout(async () => {
      try {
        const file = await elementPdf(stage.current!)
        if (pdf) await DanaCore.pdfFile({ data: toBase64(file), name: fileName.current, action: making })
        else {
          setMaking(null) // 공유 창은 닫을 때까지 기다린다 — 그동안 '만드는 중'이 남지 않게
          await sharePdf(file, fileName.current)
        }
        setDone(making === 'save' ? '폰의 ‘다운로드’에 저장했어요' : '')
      } catch {
        setDone('PDF를 만들지 못했어요 · 다시 눌러 주세요')
      }
      setMaking(null)
    }, 600)
    return () => clearTimeout(t)
  }, [making, pdf])
  const [helpful, setHelpful] = useState<boolean | null>(null)
  // D-034: 오늘이 기간 안이면 오늘 회차(아직 기록 줄이 없는 저녁 약 등)도 '오늘 남음'으로
  const todayDoses = useDoses()
  const today = to === todayIso() ? todayDoses.flatMap(partsOf).map((d) => ({ ...d, date: to })) : []
  const s = summarize({ today, records, noSymptom, occurrences, bundles, person, exceptions, medications }, from, to)
  // 기록 줄이 하나도 없는 묶음(전부 기록 없음)
  const extra = Object.entries(planned).filter(([id, v]) => v.none > 0 && !s.meds.some((m) => m.bundleId === id))
  // OP7·OP8 병 이름 · 진단받은 해(진료 한 장 맨 위)
  const conds = conditionsOf(app.persons.find((p) => p.id === person)?.conditions)
  // 기록한 날: 아픈 곳 · '아픈 곳 없었어요' · 약 가운데 하나라도 적은 날
  const inRange = (d: unknown) => String(d) >= from && String(d) <= to
  const noted = new Set(
    [
      ...recsIn(records, range),
      ...noSymptom.filter((n) => !n.deleted_at),
      ...occurrences.filter((o) => !o.deleted_at && o.entered_by),
    ]
      .map((r) => String(r.local_date))
      .filter(inRange),
  ).size
  // ① 곳마다 한 줄: 일 · 번 · 세기 평균 · 가장 셀 때(그날) · 주로 언제 · 견줄 기간. 3단계(아이 · 어르신)는 평균 없이 말로
  const placeText = (id: string, days: number, times: number) => {
    const rs = recsIn(records, range).filter((r) => String(r.place_id) === id)
    const g = glance(rs)
    const p = s.places.find((x) => x.placeId === id)!
    const when = whenOf(rs)
    const most = Math.max(...when)
    // 두 때가 같으면 '주로'라고 하지 않는다
    const mostly = times > 1 && when.filter((n) => n === most).length === 1 ? WHEN[when.indexOf(most)] : null
    return [
      `${days}일 · ${times}번`,
      g.avg !== null && !isWord3(p.topWord) && `세기 평균 ${sevText(g.avg)}/5`,
      `가장 셀 때 ${topText(p)}${g.top ? ` (${shortDay(String(g.top.local_date))})` : ''}`,
      mostly && `주로 ${mostly}`,
      cmp && `${cmpName} ${cmpRecs.filter((r) => String(r.place_id) === id).length}번`,
    ]
      .filter(Boolean)
      .join(' · ')
  }
  // ▼ 약 바뀐 날: 같은 날 바뀐 것은 한 줄, 가장 자주 아픈 곳의 앞뒤 숫자(판단 말 없음)
  const changeDays = [...new Set(changeLines.map((c) => c.on))].map((on) => {
    const rs = recsIn(records, range).filter((r) => String(r.place_id) === s.places[0]?.placeId)
    return {
      on,
      what: changeLines
        .filter((c) => c.on === on)
        .map((c) => `${c.name} ${CHANGE_WORD[c.kind] ?? '바뀜'}`)
        .join(' · '),
      before: rs.filter((r) => String(r.local_date) < on).length,
      after: rs.filter((r) => String(r.local_date) >= on).length,
    }
  })
  // 필요할 때 약: 'B약 2번(11/20 · 12/3)'. 날이 많으면 횟수만
  const prnDays = new Map<string, string[]>()
  for (const p of prnDoses.filter((x) => !x.deleted_at && inRange(localDate(String(x.taken_at))))) {
    const name = String(medications.find((m) => m.id === p.medication_id)?.name ?? '약')
    prnDays.set(name, [...(prnDays.get(name) ?? []), shortDay(localDate(String(p.taken_at)))])
  }
  const prnText = [...prnDays]
    .map(([n, d]) => `${n} ${d.length}번${d.length <= 5 ? `(${d.join(' · ')})` : ''}`)
    .join(' · ')
  const others = s.writers.others
  const helper = others.length === 1 ? josa(writerName(others[0]), '가') : '보호자가'
  const answered = helpful ?? (saved?.helpful as boolean | null | undefined) ?? null

  async function rate(yes: boolean) {
    setHelpful(yes)
    await app.store.write('visit_sheet', {
      ...(saved
        ? { id: saved.id, version: saved.version }
        : { id: newId(), person_id: person, visit_id: visitId, place_ids: '[]' }),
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
    // 지난 기록과 같은 숫자: 아픈 횟수(견줄 기간이 있으면 나란히) + 숫자 기준 한 줄
    const count = recsIn(records, range).length
    const glance =
      `[한눈에] 아픈 횟수 ${count}회` +
      (cmp ? ` (${cmpName} ${monthDay(cmp.from)} ~ ${monthDay(cmp.to)}: ${cmpRecs.length}회)` : '') +
      '\n'
    const monthLine = monthDose?.total
      ? `\n\n[${monthName} 복용] ${monthDay(month.from)} ~ ${monthDay(month.to)}: 시각이 지난 ${monthDose.total}회 중 먹음 ${monthDose.taken}회`
      : ''
    const how = '\n\n숫자는 이 앱에 적은 기록만 센 것이에요. 기록 없음은 적지 않아 알 수 없는 회차예요.'
    const text =
      (head ? `${head}\n` : '') +
      memo +
      glance +
      sheetText(
        s,
        monthDay,
        parts.lines,
        parts.questions.map((q) => String(q.body)),
      ) +
      monthLine +
      how
    await shareText(text)
  }

  function start(action: 'save' | 'share') {
    setDone('')
    fileName.current = `다나_진료한장_${to}.pdf`
    setMaking(action)
  }
  const place0 = s.places[0]
  const body = (full: boolean) => (
    <div className="x9">
      <section className="card x9-who">
        <div className="x9-line">
          <b>
            {[nameOf(app.persons, person), [visit?.hospital, visit?.dept].filter(Boolean).join(' ')]
              .filter(Boolean)
              .join(' · ')}
          </b>
          <small>기록한 날 {noted}일</small>
        </div>
        <p data-testid="X9-range">
          이번: {monthDay(from)} ~ {monthDay(to)} · {daysIn(range)}일
          {prev ? ' (지난 진료 다음 날부터)' : ' (지난 진료가 없어 최근 30일)'}
          {cmp && (
            <>
              <br />
              견줌: {monthDay(cmp.from)} ~ {monthDay(cmp.to)} · {daysIn(cmp)}일 ({cmpName}
              {daysIn(cmp) !== daysIn(range) ? ' · 기간 길이가 달라요' : ''})
            </>
          )}
        </p>
        {conds.length > 0 && <p>{conds.map((c) => `${c.name}${c.year ? `(${c.year}년 진단)` : ''}`).join(' · ')}</p>}
      </section>
      {prevMemo && (
        // D-092(FR-VIS-006): 지난 진료 때 들은 말을 다음 진료 한 장에. 긴 메모도 줄을 바꿔 가로로 넘치지 않게
        <div className="card" data-testid="X9-prev-memo">
          <strong>지난 진료({monthDay(localDate(String(prev!.starts_at)))}) 때 들은 말</strong>
          <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', margin: '6px 0 0' }}>{prevMemo}</p>
        </div>
      )}
      <SheetGlance
        person={person}
        range={range}
        prev={cmp}
        prevName={cmpName}
        marks={changeDays.map((c) => c.on)}
        lines={
          s.places.length === 0 ? (
            <p>기록이 없어요</p>
          ) : (
            s.places.map((p) => (
              <p key={p.placeId} data-testid="X9-place">
                <b>{p.name}</b> {placeText(p.placeId, p.days, p.times)}
              </p>
            ))
          )
        }
        notes={changeDays.map((c) => (
          <p key={c.on} className="x9-mark" data-testid="X9-mark">
            ▼ {shortDay(c.on)} {c.what}
            {place0 &&
              c.on > from &&
              ` · 바꾸기 전 ${daysIn({ from, to: addDays(c.on, -1) })}일 ${place0.name} ${c.before}회 · 바꾼 뒤 ${daysIn({ from: c.on, to })}일 ${c.after}회`}
          </p>
        ))}
      />
      <div className="hx-sec">
        <b>② 약</b>
      </div>
      {!!monthDose?.total && (
        <section className="card hx-glance" data-testid="X9-month">
          <div className="hx-heroes">
            <div>
              <small>
                {monthName} 복용 · {monthDay(month.from)} ~ {monthDay(month.to)}
              </small>
              <b className="num">
                {monthDose.taken}/{monthDose.total}회
              </b>
              {monthDose.missing > 0 && <small>안 적음 {monthDose.missing}회</small>}
            </div>
          </div>
        </section>
      )}
      <section className="card x9-lines">
        {!!sum?.total && (
          <p data-testid="X9-doses">
            약 기록{' '}
            <b>
              {sum.taken}/{sum.total}회
            </b>
            {sum.missing > 0 && ` · 기록 없는 회차 ${sum.missing}(${missText})`}
          </p>
        )}
        {prnText && <p data-testid="X9-prn">필요할 때 약 {prnText}</p>}
        {s.meds.length === 0 && extra.length === 0 && !prnText && <p>기록이 없어요</p>}
        {s.meds.map((m) => (
          // 갭분석 t1528: 묶음 이름은 한 줄(넘치면 …), 숫자는 아래 줄 — '오늘 남음'이 붙어도 이름이 세로로 꺾이지 않게
          <div key={m.bundleId} className="x9-med" data-testid="X9-med">
            <strong className="one-line" title={m.name}>
              {m.name}
            </strong>
            <div className="sub">
              {planned[m.bundleId] ? `시각이 지난 ${planned[m.bundleId].total}회 중 ` : ''}먹음 {m.taken}
              {partialText(m)} · 안 먹음 {m.notTaken} · 기록 없음 {noneOf(m)}
              {m.later > 0 && ` · 오늘 남음 ${m.later}`}
            </div>
          </div>
        ))}
        {extra.map(([id, v]) => (
          <div key={id} className="x9-med" data-testid="X9-med">
            <strong className="one-line">{String(bundles.find((b) => b.id === id)?.name ?? '약')}</strong>
            <div className="sub">
              시각이 지난 {v.total}회 중 먹음 0 · 안 먹음 0 · 기록 없음 {v.none}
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
            알림 쉼: {pauseName(p, bundles)} ·{monthDay(String(p.starts_date))}~{monthDay(String(p.ends_date))}
            {p.reason ? ` · ${String(p.reason)}` : ''}
          </p>
        ))}
      </section>
      <SheetItemCards person={person} parts={parts} full={full} />
      <p className="x9-writers" data-testid="X9-writers">
        적은 이 · 본인 {s.writers.self}
        {s.writers.guardian > 0 && ` · ${helper} 대신 ${s.writers.guardian}`}
        {s.writers.late > 0 && ` · 나중에 적음 ${s.writers.late}`}
      </p>
      <div className="hx-sec">
        <b>숫자 읽는 법</b>
      </div>
      <div className="card x9-how" data-testid="X9-how">
        <p>모든 숫자는 이 앱에 적은 기록만 센 것이에요. 적지 않은 일은 들어 있지 않아요.</p>
        <p>
          <b>아픈 횟수</b> 아픈 곳을 적은 기록 수(하루에 여러 번 적으면 여러 번).
        </p>
        <p>
          <b>아픈 날 · 없었어요 · 안 적은 날</b> 아픈 곳을 한 번이라도 적은 날 · &lsquo;아픈 곳 없었어요&rsquo;라고 적은
          날 · 둘 다 적지 않은 날. 안 적은 날은 아팠는지 알 수 없는 날이에요.
        </p>
        <p>
          <b>세기</b> 적을 때 스스로 고른 값(1 가장 약함 ~ 5 가장 셈). 평균은 세기를 적은 기록만으로 냈어요.
        </p>
        <p>
          <b>약 n/m회</b> 약 시각이 지난 m회 가운데 &lsquo;먹었어요&rsquo;라고 적은 n회. <b>안 적음 · 기록 없음</b>은
          아무것도 적지 않은 회차라서 먹었는지 알 수 없어요.
        </p>
        {!!monthDose?.total && (
          <p>
            <b>{monthName} 복용</b> {monthDay(month.from)}부터 {monthDay(month.to)}까지만 따로 센 것이에요. 위의 이번
            기간과 날짜가 달라 숫자가 다를 수 있어요.
          </p>
        )}
        {cmp && (
          <p>
            <b>앞 숫자 → 이번 숫자</b> 앞 숫자는 {cmpName}({monthDay(cmp.from)} ~ {monthDay(cmp.to)}), 뒤 숫자는 이번
            기간이에요. 약은 견주지 않아요.
          </p>
        )}
      </div>
    </div>
  )

  const title = `보여 줄 한 장 · ${shortDay(from)}~${shortDay(to)}`
  const since = prev ? <span className="tl">지난 진료 뒤</span> : undefined
  return (
    <Screen id="X9" title={title} right={since} onBack={props.onBack}>
      {body(false)}
      {byShareSheet ? (
        <button className="btn s primary" data-testid="X9-pdf" disabled={!!making} onClick={() => start('share')}>
          PDF 저장 · 공유
        </button>
      ) : pdf ? (
        <div className="btn-row">
          <button className="btn s" disabled={!!making} onClick={() => start('save')}>
            PDF 저장
          </button>
          <button className="btn s primary" disabled={!!making} onClick={() => start('share')}>
            PDF 공유
          </button>
        </div>
      ) : (
        <>
          <button className="btn s primary" onClick={share}>
            글로 공유
          </button>
          <p className="sub">새 앱을 받으면 PDF로 저장 · 공유할 수 있어요</p>
        </>
      )}
      <p className="sub" role="status">
        {making ? 'PDF를 만드는 중…' : done}
      </p>
      {making && (
        <div className="pdf-stage" ref={stage} aria-hidden>
          <h2>{title}</h2>
          {body(true)}
        </div>
      )}
      <div className="card">
        {answered === null ? (
          <div className="x9-helped">
            <span className="grow">이 한 장이 진료에 도움이 됐나요?</span>
            <button className="btn xs" onClick={() => rate(true)}>
              네
            </button>
            <button className="btn xs" onClick={() => rate(false)}>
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
