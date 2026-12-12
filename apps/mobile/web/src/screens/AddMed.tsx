import type { Row } from '../bridge/core'
import { Capacitor } from '@capacitor/core'
import { useLeaveGuard } from '../ui/leave'
import { useEffect, useRef, useState } from 'react'
import { nameOf, useApp, useRows } from '../app/context'
import { addDays, hhmm, monthDay } from '../app/time'
import { DanaCore } from '../bridge/core'
import { why } from '../data/people'
import { type Checked } from '../data/drugDict'
import { loadDict, refreshDict } from '../data/drugDictStore'
import { slotsFor, type Envelope } from '../data/envelope'
import { readNotice } from '../data/readNotice'
import { readEnvelope } from '../data/photoRead'
import { DEFAULT_LIFE_TIME, SLOT_LABEL, type Slot } from '../data/planner'
import { newId, todayIso } from '../data/store'
import { Chips, Choice, ICONS, Next, Question, Screen, Sheet, TestScope } from '../ui/kit'
import { useToTop } from '../ui/scroll'
import { MoodPic } from '../ui/yeonami'
import { DrugNameField, PillFinder } from './DrugFind'
import { useActivePauses } from './Pause'
import { josa } from '../app/josa'

/** MP1 언제 먹나요(B4) */
const PRN_WHEN = ['열이 날 때', '아플 때', '토할 것 같을 때', '잠이 안 올 때']

/**
 * 약 등록 워크플로우(B5 묶음 3): MA1 → MD1 → MD2 → MD3 → (2개 이상: MA3) → MA4 묶음 / MA5 개별 → MA6 → MA7 → MA8 → MA9
 * 필요할 때 약: MA1 → MP1 → MP2 → 저장.
 * 사진 읽기: MA1 → MA2a(폰 안에서 읽는 중) → MA2(읽은 것 확인) → MD3(고치기) → 같은 길. 브라우저에서는 직접 적기만.
 */
type Step =
  | 'MA1'
  | 'MA1r'
  | 'MA2a'
  | 'MA2'
  | 'MD1'
  | 'MD2'
  | 'MD3'
  | 'MA3'
  | 'MA4'
  | 'MA5'
  | 'MA6'
  | 'MA7'
  | 'MA8'
  | 'MA9'
  | 'MP1'
  | 'MP2'

interface Med {
  id: string
  name: string
  amount: number
  unit: string
  /** MD1b 모양으로 적음: {"color","form","mark"} JSON(E 열) */
  shape?: string
  /** MD1 허가 목록에서 고름: 품목기준코드(E 열 + 블라인드 인덱스) */
  registry?: string
}

type Meal = 'before' | 'after' | 'any'
interface SlotPlan {
  meds: string[] // 약 id
  meal: Meal
  quiet: boolean
}

const SLOTS: Slot[] = ['morning', 'lunch', 'dinner', 'bedtime']
const MEAL: { value: Meal; label: string }[] = [
  { value: 'before', label: '식전' },
  { value: 'after', label: '식후 30분' },
  { value: 'any', label: '식사와 상관없이' },
]

/** D-025 한 번 양: 0보다 큰 수만(음수·0·글자는 1), 0.25 단위, 많아도 99 */
export function validAmount(v: string): number {
  const n = Number(v)
  if (!Number.isFinite(n) || n <= 0) return 1
  return Math.min(99, Math.round(n * 4) / 4 || 0.25)
}

/** I-011: 한 번 양이 흔치 않게 많으면(알약·포·캡슐 5 넘게, 물약 30mL 넘게) 한 번 더 묻는다 */
export function bigAmount(amount: number, unit: string): boolean {
  return unit === 'mL' ? amount > 30 : amount > 5
}

