import { useLook } from '../ui/look'
import { useEffect, useState } from 'react'
import { nameOf, useApp, useCanWrite, useRows, useWriterName } from '../app/context'
import { healthOfDay } from '../data/health'
import { shown } from '../data/rows'
import { addDays, hhmm, monthDay, sev } from '../app/time'
import type { Dose, Row } from '../bridge/core'
import { newId, todayIso } from '../data/store'
import { useBack } from '../ui/back'
import { useLeaveGuard } from '../ui/leave'
import { Badge, Chips, ICONS, Screen, Sheet, TestScope } from '../ui/kit'
import { FamilyCallButton, useFamilyPhones } from './Phones'
import { SickCard, SickCardEdit } from './SickCard'
import { notCome, slotName, takenAt, TakenTimeSheet, useDoses } from './Dose'
import { Calendar, Trend } from './Records'
import { josa } from '../app/josa'
import { PartialButton, PartialNote } from './Partial'
import { PersonChips } from './PersonChips'
import { nowDate } from '../app/clock'

/** 세기: 저장은 1~5 하나, 고른 말도 남긴다(R11·B5-2) */
export const WORDS: Record<string, { value: string; label: string; n: number }[]> = {
  adult5: [
    { value: 'a1', label: '1 아주 약해요', n: 1 },
    { value: 'a2', label: '2 약해요', n: 2 },
    { value: 'a3', label: '3 보통', n: 3 },
    { value: 'a4', label: '4 심해요', n: 4 },
    { value: 'a5', label: '5 아주 심해요', n: 5 },
  ],
  child3: [
    { value: 'c_little', label: '조금', n: 1 },
    { value: 'c_much', label: '많이', n: 3 },
    { value: 'c_very', label: '아주 많이', n: 5 },
  ],
  elder3: [
    { value: 'e_little', label: '조금', n: 1 },
    { value: 'e_quite', label: '꽤', n: 3 },
    { value: 'e_much', label: '많이', n: 5 },
  ],
}

function useWho() {
  const app = useApp()
  const me = app.persons.find((p) => p.id === app.person)
  return {
    person: app.person!,
    scale: String(me?.severity_scale ?? 'adult5'),
    via: app.person === app.me ? 'self' : 'guardian',
  }
}

function useNow(ms = 1000) {
  const [now, setNow] = useState(() => nowDate())
  useEffect(() => {
    const t = setInterval(() => setNow(nowDate()), ms)
    return () => clearInterval(t)
  }, [ms])
  return now
}

/** S1 얼마나 오래(B4): 분. -1 = 아직 아파요(모름) */
const LASTED = [
  { value: 5, label: '잠깐' },
  { value: 30, label: '30분쯤' },
  { value: 60, label: '1시간쯤' },
  { value: 180, label: '몇 시간' },
  { value: -1, label: '아직 아파요' },
]

const START = [
  { value: 0, label: '지금' },
  { value: 30, label: '30분 전' },
  { value: 60, label: '1시간 전' },
  { value: -1, label: '오늘 아침' },
]

/**
 * S1 아픈 곳 기록: 곳 · 세기만 고르면 기록하기(3번 안). 중요 증상 곳이면 S3.
 * 2차 G7(B4 v0.81 S1): 전체 화면 대신 지금 화면(대화방·홈) 위 아래 시트. 화면 이름표(S1-…)는 그대로
 */
