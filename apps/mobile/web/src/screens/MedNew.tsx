import { writeLine } from '../data/recordLines'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { DanaCore } from '../bridge/core'
import { useApp, useRows } from '../app/context'
import { addDays, monthDay } from '../app/time'
import { loadDict, refreshDict } from '../data/drugDictStore'
import type { DrugDict } from '../data/drugDict'
import {
  amountText,
  answerAsk,
  askBefore,
  askSlot,
  cellName,
  cells,
  cellTime,
  DAILY,
  draftEnd,
  endDate,
  firstSlotAfter,
  firstStart,
  firstText,
  retimeStart,
  fromRead,
  lineId,
  linesFor,
  overlaps,
  oldEnvelope,
  pending,
  tonightStart,
  perDay,
  repeatText,
  shortName,
  SLOT_NAME,
  SLOTS5,
  timeInName,
  lineDays,
  totalCount,
  totalTimes,
  undecided,
  type Cell,
  type DoseLine,
  type Draft,
  type DraftMed,
  type Overlap,
  type Repeat,
  keepLonger,
} from '../data/medDraft'
import { fileToDataUrl, readShots, type ScanStep } from '../data/photoShots'
import { enrichUsage } from '../data/rxUsage'
import { shareTrace, traceShot, traceStart } from '../data/ocrTrace'
import { stopMed } from '../data/medPeriod'
import { hasOtherActiveBundle } from '../data/bundleStart'
import { runScenarios } from '../data/scenarioRun'
import { DEFAULT_LIFE_TIME, type RepeatKind, type Slot } from '../data/planner'
import { lookAt, type Sight } from '../data/shotCheck'
import { newId, todayIso } from '../data/store'
import { josa } from '../app/josa'
import { Check, Choice, Field, ICONS, Next, PEN, Screen, Sheet, TestScope, useGuide } from '../ui/kit'
import { useBack } from '../ui/back'
import { useToTop } from '../ui/scroll'
import { TimeSheet } from '../ui/TimeSheet'
import { saveLifeTimes } from '../data/lifeTimes'
import { Face, MoodPic } from '../ui/yeonami'
import { setting, useFill } from '../data/settings'
import { LineIcon } from '../ui/icons'
import { localSet } from '../data/localPrefs'
import { askAgainOn, setAskAgain } from '../data/askAgain'
import { useRingPrefs } from './Ring'
import { isIosShell } from '../ui/ios'
import { phoneWords } from '../ui/phoneWords'

/**
 * 새 약 등록 MN 흐름(B3 · 화면명세 v4.7 MN0~MN9 · 와이어프레임 B4 v4.5 · 약 등록 프로세스 정의서 v0.1).
 * MN1 방법 → (MN1c 카메라 · 사진첩 → MN2 읽는 중 → MN31 · MN32 · MN2e) / MNA1 직접 입력 → MN31
 * → 저장: (MN33 겹치는 약) → (MNV 노란 칸 남음) → 처음이면 MN7 → MN34 → MN8 → MN9 / 두 번째부터 MN34 → MN9 (BR-08).
 * 진행 막대: 처음 5칸, 두 번째부터 3칸. 시트 · 확인 창에는 막대 없음.
 */
type Step =
  'MN1' | 'MN1c' | 'MN2' | 'MN2e' | 'MN31' | 'MN32' | 'MNA1' | 'MN33' | 'MN52' | 'MN7' | 'MN34' | 'MN8' | 'MN9'

export interface IntroMeds {
  draft: Draft
  life: Record<string, { at: string; weekend: string | null }>
  notify: boolean
  /** 놓쳤을 때 내 폰(MN8): '먹었는지 한 번 더 묻기'. 내 약일 때만 */
  again?: boolean
}

const STEP_NO: Record<Step, [number, number]> = {
  MN1: [1, 1],
  MN1c: [1, 1],
  MN2: [1, 1],
  MN2e: [1, 1],
  MNA1: [1, 1],
  MN31: [2, 2],
  MN32: [2, 2],
  MN33: [0, 0],
  MN52: [0, 0],
  MN7: [3, 0],
  MN34: [4, 3],
  MN8: [5, 0],
  MN9: [0, 0],
}

/** '오전 7:00' · '오후 12:30' */
export function ampm(t: string): string {
  const [h, m] = t.split(':').map(Number)
  return `${h < 12 ? '오전' : '오후'} ${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')}`
}

const KINDS: { value: RepeatKind | 'prn'; label: string }[] = [
  { value: 'daily', label: '매일' },
  { value: 'every_n_days', label: '이틀에 한 번' },
  { value: 'weekdays', label: '요일 지정' },
  { value: 'every_n_hours', label: 'n시간마다' },
  { value: 'every_n_weeks', label: 'n주마다' },
  { value: 'cycle_days', label: '기간 지정' },
  { value: 'prn', label: '필요할 때' },
]