export function AddMed(props: { onClose: () => void; onDone: () => void }) {
  const app = useApp()
  const person = app.person!
  const life = useRows('life_time', { person_id: person })
  const existing = useRows('medication', { person_id: person })
  const bundles = useRows('med_bundle', { person_id: person }, 'received_date desc', 30)
  const oldSchedules = useRows('dose_schedule', { person_id: person })
  const oldItems = useRows('schedule_item', { person_id: person })
  const lifeAt = (s: Slot) => String(life.find((l) => l.slot === s)?.at_time ?? DEFAULT_LIFE_TIME[s])
  // D-077 ②: 보이는 시각은 앞 0 없이(7:30, I-018)
  const lifeShow = (s: Slot) => hhmm(lifeAt(s))

  const allPause = useActivePauses(person).find((p) => !p.bundle_id && String(p.starts_date) <= todayIso())
  const [step, setStep] = useState<Step>('MA1')
  useToTop(step) // D-033 단계가 바뀌면 맨 위부터
  const [history, setHistory] = useState<Step[]>([])
  const [meds, setMeds] = useState<Med[]>([])
  const [draft, setDraft] = useState<Med>({ id: newId(), name: '', amount: 1, unit: '정' })
  const [shapeOpen, setShapeOpen] = useState(false)
  const [askBig, setAskBig] = useState(false)
  const putDraft = () => {
    setAskBig(false)
    setMeds((ms) => [...ms.filter((m) => m.id !== draft.id), { ...draft, name: draft.name.trim() }])
    setShapeOpen(false)
    go('MD3')
  }
  // 약 이름을 못 찾아 Nano로 한 번 더 읽는 중(MA2a 문구)
  const [readingAgain, setReadingAgain] = useState(false)
  const [received, setReceived] = useState(todayIso())
  const [hospital, setHospital] = useState('')
  const [nameOwn, setNameOwn] = useState('') // D-045 MA4 묶음 이름(비우면 받은 날 + 병원)
  const [together, setTogether] = useState<'bundle' | 'single' | 'mixed'>('bundle')
  const [left, setLeft] = useState<Record<string, number | null>>({})
  const [afterEnd, setAfterEnd] = useState<'again' | 'stop'>('again')
  const [slots, setSlots] = useState<Record<Slot, SlotPlan>>(
    () =>
      Object.fromEntries(SLOTS.map((s) => [s, { meds: [], meal: 'after', quiet: false }])) as unknown as Record<
        Slot,
        SlotPlan
      >,
  )
  const [single, setSingle] = useState<Record<string, { slots: Slot[]; meal: Meal }>>({})
  const [days, setDays] = useState<number | null>(7)
  const [keepTaking, setKeepTaking] = useState(false)
  const [prn, setPrn] = useState({
    maxPerDay: 3,
    received: 9,
    when: '' as string,
    how: 'prn' as 'prn' | 'daily',
    gap: null as number | null,
  })
  const [saving, setSaving] = useState(false)
  // 사진에서 읽은 것 + 약 이름 사전에 맞춘 결과(맞춘 약은 품목기준코드, 못 맞추면 확인 필요)
  const [photo, setPhoto] = useState<(Omit<Envelope, 'meds'> & { meds: Checked[] }) | null>(null)
  const [readError, setReadError] = useState('')
  const canRead = Capacitor.isNativePlatform()
  // 약 이름 사전: 7일 지났으면 뒤에서 조용히 새로 받는다(사진을 읽을 수 있는 폰에서만)
  useEffect(() => {
    const get = app.people.drugDict?.bind(app.people)
    if (canRead && get) void refreshDict(get)
  }, [canRead, app.people])
  const [error, setError] = useState('')

  const go = (s: Step) => {
    setHistory((h) => [...h, step])
    setStep(s)
  }
  const { tryLeave, guard } = useLeaveGuard(meds.length > 0 || Boolean(draft.name.trim()))
  const back = () => {
    if (history.length === 0) return tryLeave(props.onClose)
    setStep(history[history.length - 1])
    setHistory((h) => h.slice(0, -1))
  }
  const who = person === app.me ? '' : `${nameOf(app.persons, person)} · `
  const dup = existing.find((m) => String(m.name).trim() === draft.name.trim() && !m.deleted_at)
  const total = 4
  // 받은 날로 세면 이미 끝난 약(오래된 봉투)이면 오늘부터 센다. 받은 날(처방일)은 그대로 둔다
  const stale = Boolean(days && addDays(received, days - 1) < todayIso())
  // D-078: 먹는 중인 묶음을 '같은 약 다시 받음'으로 넣으면 앞 묶음 끝난 다음 날부터 이어서(또는 오늘부터 바꾸기)
  const [refillPrev, setRefillPrev] = useState<{ id: string; ends: string | null } | null>(null)
  const [joinMode, setJoinMode] = useState<'continue' | 'replace' | 'both' | null>(null)
  const [askJoin, setAskJoin] = useState(false)
  const [dupWarn, setDupWarn] = useState<string[] | null>(null)
  const [dupOk, setDupOk] = useState(false)
  const startOn = refillPrev?.ends && joinMode === 'continue' ? addDays(refillPrev.ends, 1) : todayIso()
  const fromDay = refillPrev?.ends && joinMode === 'continue' ? startOn : stale ? todayIso() : received
  const endsOn = days ? addDays(fromDay, days - 1) : null
  const usedInBundle = new Set(SLOTS.flatMap((s) => slots[s].meds))
  const singles = together === 'single' ? meds : meds.filter((m) => !usedInBundle.has(m.id))

  // MA1 같은 약 다시 받음: 필요할 때 약이 아닌 묶음
  const refillable = bundles.filter(
    (b) => !b.deleted_at && existing.some((m) => m.bundle_id === b.id && !m.is_prn && !m.deleted_at),
  )
  function refill(b: Row) {
    const old = existing.filter((m) => m.bundle_id === b.id && !m.is_prn && !m.deleted_at)
    const map = new Map(old.map((m) => [String(m.id), newId()]))
    setMeds(
      old.map((m) => ({
        id: map.get(String(m.id))!,
        name: String(m.name),
        amount: Number(m.amount ?? 1),
        unit: String(m.unit ?? '정'),
        ...(m.shape ? { shape: String(m.shape) } : {}),
      })),
    )
    const scheds = oldSchedules.filter((x) => x.bundle_id === b.id && x.slot && !x.deleted_at)
    setSlots((cur) => {
      const next = { ...cur }
      for (const x of scheds) {
        const slot = x.slot as Slot
        const ids = oldItems.filter((i) => i.schedule_id === x.id).map((i) => map.get(String(i.medication_id))!)
        next[slot] = { meds: ids.filter(Boolean), meal: (x.meal as Meal) ?? 'after', quiet: x.alert_mode === 'quiet' }
      }
      return next
    })
    // 앞 묶음이 아직 먹는 중이면(끝날이 오늘 이후) 저장 때 이어 갈지 묻는다
    const today = todayIso()
    const live = scheds.filter((x) => !x.ends_date || String(x.ends_date) >= today)
    const ends = live.some((x) => !x.ends_date)
      ? null
      : live
          .map((x) => String(x.ends_date))
          .sort()
          .pop()
    // 끝날 없이 먹는 묶음이면 이어서는 없음(ends null) — 오늘부터 바꾸기 / 따로 하나 더만
    setRefillPrev(b.status === 'active' && live.length ? { id: String(b.id), ends: ends ?? null } : null)
    setJoinMode(null)
    setTogether('bundle')
    setHospital(String(b.hospital ?? ''))
    setReceived(todayIso())
    go('MA6')
  }

  function toggleSlotMed(s: Slot, id: string) {
    setSlots((cur) => {
      const has = cur[s].meds.includes(id)
      return { ...cur, [s]: { ...cur[s], meds: has ? cur[s].meds.filter((x) => x !== id) : [...cur[s].meds, id] } }
    })
  }

  // 저장을 다시 눌러도 같은 줄을 고쳐 쓰게(새 줄이 겹겹이 생기지 않게) id를 이 화면 동안 고정한다
  const ids = useRef(new Map<string, string>())
  const idOf = (key: string) => {
    let v = ids.current.get(key)
    if (!v) ids.current.set(key, (v = newId()))
    return v
  }

  /** 같은 이름의 약이 같은 때(아침 · 점심…)에 이미 먹는 중인지 — 두 번 묻지 않게 저장 전에 알림 */
  function duplicates(): string[] {
    const today = todayIso()
    const out: string[] = []
    for (const slot of SLOTS) {
      const ids =
        together === 'single'
          ? meds.filter((m) => single[m.id]?.slots.includes(slot)).map((m) => m.id)
          : slots[slot].meds
      for (const id of ids) {
        const name = meds.find((m) => m.id === id)?.name.trim()
        if (!name) continue
        const hit = oldSchedules.some(
          (x) =>
            !x.deleted_at &&
            x.slot === slot &&
            !(joinMode && joinMode !== 'both' && x.bundle_id === refillPrev?.id) &&
            (!x.ends_date || String(x.ends_date) >= (joinMode === 'continue' ? startOn : today)) &&
            bundles.some((b) => b.id === x.bundle_id && b.status === 'active') &&
            oldItems.some(
              (i) =>
                i.schedule_id === x.id &&
                existing.some((m) => m.id === i.medication_id && !m.deleted_at && String(m.name).trim() === name),
            ),
        )
        if (hit) out.push(`${name} · ${SLOT_LABEL[slot]}`)
      }
    }
    return [...new Set(out)]
  }

  async function save() {
    if (refillPrev && !joinMode) return setAskJoin(true)
    const dups = dupOk ? [] : duplicates()
    if (dups.length) return setDupWarn(dups)
    setSaving(true)
    setError('')
    try {
      const s = app.store
      const base = { person_id: person }
      const medRow = (m: Med, bundleId: string) => ({
        ...base,
        id: m.id,
        bundle_id: bundleId,
        name: m.name,
        source: photo ? 'photo' : 'manual',
        amount: m.amount,
        unit: m.unit,
        is_prn: false,
        prescribed_date: received,
        days_supply: keepTaking ? null : days,
        // D-083: 화면에 보인 끝날(이어서 · 오래된 봉투는 그날부터) 그대로
        ends_date: keepTaking || !days ? null : endsOn,
        remaining: left[m.id] ?? null,
        remind_before_end: !keepTaking && afterEnd === 'again',
        ...(m.shape ? { shape: m.shape } : {}),
        ...(m.registry ? { registry_code: m.registry, source: 'registry' } : {}),
      })
      const scheduleRow = (bundleId: string, slot: Slot, meal: Meal, quiet: boolean) => ({
        ...base,
        id: idOf(`schedule:${bundleId}:${slot}`),
        bundle_id: bundleId,
        slot,
        fixed_time: null,
        meal,
        alert_mode: quiet ? 'quiet' : 'sound',
        starts_date: startOn,
        ends_date: keepTaking ? null : endsOn,
      })
      const inBundle = meds.filter((m) => together !== 'single' && usedInBundle.has(m.id))
      if (inBundle.length > 0) {
        const bid = idOf('bundle')
        await s.write('med_bundle', {
          ...base,
          id: bid,
          kind: 'bundle',
          name: bundleName(),
          received_date: received,
          hospital: hospital || null,
          from_photo: Boolean(photo),
          status: 'active',
        })
        for (const m of inBundle) await s.write('medication', medRow(m, bid))
        for (const slot of SLOTS) {
          const p = slots[slot]
          if (p.meds.length === 0) continue
          const sch = scheduleRow(bid, slot, p.meal, p.quiet)
          await s.write('dose_schedule', sch)
          for (const id of p.meds)
            await s.write('schedule_item', {
              ...base,
              id: idOf(`item:${sch.id}:${id}`),
              schedule_id: sch.id,
              medication_id: id,
            })
        }
      }
      for (const m of singles) {
        const plan = single[m.id]
        if (!plan || plan.slots.length === 0) continue
        const bid = idOf(`single:${m.id}`)
        await s.write('med_bundle', {
          ...base,
          id: bid,
          kind: 'single',
          name: m.name,
          received_date: received,
          hospital: hospital || null,
          from_photo: Boolean(photo),
          status: 'active',
        })
        await s.write('medication', medRow(m, bid))
        for (const slot of plan.slots) {
          const sch = scheduleRow(bid, slot, plan.meal, slots[slot].quiet)
          await s.write('dose_schedule', sch)
          await s.write('schedule_item', {
            ...base,
            id: idOf(`item:${sch.id}:${m.id}`),
            schedule_id: sch.id,
            medication_id: m.id,
          })
        }
      }
      if (refillPrev && joinMode === 'replace') {
        // 오늘부터 바꾸기: 앞 묶음은 어제까지(오늘 적은 기록은 그대로) · 끝난 약으로
        const yesterday = addDays(todayIso(), -1)
        for (const x of oldSchedules.filter((x) => x.bundle_id === refillPrev.id && !x.deleted_at))
          if (!x.ends_date || String(x.ends_date) > yesterday)
            await s.write('dose_schedule', { id: x.id, ends_date: yesterday })
        await s.write('med_bundle', { id: refillPrev.id, status: 'ended' })
      }
      app.bump()
      go('MA9')
    } catch (e) {
      setError(`저장하지 못했어요. 다시 눌러 주세요 (${why(e)})`)
    } finally {
      setSaving(false)
    }
  }

  async function savePrn() {
    setSaving(true)
    try {
      const bid = newId()
      const base = { person_id: person }
      await app.store.write('med_bundle', {
        ...base,
        id: bid,
        kind: 'single',
        name: draft.name,
        received_date: todayIso(),
        from_photo: false,
        status: 'active',
      })
      await app.store.write('medication', {
        ...base,
        id: draft.id,
        bundle_id: bid,
        name: draft.name,
        source: 'manual',
        amount: draft.amount,
        unit: draft.unit,
        is_prn: true,
        remind_before_end: false,
      })
      await app.store.write('prn_rule', {
        ...base,
        id: newId(),
        medication_id: draft.id,
        max_per_day: prn.maxPerDay,
        received_count: prn.received,
        when_text: prn.when.trim() || null,
        how: prn.how === 'daily' ? '매일 정해서' : '필요할 때만',
        interval_hint_min: prn.gap,
      })
      app.bump()
      props.onDone()
    } finally {
      setSaving(false)
    }
  }

  /** MA2a: 찍기(또는 사진 고르기) → 폰 안에서 읽기 → MA2 */
  // BACK-11 읽는 중에 뒤로 가면 늦게 온 결과는 버린다(화면이 멋대로 넘어가지 않게)
  const readTurn = useRef(0)
  async function readPhoto(source: 'camera' | 'gallery') {
    setReadError('')
    go('MA2a')
    const turn = ++readTurn.current
    try {
      const out = await DanaCore.readPhoto({ source })
      if (turn !== readTurn.current) return
      if (out.cancelled) return setStep('MA1')
      const dict = await loadDict()
      if (turn !== readTurn.current) return
      // 약 이름을 못 찾았을 때만 기기 안 Nano로 한 번 더(지원 폰만, 10초 안팎)
      const r = await readEnvelope(out.lines, todayIso(), dict, {
        askNano: () => DanaCore.askNano(),
        dropPhoto: () => DanaCore.dropPhoto(),
        onNano: () => turn === readTurn.current && setReadingAgain(true),
      })
      setReadingAgain(false)
      if (turn !== readTurn.current) return
      setPhoto({ ...r.envelope, meds: r.meds })
      setStep('MA2')
    } catch (e) {
      // 처음 한 번: 글자 읽기 모델을 폰이 받는 중(Google Play 서비스)
      const downloading = (e as { code?: string })?.code === 'OCR_MODEL_DOWNLOADING'
      setReadError(
        downloading
          ? '글자 읽기를 준비하고 있어요(처음 한 번). 1~2분 뒤 다시 찍거나 직접 적어 주세요'
          : '사진을 읽지 못했어요. 다시 찍거나 직접 적어 주세요',
      )
      if (turn === readTurn.current) setStep('MA1')
    }
  }

  /** MA2 '맞아요': 읽은 것으로 채우고 MD3에서 고친다 */
  function applyPhoto(e: NonNullable<typeof photo>) {
    const list: Med[] = e.meds.map((m) => ({
      id: newId(),
      name: m.name,
      amount: m.amount,
      unit: m.unit,
      // 사전에서 확실히 맞춘 약만 허가 품목으로 이어 둔다(오인식 보정·만료 품목은 사람이 확인)
      ...(m.itemSeq && !m.needsCheck ? { registry: m.itemSeq } : {}),
    }))
    setMeds(list)
    if (e.received) setReceived(e.received)
    if (e.days) setDays(e.days)
    if (e.hospital || e.pharmacy) setHospital(e.hospital ?? e.pharmacy ?? '')
    const pick = slotsFor(e.timesPerDay)
    if (pick.length)
      setSlots((cur) => {
        const next = { ...cur }
        for (const sl of SLOTS) next[sl] = { ...cur[sl], meds: pick.includes(sl) ? list.map((m) => m.id) : [] }
        return next
      })
    go('MD3')
  }

  function autoName() {
    return `${monthDay(received).replace('월 ', '/').replace('일', '')} ${hospital || '받은 약'}`
  }
  function bundleName() {
    return nameOwn.trim() || autoName()
  }

  const amountChips = [
    { value: 0.5, label: '½정' },
    { value: 1, label: '1정' },
    { value: 2, label: '2정' },
  ]

  const view = (() => {
    switch (step) {
      case 'MA1':
        return (
          <Screen title="약 추가" onBack={back} progress={[1, total]}>
            <Question q={`${who}어떤 약을 추가할까요?`} why="받은 방법에 따라 가장 짧은 길로 안내해요." />
            {canRead ? (
              <>
                <Choice
                  icon={ICONS.camera}
                  title="약봉투 찍기"
                  sub="병원에서 받은 약 · 사진은 폰 안에서만 읽고 바로 지워요"
                  onClick={() => readPhoto('camera')}
                />
                <button className="btn text" onClick={() => readPhoto('gallery')}>
                  찍어 둔 사진에서 고르기
                </button>
              </>
            ) : (
              <Choice
                icon={ICONS.pill}
                title="병원에서 받은 약"
                sub="정해진 때 먹는 약 · 약봉투를 보고 이름을 적어요"
                onClick={() => go('MD1')}
              />
            )}
            {refillable.length > 0 && (
              <Choice
                icon={ICONS.pill}
                title="같은 약 다시 받음"
                sub="전에 적은 약 그대로 · 처방일과 기간만 새로 정해요"
                onClick={() => go('MA1r')}
              />
            )}
            <Choice
              icon={ICONS.drop}
              title="필요할 때 먹는 약"
              sub="열 · 통증 때 먹는 해열제 · 진통제 등"
              onClick={() => go('MP1')}
            />
            <Choice
              icon={ICONS.pen}
              title="직접 적기"
              sub="약 이름을 하나씩 · 봉투가 없을 때"
              onClick={() => go('MD1')}
            />
            {readError && <p className="notice">{readError}</p>}
          </Screen>
        )
      case 'MA2a':
        return (
          <Screen
            title="약봉투 읽기"
            progress={[1, total]}
            onBack={() => {
              readTurn.current++
              setStep('MA1')
            }}
          >
            {readingAgain ? (
              <Question
                q="한 번 더 꼼꼼히 읽는 중이에요"
                why="약 이름이 잘 안 보여서 다시 읽고 있어요(10초쯤). 폰 안에서만 읽어요."
              />
            ) : (
              <Question q="약 이름을 읽는 중이에요" why="폰 안에서만 읽어요. 사진은 읽고 나면 지워요." />
            )}
          </Screen>
        )
      case 'MA2': {
        const e = photo!
        // 일부만 읽혔을 때 무엇을 더 봐야 하는지(이름 확인·횟수 일수·받은 날)
        const notice = e.meds.length ? readNotice(e, e.meds).lines : []
        const place = e.pharmacy ?? e.hospital
        return (
          <Screen
            title="약봉투 읽기"
            onBack={back}
            progress={[1, total]}
            footer={
              <Next
                label={e.meds.length ? '맞아요 · 고칠 건 다음에' : '직접 적기'}
                onClick={() => (e.meds.length ? applyPhoto(e) : go('MD1'))}
              />
            }
          >
            <Question
              q={e.meds.length ? `약 ${e.meds.length}개를 읽었어요` : '약 이름을 찾지 못했어요'}
              why={
                e.meds.length
                  ? '봉투와 같은지 봐 주세요. 틀린 건 다음 화면에서 고치거나 뺄 수 있어요.'
                  : '밝은 곳에서 봉투를 평평하게 두고 다시 찍거나, 직접 적어 주세요.'
              }
            />
            {e.meds.map((m, i) => (
              <div key={i} className="card row">
                <span className="letter">{String.fromCharCode(65 + i)}</span>
                <span className="grow">
                  {m.name} · 한 번에 {m.amount}
                  {m.unit}
                  {(m.times || m.days) && (
                    <span className="sub">
                      {[m.times && `하루 ${m.times}번`, m.days && `${m.days}일`].filter(Boolean).join(' · ')}
                    </span>
                  )}
                  {!(m.times ?? e.timesPerDay) && !(m.days ?? e.days) && (
                    <span className="sub">하루 몇 번·며칠분 못 읽음</span>
                  )}
                  {m.suggest && <span className="sub">혹시 {m.suggest}?</span>}
                </span>
                {m.needsCheck && <span className="need-check">확인 필요</span>}
              </div>
            ))}
            {(e.received || e.days || e.timesPerDay || place) && (
              <p className="sub">
                {[
                  place,
                  e.received && `받은 날 ${monthDay(e.received)}`,
                  e.timesPerDay && `하루 ${e.timesPerDay}번`,
                  e.days && `${e.days}일분`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            )}
            {notice.length > 0 && (
              <div className="notice" data-testid="MA2-notice">
                {notice.map((l) => (
                  <p key={l}>{l}</p>
                ))}
              </div>
            )}
            <button className="btn" onClick={() => readPhoto('camera')}>
              다시 찍기
            </button>
          </Screen>
        )
      }
      case 'MD1':
        return (
          <Screen
            title="직접 적기"
            onBack={back}
            progress={[1, total]}
            footer={<Next disabled={!draft.name.trim()} onClick={() => go('MD2')} />}
          >
            <Question q="약 이름을 적어 주세요" why="두세 글자만 써도 식약처 허가 약 목록에서 찾아 드려요." />
            <DrugNameField
              value={draft.name}
              onChange={(v) => setDraft({ ...draft, name: v, registry: undefined, shape: undefined })}
              onPick={(p) => setDraft({ ...draft, name: p.name, registry: p.registry, shape: p.shape })}
            />
            {dup && <p className="notice">이미 {josa(dup.name, '가')} 있어요. 그대로 더 넣을 수도 있어요.</p>}
            <button className="btn text" onClick={() => setShapeOpen(true)}>
              이름을 몰라요 · 색 · 모양 · 새긴 글자로 찾기
            </button>
            {shapeOpen && (
              <PillFinder
                onClose={() => setShapeOpen(false)}
                onPick={(p) => {
                  setDraft({ ...draft, name: p.name, registry: p.registry, shape: p.shape })
                  setShapeOpen(false)
                }}
              />
            )}
          </Screen>
        )
      case 'MD2':
        return (
          <Screen
            title="직접 적기"
            onBack={back}
            progress={[2, total, 1]}
            footer={
              <Next
                label="넣기"
                onClick={() => {
                  if (bigAmount(draft.amount, draft.unit)) return setAskBig(true)
                  putDraft()
                }}
              />
            }
          >
            <Question
              q={`${josa(draft.name, '를')} 한 번에 얼마나?`}
              why="언제 · 며칠 먹는지는 다음 단계에서 정해요."
            />
            <Chips
              options={amountChips}
              value={draft.amount}
              onChange={(v) => setDraft({ ...draft, amount: v, unit: '정' })}
            />
            <div className="row">
              <input
                className="field grow"
                type="number"
                min={0.25}
                step={0.25}
                aria-label="직접 양"
                value={draft.amount}
                onChange={(e) => setDraft({ ...draft, amount: validAmount(e.target.value) })}
              />
              <Chips
                options={['정', '포', 'mL', '캡슐'].map((u) => ({ value: u, label: u }))}
                value={draft.unit}
                onChange={(u) => setDraft({ ...draft, unit: u })}
              />
            </div>
            {askBig && (
              <Sheet title="양이 맞나요?" onClose={() => setAskBig(false)}>
                <p>
                  한 번에{' '}
                  <strong>
                    {draft.amount}
                    {draft.unit}
                  </strong>
                  이에요. 약 봉투나 처방전의 양과 같나요?
                </p>
                <button className="btn primary" onClick={putDraft}>
                  네, 맞아요
                </button>
                <button className="btn" onClick={() => setAskBig(false)}>
                  고칠게요
                </button>
              </Sheet>
            )}
          </Screen>
        )
      case 'MD3':
        return (
          <Screen
            title="넣은 약"
            onBack={back}
            progress={[2, total, 2]}
            footer={
              <Next
                label="다음 · 언제 먹나"
                disabled={meds.length === 0}
                onClick={() => go(meds.length > 1 ? 'MA3' : 'MA5')}
              />
            }
          >
            <Question
              q={photo ? '사진에서 읽은 약이에요' : '넣은 약이에요'}
              why="같은 날 받은 약은 여기 모아서 한 번에 시간을 정해요."
            />
            {meds.map((m, i) => (
              <div key={m.id} className="card row">
                <span className="letter">{String.fromCharCode(65 + i)}</span>
                <span className="grow">
                  {m.name} · 한 번에 {m.amount}
                  {m.unit}
                </span>
                <button
                  className="btn small"
                  onClick={() => {
                    setDraft(m)
                    go('MD1')
                  }}
                >
                  고치기
                </button>
                <button className="btn small" onClick={() => setMeds((ms) => ms.filter((x) => x.id !== m.id))}>
                  빼기
                </button>
              </div>
            ))}
            <button
              className="btn"
              onClick={() => {
                setDraft({ id: newId(), name: '', amount: 1, unit: '정' })
                go('MD1')
              }}
            >
              ＋ 약 더 넣기
            </button>
            <label className="sub">받은 날</label>
            <input
              className="field"
              type="date"
              aria-label="받은 날"
              max={todayIso()}
              value={received}
              onChange={(e) => setReceived(e.target.value)}
            />
            <label className="sub">병원 · 약국 (적어 두면 전화하기 편해요)</label>
            <input
              className="field"
              aria-label="병원 · 약국"
              value={hospital}
              maxLength={40}
              onChange={(e) => setHospital(e.target.value)}
            />
          </Screen>
        )
      case 'MA1r':
        return (
          <Screen title="같은 약 다시 받음" onBack={back} progress={[1, total]}>
            <Question q="어떤 약을 다시 받았나요?" why="고르면 약과 먹는 때를 그대로 가져와요. 기간만 새로 정해요." />
            {refillable.map((b) => (
              <Choice
                key={b.id}
                chev
                icon={ICONS.pill}
                title={String(b.name)}
                sub={`${b.received_date ? `${monthDay(String(b.received_date))} 받음 · ` : ''}${
                  existing.filter((m) => m.bundle_id === b.id && !m.deleted_at).length
                }개 약${b.status === 'ended' ? ' · 끝난 약' : ''}`}
                onClick={() => refill(b)}
              />
            ))}
          </Screen>
        )
      case 'MA3':
        return (
          <Screen
            title="언제 먹나"
            onBack={back}
            progress={[2, total, 3]}
            footer={<Next onClick={() => go(together !== 'single' ? 'MA4' : 'MA5')} />}
          >
            <Question
              q="이 약들을 한 번에 같이 먹나요?"
              why="같이 먹는 약은 '묶음'으로 한 번만 알려요. 시각과 식전·식후도 묶음마다 한 번만 정해요."
            />
            <Choice
              on={together === 'bundle'}
              title="네, 봉투째 같이 먹어요"
              sub="권해요 · 아침/점심/저녁 칸마다 들어간 약이 달라도 돼요"
              onClick={() => setTogether('bundle')}
            />
            <Choice
              on={together === 'single'}
              title="약마다 따로 먹어요"
              sub="약마다 시간과 기간을 정해요"
              onClick={() => setTogether('single')}
            />
            <Choice
              on={together === 'mixed'}
              title="섞여 있어요"
              sub="같이 먹는 약은 칸에 넣고, 칸에 안 넣은 약은 다음에서 따로 정해요"
              onClick={() => setTogether('mixed')}
            />
          </Screen>
        )
      case 'MA4':
        return (
          <Screen
            title="묶음"
            onBack={back}
            progress={[2, total, 4]}
            footer={<Next disabled={usedInBundle.size === 0} onClick={() => go(singles.length > 0 ? 'MA5' : 'MA6')} />}
          >
            <label className="sub" htmlFor="MA4-name">
              묶음 이름
            </label>
            <input
              id="MA4-name"
              className="field"
              data-testid="MA4-name"
              maxLength={30}
              placeholder={autoName()}
              value={nameOwn}
              onChange={(e) => setNameOwn(e.target.value)}
            />
            <Question q="때마다 어떤 약이 들어 있나요?" why="약 칩을 눌러 넣고 빼요. 시각은 생활 시간이에요." />
            {SLOTS.map((s) => (
              <div key={s} className="card">
                <div className="row">
                  <strong className="grow">
                    {SLOT_LABEL[s]} {lifeShow(s)}
                  </strong>
                </div>
                <Chips
                  options={meds.map((m, i) => ({ value: m.id, label: `${String.fromCharCode(65 + i)} ${m.name}` }))}
                  value={slots[s].meds}
                  onChange={(id) => toggleSlotMed(s, id)}
                />
                {slots[s].meds.length > 0 ? (
                  <Chips
                    options={MEAL}
                    value={slots[s].meal}
                    onChange={(meal) => setSlots((c) => ({ ...c, [s]: { ...c[s], meal } }))}
                  />
                ) : (
                  <p className="sub">이 때는 먹지 않아요</p>
                )}
              </div>
            ))}
            {singles.length > 0 && usedInBundle.size > 0 && (
              <p className="sub">칸에 없는 약({singles.map((m) => m.name).join(' · ')})은 다음에서 따로 정해요</p>
            )}
          </Screen>
        )
      case 'MA5':
        return (
          <Screen
            title="약마다 일정"
            onBack={back}
            progress={[2, total, 4]}
            footer={
              <Next disabled={singles.some((m) => !(single[m.id]?.slots.length > 0))} onClick={() => go('MA6')} />
            }
          >
            <Question q="따로 먹는 약은 언제 먹나요?" />
            {singles.map((m) => {
              const p = single[m.id] ?? { slots: [], meal: 'after' as Meal }
              const set = (np: typeof p) => setSingle((c) => ({ ...c, [m.id]: np }))
              return (
                <div key={m.id} className="card">
                  <strong>{m.name}</strong>
                  <Chips
                    options={SLOTS.map((s) => ({ value: s, label: `${SLOT_LABEL[s]} ${lifeShow(s)}` }))}
                    value={p.slots}
                    onChange={(s) =>
                      set({ ...p, slots: p.slots.includes(s) ? p.slots.filter((x) => x !== s) : [...p.slots, s] })
                    }
                  />
                  <Chips options={MEAL} value={p.meal} onChange={(meal) => set({ ...p, meal })} />
                </div>
              )
            })}
          </Screen>
        )
      case 'MA6':
        return (
          <Screen
            title="기간"
            onBack={back}
            progress={[3, total]}
            footer={<Next disabled={!keepTaking && !days} onClick={() => go('MA7')} />}
          >
            <Question q="언제까지 먹나요?" why="끝나기 전에 미리 알려 드리고, 다음 약을 바로 등록하게 도와요." />
            <label className="sub" htmlFor="rx-date">
              처방일(받은 날)
            </label>
            <input
              id="rx-date"
              className="field"
              type="date"
              max={todayIso()}
              value={received}
              onChange={(e) => e.target.value && setReceived(e.target.value)}
            />
            <Chips
              options={[3, 5, 7, 14, 30].map((d) => ({ value: d, label: `${d}일분` }))}
              value={keepTaking ? null : days}
              onChange={(d) => {
                setKeepTaking(false)
                setDays(d)
              }}
            />
            <Choice
              on={keepTaking}
              title="계속 먹는 약"
              sub="끝나는 날 없이 · 다시 받으면 이어서 적어요"
              onClick={() => setKeepTaking((v) => !v)}
            />
            {!keepTaking && endsOn && (
              <p className="notice">
                {stale && `받은 날로 세면 이미 지났어요. 오늘부터 ${days}일로 잡았어요 · `}
                끝나는 날 {monthDay(endsOn)}
                {afterEnd === 'again' ? ' · 3일 전 · 하루 전에 알려 드려요' : ''}
              </p>
            )}
            {!keepTaking && (
              <>
                <p className="section">끝나면</p>
                <Chips
                  options={[
                    { value: 'again', label: '다시 받아요 · 미리 알려 주세요' },
                    { value: 'stop', label: '끝이에요' },
                  ]}
                  value={afterEnd}
                  onChange={setAfterEnd}
                />
              </>
            )}
            {meds.length > 0 && (
              <>
                <p className="section">남은 양 · 알면 적어요</p>
                {meds.map((m) => (
                  <label key={m.id} className="row place-row">
                    <span className="grow">{m.name}</span>
                    <input
                      className="field"
                      style={{ width: 88 }}
                      type="number"
                      min={0}
                      inputMode="numeric"
                      aria-label={`${m.name} 남은 양`}
                      value={left[m.id] ?? ''}
                      onChange={(e) =>
                        setLeft((c) => ({
                          ...c,
                          [m.id]: e.target.value === '' ? null : Math.max(0, Number(e.target.value)),
                        }))
                      }
                    />
                    <span className="sub">{m.unit}</span>
                  </label>
                ))}
              </>
            )}
          </Screen>
        )
      case 'MA7': {
        const used = SLOTS.filter(
          (s) => slots[s].meds.length > 0 || singles.some((m) => single[m.id]?.slots.includes(s)),
        )
        return (
          <Screen title="알림" onBack={back} progress={[4, total]} footer={<Next onClick={() => go('MA8')} />}>
            <Question q="어떻게 알려 드릴까요?" why="때마다 고를 수 있어요. 일하는 · 학교 시간엔 소리 없이 알려요." />
            {used.map((s) => (
              <div key={s} className="card">
                <strong>
                  {SLOT_LABEL[s]} · {lifeShow(s)}
                </strong>
                <Chips
                  options={[
                    { value: 'sound', label: '소리 알람' },
                    { value: 'quiet', label: '조용한 알림' },
                  ]}
                  value={slots[s].quiet ? 'quiet' : 'sound'}
                  onChange={(v) => setSlots((c) => ({ ...c, [s]: { ...c[s], quiet: v === 'quiet' } }))}
                />
              </div>
            ))}
            <p className="sub">소리 알람: 소리 · 다시 울림 / 조용한 알림: 알림 줄에만</p>
          </Screen>
        )
      }
      case 'MA8':
        return (
          <Screen
            title="다 됐어요"
            onBack={back}
            progress={[4, total]}
            footer={<Next label={saving ? '저장 중…' : '저장하기'} disabled={saving} onClick={save} />}
          >
            <Question q="이렇게 챙길게요" why="줄을 누르면 그 단계로 돌아가 고쳐요." />
            <div className="group">
              <Choice
                chev
                icon={ICONS.pill}
                title="약"
                sub={meds.map((m) => m.name).join(' · ')}
                onClick={() => go('MD3')}
              />
              <Choice
                chev
                icon={ICONS.clock}
                title="언제"
                sub={SLOTS.filter((s) => slots[s].meds.length > 0)
                  .map((s) => `${SLOT_LABEL[s]} ${slots[s].meds.length}개`)
                  .concat(
                    singles.map((m) => `${m.name}: ${(single[m.id]?.slots ?? []).map((x) => SLOT_LABEL[x]).join('·')}`),
                  )
                  .join(' · ')}
                // D-110: 약이 하나면 MA3(같이 · 따로)을 건너뛰고 MA5에서 때를 골랐다 — 고치기도 MA5로
                onClick={() => go(together !== 'single' && meds.length > 1 ? 'MA4' : 'MA5')}
              />
              <Choice
                chev
                icon={ICONS.calendar}
                title="기간"
                sub={
                  keepTaking ? '계속 먹는 약' : `${monthDay(fromDay)} ~ ${endsOn ? monthDay(endsOn) : ''} · ${days}일분`
                }
                onClick={() => go('MA6')}
              />
              <Choice
                chev
                icon={ICONS.bell}
                title="알림"
                sub={SLOTS.filter((s) => slots[s].quiet).length ? '조용한 알림 있음' : '소리 알람'}
                onClick={() => go('MA7')}
              />
            </div>
            {error && <p className="notice">{error}</p>}
            {askJoin && refillPrev && (
              <Sheet title="앞 약이 아직 남아 있어요" onClose={() => setAskJoin(false)}>
                <p className="sub" data-testid="MA8-join-why">
                  {refillPrev.ends
                    ? `같은 약을 ${monthDay(refillPrev.ends)}까지 먹고 있어요. 겹치면 하루에 두 번 물어요.`
                    : '같은 약을 끝나는 날 없이 먹고 있어요. 둘 다 두면 하루에 두 번 물어요.'}
                </p>
                {refillPrev.ends && (
                  <button
                    className="btn primary"
                    data-testid="MA8-join-continue"
                    onClick={() => {
                      setJoinMode('continue')
                      setAskJoin(false)
                    }}
                  >
                    {monthDay(addDays(refillPrev.ends, 1))}부터 이어서
                  </button>
                )}
                <button
                  className={refillPrev.ends ? 'btn' : 'btn primary'}
                  data-testid="MA8-join-replace"
                  onClick={() => {
                    setJoinMode('replace')
                    setAskJoin(false)
                  }}
                >
                  오늘부터 바꾸기 · 앞 약은 끝내요
                </button>
                {!refillPrev.ends && (
                  <button
                    className="btn"
                    data-testid="MA8-join-both"
                    onClick={() => {
                      setJoinMode('both')
                      setAskJoin(false)
                    }}
                  >
                    따로 하나 더 넣기
                  </button>
                )}
              </Sheet>
            )}
            {dupWarn && (
              <Sheet title="같은 약이 같은 때 두 번 있어요" onClose={() => setDupWarn(null)}>
                <p className="sub" data-testid="MA8-dup">
                  {dupWarn.join(', ')} — 이미 먹는 약에 같은 때가 있어요. 그대로 두면 두 번 물어요.
                </p>
                <button className="btn primary" onClick={() => setDupWarn(null)}>
                  고칠게요
                </button>
                <button
                  className="btn"
                  data-testid="MA8-dup-ok"
                  onClick={() => {
                    setDupOk(true)
                    setDupWarn(null)
                  }}
                >
                  그래도 저장
                </button>
              </Sheet>
            )}
          </Screen>
        )
      case 'MA9':
        return (
          <Screen title="" footer={<Next label="다 했어요" onClick={props.onDone} />}>
            <MoodPic mood="cheer" />
            <Question
              q={`약 ${meds.length}개를 넣었어요`}
              why={
                // D-077 ①: 모든 약 알림 쉬는 중이면 그 끝날까지는 알리지 않음
                allPause
                  ? `알림 쉬는 중이라 ${monthDay(String(allPause.ends_date))}까지는 알리지 않아요.`
                  : '먹을 시간이 되면 알려 드려요.'
              }
            />
            <button
              className="choice"
              onClick={() => {
                setMeds([])
                setDraft({ id: newId(), name: '', amount: 1, unit: '정' })
                setHistory([])
                setStep('MD1')
              }}
            >
              다른 약 더 넣기<small>다른 병원 · 다른 날 받은 약</small>
            </button>
            <button
              className="choice"
              onClick={() => {
                setDraft({ id: newId(), name: '', amount: 1, unit: '정' })
                setStep('MP1')
              }}
            >
              필요할 때 약 넣기<small>해열제 · 진통제 등</small>
            </button>
          </Screen>
        )
      case 'MP1':
        return (
          <Screen
            title="필요할 때 약"
            onBack={back}
            progress={[1, 2]}
            footer={<Next disabled={!draft.name.trim()} onClick={() => go('MP2')} />}
          >
            <Question q="어떤 약인가요?" why="약 이름과 한 번 양만 적으면 돼요." />
            <input
              className="field"
              aria-label="약 이름"
              value={draft.name}
              maxLength={60}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
            {/* I-044: 필요할 때 약도 같은 이름이면 알림(직접 적기와 같게) */}
            {dup && (
              <p className="notice" data-testid="MP1-dup">
                이미 {josa(dup.name, '가')} 있어요. 그대로 더 넣을 수도 있어요.
              </p>
            )}
            <Chips options={amountChips} value={draft.amount} onChange={(v) => setDraft({ ...draft, amount: v })} />
            <p className="section">언제 먹나요</p>
            <Chips
              options={PRN_WHEN.map((v) => ({ value: v, label: v }))}
              value={prn.when}
              onChange={(v) => setPrn({ ...prn, when: prn.when === v ? '' : v })}
            />
            <input
              className="field"
              aria-label="언제 먹나요 직접 쓰기"
              placeholder="직접 쓰기"
              maxLength={40}
              value={PRN_WHEN.includes(prn.when) ? '' : prn.when}
              onChange={(e) => setPrn({ ...prn, when: e.target.value })}
            />
          </Screen>
        )
      case 'MP2':
        return (
          <Screen
            title="필요할 때 약"
            onBack={back}
            progress={[2, 2]}
            footer={<Next label={saving ? '저장 중…' : '저장'} disabled={saving} onClick={savePrn} />}
          >
            <Question q="어떻게 먹는 약인가요?" why="받을 때 들은 대로 골라 주세요. 막지 않고 안내만 해요." />
            <Chips
              options={[
                { value: 'prn', label: '필요할 때만' },
                { value: 'daily', label: '매일 정해서' },
              ]}
              value={prn.how}
              onChange={(v) => setPrn({ ...prn, how: v })}
            />
            <p className="sub">약 정보에 적힌 간격(적혀 있으면)</p>
            <Chips
              options={[4, 6, 8, 12].map((h) => ({ value: h * 60, label: `${h}시간` }))}
              value={prn.gap}
              onChange={(v) => setPrn({ ...prn, gap: prn.gap === v ? null : v })}
            />
            <p className="sub">하루에 많아도</p>
            <Chips
              options={[1, 2, 3, 4].map((n) => ({ value: n, label: `${n}번` }))}
              value={prn.maxPerDay}
              onChange={(n) => setPrn({ ...prn, maxPerDay: n })}
            />
            <p className="sub">받은 양(모두)</p>
            <input
              className="field"
              type="number"
              min={1}
              aria-label="받은 양"
              value={prn.received}
              onChange={(e) => setPrn({ ...prn, received: Number(e.target.value) || 1 })}
            />
            <p className="sub">의사가 다르게 말했으면 의사 말을 따르세요</p>
          </Screen>
        )
    }
  })()
  return (
    <>
      <TestScope id={step}>{view}</TestScope>
      {guard}
    </>
  )
}