export function SymptomRecord(props: {
  onBack: () => void
  onImportant: (recordId: string) => void
  editList: () => void
}) {
  const app = useApp()
  const who = useWho()
  const places = useRows('symptom_place', { person_id: who.person }, 'sort_order').filter(shown)
  const [place, setPlace] = useState<string | null>(null)
  const [word, setWord] = useState<string | null>(null)
  const [ago, setAgo] = useState(0)
  const [lasted, setLasted] = useState<number | null>(null)
  const [long, setLong] = useState(false)
  const [needSev, setNeedSev] = useState(false)
  const { tryLeave, guard } = useLeaveGuard(Boolean(place || word))
  const [card, setCard] = useState<Row | null>(null)
  const p = places.find((x) => x.id === place)
  const words = WORDS[who.scale] ?? WORDS.adult5
  // D-106 · FR-PLT-007 '한 단계씩 천천히': 곳 → 얼마나 → 언제를 한 화면에 하나씩(큰 글자 · 큰 버튼)
  const step = useLook().view === 'step'
  const stage: 'place' | 'sev' | 'when' = !p ? 'place' : !word ? 'sev' : 'when'
  const showPlace = !step || stage === 'place'
  const showSev = !step || stage === 'sev'
  const showWhen = !step || stage === 'when'

  async function save(important: boolean) {
    const now = nowDate()
    const started = ago === -1 ? new Date(nowDate().setHours(8, 0, 0, 0)) : new Date(now.getTime() - ago * 60_000)
    // 검수 t1808 ①: 중요 증상은 세기 없이 바로 S3 — 고르지 않았으면 세기 모름(null), S3 끝난 뒤 물음
    const w = words.find((x) => x.value === word)
    const id = newId()
    const row = {
      id,
      person_id: who.person,
      place_id: p!.id,
      place_name: String(p!.name),
      severity: w?.n ?? null,
      severity_word: w?.value ?? null,
      started_at: (started > now ? now : started).toISOString(),
      timer_started_at: important ? now.toISOString() : null,
      // D-053 · I-020: 고르지 않으면 지속 시간 없음 → '얼마나 오래인지 모름'(곳 기본값으로 채우지 않음)
      duration_min: !important && lasted && lasted > 0 ? lasted : null,
      duration_unknown: !important && !(lasted && lasted > 0),
      local_date: todayIso(now),
      entered_by: app.me,
      entered_via: who.via,
      created_at: now.toISOString(),
    }
    try {
      await app.store.write('symptom_record', row)
    } catch (e) {
      // 세기 모름을 받지 못하는 옛 앱(폰 DB가 세기를 꼭 요구)이면 세기를 먼저 고르게 안내
      if (w) throw e
      setNeedSev(true)
      return
    }
    app.bump()
    if (important) props.onImportant(id)
    else if (p!.sick_card || p!.guide) setCard(p!)
    else props.onBack()
  }

  const lastedLabel = LASTED.find((x) => x.value === lasted)?.label
  return (
    <TestScope id="S1">
      <Sheet
        title={
          step
            ? stage === 'place'
              ? '어디가 아파요?'
              : stage === 'sev'
                ? '얼마나 아파요?'
                : '언제부터요?'
            : '어디가 아파요?'
        }
        className={step ? 'sym-sheet step' : 'sym-sheet'}
        screenId="S1"
        onClose={() => tryLeave(props.onBack)}
      >
        {step && (
          <p className="sub" data-testid="S1-step">
            {stage === 'place' ? 1 : stage === 'sev' ? 2 : 3}/3
            {stage !== 'place' && (
              <>
                {' · '}
                <button
                  className="sym-link"
                  data-testid="S1-step-back"
                  onClick={() => (stage === 'when' ? setWord(null) : setPlace(null))}
                >
                  ‹ 앞으로
                </button>
              </>
            )}
          </p>
        )}
        {/* 곳 칩 한 줄 4칸. 고른 것 진한 면 */}
        {places.length === 0 && (
          <p className="notice" role="status" data-testid="S1-no-place">
            보이는 아픈 곳이 없어요 · 아래 '아픈 곳 목록 고치기'에서 보이기를 켜 주세요
          </p>
        )}
        {showPlace && (
          <div className="tiles" role="group" aria-label="어디">
            {places.map((x) => (
              <button
                key={x.id}
                className={place === x.id ? 'tile on' : 'tile'}
                aria-pressed={place === x.id}
                onClick={() => setPlace(x.id)}
              >
                {String(x.name)}
                {Boolean(x.important) && <small> · 중요</small>}
              </button>
            ))}
          </div>
        )}
        {Boolean(p?.important) && (
          <button className="imp-note" data-testid="S1-important" onClick={() => save(true)}>
            {josa(p?.name, '는')} 중요 증상이에요 → 중요 증상으로 기록하기 ›
          </button>
        )}
        {needSev && !word && <p className="notice">이 앱 판에서는 세기를 먼저 골라 주세요</p>}
        {showSev && (
          <div>
            <p className="sym-label">얼마나</p>
            <div className={words.length === 5 ? 'scale five' : 'scale'}>
              {words.map((w) => (
                <button
                  key={w.value}
                  className={word === w.value ? 'on' : ''}
                  aria-pressed={word === w.value}
                  onClick={() => setWord(w.value)}
                >
                  <b>{words.length === 5 ? w.n : '●'.repeat(Math.ceil(w.n / 2))}</b>
                  <small>{w.label.replace(/^\d\s*/, '')}</small>
                </button>
              ))}
            </div>
          </div>
        )}
        {showWhen && (
          <div>
            <p className="sym-label">언제부터</p>
            <Chips options={START} value={ago} onChange={setAgo} />
            {/* 얼마나 오래는 한 줄 — 누르면 칩이 펼쳐짐(질문 수 줄이기) */}
            <button className="tl tl-btn" data-testid="S1-lasted" aria-expanded={long} onClick={() => setLong(!long)}>
              얼마나 오래: {lastedLabel ?? '모름'} · 바꿀 때만 눌러요
            </button>
            {long && <Chips options={LASTED} value={lasted} onChange={(v) => setLasted(lasted === v ? null : v)} />}
          </div>
        )}
        {showWhen && (
          <div className="row sym-foot">
            {/* D-046 S1 사진 자리(0.81처럼 기록하기 옆 아이콘). 사진·영상은 1.5단계 */}
            <button
              className="btn sq"
              disabled
              data-testid="S1-photo"
              aria-label="사진 더하기 · 다음 업데이트에서 쓸 수 있어요"
              title="다음 업데이트에서 쓸 수 있어요"
            >
              <Badge d={ICONS.camera} small />
            </button>
            <button className="btn pri grow" disabled={!p || !word} onClick={() => save(false)}>
              기록하기
            </button>
          </div>
        )}
        <button className="sym-link" onClick={() => tryLeave(props.editList)}>
          아픈 곳 목록 고치기
        </button>
        {card && <SickCard place={card} person={who.person} onClose={props.onBack} />}
        {guard}
      </Sheet>
    </TestScope>
  )
}

/**
 * D-067: 끝나지 않은 중요 증상 시간 재기(시작 시각은 있고 걸린 시간이 없음, 12시간 안). 앱을 다시 켜도 S3로 돌아오게
 */
