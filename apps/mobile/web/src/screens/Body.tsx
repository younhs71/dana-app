import { writeLine } from '../data/recordLines'
import { answerAll } from '../data/twins'
import { ProxyOff } from '../ui/ProxyOff'
import { useLook } from '../ui/look'
import { useEffect, useRef, useState } from 'react'
import { nameOf, useApp, useCanWrite, useWriteState, useRows, useWriterName } from '../app/context'
import { healthOfDay } from '../data/health'
import { addPlace, inOrder, placeKey, plainEtc, twoRows } from '../data/places'
import { shown } from '../data/rows'
import { placePickOn } from '../app/switches'
import { addDays, hhmm, monthDay, sayTime, sev } from '../app/time'
import type { Dose, Row } from '../bridge/core'
import { newId, todayIso } from '../data/store'
import { fillText } from '../data/settings'
import { useBack } from '../ui/back'
import { useLeaveGuard } from '../ui/leave'
import { Badge, Chips, ICONS, PEN, Screen, Sheet, TestScope, useGuide } from '../ui/kit'
import { FamilyCallButton, useFamilyPhones } from './Phones'
import { PutOnSheet } from './SheetItems'
import { SickCard, SickCardEdit } from './SickCard'
import { PlaceLists, PlaceSearch, useFitFirst, usePlaceBook, WhySheet } from './Places'
import { notCome, slotName, takenAt, TakenTimeSheet, useDoses } from './Dose'
import { Calendar } from './Records'
import { PeriodView, RangeSheet, rangeText, type Tab } from './History'
import { dayChip, sunday, type Range } from '../data/history'
import { josa } from '../app/josa'
import { PartialButton, PartialNote } from './Partial'
import { PersonChips } from './PersonChips'
import { MediaLine, PickedRow, PickSheet, usePicked } from './SymptomMedia'
import { canCapture, undoKeep, useSymptomMedia, writeMediaNote } from '../data/symptomMedia'
import { nowDate } from '../app/clock'
import { TimeSheet } from '../ui/TimeSheet'
import { SeverityHelp } from '../ui/SeverityHelp'
import { ampmLabel, fromMin, toMin } from '../app/timePick'
import {
  clockOf,
  DIRECT,
  endAt,
  endChip,
  firstEnd,
  DAY,
  dayText,
  LASTED,
  lastedFor,
  lastedText,
  minutesBetween,
  SHORT_MIN,
  spanText,
  STARTED,
  tooLong,
  wokeAt,
  UNKNOWN,
} from '../data/lasted'
import { CIcon } from '../ui/colorIcons'

/** 세기: 저장은 1~5 하나, 고른 말도 남긴다(R11·B5-2) */
export const WORDS: Record<string, { value: string; label: string; n: number }[]> = {
  adult5: [
    { value: 'a1', label: '1 약함', n: 1 },
    { value: 'a2', label: '2 중간', n: 2 },
    { value: 'a3', label: '3 심함', n: 3 },
    { value: 'a4', label: '4 매우 심함', n: 4 },
    { value: 'a5', label: '5 극심', n: 5 },
  ],
  child3: [
    { value: 'c_little', label: '조금', n: 1 },
    { value: 'c_much', label: '많이', n: 3 },
    { value: 'c_very', label: '아주 많이', n: 5 },
  ],
  // 전에 적은 기록을 읽는 데만 쓴다(새로 고르지 않음)
  elder3: [
    { value: 'e_little', label: '조금', n: 1 },
    { value: 'e_quite', label: '꽤', n: 3 },
    { value: 'e_much', label: '많이', n: 5 },
  ],
}

/** 새로 고를 때 보이는 말. 전에 어르신 3칸(elder3)으로 정해진 사람도 어른과 같은 5단계(명세 v4.84 ②) */
export const wordsOf = (scale: unknown) => (scale === 'child3' ? WORDS.child3 : WORDS.adult5)