export function MedNew(props: {
  /** 인트로(OP8 다음): 사람이 아직 없으니 저장하지 않고 넘긴다. '나중에 할게요'가 보인다 */
  intro?: { name: string; self: boolean; onBack: () => void; later: () => void; done: (r: IntroMeds) => void }
  onBack?: () => void
  /** MN9 내 약 보기 */
  onDone?: () => void
}) {
  const app = useApp()
  const person = props.intro ? null : app.person
  const where = person ? { person_id: person } : null
  const lifeRows = useRows('life_time', where)
  const current = useRows('medication', where)
  const curItems = useRows('schedule_item', where)
  const curSchedules = useRows('dose_schedule', where)
  const persons = useRows('person', {})
  const links = useRows('care_link', where)
  const prefs = useRows('alert_pref', where)
  const name = props.intro?.name ?? String(persons.find((p) => p.id === person)?.display_name ?? '')
  // BR-08: 처음 = 이 사람 약이 하나도 없을 때(5칸), 두 번째부터 3칸
  const first = props.intro ? true : current.filter((m) => !m.deleted_at).length === 0
  const [step, setStep] = useState<Step>('MN1')
  const [hist, setHist] = useState<Step[]>([])
  useToTop(step)
  const go = (s: Step) => {
    setHist((h) => [...h, step])
    setStep(s)
  }
  const back = () => {
    const prev = hist[hist.length - 1]
    if (!prev) return props.intro ? props.intro.onBack() : props.onBack?.()
    setHist((h) => h.slice(0, -1))
    setStep(prev)
  }

  const now = new Date()
  const nowLocal = `${todayIso()}T${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
  const [life, setLife] = useState<Record<string, { at: string; weekend: string | null }>>({})
  useEffect(() => {
    if (!lifeRows.length) return
    setLife((cur) =>
      Object.keys(cur).length
        ? cur
        : Object.fromEntries(
            lifeRows.map((l) => [
              String(l.slot),
              {
                at: String(l.at_time).slice(0, 5),
                weekend: l.weekend_time ? String(l.weekend_time).slice(0, 5) : null,
              },
            ]),
          ),
    )
  }, [lifeRows])
  const lifeAt = useMemo(() => {
    const out: Partial<Record<Slot, string>> = {}
    for (const s of SLOTS5) out[s] = life[s]?.at ?? DEFAULT_LIFE_TIME[s]
    return out
  }, [life])

  const blank = (): Draft => ({
    meds: [],
    ...firstStart(nowLocal, lifeAt),
    dept: '',
    hospital: null,
    received: null,
    fromPhoto: false,
  })
  const [rawDraft, setDraft] = useState<Draft>(blank)
  // 밤에 넣은 약: 직접 시각이 오늘 남아 있으면 오늘부터(D-1226-94). 약을 고칠 때마다 다시 정한다
  const draft = tonightStart(rawDraft, nowLocal, lifeAt)
  // 생활 시간은 화면이 열린 뒤에 읽힌다. 기본 시각으로 정한 첫 복용 칸을 그대로 두면 첫날 약이 내일로 밀린다
  const lifeBefore = useRef(lifeAt)
  useEffect(() => {
    const before = lifeBefore.current
    if (before === lifeAt) return
    lifeBefore.current = lifeAt
    setDraft((d) => retimeStart(d, nowLocal, before, lifeAt))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lifeAt])
  const setMed = (id: string, f: (m: DraftMed) => DraftMed) =>
    setDraft((d) => ({ ...d, meds: d.meds.map((m) => (m.id === id ? f(m) : m)) }))

  // 약 이름 사전(ER-03 후보 · ER-16 함량 형제)
  const [dict, setDict] = useState<DrugDict | null>(null)
  useEffect(() => {
    void loadDict().then(setDict)
    const get = app.people.drugDict?.bind(app.people)
    if (get) void refreshDict(get).then(() => loadDict().then(setDict))
  }, [app.people])

  // ── 사진 ─────────────────────────────────────────
  const [shots, setShots] = useState<string[]>([])
  const [scan, setScan] = useState<{ step: ScanStep; i: number }>({ step: 'flatten', i: 0 })
  const [slow, setSlow] = useState(false)
  const [readErr, setReadErr] = useState<'none' | 'blur' | 'fail' | 'model'>('fail')
  const turn = useRef(0)
  const gallery = useRef<HTMLInputElement>(null)
  async function startRead(list: string[]) {
    if (!list.length) return
    setShots(list)
    setScan({ step: 'flatten', i: 0 })
    setSlow(false)
    go('MN2')
    const my = ++turn.current
    const timer = setTimeout(() => my === turn.current && setSlow(true), 20_000)
    try {
      const out = await readShots(
        list,
        todayIso(),
        dict,
        (s, i) => my === turn.current && setScan({ step: s, i }),
        () => my === turn.current,
      )
      if (my !== turn.current) return
      if (out.meds.length === 0) {
        setReadErr('none')
        return setStep('MN2e')
      }
      const { draft: d0, clear } = fromRead(out.env, out.meds, dict, {
        ...firstStart(nowLocal, lifeAt),
      })
      // 하루 1회 약은 서버 약품 DB 허가 용법(취침 · 아침 · 점심 · 저녁)으로 칸 보강, 노랑 확인은 그대로(12/25)
      const { draft: d } = await enrichUsage(d0, app.people.drugUsage?.bind(app.people))
      if (my !== turn.current) return
      setDraft(d)
      setHist(['MN1'])
      setStep(clear ? 'MN31' : 'MN32')
    } catch (e) {
      if (my !== turn.current) return
      setReadErr((e as { code?: string })?.code === 'OCR_MODEL_DOWNLOADING' ? 'model' : 'fail')
      setStep('MN2e')
    } finally {
      clearTimeout(timer)
    }
  }
  async function pickGallery(files: FileList | null) {
    if (!files?.length) return
    const list = await Promise.all([...files].slice(0, 6).map(fileToDataUrl))
    void startRead(list)
  }
  /** readImage가 없는 옛 APK: 폰 카메라 앱 · 사진첩 한 장씩(읽기까지 폰이 함) */
  const [canImage, setCanImage] = useState<boolean | null>(null)
  useEffect(() => {
    DanaCore.appInfo()
      .then((i) => setCanImage(Boolean(i.readImage)))
      .catch(() => setCanImage(false))
  }, [])

  // ── 시트 · 확인 창 ───────────────────────────────
  const [edit, setEdit] = useState<{ id: string | null; from: Step; cell?: string } | null>(null)
  const [special, setSpecial] = useState(false)
  // 'start' = MN31o '날짜 고르기'로 연 것(저장하면 그 날짜로 답한 것)
  const [sumEdit, setSumEdit] = useState<false | 'all' | 'start'>(false)
  const [confirm, setConfirm] = useState(false)
  const [cellKey, setCellKey] = useState<string | null>(null)
  const [askSame, setAskSame] = useState<{ med: DraftMed; line: DoseLine; from: number; to: number } | null>(null)
  const [removeAsk, setRemoveAsk] = useState<{ med: DraftMed; cell: Cell } | null>(null)
  // D-B3-09·10: 읽은 결과(MN31 · MN32)에서 고친 뒤 뒤로 가면 먼저 묻는다(고친 게 없으면 바로 나감)
  const [leaveAsk, setLeaveAsk] = useState(false)
  const readBase = useRef<string | null>(null)
  const [overlapList, setOverlapList] = useState<Overlap[]>([])
  const [startOverride, setStartOverride] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notify, setNotify] = useState(true)
  const [returnTo, setReturnTo] = useState<Step | null>(null)

  const cellList = cells(draft, lifeAt)
  const left = pending(draft, todayIso())
  const end = draftEnd(draft, lifeAt)

  /** 저장 버튼: MN33(BR-07) → MNV(VR-01) → MN7 · MN34(BR-08) */
  function trySave(skipOverlap = false, skipConfirm = false) {
    // D-634-01: 언제 먹는지 아직 모르는 약(요약 카드에 안 보임)이 있으면 저장하지 않고 MN32에서 정하게
    if (undecided(draft)) return go('MN32')
    if (!skipOverlap && person) {
      const o = overlaps(draft, current, todayIso(), curItems)
      if (o.length) {
        setOverlapList(o)
        return go('MN33')
      }
    }
    if (!skipConfirm && left.length) return setConfirm(true)
    setConfirm(false)
    go(first ? 'MN7' : 'MN34')
  }

  /** D-B4-04: 알림 선택을 막 바꾼 버튼은 값을 직접 넘김(setNotify 직후엔 state가 아직 옛 값) */
  async function saveAll(notifyNow: boolean = notify) {
    const again = selfPhone && phones ? phones.miss.includes(selfPhone) : undefined
    if (props.intro) return props.intro.done({ draft, life, notify: notifyNow, again })
    if (!person) return
    setSaving(true)
    setError('')
    try {
      const s = app.store
      const rows = (await import('../data/medDraft')).toRows(draft, person, startOverride, lifeAt)
      // MN33 '새 처방으로 바꾸기': 지난 처방은 어제까지(A-2: 그 약의 일정 줄만 끝냄, 같은 때의 다른 약은 그대로)
      for (const o of overlapList.filter((x) => decided[x.med.id] === 'replace'))
        await stopMed(s, String(o.old.id), addDays(todayIso(), -1), curItems, curSchedules, current)
      await s.write('med_bundle', rows.bundle)
      for (const m of rows.meds) await s.write('medication', m)
      for (const x of rows.schedules) {
        const old = (await s.select('dose_schedule', { id: x.id }))[0]
        await s.write('dose_schedule', keepLonger(x, old))
      }
      for (const x of rows.items) await s.write('schedule_item', x)
      for (const x of rows.prn) await s.write('prn_rule', x)
      if (first) await saveLife(person)
      await saveAlerts(person)
      // 대화방에도 한 줄(갭 MA9 A) — 명세 v4.28 2절 #6: 여남이 말 '약 n개를 넣었어요' 대신 기록 줄 '약 3개 등록 · 14:02'
      await writeLine(s, { person, me: app.me, kind: 'med_add', vals: { what: `약 ${draft.meds.length}개` } })
      // SC04(희성님 12/13 결정): 다른 약봉투를 먹는 중에 새 약을 넣었으면 대화방에 '새 약은 언제부터' 카드
      if (notifyNow && (await hasOtherActiveBundle(s, person, rows.bundle.id)))
        await runScenarios(s, person, { justAddedBundle: rows.bundle.id }, ['SC04']).catch(() => 0)
      app.bump()
      setHist([])
      setStep('MN9')
    } catch (e) {
      setError(`저장하지 못했어요. 다시 눌러 주세요 (${String((e as Error)?.message ?? e)})`)
    } finally {
      setSaving(false)
    }
  }
  async function saveLife(p: string) {
    // 고치지 않은 칸도 표에 없으면 화면에 보인 기본 시각으로 채움(5칸 모두 있게). 같은 칸 줄은 새로 만들지 않음
    await saveLifeTimes(app.store, p, life, true, app.me)
  }
  const [phones, setPhones] = useState<{ on: string[]; miss: string[]; endSoon: boolean; exact: boolean } | null>(null)
  async function saveAlerts(p: string) {
    if (!phones) return
    const put = async (kind: string, receiver: string, enabled: boolean) => {
      const row = prefs.find((r) => r.kind === kind && r.receiver_id === receiver)
      await app.store.write('alert_pref', {
        ...(row ? { id: row.id } : { id: newId(), person_id: p, receiver_id: receiver, kind }),
        enabled,
      })
    }
    for (const who of receivers) {
      await put('on_time', who.id, phones.on.includes(who.id))
      if (who.id !== p) await put('no_record', who.id, phones.miss.includes(who.id))
      await put('end_soon', who.id, phones.endSoon)
    }
    // 내 폰의 '놓쳤을 때'는 X5 '먹었는지 한 번 더 묻기'와 같은 스위치(희성님 1/2 14:09)
    if (selfPhone) await setAskAgain(app.store, phones.miss.includes(selfPhone))
  }
  /** 연결된 폰만(혼자 쓰면 '내 폰'만, ER-13) */
  const receivers = useMemo(() => {
    const out: { id: string; label: string }[] = []
    if (person) out.push({ id: person, label: `${name} 폰` })
    for (const l of links) {
      if (l.deleted_at || l.guardian_id === person) continue
      const g = persons.find((x) => x.id === l.guardian_id)
      if (g) out.push({ id: String(g.id), label: `${String(l.guardian_name ?? g.display_name ?? '가족')} 폰` })
    }
    // ER-13: 이 폰을 쓰는 사람 혼자면 이름 대신 '내 폰'
    if (out.length === 1 && person === app.me) return [{ ...out[0], label: '내 폰' }]
    return out.length ? out : [{ id: 'me', label: '내 폰' }]
  }, [person, links, persons, name, app.me])
  /** 내 약을 이 폰에서 넣는 중이면 receivers 속 이 폰의 id */
  const selfPhone = (props.intro ? props.intro.self : person === app.me) ? receivers[0].id : null
  const deviceSetting = useRows('device_setting', {})[0]

  // MN33 고른 것(약마다)
  const [decided, setDecided] = useState<Record<string, 'replace' | 'after' | 'both'>>({})

  function startText(): string {
    const todays = cellList.filter((c) => !c.prn && cellTime(c, lifeAt) > nowLocal.slice(11))
    const c = todays[0]
    // D-617-07: 직접 정한 시각 칸은 이름이 곧 시각이라 '오전 12:40 00:40 약부터'처럼 겹치지 않게 시각만
    if (draft.startDate === todayIso() && c)
      return `오늘 ${ampm(cellTime(c, lifeAt))} ${timeInName(c) ? '' : `${cellName(c)} `}약부터`
    const c0 = cellList.find((x) => !x.prn)
    return `${monthDay(draft.startDate)} ${c0 ? cellName(c0) : ''} 약부터`.replace('  ', ' ')
  }

  const progress = (s: Step): [number, number] | undefined => {
    const [a, b] = STEP_NO[s]
    if (first) return a ? [a, 5] : undefined
    return b ? [b, 3] : undefined
  }
  const resultStep = step === 'MN31' || step === 'MN32'
  if (step === 'MN1') readBase.current = null
  else if (resultStep && readBase.current === null) readBase.current = JSON.stringify(rawDraft)
  const dirty = resultStep && readBase.current !== null && readBase.current !== JSON.stringify(rawDraft)
  const backGuarded = () => (dirty ? setLeaveAsk(true) : back())
  // D-B3-11: 열린 확인 창에서 폰 뒤로는 그 창만 닫는다(앞 화면이나 MN1로 가지 않음)
  useBack(
    confirm || removeAsk || leaveAsk
      ? () => {
          if (leaveAsk) setLeaveAsk(false)
          else if (removeAsk) setRemoveAsk(null)
          else setConfirm(false)
          return true
        }
      : undefined,
    2,
  )
  const scr = (
    s: Step,
    title: ReactNode,
    children: ReactNode,
    footer?: ReactNode,
    extra?: { className?: string; onBack?: () => void },
  ) => (
    <Screen
      id={s}
      title={title}
      onBack={extra?.onBack ?? (s === 'MN31' || s === 'MN32' ? backGuarded : back)}
      progress={progress(s)}
      count
      className={['mn', extra?.className].filter(Boolean).join(' ')}
      footer={footer}
    >
      {children}
    </Screen>
  )

  // ── 화면 ─────────────────────────────────────────
  const view = (() => {
    switch (step) {
      case 'MN1':
        return scr(
          'MN1',
          '약 등록',
          <>
            <div className="mn-ask-head">
              <Face />
              <p className="q">
                약을 어떻게
                <br />
                넣을까요?
              </p>
            </div>
            <p className="why">
              <LineIcon name="camera" />
              찍으면 약 이름과 먹는 양을 읽어 드려요
            </p>
            <Choice
              lead
              chev
              icon={ICONS.camera}
              title="카메라로 찍기"
              sub="처방전 · 약봉투 여러 장도 돼요"
              testid="camera"
              onClick={() => {
                if (canImage === false) return void oldCamera('camera')
                setShots([])
                go('MN1c')
              }}
            />
            <Choice
              chev
              color="image"
              title="사진첩에서 고르기"
              sub="이미 찍어 둔 사진"
              testid="gallery"
              onClick={() => (canImage === false ? void oldCamera('gallery') : gallery.current?.click())}
            />
            <Choice
              chev
              color="pencil"
              title="직접 입력"
              sub="사진 없이 약 이름부터"
              testid="manual"
              onClick={() => {
                setDraft((d) => ({ ...d, fromPhoto: false }))
                go('MNA1')
              }}
            />
            <input
              ref={gallery}
              type="file"
              accept="image/*"
              multiple
              hidden
              data-testid="MN1-gallery-input"
              onChange={(e) => void pickGallery(e.target.files)}
            />
          </>,
          props.intro ? (
            <button className="link" data-testid="MN1-later" onClick={props.intro.later}>
              나중에 할게요
            </button>
          ) : undefined,
          { className: 'mn1' },
        )
      case 'MN1c':
        return (
          <Camera
            shots={shots}
            setShots={setShots}
            onBack={back}
            onDone={() => void startRead(shots)}
            onGallery={(files) => void pickGallery(files)}
          />
        )
      case 'MN2':
        return scr(
          'MN2',
          '약 등록',
          <>
            <p className="q">약봉투를 읽고 있어요</p>
            <p className="why">{slow ? '조금 더 걸려요' : '10초쯤 걸려요'}</p>
            <div className="mn-scan" aria-hidden>
              <div className="paper">
                <i />
                <i />
                <i />
                <i />
                <i />
                <i />
                <i />
              </div>
              <span className="line" />
              <span className="count">
                사진 {Math.min(scan.i + 1, shots.length)} / {shots.length}
              </span>
            </div>
            <div className="scan-bar">
              <b
                style={{ width: `${scanPct(scan, shots.length)}%` }} // design-ok: 진행 단계 %
              />
            </div>
            <ul className="scan-steps">
              <li className={scanCls(scan.step, 'flatten')}>사진 반듯하게 펴기(스캔)</li>
              <li className={scanCls(scan.step, 'read')}>
                글자 읽기 · 사진 {Math.min(scan.i + 1, shots.length)} / {shots.length}
              </li>
              <li className={scanCls(scan.step, 'match')}>약 찾고 먹는 법 맞추기</li>
            </ul>
          </>,
          <button
            className="link"
            data-testid="MN2-stop"
            onClick={() => {
              turn.current++
              setStep('MN1')
            }}
          >
            그만 읽고 돌아가기
          </button>,
        )
      case 'MN2e':
        return (
          <>
            {scr('MN2', '약 등록', <div className="mn-dim" />)}
            <Sheet title="" onClose={() => setStep('MN1')} screenId="MN2e" className="mn-fail">
              <div className="mn-fail-head">
                <Face />
                <b>{readErr === 'none' ? '사진에서 약을 찾지 못했어요' : '지금은 읽을 수 없어요'}</b>
              </div>
              <p className="why">
                {readErr === 'none'
                  ? '직접 입력해 주세요.'
                  : readErr === 'blur'
                    ? '글자가 잘 안 보여요. 밝은 곳에서 다시 찍어 주세요'
                    : readErr === 'model'
                      ? '글자 읽기를 준비하고 있어요(처음 한 번). 1~2분 뒤 다시 하거나 직접 입력해 주세요.'
                      : '다시 하거나 직접 입력해 주세요'}
              </p>
              <button className="btn l primary" data-testid="MN2e-retry" onClick={() => setStep('MN1')}>
                {readErr === 'none' ? '다시 찍기' : '다시 시도'}
              </button>
              <button className="btn l" data-testid="MN2e-manual" onClick={() => setStep('MNA1')}>
                직접 입력
              </button>
            </Sheet>
          </>
        )
      case 'MN31':
        return (
          <>
            {scr(
              'MN31',
              <HoldTitle text="읽은 결과" />,
              <Result
                draft={draft}
                cells={cellList}
                lifeAt={lifeAt}
                left={left.length}
                end={end.date}
                old={oldEnvelope(draft, todayIso())}
                onStartToday={() => setDraft((d) => ({ ...d, ...firstStart(nowLocal, lifeAt), startSure: true }))}
                onStartPick={() => setSumEdit('start')}
                onSummary={() => setSumEdit('all')}
                onEdit={(c) => {
                  setCellKey(c.key)
                  go('MN52')
                }}
                onRemove={(c) => removeCell(c)}
                setMed={setMed}
              />,
              <>
                <Next label="저장" testid="save" onClick={() => trySave()} />
                <button className="link" data-testid="MN31-add" onClick={() => setEdit({ id: null, from: 'MN31' })}>
                  ＋ 약 더 넣기
                </button>
              </>,
            )}
            {confirm && (
              <div className="dialog-bg" data-testid="screen-MNV">
                <div className="dialog" role="dialog" aria-label="확인 안 한 항목">
                  <h2>확인 안 한 항목이 {left.length}개 있어요</h2>
                  <p className="why">
                    {left.map((x) => x.text).join(' · ')}
                    <br />
                    그대로 저장할까요?
                  </p>
                  <button className="btn l primary" data-testid="MNV-save" onClick={() => trySave(true, true)}>
                    그대로 저장
                  </button>
                  <button className="btn l" data-testid="MNV-check" onClick={() => setConfirm(false)}>
                    확인하러 가기
                  </button>
                </div>
              </div>
            )}
          </>
        )
      case 'MN32': {
        const todo = draft.meds.filter((m) => m.unknown).length
        // 이름만 사전에서 못 맞춘 약: 읽은 값(시간 · 1회 양 · 며칠분)은 그대로 보이고 '이름 확인'만 붙인다(희성님 12/20)
        const nameOnly = (m: DraftMed) => Boolean(m.unknown && (m.prn || m.lines.length > 0))
        return scr(
          'MN32',
          <HoldTitle text="읽은 결과" />,
          <>
            <p className="q">약 이름은 찾았어요 언제 먹는지 알려 주세요</p>
            <p className="why">회색 약만 정하면 돼요.</p>
            {draft.meds.map((m) => (
              <div key={m.id} className={m.unknown ? 'card row mn-unknown' : 'card row'} data-testid="MN32-med">
                <span className="grow">
                  <span className="title">{shortName(m.name)}</span>
                  <span className="meta">
                    {nameOnly(m) ? (
                      <>
                        {medLine(m)} <span className="confirm-tag">이름 확인</span>
                      </>
                    ) : m.unknown ? (
                      '아직 몰라요'
                    ) : m.slotCheck ? (
                      <span className="guess">{medLine(m)} 추정</span>
                    ) : (
                      medLine(m)
                    )}
                  </span>
                  {m.unknown && (m.nameChoices?.length ?? 0) > 0 && (
                    <span className="chips">
                      {m.nameChoices!.map((c) => (
                        <button
                          key={c}
                          className="chip s check"
                          onClick={() =>
                            setMed(m.id, (x) => ({
                              ...x,
                              name: c,
                              nameChoices: [],
                              ...(nameOnly(x) ? { unknown: false } : {}),
                            }))
                          }
                        >
                          {shortName(c)}
                        </button>
                      ))}
                    </span>
                  )}
                </span>
                {m.unknown ? (
                  <button className="btn xs primary" onClick={() => setEdit({ id: m.id, from: 'MN32' })}>
                    {nameOnly(m) ? '이름 · 시간 보기' : '언제 먹는지 정하기'}
                  </button>
                ) : (
                  <>
                    <Check on />
                    <button className="btn xs" onClick={() => setEdit({ id: m.id, from: 'MN32' })}>
                      고치기
                    </button>
                  </>
                )}
              </div>
            ))}
            <button className="link" data-testid="MN32-add" onClick={() => setEdit({ id: null, from: 'MN32' })}>
              ＋ 약 더 넣기
            </button>
          </>,
          <Next
            label={todo ? `다음 · ${todo}개 더 정하면 켜져요` : '다음'}
            disabled={todo > 0}
            onClick={() => setStep('MN31')}
          />,
        )
      }
      case 'MNA1':
        return (
          <Manual
            draft={draft}
            dict={dict}
            progress={progress('MNA1')}
            onBack={back}
            onAdd={(m) => setDraft((d) => ({ ...d, meds: [...d.meds, m] }))}
            onEditDone={(id) => setEdit({ id, from: 'MNA1' })}
            onFinish={(m) => {
              setDraft((d) => ({ ...d, meds: m ? [...d.meds, m] : d.meds }))
              // D-634-01: 읽은 약 중 언제 먹는지 모르는 약이 남았으면 MN32(회색 약 정하기)로 — 요약에서 빠진 채 저장되지 않게
              go(undecided(draft) ? 'MN32' : 'MN31')
            }}
          />
        )
      case 'MN33':
        return scr(
          'MN33',
          '겹치는 약',
          <>
            <p className="q">이미 먹고 있는 약이 있어요</p>
            {overlapList.map((o) => (
              <div key={o.med.id} className="card" data-testid="MN33-old">
                <span className="title">{shortName(String(o.old.name))} · 지난 처방</span>
                <span className="meta">
                  {o.leftTimes !== null ? `남은 약 ${o.leftTimes}회분쯤 · ` : ''}
                  {o.endsDate ? `${monthDay(o.endsDate)}에 끝나요` : '끝나는 날 없음'}
                </span>
              </div>
            ))}
            <p className="label">어떻게 할까요?</p>
            <Choice
              on
              title="새 처방으로 바꾸기"
              sub="지난 처방은 끝내고 오늘부터 새 약으로 · 기본"
              testid="replace"
              onClick={() => decideOverlap('replace')}
            />
            <Choice
              title="남은 약 먼저 먹고 이어서"
              sub={`${overlapList[0]?.endsDate ? monthDay(addDay(overlapList[0].endsDate)) : '지난 약 끝난 다음 날'}부터 새 처방`}
              testid="after"
              onClick={() => decideOverlap('after')}
            />
            <Choice
              title="둘 다 두기"
              sub="다른 약일 때 · 알림이 따로 와요"
              testid="both"
              onClick={() => decideOverlap('both')}
            />
            <p className="why">남은 약이 0이면 묻지 않고 바꿔요</p>
          </>,
        )
      case 'MN52': {
        const c = cellList.find((x) => x.key === cellKey) ?? cellList[0]
        if (!c) return null
        return (
          <>
            {scr(
              'MN52',
              `${cellName(c).split(' · ')[0]}에 먹는 약`,
              <>
                <div className="mn-cell-head">
                  <b className="q">
                    {cellName(c).split(' · ')[0]}
                    {!timeInName(c) && ` · ${cellTime(c, lifeAt).replace(/^0/, '')}`}
                  </b>
                  {c.slot && (
                    <button className="mn-more" data-testid="MN52-time" onClick={() => go('MN7')}>
                      시각 바꾸기 ›
                    </button>
                  )}
                </div>
                <p className="why">시각을 바꾸면 모든 {cellName(c).split(' · ')[0]} 약에 적용돼요</p>
                {c.items.map(({ med, line }) => (
                  <div key={med.id} className="card row" data-testid="MN52-med">
                    <span className="mn-grip" aria-hidden>
                      ≡
                    </span>
                    <span className="grow">
                      <span className="title">{shortName(med.name)}</span>
                      <span className="meta">
                        {line && <Amount line={line} unit={med.unit} />} ·{' '}
                        {(line && lineDays(med, line)) ?? med.days ?? '-'}일 (총 {totalTimes(med)}회)
                      </span>
                    </span>
                    <button className="btn xs" onClick={() => setEdit({ id: med.id, from: 'MN52', cell: c.key })}>
                      고치기
                    </button>
                  </div>
                ))}
                <button
                  className="mn-add"
                  data-testid="MN52-add"
                  onClick={() => setEdit({ id: null, from: 'MN52', cell: c.key })}
                >
                  ＋ 약 더 넣기
                </button>
              </>,
              <Next label="완료" onClick={back} />,
            )}
            {askSame && (
              <Sheet title="다른 시간 약도 바꿀까요?" onClose={() => setAskSame(null)} closeX screenId="MN52c">
                <p>
                  {cellName(c).split(' · ')[0]} {shortName(askSame.med.name)} 1회 양을{' '}
                  <b>{amountText(askSame.from, askSame.med.unit)}</b> →{' '}
                  <b>{amountText(askSame.to, askSame.med.unit)}</b>으로 바꿨어요.
                  <br />
                  {josa(shortName(askSame.med.name), '는')} <b>{otherNames(askSame.med, askSame.line)}</b>에도 먹어요.
                </p>
                <div className="card">
                  {askSame.med.lines
                    .filter((l) => l.id !== askSame.line.id)
                    .map((l) => (
                      <span key={l.id} className="meta">
                        {SLOT_NAME[l.slot ?? 'lunch']} ·{' '}
                        {cellTime({ slot: l.slot, time: l.time }, lifeAt).replace(/^0/, '')}{' '}
                        {shortName(askSame.med.name)} {amountText(l.amount, askSame.med.unit)} →{' '}
                        <b className="mn-accent">{amountText(askSame.to, askSame.med.unit)}</b>
                      </span>
                    ))}
                </div>
                <button
                  className="btn l primary"
                  data-testid="MN52c-all"
                  onClick={() => {
                    setMed(askSame.med.id, (m) => ({
                      ...m,
                      lines: m.lines.map((l) => ({ ...l, amount: askSame.to, guess: undefined })),
                    }))
                    setAskSame(null)
                  }}
                >
                  {otherNames(askSame.med, askSame.line)} 약도 똑같이 바꿔요
                </button>
                <button className="btn l" data-testid="MN52c-one" onClick={() => setAskSame(null)}>
                  {cellName(c).split(' · ')[0]}만 바꿔요
                </button>
                <p className="why mn-center">약 이름 · 며칠분 · 시작일은 묻지 않고 모든 시간에 같이 바뀌어요</p>
              </Sheet>
            )}
          </>
        )
      }
      case 'MN7':
        return (
          <LifeTimes
            id="MN7"
            name={name}
            life={life}
            setLife={setLife}
            progress={progress('MN7')}
            hasBefore={draft.meds.some((m) => m.lines.some((l) => l.slot === 'before_breakfast'))}
            onBack={back}
            label="다음"
            onNext={() => {
              if (returnTo) {
                setReturnTo(null)
                return back()
              }
              go('MN34')
            }}
          />
        )
      case 'MN34':
        return scr(
          'MN34',
          '알림 미리보기',
          <Preview
            draft={draft}
            cells={cellList}
            lifeAt={lifeAt}
            onTime={() => {
              setReturnTo('MN34')
              go('MN7')
            }}
          />,
          <>
            <Next
              label={saving ? '저장하는 중…' : '이대로 저장'}
              disabled={saving}
              testid="save"
              onClick={() => (first ? go('MN8') : void saveAll())}
            />
            <button className="link" data-testid="MN34-fix" onClick={() => setStep('MN31')}>
              약 고치러 가기
            </button>
            {error && <p className="notice">{error}</p>}
          </>,
        )
      case 'MN8':
        return scr(
          'MN8',
          '알림 받기',
          <Alerts
            receivers={receivers}
            self={selfPhone}
            again={askAgainOn(deviceSetting)}
            value={phones}
            onChange={setPhones}
          />,
          <>
            <Next
              label={saving ? '저장하는 중…' : '동의하고 시작'}
              disabled={saving}
              testid="agree"
              onClick={async () => {
                setNotify(true)
                await app.store.requestPermission('notifications').catch(() => undefined)
                if (phones?.exact !== false) await app.store.requestPermission('exactAlarm').catch(() => undefined)
                else if (isIosShell()) await localSet('ring', 'n').catch(() => undefined)
                void saveAll(true)
              }}
            />
            <button
              className="link"
              data-testid="MN8-skip"
              onClick={() => {
                setNotify(false)
                void saveAll(false)
              }}
            >
              알림 없이 기록만 할게요
            </button>
            {error && <p className="notice">{error}</p>}
          </>,
        )
      case 'MN9':
        return (
          <Screen
            id="MN9"
            className="mn mn-done"
            footer={
              <>
                <Next label="내 약 보기" testid="meds" onClick={() => props.onDone?.()} />
                <button
                  className="link"
                  data-testid="MN9-more"
                  onClick={() => {
                    setDraft(blank())
                    setHist([])
                    setStep('MN1')
                  }}
                >
                  약 더 넣기
                </button>
              </>
            }
          >
            <MoodPic mood="cheer" />
            <p className="q mn-center">약 {draft.meds.length}개를 넣었어요</p>
            <div className="card mn-center">
              <span className="title">{notify ? `${startText()} 알려 드려요` : '알림 없이 기록만 해요'}</span>
              {end.date && (
                <span className="meta">
                  끝나는 날 {end.date.slice(0, 4)}년 {monthDay(end.date)} · 떨어지기 {setting('med_end_days_before')}일
                  전에 알려요
                </span>
              )}
            </div>
          </Screen>
        )
    }
  })()

  function decideOverlap(how: 'replace' | 'after' | 'both') {
    const d: Record<string, 'replace' | 'after' | 'both'> = {}
    const so: Record<string, string> = {}
    for (const o of overlapList) {
      d[o.med.id] = how
      if (how === 'after' && o.endsDate) so[o.med.id] = addDay(o.endsDate)
    }
    setDecided(d)
    setStartOverride(so)
    trySave(true)
  }

  function removeCell(c: Cell) {
    // BR-12: 그 시간 칸의 복용 줄만 지움. 마지막 줄이면 '[약 이름]을 정말로 빼나요?'
    for (const { med, line } of c.items) {
      if (c.prn || med.lines.length <= 1) {
        setRemoveAsk({ med, cell: c })
        return
      }
      setMed(med.id, (m) => ({ ...m, lines: m.lines.filter((l) => l.id !== line?.id) }))
    }
  }

  function otherNames(m: DraftMed, l: DoseLine): string {
    return m.lines
      .filter((x) => x.id !== l.id)
      .map((x) => (x.slot ? SLOT_NAME[x.slot] : (x.time ?? '')))
      .join(' · ')
  }

  async function oldCamera(source: 'camera' | 'gallery') {
    // 옛 APK: 폰이 한 장 찍어 바로 읽는다(readPhoto) — 결과는 같은 MN31 · MN32
    go('MN2')
    setShots(['x'])
    const my = ++turn.current
    try {
      const out = await DanaCore.readPhoto({ source })
      if (my !== turn.current) return
      if (out.cancelled) return setStep('MN1')
      const { readEnvelope } = await import('../data/photoRead')
      const r = await readEnvelope(out.lines, todayIso(), dict, {
        askNano: () => DanaCore.askNano(),
        dropPhoto: () => DanaCore.dropPhoto(),
      })
      traceStart()
      traceShot({ shot: 0, viaNano: r.viaNano, lines: out.lines })
      if (!r.meds.length) {
        setReadErr('none')
        return setStep('MN2e')
      }
      const { draft: d0, clear } = fromRead(r.envelope, r.meds, dict, {
        ...firstStart(nowLocal, lifeAt),
      })
      const { draft: d } = await enrichUsage(d0, app.people.drugUsage?.bind(app.people))
      if (my !== turn.current) return
      setDraft(d)
      setStep(clear ? 'MN31' : 'MN32')
    } catch (e) {
      setReadErr((e as { code?: string })?.code === 'OCR_MODEL_DOWNLOADING' ? 'model' : 'fail')
      if (my === turn.current) setStep('MN2e')
    }
  }

  const editing = edit && (edit.id ? draft.meds.find((m) => m.id === edit.id) : null)
  return (
    <TestScope id={step}>
      {view}
      {edit && (
        <MedSheet
          med={editing ?? null}
          cell={edit.cell ? cellList.find((c) => c.key === edit.cell) : undefined}
          dict={dict}
          special={special}
          setSpecial={setSpecial}
          onClose={() => {
            setEdit(null)
            setSpecial(false)
          }}
          onSave={(m, changedLine) => {
            const before = editing
            setDraft((d) => ({
              ...d,
              meds: before ? d.meds.map((x) => (x.id === m.id ? m : x)) : [...d.meds, m],
            }))
            setEdit(null)
            setSpecial(false)
            // MN52c: 카드에서 고친 약이 다른 시간에도 있고 1회 양이 바뀌었으면 묻는다
            if (edit.from === 'MN52' && before && changedLine && m.lines.length > 1)
              setAskSame({ med: m, line: changedLine.line, from: changedLine.from, to: changedLine.to })
          }}
        />
      )}
      {sumEdit && (
        <SummarySheet
          life={lifeAt}
          draft={draft}
          end={end}
          now={nowLocal}
          onClose={() => setSumEdit(false)}
          onSave={(d) => {
            const answered = sumEdit === 'start' || d.startDate !== draft.startDate
            const picked =
              d.startDate !== draft.startDate || d.firstSlot !== draft.firstSlot || !d.passed !== !draft.passed
            setDraft({ ...d, ...(answered && { startSure: true }), ...(picked && { startPicked: true }) })
            setSumEdit(false)
          }}
        />
      )}
      {leaveAsk && (
        <div className="dialog-bg" data-testid="MN-leave">
          <div className="dialog" role="dialog" aria-label="뒤로 가기 확인">
            <h2>수정한 내용이 사라집니다</h2>
            <p className="why">그래도 뒤로 가시겠습니까?</p>
            <button className="btn l primary" data-testid="MN-leave-stay" onClick={() => setLeaveAsk(false)}>
              계속 고칠게요
            </button>
            <button
              className="btn l"
              data-testid="MN-leave-go"
              onClick={() => {
                setLeaveAsk(false)
                back()
              }}
            >
              그래도 뒤로 가기
            </button>
          </div>
        </div>
      )}
      {removeAsk && (
        <div className="dialog-bg">
          <div className="dialog" role="dialog" aria-label="약 빼기">
            <h2>{josa(shortName(removeAsk.med.name), '를')} 정말로 빼나요?</h2>
            <button
              className="btn l primary"
              onClick={() => {
                setDraft((d) => ({ ...d, meds: d.meds.filter((m) => m.id !== removeAsk.med.id) }))
                setRemoveAsk(null)
              }}
            >
              약 빼기
            </button>
            <button className="btn l" onClick={() => setRemoveAsk(null)}>
              그대로 둘게요
            </button>
          </div>
        </div>
      )}
    </TestScope>
  )
}

const addDay = (d: string) => addDays(d, 1)

function scanCls(now: ScanStep, me: ScanStep): string {
  const order: ScanStep[] = ['flatten', 'read', 'match', 'done']
  const a = order.indexOf(now)
  const b = order.indexOf(me)
  return a > b ? 'done' : a === b ? 'now' : ''
}
function scanPct(s: { step: ScanStep; i: number }, n: number): number {
  const per = 100 / Math.max(1, n)
  const inner = { flatten: 0.15, read: 0.5, match: 0.85, done: 1 }[s.step]
  return Math.round(s.step === 'done' ? 100 : per * s.i + per * inner)
}

/** 1회 양(추정이면 노란 '추정') */
function Amount(props: { line: DoseLine; unit: string; onSure?: () => void }) {
  const t = amountText(props.line.amount, props.unit)
  if (!props.line.guess) return <>{t}</>
  return props.onSure ? (
    <Sure label={`1회 양 ${/mL$/i.test(t) ? `${t}가` : josa(t, '가')} 맞아요`} onSure={props.onSure}>
      {t} 추정
    </Sure>
  ) : (
    <span className="guess">{t} 추정</span>
  )
}

/** MN31 글 안의 노란 확인 거리: 누르면 확인한 것으로 보고 노랑을 지운다(VR-02) */
function Sure(props: { label: string; onSure: () => void; children: ReactNode }) {
  return (
    <button type="button" className="guess mn-sure" aria-label={props.label} onClick={props.onSure}>
      {props.children}
    </button>
  )
}

/** 1회 양 추정 확인: 같은 값의 추정 줄은 한 번에(아침 · 저녁에 같이 보임) */
const sureAmount = (m: DraftMed, amount: number): DraftMed => ({
  ...m,
  lines: m.lines.map((l) => (l.guess && l.amount === amount ? { ...l, guess: undefined } : l)),
})

/**
 * 카드 한 줄 요약: 시간 · 1회 양 · 며칠분. 같은 약 여러 줄(D-828-02)은 줄을 모두 보이고, 1회 양이나 며칠분이 줄마다
 * 다르면 같은 값끼리 묶어 ' / '로 나눔(예: '자기 전 · ½정 · 206일 / 점심 · 저녁 · 1정 · 30일')
 */
function medLine(m: DraftMed): string {
  const tail = (amount: number, days: number | null | undefined) =>
    `${amountText(amount, m.unit)}${days ? ` · ${days}일` : ''}`
  if (m.prn) return `필요할 때 · ${tail(m.lines[0]?.amount ?? 1, m.days)}`
  const groups: { key: string; when: string[]; amount: number; days: number | null | undefined }[] = []
  for (const l of m.lines) {
    const days = l.days ?? m.days
    const key = `${l.amount}|${days ?? ''}`
    const g = groups.find((x) => x.key === key) ?? groups[groups.push({ key, when: [], amount: l.amount, days }) - 1]
    g.when.push(l.slot ? SLOT_NAME[l.slot] : (l.time ?? ''))
  }
  const rep = repeatText(m.repeat)
  const head = rep ? `${rep} · ` : ''
  if (groups.length <= 1) {
    const when = m.lines.map((l) => (l.slot ? SLOT_NAME[l.slot] : l.time)).join(' · ')
    return `${head}${when} · ${tail(m.lines[0]?.amount ?? 1, m.days)}`
  }
  return head + groups.map((g) => `${g.when.join(' · ')} · ${tail(g.amount, g.days)}`).join(' / ')
}

/** MN31 읽은 결과(명확): 요약 + 시간 칸 카드 */
function Result(props: {
  draft: Draft
  cells: Cell[]
  left: number
  end: string | null
  lifeAt: Partial<Record<Slot, string>>
  /** MN31o 오래된 봉투면 받은 날 · 며칠분(노란 물음) */
  old: { received: string; days: number } | null
  onStartToday: () => void
  onStartPick: () => void
  onSummary: () => void
  onEdit: (c: Cell) => void
  onRemove: (c: Cell) => void
  setMed: (id: string, f: (m: DraftMed) => DraftMed) => void
}) {
  const d = props.draft
  return (
    <>
      <div className="mn-head">
        <p className="q">이렇게 먹는 거 맞나요?</p>
        {props.left > 0 && <span className="confirm-tag">확인할 것</span>}
      </div>
      <div className="card row mn-sum" data-testid="MN31-summary">
        <span className="grow">
          <span className="title">
            요약{d.dept ? ` · ${d.dept}` : ''} · 약 {d.meds.length}개
          </span>
          <span className="meta">
            {monthDay(d.startDate)} {firstText(d, todayIso())}부터
            {props.end ? ` · ${monthDay(props.end)}까지` : ''}
          </span>
        </span>
        <button className="btn xs" data-testid="MN31-sum-edit" onClick={props.onSummary}>
          고치기
        </button>
      </div>
      {props.old && (
        <div className="confirm-box mn-ask" data-testid="MN31o-ask">
          <b>이미 끝난 약일 수 있어요</b>
          <span>
            {monthDay(props.old.received)}에 받은 {props.old.days}일분이에요 · 언제부터 먹나요?
          </span>
          <div className="chips">
            <button className="chip on" data-testid="MN31o-today" onClick={props.onStartToday}>
              오늘부터
            </button>
            <button className="chip" data-testid="MN31o-pick" onClick={props.onStartPick}>
              날짜 고르기 ›
            </button>
          </div>
        </div>
      )}
      {props.cells.map((c) => {
        const ask = c.items.find((x) => x.line?.askTime)
        if (ask && ask.line) {
          // D-1221-02: 칸은 줄의 칸(점심 · 저녁)으로, 식전 시각은 식사 시각 − 30분(askSlot · askBefore)
          const slot = askSlot(ask.line)
          const meal = props.lifeAt[slot] ?? DEFAULT_LIFE_TIME[slot]
          const pick = (p: 'before' | 'meal') =>
            props.setMed(ask.med.id, (m) => ({
              ...m,
              lines: m.lines.map((l) => (l.id === ask.line!.id ? answerAsk(l, p, props.lifeAt) : l)),
            }))
          return (
            <div key={c.key} className="confirm-box mn-ask" data-testid="MN31-ask">
              <b>{SLOT_NAME[slot]} 식전 · 확인해 주세요</b>
              <span>{shortName(ask.med.name)} · 몇 시에 알려 드릴까요?</span>
              <div className="chips">
                <button className="chip on" data-testid="MN31-ask-before" onClick={() => pick('before')}>
                  {ampm(askBefore(ask.line, props.lifeAt))}
                </button>
                <button className="chip" data-testid="MN31-ask-meal" onClick={() => pick('meal')}>
                  {SLOT_NAME[slot]} 시간 그대로 {ampm(meal)}
                </button>
                <button className="chip" onClick={() => props.onEdit(c)}>
                  직접 ›
                </button>
              </div>
            </div>
          )
        }
        return (
          <div key={c.key} className="card row" data-testid="MN31-cell">
            <span className="grow">
              <span className="title">
                {c.items.some((x) => x.med.rangeCheck) ? (
                  // D-828-04: 사진에서 읽은 날짜 범위(매달 N~M일만)는 노랑으로 확인받는다
                  <>
                    {cellName({ ...c, repeat: DAILY })}
                    <Sure
                      label="먹는 날이 맞아요"
                      onSure={() =>
                        c.items.forEach((x) => props.setMed(x.med.id, (m) => ({ ...m, rangeCheck: undefined })))
                      }
                    >
                      {' '}
                      · {repeatText(c.repeat)}
                    </Sure>
                  </>
                ) : (
                  cellName(c)
                )}
              </span>
              <span className="meta">
                {c.items.map(({ med, line }, i) => {
                  const use = line ?? med.lines[0]
                  const days = use ? lineDays(med, use) : med.days
                  const amount = use && (
                    <Amount
                      line={use}
                      unit={med.unit}
                      onSure={() => props.setMed(med.id, (m) => sureAmount(m, use.amount))}
                    />
                  )
                  const daysSure = () => props.setMed(med.id, (m) => ({ ...m, daysCheck: undefined }))
                  return (
                    <span key={med.id}>
                      {i > 0 && ' · '}
                      {shortName(med.name)}{' '}
                      {med.slotCheck && (
                        // D-1226-35: 하루 횟수만으로 정한 칸은 약 이름 옆 노란 '추정' — 누르면 확인(VR-02)
                        <>
                          <Sure
                            label={`${shortName(med.name)} 먹는 때가 맞아요`}
                            onSure={() => props.setMed(med.id, (m) => ({ ...m, slotCheck: undefined }))}
                          >
                            추정
                          </Sure>{' '}
                        </>
                      )}
                      {c.prn ? (
                        <>
                          {amount ?? amountText(1, med.unit)} · 하루 최대 {med.prn?.maxPerDay ?? '-'}번
                          {med.daysCheck && (
                            <>
                              {' '}
                              <Sure label="며칠분이 맞아요" onSure={daysSure}>
                                ({med.days}일)
                              </Sure>
                            </>
                          )}
                        </>
                      ) : line ? (
                        <>
                          {amount}
                          {med.daysCheck ? (
                            <>
                              {' '}
                              <Sure label="며칠분이 맞아요" onSure={daysSure}>
                                ({days}일)
                              </Sure>
                            </>
                          ) : !line.guess && days ? (
                            <span> ({days}일)</span>
                          ) : null}
                        </>
                      ) : null}
                    </span>
                  )
                })}
              </span>
            </span>
            <button className="btn xs" onClick={() => props.onEdit(c)}>
              고치기
            </button>
            <button className="btn xs" onClick={() => props.onRemove(c)}>
              빼기
            </button>
          </div>
        )
      })}
    </>
  )
}

/** MN34 알림 미리보기: 같은 시각은 하나로(CR-11) */
function Preview(props: { draft: Draft; cells: Cell[]; lifeAt: Partial<Record<Slot, string>>; onTime: () => void }) {
  const byTime = new Map<string, { names: string[]; meal: string }>()
  const notes: string[] = []
  for (const c of props.cells) {
    if (c.prn) {
      notes.push(`필요할 때 ${josa(c.items.map((x) => shortName(x.med.name)).join(' · '), '는')} 알림 없음`)
      continue
    }
    if (c.repeat.kind !== 'daily') {
      const start =
        c.repeat.kind === 'cycle_days'
          ? `${monthDay(endDate(props.draft.startDate, c.repeat.from ?? 1) ?? props.draft.startDate)}부터`
          : ''
      notes.unshift(
        `${ampm(cellTime(c, props.lifeAt))} · ${josa(c.items.map((x) => shortName(x.med.name)).join(' · '), '는')} ${start}(${repeatText(c.repeat).replace(/만$/, '')})`,
      )
      continue
    }
    const t = cellTime(c, props.lifeAt)
    const cur = byTime.get(t) ?? { names: [], meal: '' }
    for (const { med, line } of c.items)
      cur.names.push(`${shortName(med.name)}${line && line.amount !== 1 ? ` ${amountText(line.amount, '')}` : ''}`)
    if (c.slot === 'before_breakfast' || c.meal === 'before')
      cur.meal = c.slot ? '아침 식전' : `${Number(t.slice(0, 2)) < 15 ? '점심' : '저녁'} 식전`
    byTime.set(t, cur)
  }
  return (
    <>
      <p className="q">내일은 이렇게 알려 드려요</p>
      <p className="why">
        <LineIcon name="bell" />
        같은 시각의 약은 한 번에 알려요
      </p>
      {[...byTime.entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([t, v]) => (
          <button key={t} className="card row mn-time" data-testid="MN34-time" onClick={props.onTime}>
            <b>{ampm(t)}</b>
            <span className="grow">{v.names.join(' · ')}</span>
            {v.meal && <small>{v.meal}</small>}
          </button>
        ))}
      {notes.length > 0 && <div className="mn-note">{notes.join(' · ')}</div>}
    </>
  )
}

/** MN8 알림 받기 */
function Alerts(props: {
  receivers: { id: string; label: string }[]
  /** 내 약이면 이 폰의 id. 놓쳤을 때 이 폰은 '한 번 더 묻기'(기본 켜짐)로 울린다 */
  self: string | null
  again: boolean
  value: { on: string[]; miss: string[]; endSoon: boolean; exact: boolean } | null
  onChange: (v: { on: string[]; miss: string[]; endSoon: boolean; exact: boolean }) => void
}) {
  const fill = useFill()
  const v = props.value ?? {
    on: [props.receivers[0].id],
    miss: props.receivers.filter((r, i) => (r.id === props.self ? props.again : i > 0)).map((r) => r.id),
    endSoon: true,
    exact: true,
  }
  useEffect(() => {
    if (!props.value) props.onChange(v)
  })
  const mins = useRingPrefs().again
  const missText = !props.self
    ? '{late_min}분 지나도 기록이 없으면'
    : props.receivers.length > 1
      ? `내 폰은 ${mins}분 · 가족은 {late_min}분 지나도 기록이 없으면`
      : `${mins}분 지나도 기록이 없으면 한 번 더`
  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id])
  return (
    <>
      <p className="q">약 먹을 시간에 알려 드릴까요?</p>
      <p className="label">제시간 알림 받을 폰</p>
      <div className="chips">
        {props.receivers.map((r) => (
          <button
            key={r.id}
            className={v.on.includes(r.id) ? 'chip on' : 'chip'}
            aria-pressed={v.on.includes(r.id)}
            data-testid="MN8-on"
            onClick={() => props.onChange({ ...v, on: toggle(v.on, r.id) })}
          >
            {r.label}
          </button>
        ))}
      </div>
      <p className="label">
        놓쳤을 때 알림 받을 폰 <small>{fill(missText)}</small>
      </p>
      <div className="chips">
        {props.receivers.map((r) => (
          <button
            key={r.id}
            className={v.miss.includes(r.id) ? 'chip on' : 'chip'}
            aria-pressed={v.miss.includes(r.id)}
            data-testid="MN8-miss"
            onClick={() => props.onChange({ ...v, miss: toggle(v.miss, r.id) })}
          >
            {r.label}
          </button>
        ))}
      </div>
      <p className="why">연결된 폰만 보여요 · 혼자 쓰면 '내 폰'만</p>
      <div className="card row">
        <span className="grow">
          <span className="title">{fill('약 떨어지기 {end_days}일 전 알림')}</span>
          <span className="meta">{fill('남은 양이 {end_days}일분이 되는 날 한 번')}</span>
        </span>
        <button
          className={v.endSoon ? 'switch on' : 'switch'}
          role="switch"
          aria-checked={v.endSoon}
          aria-label={fill('약 떨어지기 {end_days}일 전 알림')}
          data-testid="MN8-end"
          onClick={() => props.onChange({ ...v, endSoon: !v.endSoon })}
        />
      </div>
      <div className="card row">
        <span className="grow">
          <span className="title">{phoneWords().ringMed}</span>
          <span className="meta">{phoneWords().ringMedHow}</span>
        </span>
        <button
          className={v.exact ? 'switch on' : 'switch'}
          role="switch"
          aria-checked={v.exact}
          aria-label={phoneWords().ringMed}
          data-testid="MN8-exact"
          onClick={() => props.onChange({ ...v, exact: !v.exact })}
        />
      </div>
    </>
  )
}

/** MN7 약 먹는 시간 · X1 생활 시간(같은 화면, 그때는 '저장') */
export function LifeTimes(props: {
  id: string
  name: string
  life: Record<string, { at: string; weekend: string | null }>
  setLife: (
    f: (
      cur: Record<string, { at: string; weekend: string | null }>,
    ) => Record<string, { at: string; weekend: string | null }>,
  ) => void
  progress?: [number, number]
  hasBefore: boolean
  onBack: () => void
  label: string
  onNext: () => void
  busy?: boolean
}) {
  const [weekend, setWeekend] = useState(false)
  // TP1 시각 고르기(G-C2): 칸을 누르면 그 때의 시각 시트
  const [pick, setPick] = useState<Slot | null>(null)
  const get = (s: Slot) => {
    const v = props.life[s]
    return (weekend ? (v?.weekend ?? v?.at) : v?.at) ?? DEFAULT_LIFE_TIME[s]
  }
  const set = (s: Slot, t: string) =>
    props.setLife((cur) => {
      const v = cur[s] ?? { at: DEFAULT_LIFE_TIME[s], weekend: null }
      return { ...cur, [s]: weekend ? { ...v, weekend: t } : { ...v, at: t } }
    })
  const gap = (() => {
    const [a, b] = [get('before_breakfast'), get('morning')].map((t) => {
      const [h, m] = t.split(':').map(Number)
      return h * 60 + m
    })
    return b - a
  })()
  const sub: Partial<Record<Slot, string>> = { morning: '식후', lunch: '식후', dinner: '식후' }
  return (
    <Screen
      id={props.id}
      title="약 먹는 시간"
      onBack={props.onBack}
      progress={props.progress}
      count
      className="mn"
      footer={<Next label={props.busy ? '저장하는 중…' : props.label} disabled={props.busy} onClick={props.onNext} />}
    >
      <p className="q">{props.name ? `${josa(props.name, '는')} 보통` : '보통'} 몇 시에 먹나요?</p>
      <p className="mn-lead">적은 시각에 그대로 알림이 울려요</p>
      <div className="chips">
        <button
          className={weekend ? 'chip' : 'chip on'}
          data-testid={`${props.id}-weekday`}
          onClick={() => setWeekend(false)}
        >
          평일
        </button>
        <button
          className={weekend ? 'chip on' : 'chip'}
          data-testid={`${props.id}-weekend`}
          onClick={() => setWeekend(true)}
        >
          주말 · 공휴일
        </button>
      </div>
      {SLOTS5.map((s) => (
        <button
          key={s}
          type="button"
          className="card row mn-life"
          data-testid={`${props.id}-slot-${s}`}
          aria-label={`${SLOT_NAME[s]} 시각 ${ampm(get(s))} 바꾸기`}
          onClick={() => setPick(s)}
        >
          <span className="grow">
            <span className="title">{s === 'morning' ? '아침' : SLOT_NAME[s]}</span>
            {sub[s] && <span className="meta">{sub[s]}</span>}
          </span>
          <span className="mn-clock">{ampm(get(s))}</span>
          {PEN}
        </button>
      ))}
      {props.hasBefore && gap <= 30 && (
        <div className="confirm-box" data-testid={`${props.id}-gap`}>
          아침 식전 약이 있으면 아침과 30분 넘게 띄워 주세요
        </div>
      )}
      <p className="why">모든 약에 적용돼요 · 나중에 바꿀 수 있어요</p>
      {pick && (
        <TimeSheet
          title={`${pick === 'morning' ? '아침' : SLOT_NAME[pick]}은 몇 시에 먹나요?`}
          sub="적은 시각에 그대로 알림이 울려요"
          value={get(pick)}
          onClose={() => setPick(null)}
          onPick={(t) => {
            set(pick, t)
            setPick(null)
          }}
        />
      )}
    </Screen>
  )
}

/** MN1c 화면 가득 카메라(앱 화면 안 미리보기). 찍을 때마다 왼쪽에 쌓이고 × 로 뺀다 */
function Camera(props: {
  shots: string[]
  setShots: (f: (s: string[]) => string[]) => void
  onBack: () => void
  onDone: () => void
  /** D-1226-52: 카메라를 못 쓰면 이 화면에서 바로 사진첩 */
  onGallery: (files: FileList | null) => void
}) {
  const gallery = useRef<HTMLInputElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const [ready, setReady] = useState(false)
  const [denied, setDenied] = useState(false)
  useEffect(() => {
    let stream: MediaStream | null = null
    const md = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined
    if (!md?.getUserMedia) {
      setDenied(true)
      return
    }
    md.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 2400 } }, audio: false })
      .then((s) => {
        stream = s
        if (video.current) {
          video.current.srcObject = s
          void video.current.play().catch(() => undefined)
        }
        setReady(true)
      })
      .catch(() => setDenied(true))
    return () => stream?.getTracks().forEach((t) => t.stop())
  }, [])
  // D-1226-93: 카메라가 떴다고 '잘 보여요'라 하지 않고, 보이는 것을 살펴 말한다
  const [sight, setSight] = useState<Sight>(null)
  useEffect(() => {
    if (!ready) return
    const canvas = document.createElement('canvas')
    const timer = setInterval(() => video.current && setSight(lookAt(video.current, canvas)), 700)
    return () => clearInterval(timer)
  }, [ready])
  function shoot() {
    const v = video.current
    if (!v || !v.videoWidth) return
    const c = document.createElement('canvas')
    c.width = v.videoWidth
    c.height = v.videoHeight
    c.getContext('2d')?.drawImage(v, 0, 0)
    const url = c.toDataURL('image/jpeg', 0.9)
    props.setShots((s) => [...s, url].slice(-6))
  }
  const n = props.shots.length
  return (
    <div className="camera mn-camera" data-testid="screen-MN1c">
      <header className="top dark">
        <button className="back" aria-label="뒤로" data-testid="MN1c-back" onClick={props.onBack}>
          ‹
        </button>
        <h1>처방전 · 약봉투 찍기</h1>
        <span className="mn-flash">플래시 끔</span>
      </header>
      <div className="view">
        {/* D-1226-40: 영상이 없으면 안드로이드가 ▶ 그림을 그려 안내 글과 겹친다 — 카메라가 뜰 때까지 감춘다 */}
        <video ref={video} className={ready ? undefined : 'off'} playsInline muted />
        <span className="mn-corner" aria-hidden />
        <p className="mn-hint">
          {denied ? '카메라를 쓸 수 없어요. 사진첩에서 골라 주세요' : '글자가 다 보이게 네모 안에 맞춰요'}
        </p>
        {denied && (
          <>
            <button className="mn-gallery" data-testid="MN1c-gallery" onClick={() => gallery.current?.click()}>
              사진첩에서 고르기
            </button>
            <input
              ref={gallery}
              type="file"
              accept="image/*"
              multiple
              hidden
              data-testid="MN1c-gallery-input"
              onChange={(e) => props.onGallery(e.target.files)}
            />
          </>
        )}
        {sight === 'clear' && <span className="mn-ok">✓ 글자가 잘 보여요</span>}
        {sight === 'dark' && <span className="mn-ok dark">조금 더 밝게</span>}
      </div>
      <div className="mn-shoot">
        <div className="thumbs">
          {props.shots.slice(-2).map((s, i) => (
            <span key={i} className="mn-thumb">
              <img src={s} alt="" />
              <button aria-label="사진 빼기" onClick={() => props.setShots((all) => all.filter((x) => x !== s))}>
                ×
              </button>
            </span>
          ))}
        </div>
        <button className="shutter" aria-label="찍기" data-testid="MN1c-shutter" disabled={!ready} onClick={shoot} />
        <button className="done" data-testid="MN1c-done" disabled={n === 0} onClick={props.onDone}>
          다 찍었어요
          <small>{n}장 읽기</small>
        </button>
      </div>
      <p className="mn-foot">같은 약은 하나로 합쳐요</p>
    </div>
  )
}

/** MN321 약 추가 · 설정 공통 시트(+ MN321a 특수 주기) */
function MedSheet(props: {
  med: DraftMed | null
  cell?: Cell
  dict: DrugDict | null
  special: boolean
  setSpecial: (v: boolean) => void
  onClose: () => void
  onSave: (m: DraftMed, changed?: { line: DoseLine; from: number; to: number }) => void
}) {
  const init: DraftMed = props.med
    ? { ...props.med, unknown: false }
    : {
        id: newId(),
        name: '',
        unit: '정',
        days: 3,
        repeat: DAILY,
        lines: props.cell?.slot ? linesFor([props.cell.slot], 1) : [],
      }
  const [m, setM] = useState<DraftMed>(init)
  // 카드(MN52)에서 열었으면 그 칸의 줄 양을, 아니면 첫 줄 양을 고친다
  const focus = m.lines.find((l) => props.cell?.items.some((x) => x.line?.id === l.id)) ?? m.lines[0]
  const amount = focus?.amount ?? 1
  const guess = Boolean(focus?.guess)
  const slots = m.lines.filter((l) => l.slot).map((l) => l.slot!)
  const toggleSlot = (s: Slot) =>
    setM((x) => {
      const has = x.lines.some((l) => l.slot === s)
      return {
        ...x,
        prn: null,
        lines: has
          ? x.lines.filter((l) => l.slot !== s)
          : [
              ...x.lines,
              { id: lineId(), slot: s, time: null, meal: s === 'before_breakfast' ? 'before' : 'after', amount },
            ],
      }
    })
  const setAmount = (v: number) =>
    setM((x) => ({
      ...x,
      lines: x.lines.map((l) => (props.cell && focus && l.id !== focus.id ? l : { ...l, amount: v, guess: undefined })),
    }))
  const step = (d: number) => setAmount(Math.max(0.5, Math.min(20, amount + d)))
  const count = totalCount(m)
  const mismatch = m.envelopeTotal && count && m.envelopeTotal !== count
  if (props.special)
    return (
      <SpecialSheet
        med={m}
        onClose={() => props.setSpecial(false)}
        onSave={(x) => (setM(x), props.setSpecial(false))}
      />
    )
  return (
    <Sheet title={`${shortName(m.name) || '약'} · 언제 먹나요?`} onClose={props.onClose} closeX screenId="MN321">
      <p className="label">약 이름</p>
      <MnField
        id="mn321-name"
        autoFocus={!m.name}
        value={m.name}
        placeholder="약 이름"
        onChange={(e) => setM({ ...m, name: e.target.value })}
        data-testid="MN321-name"
      />
      {(m.nameChoices?.length ?? 0) > 0 && (
        <div className="chips">
          {m.nameChoices!.map((c) => (
            <button key={c} className="chip s check" onClick={() => setM({ ...m, name: c, nameChoices: [] })}>
              {shortName(c)}
            </button>
          ))}
        </div>
      )}
      <p className="label">
        언제 먹나요? <small>여러 개 골라요</small>
      </p>
      <div id="mn321-slots" className="chip-grid cols-4">
        {SLOTS5.map((s) => (
          <button
            key={s}
            className={slots.includes(s) ? 'chip on' : 'chip'}
            aria-pressed={slots.includes(s)}
            data-testid={`MN321-slot-${s}`}
            onClick={() => toggleSlot(s)}
          >
            {SLOT_NAME[s]}
          </button>
        ))}
        <button
          className={
            m.repeat.kind !== 'daily' || m.prn || m.lines.some((l) => l.time) ? 'chip on span-3' : 'chip span-3'
          }
          data-testid="MN321-special"
          onClick={() => props.setSpecial(true)}
        >
          직접 · 특수 주기 ›
        </button>
      </div>
      <p className="why">아침 · 점심 · 저녁은 식후 기본이에요</p>
      <p className="label">1회 양</p>
      <div className={guess ? 'stepper check' : 'stepper'} data-testid="MN321-amount">
        <button aria-label="빼기" onClick={() => step(-0.5)}>
          −
        </button>
        <output>
          {amountText(amount, m.unit)}
          {guess && <small className="mn-guess"> 추정</small>}
        </output>
        <button aria-label="더하기" onClick={() => step(0.5)}>
          +
        </button>
      </div>
      {!m.prn && (
        <>
          <p className="label">며칠분</p>
          <MnField
            inputMode="numeric"
            value={m.days ? String(m.days) : ''}
            unit="일"
            placeholder="며칠분"
            data-testid="MN321-days"
            onChange={(e) => {
              const n = Number(e.target.value.replace(/\D/g, ''))
              // 며칠분을 고치면 줄마다 다르던 며칠분(같은 약 여러 줄)도 이 값 하나로
              setM({
                ...m,
                days: n > 0 ? Math.min(365, n) : null,
                lines: m.lines.map((l) => ({ ...l, days: undefined })),
              })
            }}
          />
          <p className={mismatch ? 'confirm-box' : 'why'} data-testid="MN321-total">
            총 {totalTimes(m)}회 · 총 {amountText(count, m.unit)} ({totalTimes(m)}회 × {amountText(amount, '')})
            {m.envelopeTotal
              ? mismatch
                ? ` · 봉투에는 ${m.envelopeTotal}개인데 계산은 ${count}개예요`
                : ` · 봉투 총량 ${m.envelopeTotal} ✓`
              : ''}
          </p>
        </>
      )}
      <Next
        label="저장"
        testid="MN321-save"
        ask
        disabled={!m.name.trim() || (!m.prn && perDay(m) === 0)}
        why={!m.name.trim() ? '약 이름을 적어 주세요' : '언제 먹는지 골라 주세요'}
        focus={!m.name.trim() ? 'mn321-name' : 'mn321-slots'}
        onClick={() =>
          props.onSave(
            { ...m, name: m.name.trim(), daysCheck: undefined, slotCheck: undefined, rangeCheck: undefined },
            props.med && focus
              ? (() => {
                  const was = props.med.lines.find((l) => l.id === focus.id)?.amount ?? amount
                  return was !== amount ? { line: focus, from: was, to: amount } : undefined
                })()
              : undefined,
          )
        }
      />
    </Sheet>
  )
}

/** MN321a 직접 입력 · 특수 주기 */
function SpecialSheet(props: { med: DraftMed; onClose: () => void; onSave: (m: DraftMed) => void }) {
  const [m, setM] = useState(props.med)
  const kind: RepeatKind | 'prn' = m.prn ? 'prn' : m.repeat.kind
  const [range, setRange] = useState<'cycle_days' | 'month_days'>(
    m.repeat.kind === 'month_days' ? 'month_days' : 'cycle_days',
  )
  const rep = (r: Partial<Repeat>) => setM((x) => ({ ...x, prn: null, repeat: { ...x.repeat, ...r } as Repeat }))
  const amount = m.lines[0]?.amount ?? 1
  const times = m.lines.filter((l) => l.time)
  const hasTime = (t: string) => times.some((l) => l.time === t)
  const toggleTime = (t: string, meal: DoseLine['meal']) =>
    setM((x) => ({
      ...x,
      lines: hasTime(t)
        ? x.lines.filter((l) => l.time !== t)
        : [...x.lines, { id: lineId(), slot: null, time: t, meal, amount }],
    }))
  // '＋ 시각' → TP1 시각 고르기(v4.8: 다른 약 시각 칩 줄 삭제)
  const [adding, setAdding] = useState(false)
  const num = (v: string) => {
    const n = Number(v.replace(/\D/g, ''))
    return n > 0 ? n : null
  }
  const days = ['월', '화', '수', '목', '금', '토', '일']
  // D-1226-37: '매달'에 없는 날짜(113일 등)는 막는다
  const noSuchDay =
    (kind === 'month_days' || kind === 'cycle_days') &&
    range === 'month_days' &&
    [m.repeat.from, m.repeat.to].some((v) => v !== null && v !== undefined && (v < 1 || v > 31))
  return (
    <Sheet title={`${m.name || '약'} · 얼마나 자주 먹나요?`} onClose={props.onClose} closeX screenId="MN321a">
      <div className="chips">
        {KINDS.map((k) => (
          <button
            key={k.value}
            className={kind === k.value || (k.value === 'cycle_days' && kind === 'month_days') ? 'chip on' : 'chip'}
            data-testid={`MN321a-kind-${k.value}`}
            onClick={() =>
              k.value === 'prn'
                ? setM((x) => ({
                    ...x,
                    prn: { maxPerDay: x.prn?.maxPerDay ?? 2 },
                    repeat: DAILY,
                    lines: x.lines.slice(0, 1),
                  }))
                : rep({
                    kind: k.value === 'cycle_days' ? range : k.value,
                    n: k.value === 'every_n_days' ? 2 : (m.repeat.n ?? null),
                  })
            }
          >
            {k.label}
          </button>
        ))}
      </div>
      {(kind === 'cycle_days' || kind === 'month_days') && (
        <>
          <p className="label">기간 지정</p>
          <div className="chips">
            <button
              className={range === 'cycle_days' ? 'chip on' : 'chip'}
              onClick={() => (setRange('cycle_days'), rep({ kind: 'cycle_days' }))}
            >
              복용 시작 후
            </button>
            <button
              className={range === 'month_days' ? 'chip on' : 'chip'}
              onClick={() => (setRange('month_days'), rep({ kind: 'month_days' }))}
            >
              매달
            </button>
          </div>
          <div id="mn321a-range" className="mn-range" tabIndex={-1}>
            <MnField
              inputMode="numeric"
              value={m.repeat.from ? String(m.repeat.from) : ''}
              unit={range === 'cycle_days' ? '일째' : '일'}
              placeholder="시작"
              onChange={(e) => rep({ from: num(e.target.value) })}
              data-testid="MN321a-from"
            />
            <span>~</span>
            <MnField
              inputMode="numeric"
              value={m.repeat.to ? String(m.repeat.to) : ''}
              unit={range === 'cycle_days' ? '일째' : '일'}
              placeholder="끝"
              onChange={(e) => rep({ to: num(e.target.value) })}
              data-testid="MN321a-to"
            />
          </div>
          {/* D-828-04(희성님 12/20): 시작 · 끝을 넣는 뜻을 한 줄로 */}
          <p className="field-hint" data-testid="MN321a-range-hint">
            {noSuchDay
              ? '달에 없는 날짜예요. 1일부터 31일 사이로 적어 주세요'
              : range === 'month_days'
                ? m.repeat.from && m.repeat.to
                  ? `매달 ${m.repeat.from}일부터 ${m.repeat.to}일까지 먹어요`
                  : '매달 먹는 날짜를 적어 주세요(예: 1일 ~ 23일)'
                : m.repeat.from && m.repeat.to
                  ? `먹기 시작한 날을 1일째로 세어 ${m.repeat.from}~${m.repeat.to}일째에 먹어요`
                  : '먹기 시작한 날을 1일째로 세어 적어 주세요(예: 1일째 ~ 21일째)'}
          </p>
        </>
      )}
      {(kind === 'every_n_hours' || kind === 'every_n_weeks' || kind === 'every_n_days') && (
        <>
          <p className="label">
            {kind === 'every_n_hours' ? '몇 시간마다' : kind === 'every_n_weeks' ? '몇 주마다' : '며칠마다'}
          </p>
          <MnField
            inputMode="numeric"
            value={m.repeat.n ? String(m.repeat.n) : ''}
            onChange={(e) => rep({ n: num(e.target.value) })}
            data-testid="MN321a-n"
          />
        </>
      )}
      {(kind === 'weekdays' || kind === 'every_n_weeks') && (
        <div className="chips">
          {days.map((d, i) => {
            const on = (((m.repeat.weekdays ?? 0) >> i) & 1) === 1
            return (
              <button
                key={d}
                className={on ? 'chip on' : 'chip'}
                onClick={() => rep({ weekdays: (m.repeat.weekdays ?? 0) ^ (1 << i) || null })}
              >
                {d}
              </button>
            )
          })}
        </div>
      )}
      {kind === 'prn' && (
        <>
          <p className="label">하루 최대 몇 번</p>
          <MnField
            inputMode="numeric"
            value={m.prn?.maxPerDay ? `${m.prn.maxPerDay}번` : ''}
            onChange={(e) => setM({ ...m, prn: { maxPerDay: num(e.target.value) } })}
            data-testid="MN321a-max"
          />
        </>
      )}
      {kind !== 'prn' && (
        <>
          <p className="label">
            시각 <small>기본 5칸 말고 따로 정할 때</small>
          </p>
          <div className="chips">
            {times.map((l) => (
              <button key={l.id} className="chip on" onClick={() => toggleTime(l.time!, l.meal)}>
                {ampm(l.time!)}
              </button>
            ))}
            <button className="chip" data-testid="MN321a-add-time" onClick={() => setAdding(true)}>
              ＋ 시각
            </button>
          </div>
          {adding && (
            <TimeSheet
              title="알림 시각 더하기"
              value={times[times.length - 1]?.time ?? '21:00'}
              onClose={() => setAdding(false)}
              onPick={(t) => {
                if (!hasTime(t)) toggleTime(t, 'any')
                setAdding(false)
              }}
            />
          )}
        </>
      )}
      <Next
        label="확인"
        testid="MN321a-ok"
        disabled={noSuchDay}
        why={noSuchDay ? '달에 없는 날짜예요' : undefined}
        focus="mn321a-range"
        onClick={() => props.onSave(expandHours(m))}
      />
    </Sheet>
  )
}

/** n시간마다: 첫 시각부터 n시간 간격으로 하루 안 시각을 줄로 펼친다(CR-05) */
function expandHours(m: DraftMed): DraftMed {
  if (m.repeat.kind !== 'every_n_hours' || !m.repeat.n) return m
  const first = m.lines.find((l) => l.time)?.time ?? '08:00'
  const [h, mm] = first.split(':').map(Number)
  const amount = m.lines[0]?.amount ?? 1
  const lines: DoseLine[] = []
  for (let t = h * 60 + mm; t < 24 * 60; t += m.repeat.n * 60)
    lines.push({
      id: lineId(),
      slot: null,
      time: `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`,
      meal: 'any',
      amount,
    })
  return { ...m, lines }
}

/** MN51 요약 고치기 */
function SummarySheet(props: {
  draft: Draft
  /** 약 먹는 시간(CR-09 첫날 지난 칸 계산) */
  life: Partial<Record<Slot, string>>
  end: { date: string | null; by: string | null }
  /** 지금(yyyy-mm-ddThh:mm) — 첫 복용을 왜 그 칸으로 정했는지 한 줄 */
  now: string
  onClose: () => void
  onSave: (d: Draft) => void
}) {
  const [d, setD] = useState(props.draft)
  const end = draftEnd(d, props.life)
  return (
    <Sheet title="요약 고치기" onClose={props.onClose} closeX screenId="MN51">
      <p className="label">
        언제부터 먹나요? <small>묶음 안 모든 약에 같이</small>
      </p>
      <label className="field filled mn-date">
        <span className="grow">
          {d.startDate.slice(0, 4)}년 {monthDay(d.startDate)}
          {d.startDate === props.now.slice(0, 10) ? ' (오늘)' : ''}
        </span>
        {PEN}
        <input
          type="date"
          aria-label="언제부터 먹나요"
          value={d.startDate}
          onChange={(e) => {
            const startDate = e.target.value
            // 오늘 밤 직접 시각부터였으면 고른 날은 아침부터
            if (startDate) setD({ ...d, startDate, ...(d.passed && { passed: undefined, firstSlot: 'morning' }) })
          }}
          data-testid="MN51-start"
        />
      </label>
      <p className="label">첫 복용</p>
      <div className="chips">
        {(['morning', 'lunch', 'dinner', 'bedtime'] as Slot[]).map((s) => (
          <button
            key={s}
            className={d.firstSlot === s && !d.passed ? 'chip on' : 'chip'}
            onClick={() => setD({ ...d, firstSlot: s, passed: undefined })}
          >
            {SLOT_NAME[s]}
          </button>
        ))}
      </div>
      {d.passed && <p className="why">오늘 {firstText(d, props.now.slice(0, 10))} 약이 남아 오늘부터로 정했어요</p>}
      {d.startDate === props.now.slice(0, 10) && d.firstSlot === firstSlotAfter(props.now, props.life) && (
        <p className="why">
          지금 {ampm(props.now.slice(11, 16)).replace(/:00$/, '시')}라 {SLOT_NAME[d.firstSlot]}부터로 정했어요
        </p>
      )}
      <p className="label">
        끝나는 날 <small>약마다 며칠분으로 계산</small>
      </p>
      <div className="mn-readonly" data-testid="MN51-end">
        <b>{end.date ? `${end.date.slice(0, 4)}년 ${monthDay(end.date)}` : '-'}</b>
        {end.by && <small> · {end.by} 기준(가장 늦게 끝남)</small>}
      </div>
      <p className="label">
        진료과 <small>모르면 비워 둬요</small>
      </p>
      <MnField
        value={d.dept}
        placeholder="진료과"
        onChange={(e) => setD({ ...d, dept: e.target.value })}
        data-testid="MN51-dept"
      />
      <Next label="저장" testid="MN51-save" onClick={() => props.onSave(d)} />
    </Sheet>
  )
}

/** MNA1 직접 입력: 한 화면에서 약을 계속 넣고, 끝난 약은 위에 카드로 쌓임(BR-06) */
function Manual(props: {
  draft: Draft
  dict: DrugDict | null
  progress?: [number, number]
  onBack: () => void
  onAdd: (m: DraftMed) => void
  onEditDone: (id: string) => void
  onFinish: (m: DraftMed | null) => void
}) {
  const prev = props.draft.meds[props.draft.meds.length - 1]
  const fresh = (): DraftMed => ({ id: newId(), name: '', unit: '정', days: prev?.days ?? 3, repeat: DAILY, lines: [] })
  const [m, setM] = useState<DraftMed>(fresh)
  const [same, setSame] = useState(false)
  const [special, setSpecial] = useState(false)
  const amount = m.lines[0]?.amount ?? 1
  const slots = m.lines.filter((l) => l.slot).map((l) => l.slot!)
  const ok = m.name.trim() && (m.lines.length > 0 || Boolean(m.prn))
  // R-1220-02: 꺼진 '다음 약 더하기 · 입력 끝'도 이유 한 줄 + 누르면 그 칸에 포커스(화면명세 2.6)
  const guide = useGuide(
    !ok,
    !m.name.trim() ? '약 이름을 적어 주세요' : '언제 먹는지 골라 주세요',
    !m.name.trim() ? 'mna1-name' : 'mna1-slots',
  )
  const cands =
    props.dict && m.name.trim().length >= 2
      ? props.dict
          .prefix(m.name)
          .map((x) => x.name)
          .filter((n) => n !== m.name)
      : []
  const toggle = (s: Slot) =>
    setM((x) => ({
      ...x,
      lines: x.lines.some((l) => l.slot === s)
        ? x.lines.filter((l) => l.slot !== s)
        : [
            ...x.lines,
            { id: lineId(), slot: s, time: null, meal: s === 'before_breakfast' ? 'before' : 'after', amount },
          ],
    }))
  return (
    <Screen
      id="MNA1"
      title="직접 입력"
      onBack={props.onBack}
      progress={props.progress}
      count
      className="mn"
      footer={
        <>
          {guide.note}
          <div className="btn-row">
            <button
              className="btn l"
              data-testid="MNA1-next-med"
              {...guide.button}
              onClick={() => {
                if (guide.blocked()) return
                props.onAdd({ ...m, name: m.name.trim() })
                setM(fresh())
                setSame(false)
              }}
            >
              다음 약 더하기
            </button>
            <button
              className="btn l primary"
              data-testid="MNA1-done"
              {...(props.draft.meds.length === 0 ? guide.button : {})}
              onClick={() => {
                if (props.draft.meds.length === 0 && guide.blocked()) return
                props.onFinish(ok ? { ...m, name: m.name.trim() } : null)
              }}
            >
              입력 끝
            </button>
          </div>
        </>
      }
    >
      {props.draft.meds.map((x) => (
        <div key={x.id} className="card row mn-done-med" data-testid="MNA1-done-med">
          <span className="mn-tick" aria-hidden>
            ✓
          </span>
          <span className="grow">{medLine(x).replace(/^/, `${x.name} · `)}</span>
          <small>총 {totalTimes(x)}회</small>
          <button className="btn xs" onClick={() => props.onEditDone(x.id)}>
            고치기
          </button>
        </div>
      ))}
      <p className="label">약 이름</p>
      <MnField
        value={m.name}
        key={m.id}
        id="mna1-name"
        autoFocus={!m.name}
        placeholder="약 이름"
        onChange={(e) => setM({ ...m, name: e.target.value })}
        data-testid="MNA1-name"
      />
      {cands.length > 0 && (
        <div className="chips mn-cands">
          {cands.map((c) => (
            <button key={c} className="chip s" onClick={() => setM({ ...m, name: c, registry: undefined })}>
              {c}
            </button>
          ))}
          <small className="why">약 목록에서 찾은 후보</small>
        </div>
      )}
      <div className="mn-head">
        <p className="label">언제 먹나요?</p>
        {prev && (
          <button
            className={same ? 'chip s on' : 'chip s'}
            data-testid="MNA1-same"
            onClick={() => {
              setSame(true)
              setM((x) => ({
                ...x,
                days: prev.days,
                repeat: prev.repeat,
                lines: prev.lines.map((l) => ({ ...l, id: lineId(), amount })),
              }))
            }}
          >
            앞 약과 같게
          </button>
        )}
      </div>
      <div id="mna1-slots" className="chips">
        {SLOTS5.map((s) => (
          <button
            key={s}
            className={slots.includes(s) ? 'chip on' : 'chip'}
            data-testid={`MNA1-slot-${s}`}
            onClick={() => toggle(s)}
          >
            {SLOT_NAME[s]}
          </button>
        ))}
        <button
          className={m.prn || m.repeat.kind !== 'daily' || m.lines.some((l) => l.time) ? 'chip on' : 'chip'}
          data-testid="MNA1-direct"
          onClick={() => setSpecial(true)}
        >
          직접 ›
        </button>
      </div>
      {special && (
        <SpecialSheet
          med={m}
          onClose={() => setSpecial(false)}
          onSave={(x) => {
            setM(x)
            setSpecial(false)
          }}
        />
      )}
      <p className="label">1회 양</p>
      <div className="stepper">
        <button
          aria-label="빼기"
          onClick={() =>
            setM((x) => ({ ...x, lines: x.lines.map((l) => ({ ...l, amount: Math.max(0.5, amount - 0.5) })) }))
          }
        >
          −
        </button>
        <output>{amountText(amount, m.unit)}</output>
        <button
          aria-label="더하기"
          onClick={() =>
            setM((x) => ({ ...x, lines: x.lines.map((l) => ({ ...l, amount: Math.min(20, amount + 0.5) })) }))
          }
        >
          +
        </button>
      </div>
      <p className="label">며칠분</p>
      <MnField
        inputMode="numeric"
        value={m.days ? String(m.days) : ''}
        unit="일"
        after={same ? ' · 앞 약과 같음' : undefined}
        placeholder="며칠분"
        data-testid="MNA1-days"
        onChange={(e) => {
          const n = Number(e.target.value.replace(/\D/g, ''))
          setSame(false)
          setM({ ...m, days: n > 0 ? Math.min(365, n) : null })
        }}
      />
      <p className="why">
        총 {totalTimes(m)}회 · 총 {amountText(totalCount(m), m.unit)} ({totalTimes(m)}회 × {amountText(amount, '')})
      </p>
    </Screen>
  )
}

/** 더보기 › 생활 시간: MN7과 같은 화면, '저장' 버튼 · 진행 표시 없음(화면명세 v4.7 MN7) */
export function LifeTimeEdit(props: { onBack: () => void }) {
  const app = useApp()
  const person = app.person!
  const rows = useRows('life_time', { person_id: person })
  const meds = useRows('dose_schedule', { person_id: person })
  const persons = useRows('person', {})
  const [life, setLife] = useState<Record<string, { at: string; weekend: string | null }>>({})
  const [busy, setBusy] = useState(false)
  const merged = useMemo(() => {
    const base = Object.fromEntries(
      rows.map((l) => [
        String(l.slot),
        { at: String(l.at_time).slice(0, 5), weekend: l.weekend_time ? String(l.weekend_time).slice(0, 5) : null },
      ]),
    )
    return { ...base, ...life }
  }, [rows, life])
  return (
    <LifeTimes
      id="X1L"
      name={String(persons.find((p) => p.id === person)?.display_name ?? '')}
      life={merged}
      setLife={(f) => setLife(() => f(merged))}
      hasBefore={meds.some((s) => s.slot === 'before_breakfast' && !s.deleted_at)}
      onBack={props.onBack}
      label="저장"
      busy={busy}
      onNext={async () => {
        setBusy(true)
        try {
          await saveLifeTimes(app.store, person, life, false, app.me)
          app.bump()
          props.onBack()
        } finally {
          setBusy(false)
        }
      }}
    />
  )
}

/** 값이 있는 칸은 먹색 2px 테두리(dana-b4.css .field.filled, 와이어프레임 MN 화면) */
function MnField(props: Parameters<typeof Field>[0]) {
  return (
    <Field
      {...props}
      className={[props.className, props.value ? 'filled' : ''].filter(Boolean).join(' ') || undefined}
    />
  )
}

/** 시험용(D-617-11): 읽은 결과 제목을 2초 길게 누르면 폰이 읽은 글자 줄을 파일로 공유. 보이는 모양은 그대로 */
function HoldTitle(props: { text: string }) {
  const timer = useRef<number | undefined>(undefined)
  const stop = () => window.clearTimeout(timer.current)
  const start = () => {
    stop()
    timer.current = window.setTimeout(() => void shareTrace(DanaCore), 2000)
  }
  return (
    <span
      className="hold-title"
      onPointerDown={start}
      onPointerUp={stop}
      onPointerLeave={stop}
      onContextMenu={(e) => e.preventDefault()}
    >
      {props.text}
    </span>
  )
}