export async function ongoingTimer(
  store: { select: (t: string, w?: Record<string, unknown>, o?: string, n?: number) => Promise<Row[]> },
  now = nowDate(),
) {
  const recs = await store.select('symptom_record', {}, 'created_at desc', 30).catch(() => [] as Row[])
  return (
    recs.find(
      (r) =>
        r.timer_started_at &&
        (r.duration_min === null || r.duration_min === undefined) &&
        !r.deleted_at &&
        now.getTime() - Date.parse(String(r.timer_started_at)) < 12 * 3600_000,
    ) ?? null
  )
}

/** D-067 홈 맨 위 '재는 중' 줄 */
export function TimingBand(props: { open: (recordId: string) => void }) {
  const app = useApp()
  const now = useNow(30_000)
  const [rec, setRec] = useState<Row | null>(null)
  useEffect(() => {
    let live = true
    ongoingTimer(app.store).then((r) => live && setRec(r))
    return () => {
      live = false
    }
  }, [app.store, app.tick])
  if (!rec) return null
  const min = Math.max(0, Math.floor((now.getTime() - Date.parse(String(rec.timer_started_at))) / 60_000))
  return (
    <button className="imp-note" data-testid="H1-timing" onClick={() => props.open(String(rec.id))}>
      {String(rec.place_name)} · 재는 중 {min}분 ›
    </button>
  )
}

/** S3 중요 증상: 시작 시각을 저장하고 지금과 비교해 보여 줌(앱이 꺼져도 이어짐, R12) */
export function ImportantTimer(props: { recordId: string; onDone: () => void; openInfo?: () => void }) {
  const app = useApp()
  const now = useNow()
  const [rec, setRec] = useState<Row | null>(null)
  const [card, setCard] = useState(false)
  useEffect(() => {
    app.store.select('symptom_record', { id: props.recordId }).then((r) => setRec(r[0] ?? null))
  }, [app.store, props.recordId])
  const place = useRows('symptom_place', rec ? { id: rec.place_id } : null)[0]
  const start = rec?.timer_started_at ? new Date(String(rec.timer_started_at)) : null
  const sec = start ? Math.max(0, Math.floor((now.getTime() - start.getTime()) / 1000)) : 0
  const mm = String(Math.floor(sec / 60)).padStart(2, '0')
  const ss = String(sec % 60).padStart(2, '0')
  const family = useFamilyPhones(rec ? String(rec.person_id) : null) ?? []
  // 시간을 재는 중엔 폰 뒤로 버튼으로 화면을 떠나지 않는다(앱만 뒤로 가고 시간은 계속 잼). 끝은 '끝났어요'로
  useBack(() => false)
  const [askSev, setAskSev] = useState(false)
  const scale = String(app.persons.find((p) => p.id === rec?.person_id)?.severity_scale ?? 'adult5')
  const words = WORDS[scale] ?? WORDS.adult5
  // 검수 t1808 ①: 세기 없이 시작했으면 끝난 뒤 한 번 묻는다('모름'이면 비워 둠). 걸린 시간과 한 번에 저장(D-065 고침 아님)
  async function end(w?: { n: number; value: string } | null) {
    if (w === undefined && rec && (rec.severity === null || rec.severity === undefined)) return setAskSev(true)
    await app.store.write('symptom_record', {
      id: props.recordId,
      duration_min: Math.max(1, Math.round(sec / 60)),
      ...(w ? { severity: w.n, severity_word: w.value } : {}),
    })
    app.bump()
    props.onDone()
  }
  return (
    <Screen id="S3" title={`중요 증상 · ${String(rec?.place_name ?? '')}`}>
      <p className="sub">시작한 지</p>
      <p className="big-time" aria-live="off">
        {mm}:{ss}
      </p>
      <p className="sub">시작 {start ? hhmm(start.toISOString()) : ''}</p>
      <p className="sub">끝나면 걸린 시간이 기록에 남아요</p>
      {place?.guide ? <div className="card">{String(place.guide)}</div> : null}
      {place?.sick_card ? (
        <button className="btn" onClick={() => setCard(true)}>
          아플 때 카드
        </button>
      ) : null}
      {card && place && rec && <SickCard place={place} person={String(rec.person_id)} onClose={() => setCard(false)} />}
      <a
        className="btn"
        href="tel:119"
        style={{ display: 'grid', placeItems: 'center', textDecoration: 'none', color: 'var(--danger)' }}
      >
        119
      </a>
      {family.length ? (
        <FamilyCallButton person={String(rec!.person_id)} testId="S3-call-family" />
      ) : (
        <>
          <p className="sub">급할 때 걸 번호에 가족 번호를 적어 두면 여기서 바로 걸 수 있어요</p>
          {props.openInfo && (
            <button className="btn text" data-testid="S3-add-phone" onClick={props.openInfo}>
              급할 때 걸 번호 적기 ›
            </button>
          )}
        </>
      )}
      <p className="notice">숨쉬기 힘들거나 의식이 흐리면 바로 119에 전화하세요</p>
      {/* D-039 끝은 큰 경고색 면으로 */}
      <button className="btn warn big" data-testid="S3-done" onClick={() => void end()}>
        끝났어요
      </button>
      {askSev && (
        <Sheet title="얼마나 심했어요?" onClose={() => void end(null)}>
          <div className={words.length === 5 ? 'scale five' : 'scale'} data-testid="S3-severity">
            {words.map((w) => (
              <button key={w.value} onClick={() => void end(w)}>
                <b>{words.length === 5 ? w.n : '●'.repeat(Math.ceil(w.n / 2))}</b>
                <small>{w.label.replace(/^\d\s*/, '')}</small>
              </button>
            ))}
          </div>
          <button className="btn text" data-testid="S3-severity-unknown" onClick={() => void end(null)}>
            모르겠어요
          </button>
        </Sheet>
      )}
    </Screen>
  )
}