/** D-617-09: 대화방 기록 줄 '아픈 곳 기록 · 머리 · 심함 3/5 1:31 기록됨'(세기를 안 골랐으면 곳만) */
export function symptomLine(r: Row): string {
  const found = Object.values(WORDS)
    .flat()
    .find((x) => x.value === r.severity_word)
  const n = r.severity ?? found?.n
  const w = n === undefined ? '' : sev({ ...r, severity: n })
  const t = r.created_at ? hhmm(String(r.created_at)) : ''
  return `아픈 곳 기록 · ${[String(r.place_name ?? '아픈 곳'), w].filter(Boolean).join(' · ')}${t ? ` ${t}` : ''} 기록됨`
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

/** S1 · R3 '얼마나 오래' → 직접 ›: 끝난 시각(TP1c, 시작보다 뒤 ~ 지금) */
function EndSheet(props: { start: Date; end: Date | null; onPick: (end: Date) => void; onClose: () => void }) {
  const now = nowDate()
  return (
    <TimeSheet
      title="언제 나았어요?"
      sub={`시작(${ampmLabel(clockOf(props.start))})보다 뒤, 지금까지만 골라요`}
      value={(props.end && clockOf(props.end)) ?? firstEnd(props.start, now) ?? clockOf(now)}
      allow={(t) => endAt(props.start, t, now) !== null}
      onClose={props.onClose}
      onPick={(t) => {
        const end = endAt(props.start, t, now)
        if (end) props.onPick(end)
        else props.onClose()
      }}
    />
  )
}

/**
 * S1 아픈 곳 기록: 곳 · 세기만 고르면 기록하기(3번 안). 중요 증상 곳이면 S3.
 * 2차 G7(B4 v0.81 S1): 전체 화면 대신 지금 화면(대화방·홈) 위 아래 시트. 화면 이름표(S1-…)는 그대로
 */
export function SymptomRecord(props: SymptomProps) {
  // D-1226-28: 대신 적기가 꺼진 보호자는 적기 전에 이유를 알려 준다(적어도 저장되지 않던 것)
  return useWriteState() === 'no' ? <ProxyOff onClose={props.onBack} /> : <SymptomForm {...props} />
}

interface SymptomProps {
  /** 지난 날에 더하기(홈 어제): YYYY-MM-DD. 시각을 꼭 고르고, 중요 증상 시간은 재지 않는다 */
  day?: string
  /** 지난 날에 더한 뒤(기록 줄) */
  onAdded?: (place: string, startedAt: string) => void
  onBack: () => void
  onImportant: (recordId: string) => void
  editList: () => void
}

function SymptomForm(props: SymptomProps) {
  const app = useApp()
  const who = useWho()
  // 아픈 곳 고르기(명세 v4.110): 처음이면 병과 약에 맞추고, '그 밖 ›'은 적는 시트(S1o)로
  const pickOn = placePickOn()
  const fit = useFitFirst(who.person)
  const { book, tips } = usePlaceBook(who.person)
  const allPlaces = useRows('symptom_place', { person_id: who.person }, 'sort_order')
  /** S1o에서 적은 곳. 목록에는 기록하기를 누를 때 더한다 */
  const [wrote, setWrote] = useState<{ row: Row; keep: boolean } | null>(null)
  /** '그 밖 ›'에서 고른 곳: 두 줄 안에 늘 보이게 */
  const [found, setFound] = useState<string | null>(null)
  const [finding, setFinding] = useState(false)
  const [why, setWhy] = useState(false)
  const listed = pickOn ? inOrder(allPlaces).filter((x) => shown(x) && !plainEtc(x)) : allPlaces.filter(shown)
  const places = wrote && !listed.some((x) => x.id === wrote.row.id) ? [...listed, wrote.row] : listed
  const { tiles, rest } = pickOn ? twoRows(places, found) : { tiles: places, rest: [] }
  const [place, setPlace] = useState<string | null>(null)
  const [word, setWord] = useState<string | null>(null)
  const [ago, setAgo] = useState(0)
  // '직접 ›' → TP1c 시각 고르기(오늘 · 지난 시각만)
  const [at, setAt] = useState<string | null>(null)
  const [pickWhen, setPickWhen] = useState(false)
  // 손대지 않으면 '잠깐'(희성님 12/25, D-053 '모름' 대체). 직접 고르면 끝난 때를 들고 있다가 끝 − 시작으로 저장
  const [lasted, setLasted] = useState(SHORT_MIN)
  const [end, setEnd] = useState<Date | null>(null)
  /** '얼마나 오래'를 직접 골랐는지. 골랐으면 시작을 바꿔도 그대로 둔다 */
  const [ownLast, setOwnLast] = useState(false)
  const [pickEnd, setPickEnd] = useState(false)
  const [needSev, setNeedSev] = useState(false)
  const [photoHint, setPhotoHint] = useState(false)
  const media = usePicked()
  const [picking, setPicking] = useState(false)
  const [mediaFail, setMediaFail] = useState(false)
  const [saveFail, setSaveFail] = useState(false)
  const { tryLeave, guard } = useLeaveGuard(Boolean(place || word || media.any))
  const [card, setCard] = useState<Row | null>(null)
  const p = places.find((x) => x.id === place)
  const words = wordsOf(who.scale)
  // D-106 · FR-PLT-007 '한 단계씩 천천히': 곳 → 얼마나 → 언제를 한 화면에 하나씩(큰 글자 · 큰 버튼)
  const past = props.day
  const look = useLook()
  const step = look.view === 'step' && !past
  const stage: 'place' | 'sev' | 'when' = !p ? 'place' : !word ? 'sev' : 'when'
  const showPlace = !step || stage === 'place'
  const showSev = !step || stage === 'sev'
  const showWhen = !step || stage === 'when'

  const life = useRows('life_time', { person_id: who.person })
  const startOf = (a: number, t: string | null, now = nowDate()) => {
    if (!past && a === DAY) return wokeAt(life, now)
    if (!past && (a !== DIRECT || !t)) return new Date(now.getTime() - a * 60_000)
    const d = past ? new Date(`${past}T00:00`) : new Date(now)
    if (!t) return d
    d.setHours(Math.floor(toMin(t) / 60), toMin(t) % 60, 0, 0)
    return d
  }
  const start = startOf(ago, at)
  /** 시작을 바꾸면 '얼마나 오래'도 지금까지로 따라 옮긴다. 직접 골랐으면 그대로 두되, 끝이 시작보다 앞서거나 지금을 넘으면 옮긴다 */
  function changeStart(a: number, t = at) {
    setAgo(a)
    setAt(t)
    const next = startOf(a, t)
    const now = nowDate()
    const bad = (end && minutesBetween(next, end) < 1) || tooLong(next, lasted, now) || lasted === DAY
    // '하루 종일'은 직접 고른 길이가 있어도 짝으로 바꾼다(명세 v4.157)
    if (a !== DAY && ownLast && !bad) return
    // 어제 기록은 지금까지 아팠다고 볼 수 없어 '잠깐'
    const to = past ? { min: SHORT_MIN, end: null } : lastedFor(a, next, now)
    setEnd(to.end)
    setLasted(to.min)
    setOwnLast(false)
  }

  const needAt = Boolean(past && !at)
  const recordGuide = useGuide(
    !p || !word || needAt,
    !p ? '어디가 아픈지 골라 주세요' : !word ? '얼마나 아픈지 골라 주세요' : '언제 아팠는지 골라 주세요',
    undefined,
    true,
  )
  async function save(important: boolean) {
    const now = nowDate()
    const started = startOf(ago, at, now)
    const until = lasted === DAY ? now : lasted === DIRECT ? end : null
    const minutes = until ? Math.max(1, minutesBetween(started, until)) : lasted
    // 검수 t1808 ①: 중요 증상은 세기 없이 바로 S3 — 고르지 않았으면 세기 모름(null), S3 끝난 뒤 물음
    const w = words.find((x) => x.value === word)
    const id = newId()
    let placeId = p!.id
    if (wrote?.row.id === placeId) {
      try {
        const opts = { id: placeId, visible: wrote.keep }
        placeId = (await addPlace(app.store, who.person, String(p!.name), opts)).id
      } catch {
        return setSaveFail(true)
      }
    }
    const row = {
      id,
      person_id: who.person,
      place_id: placeId,
      place_name: String(p!.name),
      severity: w?.n ?? null,
      severity_word: w?.value ?? null,
      started_at: (started > now ? now : started).toISOString(),
      timer_started_at: important ? now.toISOString() : null,
      duration_min: important ? null : minutes,
      duration_unknown: false,
      local_date: past ?? todayIso(now),
      entered_by: app.me,
      entered_via: who.via,
      created_at: now.toISOString(),
    }
    // 사진 · 동영상을 먼저 폰에 둔다: 못 두면 기록하지 않고 알려 다시 고르거나 빼게(두 번 적히지 않게)
    setMediaFail(false)
    setSaveFail(false)
    try {
      await media.attach(id)
    } catch {
      return setMediaFail(true)
    }
    try {
      await app.store.write('symptom_record', row)
    } catch {
      if (media.any) await undoKeep(id)
      media.setPicked({ photos: [], video: null })
      // D-1226-33: 폰에 못 적으면(저장 공간 가득 등) 알린다. 세기를 고른 기록의 실패는 모두 이 경우
      if (w) return setSaveFail(true)
      setNeedSev(true)
      return
    }
    if (media.any && app.me) await writeMediaNote(app.store, { person: who.person!, me: app.me, recordId: id })
    app.bump()
    if (past) {
      props.onAdded?.(String(p!.name), row.started_at)
      props.onBack()
    } else if (important) props.onImportant(id)
    else if (p!.sick_card || p!.guide) setCard(p!)
    else props.onBack()
  }

  return (
    <TestScope id="S1">
      <Sheet
        title={
          past
            ? '어제 어디가 아팠어요?'
            : step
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
        action={
          <button className="sheet-edit" onClick={() => tryLeave(props.editList)}>
            아픈 곳 목록 고치기
          </button>
        }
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
        {!pickOn && places.length === 0 && (
          <p className="notice" role="status" data-testid="S1-no-place">
            보이는 아픈 곳이 없어요 · 위 '아픈 곳 목록 고치기'에서 보이기를 켜 주세요
          </p>
        )}
        {showPlace && fit.fitted && (
          <div className="pl-tip" data-testid="S1-tip">
            <span>적어 주신 병과 약에 맞춰 골랐어요</span>
            <button onClick={() => setWhy(true)}>왜 이 곳인가요? ›</button>
          </div>
        )}
        {showPlace && !fit.ready && <div className="pl-wait" aria-busy="true" />}
        {showPlace && fit.ready && (
          <div className="tiles" role="group" aria-label="어디">
            {tiles.map((x) => (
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
            {pickOn && (
              <button className="tile" data-testid="S1-etc" onClick={() => setFinding(true)}>
                그 밖 ›
              </button>
            )}
          </div>
        )}
        {why && (
          <WhySheet names={listed.map((x) => String(x.name))} book={book} tips={tips} onClose={() => setWhy(false)} />
        )}
        {finding && (
          <PlaceSearch
            person={who.person}
            rows={allPlaces}
            rest={rest}
            onClose={() => setFinding(false)}
            onPick={(name, keep) => {
              const have = allPlaces.find((x) => !x.deleted_at && placeKey(x.name) === placeKey(name))
              const row = have ?? { id: newId(), name }
              if (!have || !shown(have)) setWrote({ row, keep })
              setPlace(row.id)
              setFound(row.id)
              setFinding(false)
            }}
          />
        )}
        {Boolean(p?.important) && !past && (
          <button className="imp-note" data-testid="S1-important" onClick={() => save(true)}>
            {josa(p?.name, '는')} 중요 증상이에요 → 중요 증상으로 기록하기 ›
          </button>
        )}
        {needSev && !word && <p className="notice">이 앱 판에서는 세기를 먼저 골라 주세요</p>}
        {showSev && (
          <div>
            <div className="sev-head">
              <p className="sym-label">얼마나</p>
              {words.length === 5 && <SeverityHelp />}
            </div>
            <div className={words.length === 5 ? 'level5' : 'scale'}>
              {words.map((w) => (
                <button
                  key={w.value}
                  className={[words.length === 5 ? `lv${w.n}` : '', word === w.value ? 'on' : '']
                    .filter(Boolean)
                    .join(' ')}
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
        {showWhen && past && (
          <div>
            <p className="sym-label">어제 몇 시부터?</p>
            <button className="field filled pick" data-testid="S1-past-time" onClick={() => setPickWhen(true)}>
              <span>{at ? ampmLabel(at) : '시각 고르기 ›'}</span>
              {PEN}
            </button>
            {pickWhen && (
              <TimeSheet
                title="어제 몇 시부터 아팠어요?"
                value={at ?? '12:00'}
                onClose={() => setPickWhen(false)}
                onPick={(t) => {
                  changeStart(DIRECT, t)
                  setPickWhen(false)
                }}
              />
            )}
          </div>
        )}
        {showWhen && !past && (
          <div>
            <p className="sym-label">언제부터</p>
            <Chips
              name="from"
              options={[
                ...STARTED,
                { value: DAY, label: '하루 종일' },
                { value: DIRECT, label: ago === DIRECT && at ? `${ampmLabel(at)} ›` : '직접 ›' },
              ]}
              value={ago}
              onChange={(v) => (v === DIRECT ? setPickWhen(true) : changeStart(v))}
            />
            {pickWhen && (
              <TimeSheet
                title="언제부터 아팠어요?"
                sub={`지금(${ampmLabel(nowHm())})보다 뒤 시각은 못 골라요`}
                value={at ?? fromMin(Math.floor(toMin(nowHm()) / 5) * 5)}
                max={nowHm()}
                onClose={() => setPickWhen(false)}
                onPick={(t) => {
                  changeStart(DIRECT, t)
                  setPickWhen(false)
                }}
              />
            )}
          </div>
        )}
        {showWhen && (
          <div>
            <p className="sym-label">얼마나 오래</p>
            <Chips
              name="lasted"
              options={[
                // 시작이 '하루 종일'이면 길이도 거기에 고정, 시작을 바꿔야 풀린다
                ...LASTED.map((x) => ({ ...x, off: ago === DAY || tooLong(start, x.value, nowDate()) })),
                ...(past ? [] : [{ value: DAY, label: '하루 종일' }]),
                {
                  value: DIRECT,
                  label: lasted === DIRECT && end ? endChip(end) : '직접 ›',
                  // 방금 시작이면 끝을 고를 구간이 없음
                  off: ago === DAY || !firstEnd(start, nowDate()) || Boolean(past && !at),
                },
              ]}
              value={lasted}
              onChange={(v) => {
                if (v === DIRECT) return setPickEnd(true)
                // 하루 종일은 시작도 일어난 시각으로. 시작을 다시 바꾸면 길이도 따라 옮긴다
                if (v === DAY) {
                  setAgo(DAY)
                  setAt(null)
                }
                setLasted(v)
                setEnd(null)
                setOwnLast(v !== DAY)
              }}
            />
            {lasted === DAY && (
              <p className="sym-span" data-testid="S1-day">
                {dayText(start, nowDate())}
              </p>
            )}
            {lasted === DIRECT && end && (
              <p className="sym-span" data-testid="S1-span">
                {spanText(minutesBetween(start, end))} 동안
              </p>
            )}
            {pickEnd && (
              <EndSheet
                start={start}
                end={end}
                onClose={() => setPickEnd(false)}
                onPick={(d) => {
                  setEnd(d)
                  setLasted(DIRECT)
                  setOwnLast(true)
                  setPickEnd(false)
                }}
              />
            )}
          </div>
        )}
        {showWhen && !picking && <PickedRow picked={media.picked} onChange={media.setPicked} />}
        {showWhen && recordGuide.note}
        {showWhen && (
          <div className="row sym-foot">
            {/* D-046 S1 사진 자리(기록하기 옆 아이콘) → S1m 사진 · 동영상 더하기(FR-SYE-006). 옛 APK는 안내만 */}
            <button
              className="btn sq"
              data-testid="S1-photo"
              aria-label="사진 · 동영상 더하기"
              onClick={() => (canCapture() ? setPicking(true) : setPhotoHint(true))}
            >
              <Badge d={ICONS.camera} small />
            </button>
            <button
              className="btn pri grow"
              {...recordGuide.button}
              onClick={() => {
                if (!recordGuide.blocked()) void save(false)
              }}
            >
              {past ? '어제 기록으로 남기기' : '기록하기'}
            </button>
          </div>
        )}
        {photoHint && (
          <p className="notice" role="status" data-testid="S1-photo-hint">
            사진 · 동영상은 앱을 업데이트하면 쓸 수 있어요
          </p>
        )}
        {picking && <PickSheet picked={media.picked} onChange={media.setPicked} onClose={() => setPicking(false)} />}
        {saveFail && (
          <p className="notice" role="alert" data-testid="S1-save-fail">
            저장하지 못했어요 · 폰 저장 공간을 확인하고 다시 눌러 주세요
          </p>
        )}
        {mediaFail && (
          <p className="notice" role="alert" data-testid="S1-media-fail">
            사진 · 동영상을 저장하지 못했어요 · 폰 저장 공간을 확인하거나 빼고 기록해 주세요
          </p>
        )}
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
  const words = wordsOf(scale)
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
          {/* 수정 리스트(희성님 12/19 승인) · UT-S3-05: 와이어프레임 문구 */}
          <p className="sub">급할 때 걸 번호의 가족에게 바로 전화해요</p>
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

export function PlaceList(props: { onBack: () => void }) {
  return placePickOn() ? <PlaceLists {...props} /> : <OldPlaceList {...props} />
}

/** 스위치 place_pick이 꺼진 폰의 아픈 곳 목록: 이름 · 중요 · 보이기 · 더하기 · 지우기(이름을 눌러). 지워도 적은 기록은 곳 이름째 남는다(R15) */
function OldPlaceList(props: { onBack: () => void }) {
  const app = useApp()
  const who = useWho()
  const can = useCanWrite(who.person)
  const denied = useWriteState(who.person) === 'no'
  const places = useRows('symptom_place', { person_id: who.person }, 'sort_order')
  const [name, setName] = useState('')
  const [edit, setEdit] = useState<Row | null>(null)
  const [drop, setDrop] = useState<Row | null>(null)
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
    <Screen id="S0" title="아픈 곳 목록 설정" onBack={props.onBack}>
      {denied && (
        <p className="notice" role="status" data-testid="S0-readonly">
          보기만이라 바꿀 수 없어요
        </p>
      )}
      <fieldset className="plain" disabled={!can}>
        <p className="why">의료진 안내에 따라 가족이 정해요. 중요로 고른 곳은 기록할 때 시간을 재요.</p>
        <div className="group">
          {places.map((p) => (
            <div key={p.id} className="row place-row">
              <button className="btn text grow place-name" data-testid="S0-name" onClick={() => setDrop(p)}>
                <strong>{String(p.name)}</strong> ›
              </button>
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
                sort_order: Math.max(-1, ...places.map((p) => Number(p.sort_order ?? 0))) + 1,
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
        {drop && (
          <Sheet title={`${josa(drop.name, '를')} 지울까요?`} onClose={() => setDrop(null)}>
            <p className="sub">목록에서 없어지고 되돌릴 수 없어요. 지금까지 적은 기록은 그대로 남아요.</p>
            <button
              className="btn warn"
              data-testid="S0-delete"
              onClick={async () => {
                await app.store.write('symptom_place', { id: drop.id }, { delete: true })
                app.bump()
                setDrop(null)
              }}
            >
              지울게요
            </button>
            <button className="btn text" onClick={() => setDrop(null)}>
              그대로 둘게요
            </button>
          </Sheet>
        )}
      </fieldset>
    </Screen>
  )
}

/** S8 밤 정리: 기록 없는 약만 + 오늘 몸. 낮 기록은 그대로(R13) */
export function NightClose(props: { onBack: () => void; onDone: () => void }) {
  return useWriteState() === 'no' ? <ProxyOff onClose={props.onBack} /> : <NightForm {...props} />
}

function NightForm(props: { onBack: () => void; onDone: () => void }) {
  const app = useApp()
  const who = useWho()
  const doses = useDoses()
  const [editRec, setEditRec] = useState<Row | null>(null)
  const today = todayIso()
  // D-1226-38: 머리글의 알람 시각은 이 폰의 밤 정리 설정(끄면 알람 말 없음)
  const device = useRows('device_setting', {})[0]
  const nightOn = device ? device.night_close_on !== false && device.night_close_on !== 0 : true
  const nightAt = sayTime(`${today}T${String(device?.night_close_time ?? '22:00').slice(0, 5)}:00`).replace(
    /:00$/,
    '시',
  )
  const nightHead = nightOn ? `${nightAt} 알람 · ` : ''
  const records = useRows('symptom_record', { person_id: who.person, local_date: today })
  const places = useRows('symptom_place', { person_id: who.person }, 'sort_order').filter(shown)
  const noneDay = useRows('no_symptom_day', { person_id: who.person, local_date: today })
  const [timeFor, setTimeFor] = useState<string | null>(null)
  const timeDose = doses.find((d) => d.id === timeFor) ?? null
  const [place, setPlace] = useState<string | null>(null)
  const words = wordsOf(who.scale)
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
    if (noneDay.length === 0) {
      await app.store.write('no_symptom_day', {
        id: newId(),
        person_id: who.person,
        local_date: today,
        entered_by: app.me,
        entered_via: 'night_close',
      })
      // 명세 v4.28 #5: '오늘 아픈 곳 없음 · 21:30 기록됨'
      await writeLine(app.store, { person: who.person, me: app.me, kind: 'no_pain', vals: {} })
    }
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
  const links = useRows('care_link', self ? null : { person_id: who.person })
  const call =
    String(links.find((l) => l.guardian_id === app.me && !l.deleted_at)?.guardian_name ?? '') ||
    nameOf(app.everybody, app.me)
  const [more, setMore] = useState(false)
  const short = (d: Dose) => slotName(d).replace(/ 약$/, '')
  const takenTime = (id: string) => {
    const t = occ.find((o) => o.id === id)?.taken_at
    return t ? `${hhmm(String(t))} ` : ''
  }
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
            {self ? `${nightHead}1분이면 끝나요` : `${nightHead}${josa(call, '가')} 대신 적어요`}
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
            <p className="nc-note">{josa(name, '가')} 적은 건 그대로 둬요</p>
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
                    await answerAll(app.store, d, 'not_taken', { personId: who.person, dose: d, me: app.me })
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
            await takenAt(app.store, timeDose, iso, who.person, app.me)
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
              낮에 적은 것: {hhmm(String(r.started_at))} {String(r.place_name)} · {sev(r)} (그대로 두고 더 적어요)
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
                {String(r.place_name)} · {sev(r)}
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

/** 일~토 한 주(이번 주는 오늘까지)면 '일별'로 본다 */
const isWeek = (r: Range, today: string) =>
  r.from === sunday(r.from) && r.to === (addDays(r.from, 6) > today ? today : addDays(r.from, 6))

/** R1 지난 기록 · 하루: 아픈 곳 카드가 먼저, 약은 한 줄(누가·시각) */
type Mode = 'day' | 'daily' | 'weekly' | 'custom' | 'visit'
/**
 * 지난 기록(R1 하루 + 기간 화면): 위 탭 전체 · 아픈 곳 · 약, 기간 오늘 · 일별 · 주별 · 기간 입력 · 지난 진료 뒤(화면명세 v4.92).
 * initial: 'week' = 전체 · 일별(홈 [지난 기록]) · 'trend' = 약 · 일별 · 'pain' = 아픈 곳 · 주별 · 'cal' = 달력
 */
export function DayRecords(props: {
  onBack: () => void
  visit?: () => void
  initial?: 'day' | 'week' | 'trend' | 'cal' | 'pain'
}) {
  const app = useApp()
  const who = useWho()
  const [date, setDate] = useState(todayIso())
  // I-021: 시작 시각순(적은 순이 아니라)
  const recs = [...useRows('symptom_record', { person_id: who.person, local_date: date })].sort((a, b) =>
    String(a.started_at).localeCompare(String(b.started_at)),
  )
  const media = useSymptomMedia(
    recs.map((r) => r.id),
    app.tick,
  )
  const none = useRows('no_symptom_day', { person_id: who.person, local_date: date })
  const doses = useDoses(date)
  // C6 메모: 그날(폰 시각 기준) 남긴 메모
  const memos = useRows('chat_message', { person_id: who.person, kind: 'memo' }, 'created_at desc', 200).filter(
    (m) => todayIso(new Date(String(m.created_at ?? ''))) === date,
  )
  const health = healthOfDay(useRows('health_log', { person_id: who.person, local_date: date }), date)
  const writerName = useWriterName(who.person)
  const [view, setView] = useState<'day' | 'cal'>(props.initial === 'cal' ? 'cal' : 'day')
  const [tab, setTab] = useState<Tab>(props.initial === 'trend' ? 'med' : props.initial === 'pain' ? 'pain' : 'all')
  const [mode, setMode] = useState<Mode>(
    props.initial === 'trend' || props.initial === 'week' ? 'daily' : props.initial === 'pain' ? 'weekly' : 'day',
  )
  const [end, setEnd] = useState(todayIso())
  const [custom, setCustom] = useState<Range | null>(null)
  const [rangeOpen, setRangeOpen] = useState(false)
  const [place, setPlace] = useState<string | null>(null)
  const [hospital, setHospital] = useState<string | null>(null)
  // 누르면 그것만(주 → 그 주, 날 → 그날): 뒤로(‹)는 앞 기간 화면으로
  const [trail, setTrail] = useState<{ mode: Mode; end: string; custom: Range | null; date: string }[]>([])
  // 지난 진료 뒤: 병원 · 진료과마다 가장 최근 지난 진료일(그 앞 진료가 있으면 '지난번 진료 사이'와 견줌)
  const visitRows = useRows('visit', { person_id: who.person }, 'starts_at desc', 40)
  const pastVisits = visitRows
    .filter((v) => !v.deleted_at)
    .map((v) => ({ name: String(v.hospital ?? '').trim(), on: todayIso(new Date(String(v.starts_at))) }))
    .filter((v) => v.on < todayIso())
  const hospitals = [...new Set(pastVisits.map((v) => v.name))]
  const pickedHospital = hospital !== null && hospitals.includes(hospital) ? hospital : (hospitals[0] ?? null)
  const myVisits = pastVisits.filter((v) => v.name === pickedHospital)
  const words = wordsOf(who.scale)
  const taken = doses.filter((d) => d.status === 'taken').length
  // R1 약 줄마다 어떻게 적었는지(직접·실시간 / 누가 대신 / 나중에 적음)
  const occ = useRows('dose_occurrence', { person_id: who.person, local_date: date })
  const howEntered = (id: string) => {
    const o = occ.find((x) => x.id === id)
    if (!o || !o.status) return ''
    if (o.entered_via === 'guardian' || (o.entered_by && o.entered_by !== who.person))
      // I-051: 대신 적은 것도 2시간 넘게 차이 나면 '나중에 적음'을 함께
      return `${josa(writerName(String(o.entered_by)), '가')} 대신${o.late_entry ? ' · 나중에 적음' : ''}`
    return o.late_entry ? '나중에 적음' : '직접 · 실시간'
  }
  const takenOf = (id: string) => {
    const t = occ.find((x) => x.id === id)?.taken_at
    return t ? String(t) : null
  }
  // R-1229-01: 먹은 회차는 실제 먹은 시각, 나머지는 약 시각 — 줄도 이 시각 순서로(와이어프레임 R1 '시간순')
  const lineAt = (d: Dose) => (d.status === 'taken' && takenOf(d.id)) || d.plannedAt
  const doseLines = [...doses].sort((a, b) => Date.parse(lineAt(a)) - Date.parse(lineAt(b)))
  // I-053: 그날 필요할 때 약(누가 적었는지)
  const prnMeds = useRows('medication', { person_id: who.person }).filter((m) => m.is_prn)
  const prn = useRows('prn_dose', { person_id: who.person }, 'taken_at desc', 200).filter(
    (x) => !x.deleted_at && todayIso(new Date(String(x.taken_at))) === date,
  )
  // D-1226-28: 대신 적기가 꺼진 보호자는 보기만(고치기 길 없음)
  const denied = useWriteState(who.person) === 'no'
  const [editRec, setEditRec] = useState<Row | null>(null)
  const [fixDose, setFixDose] = useState<Dose | null>(null)
  const [open, setOpen] = useState(true)
  // R1 날짜 줄: 그 주(일~토). 점 = 아픈 곳 기록(주황) · 기록 없는 약이 있는 날(회색 작은 점)
  const weekStart = addDays(date, -new Date(`${date}T00:00`).getDay())
  const week = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i))
  const today = todayIso()
  const weekRecs = useRows('symptom_record', { person_id: who.person }, 'local_date desc', 1000)
  const [noMed, setNoMed] = useState<Set<string>>(new Set())
  useEffect(() => {
    let live = true
    ;(async () => {
      const out = new Set<string>()
      for (const d of week) {
        if (d > today) continue
        const all = await app.store.doses(d, who.person)
        if (all.some((x) => !x.status && !notCome(x, nowDate().getTime()))) out.add(d)
      }
      if (live) setNoMed(out)
    })()
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.store, who.person, weekStart, today, app.tick])
  const pain = new Set(weekRecs.map((r) => String(r.local_date)))
  const [y, mo] = date.split('-').map(Number)
  const swipe = useRef(0)
  // 일별 = end가 든 한 주(일~토), 주별 = 그 주와 앞 3주. 아직 안 온 날은 세지 않는다
  const weekly = mode === 'weekly'
  const stepped = mode === 'daily' || weekly
  const span = weekly ? 28 : 7
  const lastSunday = sunday(end)
  const frame: Range = { from: addDays(lastSunday, weekly ? -21 : 0), to: addDays(lastSunday, 6) }
  const running = frame.to >= today
  const range: Range =
    mode === 'custom' && custom
      ? custom
      : mode === 'visit' && myVisits[0]
        ? { from: myVisits[0].on, to: today }
        : { from: frame.from, to: running ? today : frame.to }
  // 다 안 지난 주는 앞 기간도 같은 날 수만 견준다(이번 주 일~수 ↔ 지난주 일~수)
  const prevRange: Range | null | undefined =
    mode === 'visit'
      ? myVisits[1]
        ? { from: myVisits[1].on, to: addDays(myVisits[0].on, -1) }
        : null
      : stepped
        ? { from: addDays(range.from, -span), to: addDays(range.to, -span) }
        : undefined
  const prevName =
    mode === 'visit'
      ? '지난번'
      : mode === 'custom'
        ? '앞 기간'
        : weekly
          ? '앞 4주'
          : lastSunday === sunday(today)
            ? '지난주'
            : '앞 주'
  const prevHead = !stepped || !running ? prevName : weekly ? '앞 4주 같은 날수' : `${prevName} 같은 요일까지`
  const remember = () => setTrail((t) => [...t, { mode, end, custom, date }])
  const goMode = (m: Mode) => {
    if (m === 'custom') return setRangeOpen(true)
    // 날짜가 보이는 칩('12/24')을 다시 누르면 오늘로
    if (m === 'day' && mode === 'day' && view === 'day') setDate(today)
    setTrail([])
    setEnd(today)
    setMode(m)
    setView('day')
  }
  const shift = (n: number) => {
    const to = addDays(lastSunday, span * n)
    setEnd(to > today ? today : to)
  }
  const back = () => {
    const last = trail[trail.length - 1]
    if (!last) return props.onBack()
    setTrail(trail.slice(0, -1))
    setMode(last.mode)
    setEnd(last.end)
    setCustom(last.custom)
    setDate(last.date)
    setView('day')
  }
  const goWeek = (n: number) => {
    const to = addDays(date, 7 * n)
    setDate(to > today ? today : to)
  }
  return (
    <Screen
      id="R1"
      title="지난 기록"
      onBack={back}
      right={
        <button className="r1-cal" aria-label="달력" data-testid="R1-cal" onClick={() => setView('cal')}>
          <CIcon name="calendar" className="cic-28" />
        </button>
      }
    >
      <PersonChips />
      <div className="hx-tabs" role="tablist" aria-label="무엇을 볼까요">
        {(
          [
            ['all', '전체'],
            ['pain', '아픈 곳'],
            ['med', '약'],
          ] as [Tab, string][]
        ).map(([v, l]) => (
          <button key={v} role="tab" aria-selected={tab === v} data-testid={`HX-tab-${v}`} onClick={() => setTab(v)}>
            {l}
          </button>
        ))}
      </div>
      <Chips
        name="span"
        className="hx-spans"
        options={[
          { value: 'day' as Mode, label: dayChip(date, today) },
          { value: 'daily' as Mode, label: '일별' },
          { value: 'weekly' as Mode, label: '주별' },
          { value: 'custom' as Mode, label: '기간 입력' },
          // 지난 진료가 없으면 버튼을 숨김(v4.35)
          ...(myVisits.length ? [{ value: 'visit' as Mode, label: '지난 진료 뒤' }] : []),
        ]}
        value={view === 'cal' ? null : mode}
        onChange={goMode}
      />
      {view === 'cal' && (
        <Calendar
          person={who.person}
          pick={(d) => {
            setDate(d)
            setMode('day')
            setView('day')
          }}
        />
      )}
      {view === 'day' && mode !== 'day' && (
        <div
          className="hx-period"
          onTouchStart={(e) => (swipe.current = e.changedTouches[0].clientX)}
          onTouchEnd={(e) => {
            const dx = e.changedTouches[0].clientX - swipe.current
            const onCal = (e.target as HTMLElement).closest?.('.hx-cal-grid')
            // 앞으로는 아직 안 지난 기간까지만
            if (!onCal && stepped && Math.abs(dx) > 80 && (dx > 0 || !running)) shift(dx > 0 ? -1 : 1)
          }}
        >
          {mode === 'visit' && hospitals.length > 1 && (
            <div className="chips hx-hospitals">
              {hospitals.map((h) => (
                <button
                  key={h}
                  className={h === pickedHospital ? 'chip s on' : 'chip s'}
                  aria-pressed={h === pickedHospital}
                  onClick={() => setHospital(h)}
                >
                  {h || '병원 이름 없음'} · {Number(pastVisits.find((v) => v.name === h)!.on.slice(5, 7))}/
                  {Number(pastVisits.find((v) => v.name === h)!.on.slice(8))}
                </button>
              ))}
            </div>
          )}
          {stepped ? (
            <div className="hx-pline">
              <button aria-label={weekly ? '이전 4주' : '이전 주'} data-testid="HX-prev" onClick={() => shift(-1)}>
                ‹
              </button>
              <button className="range" data-testid="HX-range" onClick={() => setRangeOpen(true)}>
                {rangeText(range)} ▾
              </button>
              <button
                aria-label={weekly ? '다음 4주' : '다음 주'}
                data-testid="HX-next"
                disabled={running}
                onClick={() => shift(1)}
              >
                ›
              </button>
            </div>
          ) : (
            <button
              className="hx-pline-text"
              data-testid="HX-range"
              onClick={() => mode === 'custom' && setRangeOpen(true)}
            >
              {mode === 'visit'
                ? `${monthDay(range.from)} 진료 뒤 ~ 오늘 · ${Math.round((Date.parse(range.to) - Date.parse(range.from)) / 86_400_000) + 1}일`
                : `${rangeText(range)} · ${Math.round((Date.parse(range.to) - Date.parse(range.from)) / 86_400_000) + 1}일 · 바꾸기 ›`}
            </button>
          )}
          <PeriodView
            person={who.person}
            tab={tab}
            range={range}
            prev={prevRange}
            prevName={prevName}
            prevHead={prevHead}
            frame={stepped ? frame : undefined}
            place={place}
            setPlace={(p) => {
              setPlace(p)
              if (p) setTab('pain')
            }}
            pickRange={(r) => {
              remember()
              if (isWeek(r, today)) {
                setEnd(r.to)
                setMode('daily')
              } else {
                setCustom(r)
                setMode('custom')
              }
            }}
            pickDay={(d) => {
              remember()
              setDate(d)
              setMode('day')
            }}
            visit={props.visit}
            visitButton={mode === 'visit'}
            openPain={() => {
              setPlace(null)
              setTab('pain')
            }}
          />
        </div>
      )}
      {rangeOpen && (
        <RangeSheet
          initial={range}
          onClose={() => setRangeOpen(false)}
          onPick={(r) => {
            setRangeOpen(false)
            setTrail([])
            setView('day')
            if (r.from === r.to) {
              setDate(r.from)
              setMode('day')
            } else if (isWeek(r, today)) {
              setEnd(r.to)
              setMode('daily')
            } else {
              setCustom(r)
              setMode('custom')
            }
          }}
        />
      )}
      {view === 'day' && mode === 'day' && (
        <>
          {app.persons.length >= 2 && who.person !== app.me && (
            <div className="card r1-week" data-testid="GM3-week">
              <b>{nameOf(app.persons, who.person)} · 이번 주 아픈 정도</b>
              <div className="r2-bars" aria-label="이번 주 아픈 정도">
                {week.map((d) => {
                  const day = weekRecs.filter((r) => String(r.local_date) === d)
                  const n = day.length
                    ? Math.max(
                        ...day.map((r) => (r.severity === null || r.severity === undefined ? 2 : Number(r.severity))),
                      )
                    : 0
                  return (
                    <div key={d} className="bar">
                      <i
                        className={`lv${n >= 4 ? 4 : n >= 3 ? 3 : n >= 2 ? 2 : n > 0 ? 1 : 0}`}
                        style={{ height: `${n * 20}%` }}
                      />
                      <small>{'일월화수목금토'[week.indexOf(d)]}</small>
                    </div>
                  )
                })}
              </div>
              <small className="sub">주황이 진할수록 많이 아픔 · 빈칸은 기록 없음</small>
            </div>
          )}
          <div className="r1-month">
            <button className="r1-ym" data-testid="R1-month" onClick={() => setView('cal')}>
              {y}년 {mo}월 ▾
            </button>
            <span className="r1-swipe">
              <button onClick={() => goWeek(-1)}>‹ 밀어서 이전 주</button>
              {addDays(weekStart, 7) <= today && <button onClick={() => goWeek(1)}>다음 주 ›</button>}
            </span>
          </div>
          <div
            className="r1-days"
            role="radiogroup"
            aria-label="날짜"
            onTouchStart={(e) => (swipe.current = e.changedTouches[0].clientX)}
            onTouchEnd={(e) => {
              const dx = e.changedTouches[0].clientX - swipe.current
              if (Math.abs(dx) > 60) goWeek(dx > 0 ? -1 : 1)
            }}
          >
            {week.map((d) => (
              <button
                key={d}
                role="radio"
                aria-checked={d === date}
                disabled={d > today}
                className={d === date ? 'r1-day on' : 'r1-day'}
                onClick={() => setDate(d)}
              >
                {'일월화수목금토'[new Date(`${d}T00:00`).getDay()]}
                <b>{Number(d.slice(8))}</b>
                <i className={pain.has(d) ? 'mark pain' : 'mark'} />
                {noMed.has(d) && <i className="mark nomed" />}
              </button>
            ))}
          </div>
          <p className="r1-legend">
            <span className="pain">●</span> 아픈 곳 기록 · <span className="nomed">○</span> 기록 없는 약 · 빈칸은 '아픈
            곳 없었어요' 또는 안 적은 날
          </p>
          <h2 className="r1-date">
            {monthDay(date)} {'일월화수목금토'[new Date(`${date}T00:00`).getDay()]}요일
          </h2>
          {tab === 'all' && (
            <section className="card hx-glance" data-testid="R1-glance">
              <div className="hx-cells">
                <div>
                  <small>약</small>
                  <b>
                    {taken}/{doses.length}회
                  </b>
                </div>
                <div>
                  <small>아픈 곳</small>
                  <b>{recs.length}회</b>
                </div>
              </div>
            </section>
          )}
          {tab !== 'med' && recs.length === 0 && (
            <p className="sub">{none.length ? '아픈 곳 없었어요' : '아픈 곳 기록이 없어요'}</p>
          )}
          {(tab === 'med' ? [] : recs).map((r) => (
            <div key={r.id} className="r1-sick">
              <div className="row">
                <strong className="grow">
                  {String(r.place_name)} · {sayTime(String(r.started_at))}
                </strong>
                <span className="r1-sev">{sev(r)}</span>
              </div>
              <p className="sub">
                {
                  r.duration_min
                    ? lastedText(r.duration_min)
                    : '얼마나 오래인지 모름' /* I-020: 묻지 않은 기록(아이 폰)도 */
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
              <MediaLine recordId={r.id} media={media.get(r.id)} />
              <div className="r1-acts">
                {props.visit && <PutOnSheet record={r} open={props.visit} />}
                {!denied && (
                  <button className="btn xs" onClick={() => setEditRec(r)}>
                    고치기
                  </button>
                )}
              </div>
            </div>
          ))}
          {tab !== 'pain' && (
            <div className="card">
              <button className="r1-fold" aria-expanded={open} onClick={() => setOpen(!open)}>
                <b>
                  약 {taken}/{doses.length}
                  {doses.length > 0 && taken === doses.length ? ' · 다 먹었어요' : ''}
                </b>
                <span>펼침 {open ? '▴' : '▾'}</span>
              </button>
              {doses.length === 0 && <p className="sub">이날 먹을 약이 없었어요</p>}
              {open &&
                doseLines.map((d) => (
                  <button
                    key={d.id}
                    className="r1-dose"
                    disabled={denied || notCome(d, nowDate().getTime())}
                    onClick={() => setFixDose(d)}
                  >
                    <span className="when">{hhmm(lineAt(d))}</span>
                    <i className={d.status === 'taken' ? 'dot on' : 'dot'} aria-hidden />
                    <span className="grow">
                      {slotName(d)}
                      <PartialNote dose={d} />
                    </span>
                    <span className="how">
                      {d.status === 'taken'
                        ? howEntered(d.id) || '먹었어요' // 먹은 시각은 줄 앞에(R-1229-01)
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
              {open && doses.length > 0 && !denied && (
                <button
                  className="r1-more"
                  onClick={() =>
                    setFixDose(doses.find((d) => !d.status && !notCome(d, nowDate().getTime())) ?? doses[0])
                  }
                >
                  약 기록 고치기 · 더하기 ›
                </button>
              )}
            </div>
          )}
          {tab !== 'pain' && prn.length > 0 && (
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
          {tab === 'all' && health.length > 0 && (
            <>
              <p className="section">몸 · 물 · 잠</p>
              <div className="card">{health.join(' · ')}</div>
            </>
          )}
          {(tab === 'all' ? memos : []).map((m) => (
            <div key={m.id} className="card r1-memo">
              <span>메모 · {String(m.body)}</span>
              <span className="sub">{hhmm(String(m.created_at ?? ''))}</span>
            </div>
          ))}
        </>
      )}
      {editRec && <RecordEdit rec={editRec} words={words} onClose={() => setEditRec(null)} />}
      {fixDose && (
        <DoseFix
          dose={fixDose}
          person={who.person}
          via={who.via}
          me={app.me}
          takenAtNow={takenOf(fixDose.id)}
          onClose={() => setFixDose(null)}
        />
      )}
    </Screen>
  )
}

/**
 * 약 한 회차 고치기 창(R1 · 홈 어제가 함께 씀): 먹었어요 · 시각 고르기 / 안 먹었어요 / 일부만.
 * me를 주면 먹은 시각을 고칠 때 '고침' 줄을 남기고, onSaved를 주면 저장한 내용을 알려 준다
 */
export function DoseFix(props: {
  dose: Dose
  person: string
  via: string
  me?: string | null
  takenAtNow: string | null
  onSaved?: (said: string) => void
  onClose: () => void
}) {
  const app = useApp()
  const d = props.dose
  const [pick, setPick] = useState(false)
  if (pick)
    return (
      <TakenTimeSheet
        dose={d}
        current={props.takenAtNow}
        onClose={props.onClose}
        onPick={async (iso) => {
          await takenAt(app.store, d, iso, props.person, props.me)
          app.bump()
          props.onSaved?.(`먹었어요 ${hhmm(iso)}`)
          props.onClose()
        }}
      />
    )
  return (
    <Sheet title={`${slotName(d)} · ${hhmm(d.plannedAt)}`} onClose={props.onClose}>
      <button className="btn answer" onClick={() => setPick(true)}>
        {props.via === 'self' ? '먹었어요' : '먹였어요'} · 시각 고르기
      </button>
      <button
        className="btn"
        onClick={async () => {
          await answerAll(app.store, d, 'not_taken', { personId: props.person, dose: d, me: props.me })
          app.bump()
          props.onSaved?.('안 먹었어요')
          props.onClose()
        }}
      >
        안 먹었어요
      </button>
      <PartialButton
        dose={d}
        personId={props.person}
        label="일부만 먹었어요 · 약 고르기"
        onDone={() => {
          props.onSaved?.('일부만 먹었어요')
          props.onClose()
        }}
      />
      <p className="sub">
        {fillText("고른 시각대로 남아요 · 예정과 {late_hours}시간 넘게 차이 나면 '나중에 적음'으로 표시돼요")}
      </p>
    </Sheet>
  )
}

/** 지금 'HH:MM'(TP1c 지난 시각만의 끝) */
const nowHm = () => {
  const d = nowDate()
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** '오후 3:00' (앱 자체 표기 — 폰 기본 '09:05 AM'이 아니라, G-C2) */
const ampm = (d: Date) =>
  `${d.getHours() < 12 ? '오전' : '오후'} ${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')}`
const WEEK = '일월화수목금토'

/** R3 몸 기록 고치기: 언제(날짜 ‹ › · 시각 −30분/+30분, 지금보다 뒤 불가) · 얼마나 오래 · 세기 · 지우기(두 번 확인) */
export function RecordEdit(props: {
  rec: Row
  words: { value: string; label: string; n: number }[]
  onSaved?: (said: '고침' | '지움') => void
  onClose: () => void
}) {
  const app = useApp()
  const r = props.rec
  const start = new Date(String(r.started_at))
  const [word, setWord] = useState(String(r.severity_word))
  const [at, setAt] = useState(start)
  const firstDur =
    r.duration_unknown || r.duration_min === null || r.duration_min === undefined ? UNKNOWN : Number(r.duration_min) // D-053: 없으면 30으로 채우지 않음
  const [dur, setDur] = useState<number>(firstDur)
  const [pickEnd, setPickEnd] = useState(false)
  /** 칩에 없는 길이 = 끝난 시각을 직접 고른 것 */
  const direct = dur > 0 && !LASTED.some((x) => x.value === dur)
  const end = direct ? new Date(at.getTime() + dur * 60000) : null
  const [sure, setSure] = useState(false)
  const minute = (d: Date) => Math.floor(d.getTime() / 60000)
  // I-009: 바뀐 것이 없으면 저장하지 않는다('고침' 표시가 붙지 않게)
  const same = word === String(r.severity_word) && minute(at) === minute(start) && dur === firstDur
  const future = at > nowDate()
  /** 날짜 · 시작을 옮긴 뒤 길이가 지금을 넘으면 '잠깐'(끝이 앞날로 저장되지 않게) */
  const changeStart = (d: Date) => {
    setAt(d)
    if (tooLong(d, dur, nowDate())) setDur(SHORT_MIN)
  }
  /** 시작 시각을 바꾸면 직접 고른 끝은 그대로 두고 길이를 다시 셈. 끝이 시작보다 앞서면 '잠깐' */
  const moveStart = (d: Date) => {
    if (!end) return changeStart(d)
    setAt(d)
    const n = minutesBetween(d, end)
    setDur(n < 1 ? SHORT_MIN : n)
  }
  const shift = (min: number) => moveStart(new Date(at.getTime() + min * 60000))
  const setClock = (v: string) => {
    if (!v) return
    const [h, m] = v.split(':').map(Number)
    const d = new Date(at)
    d.setHours(h, m, 0, 0)
    moveStart(d)
  }
  const clock = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`
  const today = todayIso()
  const [pickClock, setPickClock] = useState(false)
  const isToday = todayIso(at) === today
  async function save() {
    // 고르지 않았으면 세기는 그대로 둔다(전에 조금 · 꽤 · 많이로 적은 기록의 시각만 고칠 때)
    const w = props.words.find((x) => x.value === word)
    await app.store.write('symptom_record', {
      id: r.id,
      ...(w ? { severity: w.n, severity_word: w.value } : {}),
      started_at: at.toISOString(),
      local_date: todayIso(at),
      duration_min: dur === UNKNOWN ? null : dur,
      duration_unknown: dur === UNKNOWN,
      // D-121: 서버에 한 번도 올라가지 않은 줄(이 폰에서만 쓰는 '나' 등)은 서버가 판을 올려 주지 않으므로
      // 폰에서 판을 하나 올려 '고침'이 보이게 한다. 서버는 이 열을 받지 않는다(SERVER_COLUMNS)
      ...(Number(r.seq ?? 0) === 0 ? { version: Number(r.version ?? 1) + 1 } : {}),
    })
    app.bump()
    props.onSaved?.('고침')
    props.onClose()
  }
  async function remove() {
    await app.store.write('symptom_record', { id: r.id }, { delete: true })
    app.bump()
    props.onSaved?.('지움')
    props.onClose()
  }
  return (
    <Sheet title={`${String(r.place_name)} 기록 고치기`} onClose={props.onClose}>
      <span className="label">언제 (30분씩 · 지금보다 뒤로는 못 감)</span>
      <div className="stepper r3-date">
        <button aria-label="전날" onClick={() => changeStart(new Date(at.getTime() - 86400000))}>
          ‹
        </button>
        <output>
          {at.getMonth() + 1}월 {at.getDate()}일 ({WEEK[at.getDay()]})
        </output>
        <button
          aria-label="다음날"
          disabled={todayIso(at) >= today}
          onClick={() => changeStart(new Date(at.getTime() + 86400000))}
        >
          ›
        </button>
      </div>
      <div className="r3-time">
        <button className="btn" onClick={() => shift(-30)}>
          −30분
        </button>
        {/* 와이어프레임 B4 v4.7 R3: 가운데 칸 → TP1c 시각 고르기(지난 시각만). 날짜는 위 날짜 줄에서 먼저 고름 */}
        <button className="field filled pick" data-testid="R3-time" onClick={() => setPickClock(true)}>
          <span>{ampm(at)}</span>
          {PEN}
        </button>
        <button className="btn" disabled={at.getTime() + 30 * 60000 > nowDate().getTime()} onClick={() => shift(30)}>
          +30분
        </button>
      </div>
      {future && <p className="notice">지금보다 뒤 시각은 못 골라요</p>}
      {pickClock && (
        <TimeSheet
          title="언제부터 아팠어요?"
          sub={isToday ? `지금(${ampmLabel(nowHm())})보다 뒤 시각은 못 골라요` : undefined}
          value={clock}
          max={isToday ? nowHm() : null}
          onClose={() => setPickClock(false)}
          onPick={(t) => {
            setClock(t)
            setPickClock(false)
          }}
        />
      )}
      <span className="label">얼마나 오래</span>
      {/* 명세 v4.149: S1과 같은 칩에서 '하루 종일'만 뺌(지난 기록은 '지금까지'가 없음). 모름으로 남긴 기록은 아무 칩도 안 고른 채로 열리고, 안 고르면 모름 그대로 */}
      <Chips
        className="dur"
        name="lasted"
        options={[
          ...LASTED.map((x) => ({ ...x, off: tooLong(at, x.value, nowDate()) })),
          { value: DIRECT, label: end ? endChip(end) : '직접 ›', off: !direct && !firstEnd(at, nowDate()) },
        ]}
        value={direct ? DIRECT : dur}
        onChange={(v) => (v === DIRECT ? setPickEnd(true) : setDur(v))}
      />
      {direct && (
        <p className="sym-span" data-testid="R3-span">
          {spanText(dur)} 동안
        </p>
      )}
      {pickEnd && (
        <EndSheet
          start={at}
          end={end}
          onClose={() => setPickEnd(false)}
          onPick={(d) => {
            setDur(minutesBetween(at, d))
            setPickEnd(false)
          }}
        />
      )}
      <div className="sev-head">
        <span className="label">얼마나 아팠는지</span>
        {props.words.length === 5 && <SeverityHelp />}
      </div>
      <Chips
        className="fill num"
        options={props.words.map((w) => ({
          value: w.value,
          label: /^\d /.test(w.label) ? w.label.slice(0, 1) : w.label,
        }))}
        value={word}
        onChange={setWord}
      />
      {sure ? (
        // I-048: X8처럼 지우지 않을 길도 함께
        <div className="pair-foot">
          <button className="btn l" data-testid="R3-remove-yes" onClick={remove}>
            정말 지울게요
          </button>
          <button className="btn l primary" data-testid="R3-remove-no" onClick={() => setSure(false)}>
            그대로 둘게요
          </button>
        </div>
      ) : (
        <div className="pair-foot">
          <button className="btn l warn-text" onClick={() => setSure(true)}>
            지우기
          </button>
          <button className="btn l primary" disabled={future || same} onClick={save}>
            고친 대로 저장
          </button>
        </div>
      )}
      <p className="field-hint">{same ? '바꾼 것이 없어요 · ' : ''}고친 기록에는 '고침'이 함께 남아요</p>
    </Sheet>
  )
}