/** S9 아픈 곳 목록: 이름 · 중요 · 보이기 · 더하기. 기록이 있는 곳은 지우지 않고 숨김(R16) */
export function PlaceList(props: { onBack: () => void }) {
  const app = useApp()
  const who = useWho()
  const can = useCanWrite(who.person)
  const places = useRows('symptom_place', { person_id: who.person }, 'sort_order')
  const [name, setName] = useState('')
  const [edit, setEdit] = useState<Row | null>(null)
  // D-088: 같은 이름(대소문자 · 앞뒤 칸 · 가운데 칸 무시)이 있으면 더하지 않음
  const key = (v: unknown) =>
    String(v ?? '')
      .replace(/\s+/g, '')
      .toLowerCase()
  const dup = name.trim() ? places.find((p) => key(p.name) === key(name)) : undefined
  const write = async (row: Partial<Row>) => {
    await app.store.write('symptom_place', row)
    app.bump()
  }
  return (
    <Screen id="S0" title="아픈 곳 목록" onBack={props.onBack}>
      {!can && (
        <p className="notice" role="status" data-testid="S0-readonly">
          보기만이라 바꿀 수 없어요
        </p>
      )}
      <fieldset className="plain" disabled={!can}>
        <p className="why">의료진 안내에 따라 가족이 정해요. 중요로 고른 곳은 기록할 때 시간을 재요.</p>
        <div className="group">
          {places.map((p) => (
            <div key={p.id} className="row place-row">
              <strong className="grow">{String(p.name)}</strong>
              <button
                className={p.important ? 'chip on' : 'chip'}
                aria-pressed={Boolean(p.important)}
                onClick={() => write({ id: p.id, important: !p.important })}
              >
                중요
              </button>
              <button
                className={p.visible ? 'chip on' : 'chip'}
                aria-pressed={Boolean(p.visible)}
                onClick={() => write({ id: p.id, visible: !p.visible })}
              >
                보이기
              </button>
              <button className={p.sick_card ? 'chip on' : 'chip'} onClick={() => setEdit(p)}>
                카드
              </button>
            </div>
          ))}
        </div>
        <div className="row">
          <input
            className="field grow"
            aria-label="새 아픈 곳"
            placeholder="새 아픈 곳 (예: 무릎)"
            value={name}
            maxLength={20}
            onChange={(e) => setName(e.target.value)}
          />
          <button
            className="btn small answer"
            data-testid="S0-add"
            disabled={!name.trim() || Boolean(dup)}
            onClick={async () => {
              await write({
                id: newId(),
                person_id: who.person,
                name: name.trim(),
                sort_order: places.length,
                visible: true,
                important: false,
              })
              setName('')
            }}
          >
            + 더하기
          </button>
        </div>
        {dup && (
          <p className="notice" role="status" data-testid="S0-dup">
            이미 {josa(dup.name, '가')} 있어요{dup.visible ? '' : ' · 숨겨 둔 곳이라 보이기를 켜면 돼요'}
          </p>
        )}
        <p className="sub">'카드'에 병원에서 알려 준 안내를 적어 두면, 그 곳을 기록할 때 아플 때 카드가 보여요</p>
        {edit && <SickCardEdit place={edit} onClose={() => setEdit(null)} />}
      </fieldset>
    </Screen>
  )
}

/** S8 밤 정리: 기록 없는 약만 + 오늘 몸. 낮 기록은 그대로(R13) */
export function NightClose(props: { onBack: () => void; onDone: () => void }) {
  const app = useApp()
  const who = useWho()
  const doses = useDoses()
  const [editRec, setEditRec] = useState<Row | null>(null)
  const today = todayIso()
  const records = useRows('symptom_record', { person_id: who.person, local_date: today })
  const places = useRows('symptom_place', { person_id: who.person }, 'sort_order').filter(shown)
  const noneDay = useRows('no_symptom_day', { person_id: who.person, local_date: today })
  const [timeFor, setTimeFor] = useState<string | null>(null)
  const timeDose = doses.find((d) => d.id === timeFor) ?? null
  const [place, setPlace] = useState<string | null>(null)
  const words = WORDS[who.scale] ?? WORDS.adult5
  const yes = who.via === 'self' ? '먹었어요' : '먹였어요'
  // I-032: 적힌 줄은 적은 사람에 맞춰 — 본인(아이)이 직접 적었으면 '먹었어요 · ○○ 직접', 다른 가족이면 '○○가 적음'
  const occ = useRows('dose_occurrence', { person_id: who.person, local_date: today })
  const writerName = useWriterName(who.person)
  const takenWord = (id: string) => {
    const by = String(occ.find((o) => o.id === id)?.entered_by ?? '')
    if (!by || by === app.me) return yes
    if (by === who.person) return `먹었어요 · ${nameOf(app.persons, who.person)} 직접`
    return `${yes} · ${josa(writerName(by), '가')} 적음`
  }

  async function noPain() {
    if (noneDay.length === 0)
      await app.store.write('no_symptom_day', {
        id: newId(),
        person_id: who.person,
        local_date: today,
        entered_by: app.me,
        entered_via: 'night_close',
      })
    app.bump()
  }
  async function pain(word: string) {
    const p = places.find((x) => x.id === place)!
    const w = words.find((x) => x.value === word)!
    await app.store.write('symptom_record', {
      id: newId(),
      person_id: who.person,
      place_id: p.id,
      place_name: String(p.name),
      severity: w.n,
      severity_word: w.value,
      started_at: nowDate().toISOString(),
      local_date: today,
      duration_unknown: true,
      entered_by: app.me,
      entered_via: 'night_close',
      created_at: nowDate().toISOString(),
    })
    setPlace(null)
    app.bump()
  }

  const self = who.via === 'self'
  const name = nameOf(app.persons, who.person)
  const subject = app.persons.find((p) => p.id === who.person)
  const links = useRows('care_link', self ? null : { person_id: who.person })
  const call =
    String(links.find((l) => l.guardian_id === app.me && !l.deleted_at)?.guardian_name ?? '') ||
    nameOf(app.persons, app.me)
  const [more, setMore] = useState(false)
  const short = (d: Dose) => slotName(d).replace(/ 약$/, '')
  const takenTime = (id: string) => {
    const t = occ.find((o) => o.id === id)?.taken_at
    return t ? `${hhmm(String(t))} ` : ''
  }
  const wordOf = (r: Row) =>
    r.severity === null || r.severity === undefined
      ? '세기 모름'
      : (words.find((w) => w.value === r.severity_word)?.label ??
        words.find((w) => w.n === Number(r.severity))?.label ??
        '')
  const painPick = (
    <>
      <Chips options={places.map((p) => ({ value: p.id, label: String(p.name) }))} value={place} onChange={setPlace} />
      {place && (
        <div className="nc-level">
          <span className="sub">얼마나</span>
          <Chips options={words.map((w) => ({ value: w.value, label: w.label }))} value={null} onChange={pain} />
        </div>
      )}
    </>
  )
  // D-084: 오늘 아픈 곳을 적었으면 '없었어요'는 고를 수 없음. 고르면 고른 표시(aria-pressed)
  const noPainButton = (cls: string) => (
    <button
      className={noneDay.length && !records.length ? `${cls} on` : cls}
      aria-pressed={noneDay.length > 0 && !records.length}
      data-testid="S8-no-pain"
      disabled={records.length > 0}
      onClick={noPain}
    >
      {records.length && self
        ? '오늘 적은 아픈 곳이 있어요'
        : noneDay.length
          ? '✓ 아픈 곳 없었어요'
          : '아픈 곳 없었어요'}
    </button>
  )

  return (
    <Screen
      id={self ? 'S8' : 'S8g'}
      className="night-close"
      title={
        <span className="room-title">
          <b>{self ? '오늘 정리' : `${name} 오늘 정리`}</b>
          <small className="sub">
            {self ? '밤 10시 알람 · 1분이면 끝나요' : `밤 10시 알람 · ${josa(call, '가')} 대신 적어요`}
          </small>
        </span>
      }
      onBack={props.onBack}
      footer={
        <>
          <button className="btn l primary" onClick={props.onDone}>
            {self ? '다 적었어요' : `다 적었어요 · ${josa(call, '가')} 대신`}
          </button>
          {self ? (
            <button className="btn text small nc-later" onClick={props.onBack}>
              내일 아침에 할게요
            </button>
          ) : (
            <p className="nc-note">
              {josa(name, '가')} 이미 적은 건 그대로 둬요
              {subject?.phone_kind === 'child' ? ` · ${name} 폰에는 밤 알람이 가지 않아요` : ''}
            </p>
          )}
        </>
      }
    >
      <p className="nc-h">{self ? '오늘 약 · 기록이 없는 것만 골라요' : `${name} 약 · 기록이 없는 것만`}</p>
      <div className="nc-box">
        {doses.length === 0 && <p className="sub nc-row">오늘 약은 모두 적혀 있어요</p>}
        {doses.map((d) =>
          d.status === 'taken' || d.status === 'not_taken' ? (
            <div key={d.id} className="nc-row done-line" data-testid={`S8-done-${d.id}`}>
              <b>{short(d)}</b>
              <span className="grow">
                {d.status === 'taken' ? `${takenTime(d.id)}${takenWord(d.id)}` : `${hhmm(d.plannedAt)} · 안 먹었어요`}
                <PartialNote dose={d} />
              </span>
              <button className="nc-fix" data-testid="S8-fix-dose" onClick={() => setTimeFor(d.id)}>
                고치기
              </button>
            </div>
          ) : // DEC-015: 아직 오지 않은 회차는 '미등록(아직 안 옴)' — 미리 '먹었어요'로 적지 않는다
          notCome(d, nowDate().getTime()) ? (
            <div key={d.id} className="nc-row done-line" data-testid={`S8-notyet-${d.id}`}>
              <b>{short(d)}</b>
              <span className="grow sub">{hhmm(d.plannedAt)} · 미등록(아직 안 옴)</span>
            </div>
          ) : (
            <div key={d.id} className="nc-row open">
              <b>{short(d)}</b>
              <span className="grow sub">{hhmm(d.plannedAt)} · 기록이 아직 없어요</span>
              <div className="nc-acts">
                <button className="btn primary" onClick={() => setTimeFor(d.id)}>
                  {yes}
                </button>
                <button
                  className="btn"
                  onClick={async () => {
                    await app.store.answer(d.id, 'not_taken', { personId: who.person })
                    app.bump()
                  }}
                >
                  안 먹었어요
                </button>
                <PartialButton dose={d} personId={who.person} />
              </div>
            </div>
          ),
        )}
      </div>
      {/* D-051: 시트는 흐린 줄(opacity) 안이 아니라 화면 맨 아래에 한 번 — 비치지 않고 '다 적었어요' 위에 */}
      {timeDose && (
        <TakenTimeSheet
          dose={timeDose}
          onClose={() => setTimeFor(null)}
          onPick={async (iso) => {
            await takenAt(app.store, timeDose, iso, who.person)
            setTimeFor(null)
            app.bump()
          }}
        />
      )}
      <p className="nc-h">{self ? '오늘 몸 · 하루에 한 번이면 돼요' : `${name} 몸 · 오늘 아팠던 곳`}</p>
      {self ? (
        <div className="nc-box pad">
          <div className="nc-chips">
            {noPainButton('chip')}
            {painPick}
          </div>
          {records.map((r) => (
            <p key={String(r.id)} className="nc-day">
              낮에 적은 것: {hhmm(String(r.started_at))} {String(r.place_name)} · {wordOf(r)} (그대로 두고 더 적어요)
              <button className="nc-fix" data-testid="S8-fix-record" onClick={() => setEditRec(r)}>
                고치기
              </button>
            </p>
          ))}
        </div>
      ) : (
        <div className="nc-box">
          {records.map((r) => (
            <button key={String(r.id)} className="nc-row rec" data-testid="S8-fix-record" onClick={() => setEditRec(r)}>
              <span className="sub">{hhmm(String(r.started_at))}</span>
              <b className="grow">
                {String(r.place_name)} · {wordOf(r)}
              </b>
              <small className="sub">
                {r.entered_by === who.person ? `${name} 적음` : `${writerName(String(r.entered_by))} 적음`}
              </small>
            </button>
          ))}
          <div className="nc-acts pad">
            {noPainButton('btn')}
            <button className={more ? 'btn on' : 'btn'} aria-pressed={more} onClick={() => setMore(!more)}>
              아픈 곳 더 있어요
            </button>
          </div>
          {more && <div className="nc-chips pad">{painPick}</div>}
        </div>
      )}
      {editRec && <RecordEdit rec={editRec} words={words} onClose={() => setEditRec(null)} />}
    </Screen>
  )
}

/** R1 지난 기록 · 하루: 아픈 곳 카드가 먼저, 약은 한 줄(누가·시각) */
export function DayRecords(props: { onBack: () => void; visit?: () => void; initial?: 'day' | 'trend' | 'cal' }) {
  const app = useApp()
  const who = useWho()
  const [date, setDate] = useState(todayIso())
  // I-021: 시작 시각순(적은 순이 아니라)
  const recs = [...useRows('symptom_record', { person_id: who.person, local_date: date })].sort((a, b) =>
    String(a.started_at).localeCompare(String(b.started_at)),
  )
  const none = useRows('no_symptom_day', { person_id: who.person, local_date: date })
  const doses = useDoses(date)
  // C6 메모: 그날(폰 시각 기준) 남긴 메모
  const memos = useRows('chat_message', { person_id: who.person, kind: 'memo' }, 'created_at desc', 200).filter(
    (m) => todayIso(new Date(String(m.created_at ?? ''))) === date,
  )
  const health = healthOfDay(useRows('health_log', { person_id: who.person, local_date: date }), date)
  const writerName = useWriterName(who.person)
  const [view, setView] = useState<'day' | 'trend' | 'cal'>(props.initial ?? 'day')
  // 고른 날이 가운데 오게(오늘보다 뒤로는 안 감)
  const end = [addDays(date, 3), todayIso()].sort()[0]
  const days = Array.from({ length: 7 }, (_, i) => addDays(end, i - 6))
  const words = WORDS[who.scale] ?? WORDS.adult5
  const taken = doses.filter((d) => d.status === 'taken').length
  // R1 약 줄마다 어떻게 적었는지(직접·실시간 / 누가 대신 / 나중에 적음)
  const occ = useRows('dose_occurrence', { person_id: who.person, local_date: date })
  const howEntered = (id: string) => {
    const o = occ.find((x) => x.id === id)
    if (!o || !o.status) return ''
    if (o.entered_via === 'guardian' || (o.entered_by && o.entered_by !== who.person))
      // I-051: 대신 적은 것도 2시간 넘게 차이 나면 '나중에 적음'을 함께
      return `${josa(nameOf(app.persons, String(o.entered_by)) || '가족', '가')} 대신${o.late_entry ? ' · 나중에 적음' : ''}`
    return o.late_entry ? '나중에 적음' : '직접 · 실시간'
  }
  const takenOf = (id: string) => {
    const t = occ.find((x) => x.id === id)?.taken_at
    return t ? String(t) : null
  }
  // I-053: 그날 필요할 때 약(누가 적었는지)
  const prnMeds = useRows('medication', { person_id: who.person }).filter((m) => m.is_prn)
  const prn = useRows('prn_dose', { person_id: who.person }, 'taken_at desc', 200).filter(
    (x) => !x.deleted_at && todayIso(new Date(String(x.taken_at))) === date,
  )
  const [editRec, setEditRec] = useState<Row | null>(null)
  const [fixDose, setFixDose] = useState<Dose | null>(null)
  const [pickTime, setPickTime] = useState<Dose | null>(null)
  return (
    <Screen
      id="R1"
      title={who.person === app.me ? '지난 기록' : `지난 기록 · ${nameOf(app.persons, who.person)}`}
      onBack={props.onBack}
    >
      <PersonChips />
      <Chips
        options={[
          { value: 'day', label: '하루' },
          { value: 'trend', label: '추이' },
          { value: 'cal', label: '달력' },
        ]}
        value={view}
        onChange={setView}
        seg
      />
      {view === 'trend' && <Trend person={who.person} />}
      {/* D-046 R2: 달 진하기 달력을 추이 아래에도 */}
      {(view === 'cal' || view === 'trend') && (
        <Calendar
          person={who.person}
          pick={(d) => {
            setDate(d)
            setView('day')
          }}
        />
      )}
      {view === 'day' && (
        <>
          <div className="days" role="radiogroup" aria-label="날짜">
            {days.map((d) => (
              <button
                key={d}
                role="radio"
                aria-checked={d === date}
                className={d === date ? 'day on' : 'day'}
                onClick={() => setDate(d)}
              >
                <small>{'일월화수목금토'[new Date(`${d}T00:00`).getDay()]}</small>
                {Number(d.slice(8))}
              </button>
            ))}
          </div>
          <p className="section">{monthDay(date)} · 아픈 곳</p>
          {recs.length === 0 && <p className="sub">{none.length ? '아픈 곳 없었어요' : '아픈 곳 기록이 없어요'}</p>}
          {recs.map((r) => (
            <div key={r.id} className="card">
              <div className="row">
                <strong className="grow">{String(r.place_name)}</strong>
                <span>{words.find((w) => w.value === r.severity_word)?.label ?? sev(r)}</span>
              </div>
              <div className="row">
                <p className="sub grow">
                  {hhmm(String(r.started_at))}
                  {
                    r.duration_min
                      ? ` · ${String(r.duration_min)}분쯤`
                      : ' · 얼마나 오래인지 모름' /* I-020: 묻지 않은 기록(아이 폰)도 */
                  }{' '}
                  · {r.entered_by === who.person ? '직접 적음' : `${josa(writerName(String(r.entered_by)), '가')} 대신`}
                  {/* D-065: S3 '끝났어요'로 걸린 시간만 적은 것은 고침이 아님(시간 잰 기록은 한 번 더 써짐) */}
                  {Number(r.version ?? 1) >
                  (r.timer_started_at && r.duration_min !== null && r.duration_min !== undefined ? 2 : 1)
                    ? r.updated_by && r.updated_by !== r.entered_by
                      ? ` · 고침(${writerName(String(r.updated_by))})` // DEC-018 ①: 처음 적은 사람 + 고친 사람
                      : ' · 고침'
                    : ''}
                </p>
                {props.visit && (
                  <button className="btn text" onClick={props.visit}>
                    진료 한 장 보기
                  </button>
                )}
                <button className="btn text" onClick={() => setEditRec(r)}>
                  고치기
                </button>
              </div>
            </div>
          ))}
          <p className="section">
            약 {taken}/{doses.length}
          </p>
          <div className="group">
            {doses.length === 0 && <p className="sub pad">이날 먹을 약이 없었어요</p>}
            {doses.map((d) => (
              <button
                key={d.id}
                className="row dose-row med-row list-row"
                disabled={notCome(d, nowDate().getTime())}
                onClick={() => setFixDose(d)}
              >
                <span className="when big">{hhmm(d.plannedAt)}</span>
                <span className="grow">
                  {slotName(d)}
                  {howEntered(d.id) && <small className="sub"> · {howEntered(d.id)}</small>}
                  <PartialNote dose={d} />
                </span>
                <span className={d.status === 'taken' ? 'pill on' : 'pill'}>
                  {d.status === 'taken'
                    ? `먹었어요${takenOf(d.id) ? ` · ${hhmm(takenOf(d.id)!)}` : ''}` // I-054
                    : d.status === 'not_taken'
                      ? '안 먹어요'
                      : notCome(d, nowDate().getTime())
                        ? '미등록(아직 안 옴)'
                        : d.status === 'postponed'
                          ? '미룸'
                          : '기록이 아직 없어요'}
                </span>
              </button>
            ))}
          </div>
          {doses.length > 0 && <p className="sub">약 줄을 누르면 기록을 고치거나 더해요</p>}
          {prn.length > 0 && (
            <>
              <p className="section">필요할 때 약</p>
              <div className="group">
                {[...prn].reverse().map((x) => (
                  <div key={x.id} className="row dose-row" data-testid="R1-prn">
                    <span className="when big">{hhmm(String(x.taken_at))}</span>
                    <span className="grow">
                      {String(prnMeds.find((m) => m.id === x.medication_id)?.name ?? '필요할 때 약')}
                      {Boolean(x.entered_by) && x.entered_by !== who.person && (
                        <small className="sub"> · {josa(writerName(String(x.entered_by)) || '가족', '가')} 대신</small>
                      )}
                    </span>
                    <span className="pill on">먹었어요</span>
                  </div>
                ))}
              </div>
            </>
          )}
          {health.length > 0 && (
            <>
              <p className="section">몸 · 물 · 잠</p>
              <div className="card">{health.join(' · ')}</div>
            </>
          )}
          {memos.length > 0 && (
            <>
              <p className="section">메모</p>
              {memos.map((m) => (
                <div key={m.id} className="card">
                  <span className="sub">{hhmm(String(m.created_at ?? ''))}</span>
                  <div>{String(m.body)}</div>
                </div>
              ))}
            </>
          )}
        </>
      )}
      {editRec && <RecordEdit rec={editRec} words={words} onClose={() => setEditRec(null)} />}
      {fixDose && (
        <Sheet title={`${slotName(fixDose)} · ${hhmm(fixDose.plannedAt)}`} onClose={() => setFixDose(null)}>
          <button
            className="btn answer"
            onClick={() => {
              setPickTime(fixDose)
              setFixDose(null)
            }}
          >
            {who.via === 'self' ? '먹었어요' : '먹였어요'} · 시각 고르기
          </button>
          <button
            className="btn"
            onClick={async () => {
              await app.store.answer(fixDose.id, 'not_taken', { personId: who.person })
              app.bump()
              setFixDose(null)
            }}
          >
            안 먹었어요
          </button>
          <PartialButton
            dose={fixDose}
            personId={who.person}
            label="일부만 먹었어요 · 약 고르기"
            onDone={() => setFixDose(null)}
          />
          <p className="sub">고른 시각대로 남아요 · 예정과 2시간 넘게 차이 나면 '나중에 적음'으로 표시돼요</p>
        </Sheet>
      )}
      {pickTime && (
        <TakenTimeSheet
          dose={pickTime}
          current={takenOf(pickTime.id)}
          onClose={() => setPickTime(null)}
          onPick={async (iso) => {
            await takenAt(app.store, pickTime, iso, who.person)
            app.bump()
            setPickTime(null)
          }}
        />
      )}
    </Screen>
  )
}

/** R3 몸 기록 고치기: 세기 · 시작 시각(그날 안, 지금보다 뒤 불가) · 얼마나 오래 · 지우기(두 번 확인) */
function RecordEdit(props: { rec: Row; words: { value: string; label: string; n: number }[]; onClose: () => void }) {
  const app = useApp()
  const r = props.rec
  const start = new Date(String(r.started_at))
  const [word, setWord] = useState(String(r.severity_word))
  const [time, setTime] = useState(
    `${String(start.getHours()).padStart(2, '0')}:${String(start.getMinutes()).padStart(2, '0')}`,
  )
  const firstTime = `${String(start.getHours()).padStart(2, '0')}:${String(start.getMinutes()).padStart(2, '0')}`
  const firstDur =
    r.duration_unknown || r.duration_min === null || r.duration_min === undefined ? -1 : Number(r.duration_min) // D-053: 없으면 30으로 채우지 않음
  const [dur, setDur] = useState<number>(firstDur)
  const [sure, setSure] = useState(false)
  // I-009: 바뀐 것이 없으면 저장하지 않는다('고침' 표시가 붙지 않게)
  const same = word === String(r.severity_word) && time === firstTime && dur === firstDur
  const at = () => {
    const [h, m] = time.split(':').map(Number)
    const d = new Date(`${String(r.local_date)}T00:00`)
    d.setHours(h, m, 0, 0)
    return d
  }
  const future = at() > nowDate()
  async function save() {
    const w = props.words.find((x) => x.value === word)!
    await app.store.write('symptom_record', {
      id: r.id,
      severity: w.n,
      severity_word: w.value,
      started_at: at().toISOString(),
      duration_min: dur === -1 ? null : dur,
      duration_unknown: dur === -1,
      // D-121: 서버에 한 번도 올라가지 않은 줄(이 폰에서만 쓰는 '나' 등)은 서버가 판을 올려 주지 않으므로
      // 폰에서 판을 하나 올려 '고침'이 보이게 한다. 서버는 이 열을 받지 않는다(SERVER_COLUMNS)
      ...(Number(r.seq ?? 0) === 0 ? { version: Number(r.version ?? 1) + 1 } : {}),
    })
    app.bump()
    props.onClose()
  }
  async function remove() {
    await app.store.write('symptom_record', { id: r.id }, { delete: true })
    app.bump()
    props.onClose()
  }
  return (
    <Sheet title={`${String(r.place_name)} 기록 고치기`} onClose={props.onClose}>
      <p className="section">얼마나 아팠는지</p>
      <Chips options={props.words.map((w) => ({ value: w.value, label: w.label }))} value={word} onChange={setWord} />
      <p className="section">언제부터</p>
      <input
        className="field time"
        type="time"
        aria-label="시작 시각"
        value={time}
        onChange={(e) => e.target.value && setTime(e.target.value)}
      />
      {future && <p className="notice">지금보다 뒤 시각은 못 골라요</p>}
      <p className="section">얼마나 오래</p>
      <Chips
        options={[
          { value: 10, label: '10분' },
          { value: 30, label: '30분' },
          { value: 60, label: '1시간' },
          { value: 120, label: '2시간' },
          { value: -1, label: '모름' },
        ]}
        value={dur}
        onChange={setDur}
      />
      <button className="btn primary" disabled={future || same} onClick={save}>
        고친 대로 저장
      </button>
      {same && <p className="sub">바꾼 것이 없어요</p>}
      {sure ? (
        // I-048: X8처럼 지우지 않을 길도 함께
        <div className="row" style={{ gap: 8 }}>
          <button className="btn" data-testid="R3-remove-yes" onClick={remove}>
            정말 지울게요
          </button>
          <button className="btn text grow" data-testid="R3-remove-no" onClick={() => setSure(false)}>
            그대로 둘게요
          </button>
        </div>
      ) : (
        <button className="btn text" onClick={() => setSure(true)}>
          이 기록 지우기
        </button>
      )}
      <p className="sub">고친 기록에는 '고침'이 함께 남아요</p>
    </Sheet>
  )
}
